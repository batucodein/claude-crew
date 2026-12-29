import { describe, expect, test } from 'claude-code/testing'

import {
  ALL,
  askInstead,
  ended,
  gaveOf,
  giverOf,
  goesAlong,
  hadBy,
  isGiven,
  isSub,
  keeperOf,
  leadOf,
  listFor,
  meant,
  membersOf,
  needsPart,
  opened,
  orderError,
  passOn,
  put,
  readModules,
  sharedFor,
  staysBehind,
  stillWork,
  subsOf,
  superiorOf,
  unsaid,
  workersOf,
} from '../src/core/circles'
import type { Kept } from '../src/core/circles'
import type { CrewFile, Member, Modules, OpenItem } from '../src/core/types'

function member(name: string, more: Partial<Member> = {}): Member {
  return { name, kind: 'service', root: `/code/${name}`, sessionId: `s-${name}`, tag: name.slice(0, 2), hiredAt: 0, started: true, paused: false, settings: {}, ...more }
}

const lead = (name: string): Member => member(name, { kind: 'custom' })

/** billing leads orders and payments, sales leads catalog; stock stands under the manager; `old` is a module that is gone. */
const MEMBERS = [member('orders'), member('payments'), member('catalog'), member('stock'), lead('billing'), lead('sales'), lead('backlog'), member('crew-dev', { kind: 'custom', dev: true })]
const MODULES: Modules = { sales: ['catalog'], billing: ['orders', 'payments'], old: ['orders', 'stock', 'gone'] }
const crewOf = (modules: Modules | undefined, members: Member[] = MEMBERS): Pick<CrewFile, 'members' | 'modules'> => ({ members, ...(modules === undefined ? {} : { modules }) })
const CREW = crewOf(MODULES)
const FLAT = crewOf(undefined)

const item = (id: string, kind: OpenItem['kind'], from: string, to: string, work?: string, more: Partial<OpenItem> = {}): OpenItem => ({ id, kind, from, to, ...(work === undefined ? {} : { work }), scope: work ?? 'day:2026-11-10', ts: 0, first: '', reminded: false, ...more })
const books = (...open: OpenItem[]): { open: OpenItem[] } => ({ open })
const always = (): boolean => true

function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) frozen(inner)

    Object.freeze(value)
  }

  return value
}

frozen(CREW)

describe('positions', () => {
  test('a submanager is a custom member that the file of positions names', () => {
    expect(['billing', 'sales', 'backlog', 'orders', 'old', 'crew-dev', 'nobody', 'constructor'].filter(name => isSub(CREW, name))).toEqual(['billing', 'sales'])
    // A service of that name leads nothing, and neither does the member that changes Crew.
    expect(isSub(crewOf({ orders: ['payments'], 'crew-dev': ['stock'] }), 'orders')).toBe(false)
    expect(isSub(crewOf({ orders: ['payments'], 'crew-dev': ['stock'] }), 'crew-dev')).toBe(false)
    expect(isSub(FLAT, 'billing')).toBe(false)
  })

  test('the submanagers in the order of the team, not of the file', () => {
    expect(subsOf(CREW)).toEqual(['billing', 'sales'])
    expect(subsOf(FLAT)).toEqual([])
  })

  test('everybody stands under the manager but the members of a module', () => {
    expect(Object.fromEntries(MEMBERS.map(one => [one.name, leadOf(CREW, one.name)]))).toEqual({ orders: 'billing', payments: 'billing', catalog: 'sales', stock: 'manager', billing: 'manager', sales: 'manager', backlog: 'manager', 'crew-dev': 'manager' })
    expect(MEMBERS.every(one => leadOf(FLAT, one.name) === 'manager')).toBe(true)
    expect(leadOf(CREW, 'nobody')).toBe('manager')
  })

  test('the ones that do the work: no submanager, not the member that changes Crew', () => {
    expect(workersOf(CREW)).toEqual(['orders', 'payments', 'catalog', 'stock', 'backlog'])
    expect(membersOf(CREW, 'billing')).toEqual(['orders', 'payments'])
    expect(membersOf(CREW, 'manager')).toEqual(['stock', 'backlog'])
    expect(membersOf(CREW, 'old')).toEqual([])
  })
})

describe('readModules: the file made sound', () => {
  test('a second place for the same member, a submanager and the member that changes Crew are left out; a module that is gone keeps its list', () => {
    expect(readModules({ sales: ['catalog', 'orders', 'billing', 'crew-dev', 'catalog'], billing: ['orders', 'payments', 7, 'Bad Name'], old: ['orders', 'billing'] }, CREW)).toEqual({
      sales: ['catalog'],
      billing: ['orders', 'payments'],
      old: ['orders', 'billing'],
    })
  })

  test('what is no file of positions is undefined, not an empty one', () => {
    for (const raw of [undefined, null, 'x', 7, [], { billing: 'orders' }, { Billing: [] }, { constructor: [] }, { 'a b': [] }]) expect(readModules(raw, CREW)).toBeUndefined()
    expect(readModules({}, CREW)).toEqual({})
  })

  test('a name nobody has yet stays: the positions are written before the roster', () => {
    expect(readModules({ billing: ['newone'] }, CREW)).toEqual({ billing: ['newone'] })
  })
})

describe('changes of position', () => {
  test('put: out of every module, into the one; the list of a module that is gone is left alone', () => {
    expect(put(CREW, ['orders', 'stock'], 'sales')).toEqual({ sales: ['catalog', 'orders', 'stock'], billing: ['payments'], old: ['orders', 'stock', 'gone'] })
    expect(put(CREW, ['orders'], 'manager')).toEqual({ sales: ['catalog'], billing: ['payments'], old: ['orders', 'stock', 'gone'] })
    expect(put(FLAT, ['orders'], 'manager')).toEqual({})
  })

  test('there and back stands everybody where they stood', () => {
    const there = crewOf(put(CREW, ['orders'], 'sales'))
    const back = crewOf(put(there, ['orders'], 'billing'))

    for (const one of MEMBERS) expect(leadOf(back, one.name)).toBe(leadOf(CREW, one.name))
  })

  test('opened: a new module is empty, and one of an old name begins anew', () => {
    expect(opened(FLAT, 'billing')).toEqual({ billing: [] })
    expect(opened(CREW, 'old')).toEqual({ ...MODULES, old: [] })
  })

  test('ended: its members go to whoever takes over, and the name keeps who stood there', () => {
    expect(ended(CREW, 'billing', 'sales')).toEqual({ sales: ['catalog', 'orders', 'payments'], billing: ['orders', 'payments'], old: ['orders', 'stock', 'gone'] })
    expect(ended(CREW, 'billing', 'manager')).toEqual({ ...MODULES, billing: ['orders', 'payments'] })
    // A member that was let go in between does not stand in what the name means.
    expect(ended(crewOf(MODULES, MEMBERS.filter(one => one.name !== 'orders')), 'billing', 'manager').billing).toEqual(['payments'])
  })
})

describe('notes and decisions', () => {
  const shared = (...names: string[]): Kept => ({ what: 'shared', for: names })
  const decision = (names: string[], had?: string[]): Kept => ({ what: 'decision', for: names, ...(had === undefined ? {} : { had }) })
  const readers = (kept: Kept, ledger = books(), crew = CREW): string[] => MEMBERS.map(one => one.name).filter(name => isGiven(crew, ledger, name, kept))

  test('a name stands for a member, for whoever stands in a module now, or for whoever stood in one at its end', () => {
    expect(meant(CREW, ALL)).toEqual(['orders', 'payments', 'catalog', 'stock', 'backlog'])
    expect(meant(CREW, 'billing')).toEqual(['orders', 'payments'])
    expect(meant(CREW, 'orders')).toEqual(['orders'])
    expect(meant(CREW, 'old')).toEqual(['orders', 'stock'])
    expect(meant(CREW, 'nobody')).toEqual([])
    expect(meant(CREW, 'crew-dev')).toEqual([])
  })

  test('the keeper is the submanager of the one module it is about, else the manager; of a shared note its list says it', () => {
    expect(keeperOf(CREW, decision(['orders', 'payments']))).toBe('billing')
    expect(keeperOf(CREW, decision(['billing', 'orders']))).toBe('billing')
    expect(keeperOf(CREW, decision(['orders', 'catalog']))).toBe('manager')
    expect(keeperOf(CREW, decision(['orders', 'stock']))).toBe('manager')
    expect(keeperOf(CREW, decision([ALL, 'orders']))).toBe('manager')
    expect(keeperOf(CREW, decision(['nobody']))).toBe('manager')
    expect(keeperOf(CREW, shared('billing', 'catalog'))).toBe('billing')
    expect(keeperOf(CREW, shared(ALL, 'orders'))).toBe('manager')
    expect(keeperOf(FLAT, decision(['orders']))).toBe('manager')
    // The names of the day a decision was made do not count.
    expect(keeperOf(CREW, decision(['billing'], ['catalog']))).toBe('billing')
  })

  test('the list a note is written into is that of the one module it is about', () => {
    expect(listFor(CREW, ['orders'])).toBe('billing')
    expect(listFor(CREW, ['orders', 'catalog'])).toBe(ALL)
    expect(sharedFor(CREW, ['orders'])).toEqual(['billing', 'orders'])
    expect(sharedFor(CREW, ['billing'])).toEqual(['billing'])
    expect(sharedFor(CREW, ['orders', 'stock'])).toEqual([ALL, 'orders', 'stock'])
    expect(sharedFor(FLAT, ['orders'])).toEqual([ALL, 'orders'])
  })

  test('given to whoever stands in the module or is named; the submanager has its module\'s, everybody\'s, and the decisions of its members', () => {
    expect(readers(shared('billing'))).toEqual(['orders', 'payments', 'billing'])
    expect(readers(shared('billing', 'stock'))).toEqual(['orders', 'payments', 'stock', 'billing'])
    expect(readers(shared(ALL))).toEqual(['orders', 'payments', 'catalog', 'stock', 'billing', 'sales', 'backlog'])
    expect(readers(decision(['orders', 'catalog']))).toEqual(['orders', 'catalog', 'billing', 'sales'])
    expect(readers(shared(ALL, 'orders'))).not.toContain('crew-dev')
    // A note of another module that names its member is that member's, not its submanager's.
    expect(readers(shared('sales', 'orders'))).toEqual(['orders', 'catalog', 'sales'])
    expect(readers(shared('old'))).toEqual(['orders', 'stock'])
  })

  test('while a member works for a submanager it is given what holds there, until it has reported', () => {
    expect(readers(decision(['sales']), books(item('sa1', 'order', 'sales', 'orders', 'W-1')))).toEqual(['orders', 'catalog', 'billing', 'sales'])
    expect(readers(decision(['sales']), books(item('sa1', 'ask', 'sales', 'orders', 'W-1')))).toEqual(['catalog', 'sales'])
  })

  test('what the boss decided goes on for everybody who had it that day, and one in its place reaches them too', () => {
    const old = decision(['billing'], hadBy(CREW, books(), decision(['billing'])))
    const moved = crewOf(put(CREW, ['orders'], 'sales'))

    expect(old.had).toEqual(['orders', 'payments'])
    expect(readers(old, books(), moved)).toContain('orders')
    expect(hadBy(moved, books(), decision(['billing']))).toEqual(['payments'])
    expect(hadBy(moved, books(), decision(['billing']), old)).toEqual(['orders', 'payments'])
  })

  test('what does not come along when a member leaves a module', () => {
    expect(staysBehind(decision(['billing']), 'orders', 'billing')).toBe(true)
    expect(staysBehind(decision(['billing', 'orders']), 'orders', 'billing')).toBe(false)
    expect(staysBehind(decision(['billing', ALL]), 'orders', 'billing')).toBe(false)
    expect(staysBehind(decision(['billing'], ['orders']), 'orders', 'billing')).toBe(false)
    expect(staysBehind(decision(['sales']), 'orders', 'billing')).toBe(false)
    expect(staysBehind(shared('billing'), 'orders', 'billing')).toBe(false)
  })
})

describe('work', () => {
  const m1 = item('m1', 'order', 'manager', 'billing', 'W-1')
  const bi1 = item('bi1', 'order', 'billing', 'payments', 'W-1')

  test('who reads a report or a question: the giver of the piece, else the lead; for `onboard` the manager', () => {
    expect(superiorOf(CREW, books(m1, bi1), 'payments', 'W-1')).toBe('billing')
    expect(superiorOf(CREW, books(item('m2', 'order', 'manager', 'payments', 'W-1')), 'payments', 'W-1')).toBe('manager')
    expect(superiorOf(CREW, books(item('sa1', 'order', 'sales', 'payments', 'W-1')), 'payments', 'W-1')).toBe('sales')
    expect(superiorOf(CREW, books(item('sa1', 'order', 'sales', 'payments', 'W-1')), 'payments', 'W-2')).toBe('billing')
    expect(superiorOf(CREW, books(), 'payments', undefined)).toBe('billing')
    expect(superiorOf(CREW, books(item('o1', 'order', 'office', 'payments', 'onboard')), 'payments', 'onboard')).toBe('manager')
    expect(superiorOf(CREW, books(), 'payments', 'onboard')).toBe('manager')
    expect(superiorOf(CREW, books(), 'billing', undefined)).toBe('manager')
    expect(superiorOf(CREW, books(), 'crew-dev', undefined)).toBe('manager')
    expect(giverOf({ from: 'office' })).toBe('manager')
  })

  test('a giver that is gone, or leads nothing any more, reads nothing', () => {
    const gave = books(item('x1', 'order', 'sales', 'payments', 'W-1'))

    expect(superiorOf(crewOf(MODULES, MEMBERS.filter(one => one.name !== 'sales')), gave, 'payments', 'W-1')).toBe('billing')
    expect(superiorOf(FLAT, gave, 'payments', 'W-1')).toBe('manager')
  })

  test('the manager may order anybody that stands under it, and one service of a module', () => {
    for (const to of ['stock', 'billing', 'crew-dev', 'payments']) expect(orderError(CREW, books(), 'manager', to, 'W-1', always)).toBeUndefined()
    expect(orderError(CREW, books(bi1), 'manager', 'payments', 'W-1', always)).toBeUndefined()
  })

  test('the manager is sent to the submanager where that one leads, and for a second service of its module', () => {
    expect(orderError(CREW, books(m1), 'manager', 'payments', 'W-1', always)).toBe('billing leads its module in W-1: order billing, or tell it what payments has to do.')
    expect(orderError(CREW, books(m1), 'manager', 'payments', 'W-2', always)).toBeUndefined()
    expect(orderError(CREW, books(item('m2', 'order', 'manager', 'orders', 'W-1')), 'manager', 'payments', 'W-1', always)).toBe('orders works on W-1 too: order billing, their submanager. It takes over what orders does.')
    // A service of another module is no reason.
    expect(orderError(CREW, books(item('m2', 'order', 'manager', 'catalog', 'W-1')), 'manager', 'payments', 'W-1', always)).toBeUndefined()
    // Asked about this submanager and no other.
    expect(orderError(CREW, books(m1), 'manager', 'payments', 'W-1', seat => seat !== 'billing')).toBeUndefined()
    expect(orderError(CREW, books(m1), 'manager', 'payments', 'W-1', seat => seat === 'billing')).not.toBeUndefined()
  })

  test('a submanager orders its members in an item it has a part in, and goes on with a member that has left for as long as the piece runs', () => {
    expect(orderError(CREW, books(m1), 'billing', 'orders', 'W-1', always)).toBeUndefined()
    expect(orderError(CREW, books(m1), 'billing', 'orders', 'W-2', always)).toBe('you have no part in W-2: only the manager gives you one.')
    expect(orderError(CREW, books(m1), 'billing', 'catalog', 'W-1', always)).toBe('catalog does not stand under you: ask sales, its submanager.')
    expect(orderError(CREW, books(m1), 'billing', 'stock', 'W-1', always)).toBe('stock does not stand under you: ask with kind=escalate.')
    expect(orderError(CREW, books(m1), 'billing', 'sales', 'W-1', always)).toContain('sales is a submanager')
    expect(orderError(CREW, books(m1, item('bi2', 'order', 'billing', 'catalog', 'W-1')), 'billing', 'catalog', 'W-1', always)).toBeUndefined()
    expect(orderError(CREW, books(m1, item('sa2', 'order', 'sales', 'orders', 'W-1')), 'billing', 'orders', 'W-1', always)).toBe('orders works on W-1 for sales: ask it, or escalate.')
  })

  test('who has said nothing yet: of one giver in one item, and of an item', () => {
    const ledger = books(m1, bi1, item('bi2', 'order', 'billing', 'orders', 'W-1', { state: 'partial' }), item('bi3', 'order', 'billing', 'orders', 'W-2'), item('bi4', 'ask', 'billing', 'catalog', 'W-1'), item('sa1', 'order', 'sales', 'catalog', 'W-1'))

    expect(unsaid(ledger, 'billing', 'W-1')).toEqual(['payments'])
    expect(unsaid(ledger, 'billing', 'W-2')).toEqual(['orders'])
    expect(stillWork(ledger, 'W-1')).toEqual(['billing', 'payments', 'catalog'])
    expect(gaveOf(ledger, 'billing').map(one => one.id)).toEqual(['bi1', 'bi2', 'bi3'])
  })

  test('passOn: the pieces have another giver, and the open questions about them go there, unread', () => {
    const start = frozen(
      books(
        m1,
        { ...bi1, state: 'partial', deliveredAt: 5 },
        item('bi2', 'order', 'billing', 'orders', 'W-1'),
        item('pa1', 'escalate', 'payments', 'billing', 'W-1', { deliveredAt: 5, handedAt: 4, reminded: true }),
        item('pa2', 'escalate', 'payments', 'billing', 'W-2'),
        item('pa3', 'escalate', 'payments', 'manager', 'W-1'),
        item('or1', 'escalate', 'orders', 'billing', 'W-1'),
        item('pa4', 'ask', 'payments', 'billing', 'W-1'),
      ),
    )
    const { ledger, passed } = passOn(start, ['bi1', 'pa1', 'nothing'], 'sales')

    expect(passed).toEqual([{ id: 'bi1', seat: 'payments', work: 'W-1', from: 'billing', to: 'sales' }])
    expect(ledger.open.map(one => [one.id, one.from, one.to])).toEqual([
      ['m1', 'manager', 'billing'],
      ['bi1', 'sales', 'payments'],
      ['bi2', 'billing', 'orders'],
      ['pa1', 'payments', 'sales'],
      ['pa2', 'payments', 'billing'],
      // The manager has this one already, and keeps it.
      ['pa3', 'payments', 'manager'],
      ['or1', 'orders', 'billing'],
      ['pa4', 'payments', 'billing'],
    ])
    expect(ledger.open[1]).toEqual({ ...bi1, from: 'sales', state: 'partial', deliveredAt: 5 })
    expect(ledger.open[3]).toEqual(item('pa1', 'escalate', 'payments', 'sales', 'W-1'))
  })

  test('passOn: a piece that has that giver already is not passed, the office\'s own counts as the manager\'s, and with nothing to pass the books are the same', () => {
    const ledger = books(m1, item('o1', 'order', 'office', 'orders', 'onboard'))

    expect(passOn(ledger, ['m1', 'o1'], 'manager')).toEqual({ ledger, passed: [] })
    expect(passOn(ledger, ['m1'], 'manager').ledger).toBe(ledger)
  })

  test('askInstead: these questions are somebody else\'s to answer, unread; those that are theirs already stay as they are', () => {
    const start = frozen(books(item('pa1', 'escalate', 'payments', 'billing', 'W-1', { deliveredAt: 5, reminded: true }), item('pa2', 'escalate', 'payments', 'manager', undefined, { deliveredAt: 5 }), item('pa3', 'ask', 'payments', 'billing'), item('pa4', 'escalate', 'payments', 'billing')))

    expect(askInstead(start, ['pa1', 'pa2', 'pa3'], 'manager').open).toEqual([item('pa1', 'escalate', 'payments', 'manager', 'W-1'), item('pa2', 'escalate', 'payments', 'manager', undefined, { deliveredAt: 5 }), item('pa3', 'ask', 'payments', 'billing'), item('pa4', 'escalate', 'payments', 'billing')])
  })

  test('what goes along with a part: the manager\'s own orders to its members in that item', () => {
    const ledger = books(item('m2', 'order', 'manager', 'orders', 'W-1'), item('m3', 'order', 'manager', 'orders', 'W-2'), item('m4', 'order', 'manager', 'catalog', 'W-1'), item('sa1', 'order', 'sales', 'payments', 'W-1'), item('m5', 'ask', 'manager', 'payments', 'W-1'))

    expect(goesAlong(CREW, ledger, 'billing', 'W-1')).toEqual(['m2'])
  })

  test('needsPart: a submanager that has no order in the item; never the manager', () => {
    expect(needsPart(CREW, books(m1), 'billing', 'W-1')).toBe(false)
    expect(needsPart(CREW, books(m1), 'billing', 'W-2')).toBe(true)
    expect(needsPart(CREW, books(m1), 'sales', 'W-1')).toBe(true)
    expect(needsPart(CREW, books(), 'manager', 'W-1')).toBe(false)
  })
})
