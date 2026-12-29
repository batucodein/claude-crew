// The machine as Crew uses it. This is the one file that touches the engine's file system, processes, store, clock,
// small model and environment; every other module takes the `Sys` built here, and tests hand them one made in memory
// (tests/helpers/fakesys.ts). Kept thin: each entry is one engine call with its failure turned into the plain answer
// `Sys` promises. The registry (`storeGet` and its neighbours) is more than that and has a module of its own,
// src/io/registry.ts, made from the calls here.

import type { EngineInterface } from 'claude-code'

import { MEMBER_PAIRS, NO_LOGIN } from '../core/config'
import { join } from '../core/paths'
import { clean } from '../core/text'
import type { Child, Chunk, DirEntry, Sys } from '../core/types'
import { registryOf } from './registry'

/** `$.process.run` kills a command after ten minutes at most; a longer wish is cut to that. */
const MAX_EXEC_MS = 600_000

/** How long `$.process.run` lets a command run when no limit is named. */
const RUN_MS = 30_000
/**
 * A command that was refused this close to its limit counts as stopped at it: a timer may fire a little early.
 *
 * not run: how early the engine's timer fires, and how long a command that cannot start takes to be refused, was
 * never measured on a real system.
 */
const LIMIT_SLACK_MS = 50
/** How the engine ends its error for a path that is not there. A refusal ends with another code (`EACCES`), so the two can be told apart (both were seen on macOS). */
const NOT_THERE = /failed: ENOENT$/

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

// The engine's clock, or undefined when it cannot be asked: whoever asks goes on without the time.
async function clockOf($: EngineInterface): Promise<number | undefined> {
  try {
    return await $.clock.now()
  } catch {
    return undefined
  }
}

function filled(value: string | undefined): string | undefined {
  return value === undefined || value === '' ? undefined : value
}

// A queue between the loop that pulls a child's output and the one reader of `chunks`. Nothing is dropped: pieces
// wait here until they are read, and `end` lets the reader finish once they are.
function channel<T>(): { push: (item: T) => void; end: () => void; items: AsyncIterable<T> } {
  const waiting: T[] = []
  let open = true
  let wake = (): void => {}

  async function* read(): AsyncGenerator<T, void, undefined> {
    for (;;) {
      while (waiting.length > 0) {
        const item = waiting.shift()

        if (item !== undefined) yield item
      }

      if (!open) return

      await new Promise<void>(resolve => {
        wake = resolve
      })
    }
  }

  return {
    push: item => {
      if (open) waiting.push(item)

      wake()
    },
    end: () => {
      open = false
      wake()
    },
    items: { [Symbol.asyncIterator]: read },
  }
}

// A child's life in the engine is the loop that reads it: leaving that loop kills the child. So the loop runs here, on
// its own, for as long as the child does. A reader of `chunks` may leave early (a run counts as finished at its
// `result` line) and `exit` still settles when the child ends; only `stop()` ends the child from our side.
function childOf($: EngineInterface, req: { argv: string[]; cwd: string; env: Record<string, string>; input: string }): Child {
  const out = channel<Chunk>()
  let stopped = false
  let stop = (): void => {}
  let settle = (_end: { code: number | null }): void => {}
  const exit = new Promise<{ code: number | null }>(resolve => {
    settle = resolve
  })

  void (async () => {
    let code: number | null = null
    let pulled = false

    try {
      const stream = $.process.spawn({ argv: req.argv, cwd: req.cwd, env: req.env, input: req.input })

      // `result` rejects when the stream is closed early, which is what `stop()` does; nobody else listens to it.
      stream.result.catch(() => undefined)

      // This runs before `childOf` returns (nothing above waits), so a caller's `stop()` always reaches the stream.
      stop = () => {
        stopped = true
        stream.return({ code: null, signal: null }).catch(() => undefined)
      }

      for (;;) {
        const step = await stream.next()

        pulled = true

        if (step.done === true) {
          // A stream closed by `stop()` ends without a result.
          code = (step.value as { code: number | null } | undefined)?.code ?? null
          break
        }

        out.push({ stream: step.value.stream, text: step.value.text })
      }
    } catch (error) {
      // The first pull rejects when the command cannot start: exit code -1, the reason on stderr (the `Sys` rule that
      // `exec` follows too). A later rejection is a stream lost mid-run: no code, the reason on stderr.
      if (!stopped) {
        out.push({ stream: 'stderr', text: reason(error) })
        code = pulled ? null : -1
      }
    }

    settle({ code })
    out.end()
  })()

  return { chunks: out.items, exit, stop: () => stop() }
}

/**
 * The `Sys` of this session. Reads the home folder once (`USERPROFILE`, else `HOME`: on Windows `HOME` is often unset
 * or a POSIX-style spelling from Git Bash). `read` answers undefined for a missing or unreadable file and returns
 * `clean` text; `list` answers [] for a missing folder; `exec` never rejects (code -1 and the reason in `stderr` when
 * the command cannot start or outlasts its time, and `failed` says which, told by the clock; `cut` where the engine
 * handed on only the first part of what the command wrote); `classify` answers undefined on any failure; `spawn` wraps
 * `$.process.spawn`: chunks until the child ends, `exit` with its code (-1 when it could not start, null when it was
 * stopped), `stop()` = the stream's `return()`; `real` = `$.fs.stat(path, { resolve: true })` as `{ path: realPath ??
 * path, kind }`, undefined when nothing is there; `remove` answers false where `$.fs.remove` rejects and `rename` =
 * `$.fs.rename`; `look` and `there` say undefined where the engine refuses, which `list` and `real` answer like a path
 * that is not there; `sleep` = `$.clock.sleep`; `sshEnv` reads the two variables that name git's ssh program, and one that
 * cannot be read counts as unset. The `store…` calls are the registry (src/io/registry.ts): files below the home
 * folder, with the engine's `$.store` behind them for the rows an older Crew wrote.
 */
export async function sysOf($: EngineInterface): Promise<Sys> {
  const home = filled(await $.env.get('USERPROFILE').catch(() => undefined)) ?? filled(await $.env.get('HOME').catch(() => undefined))

  const config = filled(await $.env.get('CLAUDE_CONFIG_DIR').catch(() => undefined))
  // With the variable the file lies in the folder; without it, beside the folder.
  const claude = config !== undefined ? { folder: config, file: join(config, '.claude.json') } : home !== undefined ? { folder: join(home, '.claude'), file: join(home, '.claude.json') } : undefined

  const machine: Omit<Sys, 'storeGet' | 'storeSet' | 'storeEnsure' | 'storeKeys' | 'storeDrop'> = {
    now: () => $.clock.now(),

    read: async path => {
      try {
        return clean(await $.fs.read(path))
      } catch {
        return undefined
      }
    },

    write: (path, text) => $.fs.write(path, text),

    create: async (path, text) => (await $.fs.write(path, text, { ifVersion: 0 })).isSet,

    list: async path => {
      try {
        const entries = await $.fs.list(path)

        return entries.map((entry): DirEntry => ({ name: entry.name, kind: entry.kind, size: entry.size, mtimeMs: entry.mtimeMs }))
      } catch {
        return []
      }
    },

    look: async path => {
      try {
        return (await $.fs.list(path)).map((entry): DirEntry => ({ name: entry.name, kind: entry.kind, size: entry.size, mtimeMs: entry.mtimeMs }))
      } catch (error) {
        return NOT_THERE.test(reason(error)) ? [] : undefined
      }
    },

    there: async path => {
      try {
        await $.fs.stat(path)

        return true
      } catch (error) {
        return NOT_THERE.test(reason(error)) ? false : undefined
      }
    },

    remove: async path => {
      try {
        await $.fs.remove(path)

        return true
      } catch {
        return false
      }
    },

    // `async`: an engine that does not know the call throws where a refusal rejects, and the caller waits for one.
    rename: async (from, to) => $.fs.rename(from, to),

    exec: async (argv, opts) => {
      const limit = opts?.timeoutMs === undefined ? RUN_MS : Math.max(1, Math.min(opts.timeoutMs, MAX_EXEC_MS))
      const from = await clockOf($)

      try {
        const ran = await $.process.run(argv, {
          ...(opts?.cwd === undefined ? {} : { cwd: opts.cwd }),
          ...(opts?.timeoutMs === undefined ? {} : { timeoutMs: limit }),
          ...(opts?.stdin === undefined ? {} : { stdin: opts.stdin }),
          // not run: that a variable set to the empty text reaches a child as set and empty was never watched through
          // the engine, on no system; on Windows an empty variable may count as unset.
          ...(opts?.env === undefined ? {} : { env: { ...opts.env } }),
        })

        // The engine hands on the first 4 MiB of a stream and says when it dropped the rest. That word is handed
        // on: a caller that reads a list to its end (the office's question about git's settings) must know.
        // not run: no real command ever wrote that much through the engine, on no system.
        return { code: ran.exitCode, stdout: ran.stdout, stderr: ran.stderr, ...(ran.isStdoutTruncated === true ? { cut: true as const } : {}) }
      } catch (error) {
        // The call rejects for a command that cannot start and for one that is still running at its limit, and
        // nothing in the rejection is declared to tell the two apart. The clock does: a command that cannot start is
        // refused at once, one that was stopped has used up its time.
        // not run: no real command was ever left to run into its limit, on no system.
        const until = await clockOf($)
        const late = from !== undefined && until !== undefined && until - from >= limit - LIMIT_SLACK_MS

        return { code: -1, stdout: '', stderr: reason(error), failed: late ? 'time' : 'start' }
      }
    },

    // What the path leads to and where it lands, links followed. `stat` rejects for a path that is not there; a link
    // that leads nowhere has no `realPath` and is answered as it was spelled, with kind `other`.
    real: async path => {
      try {
        const stat = await $.fs.stat(path, { resolve: true })

        return { path: stat.realPath ?? path, kind: stat.kind }
      } catch {
        return undefined
      }
    },

    spawn: req => childOf($, req),

    classify: async (text, labels) => {
      try {
        const label = await $.model.classify(text, labels)

        return label !== undefined && labels.includes(label) ? label : undefined
      } catch {
        return undefined
      }
    },

    log: text => {
      try {
        $.ui.log(`crew: ${text}`, { to: 'debug' })
      } catch {
        // A log line is never worth a failure.
      }
    },

    // The engine's own timer, with nothing caught: a wait the engine ends early (a hot reload cancels the waits of the
    // environment it replaces) must end the loop that waited, not let it run on in an environment that is gone.
    sleep: ms => $.clock.sleep(ms > 0 ? ms : 0),

    home,

    claude,

    // The names are spelled out at each call: the engine takes a variable's name only as a string literal.
    sshEnv: async () => {
      const command = filled(await $.env.get('GIT_SSH_COMMAND').catch(() => undefined))
      const program = filled(await $.env.get('GIT_SSH').catch(() => undefined))

      return { ...(command === undefined ? {} : { command }), ...(program === undefined ? {} : { program }) }
    },
  }

  return { ...machine, ...registryOf(machine, { get: key => $.store.get(key), set: (key, value) => $.store.set(key, value), keys: () => $.store.keys() }) }
}

/**
 * Minutes east of UTC on this machine at `ts`: its own time zone, summer time included. The calendar month spend is
 * counted in is the boss's (`localMonth` in src/core/text.ts); the zone is read here, so no pure module looks at the
 * machine. Costs no call to the engine.
 */
export function localOffset(ts: number): number {
  return -new Date(ts).getTimezoneOffset()
}

/**
 * `CREW_SEAT` / `CREW_OFFICE` of this process: both set in a hosted member run, unset anywhere else (PROTOCOL 1, role
 * rule 1). Both are read first and then cleared with `$.env.set(name, undefined)`, so that nothing this session starts
 * (a Bash child, a nested `claude`) takes itself for the member. A second call finds nothing.
 *
 * `run` is the mark of a member's run (`CREW_RUN`, src/io/procs.ts), read here and left in place: everything a run
 * starts inherits it, a Claude session too, and one that has no seat and carries it refuses to work.
 *
 * `change` is the wish about Crew a run works on (`CREW_CHANGE`), taken and cleared like the first two.
 *
 * The names are spelled out at each call: the engine takes a variable's name only as a string literal, one per read.
 */
export async function takeSeatEnv($: EngineInterface): Promise<{ seat?: string; office?: string; run?: string; change?: string }> {
  const seat = await $.env.get('CREW_SEAT').catch(() => undefined)
  const office = await $.env.get('CREW_OFFICE').catch(() => undefined)
  const run = filled(await $.env.get('CREW_RUN').catch(() => undefined))
  const change = await $.env.get('CREW_CHANGE').catch(() => undefined)

  // A variable that is not set is left alone: an inert session writes nothing to its environment.
  if (seat !== undefined) await cleared($, 'CREW_SEAT', $.env.set('CREW_SEAT', undefined))
  if (office !== undefined) await cleared($, 'CREW_OFFICE', $.env.set('CREW_OFFICE', undefined))
  if (change !== undefined) await cleared($, 'CREW_CHANGE', $.env.set('CREW_CHANGE', undefined))

  const here = filled(seat)
  const from = filled(office)
  const wish = filled(change)

  return { ...(here === undefined ? {} : { seat: here }), ...(from === undefined ? {} : { office: from }), ...(run === undefined ? {} : { run }), ...(wish === undefined ? {} : { change: wish }) }
}

/**
 * What a session is told by before it has a role (PROTOCOL 19): the seat of a run the office started, and the file with
 * what is assigned to the member (`CREW_KIT`), which a member's own window is started with too. Read and left in place:
 * a load of new code reads the file's name again.
 */
export async function kitEnv($: EngineInterface): Promise<{ seat?: string; kit?: string }> {
  const kit = filled(await $.env.get('CREW_KIT').catch(() => undefined))
  const seat = filled(await $.env.get('CREW_SEAT').catch(() => undefined))

  return { ...(seat === undefined ? {} : { seat }), ...(kit === undefined ? {} : { kit }) }
}

/** `CLAUDE_JOB_DIR`: the engine's own folder of a background session (src/io/job.ts). A program such a session starts inherits it. */
export async function jobFolder($: EngineInterface): Promise<string | undefined> {
  return filled(await $.env.get('CLAUDE_JOB_DIR').catch(() => undefined))
}

/**
 * Takes a member's variables out of a session that is not the member's (PROTOCOL 1 A conversation that moves): all
 * background sessions of a computer come from one process of the engine's, and that one has the environment of the
 * terminal it was started from, which can be a member's own window. Only values that Crew alone writes are taken.
 *
 * The names are spelled out, as in `takeSeatEnv`.
 */
export async function dropMemberEnv($: EngineInterface): Promise<void> {
  const get = async (value: Promise<string | undefined>): Promise<string> => (await value.catch(() => undefined)) ?? ''

  await cleared($, 'CREW_KIT', $.env.set('CREW_KIT', undefined))
  if ((await get($.env.get('GH_TOKEN'))) === NO_LOGIN) await cleared($, 'GH_TOKEN', $.env.set('GH_TOKEN', undefined))
  if ((await get($.env.get('AZURE_DEVOPS_EXT_PAT'))) === NO_LOGIN) await cleared($, 'AZURE_DEVOPS_EXT_PAT', $.env.set('AZURE_DEVOPS_EXT_PAT', undefined))
  if ((await get($.env.get('GCM_INTERACTIVE'))) === 'never') await cleared($, 'GCM_INTERACTIVE', $.env.set('GCM_INTERACTIVE', undefined))
  if ((await get($.env.get('GIT_TERMINAL_PROMPT'))) === '0') await cleared($, 'GIT_TERMINAL_PROMPT', $.env.set('GIT_TERMINAL_PROMPT', undefined))
  // Without its count git reads none of the pairs.
  if (MEMBER_PAIRS.includes(await get($.env.get('GIT_CONFIG_KEY_0')))) await cleared($, 'GIT_CONFIG_COUNT', $.env.set('GIT_CONFIG_COUNT', undefined))
}

/**
 * Gives a member's window that was moved what its own window was opened with (PROTOCOL 1 A conversation that moves): the
 * file with what is assigned to it, and what git, `gh` and `az` read (`remoteEnv`). The engine started the session with
 * the environment of whatever terminal it was first asked from. What `env` does not name stays as it is. False when one
 * of them could not be written.
 *
 * The names are spelled out, as in `takeSeatEnv`; no member has more than six pairs of git's settings.
 */
export async function giveMemberEnv($: EngineInterface, kit: string, env: Readonly<Record<string, string>>): Promise<boolean> {
  const { GH_TOKEN: gh, AZURE_DEVOPS_EXT_PAT: az, GIT_TERMINAL_PROMPT: prompt, GCM_INTERACTIVE: gcm, GIT_CONFIG_COUNT: count } = env
  const done = [await cleared($, 'CREW_KIT', $.env.set('CREW_KIT', kit), 'write')]

  if (gh !== undefined) done.push(await cleared($, 'GH_TOKEN', $.env.set('GH_TOKEN', gh), 'write'))
  if (az !== undefined) done.push(await cleared($, 'AZURE_DEVOPS_EXT_PAT', $.env.set('AZURE_DEVOPS_EXT_PAT', az), 'write'))
  if (prompt !== undefined) done.push(await cleared($, 'GIT_TERMINAL_PROMPT', $.env.set('GIT_TERMINAL_PROMPT', prompt), 'write'))
  if (gcm !== undefined) done.push(await cleared($, 'GCM_INTERACTIVE', $.env.set('GCM_INTERACTIVE', gcm), 'write'))
  if (count === undefined) return done.every(Boolean)

  done.push(await cleared($, 'GIT_CONFIG_KEY_0', $.env.set('GIT_CONFIG_KEY_0', env.GIT_CONFIG_KEY_0), 'write'))
  done.push(await cleared($, 'GIT_CONFIG_VALUE_0', $.env.set('GIT_CONFIG_VALUE_0', env.GIT_CONFIG_VALUE_0), 'write'))
  done.push(await cleared($, 'GIT_CONFIG_KEY_1', $.env.set('GIT_CONFIG_KEY_1', env.GIT_CONFIG_KEY_1), 'write'))
  done.push(await cleared($, 'GIT_CONFIG_VALUE_1', $.env.set('GIT_CONFIG_VALUE_1', env.GIT_CONFIG_VALUE_1), 'write'))
  done.push(await cleared($, 'GIT_CONFIG_KEY_2', $.env.set('GIT_CONFIG_KEY_2', env.GIT_CONFIG_KEY_2), 'write'))
  done.push(await cleared($, 'GIT_CONFIG_VALUE_2', $.env.set('GIT_CONFIG_VALUE_2', env.GIT_CONFIG_VALUE_2), 'write'))
  done.push(await cleared($, 'GIT_CONFIG_KEY_3', $.env.set('GIT_CONFIG_KEY_3', env.GIT_CONFIG_KEY_3), 'write'))
  done.push(await cleared($, 'GIT_CONFIG_VALUE_3', $.env.set('GIT_CONFIG_VALUE_3', env.GIT_CONFIG_VALUE_3), 'write'))
  done.push(await cleared($, 'GIT_CONFIG_KEY_4', $.env.set('GIT_CONFIG_KEY_4', env.GIT_CONFIG_KEY_4), 'write'))
  done.push(await cleared($, 'GIT_CONFIG_VALUE_4', $.env.set('GIT_CONFIG_VALUE_4', env.GIT_CONFIG_VALUE_4), 'write'))
  done.push(await cleared($, 'GIT_CONFIG_KEY_5', $.env.set('GIT_CONFIG_KEY_5', env.GIT_CONFIG_KEY_5), 'write'))
  done.push(await cleared($, 'GIT_CONFIG_VALUE_5', $.env.set('GIT_CONFIG_VALUE_5', env.GIT_CONFIG_VALUE_5), 'write'))
  // Last: git reads as many pairs as the count says, and stops at one that is missing.
  done.push(await cleared($, 'GIT_CONFIG_COUNT', $.env.set('GIT_CONFIG_COUNT', count), 'write'))

  return done.every(Boolean)
}

// The engine may hold an environment write (a session that takes its settings from its organization) and a hook may
// refuse one. For a variable that is taken out the values were read all the same, so the session keeps its seat; the
// debug log says it is still there for children. True when it was done.
async function cleared($: EngineInterface, name: string, write: Promise<{ deny?: string }>, what: 'clear' | 'write' = 'clear'): Promise<boolean> {
  const held = await write.then(result => result.deny, reason)

  if (held === undefined) return true

  try {
    $.ui.log(`crew: could not ${what} ${name}: ${held}`, { to: 'debug' })
  } catch {
    // A log line is never worth a failure.
  }

  return false
}
