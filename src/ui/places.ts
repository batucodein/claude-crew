// The pane's presses about positions (PROTOCOL 21): whom a member stands under, a new submanager, its members with their
// boxes, and who takes over when one goes. Each does what the typed command does, through the same function of the office.

import type { Ask } from '../core/asks'
import { leadName } from '../core/circles'
import { MANAGER } from '../core/types'
import type { PaneUi, View } from '../core/types'
import type { Office } from '../host/host'
import { nameKey, pickerKey } from './keys'
import type { PaneActions } from './pane'
import type { Hand } from './rights'

export type PlacesPort = {
  office: () => Pick<Office, 'move' | 'hand' | 'submanager' | 'fire'> | undefined
  view: () => View | undefined
  /** Stores where the boss is, then hands the keyboard to a button of the drawing that comes of it. */
  moved: (change: (was: PaneUi) => PaneUi, hand?: (now: PaneUi) => Hand | undefined) => void
  /** Shows an answer when it is there; one that names a command stays in the transcript. */
  told: (line: Promise<string>) => void
  /** Puts a question with these answers to the boss: what they answered, undefined for none. `undone`: what was then not done. */
  asked: (question: string, labels: string[], undone: string) => Promise<string | undefined>
  confirmed: (ask: Ask, undone: string) => Promise<boolean>
  /** Runs work that may take minutes, and answers in time. */
  running: (name: string, go: () => Promise<string>) => Promise<string>
  /** Outlives one drawing. `ahead`: where a member will stand once the office has done the tick that it was handed and has not answered yet. */
  memo: { ahead?: { seat: string; lead: string } | undefined }
}

/** How many submanagers the question who takes over names as answers of their own: the engine's dialog has room for four. Another one is typed. */
const NAMED = 2
const CANCEL = 'Cancel'

/**
 * Who takes over from a submanager: the manager where there is no other one, else what the boss picks or types. A name that
 * is no submanager's goes to the office too, whose answer says so. Undefined: they closed the question, or named nobody.
 */
async function successor(port: PlacesPort, name: string, others: readonly string[], team: readonly string[]): Promise<string | undefined> {
  if (others.length === 0) return MANAGER

  const more = others.slice(NAMED)
  const question = [`Fire ${name}. Who takes over${team.length === 0 ? '' : ` ${team.length > 4 ? `${team.slice(0, 3).join(', ')} and ${team.length - 3} more` : team.join(', ')}`}?`, ...(more.length === 0 ? [] : [`Or type one: ${more.join(', ')}`])].join('\n')
  const answer = (await port.asked(question, [CANCEL, leadName(MANAGER), ...others.slice(0, NAMED)], `${name} is not fired`))?.trim()

  if (answer === leadName(MANAGER) || answer === MANAGER) return MANAGER

  return answer === '' || answer === CANCEL ? undefined : answer
}

export function placeActs(port: PlacesPort): Pick<PaneActions, 'under' | 'tick' | 'naming' | 'named' | 'pickTeam' | 'handOver' | 'fireSub'> {
  const { moved, told } = port

  return {
    under: (seat, lead) => {
      const office = port.office()

      if (office !== undefined) told(office.move([seat], lead === '' ? MANAGER : lead))
    },
    tick: (seat, sub, was) => {
      const office = port.office()
      const { memo } = port

      if (office === undefined) return

      // The second of two quick presses reads what the first one asked for: read from the drawing, both would ask for the same.
      const now = memo.ahead?.seat === seat ? memo.ahead.lead : port.view()?.rows.find(row => row.name === seat)?.lead
      const ahead = { seat, lead: now === sub ? was : sub }
      const answer = office.move([seat], ahead.lead)
      const settled = (): void => {
        if (memo.ahead === ahead) memo.ahead = undefined
      }

      memo.ahead = ahead
      void answer.then(settled, settled)
      told(answer)
    },
    // The field stands in the place of the picker and is asked for by its key: what is typed would else go to the prompt, and
    // Enter would send it. `Cancel` hands the keyboard back to a picker that is drawn anew.
    naming: on => moved(was => ({ ...was, naming: on, typing: '', amount: '', turn: was.turn + 1 }), now => (now.seat === '' ? undefined : { key: on ? nameKey(now.seat) : pickerKey(now.seat, 'under', now.turn) })),
    named: (seat, text) => {
      const office = port.office()
      const name = text.trim()

      if (office === undefined || name === '') return

      const answer = office.submanager(name, [seat])

      told(answer)
      // A name that cannot be leaves the field open, with the name in it to be corrected: the answer says why. The engine empties
      // the field at Enter and fills it only with another text than the one it was drawn with.
      void answer.then(line => moved(was => (was.seat !== seat ? was : line.startsWith(`${name} leads `) ? { ...was, naming: false, turn: was.turn + 1 } : { ...was, amount: was.amount === name ? `${name} ` : name }))).catch(() => undefined)
    },
    pickTeam: () => moved(was => ({ ...was, picking: was.picking === null ? Object.fromEntries((port.view()?.rows ?? []).filter(row => row.kind !== 'manager' && row.kind !== 'submanager' && row.dev !== true).map(row => [row.name, row.lead])) : null })),
    handOver: (seat, work) => {
      const office = port.office()

      if (office !== undefined) told(office.hand(seat, work))
    },
    fireSub: seat => {
      const rows = port.view()?.rows ?? []
      const others = rows.filter(row => row.kind === 'submanager' && row.name !== seat).map(row => row.name)

      void successor(port, seat, others, rows.find(row => row.name === seat)?.team ?? [])
        .then(async to => {
          const office = port.office()

          if (to === undefined || office === undefined) return

          const got = await office.fire(seat, to)

          if ('said' in got) return told(Promise.resolve(got.said))
          if (got.ask === undefined || (await port.confirmed(got.ask, `${seat} is not fired`))) told(port.running(seat, got.go))
        })
        .catch(() => undefined)
    },
  }
}
