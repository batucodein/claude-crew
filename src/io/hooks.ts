// The boss's hooks as they run (G8): one of these stands in every session that holds a seat, between Crew's own guard
// and the engine, and starts his commands around that seat's tool calls. The rules are pure and live in
// src/core/hooks.ts (which hooks apply, the line a command reads, what its end means); this file reads the office's
// copy of the harness, starts the commands on a `Sys` and leaves the lines.
//
// not run: no real command was ever started from a real tool call, on no system: not its standard input, not a
// command that runs for 30 seconds while a tool call waits, and nothing of it on Windows, where a `.cmd` file may not
// start from its bare name (there is no shell between the words and the system). The tests run on a machine in memory.

import { byName, hooksOf, secondsOf } from '../core/harness'
import type { Hook } from '../core/harness'
import { HOOKS_CLOSED, guardInput, guardedTools, hookEnd, hookInput, hooksFor, isGuarded, noGuards, ownTool } from '../core/hooks'
import type { Guarded, HookEnd, HookLine, HookVerdict } from '../core/hooks'
import type { Sys } from '../core/types'
import { harnessStamp, loadHarness, officePaths } from './office'

/** The copy is read again after this long whatever it looks like on disk: two writes of one size in one tick of the file system's clock look the same. */
export const HOOKS_AGAIN_MS = 30_000

export type HooksDeps = {
  sys: Sys
  office: string
  /** `manager`, or the member's name. */
  seat: string
  /**
   * A member's session: when the copy of the harness cannot be read, every tool call but Crew's own is refused, as
   * it is when the team file cannot be read. The manager's terminal: the last list that was read stays in force, and
   * before any was read no hook runs.
   */
  closed: boolean
  /** The session of the member that changes Crew itself: of the hooks for `all` it has those `before` a call, which can refuse one (`byName`). */
  apart?: boolean
  /**
   * Where a line for the boss goes: the transcript of a terminal a person sits at, or the seat's file in a member's
   * run. Called once for each hook and reason while the list of hooks stays as it is. It may reject: a line that
   * cannot be left stops nothing.
   */
  line: (line: HookLine) => void | Promise<void>
}

/** One tool call as the session sees it. `cwd`: the session's working folder now, which a hook's command is told of and never started in. */
export type ToolCall = { tool: string; input: Record<string, unknown>; cwd: string }

export type Hooks = {
  /**
   * Reads the office's copy of the harness again when it changed on disk. The wiring calls it before Crew's own
   * guard judges a call, so that `guarded` speaks of the list as it is now when that guard breaks. Never rejects: a
   * look that failed is remembered, and `before` judges by it.
   */
  look: () => Promise<void>
  /**
   * Before a tool call, after Crew's own guard let it go on. `deny`: the call is not made, and the model reads this
   * in place of a result. `notes`: what the model reads after the result (a helper that ended with 2). `looked`:
   * `look` was just called for this call, and is not called again.
   *
   * Never rejects. Whatever breaks on the way (the copy cannot be looked at, the line for the command cannot be
   * built, the command cannot be handed to the machine, its end cannot be read) refuses the call when the tool has a
   * guard for this seat, by the list this session last read, and lets it go on when it has none: the kind of the
   * hook decides, never the seat. A member's session whose copy cannot be looked at refuses whatever the tool.
   */
  before: (call: ToolCall, looked?: boolean) => Promise<{ deny?: string; notes: string[] }>
  /**
   * After a tool call that ran. `error`: the tool reported one. Answers the notes the model reads after the result.
   * Never rejects and never refuses: the tool has run, and its result is the tool's.
   */
  after: (call: ToolCall, error: boolean) => Promise<string[]>
  /**
   * Whether a tool has a guard for this seat, by the list this session last read. Asks nothing of the machine, so
   * that the wiring can still ask when everything else broke.
   */
  guarded: (tool: string) => boolean
}

/**
 * The hooks of one seat in one session.
 *
 * How a change is noticed: before every tool call the session asks what the office's copy looks like on disk (one
 * listing of `.crew`: its size and time), and reads the copy only when that changed, or when 30 s passed. So a hook
 * that is added, changed or dropped holds from the session's next tool call after the office wrote its copy. A seat
 * with no hooks pays that one listing and nothing else: no command is started and nothing is built.
 */
export function createHooks(deps: HooksDeps): Hooks {
  const { sys, office, seat } = deps
  // What the copy looked like when it was last read; undefined: it is read at the next call whatever it looks like.
  let stamp: string | undefined
  let readAt = 0
  // The list in force, as it was last read. Kept in memory with the tools that have a guard for this seat, so that
  // a call of such a tool is refused when the code below breaks.
  let hooks: Hook[] = []
  let kept = '[]'
  let guards: Guarded = noGuards()
  // A member's session: the copy cannot be read, so what is in force is not known.
  let unread = false
  // The lines that were left, by hook and reason. Forgotten when the list changes: a hook he repaired and that
  // fails again says so again.
  let left: string[] = []

  // The last look threw: what is on disk now is not known.
  let blind = false

  async function look(): Promise<void> {
    try {
      await read()
      blind = false
    } catch (error) {
      sys.log(`the hooks of ${seat} could not be looked at: ${String(error)}`)
      stamp = undefined
      blind = true
    }
  }

  async function read(): Promise<void> {
    const now = await sys.now()
    const seen = await harnessStamp(sys, office)

    if (stamp !== undefined && seen === stamp && Math.abs(now - readAt) < HOOKS_AGAIN_MS) return

    const got = await loadHarness(sys, office)
    // `none` is an office without a harness: no hooks. A copy that is no copy, and one whose `hooks` nobody can use,
    // are the same thing here: what is in force is not known, which is never "no hooks".
    // A copy that is gone is that too, once this session read hooks from it or could not read it: the office never
    // takes its copy away (an emptied one stays a file), so a copy that vanished was removed by something else, or
    // is being written this moment. The hooks it held may be guards.
    const gone = got.state === 'none' && (hooks.length > 0 || unread)
    const list = gone ? undefined : got.state === 'none' ? [] : got.state === 'ok' ? hooksOf(deps.apart === true ? byName(got.harness) : got.harness) : undefined

    if (list === undefined) {
      stamp = undefined
      unread = deps.closed

      return
    }

    const text = JSON.stringify(list)

    if (text !== kept) left = []

    hooks = list
    kept = text
    guards = guardedTools(list, seat)
    unread = false
    stamp = seen
    readAt = now
  }

  async function leave(hook: Hook, verdict: HookVerdict): Promise<void> {
    if (!('line' in verdict)) return

    const key = `${hook.id}:${verdict.reason}`

    if (left.includes(key)) return

    left = [...left, key]

    try {
      await deps.line({ at: await sys.now(), hook: hook.id, about: verdict.about, reason: verdict.reason, line: verdict.line })
    } catch (error) {
      sys.log(`a line of hook ${hook.id} could not be left: ${String(error)}`)
    }
  }

  // The command is started by its words as they are: no shell, and nothing of the tool call on its command line.
  // What the call holds goes to its standard input, one line. In a member's run it inherits that run's environment
  // (none is passed here): it cannot push, and a Claude session it starts does nothing.
  //
  // It is started in the office's own folder (`hookHome`), never in the session's working folder. That folder is the
  // model's: a member writes in its repository, and a shell tool moves the session wherever the model says. A word
  // of the command that is no full path is looked for from the folder the command starts in: a script
  // (`node check.js`), and on Windows the program itself (a bare `node` is looked for in that folder before the
  // search path). Started in the model's folder, a guard would run whatever the model put there under that name, and
  // a helper would run it outside Crew's own guard. Where the session works is told on the standard input (`cwd`).
  // not run: where a real system looks for a bare program name was never watched.
  const home = officePaths(office).hookHome

  async function run(hook: Hook, line: string): Promise<HookVerdict> {
    const ran = await sys.exec([...hook.run], { cwd: home, timeoutMs: secondsOf(hook) * 1000, stdin: line })
    const end: HookEnd = ran.failed ?? (ran.code === -1 ? 'start' : { code: ran.code })

    return hookEnd(hook, seat, end, ran.stdout, ran.stderr)
  }

  async function before(call: ToolCall, looked = false): Promise<{ deny?: string; notes: string[] }> {
    const notes: string[] = []

    if (ownTool(call.tool)) return { notes }
    if (!looked) await look()

    // The copy could not even be looked at. A member's session: what is in force is not known, so the call is
    // refused whatever the tool. The manager's terminal: the kind decides, by the list that was last read.
    if (blind) return deps.closed || isGuarded(guards, call.tool) ? { deny: HOOKS_CLOSED, notes: [] } : { notes }

    try {
      if (unread) return { deny: HOOKS_CLOSED, notes: [] }
      if (hooks.length === 0) return { notes }

      const applying = hooksFor(hooks, { seat, when: 'before', tool: call.tool, input: call.input })

      if (applying.length === 0) return { notes }

      const told = { seat, when: 'before' as const, tool: call.tool, input: call.input, cwd: call.cwd }
      // A helper reads the call with its long texts cut. A guard reads it whole, and when it cannot be shown whole
      // the guard is not started and the call is refused: a guard never judges a call by a part of it.
      const cut = applying.some(hook => hook.kind !== 'guard') ? `${hookInput(told)}\n` : ''
      const whole = applying.some(hook => hook.kind === 'guard') ? guardInput(told) : undefined

      // In the order of their ids; the first refusal ends it.
      for (const hook of applying) {
        const verdict = hook.kind !== 'guard' ? await run(hook, cut) : whole === undefined ? hookEnd(hook, seat, 'size', '', '') : await run(hook, `${whole}\n`)

        await leave(hook, verdict)

        if (verdict.does === 'refuse') return { deny: verdict.text, notes: [] }
        if (verdict.does === 'note') notes.push(verdict.text)
      }

      return { notes }
    } catch (error) {
      // Fail closed by kind (G8): the hooks could not be worked out for this call. A tool that has a guard for this
      // seat is refused, in the manager's terminal too; a tool that has only helpers goes on.
      sys.log(`the hooks of ${seat} broke on ${call.tool}: ${String(error)}`)

      return isGuarded(guards, call.tool) ? { deny: HOOKS_CLOSED, notes: [] } : { notes }
    }
  }

  async function after(call: ToolCall, error: boolean): Promise<string[]> {
    const notes: string[] = []

    if (ownTool(call.tool) || hooks.length === 0) return notes

    try {
      // By the list the call was judged by before it ran: nothing is read again here.
      const applying = hooksFor(hooks, { seat, when: 'after', tool: call.tool, input: call.input })

      if (applying.length === 0) return notes

      const line = `${hookInput({ seat, when: 'after', tool: call.tool, input: call.input, cwd: call.cwd, error })}\n`

      for (const hook of applying) {
        const verdict = await run(hook, line)

        await leave(hook, verdict)

        if (verdict.does === 'note') notes.push(verdict.text)
      }
    } catch (failure) {
      // Only helpers run here, and the tool has run: nothing is refused and nothing is withheld.
      sys.log(`the hooks of ${seat} broke after ${call.tool}: ${String(failure)}`)
    }

    return notes
  }

  return { look, before, after, guarded: tool => isGuarded(guards, tool) }
}
