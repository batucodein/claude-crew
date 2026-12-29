// What the office does around the rules of positions (src/core/circles.ts, PROTOCOL 21), with no files, no processes and
// no models: which function is asked when, in which order the books change, and who is told. The rules themselves are the
// real ones; only the steps between them stand here. Each function has the steps of one thing the office does, one after
// the other, so that the office's code can be read beside it.
//
// An office is changed in place, field by field, and nothing that lies in a field is ever changed: `{ ...office }` is a
// copy of the whole.

import { ALL, askInstead, ended, gaveOf, giverOf, hadBy, isGiven, isSub, keeperOf, leadOf, membersOf, needsPart, opened, passOn, put, sharedFor, staysBehind, stillWork, subsOf, superiorOf, workersOf } from '../../src/core/circles'
import type { Kept } from '../../src/core/circles'
import { findMember, raiseBudget, removeMember, tagFor, tagOf } from '../../src/core/config'
import { admissible, deliver, dropSeat, dropWork, firstPart, fold, remind } from '../../src/core/ledger'
import { validate } from '../../src/core/policy'
import { canLead, plan } from '../../src/core/schedule'
import { MANAGER, OFFICE } from '../../src/core/types'
import type { CrewFile, Draft, Envelope, HostFile, Ledger, Member, OpenItem, Ready, Runtime } from '../../src/core/types'
import { MINUTE, newWorld, SECOND } from './world'

/** More messages for a work item, for each submanager that gets its first part in it. */
export const PART_BUDGET = 20

/** One line a seat reads with its next mail (the manager: with its next turn). */
export type Told = { to: string; what: string; name?: string; work?: string; lead?: string; by?: string; held?: string[]; about?: string[]; item?: string }

export type Item = Kept & { id: string; boss: boolean; gone: boolean }
export type Proposal = { id: string; for: string[]; open: boolean; asked: string[] }

export type Office = {
  crew: CrewFile
  host: HostFile
  runtime: Runtime
  now: number
  /** Every envelope that was taken in: the outboxes. */
  posted: Record<string, Envelope>
  told: Told[]
  items: Record<string, Item>
  proposals: Record<string, Proposal>
  n: number
}

/** A crew at rest: services under the manager, the member that changes Crew, no submanager and no work. No count ends a day: the rules of positions are what is looked at. */
export function newOffice(services: string[]): Office {
  const many = 1_000_000
  const world = newWorld({
    members: [...services, { name: 'crew-dev', kind: 'custom', dev: true }],
    works: [],
    policy: { orderBudget: many, escalateBudget: many, workMessageBudget: many },
    modules: {},
  })

  return { crew: world.crew, host: world.host, runtime: world.runtime, now: world.now, posted: {}, told: [], items: {}, proposals: {}, n: 1 }
}

// ---------------------------------------------------------------------------------------------------------------
// Mail
// ---------------------------------------------------------------------------------------------------------------

function tell(o: Office, to: string, what: string, more: Partial<Told> = {}): void {
  if (to === MANAGER || findMember(o.crew, to) !== undefined) o.told = [...o.told, { to, what, ...more }]
}

const ledgerOf = (o: Office): Ledger => o.host.ledger
const setLedger = (o: Office, ledger: Ledger): void => void (o.host = { ...o.host, ledger })

function queue(o: Office, seat: string, change: (mail: Envelope[]) => Envelope[]): void {
  o.host = { ...o.host, pending: { ...o.host.pending, [seat]: change(o.host.pending[seat] ?? []) } }
}

/** Whether somebody may send this now: what the send tool answers, '' for sent. Nothing is written. */
export function refusal(o: Office, from: string, draft: Omit<Draft, 'from'>): string {
  const verdict = check(o, from, draft)

  return verdict.ok ? '' : verdict.reason
}

function check(o: Office, from: string, draft: Omit<Draft, 'from'>): ReturnType<typeof validate> {
  return validate({ ...draft, from }, { from, crew: o.crew, ledger: ledgerOf(o), recent: [], now: o.now, able: seat => canLead(o, seat) })
}

/** The send tool: the rules, then the line in the outbox, which the office takes in. The envelope, or why it was not sent. */
export function send(o: Office, from: string, draft: Omit<Draft, 'from'>): Envelope | string {
  const verdict = check(o, from, draft)

  return verdict.ok ? write(o, from, verdict.draft) : verdict.reason
}

function write(o: Office, owner: string, ready: Ready): Envelope {
  const n = (ledgerOf(o).seq[owner] ?? 0) + 1

  o.now += SECOND

  return take(o, owner, { ...ready, id: `${tagOf(o.crew, owner)}${n}`, n, ts: o.now })
}

/** One envelope read from an outbox. */
function take(o: Office, owner: string, written: Envelope): Envelope {
  // Who reads a report or a question is looked up now, not when it was written: the piece may have another giver.
  const env = written.kind === 'report' || written.kind === 'escalate' ? { ...written, to: superiorOf(o.crew, ledgerOf(o), written.from, written.work) } : written
  const refused = admissible(ledgerOf(o), env, o.crew)

  if (refused !== undefined) throw new Error(`#${env.id} ${env.kind} from ${env.from} to ${env.to}: ${refused}`)

  // Raised before it is counted: the order that needs the room must not be the one that ends it.
  if (firstPart(ledgerOf(o), env, o.crew)) {
    const raised = raiseBudget(o.crew, env.work ?? '', PART_BUDGET)

    if ('error' in raised) throw new Error(raised.error)

    o.crew = raised
  }

  const before = ledgerOf(o)

  setLedger(o, fold(before, env, o.crew, owner))
  o.posted = { ...o.posted, [env.id]: env }
  queue(o, env.to, mail => [...mail, env])
  changedHands(o, before)

  // It stepped in for one service of a module: the submanager reads one line and is not woken.
  if (env.kind === 'order' && env.from === MANAGER && leadOf(o.crew, env.to) !== MANAGER) tell(o, leadOf(o.crew, env.to), 'the manager ordered your member', { name: env.to, work: env.work })

  return env
}

/** After the books changed: whoever led a piece, leads it now, or works on it is told; the questions that have another reader go into that one's queue. */
function changedHands(o: Office, before: Ledger): void {
  for (const item of ledgerOf(o).open) {
    if (item.kind === 'order') {
      const was = before.open.find(one => one.kind === 'order' && one.to === item.to && one.work === item.work)

      if (was === undefined || giverOf(was) === giverOf(item)) continue

      tell(o, giverOf(was), 'work taken over', { name: item.to, work: item.work, by: giverOf(item) })
      tell(o, giverOf(item), 'work given', { name: item.to, work: item.work })
      tell(o, item.to, 'your work is led by', { work: item.work, by: giverOf(item) })
      reportsFollow(o, giverOf(was), giverOf(item), env => env.from === item.to && env.work === item.work)
    }

    const asked = item.kind === 'escalate' ? before.open.find(one => one.id === item.id) : undefined

    if (asked !== undefined && asked.to !== item.to) questionTo(o, item, asked.to)
  }
}

/** Reports the one that led the piece has not read are read by the one that leads it now. */
function reportsFollow(o: Office, from: string, to: string, which: (env: Envelope) => boolean): void {
  const moving = (o.host.pending[from] ?? []).filter(env => env.kind === 'report' && which(env))

  if (moving.length === 0) return

  queue(o, from, mail => mail.filter(env => !moving.includes(env)))
  queue(o, to, mail => [...mail, ...moving.map(env => ({ ...env, to }))])
}

/** The envelope of a question goes to its reader; one that was read before is looked up where it was sent. */
function questionTo(o: Office, item: OpenItem, from: string, passed?: string): void {
  const env = o.posted[item.id]

  if (env === undefined) throw new Error(`no envelope of #${item.id}`)

  queue(o, from, mail => mail.filter(one => one.id !== item.id))
  queue(o, item.to, mail => [...mail.filter(one => one.id !== item.id), { ...env, to: item.to, ...(passed === undefined ? {} : { passed }) }])
}

// ---------------------------------------------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------------------------------------------

/** A seat reads its whole queue and says nothing. */
function reads(o: Office, seat: string): void {
  setLedger(o, deliver(ledgerOf(o), o.host.pending[seat] ?? [], seat, o.now))
  queue(o, seat, () => [])
}

/** Everybody who leads reads its mail, a quarter of an hour goes by, and the office looks after what is owed. */
export function later(o: Office): void {
  for (const seat of [MANAGER, ...subsOf(o.crew).filter(sub => canLead(o, sub))]) reads(o, seat)

  o.now += 16 * MINUTE

  for (const action of plan(o)) {
    if (action.do === 'write') write(o, OFFICE, action.draft)
    if (action.do === 'remind') setLedger(o, remind(ledgerOf(o), action.ids))
    if (action.do === 'tell') o.host = { ...o.host, told: [...o.host.told, action.key] }
    if (action.do === 'drop') queue(o, action.seat, mail => mail.filter(env => !action.ids.includes(env.id)))
    if (action.do === 'pass') passUp(o, action.seat, action.ids)
  }
}

/** What a submanager did not answer goes to the manager, with its name. */
function passUp(o: Office, seat: string, ids: string[]): void {
  setLedger(o, askInstead(ledgerOf(o), ids, MANAGER))
  for (const item of ledgerOf(o).open) if (item.kind === 'escalate' && ids.includes(item.id)) questionTo(o, item, seat, seat)
  reportsFollow(o, seat, MANAGER, env => ids.includes(env.id))
  tell(o, MANAGER, 'a question', { name: seat })
}

// ---------------------------------------------------------------------------------------------------------------
// Work items
// ---------------------------------------------------------------------------------------------------------------

export function openItem(o: Office): string {
  const id = `W-${o.n++}`

  o.crew = { ...o.crew, works: [...o.crew.works, { id, title: id, openedAt: o.now, closedAt: null, extraBudget: 0 }] }

  return id
}

/** Closing names who still works; only on a second word it closes all the same. */
export function closeItem(o: Office, work: string, anyway = false): string[] {
  const left = stillWork(ledgerOf(o), work)

  if (left.length > 0 && !anyway) return left

  setLedger(o, dropWork(ledgerOf(o), work))
  o.host = { ...o.host, pending: Object.fromEntries(Object.entries(o.host.pending).map(([seat, mail]) => [seat, mail.filter(env => env.work !== work)])) }
  o.crew = { ...o.crew, works: o.crew.works.map(one => (one.id === work ? { ...one, closedAt: o.now } : one)) }

  return []
}

// ---------------------------------------------------------------------------------------------------------------
// Changes of position
// ---------------------------------------------------------------------------------------------------------------

/** Decisions that hold in the module it leaves and do not go along: whoever takes it over is told. */
const behind = (o: Office, name: string, was: string): string[] => Object.values(o.items).filter(item => !item.gone && staysBehind(item, name, was)).map(item => item.id)

function movedLines(o: Office, name: string, was: string, to: string): void {
  if (was === to) return

  tell(o, was, 'left', { name })
  tell(o, to, 'joined', { name, held: behind(o, name, was) })
  tell(o, name, 'you stand under', { lead: to })
}

/** These members stand under `to` from now on. Nothing else is written. */
export function move(o: Office, names: string[], to: string): void {
  const was = names.map(name => leadOf(o.crew, name))

  o.crew = { ...o.crew, modules: put(o.crew, names, to) }
  names.forEach((name, at) => movedLines(o, name, was[at] ?? MANAGER, to))
  bring(o)
}

/** The file of positions was changed by hand: whoever stands elsewhere than when the office last looked is told as after a move. */
export function caughtUp(o: Office, before: Record<string, string>): void {
  for (const name of workersOf(o.crew)) movedLines(o, name, before[name] ?? MANAGER, leadOf(o.crew, name))

  bring(o)
}

/** A submanager that work was handed to gets a part of the item, in the manager's name, where it has none. */
function partIn(o: Office, seat: string, work: string): void {
  if (needsPart(o.crew, ledgerOf(o), seat, work)) write(o, OFFICE, { from: MANAGER, to: seat, kind: 'order', work, text: `Lead what your members do in ${work}.`, auto: true })
}

/** Pieces of work get another giver. */
function handOver(o: Office, ids: string[], to: string): void {
  const before = ledgerOf(o)

  setLedger(o, passOn(before, ids, to).ledger)
  changedHands(o, before)
}

/** Running work goes to whom the member stands under. */
export function hand(o: Office, name: string, work: string): void {
  const to = leadOf(o.crew, name)
  const ids = ledgerOf(o).open.filter(item => item.kind === 'order' && item.to === name && item.work === work).map(item => item.id)

  handOver(o, ids, to)
  partIn(o, to, work)
}

/** A submanager goes and `to` takes over. The books first, then the positions, then the roster: an office that ends in between has lost no work. */
export function fire(o: Office, name: string, to: string): void {
  const team = membersOf(o.crew, name)
  const gave = gaveOf(ledgerOf(o), name)
  const parts = ledgerOf(o).open.filter(item => item.kind === 'order' && item.to === name)

  handOver(o, gave.map(item => item.id), to)

  // Its members' questions about no piece of its own.
  const before = ledgerOf(o)
  const asked = before.open.filter(item => item.kind === 'escalate' && item.to === name)

  setLedger(o, askInstead(askInstead(before, asked.filter(item => item.from !== to).map(item => item.id), to), asked.filter(item => item.from === to).map(item => item.id), MANAGER))
  changedHands(o, before)
  reportsFollow(o, name, to, () => true)

  for (const work of new Set([...parts, ...gave].map(item => item.work ?? ''))) partIn(o, to, work)

  setLedger(o, dropSeat(ledgerOf(o), name))
  o.crew = { ...o.crew, modules: ended(o.crew, name, to) }
  gone(o, name)

  for (const one of team) tell(o, one, 'you stand under', { lead: to })
  // Where nobody stood in the module any more, what was made for it is read by nobody: whoever takes over decides about it.
  tell(o, to, 'took over', { name, about: Object.values(o.items).filter(item => !item.gone && item.for.includes(name)).map(item => item.id) })
  if (to !== MANAGER) tell(o, MANAGER, 'took over', { name, by: to })
  bring(o)
}

/** A member is let go: whoever gave it work gives it anew, and whom it stood under hears of it. */
export function letGo(o: Office, name: string): void {
  const lead = leadOf(o.crew, name)
  const owed = ledgerOf(o).open.filter(item => item.kind === 'order' && item.to === name)

  setLedger(o, dropSeat(ledgerOf(o), name))
  gone(o, name)
  for (const item of owed) tell(o, giverOf(item), 'let go', { name, work: item.work })
  if (lead !== MANAGER) tell(o, lead, 'let go', { name })
  bring(o)
}

function gone(o: Office, name: string): void {
  const left = removeMember(o.crew, name)

  if ('error' in left) throw new Error(left.error)

  const { [name]: _mail, ...pending } = o.host.pending

  o.crew = left
  o.host = { ...o.host, pending }
}

function seated(o: Office, name: string, kind: Member['kind']): void {
  const member: Member = { name, kind, root: `/code/${name}`, sessionId: `s-${name}-${o.n++}`, tag: tagFor(name, o.crew), hiredAt: o.now, started: true, paused: false, settings: {} }

  o.crew = { ...o.crew, members: [...o.crew.members, member] }
}

/** A service is hired, into a module or not. The positions are written first: a seat is never under nobody it was not put under. */
export function hire(o: Office, name: string, to: string): void {
  o.crew = { ...o.crew, modules: put(o.crew, [name], to) }
  seated(o, name, 'service')
  if (to !== MANAGER) tell(o, to, 'joined', { name, held: [] })
  bring(o)
}

/** A submanager is made. A name that was used before is the same module again, with its notes and decisions. */
export function make(o: Office, name: string): void {
  o.crew = { ...o.crew, modules: opened(o.crew, name) }
  seated(o, name, 'custom')
  bring(o)
}

export function pause(o: Office, name: string, paused: boolean): void {
  o.crew = { ...o.crew, members: o.crew.members.map(member => (member.name === name ? { ...member, paused } : member)) }
}

// ---------------------------------------------------------------------------------------------------------------
// Notes and decisions
// ---------------------------------------------------------------------------------------------------------------

/** What a seat is given of them, by their ids. */
export function givenTo(o: Office, seat: string): string[] {
  return Object.values(o.items).filter(item => !item.gone && isGiven(o.crew, ledgerOf(o), seat, item)).map(item => item.id)
}

export function share(o: Office, whom: string[]): string {
  const id = `s${o.n++}`

  o.items = { ...o.items, [id]: { id, what: 'shared', for: sharedFor(o.crew, whom), boss: false, gone: false } }

  return id
}

/** `boss`: a decision of theirs carries the names of those who have it that day; one that replaces another reaches whoever had that one. */
export function decide(o: Office, whom: string[], boss: boolean, replaces?: string): string {
  const id = `d${o.n++}`
  const old = replaces === undefined ? undefined : o.items[replaces]
  const kept: Kept = { what: 'decision', for: whom }

  o.items = {
    ...o.items,
    ...(old === undefined ? {} : { [old.id]: { ...old, gone: true } }),
    [id]: { ...kept, id, boss, gone: false, ...(boss ? { had: hadBy(o.crew, ledgerOf(o), kept, old) } : {}) },
  }

  return id
}

export function propose(o: Office, whom: string[]): string {
  const id = `p${o.n++}`

  o.proposals = { ...o.proposals, [id]: { id, for: whom, open: true, asked: [] } }
  bring(o)

  return id
}

export function answered(o: Office, id: string): void {
  const proposal = o.proposals[id]

  if (proposal !== undefined) o.proposals = { ...o.proposals, [id]: { ...proposal, open: false } }
}

/** Whoever would keep it is told of a proposal once, and the next one when that changes. */
function bring(o: Office): void {
  for (const proposal of Object.values(o.proposals)) {
    const judge = keeperOf(o.crew, { what: 'proposal', for: proposal.for })

    if (!proposal.open || proposal.asked.includes(judge)) continue

    o.proposals = { ...o.proposals, [proposal.id]: { ...proposal, asked: [...proposal.asked, judge] } }
    tell(o, judge, 'a proposal', { item: proposal.id })
  }
}

export { ALL, isSub }
