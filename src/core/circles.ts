// Who stands under whom (PROTOCOL 21), and all that follows from it. A crew may have submanagers: a submanager is a
// custom member that `.crew/modules.json` names, with the members of its module. Nothing else stores a position. Who is
// given a note, who keeps it, who gives work and who gets a report is worked out from here each time, so that a move
// writes one thing and can be taken back without a trace. Pure; imports nothing but the shapes.
//
// Three rules carry everything:
//   1. Work stays with whoever gave it until it is reported done: the report and the questions about it go there.
//   2. New work comes from whom a member stands under. The manager may step in, and is then the one who gave it.
//   3. A note for others stands in one list, a module's or everybody's, and stays there: whoever stands in the module is
//      given it. A decision holds for whom it was made: a member by its name, a module, or all. What the boss decided
//      goes on holding for everybody who was given it that day.

import { MANAGER, OFFICE, ONBOARD } from './types'
import type { CrewFile, Ledger, Member, Modules, OpenItem } from './types'

/** Whom a note or a decision for everybody names. */
export const ALL = 'all'

type Crew = Pick<CrewFile, 'members' | 'modules'>

function seatOf(crew: Crew, name: string): Member | undefined {
  return crew.members.find(member => member.name === name)
}

function listOf(crew: Crew, name: string): readonly string[] | undefined {
  return crew.modules !== undefined && Object.hasOwn(crew.modules, name) ? crew.modules[name] : undefined
}

// ---------------------------------------------------------------------------------------------------------------
// Positions
// ---------------------------------------------------------------------------------------------------------------

/** Whether this seat leads a module: a custom member that the file of positions names. (A name there without a seat is a module that is gone.) */
export function isSub(crew: Crew, name: string): boolean {
  const member = seatOf(crew, name)

  return member !== undefined && leads(crew, member)
}

// The same of a seat that is at hand. These functions are asked for every note and every member of a crew, on each look
// of the office: none of them looks a seat up again that it holds.
function leads(crew: Crew, member: Member): boolean {
  return member.kind === 'custom' && member.dev !== true && listOf(crew, member.name) !== undefined
}

/** The submanagers, in the order of the team. */
export function subsOf(crew: Crew): string[] {
  return crew.modules === undefined ? [] : crew.members.filter(member => leads(crew, member)).map(member => member.name)
}

/** Whom a seat stands under: a submanager, or the manager. One level only: a submanager stands under the manager, and so does the member that changes Crew. */
export function leadOf(crew: Crew, name: string): string {
  const member = seatOf(crew, name)

  if (crew.modules === undefined || member === undefined || member.dev === true || leads(crew, member)) return MANAGER

  return crew.members.find(one => leads(crew, one) && listOf(crew, one.name)?.includes(name) === true)?.name ?? MANAGER
}

/** How a sentence names whoever leads: `the manager`, or a submanager by its name. */
export function leadName(lead: string): string {
  return lead === MANAGER ? 'the manager' : lead
}

/** The members that do the work, in the order of the team: neither a submanager nor the member that changes Crew. */
export function workersOf(crew: Crew): string[] {
  return crew.members.filter(member => member.dev !== true && !leads(crew, member)).map(member => member.name)
}

/** The members that stand directly under this submanager, or under the manager. */
export function membersOf(crew: Crew, lead: string): string[] {
  const list = lead === MANAGER ? undefined : (listOf(crew, lead) ?? [])

  return workersOf(crew).filter(name => list?.includes(name) !== false && leadOf(crew, name) === lead)
}

/**
 * The file of positions made sound for this crew: names only, each member under one submanager that is there (the first
 * one that lists it), no submanager and not the member that changes Crew in a list. What an old module lists is kept as
 * it is: it says whom the notes and decisions of that time mean. Undefined: this is no file of positions.
 */
export function readModules(raw: unknown, crew: Crew): Modules | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined

  const modules: Modules = {}

  for (const [name, list] of Object.entries(raw)) {
    if (!SEAT.test(name) || name in Object.prototype || !Array.isArray(list)) return undefined

    modules[name] = [...new Set(list.filter((one): one is string => typeof one === 'string' && SEAT.test(one)))]
  }

  const whole = { members: crew.members, modules }
  const taken = new Set<string>()

  for (const sub of subsOf(whole)) {
    modules[sub] = (modules[sub] ?? []).filter(one => {
      if (taken.has(one) || isSub(whole, one) || seatOf(crew, one)?.dev === true) return false

      taken.add(one)

      return true
    })
  }

  return modules
}

// The pattern of a seat's name (`seatShaped` in config.ts, which imports this file).
const SEAT = /^[a-z][a-z0-9-]{1,23}$/

/** These members stand under `to` now: a submanager, or the manager. */
export function put(crew: Crew, names: readonly string[], to: string): Modules {
  const subs = subsOf(crew)
  const modules: Modules = Object.fromEntries(Object.entries(crew.modules ?? {}).map(([name, list]) => [name, subs.includes(name) ? list.filter(one => !names.includes(one)) : [...list]]))

  if (to !== MANAGER) modules[to] = [...(modules[to] ?? []), ...names]

  return modules
}

/** A new module, or one of that name again: it begins empty, and what was written for it is its own again. */
export function opened(crew: Crew, name: string): Modules {
  return { ...(crew.modules ?? {}), [name]: [] }
}

/** A submanager goes and `to` takes over. The name keeps its list: from now on it means whoever stood there. */
export function ended(crew: Crew, name: string, to: string): Modules {
  const team = membersOf(crew, name)

  return { ...put(crew, team, to), [name]: team }
}

// ---------------------------------------------------------------------------------------------------------------
// Notes and decisions
// ---------------------------------------------------------------------------------------------------------------

/**
 * Something that is kept for others. `for`: whom it is about, by the names of members and of submanagers (a whole
 * module), or `all`. Of a shared note the first name is the list it stands in: `all`, or a module. `had`: of a decision
 * of the boss, the members that were given it on the day it was made.
 */
export type Kept = { what: 'shared' | 'decision' | 'proposal'; for: readonly string[]; had?: readonly string[] }

/** The members a name in `for` stands for: a member itself; a module: whoever stands in it now; a module that is gone: whoever stood in it at its end. */
export function meant(crew: Crew, name: string): string[] {
  const workers = workersOf(crew)

  if (name === ALL) return workers
  if (isSub(crew, name)) return membersOf(crew, name)
  if (workers.includes(name)) return [name]

  return (listOf(crew, name) ?? []).filter(one => workers.includes(one))
}

// Whether a member that does work is one of `meant`: asked for every note and every member, so no list is made for it.
function isMeant(crew: Crew, name: string, seat: string): boolean {
  const named = name === ALL ? undefined : seatOf(crew, name)

  if (name === ALL || name === seat) return true
  if (named === undefined || named.dev === true) return listOf(crew, name)?.includes(seat) === true

  return leads(crew, named) && leadOf(crew, seat) === name
}

/**
 * Who keeps it, and so may change it, drop it and say yes to it: the submanager of the one module it is about, else the
 * manager. Of a shared note its list says it.
 */
export function keeperOf(crew: Crew, item: Kept): string {
  const names = item.what === 'shared' ? item.for.slice(0, 1) : item.for

  if (names.includes(ALL)) return MANAGER

  const leads = new Set(names.flatMap(name => (isSub(crew, name) ? [name] : meant(crew, name).map(one => leadOf(crew, one)))))
  const [lead] = leads

  return leads.size === 1 && lead !== undefined ? lead : MANAGER
}

/** The list a note for these is written into: that of the one module it is about, else everybody's. Asked once, on the day it is written. */
export function listFor(crew: Crew, whom: readonly string[]): string {
  const lead = keeperOf(crew, { what: 'proposal', for: whom })

  return lead === MANAGER ? ALL : lead
}

/** `for` of a shared note as it is written: its list, then the names besides. */
export function sharedFor(crew: Crew, whom: readonly string[]): string[] {
  const list = listFor(crew, whom)

  return [list, ...whom.filter(name => name !== list)]
}

/**
 * Whether a seat is given it. A member: it is named, it stands in the module, or it still works there (an open order
 * from that submanager). A submanager: all that its own members are given of the decisions, and of the notes the list of
 * its module, everybody's, and those it keeps for a module that is gone. The member that changes Crew: nothing, since all
 * of this is about the product. (The manager keeps the crew's memory and opens everything: it is not asked about here.)
 */
export function isGiven(crew: Crew, ledger: Pick<Ledger, 'open'>, seat: string, item: Kept): boolean {
  if (isSub(crew, seat)) {
    if (item.for.includes(ALL) || item.for.includes(seat) || keeperOf(crew, item) === seat) return true

    return item.what === 'decision' && membersOf(crew, seat).some(one => isGiven(crew, ledger, one, item))
  }

  const member = seatOf(crew, seat)

  if (member === undefined || member.dev === true) return false

  return item.had?.includes(seat) === true || item.for.some(name => isMeant(crew, name, seat) || (isSub(crew, name) && worksFor(ledger, seat, name)))
}

function worksFor(ledger: Pick<Ledger, 'open'>, seat: string, giver: string): boolean {
  return ledger.open.some(item => item.kind === 'order' && item.to === seat && item.from === giver)
}

/** Whom a decision of the boss is written down for besides: everybody it is given to today, and everybody who had the one it replaces. */
export function hadBy(crew: Crew, ledger: Pick<Ledger, 'open'>, item: Kept, replaced?: Kept): string[] {
  return workersOf(crew).filter(one => isGiven(crew, ledger, one, item) || (replaced !== undefined && isGiven(crew, ledger, one, replaced)))
}

/** Whether a decision holds in this module and does not go along with a member that leaves it: whoever takes the member over is told. */
export function staysBehind(item: Kept, seat: string, module: string): boolean {
  return item.what === 'decision' && item.for.includes(module) && !item.for.includes(seat) && !item.for.includes(ALL) && item.had?.includes(seat) !== true
}

// ---------------------------------------------------------------------------------------------------------------
// Work
// ---------------------------------------------------------------------------------------------------------------

type Books = Pick<Ledger, 'open'>

/** The open order of a seat in a work item: one at most. (`orderOf` in ledger.ts, which imports this file.) */
function orderIn(ledger: Books, work: string, seat: string): OpenItem | undefined {
  return ledger.open.find(item => item.kind === 'order' && item.to === seat && item.work === work)
}

/** Who gave an order. The office's own (`onboard`) counts as the manager's. */
export function giverOf(item: Pick<OpenItem, 'from'>): string {
  return item.from === OFFICE ? MANAGER : item.from
}

/**
 * Who gets a report or a question of this seat: whoever gave the piece it is about; without one, whom the seat stands
 * under. A giver that leads no module any more (it is gone, or the file of positions cannot be read) is passed by:
 * nothing goes to a seat that the rules of mail refuse as the reader of a report.
 */
export function superiorOf(crew: Crew, ledger: Books, seat: string, work: string | undefined): string {
  if (work === ONBOARD) return MANAGER

  const order = work === undefined ? undefined : orderIn(ledger, work, seat)
  const giver = order === undefined ? undefined : giverOf(order)

  return giver !== undefined && (giver === MANAGER || isSub(crew, giver)) ? giver : leadOf(crew, seat)
}

/**
 * Why `from`, the manager or a submanager, may not give this member work in this item; undefined when it may. Each reason
 * says what to do instead. `able`: whether a submanager can run now; one that cannot is stepped in for.
 */
export function orderError(crew: Crew, ledger: Books, from: string, to: string, work: string, able: (seat: string) => boolean): string | undefined {
  const lead = leadOf(crew, to)

  if (from === MANAGER) {
    if (lead === MANAGER || !able(lead)) return undefined
    if (orderIn(ledger, work, lead) !== undefined) return `${lead} leads its module in ${work}: order ${lead}, or tell it what ${to} has to do.`

    // Two services of one module in one item are its submanager's: somebody has to see that they fit together.
    const other = membersOf(crew, lead).find(one => one !== to && orderIn(ledger, work, one) !== undefined)

    return other === undefined ? undefined : `${other} works on ${work} too: order ${lead}, their submanager. It takes over what ${other} does.`
  }

  if (isSub(crew, to)) return `${to} is a submanager: only the manager orders it. Escalate what you need from its module.`

  const has = orderIn(ledger, work, to)

  if (has !== undefined && giverOf(has) !== from) return `${to} works on ${work} for ${leadName(giverOf(has))}: ask it, or escalate.`
  if (has === undefined && lead !== from) return `${to} does not stand under you: ask ${lead === MANAGER ? 'with kind=escalate' : `${lead}, its submanager`}.`

  return orderIn(ledger, work, from) === undefined ? `you have no part in ${work}: only the manager gives you one.` : undefined
}

/** The members that have an order from this seat in this item and have said nothing about it yet: a submanager is not done before them. */
export function unsaid(ledger: Books, giver: string, work: string): string[] {
  return ledger.open.filter(item => item.kind === 'order' && item.from === giver && item.work === work && item.state === undefined).map(item => item.to)
}

/** The members that still work on an item: they have an order in it and have said nothing about it. */
export function stillWork(ledger: Books, work: string): string[] {
  return ledger.open.filter(item => item.kind === 'order' && item.work === work && item.state === undefined).map(item => item.to)
}

/** One piece of work that got another giver. */
export type Passed = { id: string; seat: string; work: string; from: string; to: string }

/** These open orders are led by `to` from now on, and the open questions about them go there too. The orders keep their ids: the member goes on with what it was given. */
export function passOn<T extends Books>(ledger: T, ids: readonly string[], to: string): { ledger: T; passed: Passed[] } {
  const passed: Passed[] = []

  for (const item of ledger.open) if (item.kind === 'order' && ids.includes(item.id) && item.work !== undefined && giverOf(item) !== to) passed.push({ id: item.id, seat: item.to, work: item.work, from: giverOf(item), to })

  if (passed.length === 0) return { ledger, passed }

  const open = ledger.open.map(item => {
    if (passed.some(one => one.id === item.id)) return { ...item, from: to }

    return item.kind === 'escalate' && passed.some(one => one.seat === item.from && one.work === item.work && one.from === item.to) ? asNew(item, to) : item
  })

  return { ledger: { ...ledger, open }, passed }
}

// A question that was read and not answered is new to whoever gets it now.
function asNew(item: OpenItem, to: string): OpenItem {
  const { deliveredAt: _read, handedAt: _handed, ...rest } = item

  return { ...rest, to, reminded: false }
}

/** These open questions are for `to` to answer from now on: the manager, for a submanager that did not or cannot; whoever takes over, for one that goes. */
export function askInstead<T extends Books>(ledger: T, ids: readonly string[], to: string): T {
  return { ...ledger, open: ledger.open.map(item => (item.kind === 'escalate' && ids.includes(item.id) && item.to !== to ? asNew(item, to) : item)) }
}

/** What goes along when the manager gives a submanager a part in an item: its members' orders there that came from the manager. */
export function goesAlong(crew: Crew, ledger: Books, sub: string, work: string): string[] {
  const team = membersOf(crew, sub)

  return ledger.open.filter(item => item.kind === 'order' && item.work === work && item.from === MANAGER && team.includes(item.to)).map(item => item.id)
}

/** The open orders a seat gave. */
export function gaveOf(ledger: Books, seat: string): OpenItem[] {
  return ledger.open.filter(item => item.kind === 'order' && item.from === seat)
}

/**
 * Whether a submanager that work was handed to has a line up to the manager in that item. Where it has none, the office
 * gives it a part in the manager's name: a report would else end at somebody whom nobody expects anything of.
 */
export function needsPart(crew: Crew, ledger: Books, seat: string, work: string): boolean {
  return isSub(crew, seat) && orderIn(ledger, work, seat) === undefined
}
