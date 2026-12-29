// The engine beneath the crew plugin, for the tests of the wiring (hooks/register.tsx). `claude plugin test` loads the
// plugin from this folder and hands a test an `on` whose hooks sit beneath it: they stand for the engine. This file is
// those hooks: one machine in memory (disk, store, environment, clock, processes) and a record of everything the
// plugin asked the engine for. Nothing here touches the real file system, starts a process or waits on real time.
//
// What the kit gives and what it does not: it has a clock, a store, an environment and a session record of its own
// (`mock`), and nothing for files or processes. The clock here is the kit's. The disk and the processes are
// tests/helpers/fakesys.ts, the same in-memory machine the io, host and member tests run on, reached through the
// engine's calls (`fs.read`, `process.spawn`, ...) the way src/io/sys.ts makes them. The store and the environment are
// kept here as well: the kit's own answer the plugin and show a test nothing, and these tests look into both.
//
// Two things the kit does that a test has to know. A hook registered twice for one event fails the load, so what a
// test wants the engine to do differently is a field of the machine (`entering`, `diskFull`, `places`, `live`), never
// a second hook. And a child's stream that the plugin closes reaches the hook below only as its `next.signal`.

import type { On, SessionContextBreakdown } from 'claude-code'
import { mock } from 'claude-code/testing'
import type { MockClock } from 'claude-code/testing'

import { registryDir, rowFile } from '../../src/io/registry'
import { fakeGit } from './fakegit'
import type { FakeGit } from './fakegit'
import { fakeSys } from './fakesys'
import type { FakeSys } from './fakesys'

/** 2026-11-10 12:00 UTC: far from midnight, so no test crosses a day by accident. */
export const NOON = Date.UTC(2026, 10, 10, 12, 0, 0)
export const DAY = '2026-11-10'
export const HOME = '/home/b'

/** The system prompt as the engine composes it before any plugin adds to it. */
export const ENGINE_SECTIONS = [
  { id: 'intro', text: 'You are Claude Code.', scope: 'shared' },
  { id: 'env', text: 'Working directory: /home/b/code', scope: 'session' },
] as const

/** A prompt as it reached the engine: the bottom of `prompt.submit`. */
export type Prompt = { text: string; context: string[]; origin: string; command: string | undefined }

export type RegisteredTool = { name: string; description: string; inputSchema: Record<string, unknown>; isDeferred: unknown }

export type Machine = {
  /** The disk (`files`, `links`), the store (`store`), and how commands and children behave (`onExec`, `onSpawn`). */
  sys: FakeSys
  /**
   * The registry as the plugin and every other Crew on this machine find it: files below the home folder, and behind
   * them the rows of `sys.store` (the engine's `$.store`), which only an older Crew wrote. `get` answers a JSON copy;
   * `set` is another process that writes a row, at once.
   */
  registry: { get: (key: string) => unknown; has: (key: string) => boolean; set: (key: string, value: unknown) => void; keys: () => string[] }
  /** Git on that machine: the repos `init.repos` names, each with one commit, on `main`. */
  git: FakeGit
  /** Time moves only when a test moves it; `settle()` lets work that is under way finish. */
  clock: MockClock
  /** The process environment. */
  env: Map<string, string>
  /** Every write to it, as `NAME=value` or `NAME=<unset>`. */
  envWrites: string[]
  /** What `$.session.id()`, `$.session.cwd()`, `$.session.turns()` and `$.session.usage().startedAt` answer. `cwdError`: the reason `$.session.cwd()` rejects with. */
  session: { id: string; cwd: string; startedAt: number; cwdError: string | undefined; turns: number }
  /**
   * What `$.session.usage()` answers besides: the session's running cost (`usd`; undefined = the host keeps no cost
   * ledger and names none), the tokens of the live window (undefined until its first answer) and the model's window.
   * `error`: the reason the call rejects with. `reads`: how often the plugin asked. `skills`: what a call for the
   * breakdown lists as the session's skills; undefined: the engine gives no breakdown.
   */
  usage: { usd: number | undefined; tokens: number | undefined; window: number; error: string | undefined; reads: number; skills?: { name: string; source: string }[] }
  /**
   * What `$.session.compact()` does. `asked`: how often the plugin called it. `error`: the call rejects (the engine
   * refuses while a turn runs; the reason the plugin reads is the test engine's own). `skip`: a hook vetoed it, with
   * this reason. Else the conversation is
   * compacted: the session's cost grows by `usd`, the live window has no figure until its next answer, and the
   * engine reports `after` tokens (undefined: it recorded none). `gate`: the compaction takes its time, and ends when
   * this resolves.
   */
  compaction: { asked: number; error: string | undefined; skip: string | undefined; usd: number; after: number | undefined; gate?: Promise<void>; starts?: () => Promise<unknown> }
  /** Session ids that `claude agents --json` lists as held by a process; an id listed twice is held by two. */
  live: string[]
  /** What the plugin registered. */
  commands: string[]
  tools: RegisteredTool[]
  /** Every command run to its end (`$.process.run`), as its argv. Children (`$.process.spawn`) are in `sys.spawned`. */
  ran: string[][]
  /**
   * A command that does not come back: when this answers true for an argv, the call lasts until its own time limit
   * (a wait on the test's clock: the test moves it) and is then rejected, as the engine does with a command that is
   * still running.
   */
  hangs: ((argv: string[]) => boolean) | undefined
  /**
   * How a command that is neither git nor `claude` ends (a hook of the boss's): its exit code and what it wrote, or
   * `failed: 'time'` for one that is still running at its time limit. Undefined: there is no such command, it cannot
   * start. What each was started with, its standard input too, is in `sys.execs`.
   */
  answers: (argv: string[], opts: { cwd?: string; timeoutMs?: number; stdin?: string }) => { code: number; stdout: string; stderr: string; failed?: 'start' | 'time' } | undefined
  /** Everything the plugin asked the machine for, in order, as `<call> <what>`: `fs.read /home/b/x`, `store.get seat:…`, `env.get HOME`, `process.run claude --version`. */
  asked: string[]
  /** While true every write to the disk is refused: the call rejects, as on a disk that is full. */
  diskFull: boolean
  /** What the boss was shown: transcript lines, debug-log lines, toasts, notifications, every status line set, panes opened. */
  lines: string[]
  debug: string[]
  toasts: string[]
  notified: string[]
  status: (string | undefined)[]
  opened: { id: string; title: string | undefined }[]
  /** How many of those opens asked for the focus: the boss asked for the pane himself. */
  focused: number
  /** Whether a surface draws a pane that is opened. */
  places: boolean
  /** The reason `$.ui.open` rejects with (no screen to open a pane on); undefined: it opens. */
  openError: string | undefined
  /** Every question the engine's dialog showed (`$.ui.ask`), with its labels. */
  dialogs: { question: string; labels: string[] }[]
  /**
   * What the boss does with such a dialog: the label he picks, or undefined (he closes it). A throw: the dialog could
   * not be shown, and the call is refused with the thrown reason. A promise: the dialog stays open until it settles (he answers later, or a rejection).
   */
  pick: (question: string) => string | undefined | Promise<string | undefined>
  /**
   * The prompt box: its draft (a test writes it as the engine does when it puts a dropped prompt back; the plugin's
   * `$.prompt.fill` writes it too), how often the plugin read it, and `held`: a dialog holds the keys, a fill is refused.
   */
  box: { text: string; reads: number; held: boolean }
  /** Prompts that reached the engine, oldest first: the plugin let them through, with what it attached. */
  prompts: Prompt[]
  /** What the engine does as a prompt enters, before the call that submitted it resolves: a reason drops the prompt. It may wait. */
  entering: (prompt: Prompt) => Promise<string | undefined> | string | undefined
  /** Tool calls that reached the engine, as they arrived: the plugin let them through. */
  calls: Record<string, unknown>[]
  /**
   * How a tool call that reached the engine ends when it does not simply run: refused beneath the plugin (`deny`: a
   * permission, a hook the repository carries), or run with an error of the tool's. Undefined: it ran, `{ result: 'ran' }`.
   */
  beneath: (call: Record<string, unknown>) => { deny: string } | { result: unknown; isError: true } | undefined
  /** File mentions that reached the engine. */
  mentions: string[]
  /** What the model answers at each step that reaches it, oldest first: the tool calls it asks for. With none left it answers `ok` and ends its turn. */
  steps: { name: string; input: unknown }[][]
  /** How many steps reached the model: each is one request. */
  requests: number
}

/** The file of a row of the registry on this machine. */
function rowPath(key: string): string {
  return `${registryDir(HOME) ?? ''}/${rowFile(key)}`
}

// The machines made since the last `rest()`. The tests of a file run one after another.
const made: Machine[] = []

/**
 * Lets whatever the machines of the test that just ran still have under way come to its end. The kit unloads the
 * plugin when a test ends and refuses what it asks for after that; an office that was still writing its books would
 * then fail the file, not the test.
 */
export async function rest(): Promise<void> {
  for (const m of made.splice(0)) await m.clock.settle()
}

/**
 * On Windows the engine hands a path of the plugin's on with the computer's own drive in front: `/home/b/x` arrives as
 * `C:\home\b\x`. The disk of these tests knows it as the plugin wrote it, so that drive comes off again. The first
 * drive that is seen is the computer's. A path on any other one stays as it is: a file that is written to a wrong
 * drive must not look as if it lay in the right place.
 */
export function withoutDrive(): (path: string) => string {
  let own: string | undefined

  return path => {
    const drive = /^([A-Za-z]):[\\/]/.exec(path)?.[1]?.toUpperCase()

    if (drive === undefined) return path

    own ??= drive

    return drive === own ? path.slice(2).replace(/\\/g, '/') : path
  }
}

/**
 * Registers the engine's side on `on` and answers the machine behind it. Call it before the first call on `$`.
 * `files` is the disk at the start, `env` the process environment (HOME is `/home/b` unless given; `HOME: ''` leaves it
 * unset), `store` the plugin's store rows. Children stay at work until the office ends them, unless a test scripts
 * them with `sys.onSpawn`; `claude --version` and `claude agents --json` answer like the CLI. `ownDrive`: the paths of
 * this test have no drive, and on Windows the engine puts the computer's in front of them (`withoutDrive`).
 */
export function machine(on: On, init: { files?: Record<string, string>; repos?: string[]; env?: Record<string, string>; store?: Record<string, unknown>; sessionId?: string; cwd?: string; ownDrive?: true } = {}): Machine {
  const sys = fakeSys({ ...(init.files === undefined ? {} : { files: init.files }), now: NOON, home: HOME })
  const git = fakeGit(sys)
  const at = init.ownDrive === true ? withoutDrive() : (path: string): string => path

  for (const top of init.repos ?? []) git.repo(top)

  const clock = mock.clock(on, { now: NOON })
  const m: Machine = {
    sys,
    registry: {
      get: key => {
        const text = sys.files.get(rowPath(key))

        return text === undefined ? sys.store.get(key) : (JSON.parse(text) as { value?: unknown }).value
      },
      has: key => sys.files.has(rowPath(key)) || sys.store.has(key),
      set: (key, value) => void sys.files.set(rowPath(key), `${JSON.stringify({ key, value })}\n`),
      keys: () => [...new Set([...[...sys.files].flatMap(([path, text]) => (path.startsWith(`${registryDir(HOME) ?? ''}/`) ? [(JSON.parse(text) as { key: string }).key] : [])), ...sys.store.keys()])],
    },
    git,
    clock,
    env: new Map(Object.entries({ HOME, ...init.env }).filter(([, value]) => value !== '')),
    envWrites: [],
    session: { id: init.sessionId ?? 'aaaaaaaa-0000-4000-8000-000000000001', cwd: init.cwd ?? `${HOME}/code`, startedAt: NOON - 60_000, cwdError: undefined, turns: 0 },
    // As the CLI answers in a session that has made no request yet: a cost of nothing, no tokens, its model's window.
    usage: { usd: 0, tokens: undefined, window: 200_000, error: undefined, reads: 0 },
    compaction: { asked: 0, error: undefined, skip: undefined, usd: 0, after: undefined },
    live: [],
    commands: [],
    tools: [],
    ran: [],
    hangs: undefined,
    answers: () => undefined,
    asked: [],
    diskFull: false,
    lines: [],
    debug: [],
    toasts: [],
    notified: [],
    status: [],
    opened: [],
    focused: 0,
    places: true,
    openError: undefined,
    dialogs: [],
    pick: () => undefined,
    box: { text: '', reads: 0, held: false },
    prompts: [],
    entering: () => undefined,
    calls: [],
    beneath: () => undefined,
    mentions: [],
    steps: [],
    requests: 0,
  }

  for (const [key, value] of Object.entries(init.store ?? {})) sys.store.set(key, value)

  sys.onExec((argv, opts) => {
    const played = git.exec(argv, opts) ?? m.answers(argv, { ...opts })

    if (played !== undefined) return played
    if (argv.includes('--version')) return { code: 0, stdout: '2.1.319 (Claude Code)\n', stderr: '' }
    // `claude project purge <folder>`: Claude Code holds no conversation of a folder, unless a test says otherwise.
    if (argv.includes('purge')) return { code: 1, stdout: '', stderr: `No Claude Code project data found for ${argv[argv.indexOf('purge') + 1] ?? ''} under /.claude.\n` }
    if (argv.includes('agents')) return { code: 0, stdout: JSON.stringify(m.live.map((sessionId, at) => ({ sessionId, kind: 'interactive', pid: 4000 + at }))), stderr: '' }

    return { code: -1, stdout: '', stderr: `no such command: ${argv[0] ?? ''}` }
  })
  sys.onSpawn(async (_req, child) => {
    await child.stopped

    return { stdout: [], code: null }
  })

  // Every call on the machine is on record, and the disk's clock is the test's: a file's time is the time it was
  // written at.
  const tick = (call: string, what: string): void => {
    m.asked.push(`${call} ${what}`)
    sys.clock.now = clock.now()
  }

  // ---- $.fs: a path that is not there rejects, as on the real disk
  on('fs.read', async (_, e) => {
    tick('fs.read', e.path)

    const text = e.as === 'text' ? await sys.read(at(e.path)) : undefined

    return text === undefined ? { deny: `ENOENT: no such file or directory, open '${e.path}'` } : { value: text }
  })
  on('fs.write', async (_, e) => {
    tick('fs.write', e.path)

    if (m.diskFull) return { deny: `ENOSPC: no space left on device, write '${e.path}'` }

    // Only where nothing lies there yet: how a note is written.
    if (e.ifVersion === 0) return { value: { isSet: await sys.create(at(e.path), e.text), version: 1 } }

    await sys.write(at(e.path), e.text)

    return { value: undefined }
  })
  on('fs.remove', async (_, e) => {
    tick('fs.remove', e.path)

    return (await sys.remove(at(e.path))) ? { value: undefined } : { deny: `ENOENT: no such file or directory, unlink '${e.path}'` }
  })
  on('fs.rename', async (_, e) => {
    tick('fs.rename', e.to)

    if (m.diskFull) return { deny: `ENOSPC: no space left on device, rename '${e.from}'` }

    try {
      await sys.rename(at(e.from), at(e.to))

      return { value: undefined }
    } catch (error) {
      return { deny: error instanceof Error ? error.message : String(error) }
    }
  })
  on('fs.list', async (_, e) => {
    tick('fs.list', e.path)

    if ((await sys.real(at(e.path)))?.kind !== 'dir') return { deny: `$.fs.list(${e.path}) failed: ENOENT` }

    return { value: (await sys.list(at(e.path))).map(entry => ({ ...entry, isLink: false })) }
  })
  on('fs.stat', async (_, e) => {
    tick('fs.stat', e.path)

    const found = await sys.real(at(e.path))

    if (found === undefined) return { deny: `$.fs.stat(${e.path}) failed: ENOENT` }

    const size = found.kind === 'file' ? ((await sys.read(found.path)) ?? '').length : 0

    // What is no link is the path as it was asked for, its drive included.
    return { value: { kind: found.kind, size, mtimeMs: 0, isLink: found.path !== at(e.path), ...(e.resolve ? { realPath: found.path === at(e.path) ? e.path : found.path } : {}) } }
  })

  // ---- $.store (where an older Crew kept the registry), $.env
  on('store.get', async (_, e) => {
    tick('store.get', e.key)

    return { value: await sys.storeGet(e.key) }
  })
  on('store.set', async (_, e) => {
    tick('store.set', e.key)
    await sys.storeSet(e.key, e.value)

    return { value: undefined }
  })
  on('store.keys', async () => {
    tick('store.keys', '')

    return { value: await sys.storeKeys() }
  })
  on('env.get', (_, e) => {
    tick('env.get', e.name)

    return { value: m.env.get(e.name) }
  })
  on('env.set', (_, e) => {
    tick('env.set', e.name)
    m.envWrites.push(`${e.name}=${e.value ?? '<unset>'}`)

    if (e.value === undefined) m.env.delete(e.name)
    else m.env.set(e.name, e.value)

    return { value: {} }
  })

  // ---- $.process, $.model
  on('process.run', async (_, e) => {
    tick('process.run', e.argv.join(' '))
    m.ran.push([...e.argv])

    if (m.hangs?.([...e.argv]) === true) {
      await clock.sleep(e.init?.timeoutMs ?? 30_000)

      return { deny: `the command was still running after ${e.init?.timeoutMs ?? 30_000} ms` }
    }

    const out = await sys.exec([...e.argv], { ...(e.init?.cwd === undefined ? {} : { cwd: e.init.cwd }), ...(e.init?.timeoutMs === undefined ? {} : { timeoutMs: e.init.timeoutMs }), ...(e.init?.stdin === undefined ? {} : { stdin: e.init.stdin }), ...(e.init?.env === undefined ? {} : { env: { ...e.init.env } }) })

    // A command that ran longer than its time is stopped then, and the call rejects.
    if (out.failed === 'time') {
      await clock.sleep(e.init?.timeoutMs ?? 30_000)

      return { deny: `the command was still running after ${e.init?.timeoutMs ?? 30_000} ms` }
    }

    // A command that cannot start rejects the call.
    return out.code === -1 ? { deny: out.stderr } : { value: { exitCode: out.code, stdout: out.stdout, stderr: out.stderr, isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('process.spawn', async function* (_, e, next) {
    tick('process.spawn', e.argv.join(' '))

    const child = sys.spawn({ argv: [...e.argv], cwd: e.cwd ?? m.session.cwd, env: { ...e.env }, input: e.input ?? '' })

    // The caller closed the stream (the office ended the run): the child ends with it. A generator that waits for its
    // next piece hears of that through the signal alone.
    next.signal.addEventListener('abort', () => child.stop())

    try {
      for await (const chunk of child.chunks) yield chunk

      return { value: { code: (await child.exit).code, signal: null } }
    } finally {
      child.stop()
    }
  })
  on('model.classify', async (_, e) => ({ value: await sys.classify(e.text, [...e.labels]) }))

  // ---- $.session, $.command, $.tool
  on('session.id', () => ({ value: m.session.id }))
  // How many model turns this conversation has had: 0 means its system prompt is yet to be sent.
  on('session.turns', () => ({ value: m.session.turns }))
  on('session.cwd', () => (m.session.cwdError === undefined ? { value: m.session.cwd } : { deny: m.session.cwdError }))
  on('session.usage', (_, e) => {
    m.usage.reads += 1

    if (m.usage.error !== undefined) return { deny: m.usage.error }

    const tokens = m.usage.tokens

    return {
      value: {
        startedAt: m.session.startedAt,
        context: { ...(e.breakdown === undefined || m.usage.skills === undefined ? {} : { breakdown: { skills: { skillFrontmatter: m.usage.skills } } as unknown as SessionContextBreakdown }), window: m.usage.window, ...(tokens === undefined ? {} : { tokens, percent: Math.round((tokens / m.usage.window) * 100) }) },
        rateLimits: [],
        ...(m.usage.usd === undefined ? {} : { cost: { usd: m.usage.usd } }),
      },
    }
  })
  // No settings hook of his stands beneath.
  on('classic.SessionStart', () => ({}))
  on('session.compact', async () => {
    m.compaction.asked += 1

    if (m.compaction.error !== undefined) throw new Error(m.compaction.error)
    if (m.compaction.skip !== undefined) return { skip: m.compaction.skip }
    if (m.compaction.gate !== undefined) await m.compaction.gate

    if (m.usage.usd !== undefined) m.usage.usd += m.compaction.usd

    m.usage.tokens = undefined
    // Claude Code raises the start of a conversation inside of every compaction, before it hands the summary up.
    await m.compaction.starts?.()

    return { messages: [{ role: 'assistant' as const, text: 'What was said so far, in short.', toolUses: [] }], ...(m.compaction.after === undefined ? {} : { tokensAfter: m.compaction.after }) }
  })
  on('command.register', (_, e) => {
    m.commands.push(e.name)

    return { value: { command: e.name } }
  })
  on('tool.register', (_, e) => {
    m.tools.push({ name: e.name, description: e.description, inputSchema: { ...e.inputSchema }, isDeferred: e.isDeferred })

    return { value: { tool: `mcp__crew__${e.name}` } }
  })

  // ---- $.ui
  on('ui.log', (_, e) => {
    if (e.to === 'debug') m.debug.push(e.text)
    else m.lines.push(e.text)

    return { value: undefined }
  })
  on('ui.toast', (_, e) => {
    m.toasts.push(e.text)

    return { value: undefined }
  })
  on('ui.notify', (_, e) => {
    m.notified.push(e.text)

    return { value: { isSent: false as const, reason: 'no-surface' as const } }
  })
  on('ui.status', (_, e) => {
    m.status.push(e.text)

    return { value: undefined }
  })
  on('ui.open', (_, e) => {
    if (m.openError !== undefined) throw new Error(m.openError)

    m.opened.push({ id: e.id, title: e.title })

    if (e.focus === true) m.focused += 1

    return { value: m.places ? { isPlaced: true as const } : { isPlaced: false as const, reason: 'no surface places panes' } }
  })

  // The panes the plugin opened, one per id: placed while a surface draws them (`places`).
  on('ui.panes', () => ({ value: [...new Map(m.opened.map(one => [one.id, one])).values()].map(one => ({ id: one.id, title: one.title ?? one.id, isShown: m.places, isFocused: false, isPlaced: m.places })) }))

  // ---- the engine's own events: what the bottom of each chain does
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('session.receive', (_, e) => ({ text: e.text }))
  on('prompt.submit', async (_, e) => {
    const prompt: Prompt = { text: e.text, context: [...(e.context ?? [])], origin: e.origin.kind, command: e.command?.name }

    m.prompts.push(prompt)

    const refused = await m.entering(prompt)

    return refused === undefined ? { text: e.text, ...(e.context === undefined ? {} : { context: e.context }) } : { drop: refused }
  })
  on('prompt.read', () => {
    m.box.reads += 1

    return { value: { text: m.box.text, cursor: m.box.text.length } }
  })
  on('prompt.fill', (_, e) => {
    if (m.box.held) return { isFilled: false, refusal: 'dialog' as const }

    m.box.text = e.mode === 'append' ? m.box.text + e.text : e.text

    return { isFilled: true }
  })
  on('prompt.compose', () => ({ sections: ENGINE_SECTIONS }))
  on('prompt.section', (_, e) => ({ text: e.text }))
  on('prompt.context', (_, e) => ({ blocks: e.blocks, ...(e.instructionFiles === undefined ? {} : { instructionFiles: e.instructionFiles }) }))
  on('prompt.mention', (_, e) => {
    m.mentions.push(e.mention)

    return { type: 'file' as const }
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  // One step of a turn: the request to the model, answered as the test scripted it.
  on('turn.step', async function* (_, e) {
    m.requests += 1

    const toolUses = m.steps.shift() ?? []

    if (toolUses.length === 0) {
      yield { kind: 'text' as const, index: 0, text: 'ok' }
      yield { kind: 'stop' as const, stopReason: 'end_turn' as const, usage: null }

      return { turnId: e.turnId, index: e.index, answer: 'ok', toolUses: [], stopReason: 'end_turn' as const, usage: null }
    }

    yield { kind: 'stop' as const, stopReason: 'tool_use' as const, usage: null }

    return { turnId: e.turnId, index: e.index, answer: '', toolUses, stopReason: 'tool_use' as const, usage: null }
  })
  on('tool.call', async (_, e) => {
    m.calls.push({ ...e })

    // The engine's dialog (as the test engine runs `$.ui.ask`: one question, the answer keyed by its text; a result
    // without an answer reads as a dialog that was closed).
    if (e.tool === 'AskUserQuestion') {
      const asked = (e as { questions?: { question: string; options: { label: string }[] }[] }).questions?.[0]

      if (asked !== undefined) {
        m.dialogs.push({ question: asked.question, labels: asked.options.map(one => one.label) })

        let picked: string | undefined

        // A dialog that cannot be shown is refused beneath the plugin, with the test's reason.
        try {
          picked = await m.pick(asked.question)
        } catch (error) {
          return { deny: error instanceof Error ? error.message : String(error) }
        }

        if (picked !== undefined) return { result: { answers: { [asked.question]: picked } } } as never
      }
    }

    return m.beneath({ ...e }) ?? { result: 'ran' }
  })

  made.push(m)

  return m
}

/** The stdout of a `claude -p` run that loaded the mod and ended well, as stream-json lines. */
export function ranWell(cwd: string, text = 'ok'): string[] {
  return [
    JSON.stringify({ type: 'system', subtype: 'init', cwd, model: 'claude-sonnet-5', plugins: [{ name: 'crew' }], tools: ['Bash', 'Read', 'mcp__crew__send', 'mcp__crew__card'] }) + '\n',
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }], usage: { input_tokens: 10, cache_read_input_tokens: 9000, cache_creation_input_tokens: 0, output_tokens: 5 } }, parent_tool_use_id: null }) + '\n',
    // As every recorded result has it (tests/fixtures/stream.ts): the conversation's running total, and beside it what
    // this wake spent, per model, with that model's window.
    JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: text, total_cost_usd: 0.25, usage: { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 9000, output_tokens: 5 }, model_usage_since_last_result: { 'claude-sonnet-5': { inputTokens: 10, outputTokens: 5, cacheReadInputTokens: 9000, cacheCreationInputTokens: 0, costUSD: 0.01, contextWindow: 1_000_000 } } }) + '\n',
  ]
}
