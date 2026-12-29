// The questions the pane asks: the two before it compacts or clears a seat (design E10 and E12), which have one
// answer that goes on, and the one of the button `sync` (PROTOCOL 10 A sync of a member's core), which has two; the
// one the manager's tool `command` puts before a command that changes something (PROTOCOL 10 Commands through the
// manager), and what its model reads of the answer; and how the wiring reads what comes back. Pure. The words are
// the boss's to read: they are the design's, and those of the sync question are the row's own (src/core/coresync.ts).

import { safeLine } from './harness'
import { oneLine } from './text'
import { PLUGIN } from './types'

/** The engine's tool behind `$.ui.ask`: a question the mod raises is a call of it, like a question of the model. */
export const ASK_TOOL = 'AskUserQuestion'

/** A question and its two labels. Only `yes` goes on; `no`, any other answer and a closed dialog are a cancel. */
export type Ask = { question: string; yes: string; no: string }

/**
 * Its labels in the order the dialog shows them. A bare Enter picks the first one, so that is `no`: a button that was
 * pressed twice asks, and does nothing.
 */
export function askLabels(ask: Ask): string[] {
  return [ask.no, ask.yes]
}

export function compactAsk(seat: string): Ask {
  return { question: `Compact ${seat}? Its chat history is replaced by a summary.`, yes: 'Compact', no: 'Cancel' }
}

export function clearAsk(seat: string): Ask {
  return { question: `Clear ${seat}? It forgets its chat history. Its notes, its card and its open orders stay.`, yes: 'Clear', no: 'Cancel' }
}

/** Before an instruction or a hook of the boss's is dropped: which one, in its own words (`line`). */
export function dropAsk(what: 'instruction' | 'hook', id: number, line: string): Ask {
  return { question: `Drop ${what} ${id}? Are you sure?\n${line}`, yes: 'Drop', no: 'Cancel' }
}

/** Before a note, a shared note or a decision is dropped: which one, with its sentence. `whom`: whom a shared one or a decision is for, as its line says it. */
export function noteDropAsk(what: { of: string } | { list: 'shared' | 'decision'; whom: string }, n: number, says: string): Ask {
  const named = 'of' in what ? `note ${n} of ${what.of}` : what.list === 'shared' ? `shared note ${n} (${what.whom})` : `decision ${n} (${what.whom})`

  return { question: `Drop ${safeLine(named)}? Are you sure?\n${oneLine(safeLine(says), 200)}`, yes: 'Drop', no: 'Cancel' }
}

/** For how long the first answer about a work item that somebody still works on counts as the question. */
export const CLOSE_AGAIN_MS = 10 * 60_000

/** Whether a work item is closed now. `still`: who works on it (`stillWork` in src/core/circles.ts). `asked`: when it was last answered with `closeAgain`. */
export function closesNow(still: readonly string[], asked: number | undefined, now: number): boolean {
  return still.length === 0 || (asked !== undefined && now >= asked && now - asked <= CLOSE_AGAIN_MS)
}

/** The same as a question, where the boss closes it: typed, or by its button. */
export function closeAsk(work: string, still: readonly string[]): Ask {
  return { question: `${closeAgain(work, still).replace(/ Close it again .*$/, '')} Close it all the same?`, yes: 'Close', no: 'Cancel' }
}

/** The answer to the first close of an item that somebody still works on, as the manager's model reads it. */
export function closeAgain(work: string, still: readonly string[]): string {
  const names = still.length > 6 ? [...still.slice(0, 5), `${still.length - 5} more`] : [...still]
  const last = names.pop() ?? ''

  return `${names.length === 0 ? last : `${names.join(', ')} and ${last}`} still ${still.length === 1 ? 'has' : 'have'} to report on ${work}. Close it again to close it all the same.`
}

/**
 * The question of the button `sync` as a seat's row carries it (`SeatRow.core.ask`): its text, and the labels of its
 * answers. `now` is null where no run of the seat can be started now; the text then ends with the reason.
 */
export type SyncAsk = { question: string; now: string | null; later: string; no: string }

/**
 * The labels of that question in the order the dialog shows them: `no` (a bare Enter picks the first one), `now` (with
 * the price where the row knows one; left out where no run can be started now), `with its next mail`.
 */
export function syncLabels(ask: SyncAsk): string[] {
  return [ask.no, ...(ask.now === null ? [] : [ask.now]), ask.later]
}

/**
 * What the boss chose: `now` (a run of the seat is started for the sync), `later` (the sync rides the seat's next
 * mail), or undefined for a cancel. Only the exact label of one of the two goes on: `no`, a text he typed himself,
 * and the label `now` where it was not offered are a cancel, so nothing is ordered that he did not pick.
 */
export function syncPicked(ask: SyncAsk, answer: string): 'now' | 'later' | undefined {
  if (ask.now !== null && answer === ask.now) return 'now'

  return answer === ask.later ? 'later' : undefined
}

/**
 * A question the mod raised itself. The engine runs it as a tool call through the plugin's other hooks, so the mod's
 * own guard would judge it, and during a turn that team mail started it would refuse it like a question of the model.
 * `origin` is set by the engine alone, from where the call came: a model's question reads `engine` there.
 */
export function ownAsk(tool: string, origin: { plugin: string }): boolean {
  return tool === ASK_TOOL && origin.plugin === PLUGIN
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * The ask rejected because the boss closed its dialog: a cancel, with nothing to tell him. The engine's reason for a
 * dialog closed with Esc in a real terminal says `rejected` (measured), the test engine's says `dismissed`.
 */
export function dismissed(error: unknown): boolean {
  return /dismissed|rejected/i.test(reasonOf(error))
}

/** Why an ask that rejected for any other reason could not be answered, on one line: the engine's reason without its own lead-in (`crew: $.ui.ask: no answer (<reason>)`). */
export function askFailure(error: unknown): string {
  const reason = reasonOf(error)

  return oneLine(/no answer \((.*)\)\s*$/s.exec(reason)?.[1] ?? reason, 120)
}

// ---------------------------------------------------------------------------------------------------------------
// The question of the tool `command`
// ---------------------------------------------------------------------------------------------------------------

/**
 * The question before the manager's tool runs a command that changes something: the command as it will run, and the
 * labels in the dialog's order. `Cancel` comes first: a bare Enter picks the first label, and an Enter meant for his
 * next prompt must not say yes. `facts`: what the command would do that its words do not say, a line each.
 */
export function commandAsk(shown: string, facts: string[] = []): { question: string; labels: string[] } {
  return { question: [`Run /crew ${shown}?`, ...facts].join('\n'), labels: ['Cancel', 'Run'] }
}

/** The one label that runs the command. */
export const COMMAND_RUN = 'Run'

export const SAID_NO = 'NOT RUN: the boss said no.'
export const NO_AGAIN = 'NOT RUN: the boss said no to a crew command. Wait for their next prompt.'
export const ASK_ENDED = 'NOT RUN: the turn that asked has ended.'
export const NO_TERMINAL = 'this session has no terminal'

/** The boss could not be asked: the model is to give him the line to type. `reason` is on one line already. */
export function unasked(reason: string, shown: string): string {
  return `NOT RUN: the boss could not be asked (${reason}). Tell them the line to type: /crew ${shown}`
}

/**
 * What came back from that question, as the model reads it: `run` for the label `Run` alone. `no`: the boss said no
 * (`Cancel`, the dialog closed) or the question was rejected for another reason; no further question of the tool is
 * put until his next prompt. A text he typed himself is his words, not a no. `yes`: the label that runs it, where the
 * command has a question of its own.
 */
export function commandAnswer(answer: { picked: string } | { error: unknown }, shown: string, yes = COMMAND_RUN): { run: true } | { run: false; text: string; no: boolean } {
  if ('picked' in answer) {
    if (answer.picked === yes) return { run: true }
    if (answer.picked === 'Cancel') return { run: false, text: SAID_NO, no: true }

    return { run: false, text: `NOT RUN: the boss answered: ${oneLine(answer.picked, 200)}. They did not choose ${yes}: follow their words, and call again only if those ask for it.`, no: false }
  }

  if (dismissed(answer.error)) return { run: false, text: SAID_NO, no: true }

  return { run: false, text: unasked(askFailure(answer.error), shown), no: true }
}
