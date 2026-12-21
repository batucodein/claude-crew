// The machine as Crew uses it. This is the one file that touches the engine's file system, processes, store, clock,
// small model and environment; every other module takes the `Sys` built here, and tests hand them one made in memory
// (tests/helpers/fakesys.ts). Kept thin: each entry is one engine call with its failure turned into the plain answer
// `Sys` promises.

import type { EngineInterface } from 'claude-code'

import { clean } from '../core/text'
import type { Child, Chunk, DirEntry, Sys } from '../core/types'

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
 * path, kind }`, undefined when nothing is there; `sleep` = `$.clock.sleep`; `sshEnv` reads the two variables that
 * name git's ssh program, and one that cannot be read counts as unset.
 */
export async function sysOf($: EngineInterface): Promise<Sys> {
  const home = filled(await $.env.get('USERPROFILE').catch(() => undefined)) ?? filled(await $.env.get('HOME').catch(() => undefined))

  return {
    now: () => $.clock.now(),

    read: async path => {
      try {
        return clean(await $.fs.read(path))
      } catch {
        return undefined
      }
    },

    write: (path, text) => $.fs.write(path, text),

    list: async path => {
      try {
        const entries = await $.fs.list(path)

        return entries.map((entry): DirEntry => ({ name: entry.name, kind: entry.kind, size: entry.size, mtimeMs: entry.mtimeMs }))
      } catch {
        return []
      }
    },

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

    storeGet: key => $.store.get(key),

    storeSet: (key, value) => $.store.set(key, value),

    storeKeys: () => $.store.keys(),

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

    // The names are spelled out at each call: the engine takes a variable's name only as a string literal.
    sshEnv: async () => {
      const command = filled(await $.env.get('GIT_SSH_COMMAND').catch(() => undefined))
      const program = filled(await $.env.get('GIT_SSH').catch(() => undefined))

      return { ...(command === undefined ? {} : { command }), ...(program === undefined ? {} : { program }) }
    },
  }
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
 * The names are spelled out at each call: the engine takes a variable's name only as a string literal, one per read.
 */
export async function takeSeatEnv($: EngineInterface): Promise<{ seat?: string; office?: string; run?: string }> {
  const seat = await $.env.get('CREW_SEAT').catch(() => undefined)
  const office = await $.env.get('CREW_OFFICE').catch(() => undefined)
  const run = filled(await $.env.get('CREW_RUN').catch(() => undefined))

  // A variable that is not set is left alone: an inert session writes nothing to its environment.
  if (seat !== undefined) await cleared($, 'CREW_SEAT', $.env.set('CREW_SEAT', undefined))
  if (office !== undefined) await cleared($, 'CREW_OFFICE', $.env.set('CREW_OFFICE', undefined))

  const here = filled(seat)
  const from = filled(office)

  return { ...(here === undefined ? {} : { seat: here }), ...(from === undefined ? {} : { office: from }), ...(run === undefined ? {} : { run }) }
}

// The engine may hold an environment write (a session that takes its settings from its organization) and a hook may
// refuse one. The values were read all the same, so the session keeps its seat; the debug log says the variable is
// still there for children.
async function cleared($: EngineInterface, name: string, write: Promise<{ deny?: string }>): Promise<void> {
  const held = await write.then(result => result.deny, reason)

  if (held === undefined) return

  try {
    $.ui.log(`crew: could not clear ${name}: ${held}`, { to: 'debug' })
  } catch {
    // A log line is never worth a failure.
  }
}
