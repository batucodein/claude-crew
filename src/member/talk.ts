// What the boss types in a member's own window, and the work that comes of it (PROTOCOL 21, 22). An order a submanager
// gives out of such a talk names no work item: the office opens one with these words on top, so that every work item
// begins with the boss or the manager. The same words are the proof of a note or a decision of theirs. Which prompts are
// in the running turn is told by the wiring (the rule is src/core/typed.ts); nothing here reads a file.

import { MANAGER } from '../core/types'
import type { CrewFile, Ledger } from '../core/types'
import { JOIN_WINDOW_MS, SAME_MOMENT_MS, begunWith, holds, seen } from '../core/typed'
import type { Seen } from '../core/typed'

export type Talk = {
  /** A prompt is on its way in. Answers how to take it back when it was dropped. */
  spoken: (text: string, at: number) => () => void
  /** The engine stored this prompt for the turn that comes: of several that waited for it each has a row, and the last one alone is that turn's text. */
  stored: (row: string, at: number) => void
  /** A turn begins with this text. */
  begins: (text: string, at: number) => void
  /** The engine stored this row in the turn that runs: a prompt it holds was folded into that turn. */
  joined: (row: string, at: number) => void
  /** The turn is over: its words prove nothing any more. What was typed since may be the turn that comes. */
  ends: () => void
  /** The prompts of the running turn and the mark of that talk; undefined when it holds none. */
  now: () => { mark: string; words: string[] } | undefined
}

/** The mark of a talk: other than that of every other talk of the seat, also after a new start of the session. */
function newMark(): string {
  return `${Date.now().toString(36)}${Math.floor(Math.random() * 36 ** 4).toString(36)}`
}

export function createTalk(make: () => string = newMark): Talk {
  // `turn`: the prompts of the turn that runs. `waiting`: those that entered and are in no turn yet. `rows`: what the
  // engine stored in the turn that runs and no prompt was found for: either of the two can come first.
  let turn: Seen[] = []
  let waiting: Seen[] = []
  let rows: Seen[] = []
  // The prompts the engine stored since the last turn began.
  let ahead: Seen[] = []
  let runs = false
  let mark = ''

  /** A prompt and the row that holds it: that prompt is in the turn. The later words of one turn go on with its talk. */
  function pair(): void {
    if (!runs) return

    for (const one of waiting) {
      const row = rows.find(other => other.at >= one.at - SAME_MOMENT_MS && other.at - one.at < JOIN_WINDOW_MS && holds(other.text, one.text))

      if (row === undefined) continue

      turn = [...turn, one]
      waiting = waiting.filter(other => other !== one)
      if (mark === '') mark = make()
    }

    rows = rows.filter(row => !turn.some(one => holds(row.text, one.text)))
  }

  return {
    spoken: (text, at) => {
      if (text.trim() === '') return () => undefined

      waiting = seen(waiting, text.trim(), at)

      const one = waiting[waiting.length - 1]

      pair()

      return () => {
        waiting = waiting.filter(other => other !== one)
        turn = turn.filter(other => other !== one)
      }
    },
    stored: (row, at) => {
      ahead = seen(ahead, row, at)
    },
    begins: (text, at) => {
      runs = true
      rows = []
      turn = begunWith(waiting, text, at, ahead)
      ahead = []
      waiting = waiting.filter(one => !turn.includes(one))
      // Another turn is another talk: what comes of it is another piece of work.
      mark = turn.length === 0 ? '' : make()
    },
    joined: (row, at) => {
      rows = seen(rows, row, at)
      pair()
    },
    ends: () => {
      runs = false
      turn = []
      rows = []
      mark = ''
    },
    now: () => (turn.length === 0 ? undefined : { mark, words: turn.map(one => one.text) }),
  }
}

/** The boss's words as an order carries them: each prompt whole, a line between two. (What is too long is cut where the line is read.) */
export function saidIn(words: readonly string[]): string {
  return words.join('\n\n')
}

/**
 * The books as they will be once the office has opened the work item of a talk: the item is open and the submanager has the
 * manager's order in it. What the order is judged by before it is written (`validate`).
 */
export function asTalk(seat: string, mark: string, crew: CrewFile, ledger: Ledger, now: number): { work: string; crew: CrewFile; ledger: Ledger } {
  const work = `talk-${mark}`

  return {
    work,
    crew: { ...crew, works: [...crew.works, { id: work, title: work, openedAt: now, closedAt: null, extraBudget: 0 }] },
    ledger: { ...ledger, open: [...ledger.open, { id: work, kind: 'order', from: MANAGER, to: seat, work, scope: work, ts: now, first: '', reminded: false }] },
  }
}
