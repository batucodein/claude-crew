import { describe, expect, test } from 'claude-code/testing'

import { MANAGER, OFFICE } from '../src/core/types'
import type { Envelope, Kind, SeatRow, View, WorkRow } from '../src/core/types'
import { OFFICE_ELSEWHERE, buildView, phaseOf, statusLine, statusText } from '../src/core/view'
import { advance, apply, finish, hire, inputOf, MINUTE, newWorld, post, SECOND, setMember, settle, steps } from './helpers/world'
import type { Behaviour, Send, World } from './helpers/world'

// ---------------------------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------------------------

const DESK = '/home/b/crew/shop'

function tweak(world: World, change: (draft: World) => void): World {
  const next = JSON.parse(JSON.stringify(world)) as World

  change(next)

  return next
}

const order = (world: World, to: string, work = 'W-1', more: Partial<Send> = {}): World => post(world, MANAGER, { kind: 'order', to, work, text: `build your part of ${work}`, ...more })
const ask = (world: World, from: string, to: string, more: Partial<Send> = {}): World => post(world, from, { kind: 'ask', to, text: `${from} asks ${to}`, ...more })
const has = (batch: Envelope[], kind: Kind): boolean => batch.some(env => env.kind === kind)

const slow: Behaviour = () => ({ stay: true })
const reports =
  (status: 'done' | 'blocked' | 'partial'): Behaviour =>
  batch =>
    has(batch, 'order') ? { sends: [{ kind: 'report', status, text: status }] } : {}

const phase = (world: World, seat: string): { phase: string; note: string } => phaseOf(inputOf(world), seat)
const view = (world: World): View => buildView(inputOf(world), DESK)
const row = (world: World, seat: string): SeatRow => view(world).rows.find(one => one.name === seat) as SeatRow
const work = (world: World, id: string): WorkRow => view(world).works.find(one => one.id === id) as WorkRow

// ---------------------------------------------------------------------------------------------------------------
// phaseOf
// ---------------------------------------------------------------------------------------------------------------

describe('phaseOf: a member', () => {
  test('idle: nothing pending, nothing open', () => {
    expect(phase(newWorld(), 'orders')).toEqual({ phase: 'idle', note: '' })
  })

  test('working: a run is in progress; the note is its activity', () => {
    let w = order(newWorld(), 'orders')

    w = settle(w, { orders: slow })
    expect(phase(w, 'orders')).toEqual({ phase: 'working', note: 'starting' })

    w = tweak(w, d => void ((d.runtime.running.orders as { activity: string }).activity = 'Edit src/checkout.go'))
    expect(phase(w, 'orders')).toEqual({ phase: 'working', note: 'Edit src/checkout.go' })
  })

  test('working: a compaction run says so', () => {
    const w = tweak(newWorld(), d => void (d.runtime.running.orders = { startedAt: d.now, activity: 'starting', compact: true, batch: [] }))

    expect(phase(w, 'orders')).toEqual({ phase: 'working', note: 'compacting' })
  })

  test('needs you: error hold; the note is why', () => {
    const w = tweak(order(newWorld(), 'orders'), d => void ((d.host.seats.orders as { hold?: string }).hold = 'no mod'))

    expect(phase(w, 'orders')).toEqual({ phase: 'needs you', note: 'no mod' })
  })

  test('needs you: an order reported blocked', () => {
    const w = settle(order(newWorld(), 'orders'), { orders: reports('blocked') })

    expect(phase(w, 'orders')).toEqual({ phase: 'needs you', note: 'W-1 blocked' })
    // A partial report is not a call for the boss.
    expect(phase(settle(order(newWorld(), 'orders'), { orders: reports('partial') }), 'orders')).toEqual({ phase: 'idle', note: '' })
  })

  test('needs you: a hire whose onboarding ended blocked or partial (it has no finished card)', () => {
    const hired = (status: 'blocked' | 'partial' | 'done') => settle(hire(newWorld({ members: [] }), 'search'), { search: batch => (has(batch, 'order') ? { sends: [{ kind: 'report', status, work: 'onboard', text: status }] } : {}) })

    expect(phase(hired('blocked'), 'search')).toEqual({ phase: 'needs you', note: 'onboard blocked' })
    expect(phase(hired('partial'), 'search')).toEqual({ phase: 'needs you', note: 'onboard partial' })
    expect(phase(hired('done'), 'search')).toEqual({ phase: 'idle', note: '' })
  })

  test('needs you: a scope it is in is paused', () => {
    const w = tweak(settle(order(newWorld(), 'orders'), { orders: reports('partial') }), d => void ((d.host.ledger.scopes['W-1'] as { paused: boolean }).paused = true))

    expect(phase(w, 'orders')).toEqual({ phase: 'needs you', note: 'W-1 budget used up' })
    // A seat with nothing open in that scope is not held up by it.
    expect(phase(w, 'payments')).toEqual({ phase: 'idle', note: '' })
  })

  test('needs you: the scope of mail outside any work reads "today"', () => {
    let w = settle(ask(newWorld(), 'orders', 'payments'), { payments: slow })

    w = tweak(w, d => {
      for (const stats of Object.values(d.host.ledger.scopes)) stats.paused = true
    })
    expect(phase(w, 'orders')).toEqual({ phase: 'needs you', note: 'today budget used up' })
  })

  test('retrying: the error and when it tries again', () => {
    const w = settle(order(newWorld(), 'orders'), { orders: () => ({ ok: false, error: 'API Error: overloaded\nmore detail' }) })

    expect(phase(w, 'orders')).toEqual({ phase: 'retrying', note: 'API Error: overloaded · again in 30s' })
    expect(phase(advance(w, 20 * SECOND), 'orders')).toEqual({ phase: 'retrying', note: 'API Error: overloaded · again in 10s' })
    // The wait is over: it is queued again.
    expect(phase(advance(w, 30 * SECOND), 'orders')).toEqual({ phase: 'queued', note: '1 waiting' })
  })

  test('paused: with what waits for it', () => {
    const w = setMember(newWorld(), 'orders', { paused: true })

    expect(phase(w, 'orders')).toEqual({ phase: 'paused', note: '' })
    expect(phase(order(w, 'orders'), 'orders')).toEqual({ phase: 'paused', note: '1 waiting' })
  })

  test('elsewhere: mail waits and its session is open in a terminal', () => {
    const open = tweak(newWorld(), d => void (d.runtime.elsewhere = ['orders']))

    // Open in a terminal with nothing waiting is nobody's business.
    expect(phase(open, 'orders')).toEqual({ phase: 'idle', note: '' })
    expect(phase(order(open, 'orders'), 'orders')).toEqual({ phase: 'elsewhere', note: '1 waiting' })
  })

  test('queued: mail that will wake it, not running yet', () => {
    const w = ask(order(newWorld(), 'orders'), 'payments', 'orders')

    expect(phase(w, 'orders')).toEqual({ phase: 'queued', note: '2 waiting' })
  })

  test('queued: the liveness check failed, so it cannot be started', () => {
    const w = tweak(order(newWorld(), 'orders'), d => void (d.runtime.elsewhere = undefined))

    expect(phase(w, 'orders')).toEqual({ phase: 'queued', note: 'cannot check sessions' })
  })

  test('tells that wait for the next wake do not make a seat queued', () => {
    const w = post(newWorld(), 'payments', { kind: 'tell', to: 'orders', text: 'the endpoint is /v2/pay now' })

    expect(phase(w, 'orders')).toEqual({ phase: 'idle', note: '' })
  })

  test('stale mail does not make a seat queued', () => {
    const w = post(ask(newWorld(), 'payments', 'orders'), OFFICE, { from: 'orders', kind: 'reply', to: 'payments', re: 'pa1', text: 'x', auto: true })

    expect(phase(w, 'orders')).toEqual({ phase: 'idle', note: '' })
  })

  test('waiting: an ask of its own is open; the note names whom and which', () => {
    let w = settle(order(newWorld(), 'orders'), { orders: batch => (has(batch, 'order') ? { sends: [{ kind: 'ask', to: 'payments', text: 'which currency?' }] } : {}), payments: slow })

    expect(phase(w, 'orders')).toEqual({ phase: 'waiting', note: 'on payments #or1' })

    w = settle(order(newWorld(), 'orders'), {
      orders: batch => (has(batch, 'order') ? { sends: [{ kind: 'ask', to: 'payments', text: 'which currency?' }, { kind: 'escalate', category: 'scope', text: 'are refunds in?' }] } : {}),
      payments: slow,
    })
    expect(phase(w, 'orders')).toEqual({ phase: 'waiting', note: 'on payments #or1 +1' })
  })

  test('the first match wins: working before needs you, needs you before paused, paused before queued', () => {
    const held = tweak(setMember(order(newWorld(), 'orders'), 'orders', { paused: true }), d => void ((d.host.seats.orders as { hold?: string }).hold = 'cannot start'))

    expect(phase(held, 'orders').phase).toBe('needs you')
    expect(phase(tweak(held, d => void (d.runtime.running.orders = { startedAt: d.now, activity: 'Bash go test', compact: false, batch: ['m1'] })), 'orders')).toEqual({ phase: 'working', note: 'Bash go test' })
    expect(phase(setMember(order(newWorld(), 'orders'), 'orders', { paused: true }), 'orders').phase).toBe('paused')
  })

  test('a run shows as working from the moment it is picked until it has ended', () => {
    let w = order(newWorld(), 'orders')

    w = apply(w, [{ do: 'run', seat: 'orders', batch: w.host.pending.orders ?? [], again: false, fresh: false }])
    expect(phase(w, 'orders').phase).toBe('working')

    w = advance(finish(w, { orders: reports('done') }), MINUTE)
    expect(phase(w, 'orders')).toEqual({ phase: 'idle', note: '' })
  })

  test('a name that is no seat is idle', () => {
    expect(phase(newWorld(), 'nobody')).toEqual({ phase: 'idle', note: '' })
  })
})

describe('phaseOf: the manager', () => {
  test('idle at rest', () => {
    expect(phase(newWorld(), MANAGER)).toEqual({ phase: 'idle', note: '' })
  })

  test('working while its turn runs', () => {
    expect(phase(tweak(newWorld(), d => void (d.runtime.managerBusy = true)), MANAGER)).toEqual({ phase: 'working', note: '' })
    expect(
      phase(
        tweak(newWorld(), d => {
          d.runtime.managerBusy = true
          d.runtime.turnOrigin = 'office'
        }),
        MANAGER,
      ),
    ).toEqual({ phase: 'working', note: 'team mail' })
  })

  test('needs you while items addressed to it are open', () => {
    const escalates: Behaviour = batch => (has(batch, 'order') ? { sends: [{ kind: 'escalate', category: 'architecture', text: 'one database or two?' }] } : {})
    let w = settle(order(newWorld(), 'orders'), { orders: escalates })

    expect(phase(w, MANAGER)).toEqual({ phase: 'needs you', note: '#or1 escalate from orders · W-1' })

    w = settle(order(w, 'payments'), { payments: escalates })
    expect(phase(w, MANAGER)).toEqual({ phase: 'needs you', note: '#or1 escalate from orders · W-1 +1' })
    // Its own turn shows first.
    expect(phase(tweak(w, d => void (d.runtime.managerBusy = true)), MANAGER).phase).toBe('working')
  })
})

// ---------------------------------------------------------------------------------------------------------------
// buildView
// ---------------------------------------------------------------------------------------------------------------

describe('buildView', () => {
  test('the frame: product, office, no halt, the manager row first, then the members in roster order', () => {
    const v = view(newWorld())

    expect(v.product).toBe('shop')
    expect(v.office).toBe(DESK)
    expect(v.halted).toBe('')
    expect(v.rows.map(one => [one.name, one.kind])).toEqual([
      ['manager', 'manager'],
      ['orders', 'service'],
      ['payments', 'service'],
      ['inventory', 'service'],
    ])
    expect(v.mail).toEqual([])
  })

  test('script: where a member’s window script lies, as the office gives it; empty when it gives none', () => {
    expect(view(newWorld()).script).toBe('')
    expect(buildView(inputOf(newWorld()), DESK, `${DESK}/.crew/open/{name}.sh`).script).toBe(`${DESK}/.crew/open/{name}.sh`)
  })

  test('halted: why the office is not working', () => {
    expect(view(tweak(newWorld(), d => void (d.runtime.halted = 'claude not found — set claudePath in crew.json'))).halted).toBe('claude not found — set claudePath in crew.json')
  })

  test('an office that looks on runs nobody itself: who works is what the other office’s books name, with no activity note (design E16)', () => {
    // `orders` reads its order in the other terminal's run, `payments` is compacted there; `inventory` rests.
    const booked = tweak(order(newWorld(), 'orders'), d => {
      d.host.inflight.orders = (d.host.pending.orders ?? []).map(env => env.id)
      d.host.compacting = ['payments', 'nobody']
    })
    const w = tweak(booked, d => void (d.runtime.halted = OFFICE_ELSEWHERE))

    expect(row(w, 'orders')).toMatchObject({ phase: 'working', note: '', pending: 0 })
    expect(row(w, 'payments')).toMatchObject({ phase: 'working', note: 'compacting' })
    expect(row(w, 'inventory').phase).toBe('idle')
    expect(view(w).rows.map(one => one.name)).toEqual([MANAGER, 'orders', 'payments', 'inventory'])
    expect(view(w).halted).toBe(OFFICE_ELSEWHERE)

    // An office that holds the folder knows its own runs: books that name one it does not run draw nobody as working.
    expect(row(booked, 'orders').phase).toBe('queued')
    expect(row(booked, 'payments').phase).toBe('idle')
  })

  test('a member row at rest', () => {
    expect(row(newWorld(), 'orders')).toEqual({
      name: 'orders',
      kind: 'service',
      phase: 'idle',
      note: '',
      model: 'sonnet',
      effort: 'medium',
      pending: 0,
      paused: false,
      costUsd: 0,
      monthUsd: 0,
      limitUsd: null,
      contextTokens: 0,
      contextPercent: null,
      work: '',
      sessionId: 's-orders',
      root: '/code/orders',
      owes: [],
      waits: [],
      action: 'pause',
      canOpen: true,
      compactAt: null,
    })
  })

  test('the manager row: no model of its own, the office as its root, what it owes and waits on', () => {
    const w = settle(order(order(newWorld(), 'orders'), 'payments'), {
      orders: batch => (has(batch, 'order') ? { sends: [{ kind: 'escalate', category: 'architecture', text: 'one database or two?\nI lean to one.' }] } : {}),
      payments: slow,
    })

    expect(row(w, MANAGER)).toEqual({
      name: 'manager',
      kind: 'manager',
      phase: 'needs you',
      note: '#or1 escalate from orders · W-1',
      model: '',
      effort: '',
      pending: 0,
      paused: false,
      costUsd: 0,
      monthUsd: 0,
      limitUsd: null,
      contextTokens: 0,
      contextPercent: null,
      work: '',
      sessionId: 's-manager',
      root: DESK,
      owes: ['#or1 escalate from orders · W-1 — one database or two?'],
      waits: ['#m1 order → orders · W-1', '#m2 order → payments · W-1'],
      action: '',
      canOpen: false,
      compactAt: null,
    })
  })

  test('model and effort are the effective settings; a flag left out reads "default"', () => {
    const w = setMember(setMember(newWorld(), 'orders', { settings: { model: 'opus', effort: 'high' } }), 'payments', { settings: { model: null, effort: null } })

    expect([row(w, 'orders').model, row(w, 'orders').effort]).toEqual(['opus', 'high'])
    expect([row(w, 'payments').model, row(w, 'payments').effort]).toEqual(['default', 'default'])
    expect([row(w, 'inventory').model, row(w, 'inventory').effort]).toEqual(['sonnet', 'medium'])
  })

  test('a custom member is a custom row', () => {
    const w = newWorld({ members: ['orders', { name: 'backlog', kind: 'custom', root: `${DESK}/desks/backlog` }] })

    expect(row(w, 'backlog')).toMatchObject({ kind: 'custom', root: `${DESK}/desks/backlog` })
  })

  test('pending, spend, context, the works it holds an order in, what it owes and waits on', () => {
    let w = order(order(newWorld({ works: ['W-1', 'W-2'] }), 'orders', 'W-1'), 'orders', 'W-2')

    w = settle(w, { orders: batch => (has(batch, 'order') ? { context: 21_500, sends: [{ kind: 'ask', to: 'payments', work: 'W-2', text: 'which currency?' }, { kind: 'report', work: 'W-1', status: 'partial', text: 'half' }] } : {}), payments: slow })
    w = ask(w, 'inventory', 'orders', { text: 'do you emit order.cancelled?\nand order.paid?' })
    w = tweak(w, d => {
      const stats = d.host.seats.orders as { costUsd: number }

      stats.costUsd = 0.4231
    })

    expect(row(w, 'orders')).toMatchObject({
      phase: 'queued',
      note: '1 waiting',
      pending: 1,
      costUsd: 0.4231,
      contextTokens: 21_500,
      work: 'W-1, W-2',
      owes: ['#m1 order from manager · W-1 · partial — build your part of W-1', '#m2 order from manager · W-2 — build your part of W-2', '#in1 ask from inventory — do you emit order.cancelled?'],
      waits: ['#or1 ask → payments · W-2'],
    })
    // The asked seat owes the answer.
    expect(row(w, 'payments').owes).toEqual(['#or1 ask from orders · W-2 — which currency?'])
    expect(row(w, 'payments').phase).toBe('working')
  })

  test('the month’s spend is the record’s figure for the seat; the all-time figure stays beside it', () => {
    const w = tweak(newWorld(), d => {
      ;(d.host.seats.orders as { costUsd: number }).costUsd = 12.5
      d.host.spend = { month: '2026-11', seats: { orders: 0.4231, manager: 0.27, somebody: 9 } }
    })

    expect(row(w, 'orders')).toMatchObject({ costUsd: 12.5, monthUsd: 0.4231 })
    expect(row(w, MANAGER)).toMatchObject({ costUsd: 0, monthUsd: 0.27 })
    // A seat with no figure in the record has spent nothing this month.
    expect(row(w, 'payments')).toMatchObject({ costUsd: 0, monthUsd: 0 })
  })

  test('the row reads the books as they stand after each run: this month’s figure from the record, the all-time one from the seat (the booking itself is the office’s: tests/office-books.test.ts)', () => {
    let w = settle(order(newWorld(), 'orders'), { orders: () => ({ ok: false, costUsd: 0.07 }) })

    expect(row(w, 'orders')).toMatchObject({ phase: 'retrying', costUsd: 0.07, monthUsd: 0.07 })

    w = settle(advance(w, MINUTE), { orders: batch => ({ costUsd: 0.25, sends: has(batch, 'order') ? [{ kind: 'report', status: 'done', text: 'done' }] : [] }) })
    expect(row(w, 'orders')).toMatchObject({ phase: 'idle', costUsd: 0.32, monthUsd: 0.32 })
    expect(row(w, 'payments')).toMatchObject({ costUsd: 0, monthUsd: 0 })
    expect(statusText(view(w)).split('\n')[1]).toBe('orders · idle · sonnet·medium · $0.32')
  })

  test('how full a member is: its conversation against the smaller of its model’s window and where the engine compacts it', () => {
    const sized = (tokens: number, window?: number) => (d: World) => {
      const stats = d.host.seats.orders as { contextTokens: number; contextWindow?: number }

      stats.contextTokens = tokens
      if (window !== undefined) stats.contextWindow = window
    }

    // A service member is compacted by the engine at 200k (its `autocompact` default), whatever the model could hold.
    expect(row(tweak(newWorld(), sized(24_000, 1_000_000)), 'orders').contextPercent).toBe(12)
    // No window is known until a run reported one: nothing to show.
    expect(row(tweak(newWorld(), sized(24_000)), 'orders').contextPercent).toBeNull()
    expect(row(newWorld(), 'payments').contextPercent).toBeNull()
    // The setting is the member's own, else its kind's.
    expect(row(setMember(tweak(newWorld(), sized(24_000, 1_000_000)), 'orders', { settings: { autocompact: '100k' } }), 'orders').contextPercent).toBe(24)
    // `auto` and none leave the cut to the engine: the window is all there is to measure against.
    expect(row(setMember(tweak(newWorld(), sized(24_000, 1_000_000)), 'orders', { settings: { autocompact: 'auto' } }), 'orders').contextPercent).toBe(2)
    expect(row(setMember(tweak(newWorld(), sized(24_000, 1_000_000)), 'orders', { settings: { autocompact: null } }), 'orders').contextPercent).toBe(2)
    // A window smaller than the setting is the smaller of the two.
    expect(row(setMember(tweak(newWorld(), sized(24_000, 200_000)), 'orders', { settings: { autocompact: '1M' } }), 'orders').contextPercent).toBe(12)
    // The team's default for its kind, when the member has none of its own.
    expect(row(tweak(tweak(newWorld(), sized(24_000, 1_000_000)), d => void (d.crew.defaults.service.autocompact = '48k')), 'orders').contextPercent).toBe(50)
  })

  test('how full the manager is: its conversation against its window, which no member setting moves', () => {
    const w = tweak(newWorld(), d => {
      d.host.seats.manager = { runs: 3, costUsd: 0.4, tokensIn: 0, tokensOut: 0, contextTokens: 18_000, baseline: 0, lastRunAt: 0, attempts: 0, directorySeen: 0, contextWindow: 200_000 }
      d.crew.defaults.service.autocompact = '20k'
      d.crew.defaults.custom.autocompact = '20k'
    })

    expect(row(w, MANAGER)).toMatchObject({ contextTokens: 18_000, contextPercent: 9, costUsd: 0.4 })
    expect(row(newWorld(), MANAGER).contextPercent).toBeNull()
  })

  test('pending counts what is in the queue, the manager’s held mail included', () => {
    const w = settle(order(order(newWorld(), 'orders'), 'payments'), { orders: reports('done'), payments: slow })

    expect(row(w, MANAGER).pending).toBe(1)
    // What a seat is reading in its run right now is not waiting any more; what arrived since is.
    expect(row(w, 'payments').pending).toBe(0)
    expect(row(ask(w, 'orders', 'payments'), 'payments').pending).toBe(1)
    expect(row(w, 'orders').pending).toBe(0)
  })

  test('work rows: every work item, open or closed, with orders, reported, blocked, messages, budget, spend', () => {
    let w = newWorld({ works: ['W-1', 'W-2'] })

    w = order(order(order(w, 'orders'), 'payments'), 'inventory')
    expect(work(w, 'W-1')).toEqual({ id: 'W-1', title: 'work W-1', open: true, orders: 3, reported: 0, blocked: 0, messages: 3, budget: 80, paused: false, costUsd: 0 })

    w = settle(w, { orders: reports('done'), payments: reports('blocked'), inventory: slow })
    w = tweak(w, d => {
      d.host.works['W-1'] = { costUsd: 1.25 }
      d.crew.works = d.crew.works.map(one => (one.id === 'W-1' ? { ...one, extraBudget: 20 } : { ...one, closedAt: d.now }))
    })

    // Done and blocked both reported; the third is still at work.
    expect(work(w, 'W-1')).toEqual({ id: 'W-1', title: 'work W-1', open: true, orders: 3, reported: 2, blocked: 1, messages: 5, budget: 100, paused: false, costUsd: 1.25 })
    expect(work(w, 'W-2')).toEqual({ id: 'W-2', title: 'work W-2', open: false, orders: 0, reported: 0, blocked: 0, messages: 0, budget: 80, paused: false, costUsd: 0 })
    expect(view(w).works.map(one => one.id)).toEqual(['W-1', 'W-2'])
  })

  test('work rows: a partial report counts as reported, not as blocked; a second order to one member is still one order', () => {
    let w = settle(order(newWorld(), 'orders'), { orders: reports('partial') })

    expect(work(w, 'W-1')).toMatchObject({ orders: 1, reported: 1, blocked: 0 })

    // Replaced: it has yet to report again.
    w = order(w, 'orders')
    expect(work(w, 'W-1')).toMatchObject({ orders: 1, reported: 0, blocked: 0, messages: 3 })
  })

  test('work rows: a paused scope shows', () => {
    const w = tweak(order(newWorld(), 'orders'), d => void ((d.host.ledger.scopes['W-1'] as { paused: boolean }).paused = true))

    expect(work(w, 'W-1').paused).toBe(true)
  })

  test('mail: newest last, at most 40', () => {
    const w = order(newWorld(), 'orders')

    const v = view(w)

    expect(v.mail[0]).toEqual({ id: 'm1', ts: w.sent[0]?.ts, from: 'manager', to: 'orders', kind: 'order', work: 'W-1', first: 'build your part of W-1' })
    expect(v.mail.map(line => line.id)).toEqual(['m1'])

    const long = tweak(w, d => {
      d.host.mail = Array.from({ length: 60 }, (_, at) => ({ id: `x${at}`, ts: at, from: 'orders', to: 'payments', kind: 'tell' as const, work: '', first: 't' }))
    })

    expect(view(long).mail).toHaveLength(40)
    expect(view(long).mail[39]?.id).toBe('x59')
  })

  test('the input is not changed', () => {
    const w = settle(order(order(newWorld(), 'orders'), 'payments'), { orders: reports('blocked'), payments: slow })
    const before = JSON.stringify(inputOf(w))

    view(w)
    expect(JSON.stringify(inputOf(w))).toBe(before)
  })
})

// ---------------------------------------------------------------------------------------------------------------
// statusText and statusLine
// ---------------------------------------------------------------------------------------------------------------

describe('statusText', () => {
  test('one line per seat and per open work, compact', () => {
    let w = newWorld({ works: ['W-1', 'W-2'] })

    w = order(order(order(w, 'orders'), 'payments'), 'inventory')
    w = settle(w, { orders: reports('done'), payments: reports('blocked'), inventory: slow })
    w = tweak(w, d => {
      d.host.works['W-1'] = { costUsd: 1.25 }
      // The month's figure is the one a seat's line shows; what it cost in all its time is not.
      ;(d.host.seats.orders as { costUsd: number }).costUsd = 7.5
      d.host.spend = { month: '2026-11', seats: { orders: 0.42, payments: 0 } }
      ;(d.runtime.running.inventory as { activity: string }).activity = 'Bash go test ./...'
      d.crew.works = d.crew.works.map(one => (one.id === 'W-2' ? { ...one, closedAt: d.now } : one))
    })

    expect(statusText(view(w)).split('\n')).toEqual([
      'manager · idle',
      'orders · idle · sonnet·medium · $0.42',
      'payments · needs you · W-1 blocked · W-1 · sonnet·medium',
      'inventory · working · Bash go test ./... · W-1 · sonnet·medium',
      'W-1 work W-1 · 2/3 reported · 1 blocked · 5/80 msgs · $1.25',
    ])
  })

  test('a crew with nobody and no work is one line', () => {
    expect(statusText(view(newWorld({ members: [], works: [] })))).toBe('manager · idle')
  })

  test('a halted office says so first; a paused work says so last', () => {
    const w = tweak(order(newWorld({ members: ['orders'] }), 'orders'), d => {
      d.runtime.halted = 'the office is running in another terminal'
      ;(d.host.ledger.scopes['W-1'] as { paused: boolean }).paused = true
    })

    expect(statusText(view(w)).split('\n')).toEqual([
      'stopped: the office is running in another terminal',
      'manager · idle',
      'orders · needs you · W-1 budget used up · W-1 · sonnet·medium · 1 pending',
      'W-1 work W-1 · 0/1 reported · 1/80 msgs · paused',
    ])
  })
})

describe('statusLine', () => {
  test('undefined when everyone is idle', () => {
    expect(statusLine(view(newWorld()))).toBeUndefined()
    expect(statusLine(view(newWorld({ members: [], works: [] })))).toBeUndefined()
  })

  test('2 working · 1 needs you (the surface names the plugin)', () => {
    let w = order(order(order(newWorld(), 'orders'), 'payments'), 'inventory')

    w = settle(w, { orders: reports('blocked'), payments: slow, inventory: slow })
    expect(statusLine(view(w))).toBe('2 working · 1 needs you')
  })

  test('every phase that is not idle is counted, in a fixed order', () => {
    let w = newWorld({ members: ['alpha', 'bravo', 'charlie', 'delta', 'echo'] })

    // alpha waits on bravo; bravo runs; charlie is paused; delta failed and retries; echo is queued behind maxParallel.
    w = settle(order(w, 'delta'), { delta: () => ({ ok: false, error: 'overloaded' }) })
    w = setMember(w, 'charlie', { paused: true })
    w = settle(ask(w, 'alpha', 'bravo'), { bravo: slow })
    w = order(tweak(w, d => void (d.crew.policy.maxParallel = 1)), 'echo')

    expect(view(w).rows.map(one => one.phase)).toEqual(['idle', 'waiting', 'working', 'paused', 'retrying', 'queued'])
    expect(statusLine(view(w))).toBe('1 working · 1 retrying · 1 queued · 1 waiting · 1 paused')
  })

  test('the manager’s own turn is not counted; what waits on the manager is', () => {
    expect(statusLine(view(tweak(newWorld(), d => void (d.runtime.managerBusy = true))))).toBeUndefined()

    const w = settle(order(newWorld(), 'orders'), { orders: batch => (has(batch, 'order') ? { sends: [{ kind: 'escalate', category: 'scope', text: 'are refunds in?' }] } : {}) })

    // The manager owes an answer; orders waits on it.
    expect(statusLine(view(w))).toBe('1 needs you · 1 waiting')
  })

  test('a seat open elsewhere with mail waiting is counted', () => {
    const w = tweak(order(newWorld(), 'orders'), d => void (d.runtime.elsewhere = ['orders']))

    expect(statusLine(view(w))).toBe('1 elsewhere')
  })

  test('a halted office says why instead', () => {
    const w = tweak(order(newWorld(), 'orders'), d => void (d.runtime.halted = '/home/b/crew/shop/crew.json cannot be read'))

    expect(statusLine(view(w))).toBe('/home/b/crew/shop/crew.json cannot be read')
  })
})
