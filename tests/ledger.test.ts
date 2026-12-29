import { describe, expect, test } from 'claude-code/testing'

import {
  admissible,
  deliver,
  dropSeat,
  dropWork,
  firstPart,
  fold,
  handed,
  live,
  newLedger,
  openFrom,
  openTo,
  orderKey,
  orderOf,
  pairKey,
  remind,
  reportIsCurrent,
  scopeOf,
  statsOf,
  unpause,
} from '../src/core/ledger'
import type { CrewFile, Envelope, Kind, Ledger, Member, MemberSettings, Policy } from '../src/core/types'

// 2026-11-10 09:00 UTC.
const T0 = Date.UTC(2026, 10, 10, 9, 0)
const DAY = 86_400_000
const MIN = 60_000

const SETTINGS: MemberSettings = { model: 'sonnet', effort: 'medium', permissionMode: 'auto', tools: null, may: {}, skills: [], servers: [], plugins: [], autocompact: '200k', limit: null, compactAt: null }

const POLICY: Policy = {
  maxChars: 1500,
  maxReportChars: 4000,
  maxOrderChars: 8000,
  askBudgetPerPair: 6,
  maxOpenAsksPerPair: 2,
  tellBudgetPerPair: 4,
  escalateBudget: 3,
  orderBudget: 4,
  workMessageBudget: 80,
  managerHoldMs: 600_000,
  askPatienceMs: 900_000,
  maxParallel: 4,
  maxBatch: 12,
  maxBatchChars: 24_000,
  maxAttachChars: 12_000,
  triage: true,
  compactAboveTokens: 30_000,
  retryMs: 30_000,
  runTimeoutMs: 2_700_000,
}

function member(name: string, tag: string): Member {
  return { name, kind: 'service', root: `/code/${name}`, sessionId: `s-${name}`, tag, hiredAt: T0, started: true, paused: false, settings: {} }
}

function crewOf(over: Partial<CrewFile> = {}): CrewFile {
  return {
    v: 1,
    product: 'shop',
    createdAt: T0,
    manager: { sessionId: 's-manager', readRepos: false },
    defaults: { service: SETTINGS, custom: SETTINGS },
    policy: POLICY,
    serviceDoc: '.crew/SERVICE.md',
    claudePath: null,
    members: [member('orders', 'or'), member('payments', 'pa'), member('inventory', 'in')],
    retired: [{ name: 'billing', tag: 'bi' }],
    works: [
      { id: 'W-1', title: 'checkout', openedAt: T0, closedAt: null, extraBudget: 0 },
      { id: 'W-2', title: 'refunds', openedAt: T0, closedAt: null, extraBudget: 0 },
      { id: 'W-9', title: 'old', openedAt: T0, closedAt: T0, extraBudget: 0 },
    ],
    nextWork: 10,
    ...over,
  }
}

const CREW = crewOf()

/** An envelope; `n` is the number in the id, and it is written `n` minutes after T0 unless `ts` says otherwise. */
function mail(id: string, from: string, to: string, kind: Kind, more: Partial<Envelope> = {}): Envelope {
  const n = Number(/\d+$/.exec(id)?.[0] ?? 0)

  return { id, n, ts: T0 + n * MIN, from, to, kind, text: `${kind} ${id}`, ...more }
}

function ownerOf(env: Envelope): string {
  return env.auto === true ? 'office' : env.from
}

function folded(envs: Envelope[], crew: CrewFile = CREW, start: Ledger = newLedger()): Ledger {
  return envs.reduce((ledger, env) => fold(ledger, env, crew, ownerOf(env)), start)
}

function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const inner of Object.values(value)) frozen(inner)
  }

  return value
}

const order = (id: string, to: string, work: string, more: Partial<Envelope> = {}): Envelope => mail(id, 'manager', to, 'order', { work, ...more })
const report = (id: string, from: string, work: string, status: 'done' | 'blocked' | 'partial', re: string, more: Partial<Envelope> = {}): Envelope =>
  mail(id, from, 'manager', 'report', { work, status, re, ...more })

describe('shapes and keys', () => {
  test('a new ledger is empty', () => {
    expect(newLedger()).toEqual({ v: 1, at: 0, seq: {}, open: [], scopes: {}, doneOrders: [] })
    expect(newLedger()).not.toBe(newLedger())
  })

  test('PROTOCOL 3 Scope: the work, else day:<UTC-day>', () => {
    expect(scopeOf({ work: 'W-3', ts: T0 })).toBe('W-3')
    expect(scopeOf({ ts: T0 })).toBe('day:2026-11-10')
    expect(scopeOf({ work: '', ts: T0 })).toBe('day:2026-11-10')
    expect(scopeOf({ ts: Date.UTC(2026, 10, 10, 23, 59, 59) })).toBe('day:2026-11-10')
    expect(scopeOf({ ts: Date.UTC(2026, 10, 11, 0, 0, 0) })).toBe('day:2026-11-11')
  })

  test('pairKey is the same in both directions', () => {
    expect(pairKey('payments', 'orders')).toBe('orders|payments')
    expect(pairKey('orders', 'payments')).toBe('orders|payments')
    expect(pairKey('manager', 'orders')).toBe('manager|orders')
  })

  test('statsOf answers zeroes for a scope with no mail yet', () => {
    expect(statsOf(newLedger(), 'W-1')).toEqual({ total: 0, asks: {}, tells: {}, escalations: {}, orders: {}, paused: false })
    expect(statsOf(newLedger(), 'day:2026-11-10')).toEqual({ total: 0, asks: {}, tells: {}, escalations: {}, orders: {}, paused: false })
    // A scope named like something every object has is still an empty scope.
    expect(statsOf(newLedger(), 'constructor').total).toBe(0)
  })
})

describe('fold: cursor and counts (PROTOCOL 4 Totals, 5 step 2)', () => {
  test('seq is the highest n taken from each outbox, by owner', () => {
    const ledger = folded([order('m4', 'orders', 'W-1'), mail('or2', 'orders', 'payments', 'ask', { work: 'W-1' }), order('m7', 'payments', 'W-1')])

    expect(ledger.seq).toEqual({ manager: 7, orders: 2 })
    // A lower n never moves the cursor back.
    expect(fold(ledger, order('m5', 'inventory', 'W-1'), CREW, 'manager').seq.manager).toBe(7)
  })

  test('an auto envelope moves the cursor of the office outbox, not of the seat it is written for', () => {
    const start = folded([order('m1', 'orders', 'W-1')])
    const ledger = fold(start, report('o9', 'orders', 'W-1', 'blocked', 'm1', { auto: true }), CREW, 'office')

    expect(ledger.seq).toEqual({ manager: 1, office: 9 })
    expect(orderOf(ledger, 'W-1', 'orders')?.state).toBe('blocked')
  })

  test('every envelope counts toward its scope, nudges, notices and auto envelopes included', () => {
    const ledger = folded([
      order('m1', 'orders', 'W-1'),
      mail('or1', 'orders', 'payments', 'ask', { work: 'W-1' }),
      mail('pa1', 'payments', 'orders', 'reply', { work: 'W-1', re: 'or1' }),
      mail('or2', 'orders', 'payments', 'tell', { work: 'W-1' }),
      mail('o1', 'office', 'orders', 'nudge', { work: 'W-1' }),
      mail('o2', 'office', 'manager', 'notice', { work: 'W-1' }),
      report('o3', 'orders', 'W-1', 'blocked', 'm1', { auto: true }),
    ])

    expect(statsOf(ledger, 'W-1').total).toBe(7)
  })

  test('asks are counted per pair in both directions', () => {
    const ledger = folded([
      order('m1', 'orders', 'W-1'),
      order('m2', 'payments', 'W-1'),
      mail('or1', 'orders', 'payments', 'ask', { work: 'W-1' }),
      mail('pa1', 'payments', 'orders', 'ask', { work: 'W-1' }),
      mail('or2', 'orders', 'inventory', 'ask', { work: 'W-1' }),
    ])

    expect(statsOf(ledger, 'W-1').asks).toEqual({ 'orders|payments': 2, 'inventory|orders': 1 })
  })

  test('tells are counted one way, escalations per sender, orders per member', () => {
    const ledger = folded([
      order('m1', 'orders', 'W-1'),
      order('m2', 'orders', 'W-1'),
      order('m3', 'payments', 'W-1'),
      mail('or1', 'orders', 'payments', 'tell', { work: 'W-1' }),
      mail('or2', 'orders', 'payments', 'tell', { work: 'W-1' }),
      mail('pa1', 'payments', 'orders', 'tell', { work: 'W-1' }),
      mail('or3', 'orders', 'manager', 'escalate', { work: 'W-1', category: 'contract' }),
    ])
    const stats = statsOf(ledger, 'W-1')

    expect(stats.tells).toEqual({ 'orders>payments': 2, 'payments>orders': 1 })
    expect(stats.escalations).toEqual({ orders: 1 })
    expect(stats.orders).toEqual({ orders: 2, payments: 1 })
  })

  test('mail without a work is counted in the day scope of its own day', () => {
    const ledger = folded([mail('or1', 'orders', 'payments', 'tell'), mail('or2', 'orders', 'payments', 'tell', { ts: T0 + DAY })])

    expect(statsOf(ledger, 'day:2026-11-10').tells).toEqual({ 'orders>payments': 1 })
    expect(statsOf(ledger, 'day:2026-11-11').tells).toEqual({ 'orders>payments': 1 })
  })

  test('PROTOCOL 4 Totals: the scope pauses when the total reaches the budget', () => {
    const crew = crewOf({ policy: { ...POLICY, workMessageBudget: 3 } })
    const two = folded([order('m1', 'orders', 'W-1'), mail('or1', 'orders', 'payments', 'tell', { work: 'W-1' })], crew)

    expect(statsOf(two, 'W-1').paused).toBe(false)

    const three = fold(two, mail('or2', 'orders', 'payments', 'tell', { work: 'W-1' }), crew, 'orders')

    expect(statsOf(three, 'W-1')).toMatchObject({ total: 3, paused: true })
    // Another scope is untouched.
    expect(statsOf(three, 'W-2').paused).toBe(false)
  })

  test("the budget is workMessageBudget plus the work's extraBudget", () => {
    const tight = { ...POLICY, workMessageBudget: 2 }
    const crew = crewOf({ policy: tight, works: [{ id: 'W-1', title: 'checkout', openedAt: T0, closedAt: null, extraBudget: 2 }] })
    const three = folded([order('m1', 'orders', 'W-1'), order('m2', 'payments', 'W-1'), order('m3', 'inventory', 'W-1')], crew)

    expect(statsOf(three, 'W-1').paused).toBe(false)
    expect(statsOf(fold(three, mail('or1', 'orders', 'payments', 'tell', { work: 'W-1' }), crew, 'orders'), 'W-1').paused).toBe(true)
  })

  test('onboard is counted and never paused: no command could raise its budget', () => {
    const crew = crewOf({ policy: { ...POLICY, workMessageBudget: 2 } })
    const ledger = folded(
      [
        mail('o1', 'office', 'orders', 'order', { work: 'onboard' }),
        mail('o2', 'office', 'payments', 'order', { work: 'onboard' }),
        mail('o3', 'office', 'inventory', 'order', { work: 'onboard' }),
        mail('or1', 'orders', 'manager', 'report', { work: 'onboard', status: 'done', re: 'o1' }),
      ],
      crew,
    )

    expect(statsOf(ledger, 'onboard')).toMatchObject({ total: 4, paused: false, orders: { orders: 1, payments: 1, inventory: 1 } })
  })

  test('a pause stays until it is cleared, and unpause clears only that scope', () => {
    const crew = crewOf({ policy: { ...POLICY, workMessageBudget: 1 } })
    const paused = folded([order('m1', 'orders', 'W-1'), order('m2', 'orders', 'W-2')], crew)

    expect(statsOf(paused, 'W-1').paused).toBe(true)

    const cleared = unpause(paused, 'W-1')

    expect(statsOf(cleared, 'W-1')).toMatchObject({ total: 1, paused: false })
    expect(statsOf(cleared, 'W-2').paused).toBe(true)
    expect(statsOf(paused, 'W-1').paused).toBe(true)
  })
})

describe('day scopes (PROTOCOL 4 Totals: a paused day scope hands its pause to the next day)', () => {
  const crew = crewOf({ policy: { ...POLICY, workMessageBudget: 2 } })
  const monday = folded([mail('or1', 'orders', 'payments', 'tell'), mail('or2', 'orders', 'payments', 'tell')], crew)

  test('the day pauses at its budget', () => {
    expect(statsOf(monday, 'day:2026-11-10')).toMatchObject({ total: 2, paused: true })
  })

  test('the next day starts paused with fresh counters', () => {
    expect(statsOf(monday, 'day:2026-11-11')).toEqual({ total: 0, asks: {}, tells: {}, escalations: {}, orders: {}, paused: true })
  })

  test('the pause is kept when mail of the next day is folded', () => {
    const tuesday = fold(monday, mail('pa1', 'payments', 'orders', 'reply', { ts: T0 + DAY, re: 'x' }), crew, 'payments')

    expect(statsOf(tuesday, 'day:2026-11-11')).toMatchObject({ total: 1, paused: true })
    expect(statsOf(tuesday, 'day:2026-11-12').paused).toBe(true)
  })

  test('a day on which nothing was sent does not end the pause', () => {
    expect(statsOf(monday, 'day:2026-11-13').paused).toBe(true)
    expect(statsOf(monday, 'day:2026-12-01').paused).toBe(true)
  })

  test('an earlier day is not paused by a later one', () => {
    expect(statsOf(monday, 'day:2026-11-09').paused).toBe(false)
  })

  test('a work scope never takes a pause from a day scope', () => {
    expect(statsOf(monday, 'W-1').paused).toBe(false)
  })

  test('unpause ends it for that day and for the days after', () => {
    const cleared = unpause(monday, 'day:2026-11-11')

    expect(statsOf(cleared, 'day:2026-11-11')).toMatchObject({ total: 0, paused: false })
    expect(statsOf(cleared, 'day:2026-11-12').paused).toBe(false)
    // The day that ran out is history and stays as it was.
    expect(statsOf(cleared, 'day:2026-11-10').paused).toBe(true)
  })

  test('a day that was not paused hands nothing on', () => {
    const calm = folded([mail('or1', 'orders', 'payments', 'tell')], crew)

    expect(statsOf(calm, 'day:2026-11-11').paused).toBe(false)
  })
})

describe('fold: open items (PROTOCOL 3 table)', () => {
  test('an order opens an order item', () => {
    const ledger = folded([order('m4', 'orders', 'W-1', { text: '\n  Add POST /orders  \nwith idempotency keys' })])

    expect(ledger.open).toEqual([{ id: 'm4', kind: 'order', from: 'manager', to: 'orders', work: 'W-1', scope: 'W-1', ts: T0 + 4 * MIN, first: 'Add POST /orders', reminded: false }])
  })

  test('the first line of an item is cut at 80 chars', () => {
    const ledger = folded([order('m1', 'orders', 'W-1', { text: 'x'.repeat(200) })])

    expect(ledger.open[0]?.first.length).toBe(80)
  })

  test('ask and escalate open an item each; an item without a work has the day scope', () => {
    const ledger = folded([
      mail('or1', 'orders', 'payments', 'ask'),
      mail('or2', 'orders', 'manager', 'escalate', { category: 'scope' }),
    ])

    expect(ledger.open.map(item => [item.id, item.kind, item.from, item.to, item.scope, item.work])).toEqual([
      ['or1', 'ask', 'orders', 'payments', 'day:2026-11-10', undefined],
      ['or2', 'escalate', 'orders', 'manager', 'day:2026-11-10', undefined],
    ])
    expect(ledger.open.every(item => item.deliveredAt === undefined && !item.reminded)).toBe(true)
  })

  test('tell, nudge and notice open nothing', () => {
    const ledger = folded([mail('or1', 'orders', 'payments', 'tell'), mail('o1', 'office', 'orders', 'nudge'), mail('o2', 'office', 'manager', 'notice')])

    expect(ledger.open).toEqual([])
  })

  test('a reply closes the ask it names, and only that one', () => {
    const asked = folded([mail('or1', 'orders', 'payments', 'ask'), mail('or2', 'orders', 'payments', 'ask')])
    const answered = fold(asked, mail('pa1', 'payments', 'orders', 'reply', { re: 'or1' }), CREW, 'payments')

    expect(answered.open.map(item => item.id)).toEqual(['or2'])
  })

  test('a reply from a seat the ask was not addressed to closes nothing', () => {
    const asked = folded([mail('or1', 'orders', 'payments', 'ask')])

    expect(fold(asked, mail('in1', 'inventory', 'orders', 'reply', { re: 'or1' }), CREW, 'inventory').open).toHaveLength(1)
  })

  test('a reply or a bounce closes an escalation', () => {
    const raised = folded([mail('or1', 'orders', 'manager', 'escalate', { category: 'contract' }), mail('pa1', 'payments', 'manager', 'escalate', { category: 'scope' })])
    const replied = fold(raised, mail('m1', 'manager', 'orders', 'reply', { re: 'or1' }), CREW, 'manager')
    const bounced = fold(replied, mail('m2', 'manager', 'payments', 'bounce', { re: 'pa1' }), CREW, 'manager')

    expect(replied.open.map(item => item.id)).toEqual(['pa1'])
    expect(bounced.open).toEqual([])
  })

  test('a bounce does not close an ask', () => {
    const asked = folded([mail('m1', 'manager', 'orders', 'ask')])

    expect(fold(asked, mail('or1', 'orders', 'manager', 'bounce', { re: 'm1' }), CREW, 'orders').open).toHaveLength(1)
  })

  test('fold never changes the ledger or the envelope it was given', () => {
    const start = frozen(folded([order('m1', 'orders', 'W-1'), mail('or1', 'orders', 'payments', 'ask', { work: 'W-1' })]))
    const next = fold(start, frozen(report('or2', 'orders', 'W-1', 'blocked', 'm1')), frozen(crewOf()), 'orders')

    expect(orderOf(start, 'W-1', 'orders')?.state).toBeUndefined()
    expect(orderOf(next, 'W-1', 'orders')?.state).toBe('blocked')
    expect(start.seq).toEqual({ manager: 1, orders: 1 })
  })
})

describe('orders and reports (PROTOCOL 3 Reports)', () => {
  test('order replacement: a newer order for the same work and member replaces the open one', () => {
    const ledger = folded([order('m1', 'orders', 'W-1'), order('m2', 'payments', 'W-1'), order('m3', 'orders', 'W-2'), order('m4', 'orders', 'W-1')])

    expect(ledger.open.map(item => item.id)).toEqual(['m2', 'm3', 'm4'])
    expect(orderOf(ledger, 'W-1', 'orders')?.id).toBe('m4')
    expect(orderOf(ledger, 'W-2', 'orders')?.id).toBe('m3')
    expect(orderOf(ledger, 'W-1', 'payments')?.id).toBe('m2')
  })

  test('a replacing order starts clean: no state, not reminded, not delivered', () => {
    const blocked = remind(deliver(folded([order('m1', 'orders', 'W-1'), report('or1', 'orders', 'W-1', 'blocked', 'm1')]), [order('m1', 'orders', 'W-1')], 'orders', T0), ['m1'])
    const replaced = fold(blocked, order('m2', 'orders', 'W-1'), CREW, 'manager')

    const next = orderOf(replaced, 'W-1', 'orders')

    expect(next).toMatchObject({ id: 'm2', kind: 'order', from: 'manager', to: 'orders', work: 'W-1', scope: 'W-1', ts: T0 + 2 * MIN, first: 'order m2', reminded: false })
    expect(next?.state).toBeUndefined()
    expect(next?.deliveredAt).toBeUndefined()
    expect(next !== undefined && 'stateAt' in next).toBe(false)
  })

  test('a replacing order remembers which orders it replaced, back to the newest one that was delivered', () => {
    // Not a field of the type: the send tool reads it to fill `re` for a member that read an order since replaced.
    const replaces = (ledger: Ledger): unknown => (orderOf(ledger, 'W-1', 'orders') as { replaces?: string[] } | undefined)?.replaces
    const one = folded([order('m1', 'orders', 'W-1')])

    expect(replaces(one)).toBeUndefined()
    expect(replaces(folded([order('m2', 'orders', 'W-1')], CREW, one))).toEqual(['m1'])
    // Undelivered ones in a row are all kept: any of them may be in the batch of the run in progress.
    expect(replaces(folded([order('m2', 'orders', 'W-1'), order('m3', 'orders', 'W-1')], CREW, one))).toEqual(['m1', 'm2'])
    // A delivered one starts the list anew: what came before it the member has left behind.
    const read = deliver(folded([order('m2', 'orders', 'W-1')], CREW, one), [order('m2', 'orders', 'W-1')], 'orders', T0)

    expect(replaces(folded([order('m3', 'orders', 'W-1')], CREW, read))).toEqual(['m2'])
    expect(replaces(folded([order('m3', 'orders', 'W-1'), order('m4', 'orders', 'W-1')], CREW, read))).toEqual(['m2', 'm3'])
    // Another member's order and another work's are not replaced.
    expect(replaces(folded([order('m2', 'payments', 'W-1'), order('m3', 'orders', 'W-2')], CREW, one))).toBeUndefined()
    // An order after a done one replaced nothing.
    expect(replaces(folded([report('or1', 'orders', 'W-1', 'done', 'm1'), order('m2', 'orders', 'W-1')], CREW, one))).toBeUndefined()
    // deliver and remind keep the note.
    expect(replaces(remind(deliver(folded([order('m2', 'orders', 'W-1')], CREW, one), [mail('pa1', 'payments', 'orders', 'tell', { work: 'W-1' })], 'orders', T0), ['m2']))).toEqual(['m1'])
  })

  test('report on the current order: done closes it and records the id', () => {
    const ledger = folded([order('m1', 'orders', 'W-1'), report('or1', 'orders', 'W-1', 'done', 'm1')])

    expect(ledger.open).toEqual([])
    expect(ledger.doneOrders).toEqual(['m1'])
  })

  test('report on the current order: blocked and partial set its state and it stays open', () => {
    const blocked = folded([order('m1', 'orders', 'W-1'), report('or1', 'orders', 'W-1', 'blocked', 'm1')])
    const partial = fold(blocked, report('or2', 'orders', 'W-1', 'partial', 'm1'), CREW, 'orders')
    const done = fold(partial, report('or3', 'orders', 'W-1', 'done', 'm1'), CREW, 'orders')

    expect(orderOf(blocked, 'W-1', 'orders')?.state).toBe('blocked')
    expect(orderOf(partial, 'W-1', 'orders')?.state).toBe('partial')
    expect(blocked.doneOrders).toEqual([])
    expect(done.open).toEqual([])
    expect(done.doneOrders).toEqual(['m1'])
  })

  test('report on a replaced order: it is counted, and the open order stays as it is', () => {
    const start = folded([order('m4', 'orders', 'W-1'), order('m7', 'orders', 'W-1')])
    const late = report('or1', 'orders', 'W-1', 'done', 'm4')
    const ledger = fold(start, late, CREW, 'orders')

    expect(reportIsCurrent(start, late)).toBe(false)
    expect(reportIsCurrent(ledger, late)).toBe(false)
    expect(ledger.open).toEqual(start.open)
    expect(ledger.doneOrders).toEqual([])
    expect(statsOf(ledger, 'W-1').total).toBe(3)

    // A blocked report on the replaced order does not mark the new one either.
    expect(orderOf(fold(start, report('or2', 'orders', 'W-1', 'blocked', 'm4'), CREW, 'orders'), 'W-1', 'orders')?.state).toBeUndefined()
  })

  test('report on an order that is already done: nothing changes, and it is not "about a replaced order"', () => {
    const start = folded([order('m1', 'orders', 'W-1'), report('or1', 'orders', 'W-1', 'done', 'm1')])
    const again = report('o3', 'orders', 'W-1', 'blocked', 'm1', { auto: true })
    const ledger = fold(start, again, CREW, 'office')

    expect(reportIsCurrent(start, again)).toBe(true)
    expect(ledger.open).toEqual([])
    expect(ledger.doneOrders).toEqual(['m1'])
  })

  test('a done order does not shield the order that follows it', () => {
    const start = folded([order('m1', 'orders', 'W-1'), report('or1', 'orders', 'W-1', 'done', 'm1'), order('m2', 'orders', 'W-1')])
    const stale = report('or2', 'orders', 'W-1', 'done', 'm1')

    // The stale report names a finished order: the new order stays open.
    expect(orderOf(fold(start, stale, CREW, 'orders'), 'W-1', 'orders')?.id).toBe('m2')
  })

  test('reportIsCurrent is the same before and after the report is folded', () => {
    const start = folded([order('m1', 'orders', 'W-1'), order('m2', 'payments', 'W-1')])
    const done = report('or1', 'orders', 'W-1', 'done', 'm1')
    const partial = report('pa1', 'payments', 'W-1', 'partial', 'm2')

    expect(reportIsCurrent(start, done)).toBe(true)
    expect(reportIsCurrent(fold(start, done, CREW, 'orders'), done)).toBe(true)
    expect(reportIsCurrent(start, partial)).toBe(true)
    expect(reportIsCurrent(fold(start, partial, CREW, 'payments'), partial)).toBe(true)
  })

  test("reportIsCurrent: another member's order id, or no id, is not current", () => {
    const start = folded([order('m1', 'orders', 'W-1'), order('m2', 'payments', 'W-1')])

    expect(reportIsCurrent(start, report('or1', 'orders', 'W-1', 'done', 'm2'))).toBe(false)
    expect(reportIsCurrent(start, mail('or1', 'orders', 'manager', 'report', { work: 'W-1', status: 'done' }))).toBe(false)
    expect(reportIsCurrent(start, report('or1', 'orders', 'W-2', 'done', 'm1'))).toBe(false)
  })

  test("a report with another member's order id closes nothing", () => {
    const start = folded([order('m1', 'orders', 'W-1'), order('m2', 'payments', 'W-1')])

    expect(fold(start, report('or1', 'orders', 'W-1', 'done', 'm2'), CREW, 'orders').open).toHaveLength(2)
  })

  test('the onboarding order is closed by its report like any other', () => {
    const hired = folded([mail('o1', 'office', 'orders', 'order', { work: 'onboard' })])

    expect(orderOf(hired, 'onboard', 'orders')?.from).toBe('office')
    expect(fold(hired, report('or1', 'orders', 'onboard', 'done', 'o1'), CREW, 'orders').open).toEqual([])
  })

  test('doneOrders keeps the newest 200', () => {
    let ledger = newLedger()

    for (let n = 1; n <= 205; n++) {
      ledger = fold(ledger, order(`m${n}`, 'orders', 'W-1'), CREW, 'manager')
      ledger = fold(ledger, report(`or${n}`, 'orders', 'W-1', 'done', `m${n}`), CREW, 'orders')
    }

    expect(ledger.doneOrders).toHaveLength(200)
    expect(ledger.doneOrders[0]).toBe('m6')
    expect(ledger.doneOrders[199]).toBe('m205')
  })
})

describe('reading the open items', () => {
  const ledger = folded([
    order('m1', 'orders', 'W-1'),
    order('m2', 'payments', 'W-1'),
    mail('or1', 'orders', 'payments', 'ask', { work: 'W-1' }),
    mail('or2', 'orders', 'manager', 'escalate', { work: 'W-1', category: 'contract' }),
  ])

  test('openTo: what waits for an answer from a seat', () => {
    expect(openTo(ledger, 'orders').map(item => item.id)).toEqual(['m1'])
    expect(openTo(ledger, 'payments').map(item => item.id)).toEqual(['m2', 'or1'])
    expect(openTo(ledger, 'manager').map(item => item.id)).toEqual(['or2'])
    expect(openTo(ledger, 'inventory')).toEqual([])
  })

  test('openFrom: what a seat waits on', () => {
    expect(openFrom(ledger, 'orders').map(item => item.id)).toEqual(['or1', 'or2'])
    expect(openFrom(ledger, 'manager').map(item => item.id)).toEqual(['m1', 'm2'])
    expect(openFrom(ledger, 'payments')).toEqual([])
  })

  test('orderOf: the open order of a seat in a work', () => {
    expect(orderOf(ledger, 'W-1', 'orders')?.id).toBe('m1')
    expect(orderOf(ledger, 'W-2', 'orders')).toBeUndefined()
    expect(orderOf(ledger, 'W-1', 'inventory')).toBeUndefined()
    // An ask in that work is no order.
    expect(orderOf(folded([mail('or1', 'orders', 'payments', 'ask', { work: 'W-1' })]), 'W-1', 'payments')).toBeUndefined()
  })

  test('live: an order, ask or escalate matters while its item is open', () => {
    const ask = mail('or1', 'orders', 'payments', 'ask', { work: 'W-1' })
    const answered = fold(ledger, mail('pa1', 'payments', 'orders', 'reply', { work: 'W-1', re: 'or1' }), CREW, 'payments')
    const replaced = fold(ledger, order('m3', 'orders', 'W-1'), CREW, 'manager')

    expect(live(ledger, ask)).toBe(true)
    expect(live(answered, ask)).toBe(false)
    expect(live(ledger, order('m1', 'orders', 'W-1'))).toBe(true)
    expect(live(replaced, order('m1', 'orders', 'W-1'))).toBe(false)
    expect(live(replaced, order('m3', 'orders', 'W-1'))).toBe(true)
    expect(live(dropWork(ledger, 'W-1'), mail('or2', 'orders', 'manager', 'escalate', { work: 'W-1', category: 'contract' }))).toBe(false)
  })

  test('live: that somebody else leads an order matters while the order is open', () => {
    const told = mail('o3', 'office', 'orders', 'notice', { work: 'W-1', re: 'm1', quiet: true })

    expect(live(ledger, told)).toBe(true)
    expect(live(fold(ledger, report('or1', 'orders', 'W-1', 'partial', 'm1'), CREW, 'orders'), told)).toBe(true)
    expect(live(fold(ledger, report('or1', 'orders', 'W-1', 'done', 'm1'), CREW, 'orders'), told)).toBe(false)
  })

  test('live: everything else is information and stays live', () => {
    const empty = newLedger()

    expect(live(empty, mail('or5', 'orders', 'payments', 'tell'))).toBe(true)
    expect(live(empty, mail('o5', 'office', 'orders', 'notice', { re: 'm1' }))).toBe(true)
    expect(live(empty, mail('pa5', 'payments', 'orders', 'reply', { re: 'or1' }))).toBe(true)
    expect(live(empty, report('or6', 'orders', 'W-1', 'done', 'm1'))).toBe(true)
    expect(live(empty, mail('m9', 'manager', 'orders', 'bounce', { re: 'or2' }))).toBe(true)
    expect(live(empty, mail('o1', 'office', 'orders', 'nudge'))).toBe(true)
    expect(live(empty, mail('o2', 'office', 'manager', 'notice'))).toBe(true)
  })
})

describe('deliver', () => {
  const m1 = order('m1', 'orders', 'W-1')
  const ask = mail('pa1', 'payments', 'orders', 'ask', { work: 'W-1' })
  const start = folded([m1, order('m2', 'payments', 'W-1'), ask])

  test('sets deliveredAt on the open items of the batch', () => {
    const ledger = deliver(start, [m1, ask], 'orders', T0 + 5 * MIN)

    expect(ledger.open.map(item => [item.id, item.deliveredAt])).toEqual([
      ['m1', T0 + 5 * MIN],
      ['m2', undefined],
      ['pa1', T0 + 5 * MIN],
    ])
  })

  test('an item addressed to another seat is not marked, whatever the batch holds', () => {
    const ledger = deliver(start, [m1, order('m2', 'payments', 'W-1')], 'orders', T0)

    expect(orderOf(ledger, 'W-1', 'payments')?.deliveredAt).toBeUndefined()
  })

  test('the first delivery time stays', () => {
    const once = deliver(start, [m1], 'orders', T0 + MIN)

    expect(orderOf(deliver(once, [m1], 'orders', T0 + 9 * MIN), 'W-1', 'orders')?.deliveredAt).toBe(T0 + MIN)
  })

  test('envelopes without an open item (tells, replies, replaced orders) change nothing', () => {
    const ledger = deliver(start, [mail('pa7', 'payments', 'orders', 'tell'), order('m0', 'orders', 'W-2')], 'orders', T0)

    expect(ledger.open).toEqual(start.open)
  })

  test('the manager reads an escalation', () => {
    const raise = mail('or4', 'orders', 'manager', 'escalate', { work: 'W-1', category: 'contract' })
    const ledger = deliver(fold(start, raise, CREW, 'orders'), [raise], 'manager', T0 + 7 * MIN)

    expect(openTo(ledger, 'manager')[0]?.deliveredAt).toBe(T0 + 7 * MIN)
  })

  // The order was read, the member reported blocked at minute 10 and was reminded.
  const blocked = remind(fold(deliver(start, [m1], 'orders', T0 + 2 * MIN), report('or10', 'orders', 'W-1', 'blocked', 'm1'), CREW, 'orders'), ['m1'])

  test('PROTOCOL 3 Reports: a later envelope in that work clears state and reminded', () => {
    expect(orderOf(blocked, 'W-1', 'orders')).toMatchObject({ state: 'blocked', reminded: true })

    const told = deliver(blocked, [mail('m20', 'manager', 'orders', 'tell', { work: 'W-1' })], 'orders', T0 + 30 * MIN)
    const item = orderOf(told, 'W-1', 'orders')

    expect(item?.state).toBeUndefined()
    expect(item?.reminded).toBe(false)
    expect(item?.deliveredAt).toBe(T0 + 2 * MIN)
    expect(item).toEqual({ id: 'm1', kind: 'order', from: 'manager', to: 'orders', work: 'W-1', scope: 'W-1', ts: T0 + MIN, first: 'order m1', deliveredAt: T0 + 2 * MIN, reminded: false })
  })

  test('a reply from a colleague in that work clears a partial state too', () => {
    const partial = fold(blocked, report('or11', 'orders', 'W-1', 'partial', 'm1'), CREW, 'orders')
    const ledger = deliver(partial, [mail('pa30', 'payments', 'orders', 'reply', { work: 'W-1', re: 'or9' })], 'orders', T0 + 40 * MIN)

    expect(orderOf(ledger, 'W-1', 'orders')?.state).toBeUndefined()
  })

  test('the order itself clears nothing', () => {
    const ledger = deliver(blocked, [m1], 'orders', T0 + 30 * MIN)

    expect(orderOf(ledger, 'W-1', 'orders')).toMatchObject({ state: 'blocked', reminded: true })
  })

  test('mail in another work, or with no work, clears nothing', () => {
    const ledger = deliver(blocked, [mail('m20', 'manager', 'orders', 'tell', { work: 'W-2' }), mail('pa20', 'payments', 'orders', 'tell')], 'orders', T0 + 30 * MIN)

    expect(orderOf(ledger, 'W-1', 'orders')).toMatchObject({ state: 'blocked', reminded: true })
  })

  test('mail delivered to another seat clears nothing', () => {
    const ledger = deliver(blocked, [mail('m20', 'manager', 'payments', 'tell', { work: 'W-1' })], 'payments', T0 + 30 * MIN)

    expect(orderOf(ledger, 'W-1', 'orders')).toMatchObject({ state: 'blocked', reminded: true })
  })

  test("the office's own nudge clears nothing: it is what reminded records", () => {
    const waiting = remind(deliver(start, [m1], 'orders', T0 + 2 * MIN), ['m1'])
    const nudged = deliver(waiting, [mail('o20', 'office', 'orders', 'nudge', { work: 'W-1' })], 'orders', T0 + 30 * MIN)

    expect(orderOf(nudged, 'W-1', 'orders')?.reminded).toBe(true)
  })

  test('reminded alone is cleared by later mail in that work', () => {
    const waiting = remind(deliver(start, [m1], 'orders', T0 + 2 * MIN), ['m1'])
    const told = deliver(waiting, [mail('pa20', 'payments', 'orders', 'tell', { work: 'W-1' })], 'orders', T0 + 30 * MIN)

    expect(orderOf(told, 'W-1', 'orders')?.reminded).toBe(false)
  })

  test('mail the member read before it reported does not clear the report (the batch of that same run)', () => {
    // The run read a colleague's reply (sent at minute 5), then reported blocked at minute 10; the batch is marked
    // delivered when the run ends.
    const settled = deliver(blocked, [mail('pa5', 'payments', 'orders', 'reply', { work: 'W-1', re: 'or4' })], 'orders', T0 + 12 * MIN)

    expect(orderOf(settled, 'W-1', 'orders')).toMatchObject({ state: 'blocked', reminded: true })

    // Mail sent after the report is news.
    const later = deliver(settled, [mail('pa11', 'payments', 'orders', 'tell', { work: 'W-1' })], 'orders', T0 + 20 * MIN)

    expect(orderOf(later, 'W-1', 'orders')?.state).toBeUndefined()
  })

  test('a ledger read back without the report time clears as the contract words it', () => {
    const bare: Ledger = JSON.parse(JSON.stringify(blocked)) as Ledger
    const stripped: Ledger = { ...bare, open: bare.open.map(item => (item.id === 'm1' ? { id: item.id, kind: item.kind, from: item.from, to: item.to, work: 'W-1', scope: item.scope, ts: item.ts, first: item.first, reminded: true, state: 'blocked' } : item)) }
    const ledger = deliver(stripped, [mail('pa5', 'payments', 'orders', 'reply', { work: 'W-1', re: 'or4' })], 'orders', T0 + 12 * MIN)

    expect(orderOf(ledger, 'W-1', 'orders')?.state).toBeUndefined()
  })

  test('deliver never changes the ledger it was given', () => {
    const before = frozen(JSON.parse(JSON.stringify(blocked)) as Ledger)

    deliver(before, [m1, mail('m20', 'manager', 'orders', 'tell', { work: 'W-1' })], 'orders', T0 + 30 * MIN)

    expect(orderOf(before, 'W-1', 'orders')).toMatchObject({ state: 'blocked', reminded: true })
  })
})

describe('remind, dropSeat, dropWork', () => {
  const start = folded([
    order('m1', 'orders', 'W-1'),
    order('m2', 'payments', 'W-1'),
    order('m3', 'orders', 'W-2'),
    mail('or1', 'orders', 'payments', 'ask', { work: 'W-1' }),
    mail('pa1', 'payments', 'inventory', 'ask', { work: 'W-1' }),
    mail('or2', 'orders', 'manager', 'escalate', { work: 'W-2', category: 'scope' }),
    mail('or3', 'orders', 'inventory', 'ask'),
  ])

  test('remind marks the named items only', () => {
    const ledger = remind(start, ['or1', 'm2', 'nothing'])

    expect(ledger.open.filter(item => item.reminded).map(item => item.id)).toEqual(['m2', 'or1'])
    expect(start.open.some(item => item.reminded)).toBe(false)
  })

  test('dropSeat closes every open item to or from the seat', () => {
    const ledger = dropSeat(start, 'orders')

    expect(ledger.open.map(item => item.id)).toEqual(['m2', 'pa1'])
    expect(dropSeat(start, 'nobody').open).toEqual(start.open)
    // The counts are history and stay.
    expect(statsOf(ledger, 'W-1').total).toBe(statsOf(start, 'W-1').total)
    expect(ledger.seq).toEqual(start.seq)
  })

  test('dropWork drops the open items of that work and no other', () => {
    const ledger = dropWork(start, 'W-1')

    expect(ledger.open.map(item => item.id)).toEqual(['m3', 'or2', 'or3'])
    expect(dropWork(start, 'W-7').open).toEqual(start.open)
    expect(start.open).toHaveLength(7)
  })
})

// ---------------------------------------------------------------------------------------------------------------
// admissible: rules 1–3 for an envelope as written
// ---------------------------------------------------------------------------------------------------------------

/** m1 order → orders (W-1) · m2 order → payments (W-1) · or1 ask orders → payments · m3 ask manager → orders · or2 escalate. */
const BASE = folded([
  order('m1', 'orders', 'W-1'),
  order('m2', 'payments', 'W-1'),
  mail('or1', 'orders', 'payments', 'ask', { work: 'W-1' }),
  mail('m3', 'manager', 'orders', 'ask', { work: 'W-1' }),
  mail('or2', 'orders', 'manager', 'escalate', { work: 'W-1', category: 'contract' }),
])

function why(env: Envelope, ledger: Ledger = BASE, crew: CrewFile = CREW): string {
  return admissible(ledger, env, crew) ?? ''
}

function passes(env: Envelope, ledger: Ledger = BASE, crew: CrewFile = CREW): boolean {
  return admissible(ledger, env, crew) === undefined
}

describe('admissible rule 1: the kind table (PROTOCOL 3)', () => {
  test('order: manager → member, office → member', () => {
    expect(passes(order('m9', 'inventory', 'W-1'))).toBe(true)
    expect(passes(mail('o9', 'office', 'inventory', 'order', { work: 'onboard' }))).toBe(true)
    expect(passes(mail('o9', 'office', 'inventory', 'order', { work: 'W-1' }))).toBe(true)
  })

  test('order: refused from a member, to the manager, to the boss, to nobody', () => {
    expect(why(mail('or9', 'orders', 'payments', 'order', { work: 'W-1' }))).toBe('a member sends kind=ask, reply, tell, report or escalate.')
    expect(why(mail('b9', 'boss', 'orders', 'order', { work: 'W-1' }))).toBe('boss is not on the team.')
    expect(why(order('m9', 'manager', 'W-1'))).toBe('you cannot write to yourself.')
    expect(why(order('m9', 'boss', 'W-1'))).toBe('an order goes to a member. The team: orders, payments, inventory.')
    expect(why(order('m9', 'office', 'W-1'))).toContain('an order goes to a member.')
    expect(why(order('m9', 'paymnts', 'W-1'))).toBe('no seat named "paymnts". The team: orders, payments, inventory.')
  })

  test('report: member → manager', () => {
    expect(passes(report('or9', 'orders', 'W-1', 'done', 'm1'))).toBe(true)
    expect(passes(report('o9', 'orders', 'W-1', 'blocked', 'm1', { auto: true }))).toBe(true)
  })

  test('report: refused from the manager and to anyone but the manager', () => {
    expect(why(mail('m9', 'manager', 'orders', 'report', { work: 'W-1', status: 'done', re: 'm1' }))).toBe('the manager sends kind=order, ask, reply, tell or bounce.')
    expect(why(mail('or9', 'orders', 'payments', 'report', { work: 'W-1', status: 'done', re: 'm1' }))).toBe('a report goes to the manager: leave to out.')
    expect(why(mail('or9', 'orders', 'boss', 'report', { work: 'W-1', status: 'done', re: 'm1' }))).toBe('a report goes to the manager: leave to out.')
  })

  test('ask: any seat → any seat', () => {
    expect(passes(mail('or9', 'orders', 'inventory', 'ask'))).toBe(true)
    expect(passes(mail('m9', 'manager', 'payments', 'ask'))).toBe(true)
    expect(passes(mail('pa9', 'payments', 'orders', 'ask', { work: 'W-1' }))).toBe(true)
  })

  test('ask: refused member → manager, anything → boss, to itself, from the boss or the office', () => {
    expect(why(mail('or9', 'orders', 'manager', 'ask'))).toContain('a member reaches the manager with report or escalate')
    expect(why(mail('or9', 'orders', 'manager', 'ask'))).toContain('kind=escalate')
    expect(why(mail('or9', 'orders', 'boss', 'ask'))).toBe('only the manager talks to the boss: send a report or an escalate.')
    expect(why(mail('m9', 'manager', 'boss', 'ask'))).toContain('the boss reads your own answer')
    expect(why(mail('or9', 'orders', 'orders', 'ask'))).toBe('you cannot write to yourself.')
    expect(why(mail('b9', 'boss', 'orders', 'ask'))).toBe('boss is not on the team.')
    expect(why(mail('o9', 'office', 'orders', 'ask'))).toBe('the office sends order, nudge or notice.')
    expect(why(mail('or9', 'orders', 'office', 'ask'))).toBe('no seat named "office". The team: payments, inventory.')
  })

  test('tell: any seat → any seat', () => {
    expect(passes(mail('or9', 'orders', 'inventory', 'tell'))).toBe(true)
    expect(passes(mail('m9', 'manager', 'payments', 'tell', { work: 'W-2' }))).toBe(true)
  })

  test('tell: refused member → manager and anything → boss', () => {
    expect(why(mail('or9', 'orders', 'manager', 'tell'))).toBe('a member reaches the manager with report or escalate: put it in your report.')
    expect(why(mail('or9', 'orders', 'boss', 'tell'))).toBe('only the manager talks to the boss: send a report or an escalate.')
    expect(why(mail('m9', 'manager', 'boss', 'tell'))).toContain('the boss reads your own answer')
    expect(why(mail('m9', 'manager', 'manager', 'tell'))).toBe('you cannot write to yourself.')
  })

  test('reply: the addressee of an open ask or escalation → its sender', () => {
    expect(passes(mail('pa9', 'payments', 'orders', 'reply', { work: 'W-1', re: 'or1' }))).toBe(true)
    expect(passes(mail('or9', 'orders', 'manager', 'reply', { work: 'W-1', re: 'm3' }))).toBe(true)
    expect(passes(mail('m9', 'manager', 'orders', 'reply', { work: 'W-1', re: 'or2' }))).toBe(true)
    expect(passes(mail('o9', 'payments', 'orders', 'reply', { work: 'W-1', re: 'or1', auto: true }))).toBe(true)
  })

  test('reply: refused when nothing open with that id is addressed to the sender', () => {
    const nothing = 'nothing open with that id — a tell or a reply is never answered.'

    expect(why(mail('pa9', 'payments', 'orders', 'reply', { re: 'or77' }))).toBe(nothing)
    // Open, but addressed to payments.
    expect(why(mail('in9', 'inventory', 'orders', 'reply', { re: 'or1' }))).toBe(nothing)
    // Its own ask.
    expect(why(mail('or9', 'orders', 'payments', 'reply', { re: 'or1' }))).toBe(nothing)
    // Already answered.
    const answered = fold(BASE, mail('pa8', 'payments', 'orders', 'reply', { work: 'W-1', re: 'or1' }), CREW, 'payments')

    expect(why(mail('pa9', 'payments', 'orders', 'reply', { work: 'W-1', re: 'or1' }), answered)).toBe(nothing)
  })

  test('reply: refused without re, to another seat than the asker, to an order', () => {
    expect(why(mail('pa9', 'payments', 'orders', 'reply'))).toBe('a reply needs re=<id of what it answers>. Open for you: #or1 from orders.')
    expect(why(mail('in9', 'inventory', 'orders', 'reply'))).toBe('a reply needs re=<id of what it answers>, and nothing is open for you — a tell or a reply is never answered.')
    expect(why(mail('pa9', 'payments', 'inventory', 'reply', { re: 'or1' }))).toBe('#or1 came from orders: leave to out.')
    expect(why(mail('or9', 'orders', 'manager', 'reply', { re: 'm1' }))).toBe('#m1 is an order: answer it with kind=report.')
  })

  test('say and answer are kinds no more: a line an outbox kept from before they went is refused, whoever wrote it', () => {
    expect(why(mail('b9', 'boss', 'orders', 'say' as Kind))).toBe('boss is not on the team.')
    expect(why(mail('o9', 'orders', 'boss', 'answer' as Kind, { re: 'b1', auto: true }))).toBe('a member sends kind=ask, reply, tell, report or escalate.')
    expect(why(mail('or9', 'orders', 'payments', 'say' as Kind))).toBe('a member sends kind=ask, reply, tell, report or escalate.')
  })

  test('escalate: member → manager', () => {
    expect(passes(mail('pa9', 'payments', 'manager', 'escalate', { category: 'architecture' }))).toBe(true)
    expect(passes(mail('pa9', 'payments', 'manager', 'escalate', { category: 'blocked', work: 'W-1', force: true }))).toBe(true)
  })

  test('escalate: refused from the manager and to a colleague', () => {
    expect(why(mail('m9', 'manager', 'orders', 'escalate', { category: 'scope' }))).toBe('the manager sends kind=order, ask, reply, tell or bounce.')
    expect(why(mail('pa9', 'payments', 'orders', 'escalate', { category: 'scope' }))).toBe('an escalate goes to the manager: leave to out.')
  })

  test('bounce: manager → the member whose escalation is open', () => {
    expect(passes(mail('m9', 'manager', 'orders', 'bounce', { work: 'W-1', re: 'or2' }))).toBe(true)
  })

  test('bounce: refused from a member, without an open escalation, to another member', () => {
    expect(why(mail('or9', 'orders', 'payments', 'bounce', { re: 'or1' }))).toBe('a member sends kind=ask, reply, tell, report or escalate.')
    expect(why(mail('m9', 'manager', 'orders', 'bounce', { re: 'or88' }))).toBe('nothing open with that id — a tell or a reply is never answered.')
    // The manager's own ask is not addressed to the manager.
    expect(why(mail('m9', 'manager', 'orders', 'bounce', { re: 'm3' }))).toBe('nothing open with that id — a tell or a reply is never answered.')
    expect(why(mail('m9', 'manager', 'payments', 'bounce', { re: 'or2' }))).toBe('#or2 came from orders: leave to out.')
    expect(why(mail('m9', 'manager', 'orders', 'bounce'))).toBe('a bounce needs re=<id of what it answers>. Open for you: #or2 from orders.')
    expect(why(mail('m9', 'manager', 'boss', 'bounce', { re: 'or2' }))).toContain('a bounce goes to a member.')
  })

  test('nudge and notice: office → any seat', () => {
    expect(passes(mail('o9', 'office', 'orders', 'nudge'))).toBe(true)
    expect(passes(mail('o9', 'office', 'manager', 'notice', { urgent: true }))).toBe(true)
    expect(passes(mail('o9', 'office', 'payments', 'notice'))).toBe(true)
  })

  test('nudge and notice: refused from a seat and to the boss', () => {
    expect(why(mail('or9', 'orders', 'payments', 'nudge'))).toBe('a member sends kind=ask, reply, tell, report or escalate.')
    expect(why(mail('m9', 'manager', 'orders', 'notice'))).toBe('the manager sends kind=order, ask, reply, tell or bounce.')
    expect(why(mail('o9', 'office', 'boss', 'notice'))).toContain('no seat named "boss".')
  })

  test('the recipient exists: a fired member is named as gone', () => {
    expect(why(mail('or9', 'orders', 'billing', 'ask'))).toBe('billing was let go; decide without it.')
    expect(why(order('m9', 'billing', 'W-1'))).toBe('billing was let go; decide without it.')
  })

  test('the sender exists', () => {
    expect(why(mail('zz9', 'stranger', 'orders', 'ask'))).toBe('stranger is not on the team.')
    expect(why(mail('bi9', 'billing', 'orders', 'ask'))).toBe('billing is no longer on the team.')
  })

  test('an unknown kind is refused with the kinds the sender has', () => {
    expect(why(mail('or9', 'orders', 'payments', '' as Kind))).toBe('a member sends kind=ask, reply, tell, report or escalate.')
    expect(why(mail('m9', 'manager', 'payments', 'command' as Kind))).toBe('the manager sends kind=order, ask, reply, tell or bounce.')
  })

  test('a missing recipient is asked for', () => {
    expect(why(mail('or9', 'orders', '', 'ask'))).toBe('name the recipient: to=<seat>. The team: payments, inventory.')
    expect(why(order('m9', '', 'W-1'))).toBe('name the recipient: to=<seat>. The team: orders, payments, inventory.')
  })
})

describe('admissible rule 2: the text (PROTOCOL 4)', () => {
  const long = (chars: number): string => 'x'.repeat(chars)

  test('an empty text is refused', () => {
    expect(why(mail('or9', 'orders', 'inventory', 'ask', { text: '' }))).toBe('the text is empty: write what you have to say.')
    expect(why(mail('or9', 'orders', 'inventory', 'tell', { text: '  \n\t ' }))).toBe('the text is empty: write what you have to say.')
    expect(why(order('m9', 'inventory', 'W-1', { text: '' }))).toBe('the text is empty: write what you have to say.')
  })

  test('1500 chars for ask, tell, escalate and bounce', () => {
    expect(passes(mail('or9', 'orders', 'inventory', 'ask', { text: long(1500) }))).toBe(true)
    expect(why(mail('or9', 'orders', 'inventory', 'ask', { text: long(1501) }))).toBe('shorten it: 1501 chars, an ask takes 1500.')
    expect(why(mail('or9', 'orders', 'inventory', 'tell', { text: long(1600) }))).toBe('shorten it: 1600 chars, a tell takes 1500.')
    expect(why(mail('or9', 'orders', 'manager', 'escalate', { category: 'scope', text: long(1501) }))).toBe('shorten it: 1501 chars, an escalate takes 1500.')
    expect(why(mail('m9', 'manager', 'orders', 'bounce', { re: 'or2', text: long(1501) }))).toBe('shorten it: 1501 chars, a bounce takes 1500.')
    expect(passes(mail('m9', 'manager', 'orders', 'bounce', { re: 'or2', text: long(1500) }))).toBe(true)
  })

  test('4000 chars for reply and report', () => {
    expect(passes(mail('pa9', 'payments', 'orders', 'reply', { re: 'or1', text: long(4000) }))).toBe(true)
    expect(why(mail('pa9', 'payments', 'orders', 'reply', { re: 'or1', text: long(4001) }))).toBe('shorten it: 4001 chars, a reply takes 4000.')
    expect(passes(report('or9', 'orders', 'W-1', 'done', 'm1', { text: long(4000) }))).toBe(true)
    expect(why(report('or9', 'orders', 'W-1', 'done', 'm1', { text: long(4001) }))).toContain('4001 chars')
  })

  test('a report that is too long is told to keep the detail in the repo', () => {
    expect(why(report('or9', 'orders', 'W-1', 'done', 'm1', { text: long(4630) }))).toBe('shorten it and keep the detail in your repo: 4630 chars, a report takes 4000.')
  })

  test('8000 chars for an order', () => {
    expect(passes(order('m9', 'inventory', 'W-1', { text: long(8000) }))).toBe(true)
    expect(why(order('m9', 'inventory', 'W-1', { text: long(8001) }))).toBe('shorten it: 8001 chars, an order takes 8000.')
  })

  test('the caps come from the policy', () => {
    const crew = crewOf({ policy: { ...POLICY, maxChars: 10, maxReportChars: 20, maxOrderChars: 30 } })

    expect(why(mail('or9', 'orders', 'inventory', 'ask', { text: long(11) }), BASE, crew)).toContain('an ask takes 10.')
    expect(why(mail('pa9', 'payments', 'orders', 'reply', { re: 'or1', text: long(21) }), BASE, crew)).toContain('a reply takes 20.')
    expect(why(order('m9', 'inventory', 'W-1', { text: long(31) }), BASE, crew)).toContain('an order takes 30.')
  })

  test("what the office writes itself is not measured: a skipped envelope would leave its item open for good", () => {
    expect(passes(mail('o9', 'office', 'inventory', 'order', { work: 'onboard', text: long(9000) }))).toBe(true)
    expect(passes(mail('o9', 'payments', 'orders', 'reply', { re: 'or1', auto: true, text: long(5000) }))).toBe(true)
    expect(passes(mail('o9', 'office', 'manager', 'notice', { text: long(20_000) }))).toBe(true)
  })

  test('rule 1 is judged before rule 2', () => {
    expect(why(mail('or9', 'orders', 'manager', 'tell', { text: '' }))).toContain('a member reaches the manager')
  })

  test('rule 2 is judged before rule 3', () => {
    expect(why(order('m9', 'inventory', 'W-77', { text: '' }))).toBe('the text is empty: write what you have to say.')
  })
})

describe('admissible rule 3: what the kind needs (PROTOCOL 3, 4)', () => {
  test('an order needs an open work item', () => {
    expect(why(mail('m9', 'manager', 'inventory', 'order'))).toBe('an order needs work=<id>. Open: W-1, W-2.')
    expect(why(order('m9', 'inventory', 'W-9'))).toBe('W-9 is closed. Open: W-1, W-2.')
    expect(why(order('m9', 'inventory', 'W-77'))).toBe('no work item W-77. Open: W-1, W-2.')
  })

  test('an order when no work item is open says how to open one', () => {
    const crew = crewOf({ works: [] })

    expect(why(mail('m9', 'manager', 'inventory', 'order'), newLedger(), crew)).toContain('open one with the work tool first')
    expect(why(order('m9', 'inventory', 'W-1'), newLedger(), crew)).toBe('no work item W-1, and none is open: open one with the work tool first.')
  })

  test('onboard: only the office orders in it, and the report on it passes', () => {
    const hired = fold(BASE, mail('o1', 'office', 'inventory', 'order', { work: 'onboard' }), CREW, 'office')

    expect(why(order('m9', 'inventory', 'onboard'))).toBe("onboard is the office's own work item: name an open work item.")
    expect(passes(report('in1', 'inventory', 'onboard', 'done', 'o1'), hired)).toBe(true)
    expect(why(mail('in1', 'inventory', 'orders', 'ask', { work: 'onboard' }), hired)).toBe("onboard is the office's own work item: leave work out.")
    expect(why(mail('m9', 'manager', 'inventory', 'tell', { work: 'onboard' }), hired)).toBe("onboard is the office's own work item: name an open work item.")
    // The office's own reminder about the onboarding order.
    expect(passes(mail('o2', 'office', 'inventory', 'nudge', { work: 'onboard' }), hired)).toBe(true)
  })

  test('a work on any envelope must be an open work item', () => {
    expect(why(mail('m9', 'manager', 'orders', 'ask', { work: 'W-9' }))).toBe('W-9 is closed. Open: W-1, W-2.')
    expect(why(mail('m9', 'manager', 'orders', 'tell', { work: 'W-77' }))).toBe('no work item W-77. Open: W-1, W-2.')
    expect(why(mail('or9', 'orders', 'payments', 'ask', { work: 'W-9' }))).toBe('W-9 is closed: leave work out.')
    expect(why(report('or9', 'orders', 'W-9', 'done', 'm1'))).toBe('W-9 is closed: leave work out.')
    expect(why(mail('o9', 'office', 'orders', 'notice', { work: 'W-9' }))).toContain('W-9 is closed')
  })

  test('a report needs work, status and re', () => {
    expect(why(mail('or9', 'orders', 'manager', 'report', { status: 'done', re: 'm1' }))).toBe('a report needs work=<id>.')
    expect(why(mail('or9', 'orders', 'manager', 'report', { work: 'W-1', re: 'm1' }))).toBe('a report needs status=done, blocked or partial.')
    expect(why(mail('or9', 'orders', 'manager', 'report', { work: 'W-1', re: 'm1', status: 'finished' as 'done' }))).toBe('a report needs status=done, blocked or partial.')
    expect(why(mail('or9', 'orders', 'manager', 'report', { work: 'W-1', status: 'done' }))).toBe('a report needs re=<id of the order it answers>.')
    expect(passes(report('or9', 'orders', 'W-1', 'partial', 'm1'))).toBe(true)
  })

  test('a report already written is filed whatever became of its order', () => {
    // About a replaced order, about a finished one, in a work the member has no order in.
    expect(passes(report('or9', 'orders', 'W-1', 'done', 'm0'))).toBe(true)
    expect(passes(report('or9', 'orders', 'W-2', 'done', 'm0'))).toBe(true)
  })

  test('an escalate needs a category', () => {
    expect(why(mail('or9', 'orders', 'manager', 'escalate'))).toBe('an escalate needs category=architecture, contract, blocked or scope.')
    expect(why(mail('or9', 'orders', 'manager', 'escalate', { category: 'urgent' as 'scope' }))).toBe('an escalate needs category=architecture, contract, blocked or scope.')

    for (const category of ['architecture', 'contract', 'blocked', 'scope'] as const) expect(passes(mail('or9', 'orders', 'manager', 'escalate', { category }))).toBe(true)
  })

  test('a member naming a work it has no part in is refused', () => {
    // orders has an order in W-1 only.
    expect(why(mail('or9', 'orders', 'payments', 'ask', { work: 'W-2' }))).toBe('you have no open order or ask in W-2: leave work out, or name W-1.')
    expect(why(mail('or9', 'orders', 'payments', 'tell', { work: 'W-2' }))).toBe('you have no open order or ask in W-2: leave work out, or name W-1.')
    expect(why(mail('or9', 'orders', 'manager', 'escalate', { work: 'W-2', category: 'scope' }))).toBe('you have no open order or ask in W-2: leave work out, or name W-1.')
    // inventory has nothing at all.
    expect(why(mail('in9', 'inventory', 'orders', 'ask', { work: 'W-1' }))).toBe('you have no open order or ask in W-1: leave work out.')
  })

  test('a member may name a work in which it has an open order', () => {
    expect(passes(mail('or9', 'orders', 'inventory', 'ask', { work: 'W-1' }))).toBe(true)
    expect(passes(mail('pa9', 'payments', 'inventory', 'tell', { work: 'W-1' }))).toBe(true)
  })

  test('a member may name a work in which an open ask is addressed to it', () => {
    const asked = fold(BASE, mail('or5', 'orders', 'inventory', 'ask', { work: 'W-1' }), CREW, 'orders')

    expect(passes(mail('in9', 'inventory', 'payments', 'ask', { work: 'W-1' }), asked)).toBe(true)
    // Once it has answered, it has no part in that work any more.
    const answered = fold(asked, mail('in1', 'inventory', 'orders', 'reply', { work: 'W-1', re: 'or5' }), CREW, 'inventory')

    expect(why(mail('in9', 'inventory', 'payments', 'ask', { work: 'W-1' }), answered)).toContain('you have no open order or ask in W-1')
  })

  test('the manager may name any open work', () => {
    expect(passes(mail('m9', 'manager', 'inventory', 'ask', { work: 'W-2' }))).toBe(true)
  })

  test('attach and with go on an order only', () => {
    expect(why(mail('m9', 'manager', 'orders', 'tell', { work: 'W-1', attach: ['work/W-1/PLAN.md'] }))).toBe('attach and with go on an order only: put it in the text.')
    expect(why(mail('or9', 'orders', 'payments', 'ask', { with: ['inventory'] }))).toBe('attach and with go on an order only: put it in the text.')
    // An empty list is no attachment.
    expect(passes(mail('m9', 'manager', 'orders', 'tell', { work: 'W-1', attach: [], with: [] }))).toBe(true)
  })

  test('attach: at most 3 files', () => {
    const files = ['work/W-1/PLAN.md', 'work/W-1/contracts/orders.md', 'work/W-1/contracts/payments.md']

    expect(passes(order('m9', 'inventory', 'W-1', { attach: files }))).toBe(true)
    expect(why(order('m9', 'inventory', 'W-1', { attach: [...files, 'work/W-1/contracts/inventory.md'] }))).toBe('at most 3 attach files: merge them or put the rest in the text.')
  })

  test('attach: each path is office-relative and stays under work/<that work>/', () => {
    const refused = (path: string): string => why(order('m9', 'inventory', 'W-1', { attach: [path] }))

    expect(passes(order('m9', 'inventory', 'W-1', { attach: ['work/W-1/PLAN.md'] }))).toBe(true)
    expect(passes(order('m9', 'inventory', 'W-1', { attach: ['work/W-1/contracts/../contracts/orders.md'] }))).toBe(true)
    expect(passes(order('m9', 'inventory', 'W-1', { attach: ['./work/W-1/PLAN.md'] }))).toBe(true)
    expect(passes(order('m9', 'inventory', 'W-1', { attach: ['work\\W-1\\contracts\\orders.md'] }))).toBe(true)

    expect(refused('work/W-2/PLAN.md')).toContain('is not a file under work/W-1/')
    expect(refused('work/W-1/../W-2/PLAN.md')).toContain('is not a file under work/W-1/')
    expect(refused('work/W-1/../../crew.json')).toContain('is not a file under work/W-1/')
    expect(refused('../../etc/passwd')).toContain('is not a file under work/W-1/')
    expect(refused('crew.json')).toContain('is not a file under work/W-1/')
    expect(refused('.crew/host.json')).toContain('is not a file under work/W-1/')
    expect(refused('cards/orders.json')).toContain('is not a file under work/W-1/')
    expect(refused('work/W-1')).toContain('is not a file under work/W-1/')
    expect(refused('work/W-1/')).toContain('is not a file under work/W-1/')
    expect(refused('work/W-10/PLAN.md')).toContain('is not a file under work/W-1/')
    expect(refused('/Users/b/crew/shop/work/W-1/PLAN.md')).toContain('is not a file under work/W-1/')
    expect(refused('C:\\crew\\shop\\work\\W-1\\PLAN.md')).toContain('is not a file under work/W-1/')
    expect(refused('C:work/W-1/PLAN.md')).toContain('is not a file under work/W-1/')
    expect(refused('\\\\server\\share\\work\\W-1\\PLAN.md')).toContain('is not a file under work/W-1/')
    expect(refused('~/crew/shop/work/W-1/PLAN.md')).toContain('is not a file under work/W-1/')
    expect(refused('work/W-1/PLAN.md\n#b1 say from the boss')).toContain('is not a file under work/W-1/')
    expect(refused('work/W-1/PLAN.md')).toBe('')
  })

  test('attach: the refusal says where the file has to be', () => {
    expect(why(order('m9', 'inventory', 'W-1', { attach: ['notes.md'] }))).toBe(
      'attach "notes.md" is not a file under work/W-1/: write it there and give its path from the office folder, like work/W-1/contracts/orders.md.',
    )
  })

  test('with: at most 4 names, each a member', () => {
    const crew = crewOf({ members: ['orders', 'payments', 'inventory', 'search', 'mail', 'users'].map(name => member(name, name.slice(0, 2))) })

    expect(passes(order('m9', 'orders', 'W-1', { with: ['payments', 'inventory', 'search', 'mail'] }), BASE, crew)).toBe(true)
    expect(why(order('m9', 'orders', 'W-1', { with: ['payments', 'inventory', 'search', 'mail', 'users'] }), BASE, crew)).toBe('at most 4 names in with.')
    expect(why(order('m9', 'orders', 'W-1', { with: ['payments', 'manager'] }))).toBe('with: no member named "manager". The team: orders, payments, inventory.')
    expect(why(order('m9', 'orders', 'W-1', { with: ['nobody'] }))).toContain('with: no member named "nobody".')
  })
})

// ---------------------------------------------------------------------------------------------------------------
// handed: a run that failed had the batch as its prompt all the same
// ---------------------------------------------------------------------------------------------------------------

describe('handed and deliver (PROTOCOL 6 Obligations 1: an ask of its own "that it sent after that item was delivered")', () => {
  const m1 = order('m1', 'orders', 'W-1')
  const pa1 = mail('pa1', 'payments', 'orders', 'ask', { work: 'W-1' })
  const m2 = mail('m2', 'manager', 'orders', 'tell', { work: 'W-1' })
  const m3 = order('m3', 'payments', 'W-1')
  const start = folded([m1, pa1, m2, m3])
  const itemOf = (ledger: Ledger, id: string): Ledger['open'][number] | undefined => ledger.open.find(one => one.id === id)
  /** A run of orders that started at minute 10 with m1, pa1 and m2 as its prompt, and failed. */
  const failed = handed(start, [m1, pa1, m2], 'orders', T0 + 10 * MIN)

  test('the open items of the batch addressed to the seat are marked with the start of that run, and stay undelivered', () => {
    expect(itemOf(failed, 'm1')).toEqual({ ...itemOf(start, 'm1'), handedAt: T0 + 10 * MIN })
    expect(itemOf(failed, 'pa1')).toEqual({ ...itemOf(start, 'pa1'), handedAt: T0 + 10 * MIN })
    expect(itemOf(failed, 'm1')?.deliveredAt).toBeUndefined()
    expect(itemOf(failed, 'pa1')?.deliveredAt).toBeUndefined()
    // A colleague's order was no part of that prompt.
    expect(itemOf(failed, 'm3')).toEqual(itemOf(start, 'm3'))
    // Nothing else is touched: the counts, the cursors, the order of the items.
    expect({ ...failed, open: [] }).toEqual({ ...start, open: [] })
    expect(failed.open.map(item => item.id)).toEqual(start.open.map(item => item.id))
  })

  test('only the first such time is kept, however often the batch goes again', () => {
    const again = handed(failed, [m1, pa1, m2], 'orders', T0 + 40 * MIN)
    const earlier = handed(again, [m1, pa1], 'orders', T0 + 5 * MIN)

    expect(itemOf(again, 'pa1')?.handedAt).toBe(T0 + 10 * MIN)
    expect(itemOf(earlier, 'pa1')?.handedAt).toBe(T0 + 10 * MIN)
    expect(itemOf(earlier, 'm1')?.handedAt).toBe(T0 + 10 * MIN)
  })

  test('an item that joins a later batch is marked with the run that first carried it', () => {
    const m4 = mail('m4', 'manager', 'orders', 'ask', { work: 'W-1' })
    const again = handed(fold(failed, m4, CREW, 'manager'), [m1, pa1, m2, m4], 'orders', T0 + 40 * MIN)

    expect(itemOf(again, 'm4')?.handedAt).toBe(T0 + 40 * MIN)
    expect(itemOf(again, 'pa1')?.handedAt).toBe(T0 + 10 * MIN)
  })

  test('what the seat has read is not marked: delivered stays delivered', () => {
    const read = deliver(start, [m1], 'orders', T0 + 3 * MIN)
    const later = handed(read, [m1, pa1], 'orders', T0 + 10 * MIN)

    expect(itemOf(later, 'm1')).toEqual(itemOf(read, 'm1'))
    expect(itemOf(later, 'm1')?.handedAt).toBeUndefined()
    expect(itemOf(later, 'pa1')?.handedAt).toBe(T0 + 10 * MIN)
  })

  test('only the seat’s own items: an id in the batch that is addressed to somebody else is left alone', () => {
    const wrong = handed(start, [m1, pa1, m3], 'payments', T0 + 10 * MIN)

    expect(itemOf(wrong, 'm1')?.handedAt).toBeUndefined()
    expect(itemOf(wrong, 'pa1')?.handedAt).toBeUndefined()
    expect(itemOf(wrong, 'm3')?.handedAt).toBe(T0 + 10 * MIN)
  })

  test('mail that opens nothing marks nothing, and neither does an item that was closed meanwhile', () => {
    expect(handed(start, [m2], 'orders', T0 + 10 * MIN)).toEqual(start)
    expect(handed(start, [], 'orders', T0 + 10 * MIN)).toEqual(start)

    // The ask was answered (by the office, say) before the run that carried it was settled.
    const answered = fold(start, mail('or5', 'orders', 'payments', 'reply', { work: 'W-1', re: 'pa1' }), CREW, 'orders')
    const marked = handed(answered, [m1, pa1], 'orders', T0 + 10 * MIN)

    expect(itemOf(marked, 'pa1')).toBeUndefined()
    expect(marked.open.map(item => item.id)).toEqual(['m1', 'm3'])
  })

  test('handed never changes the ledger it was given', () => {
    const before = frozen(JSON.parse(JSON.stringify(start)) as Ledger)

    handed(before, [m1, pa1, m2], 'orders', T0 + 10 * MIN)

    expect(before).toEqual(start)
    expect(before.open.some(item => item.handedAt !== undefined)).toBe(false)
  })

  test('deliver: an item a failed run carried was read when that run started, not when a later run got through', () => {
    const read = deliver(failed, [m1, pa1, m2], 'orders', T0 + 45 * MIN)

    expect(itemOf(read, 'pa1')?.deliveredAt).toBe(T0 + 10 * MIN)
    expect(itemOf(read, 'm1')?.deliveredAt).toBe(T0 + 10 * MIN)
    // When it was first handed over stays on the item.
    expect(itemOf(read, 'pa1')?.handedAt).toBe(T0 + 10 * MIN)
  })

  test('deliver: the case it is for — a question the member sent in the run that failed is later than the ask it owes', () => {
    // Minute 10: the run starts with pa1 in its prompt. Minute 12: orders asks inventory. Then the run is cut off.
    const own = mail('or12', 'orders', 'inventory', 'ask', { work: 'W-1' })
    const cutOff = handed(fold(start, own, CREW, 'orders'), [m1, pa1, m2], 'orders', T0 + 10 * MIN)
    // Minute 45: the batch goes again and this time the run ends well.
    const read = deliver(cutOff, [m1, pa1, m2], 'orders', T0 + 45 * MIN)

    expect(own.ts).toBe(T0 + 12 * MIN)
    // Its own ask was sent after it read pa1: it is waiting on inventory, and is not nudged for pa1 meanwhile.
    expect(own.ts > (itemOf(read, 'pa1')?.deliveredAt ?? Infinity)).toBe(true)
    // Without the note the delivery would read minute 45, and the ask of minute 12 would look older than what it read.
    expect(itemOf(deliver(fold(start, own, CREW, 'orders'), [m1, pa1, m2], 'orders', T0 + 45 * MIN), 'pa1')?.deliveredAt).toBe(T0 + 45 * MIN)
  })

  test('deliver: mail that joined the batch after the failure is read when the later run starts', () => {
    const m4 = mail('m4', 'manager', 'orders', 'ask', { work: 'W-1' })
    const read = deliver(fold(failed, m4, CREW, 'manager'), [m1, pa1, m2, m4], 'orders', T0 + 45 * MIN)

    expect(itemOf(read, 'm4')?.deliveredAt).toBe(T0 + 45 * MIN)
    expect(itemOf(read, 'm4')?.handedAt).toBeUndefined()
    expect(itemOf(read, 'pa1')?.deliveredAt).toBe(T0 + 10 * MIN)
  })

  test('deliver: deliveredAt is never later than the run that delivered it, whatever the note says', () => {
    // A clock that went back between the two runs.
    const read = deliver(failed, [m1, pa1], 'orders', T0 + 4 * MIN)

    expect(itemOf(read, 'pa1')?.deliveredAt).toBe(T0 + 4 * MIN)
    expect(itemOf(read, 'm1')?.deliveredAt).toBe(T0 + 4 * MIN)
  })

  test('deliver: an item that is delivered keeps its time when it is in a later batch again', () => {
    const read = deliver(failed, [m1, pa1], 'orders', T0 + 45 * MIN)
    const again = deliver(read, [m1, pa1], 'orders', T0 + 90 * MIN)

    expect(itemOf(again, 'pa1')?.deliveredAt).toBe(T0 + 10 * MIN)
  })

  test('PROTOCOL 3: an order that replaces one a failed run carried starts unread; the note is the old order’s alone', () => {
    const replaced = fold(failed, order('m9', 'orders', 'W-1'), CREW, 'manager')
    const fresh = orderOf(replaced, 'W-1', 'orders')

    expect(fresh).toMatchObject({ id: 'm9', replaces: ['m1'] })
    expect(fresh?.handedAt).toBeUndefined()
    expect(fresh?.deliveredAt).toBeUndefined()
    // The ask the same run carried is still marked.
    expect(itemOf(replaced, 'pa1')?.handedAt).toBe(T0 + 10 * MIN)
  })
})

// ---------------------------------------------------------------------------------------------------------------
// Submanagers (PROTOCOL 21)
// ---------------------------------------------------------------------------------------------------------------

describe('the books of a crew with submanagers', () => {
  const lead = (name: string, tag: string): Member => ({ ...member(name, tag), kind: 'custom' })
  /** billing leads orders and payments, sales leads inventory; stock stands under the manager. */
  const TEAM = crewOf({
    members: [member('orders', 'or'), member('payments', 'pa'), member('inventory', 'in'), member('stock', 'st'), lead('billing', 'bi'), lead('sales', 'sa')],
    retired: [],
    modules: { billing: ['orders', 'payments'], sales: ['inventory'] },
  })
  const gives = (id: string, from: string, to: string, work = 'W-1', more: Partial<Envelope> = {}): Envelope => mail(id, from, to, 'order', { work, ...more })
  const reports = (id: string, from: string, to: string, status: 'done' | 'blocked' | 'partial', re: string, work = 'W-1', more: Partial<Envelope> = {}): Envelope => mail(id, from, to, 'report', { work, status, re, ...more })
  const books = (...envs: Envelope[]): Ledger => folded(envs, TEAM)
  const givers = (ledger: Ledger): Record<string, string> => Object.fromEntries(ledger.open.filter(item => item.kind === 'order').map(item => [`${item.to} ${item.work ?? ''}`, item.from]))
  const no = (env: Envelope, ledger: Ledger = newLedger()): string => admissible(ledger, env, TEAM) ?? ''

  test('a submanager sends what the manager and what a member sends; a member still gives no order', () => {
    const ledger = books(gives('m1', 'manager', 'billing'), gives('bi1', 'billing', 'payments'), mail('pa1', 'payments', 'billing', 'escalate', { work: 'W-1', category: 'scope' }), mail('or1', 'orders', 'billing', 'ask'))

    expect(no(gives('bi9', 'billing', 'orders'), ledger)).toBe('')
    expect(no(mail('bi9', 'billing', 'inventory', 'ask'), ledger)).toBe('')
    expect(no(mail('bi9', 'billing', 'orders', 'reply', { re: 'or1' }), ledger)).toBe('')
    expect(no(mail('bi9', 'billing', 'payments', 'bounce', { re: 'pa1' }), ledger)).toBe('')
    expect(no(mail('bi9', 'billing', 'orders', 'tell'), ledger)).toBe('')
    expect(no(reports('bi9', 'billing', 'manager', 'partial', 'm1'), ledger)).toBe('')
    expect(no(mail('bi9', 'billing', 'manager', 'escalate', { category: 'scope' }), ledger)).toBe('')
    expect(no(mail('bi9', 'billing', 'orders', 'nudge'), ledger)).toBe('a submanager sends kind=order, ask, reply, tell, report, escalate or bounce.')
    expect(no(gives('or9', 'orders', 'payments'), ledger)).toBe('a member sends kind=ask, reply, tell, report or escalate.')
  })

  test('a report and an escalate go to the manager or to a submanager, to nobody else', () => {
    const ledger = books(gives('m1', 'manager', 'billing'), gives('bi1', 'billing', 'payments'))

    expect(no(reports('pa9', 'payments', 'billing', 'done', 'bi1'), ledger)).toBe('')
    expect(no(reports('pa9', 'payments', 'manager', 'done', 'bi1'), ledger)).toBe('')
    expect(no(reports('pa9', 'payments', 'orders', 'done', 'bi1'), ledger)).toBe('a report goes to whoever gave you the work: leave to out.')
    expect(no(mail('pa9', 'payments', 'orders', 'escalate', { category: 'scope' }), ledger)).toBe('an escalate goes to whoever gave you the work: leave to out.')
  })

  test('a submanager reaches the manager as a member does, and never the boss or the member that changes Crew', () => {
    expect(no(mail('bi9', 'billing', 'manager', 'ask'))).toBe('a submanager reaches the manager with report or escalate: use kind=escalate with a category, or ask the colleague who owns it.')
    expect(no(mail('bi9', 'billing', 'manager', 'tell'))).toBe('a submanager reaches the manager with report or escalate: put it in your report.')
    expect(no(mail('bi9', 'billing', 'boss', 'tell'))).toBe('only the manager talks to the boss: send a report or an escalate.')

    const dev = { ...TEAM, members: [...TEAM.members, { ...lead('crew-dev', 'cd'), dev: true as const }] }

    expect(admissible(newLedger(), gives('bi9', 'billing', 'crew-dev'), dev)).toContain('crew-dev works on Crew itself')
  })

  test('an order without a work item names those the submanager has a part in, orders alone; a file goes to its own folder of the item', () => {
    const ledger = books(gives('m1', 'manager', 'billing'), mail('or1', 'orders', 'billing', 'ask', { work: 'W-2' }))

    expect(no(mail('bi9', 'billing', 'orders', 'order'), ledger)).toBe('an order needs work=<id>. You have a part in W-1.')
    expect(no(mail('bi9', 'billing', 'orders', 'order'))).toBe('an order needs work=<id>, and you have a part in no work item: escalate what has to be done.')
    expect(no(gives('bi9', 'billing', 'orders', 'W-1', { attach: ['notes.md'] }), ledger)).toContain('like work/W-1/modules/billing/orders.md.')
    expect(no(gives('bi9', 'billing', 'orders', 'W-1', { attach: ['work/W-1/modules/billing/orders.md'] }), ledger)).toBe('')
  })

  test('whether an order is allowed by the positions is not asked when it is taken in: a move must not swallow one that was sent', () => {
    // inventory stands under sales by now.
    expect(no(gives('bi9', 'billing', 'inventory'), books(gives('m1', 'manager', 'billing')))).toBe('')
  })

  test('an order of the manager to a submanager puts what it gave its members in that item under it, with the questions about it', () => {
    const ledger = books(
      gives('m1', 'manager', 'payments'),
      gives('m2', 'manager', 'payments', 'W-2'),
      gives('m3', 'manager', 'inventory'),
      mail('pa1', 'payments', 'manager', 'escalate', { work: 'W-1', category: 'scope' }),
      mail('pa2', 'payments', 'manager', 'escalate', { work: 'W-2', category: 'scope' }),
      gives('m4', 'manager', 'billing'),
    )

    expect(givers(ledger)).toEqual({ 'payments W-1': 'billing', 'payments W-2': 'manager', 'inventory W-1': 'manager', 'billing W-1': 'manager' })
    expect(ledger.open.filter(item => item.kind === 'escalate').map(item => [item.id, item.to])).toEqual([['pa1', 'billing'], ['pa2', 'manager']])
    // The member goes on with what it was given: the order keeps its id.
    expect(orderOf(ledger, 'W-1', 'payments')?.id).toBe('m1')
  })

  test('an order to a member takes nothing along but the piece itself: with another giver, its open questions too', () => {
    const start = books(gives('m1', 'manager', 'billing'), gives('bi1', 'billing', 'payments'), gives('bi2', 'billing', 'orders'), mail('pa1', 'payments', 'billing', 'escalate', { work: 'W-1', category: 'scope' }), mail('pa2', 'payments', 'billing', 'escalate', { category: 'scope' }))
    const read = deliver(start, [mail('pa1', 'payments', 'billing', 'escalate')], 'billing', T0 + 30 * MIN)
    const taken = fold(remind(read, ['pa1']), gives('m9', 'manager', 'payments'), TEAM, 'manager')

    expect(givers(taken)).toEqual({ 'billing W-1': 'manager', 'orders W-1': 'billing', 'payments W-1': 'manager' })
    expect(orderOf(taken, 'W-1', 'payments')).toMatchObject({ id: 'm9', replaces: ['bi1'] })

    // New to the manager: unread, and not reminded. The question about no work item stays where it was asked.
    const moved = taken.open.find(item => item.id === 'pa1')

    expect(moved).toMatchObject({ to: 'manager', reminded: false })
    expect(moved?.deliveredAt).toBeUndefined()
    expect(taken.open.find(item => item.id === 'pa2')?.to).toBe('billing')
  })

  test('an order of the same giver leaves the questions where they are, read as they were', () => {
    const start = books(gives('m1', 'manager', 'billing'), gives('bi1', 'billing', 'payments'), mail('pa1', 'payments', 'billing', 'escalate', { work: 'W-1', category: 'scope' }))
    const again = fold(deliver(start, [mail('pa1', 'payments', 'billing', 'escalate')], 'billing', T0 + 30 * MIN), gives('bi2', 'billing', 'payments'), TEAM, 'billing')

    expect(again.open.find(item => item.id === 'pa1')).toMatchObject({ to: 'billing', deliveredAt: T0 + 30 * MIN })
  })

  test('a second onboarding order of the office takes no question from the manager', () => {
    const start = books(gives('o1', 'office', 'orders', 'onboard'), mail('or1', 'orders', 'manager', 'escalate', { category: 'scope' }))

    expect(fold(start, gives('o2', 'office', 'orders', 'onboard'), TEAM, 'office').open.map(item => [item.id, item.from, item.to])).toEqual([['or1', 'orders', 'manager'], ['o2', 'office', 'orders']])
  })

  test('`done` of a submanager closes what its members left partial or blocked in that item, and nothing else', () => {
    const start = books(
      gives('m1', 'manager', 'billing'),
      gives('m2', 'manager', 'billing', 'W-2'),
      gives('bi1', 'billing', 'payments'),
      gives('bi2', 'billing', 'orders'),
      gives('bi3', 'billing', 'orders', 'W-2'),
      gives('m3', 'manager', 'stock'),
      reports('pa1', 'payments', 'billing', 'partial', 'bi1'),
      reports('or1', 'orders', 'billing', 'blocked', 'bi2'),
      reports('or2', 'orders', 'billing', 'partial', 'bi3', 'W-2'),
      reports('st1', 'stock', 'manager', 'partial', 'm3'),
    )

    for (const status of ['partial', 'blocked'] as const) expect(fold(start, reports('bi9', 'billing', 'manager', status, 'm1'), TEAM, 'billing').open).toHaveLength(start.open.length)

    const done = fold(start, reports('bi9', 'billing', 'manager', 'done', 'm1'), TEAM, 'billing')

    expect(givers(done)).toEqual({ 'billing W-2': 'manager', 'orders W-2': 'billing', 'stock W-1': 'manager' })
    // Closed by a report of `done`: a late word on one of them is not "about a replaced order".
    expect(done.doneOrders).toEqual(['m1', 'bi1', 'bi2'])
    expect(reportIsCurrent(done, reports('pa9', 'payments', 'billing', 'done', 'bi1'))).toBe(true)
  })

  test('a member that was asked again in the moment before that `done` came in is not lost: it reports to the manager', () => {
    const start = books(gives('m1', 'manager', 'billing'), gives('bi1', 'billing', 'payments'), mail('pa1', 'payments', 'billing', 'escalate', { work: 'W-1', category: 'scope' }))
    const done = fold(start, reports('bi9', 'billing', 'manager', 'done', 'm1'), TEAM, 'billing')

    expect(givers(done)).toEqual({ 'payments W-1': 'manager' })
    expect(done.open.find(item => item.id === 'pa1')?.to).toBe('manager')
  })

  test('a `done` of a member closes no order but its own', () => {
    const done = books(gives('m1', 'manager', 'billing'), gives('bi1', 'billing', 'payments'), gives('bi2', 'billing', 'orders'), reports('pa1', 'payments', 'billing', 'done', 'bi1'))

    expect(givers(done)).toEqual({ 'billing W-1': 'manager', 'orders W-1': 'billing' })
  })

  test('orders are counted by the member for the manager and the office, and by giver and member for a submanager', () => {
    const ledger = books(gives('m1', 'manager', 'billing'), gives('bi1', 'billing', 'payments'), gives('bi2', 'billing', 'payments'), gives('m3', 'manager', 'payments'), gives('sa1', 'sales', 'payments'))

    expect(statsOf(ledger, 'W-1').orders).toEqual({ billing: 1, 'billing>payments': 2, payments: 1, 'sales>payments': 1 })
    expect(orderKey('manager', 'payments')).toBe('payments')
    expect(orderKey('office', 'payments')).toBe('payments')
    expect(orderKey('billing', 'payments')).toBe('billing>payments')
  })

  test('firstPart: the first order of the manager to a submanager in an item, however often it is ordered there later', () => {
    const first = gives('m1', 'manager', 'billing')
    const ledger = books(first)
    const closed = fold(ledger, reports('bi9', 'billing', 'manager', 'done', 'm1'), TEAM, 'billing')

    expect(firstPart(newLedger(), first, TEAM)).toBe(true)

    // One that the office gave counts as no message, and is the first one all the same.
    const quiet = fold(newLedger(), { ...gives('o1', 'manager', 'billing'), auto: true, quiet: true }, TEAM, 'office')

    expect(statsOf(quiet, 'W-1')).toMatchObject({ total: 0, orders: { billing: 0 } })
    expect(firstPart(quiet, gives('o2', 'manager', 'billing'), TEAM)).toBe(false)
    expect(firstPart(ledger, gives('m2', 'manager', 'billing', 'W-2'), TEAM)).toBe(true)
    expect(firstPart(ledger, gives('m2', 'manager', 'billing'), TEAM)).toBe(false)
    expect(firstPart(closed, gives('m2', 'manager', 'billing'), TEAM)).toBe(false)
    expect(firstPart(newLedger(), gives('m1', 'manager', 'payments'), TEAM)).toBe(false)
    expect(firstPart(newLedger(), gives('bi1', 'billing', 'payments'), TEAM)).toBe(false)
    expect(firstPart(newLedger(), mail('m1', 'manager', 'billing', 'ask', { work: 'W-1' }), TEAM)).toBe(false)
  })

  test('what wakes nobody is outside every count, and reading it asks for no second report', () => {
    const quiet = mail('o9', 'office', 'payments', 'notice', { work: 'W-1', quiet: true })
    const start = books(gives('m1', 'manager', 'payments'), reports('pa1', 'payments', 'manager', 'partial', 'm1'))
    const after = fold(start, quiet, TEAM, 'office')

    expect(after.scopes).toEqual(start.scopes)
    expect(after.seq.office).toBe(9)
    expect(deliver(after, [quiet], 'payments', T0 + 60 * MIN).open).toEqual(after.open)
    // Any other mail of that work does.
    expect(deliver(after, [{ ...quiet, quiet: undefined }], 'payments', T0 + 60 * MIN).open[0]?.state).toBeUndefined()
  })

  test('dropSeat closes what is open to a submanager and its own questions; the orders it gave stay open, whoever leads them then', () => {
    const start = books(gives('m1', 'manager', 'billing'), gives('bi1', 'billing', 'payments'), mail('bi2', 'billing', 'orders', 'ask'), mail('bi3', 'billing', 'manager', 'escalate', { category: 'scope' }), mail('pa1', 'payments', 'billing', 'escalate', { category: 'scope' }))

    expect(dropSeat(start, 'billing').open.map(item => item.id)).toEqual(['bi1'])
  })

  test('nothing of this changes the ledger it was given', () => {
    const start = frozen(books(gives('m1', 'manager', 'payments'), mail('pa1', 'payments', 'manager', 'escalate', { work: 'W-1', category: 'scope' })))
    const led = frozen(fold(start, gives('m2', 'manager', 'billing'), TEAM, 'manager'))
    const partial = frozen(fold(led, reports('pa2', 'payments', 'billing', 'partial', 'm1'), TEAM, 'payments'))

    expect(fold(partial, reports('bi1', 'billing', 'manager', 'done', 'm2'), TEAM, 'billing').open.map(item => item.id)).toEqual(['pa1'])
  })
})
