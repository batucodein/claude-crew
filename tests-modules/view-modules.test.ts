import { describe, expect, test } from 'claude-code/testing'

import { put } from '../src/core/circles'
import { MANAGER, OFFICE, ONBOARD } from '../src/core/types'
import type { BookRow, Envelope, LatestRow, Modules, OpenItem, Phase, RefusedRow, SeatRow, SeatStats, View, WorkRow } from '../src/core/types'
import { OFFICE_ELSEWHERE, buildView, phaseOf, statusLine, statusText, waitingLine, windowText, windowView } from '../src/core/view'
import { MINUTE, SECOND, inputOf, newWorld, setMember } from '../tests/helpers/world'
import type { World } from '../tests/helpers/world'

// What the view says of a crew with submanagers: whose turn it is, who stands behind whom, what is counted.

const DESK = '/home/b/crew/shop'
const LEAD = { kind: 'custom', root: `${DESK}/members/x` } as const
const MODULES: Modules = { sales: ['orders', 'cart'], billing: ['payments', 'invoices', 'tax'] }

function tweak(world: World, change: (draft: World) => void): World {
  const next = JSON.parse(JSON.stringify(world)) as World

  change(next)

  return next
}

/** A crew at rest: `payments`, `invoices` and `tax` stand under `billing`, `orders` and `cart` under `sales`, `docs` under the manager. */
function crewOf(modules: Modules | null = MODULES): World {
  const w = newWorld({ members: ['payments', { name: 'billing', ...LEAD }, 'orders', 'docs', 'invoices', { name: 'sales', ...LEAD }, 'tax', 'cart'], works: ['W-1', 'W-3'] })

  return modules === null ? w : { ...w, crew: { ...w.crew, modules } }
}

/** An open item in the books, as the office keeps it. */
function open(id: string, kind: OpenItem['kind'], from: string, to: string, more: Partial<OpenItem> = {}): OpenItem {
  return { id, kind, from, to, work: 'W-3', scope: more.work ?? 'W-3', ts: 1, first: 'do it', reminded: false, deliveredAt: 2, ...more }
}

function mail(id: string, from: string, to: string, more: Partial<Envelope> = {}): Envelope {
  return { id, n: 1, ts: 1, from, to, kind: 'report', work: 'W-3', text: 'x', ...more }
}

const holds = (world: World, ...items: OpenItem[]): World => tweak(world, d => void (d.host.ledger.open = [...d.host.ledger.open, ...items]))
const queued = (world: World, seat: string, ...mails: Envelope[]): World => tweak(world, d => void (d.host.pending[seat] = [...(d.host.pending[seat] ?? []), ...mails]))
const runs = (world: World, seat: string): World => tweak(world, d => void (d.runtime.running[seat] = { startedAt: d.now, activity: 'Read card.md', compact: false, batch: [] }))
const phase = (world: World, seat: string): { phase: Phase; note: string } => phaseOf(inputOf(world), seat)
const view = (world: World): View => buildView(inputOf(world), DESK)
const row = (world: World, seat: string): SeatRow => view(world).rows.find(one => one.name === seat) as SeatRow
const work = (world: World, id: string): WorkRow => view(world).works.find(one => one.id === id) as WorkRow

/** The states in which a submanager does not come to its mail without the boss. */
const OUT: Record<string, (world: World) => World> = {
  paused: w => setMember(w, 'billing', { paused: true }),
  'at its limit': w => tweak(setMember(w, 'billing', { settings: { limit: 5 } }), d => void (d.host.spend.seats.billing = 5)),
  'in error': w => tweak(w, d => void ((d.host.seats.billing as { hold?: string }).hold = 'no mod')),
  'with its window open': w => tweak(w, d => void (d.runtime.windows.billing = 'open')),
  'open in another terminal': w => tweak(w, d => void (d.runtime.elsewhere = ['billing'])),
}

// ---------------------------------------------------------------------------------------------------------------
// Whose turn it is
// ---------------------------------------------------------------------------------------------------------------

describe('phaseOf: a member whose order is blocked', () => {
  const blocked = (from: string, more: Partial<OpenItem> = {}): World => holds(crewOf(), open('x1', 'order', from, 'payments', { state: 'blocked', ...more }))

  test('waits for the submanager that gave the order: the boss is not called', () => {
    expect(phase(blocked('billing'), 'payments')).toEqual({ phase: 'waiting', note: 'for billing' })
    expect(phase(runs(blocked('billing'), 'billing'), 'payments')).toEqual({ phase: 'waiting', note: 'for billing' })
    expect(statusLine(view(blocked('billing')))).toBe('1 waiting')
  })

  test('who gave the order counts, not whom it stands under', () => {
    // `sales` gave it and `billing` leads the member now.
    expect(phase(blocked('sales'), 'payments')).toEqual({ phase: 'waiting', note: 'for sales' })
    expect(phase(OUT.paused?.(blocked('sales')) ?? crewOf(), 'payments')).toEqual({ phase: 'waiting', note: 'for sales' })
    // The manager stepped in: its orders are the boss’s to look after, as without submanagers.
    expect(phase(blocked(MANAGER), 'payments')).toEqual({ phase: 'needs you', note: 'W-3 blocked' })
  })

  test('needs the boss where that submanager does not get to it by itself', () => {
    for (const [why, change] of Object.entries(OUT)) expect({ why, ...phase(change(blocked('billing')), 'payments') }).toEqual({ why, phase: 'needs you', note: 'W-3 blocked' })
  })

  test('a run that is tried again and a check of the sessions that failed are no reason to call the boss', () => {
    expect(phase(tweak(blocked('billing'), d => void (d.runtime.retryAt.billing = d.now + 30 * SECOND)), 'payments')).toEqual({ phase: 'waiting', note: 'for billing' })
    expect(phase(tweak(blocked('billing'), d => void (d.runtime.elsewhere = undefined)), 'payments')).toEqual({ phase: 'waiting', note: 'for billing' })
    // One that runs reads what came, whatever holds for it afterwards.
    expect(phase(runs(setMember(blocked('billing'), 'billing', { paused: true }), 'billing'), 'payments').phase).toBe('waiting')
  })

  test('a submanager that is gone, or a name in the file of positions without a seat, answers nobody', () => {
    const gone = tweak(blocked('billing'), d => void (d.crew.members = d.crew.members.filter(one => one.name !== 'billing')))

    expect(phase(gone, 'payments')).toEqual({ phase: 'needs you', note: 'W-3 blocked' })
    // The positions cannot be read: `billing` is a member like any other, and gives nobody work.
    expect(phase({ ...blocked('billing'), crew: { ...blocked('billing').crew, modules: undefined } as World['crew'] }, 'payments').phase).toBe('needs you')
  })

  test('of two such orders the one that needs the boss is named; two submanagers are both named', () => {
    const two = (second: string): World => holds(blocked('billing'), open('x2', 'order', second, 'payments', { work: 'W-1', state: 'blocked' }))

    expect(phase(two(MANAGER), 'payments')).toEqual({ phase: 'needs you', note: 'W-1 blocked' })
    expect(phase(two('sales'), 'payments')).toEqual({ phase: 'waiting', note: 'for billing, sales' })
    expect(phase(two('billing'), 'payments')).toEqual({ phase: 'waiting', note: 'for billing' })
  })

  test('its own first reading of the repository is the office’s order: blocked or partial, the boss is called, in a module too', () => {
    for (const state of ['blocked', 'partial'] as const) expect(phase(holds(crewOf(), open('c1', 'order', OFFICE, 'payments', { work: ONBOARD, state })), 'payments')).toEqual({ phase: 'needs you', note: `onboard ${state}` })
  })

  test('what else holds for it stands first: a run, a pause, mail that wakes it, a budget that is used up; an ask of its own does not', () => {
    const w = blocked('billing')

    expect(phase(runs(w, 'payments'), 'payments').phase).toBe('working')
    expect(phase(setMember(w, 'payments', { paused: true }), 'payments')).toEqual({ phase: 'paused', note: '' })
    expect(phase(queued(holds(w, open('bi2', 'ask', 'billing', 'payments')), 'payments', mail('bi2', 'billing', 'payments', { kind: 'ask' })), 'payments')).toEqual({ phase: 'queued', note: '1 waiting' })
    expect(phase(tweak(w, d => void (d.host.ledger.scopes['W-3'] = { total: 80, asks: {}, tells: {}, escalations: {}, orders: {}, paused: true })), 'payments')).toEqual({ phase: 'needs you', note: 'W-3 budget used up' })
    expect(phase(holds(w, open('pa2', 'ask', 'payments', 'orders')), 'payments')).toEqual({ phase: 'waiting', note: 'for billing' })
  })

  test('partial is no call, for whomever it was', () => {
    expect(phase(blocked('billing', { state: 'partial' }), 'payments')).toEqual({ phase: 'idle', note: '' })
  })
})

describe('phaseOf: a submanager', () => {
  const orders = (...names: string[]): OpenItem[] => names.map((name, at) => open(`bi${at + 1}`, 'order', 'billing', name))
  const part = open('m1', 'order', MANAGER, 'billing')

  test('waits on the members it gave work, by name up to two of them, else by their number', () => {
    expect(phase(crewOf(), 'billing')).toEqual({ phase: 'idle', note: '' })
    expect(phase(holds(crewOf(), part, ...orders('payments')), 'billing')).toEqual({ phase: 'waiting', note: 'on payments' })
    expect(phase(holds(crewOf(), part, ...orders('payments', 'invoices')), 'billing')).toEqual({ phase: 'waiting', note: 'on payments, invoices' })
    expect(phase(holds(crewOf(), part, ...orders('payments', 'invoices', 'tax')), 'billing')).toEqual({ phase: 'waiting', note: 'on 3 members' })
  })

  test('a member with two orders of it is one; one that has said something is not waited for; the order of somebody else is not its own', () => {
    expect(phase(holds(crewOf(), ...orders('payments', 'invoices'), open('bi9', 'order', 'billing', 'payments', { work: 'W-1' })), 'billing').note).toBe('on payments, invoices')
    expect(phase(holds(crewOf(), ...orders('payments'), open('bi9', 'order', 'billing', 'tax', { state: 'blocked' }), open('m2', 'order', MANAGER, 'invoices')), 'billing').note).toBe('on payments')
    expect(phase(holds(crewOf(), open('bi9', 'order', 'billing', 'tax', { state: 'partial' })), 'billing')).toEqual({ phase: 'idle', note: '' })
    // It leads a member of another module there still.
    expect(phase(holds(crewOf(), ...orders('orders')), 'billing').note).toBe('on orders')
  })

  test('a question it has not answered is no call for the boss, read or not; one that was passed on calls the manager, and so the boss', () => {
    const asks = (to: string): World => holds(crewOf(), part, ...orders('payments'), open('pa3', 'escalate', 'payments', to))

    expect(phase(asks('billing'), 'billing')).toEqual({ phase: 'waiting', note: 'on payments' })
    expect(phase(asks('billing'), MANAGER)).toEqual({ phase: 'idle', note: '' })
    expect(phase(asks('billing'), 'payments')).toEqual({ phase: 'waiting', note: 'on billing #pa3' })
    expect(phase(asks(MANAGER), MANAGER)).toEqual({ phase: 'needs you', note: '#pa3 escalate from payments · W-3' })
  })

  test('its own question to the manager is what it waits on once nobody works for it', () => {
    const asking = holds(crewOf(), part, open('bi5', 'escalate', 'billing', MANAGER))

    expect(phase(asking, 'billing')).toEqual({ phase: 'waiting', note: 'on manager #bi5' })
    expect(phase(asking, MANAGER)).toEqual({ phase: 'needs you', note: '#bi5 escalate from billing · W-3' })
    expect(phase(holds(asking, ...orders('payments')), 'billing').note).toBe('on payments')
  })

  test('needs the boss as any other seat does: its own part blocked, its limit, an error', () => {
    expect(phase(holds(crewOf(), { ...part, state: 'blocked' }, ...orders('payments')), 'billing')).toEqual({ phase: 'needs you', note: 'W-3 blocked' })
    expect(phase(OUT['in error']?.(crewOf()) ?? crewOf(), 'billing')).toEqual({ phase: 'needs you', note: 'no mod' })
    expect(phase(OUT['at its limit']?.(crewOf()) ?? crewOf(), 'billing').phase).toBe('needs you')
    expect(phase(runs(crewOf(), 'billing'), 'billing')).toEqual({ phase: 'working', note: 'Read card.md' })
  })

  test('reports are gathered: the first of two does not wake it, the last one does, and one that is blocked always does', () => {
    const w = holds(crewOf(), part, ...orders('payments', 'invoices'))
    const first = mail('in1', 'invoices', 'billing', { status: 'done' })
    const reported = tweak(w, d => void (d.host.ledger.open = d.host.ledger.open.filter(one => one.to !== 'invoices')))

    expect(phase(queued(reported, 'billing', first), 'billing')).toEqual({ phase: 'waiting', note: 'on payments' })
    expect(phase(queued(reported, 'billing', { ...first, status: 'partial' }), 'billing').phase).toBe('waiting')
    expect(phase(queued(reported, 'billing', { ...first, status: 'blocked' }), 'billing')).toEqual({ phase: 'queued', note: '1 waiting' })
    // The one it still waits for cannot run: nothing more will come.
    expect(phase(queued(setMember(reported, 'payments', { paused: true }), 'billing', first), 'billing')).toEqual({ phase: 'queued', note: '1 waiting' })
    // Of another work item everything is in.
    expect(phase(queued(reported, 'billing', { ...first, work: 'W-1' }), 'billing')).toEqual({ phase: 'queued', note: '1 waiting' })
    expect(phase(queued(holds(crewOf(), part), 'billing', first), 'billing')).toEqual({ phase: 'queued', note: '1 waiting' })
    // A question beside it wakes it with both.
    expect(phase(queued(holds(reported, open('pa3', 'escalate', 'payments', 'billing')), 'billing', first, mail('pa3', 'payments', 'billing', { kind: 'escalate' })), 'billing')).toEqual({ phase: 'queued', note: '2 waiting' })
  })
})

describe('what the office writes for nobody to be woken', () => {
  const line = (id: string, to: string): Envelope => mail(id, OFFICE, to, { kind: 'notice', text: 'billing leads W-3 of orders now.', quiet: true })

  test('makes nobody queued, with an open order neither, and is counted nowhere', () => {
    const w = queued(holds(crewOf(), open('m1', 'order', MANAGER, 'orders')), 'orders', line('o1', 'orders'))

    expect(phase(w, 'orders')).toEqual({ phase: 'idle', note: '' })
    expect(row(w, 'orders').pending).toBe(0)
    expect(waitingLine(w.host, 'orders')).toBeUndefined()
    expect(phase(setMember(w, 'orders', { paused: true }), 'orders')).toEqual({ phase: 'paused', note: '' })
  })

  test('goes along with what does wake: only that is counted', () => {
    const w = queued(crewOf(), 'orders', line('o1', 'orders'), mail('m2', MANAGER, 'orders', { kind: 'notice', urgent: true }))

    expect(phase(w, 'orders')).toEqual({ phase: 'queued', note: '1 waiting' })
    expect(row(w, 'orders').pending).toBe(1)
    expect(waitingLine(w.host, 'orders')).toBe('1 waiting · close to deliver')
  })
})

// ---------------------------------------------------------------------------------------------------------------
// The rows
// ---------------------------------------------------------------------------------------------------------------

describe('buildView: positions', () => {
  test('the manager, those directly under it, then each submanager with its members; in each part the order of the team; the member that changes Crew last', () => {
    const w = tweak(crewOf(), d => void d.crew.members.unshift({ ...(d.crew.members[0] as World['crew']['members'][number]), name: 'crew-dev', kind: 'custom', dev: true }))

    expect(view(w).rows.map(one => [one.name, one.kind, one.lead])).toEqual([
      ['manager', 'manager', ''],
      ['docs', 'service', ''],
      ['billing', 'submanager', ''],
      ['payments', 'service', 'billing'],
      ['invoices', 'service', 'billing'],
      ['tax', 'service', 'billing'],
      ['sales', 'submanager', ''],
      ['orders', 'service', 'sales'],
      ['cart', 'service', 'sales'],
      ['crew-dev', 'custom', ''],
    ])
    expect(view(w).rows.filter(one => one.dev === true).map(one => one.name)).toEqual(['crew-dev'])
    expect(Object.hasOwn(row(w, 'orders'), 'dev')).toBe(false)
  })

  test('without the file of positions, or with one that names no seat, everybody stands in the order of the team', () => {
    const names = ['manager', 'payments', 'billing', 'orders', 'docs', 'invoices', 'sales', 'tax', 'cart']

    for (const modules of [null, {}, { delivery: ['orders', 'cart'] }] as (Modules | null)[]) {
      const { rows } = view(crewOf(modules))

      expect(rows.map(one => one.name)).toEqual(names)
      expect(new Set(rows.map(one => one.lead))).toEqual(new Set(['']))
      expect(rows.map(one => one.kind)).not.toContain('submanager')
    }
  })

  test('a member that was moved stands under the new one at the next look, and back where it was', () => {
    const w = crewOf()
    const moved = { ...w, crew: { ...w.crew, modules: put(w.crew, ['orders'], 'billing') } }
    const back = { ...moved, crew: { ...moved.crew, modules: put(moved.crew, ['orders'], 'sales') } }

    expect([row(moved, 'orders').lead, row(moved, 'billing').team, row(moved, 'sales').team]).toEqual(['billing', ['payments', 'orders', 'invoices', 'tax'], ['cart']])
    expect(view(back).rows).toEqual(view(w).rows)
  })

  test('the figures of a module: its members, and what they and their submanager spent this month', () => {
    const w = tweak(crewOf(), d => void (d.host.spend.seats = { manager: 9, billing: 0.5, payments: 1.25, tax: 2, orders: 4 }))

    expect(row(w, 'billing')).toMatchObject({ team: ['payments', 'invoices', 'tax'], teamUsd: 3.75, monthUsd: 0.5 })
    expect(row(w, 'sales')).toMatchObject({ team: ['orders', 'cart'], teamUsd: 4, monthUsd: 0 })
    expect(row(w, 'payments')).toMatchObject({ team: [], teamUsd: 0 })
    expect(row(crewOf({ billing: [], sales: [] }), 'billing')).toMatchObject({ team: [], teamUsd: 0 })
  })

  test('the work of a seat with who gave each; the office’s own order is no work', () => {
    const w = holds(crewOf(), open('s1', 'order', 'sales', 'payments'), open('m4', 'order', MANAGER, 'payments', { work: 'W-1' }), open('c1', 'order', OFFICE, 'payments', { work: ONBOARD }), open('or2', 'ask', 'orders', 'payments'))

    expect(row(w, 'payments').given).toEqual([{ work: 'W-3', from: 'sales' }, { work: 'W-1', from: 'manager' }])
    expect(row(w, 'sales').waits).toEqual(['#s1 order → payments · W-3'])
    expect(row(w, 'invoices').given).toEqual([])
  })

  test('every member has a row in the tab `Permissions`; a submanager while it may do something else than at its start, or was refused something', () => {
    const names = (w: World): string[] => view(w).rights.map(one => one.name)
    const members = ['payments', 'orders', 'docs', 'invoices', 'tax', 'cart']
    const led = ['payments', 'billing', ...members.slice(1)]
    const refused = [{ need: 'run', line: 'npm test', at: 1, count: 1 }] as unknown as RefusedRow[]

    expect(names(crewOf())).toEqual(members)
    expect(names(crewOf({}))).toContain('billing')
    for (const settings of [{ may: { run: true } }, { may: { edit: false } }, { skills: ['review'] }]) expect(names(setMember(crewOf(), 'billing', { settings }))).toEqual(led)
    expect(names(tweak(crewOf(), d => void (d.host.seats.billing = { ...d.host.seats.billing, refused } as SeatStats)))).toEqual(led)
  })

  test('an office that looks on tells the same of positions, and who works from the books', () => {
    const w = tweak(holds(crewOf(), open('x1', 'order', 'billing', 'payments', { state: 'blocked' })), d => {
      d.runtime.halted = OFFICE_ELSEWHERE
      d.host.inflight.billing = ['x']
    })

    expect(row(w, 'billing').phase).toBe('working')
    expect(row(w, 'payments')).toMatchObject({ phase: 'waiting', note: 'for billing', lead: 'billing' })
  })

  test('forty-five members in eight modules are one view of all of them', () => {
    const names = Array.from({ length: 45 }, (_, at) => `service-${at}`)
    const leads = Array.from({ length: 8 }, (_, at) => `lead-${at}`)
    const w = newWorld({ members: [...names, ...leads.map(name => ({ name, ...LEAD }))] })
    const modules = Object.fromEntries(leads.map((lead, at) => [lead, names.filter((_, n) => n % 9 === at)]))
    const { rows } = view({ ...w, crew: { ...w.crew, modules } })

    expect(rows.length).toBe(54)
    expect(new Set(rows.map(one => one.name)).size).toBe(54)
    // Behind the manager the five that stand under it: every ninth.
    expect(rows.slice(1, 7).map(one => one.name)).toEqual(['service-8', 'service-17', 'service-26', 'service-35', 'service-44', 'lead-0'])
  })
})

describe('buildView: a work item counts members, not submanagers', () => {
  const stats = (orders: Record<string, number>): World['host']['ledger']['scopes'][string] => ({ total: 9, asks: {}, tells: {}, escalations: {}, orders, paused: false })
  const counted = (world: World): Pick<WorkRow, 'orders' | 'reported' | 'blocked'> => {
    const { orders, reported, blocked } = work(world, 'W-3')

    return { orders, reported, blocked }
  }

  test('an order to a submanager, split for two members: two, one of them reported', () => {
    const w = tweak(holds(crewOf(), open('m1', 'order', MANAGER, 'billing'), open('bi1', 'order', 'billing', 'payments')), d => void (d.host.ledger.scopes['W-3'] = stats({ billing: 1, 'billing>payments': 1, 'billing>invoices': 1 })))

    expect(counted(w)).toEqual({ orders: 2, reported: 1, blocked: 0 })
  })

  test('a member that two of them ordered is one, and so is the manager’s own', () => {
    const w = tweak(holds(crewOf(), open('s1', 'order', 'sales', 'payments', { state: 'partial' })), d => void (d.host.ledger.scopes['W-3'] = stats({ payments: 1, 'billing>payments': 2, 'sales>payments': 1, orders: 1 })))

    expect(counted(w)).toEqual({ orders: 2, reported: 2, blocked: 0 })
  })

  test('an order that no member has yet: none', () => {
    const w = tweak(holds(crewOf(), open('m1', 'order', MANAGER, 'billing')), d => void (d.host.ledger.scopes['W-3'] = stats({ billing: 1 })))

    expect(counted(w)).toEqual({ orders: 0, reported: 0, blocked: 0 })
  })

  test('a submanager that was let go is not counted for what it had: its name is that of its module', () => {
    const w = tweak(crewOf(), d => {
      d.host.ledger.scopes['W-3'] = stats({ billing: 1, 'billing>payments': 1, ghost: 1 })
      d.crew.members = d.crew.members.filter(one => one.name !== 'billing')
    })

    // `ghost` was a member, and did its part.
    expect(counted(w)).toEqual({ orders: 2, reported: 2, blocked: 0 })
  })

  test('blocked: the members that say so; where a submanager alone says it, the item stands still all the same', () => {
    const lead = open('m1', 'order', MANAGER, 'billing', { state: 'blocked' })
    const member = open('bi1', 'order', 'billing', 'payments', { state: 'blocked' })

    expect(counted(holds(crewOf(), { ...lead, state: 'partial' }, member)).blocked).toBe(1)
    expect(counted(holds(crewOf(), lead, member)).blocked).toBe(1)
    expect(counted(holds(crewOf(), lead)).blocked).toBe(1)
  })
})

// ---------------------------------------------------------------------------------------------------------------
// The memory
// ---------------------------------------------------------------------------------------------------------------

describe('what a view takes of the memory', () => {
  const books: BookRow[] = [
    { book: '*shared', lead: '', module: false, count: 5, old: 1, proposed: 1 },
    { book: 'billing', lead: '', module: true, count: 2, old: 0, proposed: 0 },
    { book: 'payments', lead: 'billing', module: false, count: 7, old: 2, proposed: 0 },
  ]
  const latest: LatestRow[] = [{ book: 'payments', ref: '9', says: 'A charge can stay pending.', when: '17:31', proposed: true }]
  const input = inputOf(crewOf())
  const look = { now: 0, crew: input.crew, host: input.host, running: [], compacting: [], open: [], closed: false }

  test('the books and the newest notes as they were read; none before; the rest of the view does not depend on them', () => {
    const { books: hasBooks, latest: hasLatest, ...rest } = buildView(input, DESK, '', undefined, { books, latest })
    const { books: _books, latest: _latest, ...without } = view(crewOf())

    expect([hasBooks, hasLatest]).toEqual([books, latest])
    expect(rest).toEqual(without)
    expect([_books, _latest]).toEqual([[], []])
    expect(Object.hasOwn(rest, 'broken')).toBe(false)
  })

  test('the view shares nothing with what it was given', () => {
    const given = { books: [...books.map(one => ({ ...one }))], latest: [...latest.map(one => ({ ...one }))] }
    const built = buildView(input, DESK, '', undefined, given)

    ;(given.books[0] as BookRow).count = 99
    ;(given.latest[0] as LatestRow).says = 'changed'
    expect([built.books[0]?.count, built.latest[0]?.says]).toEqual([5, 'A charge can stay pending.'])
  })

  test('a member’s own window has them too', () => {
    const seen = windowView({ ...look, memory: { books, latest, broken: 'notes unreadable: /x/state.json' } }, DESK)

    expect([seen.books, seen.latest, seen.broken]).toEqual([books, latest, 'notes unreadable: /x/state.json'])
    expect(windowView(look, DESK)).toMatchObject({ books: [], latest: [] })
  })

  test('a file that cannot be read is said: in the view, and as the first line of the text, behind why an office stands still', () => {
    const broken = 'notes unreadable: /x/state.json'
    const built = buildView(input, DESK, '', undefined, { books, latest, broken })

    expect(built.broken).toBe(broken)
    expect(statusText(built).split('\n').slice(0, 2)).toEqual([broken, 'manager · idle'])
    expect(statusText({ ...built, halted: 'x' }).split('\n').slice(0, 2)).toEqual(['stopped: x', broken])
  })
})

// ---------------------------------------------------------------------------------------------------------------
// The text
// ---------------------------------------------------------------------------------------------------------------

describe('statusText with submanagers', () => {
  test('a submanager’s line names whom it leads and what its module spent; its members follow it', () => {
    const w = tweak(holds(crewOf(), open('m1', 'order', MANAGER, 'billing'), open('bi1', 'order', 'billing', 'payments'), open('s1', 'order', 'sales', 'tax', { work: 'W-1' })), d => {
      d.host.spend.seats = { billing: 0.61, payments: 1.02, docs: 0.1 }
      d.crew.works = d.crew.works.filter(one => one.id === 'W-3')
      d.host.ledger.scopes['W-3'] = { total: 4, asks: {}, tells: {}, escalations: {}, orders: { billing: 1, 'billing>payments': 1 }, paused: false }
    })

    expect(statusText(view(w)).split('\n')).toEqual([
      'manager · idle',
      'docs · idle · sonnet·medium · $0.10',
      'billing · waiting · on payments · W-3 · leads payments, invoices, tax · opus·high · $0.61 · its module $1.63',
      'payments · idle · W-3 · sonnet·medium · $1.02',
      'invoices · idle · sonnet·medium',
      // For whom is said where that is not its own submanager.
      'tax · idle · W-1 for sales · sonnet·medium',
      'sales · waiting · on tax · leads orders, cart · opus·high',
      'orders · idle · sonnet·medium',
      'cart · idle · sonnet·medium',
      'W-3 work W-3 · 0/1 reported · 4/80 msgs',
    ])
    expect(windowText(view(w))).toBe(statusText(view(w)))
  })

  test('work the manager gave a member of a module is said; a submanager with nobody leads nobody', () => {
    const w = holds(crewOf({ billing: [], sales: ['orders'] }), open('m1', 'order', MANAGER, 'orders'))
    const lines = statusText(view(w)).split('\n')

    expect(lines.find(one => one.startsWith('orders'))).toBe('orders · idle · W-3 for manager · sonnet·medium')
    expect(statusText(view(holds(w, open('s1', 'order', 'sales', 'orders', { work: 'W-1' })))).split('\n').find(one => one.startsWith('orders'))).toBe('orders · idle · W-3 for manager, W-1 · sonnet·medium')
    expect(lines.find(one => one.startsWith('billing'))).toBe('billing · idle · leads nobody · opus·high')
  })

  test('without submanagers not a word of it', () => {
    const w = tweak(holds(crewOf(null), open('m1', 'order', MANAGER, 'payments')), d => void (d.host.spend.seats = { payments: 1 }))
    const text = statusText(view(w))

    expect(text).not.toMatch(/leads| for |module/)
    expect(text.split('\n')[1]).toBe('payments · idle · W-3 · sonnet·medium · $1.00')
    expect(text).toBe(statusText(view(tweak(w, d => void (d.now += MINUTE)))))
  })
})
