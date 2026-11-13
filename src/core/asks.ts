// The two questions the pane asks before it compacts or clears a seat (design E10 and
// E12), and how the wiring reads what comes back. Pure. The words are the boss's to read: they are the design's.

import { oneLine } from './text'
import { PLUGIN } from './types'

/** The engine's tool behind `$.ui.ask`: a question the mod raises is a call of it, like a question of the model. */
export const ASK_TOOL = 'AskUserQuestion'

/** A question and its two labels. Only `yes` goes on; `no`, any other answer and a closed dialog are a cancel. */
export type Ask = { question: string; yes: string; no: string }

export function compactAsk(seat: string): Ask {
  return { question: `Compact ${seat}? Its chat history is replaced by a summary.`, yes: 'Compact', no: 'Cancel' }
}

export function clearAsk(seat: string): Ask {
  return { question: `Clear ${seat}? It forgets its chat history. Its notes, its card and its open orders stay.`, yes: 'Clear', no: 'Cancel' }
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

/** The ask rejected because the boss closed its dialog: a cancel, with nothing to tell him. */
export function dismissed(error: unknown): boolean {
  return /dismissed/i.test(reasonOf(error))
}

/** Why an ask that rejected for any other reason could not be answered, on one line: the engine's reason without its own lead-in (`crew: $.ui.ask: no answer (<reason>)`). */
export function askFailure(error: unknown): string {
  const reason = reasonOf(error)

  return oneLine(/no answer \((.*)\)\s*$/s.exec(reason)?.[1] ?? reason, 120)
}
