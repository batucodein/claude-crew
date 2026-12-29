// One process of Claude Code that loads the mod more than once, for the tests of a hot reload and of `/clear`
// (tests/reload.test.ts). `claude plugin test` loads the plugin once for each test and has no reload, so the engine is
// played by hand here: `load()` runs the mod's own `register` (hooks/register.tsx) on a fresh set of hooks, as a
// reload does, while the process stays: its disk, its clock and the values of `$.state` are the same ones for every
// load. What an old load still has under way goes on, as the engine lets a hook finish that was in flight.
//
// Only what these tests walk through is answered: the session's start and end, `/crew`, the pane that is opened, the
// tools that are registered, a prompt and its turn, a tool call the mod makes itself, the engine's own reload command.
// Everything else on `$` is missing and would throw.

import type { EngineInterface, On } from 'claude-code'

import { register } from '../../hooks/register'
import { fakeSys } from './fakesys'
import type { FakeSys } from './fakesys'

export type Load = {
  /** Which load of the process this is, from 1. */
  n: number
  /** Raises an event of the engine in this load, outermost hook first; `core` answers beneath them, or works its answer out from what reached it. */
  raise: (event: string, e: Record<string, unknown>, core?: unknown) => Promise<unknown>
  /** What this load put on the screen: transcript lines, toasts, notifications, status lines. */
  shown: string[]
  /** The tools it registered: what tells its role from outside. */
  tools: string[]
  /** How often it wrote the pane's view into the session's state. */
  drawn: number
}

export type Process = {
  sys: FakeSys
  /** `running`: a turn is open, by the engine's own word (undefined: it cannot say). `broken`: the reason `$.session.id()` rejects with, as long as it stands there. `usd`: what the session has cost so far. `surfaces`: where it draws; `turns`: how many prompts its conversation holds. */
  session: { id: string; cwd: string; interactive: boolean; surfaces: string[]; turns: number; running: boolean | undefined; broken: string | undefined; usd: number }
  /** How often the mod called a tool itself (which makes the engine look at the plugin's files), and gave the engine's reload command. */
  asked: { calls: number; reloads: number }
  /** `$.state`: what a reload finds again, and a `/clear` empties. */
  state: Map<string, { value: unknown; version: number }>
  /** Its environment. */
  env: Map<string, string>
  /** The rows of this process's own `$.store`. */
  store: Map<string, unknown>
  /** Every path this process wrote, in order (a row of the registry: its temporary file). */
  writes: string[]
  load: (meanwhile?: (load: Load) => Promise<void>) => Promise<Load>
  /** Moves the clock, ringing every timer on the way in its order. */
  advance: (ms: number) => Promise<void>
  /** Lets work that is under way finish, with the clock standing still. */
  settle: () => Promise<void>
  /** The boss types `/clear`: what the engine was measured to do, in its order, with the new conversation `id`. */
  clear: (load: Load, id: string) => Promise<unknown>
  /** The next write (or read) whose path this names waits until the function it answers is called; a read has seen the file by then. */
  hold: (path: (path: string) => boolean, what?: 'read' | 'write') => () => void
}

type Hook = { event: string; filter: Record<string, unknown>; run: (...args: unknown[]) => unknown }

/** Whether an event has what a hook asks for: a word, a pattern, or the same inside a part of it. */
function fits(filter: Record<string, unknown>, e: Record<string, unknown>): boolean {
  return Object.entries(filter).every(([name, want]) => {
    const got = e[name]

    if (want instanceof RegExp) return typeof got === 'string' && want.test(got)
    if (typeof want === 'object' && want !== null) return typeof got === 'object' && got !== null && fits(want as Record<string, unknown>, got as Record<string, unknown>)

    return got === want
  })
}

/** Steps of the promise queue in which nothing is asked of the machine before the process counts as at rest. */
const AT_REST = 600

/**
 * A process on `sys` (several can share one machine: two terminals). `plugin`: where the mod was loaded from, which
 * decides nothing here but its root folder; every process has a `$.store` of its own unless it is handed one.
 * `fixed`: the variables of its environment that the engine does not let be written.
 */
export function processOn(sys: FakeSys, init: { id: string; cwd: string; interactive?: boolean; store?: Map<string, unknown>; env?: Record<string, string>; fixed?: readonly string[]; plugin?: string }): Process {
  const session = { id: init.id, cwd: init.cwd, interactive: init.interactive ?? true, surfaces: init.interactive === false ? [] : ['terminal'], turns: 0, running: false as boolean | undefined, broken: undefined as string | undefined, usd: 0 }
  const asked: Process['asked'] = { calls: 0, reloads: 0 }
  const state: Process['state'] = new Map()
  const old = fakeSys()
  const env = new Map(Object.entries({ HOME: sys.home ?? '', ...init.env }))
  const timers: { at: number; ring: () => void }[] = []
  const gates: { what: 'read' | 'write'; path: (path: string) => boolean; wait: Promise<void> }[] = []
  const writes: string[] = []
  let calls = 0
  let loads = 0

  for (const [key, value] of init.store ?? []) old.store.set(key, value)

  const settle = async (): Promise<void> => {
    for (let still = 0, seen = calls; still < AT_REST; still++) {
      await Promise.resolve()
      if (seen === calls) continue

      seen = calls
      still = 0
    }
  }
  const advance = async (ms: number): Promise<void> => {
    const end = sys.clock.now + ms

    for (;;) {
      await settle()

      const due = timers.filter(timer => timer.at <= end).sort((a, b) => a.at - b.at)[0]

      if (due === undefined) break

      timers.splice(timers.indexOf(due), 1)
      sys.clock.now = Math.max(sys.clock.now, due.at)
      due.ring()
    }

    sys.clock.now = end
    await settle()
  }
  const sleep = (ms: number): Promise<void> => new Promise(ring => void timers.push({ at: sys.clock.now + ms, ring }))
  const need = <T>(value: T | undefined, path: string): T => {
    if (value === undefined) throw new Error(`ENOENT: no such file or directory, open '${path}'`)

    return value
  }
  const gate = async (what: 'read' | 'write', path: string): Promise<void> => {
    const at = gates.findIndex(one => one.what === what && one.path(path))

    if (at >= 0) await gates.splice(at, 1)[0]?.wait
  }
  const refKey = (ref: { plugin: string; key: string }): string => `${ref.plugin}/${ref.key}`

  /** Ends the children of the load before: the engine does that when it loads the code again. */
  const cut: (() => void)[] = []

  async function load(meanwhile?: (load: Load) => Promise<void>): Promise<Load> {
    for (const stop of cut.splice(0)) stop()

    const hooks: Hook[] = []
    const shown: string[] = []
    const made: Load = { n: ++loads, shown, tools: [], drawn: 0, raise: async () => undefined }
    const on = (event: string, ...rest: unknown[]): { catch: () => void } => {
      const run = rest[rest.length - 1] as Hook['run']

      hooks.push({ event, filter: rest.length > 1 ? (rest[0] as Record<string, unknown>) : {}, run })

      return { catch: () => undefined }
    }
    const $ = {
      plugin: { root: init.plugin ?? `${sys.home ?? ''}/tools/crew`, name: 'crew' },
      env: {
        get: async (name: string) => env.get(name),
        set: async (name: string, value?: string) => {
          if (init.fixed?.includes(name) === true) return { deny: `${name} is set by your organization` }
          if (value === undefined) env.delete(name)
          else env.set(name, value)

          return {}
        },
      },
      clock: {
        now: async () => sys.clock.now,
        sleep,
        every: (ms: number, tick: () => void) => {
          let live = true
          const next = (): void =>
            void sleep(ms).then(() => {
              if (!live) return

              tick()
              next()
            })

          next()

          return { cancel: () => void (live = false) }
        },
      },
      fs: {
        read: async (path: string) => {
          calls += 1

          const text = await sys.read(path)

          await gate('read', path)

          return need(text, path)
        },
        write: async (path: string, text: string, options?: { ifVersion?: number }) => {
          calls += 1

          writes.push(path)
          await gate('write', path)
          // Only where nothing lies there yet: how a note is written.
          if (options?.ifVersion === 0) return { isSet: await sys.create(path, text), version: 1 }

          await sys.write(path, text)
        },
        list: async (path: string) => {
          calls += 1

          return (await sys.list(path)).map(entry => ({ ...entry, isLink: false }))
        },
        stat: async (path: string) => {
          calls += 1

          const found = need(await sys.real(path), path)

          return { kind: found.kind, size: 0, mtimeMs: 0, isLink: false, realPath: found.path }
        },
        remove: async (path: string) => {
          calls += 1

          if (!(await sys.remove(path))) throw new Error(`ENOENT: ${path}`)
        },
        rename: async (from: string, to: string) => {
          calls += 1
          await sys.rename(from, to)
        },
      },
      store: { get: old.storeGet, set: old.storeSet, keys: () => old.storeKeys() },
      state: {
        get: async (ref: { plugin: string; key: string }) => state.get(refKey(ref)) ?? { value: undefined, version: 0 },
        set: async (ref: { plugin: string; key: string }, value: unknown, options?: { ifVersion?: number }) => {
          const version = state.get(refKey(ref))?.version ?? 0

          if (options?.ifVersion !== undefined && options.ifVersion !== version) return { isSet: false, version }

          state.set(refKey(ref), { value: JSON.parse(JSON.stringify(value)) as unknown, version: version + 1 })

          if (ref.key === 'view') made.drawn += 1

          return { isSet: true, version: version + 1 }
        },
      },
      process: {
        run: async (argv: string[], opts?: Record<string, unknown>) => {
          calls += 1

          const ran = await sys.exec(argv, opts)

          if (ran.failed !== undefined) throw new Error(ran.stderr)

          return { exitCode: ran.code, stdout: ran.stdout, stderr: ran.stderr }
        },
        spawn: (req: { argv: string[]; cwd: string; env?: Record<string, string>; input?: string }) => {
          const child = sys.spawn({ argv: req.argv, cwd: req.cwd, env: req.env ?? {}, input: req.input ?? '' })
          const pieces = (async function* () {
            for await (const piece of child.chunks) yield piece

            return { code: (await child.exit).code, signal: null }
          })()

          cut.push(child.stop)

          return {
            next: () => pieces.next(),
            result: child.exit,
            return: async (value: { code: null; signal: null }) => {
              child.stop()

              return { done: true as const, value }
            },
          }
        },
      },
      session: {
        id: async () => {
          if (session.broken !== undefined) throw new Error(session.broken)

          return session.id
        },
        info: async () => (session.running === undefined ? {} : { state: { status: session.running ? 'running' : 'idle' } }),
        cwd: async () => session.cwd,
        turns: async () => session.turns,
        surfaces: async () => [...session.surfaces],
        usage: async () => ({ startedAt: 0, context: { window: 200_000 }, rateLimits: [], cost: { usd: session.usd } }),
      },
      command: { register: async () => ({}), run: async () => void (asked.reloads += 1) },
      tool: {
        register: async (spec: { name: string }) => {
          made.tools.push(spec.name)

          return {}
        },
        call: async () => void (asked.calls += 1),
      },
      prompt: { get: async () => '', fill: async () => undefined, submit: async () => ({}) },
      ui: {
        log: (text: string, to?: { to?: string }) => {
          if (to?.to === 'debug') sys.logs.push(`${made.n}: ${text}`)
          else shown.push(`line ${text}`)
        },
        toast: (text: string) => void shown.push(`toast ${text}`),
        notify: async (text: string) => void shown.push(`notify ${text}`),
        status: (text: string | undefined) => void shown.push(`status ${text ?? ''}`),
        open: async () => ({ isPlaced: true }),
        panes: async () => [],
      },
    } as unknown as EngineInterface

    register(on as unknown as On, {})

    made.raise = async (event, e, core) => {
      const chain = hooks.filter(hook => hook.event === event && fits(hook.filter, e))
      const step = async (at: number, input: unknown): Promise<unknown> => {
        const hook = chain[at]

        return hook === undefined ? (typeof core === 'function' ? (core as (e: unknown) => unknown)(input) : core) : hook.run($, input, Object.assign((next: unknown) => step(at + 1, next), { origin: { plugin: 'engine' } }))
      }

      return step(0, e)
    }
    const start = made.raise('session.start', { cwd: session.cwd, isInteractive: session.interactive, surface: session.interactive ? 'terminal' : null })

    // The engine does not wait for that hook before it hands the running turn's next call on.
    if (meanwhile !== undefined) await meanwhile(made)
    await start

    return made
  }

  return {
    sys,
    session,
    asked,
    state,
    env,
    store: old.store,
    writes,
    load,
    advance,
    settle,
    clear: async (running, id) => {
      state.clear()
      await running.raise('session.end', { reason: 'clear', sessionId: session.id })
      session.id = id

      return running.raise('classic.SessionStart', { hook_event_name: 'SessionStart', source: 'clear', session_id: id, cwd: session.cwd }, { additionalContext: ['from a hook beneath'] })
    },
    hold: (path, what = 'write') => {
      let open = (): void => undefined

      gates.push({ what, path, wait: new Promise<void>(resolve => (open = resolve)) })

      return () => open()
    },
  }
}
