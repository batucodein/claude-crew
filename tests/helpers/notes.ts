// What the tests of the crew's memory share: a crew with or without submanagers, a ledger with the orders a test needs,
// and notes by the few words that matter to a rule.

import { newCrew } from '../../src/core/config'
import { newLedger } from '../../src/core/ledger'
import { emptyMemory } from '../../src/core/notes'
import type { Memory, Note, NotesState } from '../../src/core/notes'
import { MANAGER } from '../../src/core/types'
import type { Card, CrewFile, Ledger, Member, Modules, OpenItem, Work } from '../../src/core/types'

/** 2026-12-26 15:04 UTC: a moment as a note's file holds it, without seconds. */
export const DAY = Date.UTC(2026, 11, 26, 15, 4)
export const HOUR = 3_600_000
export const OFFICE = '/office'

export function memberOf(name: string, more: Partial<Member> = {}): Member {
  return { name, kind: 'service', root: `/office/members/${name}/repo`, sessionId: `id-${name}`, tag: name.slice(0, 2), hiredAt: 1, started: true, paused: false, settings: {}, source: `/code/${name}`, owns: '', base: 'main', worktree: `/office/members/${name}/repo`, ...more }
}

/** `modules`: each submanager with its members; it is on the team beside them. Without it the crew is flat. The member that changes Crew is always there. */
export function crewOf(names: string, modules?: Modules, more: Partial<CrewFile> = {}): CrewFile {
  const subs = Object.keys(modules ?? {}).filter(name => !name.startsWith('-'))
  const custom = (name: string): Member => ({ name, kind: 'custom', root: `/office/members/${name}`, sessionId: `id-${name}`, tag: `${name.slice(0, 2)}x`, hiredAt: 1, started: true, paused: false, settings: {}, job: 'x' })

  return {
    ...newCrew('shop', 'boss-id', 1),
    members: [...names.split(' ').map(name => memberOf(name)), ...subs.map(custom), { ...custom('crew-dev'), dev: true }],
    // A name with a dash in front is a module that is gone: it has a list and no seat.
    ...(modules === undefined ? {} : { modules: Object.fromEntries(Object.entries(modules).map(([name, list]) => [name.replace(/^-/, ''), list])) }),
    ...more,
  }
}

/** The crew most tests stand on: two modules, and `auth` directly under the manager. */
export function shop(modules: Modules = { billing: ['payments', 'invoices'], sales: ['orders', 'cart'] }, more: Partial<CrewFile> = {}): CrewFile {
  return crewOf('payments invoices orders cart auth', modules, more)
}

let ids = 0

export function item(more: Partial<OpenItem> & { to: string }): OpenItem {
  ids += 1

  return { id: `x${ids}`, kind: 'order', from: MANAGER, work: 'W-3', scope: more.work ?? 'W-3', ts: DAY, first: 'Do it', reminded: false, ...more }
}

export function books(...open: OpenItem[]): Ledger {
  return { ...newLedger(), open }
}

export function work(id: string, title: string, more: Partial<Work> = {}): Work {
  return { id, title, openedAt: Number(id.slice(2)), closedAt: null, extraBudget: 0, ...more }
}

export function card(name: string, purpose: string): Card {
  return { name, kind: 'service', purpose, stack: '', owns: [], provides: [], consumes: [], askMe: [], updatedAt: 1 }
}

function bare(what: Note['what'], seat: string, n: number, says: string, more: Partial<Note>): Note {
  return { what, seat, n, says, why: '', where: '', for: [], said: '', had: [], from: { seat: seat === '' ? MANAGER : seat, work: '', at: DAY + n * 60_000, commit: '', by: '' }, ...more }
}

export function own(seat: string, n: number, more: Partial<Note> = {}): Note {
  return bare('own', seat, n, `${seat} knows ${n}.`, more)
}

/** `from`: the member's note it was made from, as `orders 14`. */
export function shared(n: number, whom: string, from = '', more: Partial<Note> = {}): Note {
  const [seat = MANAGER, number] = from === '' ? [MANAGER] : from.split(' ')

  return bare('shared', '', n, `Everybody knows ${n}.`, { for: whom.split(' '), from: { seat, ...(number === undefined ? {} : { n: Number(number) }), work: '', at: DAY + n * 60_000, commit: '', by: '' }, ...more })
}

export function decision(n: number, whom: string, more: Partial<Note> = {}): Note {
  return bare('decision', '', n, `It is so ${n}.`, { for: whom.split(' '), ...more })
}

/** The memory these notes make. `state` and `dropped` (`orders 6`: dropped by its writer at that time) as far as a test has any. */
export function memoryOf(notes: readonly Note[], more: { state?: Partial<NotesState>; dropped?: Record<string, number>; old?: string[] } = {}): Memory {
  const memory = emptyMemory()
  const seats = [...new Set(notes.filter(note => note.what === 'own').map(note => note.seat))]
  const dropped: Memory['dropped'] = {}

  for (const [ref, at] of Object.entries(more.dropped ?? {})) {
    const [seat = '', n = ''] = ref.split(' ')

    dropped[seat] = { ...dropped[seat], [n]: { at } }
  }

  return {
    ...memory,
    own: Object.fromEntries(seats.map(seat => [seat, notes.filter(note => note.what === 'own' && note.seat === seat)])),
    dropped,
    shared: notes.filter(note => note.what === 'shared'),
    decisions: notes.filter(note => note.what === 'decision'),
    state: { ...memory.state, ...more.state },
    old: more.old ?? [],
  }
}
