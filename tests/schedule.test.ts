import { describe, expect, test } from 'claude-code/testing'

import { nudgeText } from '../src/core/frames'
import { live } from '../src/core/ledger'
import { able, batchFor, canLead, frameSize, isUrgent, plan, retryDelay, rideAlong, startable } from '../src/core/schedule'
import { MANAGER, OFFICE, ONBOARD } from '../src/core/types'
import type { Envelope, Kind, OpenItem } from '../src/core/types'
import { advance, apply, cardChanged, COMPACT, finish, hire, inputOf, last, MINUTE, newWorld, openIds, pendingIds, post, runsOf, SECOND, setMember, settle, step, steps, written } from './helpers/world'
import type { Behaviour, Did, Script, Send, Step, World } from './helpers/world'

// ---------------------------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------------------------

const HOUR = 60 * MINUTE

/** A copy of the world with something set by hand: a state the office reaches by a road the world does not model. */
function tweak(world: World, change: (draft: World) => void): World {
  const next = JSON.parse(JSON.stringify(world)) as World

  change(next)

  return next
}

const actionsOf = (world: World): Step[] => plan(inputOf(world))
const kinds = (actions: Step[]): string[] => actions.map(action => action.do)
const runsIn = (actions: Step[]): { seat: string; batch: string[] }[] => actions.flatMap(action => (action.do === 'run' ? [{ seat: action.seat, batch: action.batch.map(env => env.id) }] : []))
const handed = (actions: Step[]): string[][] => actions.flatMap(action => (action.do === 'manager' ? [action.batch.map(env => env.id)] : []))
const dropped = (actions: Step[]): Record<string, string[]> => Object.fromEntries(actions.flatMap(action => (action.do === 'drop' ? [[action.seat, action.ids]] : [])))
const told = (actions: Step[]): string[] => actions.flatMap(action => (action.do === 'tell' ? [action.key] : []))

const order = (world: World, to: string, work = 'W-1', more: Partial<Send> = {}): World => post(world, MANAGER, { kind: 'order', to, work, text: `build your part of ${work}`, ...more })
const ask = (world: World, from: string, to: string, more: Partial<Send> = {}): World => post(world, from, { kind: 'ask', to, text: `${from} asks ${to}`, ...more })

const has = (batch: Envelope[], kind: Kind): boolean => batch.some(env => env.kind === kind)
const first = (batch: Envelope[], kind: Kind): Envelope | undefined => batch.find(env => env.kind === kind)

// What members do, as small behaviours a script puts together.
const nothing: Behaviour = () => ({})
const slow: Behaviour = () => ({ stay: true })
const reports =
  (status: 'done' | 'blocked' | 'partial', more: Did = {}): Behaviour =>
  batch =>
    has(batch, 'order') ? { ...more, sends: batch.filter(env => env.kind === 'order').map(env => ({ kind: 'report', status, text: `${status}`, ...(env.work === undefined ? {} : { work: env.work }) })) } : {}
const answers: Behaviour = batch => ({ sends: batch.filter(env => env.kind === 'ask').map(env => ({ kind: 'reply', re: env.id, text: 'here is the answer' })) })

// The words of a nudge are the frames module's (every text a model reads): the scheduler says which items it names.
const asked = (id: string, from: string): OpenItem => ({ id, kind: 'ask', from, to: '', scope: '', ts: 0, first: '', reminded: false })
const unanswered = (...items: [id: string, from: string][]): string => nudgeText(items.map(([id, from]) => asked(id, from)), [])

const nudges = (world: World): Envelope[] => world.sent.filter(env => env.kind === 'nudge')
const autos = (world: World): Envelope[] => world.sent.filter(env => env.auto === true)
const notices = (world: World): Envelope[] => world.sent.filter(env => env.kind === 'notice')

// ---------------------------------------------------------------------------------------------------------------
// The small exports
// ---------------------------------------------------------------------------------------------------------------

describe('able (PROTOCOL 6 Member runs)', () => {
  const world = newWorld()

  test('a member at rest is able; the manager and unknown seats are not members', () => {
    expect(able(inputOf(world), 'orders')).toBe(true)
    expect(able(inputOf(world), MANAGER)).toBe(false)
    expect(able(inputOf(world), 'nobody')).toBe(false)
  })

  test('paused: not able', () => {
    expect(able(inputOf(setMember(world, 'orders', { paused: true })), 'orders')).toBe(false)
  })

  test('error hold: not able', () => {
    const held = tweak(world, w => void ((w.host.seats.orders ?? (w.host.seats.orders = { runs: 0, costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: 0, baseline: 0, lastRunAt: 0, attempts: 0, directorySeen: 0, lastRequestAt: 0, model: '', cacheShort: false, launchKey: '' })).hold = 'no mod'))

    expect(able(inputOf(held), 'orders')).toBe(false)
    expect(able(inputOf(held), 'payments')).toBe(true)
  })

  test('waiting out a retry: not able until the time has come', () => {
    const waiting = tweak(world, w => void (w.runtime.retryAt.orders = w.now + 30 * SECOND))

    expect(able(inputOf(waiting), 'orders')).toBe(false)
    expect(able(inputOf(advance(waiting, 29 * SECOND)), 'orders')).toBe(false)
    expect(able(inputOf(advance(waiting, 30 * SECOND)), 'orders')).toBe(true)
  })

  test('its session is live in another process: not able', () => {
    const open = tweak(world, w => void (w.runtime.elsewhere = ['orders']))

    expect(able(inputOf(open), 'orders')).toBe(false)
    expect(able(inputOf(open), 'payments')).toBe(true)
  })

  test('elsewhere undefined (the check failed): nobody is able', () => {
    const blind = tweak(world, w => void (w.runtime.elsewhere = undefined))

    expect(world.crew.members.map(member => able(inputOf(blind), member.name))).toEqual([false, false, false])
  })
})

describe('isUrgent (PROTOCOL 6 Manager delivery)', () => {
  const env = (kind: Kind, more: Partial<Envelope> = {}): Envelope => ({ id: 'x1', n: 1, ts: 0, from: 'orders', to: MANAGER, kind, text: 't', ...more })

  test('an escalate without force, a blocked report, an urgent notice', () => {
    expect(isUrgent(env('escalate', { category: 'contract' }))).toBe(true)
    expect(isUrgent(env('report', { status: 'blocked' }))).toBe(true)
    expect(isUrgent(env('notice', { urgent: true }))).toBe(true)
  })

  test('a forced escalate rides the held batch; done and partial reports, replies and plain notices wait', () => {
    expect(isUrgent(env('escalate', { category: 'contract', force: true }))).toBe(false)
    // Its submanager had it first and said nothing: the member waits no second time.
    expect(isUrgent(env('escalate', { category: 'contract', force: true, passed: 'billing' }))).toBe(true)
    expect(isUrgent(env('report', { status: 'done' }))).toBe(false)
    expect(isUrgent(env('report', { status: 'partial' }))).toBe(false)
    expect(isUrgent(env('reply'))).toBe(false)
    expect(isUrgent(env('notice'))).toBe(false)
    expect(isUrgent(env('tell', { urgent: true }))).toBe(false)
  })
})

describe('retryDelay (PROTOCOL 6 Failures)', () => {
  const { policy } = newWorld().crew

  test('retryMs, then 5 min, then every 30 min', () => {
    expect(retryDelay(1, policy)).toBe(30_000)
    expect(retryDelay(2, policy)).toBe(300_000)
    expect(retryDelay(3, policy)).toBe(1_800_000)
    expect(retryDelay(9, policy)).toBe(1_800_000)
  })

  test('the first wait is the policy value; a count below one still waits', () => {
    expect(retryDelay(1, { ...policy, retryMs: 5000 })).toBe(5000)
    expect(retryDelay(0, policy)).toBe(30_000)
  })
})

describe('rideAlong (PROTOCOL 6: what may ride on a boss prompt)', () => {
  const env = (id: string, kind: Kind, more: Partial<Envelope> = {}): Envelope => ({ id, n: 1, ts: 0, from: 'orders', to: MANAGER, kind, text: 't', ...more })

  test('done and partial reports and replies ride, in queue order; everything else waits for an office turn', () => {
    const queue = [
      env('a', 'report', { status: 'done' }),
      env('b', 'report', { status: 'blocked' }),
      env('c', 'escalate', { category: 'scope' }),
      env('d', 'reply'),
      env('e', 'notice'),
      env('f', 'report', { status: 'partial' }),
      env('g', 'escalate', { category: 'scope', force: true }),
    ]

    expect(rideAlong(queue).map(one => one.id)).toEqual(['a', 'd', 'f'])
    expect(rideAlong([])).toEqual([])
  })
})

describe('frameSize and batchFor (PROTOCOL 6 Member runs: the batch)', () => {
  const world = newWorld()
  const { policy } = world.crew
  const ledger = world.host.ledger
  const tell = (id: string, chars = 10): Envelope => ({ id, n: 1, ts: 0, from: MANAGER, to: 'orders', kind: 'tell', text: 'x'.repeat(chars) })

  test('frameSize: the text, maxAttachChars per attachment, 600 per card', () => {
    expect(frameSize(tell('t1', 40), policy)).toBe(40)
    expect(frameSize({ ...tell('t1', 100), kind: 'order', attach: ['work/W-1/a.md', 'work/W-1/b.md'], with: ['payments'] }, policy)).toBe(100 + 2 * 12_000 + 600)
    expect(frameSize({ ...tell('t1', 0), attach: [], with: [] }, policy)).toBe(0)
    // Measured at ingest, an attachment counts with its real size; never more than the worst case.
    const order = { ...tell('m9', 100), kind: 'order' as const, attach: ['work/W-1/a.md', 'work/W-1/b.md'], with: ['payments'] }

    expect(frameSize(order, policy, { 'att:m9': 1800 })).toBe(100 + 1800 + 600)
    expect(frameSize(order, policy, { 'att:m9': 10 ** 9 })).toBe(frameSize(order, policy))
    expect(frameSize(order, policy, { 'att:other': 5 })).toBe(frameSize(order, policy))
    expect(frameSize(order, policy, { 'att:m9': Number.NaN })).toBe(frameSize(order, policy))
  })

  test('an empty queue gives an empty batch', () => {
    expect(batchFor([], ledger, policy)).toEqual([])
  })

  test('further envelopes are added in order while the batch stays within maxBatch', () => {
    const queue = Array.from({ length: 15 }, (_, at) => tell(`t${at + 1}`))

    expect(batchFor(queue, ledger, policy).map(env => env.id)).toEqual(queue.slice(0, 12).map(env => env.id))
    expect(batchFor(queue, ledger, { ...policy, maxBatch: 1 }).map(env => env.id)).toEqual(['t1'])
  })

  test('further envelopes are added while the batch stays within maxBatchChars', () => {
    const queue = [tell('t1', 10_000), tell('t2', 14_000), tell('t3', 1)]

    // 24,000 is within; one char more is not.
    expect(batchFor(queue, ledger, policy).map(env => env.id)).toEqual(['t1', 't2'])
    expect(batchFor([tell('t1', 10_000), tell('t2', 14_001), tell('t3', 1)], ledger, policy).map(env => env.id)).toEqual(['t1'])
  })

  test('the batch stops at the first envelope that does not fit: nothing overtakes', () => {
    expect(batchFor([tell('t1', 100), tell('t2', 30_000), tell('t3', 100)], ledger, policy).map(env => env.id)).toEqual(['t1'])
  })

  test('the head envelope always runs, however large', () => {
    const huge = { ...tell('t1', 8000), attach: ['work/W-1/a.md', 'work/W-1/b.md', 'work/W-1/c.md'] }

    expect(frameSize(huge, policy)).toBeGreaterThan(policy.maxBatchChars)
    expect(batchFor([huge, tell('t2')], ledger, policy).map(env => env.id)).toEqual(['t1'])
    expect(batchFor([tell('t1', 100_000)], ledger, policy)).toHaveLength(1)
    // An order with two small contracts shares a batch with the reply that came with it, once its files were measured.
    const contract = { ...tell('m9', 132), attach: ['work/W-2/contracts/a.md', 'work/W-2/contracts/b.md'], with: ['catalog', 'payments'] }

    expect(batchFor([tell('m8', 300), contract], ledger, policy).map(env => env.id)).toEqual(['m8'])
    expect(batchFor([tell('m8', 300), contract], ledger, policy, { 'att:m9': 1106 }).map(env => env.id)).toEqual(['m8', 'm9'])
  })

  test('envelopes that are no longer live are left out, and the next one is the head', () => {
    // m1 is replaced by m2 before orders read it.
    const w = order(order(world, 'orders'), 'orders')
    const queue = w.host.pending.orders ?? []

    expect(queue.map(env => env.id)).toEqual(['m1', 'm2'])
    expect(batchFor(queue, w.host.ledger, policy).map(env => env.id)).toEqual(['m2'])
    expect(batchFor(queue.slice(0, 1), w.host.ledger, policy)).toEqual([])
  })
})

// ---------------------------------------------------------------------------------------------------------------
// plan: one pass
// ---------------------------------------------------------------------------------------------------------------

describe('plan: halted and stale mail', () => {
  test('runtime.halted set: no actions at all', () => {
    const busy = order(newWorld(), 'orders')

    expect(runsIn(actionsOf(busy))).toEqual([{ seat: 'orders', batch: ['m1'] }])
    expect(actionsOf(tweak(busy, w => void (w.runtime.halted = 'the office is running in another terminal')))).toEqual([])
  })

  test('a world at rest: nothing to do', () => {
    expect(actionsOf(newWorld())).toEqual([])
    expect(actionsOf(newWorld({ members: [], works: [] }))).toEqual([])
  })

  test('stale envelopes are dropped: an order that was replaced before it was read', () => {
    const w = order(order(newWorld(), 'orders'), 'orders')
    const actions = actionsOf(w)

    expect(actions[0]).toEqual({ do: 'drop', seat: 'orders', ids: ['m1'] })
    expect(runsIn(actions)).toEqual([{ seat: 'orders', batch: ['m2'] }])
  })

  test('stale envelopes are dropped: an ask that was answered for the seat while it could not read it', () => {
    let w = ask(newWorld(), 'payments', 'orders')

    w = post(w, OFFICE, { from: 'orders', kind: 'reply', to: 'payments', re: 'pa1', text: 'orders is paused; decide without it', auto: true })

    const actions = actionsOf(w)

    expect(live(w.host.ledger, (w.host.pending.orders ?? [])[0] as Envelope)).toBe(false)
    expect(dropped(actions)).toEqual({ orders: ['pa1'] })
    // Nothing is left for orders: it is not woken for mail that no longer matters.
    expect(runsIn(actions)).toEqual([{ seat: 'payments', batch: ['o1'] }])
    expect(pendingIds(apply(w, actions), 'orders')).toEqual([])
  })

  test('stale mail in the manager queue is dropped too', () => {
    let w = settle(order(newWorld(), 'orders'), { orders: () => ({ sends: [{ kind: 'escalate', category: 'scope', text: 'is the refund part of this?' }] }), [MANAGER]: slow })

    // The manager closed the work item before its model read the escalation: the office drops the open items.
    w = tweak(w, d => {
      d.runtime.submitting = []
      d.handing = []
      d.host.ledger.open = d.host.ledger.open.filter(item => item.work !== 'W-1')
    })

    expect(dropped(actionsOf(w))).toEqual({ manager: ['or1'] })
    expect(handed(actionsOf(w))).toEqual([])
  })

  test('mail a model is reading right now is not dropped under it', () => {
    let w = order(newWorld(), 'orders')

    w = apply(w, actionsOf(w))
    // Replaced while orders runs with m1.
    w = order(w, 'orders')

    expect(w.runtime.running.orders?.batch).toEqual(['m1'])
    expect(dropped(actionsOf(w))).toEqual({})

    // The run ends; what is stale then goes.
    w = finish(w, { orders: nothing })
    expect(pendingIds(w, 'orders')).toEqual(['m2'])
  })
})

describe('plan: member runs (PROTOCOL 6 Member runs)', () => {
  test('pending mail for an able member that is not running: one run with its batch', () => {
    const actions = actionsOf(order(newWorld(), 'orders'))

    expect(actions).toHaveLength(1)
    expect(actions[0]).toMatchObject({ do: 'run', seat: 'orders', again: false, fresh: false })
    expect(runsIn(actions)).toEqual([{ seat: 'orders', batch: ['m1'] }])
  })

  test('a member counts as running from the moment it is picked: it is not picked twice', () => {
    let w = order(newWorld(), 'orders')

    w = apply(w, actionsOf(w))
    w = post(w, MANAGER, { kind: 'tell', to: 'orders', work: 'W-1', text: 'the schema moved' })

    expect(w.runtime.running.orders).toBeDefined()
    expect(w.host.inflight.orders).toEqual(['m1'])
    expect(runsIn(actionsOf(w))).toEqual([])
  })

  test('tells alone do not wake a member without an open order', () => {
    let w = post(newWorld(), MANAGER, { kind: 'tell', to: 'orders', text: 'payments renamed its endpoint' })

    w = post(w, 'payments', { kind: 'tell', to: 'orders', text: 'the endpoint is /v2/pay now' })

    expect(pendingIds(w, 'orders')).toEqual(['m1', 'pa1'])
    expect(actionsOf(w)).toEqual([])
    expect(actionsOf(advance(w, 3 * HOUR))).toEqual([])
  })

  test('a non-urgent notice alone does not wake a member; an urgent one does', () => {
    const quiet = post(newWorld(), OFFICE, { kind: 'notice', to: 'orders', text: 'inventory was let go; decide without it' })

    expect(actionsOf(quiet)).toEqual([])
    expect(runsIn(actionsOf(post(quiet, OFFICE, { kind: 'notice', to: 'orders', text: 'stop: the work was closed', urgent: true })))).toEqual([{ seat: 'orders', batch: ['o1', 'o2'] }])
  })

  test('tells wait for the next wake: they go along with the mail that does wake the member', () => {
    let w = post(newWorld(), MANAGER, { kind: 'tell', to: 'orders', text: 'payments renamed its endpoint' })

    w = ask(w, 'payments', 'orders')

    expect(runsIn(actionsOf(w))).toEqual([{ seat: 'orders', batch: ['m1', 'pa1'] }])
  })

  test('a tell wakes a member that has an open order (it may carry the fact the order waits on)', () => {
    let w = settle(order(newWorld(), 'orders'), { orders: reports('blocked') })

    expect(w.host.ledger.open.map(item => item.state)).toEqual(['blocked'])
    expect(actionsOf(w)).toEqual([])

    w = post(w, MANAGER, { kind: 'tell', to: 'orders', work: 'W-1', text: 'use the staging database' })
    expect(runsIn(actionsOf(w))).toEqual([{ seat: 'orders', batch: ['m2'] }])
  })

  test('an order that is only in the books (written, still on its way) keeps nobody at work: a waiting tell does not wake the seat for it', () => {
    // Measured with real sessions: the manager wrote an order during its turn; the seat was started for a tell alone
    // and woken a second time, seconds later, for the order.
    let w = post(newWorld(), 'orders', { kind: 'tell', to: 'payments', text: 'the run is finished on my side' })

    expect(pendingIds(w, 'payments')).toEqual(['or1'])
    expect(actionsOf(w)).toEqual([])

    const onItsWay = tweak(w, d => {
      const order: Envelope = { id: 'm1', n: 1, ts: d.now, from: MANAGER, to: 'payments', kind: 'order', work: 'W-1', text: 'restart the service' }

      // The manager's turn has not ended: the order is in the books, not in the queue.
      d.host.ledger.open = [...d.host.ledger.open, { id: 'm1', kind: 'order', from: MANAGER, to: 'payments', work: 'W-1', scope: 'W-1', ts: d.now, first: 'restart the service', reminded: false }]
      d.host.outgoing = { [MANAGER]: [order] }
      d.runtime.managerBusy = true
    })

    expect(runsIn(actionsOf(onItsWay))).toEqual([])

    // The turn ends, the order is routed: one run with both.
    const routed = tweak(onItsWay, d => {
      d.host.pending = { ...d.host.pending, payments: [...(d.host.pending.payments ?? []), ...(d.host.outgoing[MANAGER] ?? [])] }
      d.host.outgoing = {}
      d.runtime.managerBusy = false
    })

    expect(runsIn(actionsOf(routed))).toEqual([{ seat: 'payments', batch: ['or1', 'm1'] }])
  })

  test('a reply and a nudge wake a member', () => {
    let w = ask(newWorld(), 'orders', 'payments')

    w = settle(w, { payments: answers })
    expect(w.runs.map(run => run.seat)).toEqual(['payments', 'orders'])
    expect(w.runs[1]?.batch).toEqual(['pa1'])

    const nudged = post(newWorld(), OFFICE, { kind: 'nudge', to: 'orders', text: 'report on W-1: done, blocked or partial' })

    expect(runsIn(actionsOf(nudged))).toEqual([{ seat: 'orders', batch: ['o1'] }])
  })

  test('the head envelope always runs however large; what does not fit waits for the next run', () => {
    let w = order(newWorld(), 'orders', 'W-1', { text: 'x'.repeat(8000), attach: ['work/W-1/contracts/a.md', 'work/W-1/contracts/b.md', 'work/W-1/PLAN.md'] })

    w = post(w, MANAGER, { kind: 'tell', to: 'orders', work: 'W-1', text: 'one more thing' })
    expect(w.refused).toEqual([])
    expect(runsIn(actionsOf(w))).toEqual([{ seat: 'orders', batch: ['m1'] }])

    w = settle(w, { orders: reports('partial') })
    expect(w.runs.map(run => run.batch)).toEqual([['m1'], ['m2']])
  })

  test('maxParallel: at most that many runs at a time, counting the runs in progress', () => {
    const names = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot']
    let w = newWorld({ members: names })

    for (const name of names) w = order(w, name)

    const started = actionsOf(w)

    expect(runsIn(started).map(run => run.seat)).toEqual(['alpha', 'bravo', 'charlie', 'delta'])

    w = apply(w, started)
    expect(runsIn(actionsOf(w))).toEqual([])

    // One ends: one slot.
    w = finish(w, { alpha: reports('done'), bravo: slow, charlie: slow, delta: slow })
    expect(runsIn(actionsOf(w)).map(run => run.seat)).toEqual(['echo'])

    expect(runsIn(actionsOf(newWorld({ members: names, policy: { maxParallel: 1 } }))).length).toBe(0)
    expect(runsIn(actionsOf(order(order(newWorld({ members: names, policy: { maxParallel: 1 } }), 'echo'), 'alpha'))).map(run => run.seat)).toEqual(['echo'])
  })

  test('oldest-pending-first: the member whose mail has waited longest is taken first, whatever the roster order', () => {
    let w = newWorld({ members: ['alpha', 'bravo', 'charlie'], policy: { maxParallel: 2 } })

    w = order(w, 'charlie')
    w = order(w, 'alpha')
    w = order(w, 'bravo')

    expect(runsIn(actionsOf(w)).map(run => run.seat)).toEqual(['charlie', 'alpha'])
  })

  test('retryAt: a failed seat waits out its backoff, then its batch goes again, marked', () => {
    let w = settle(order(newWorld(), 'orders'), { orders: () => ({ ok: false, error: 'overloaded' }) })

    // A failed run delivers nothing.
    expect(w.runs).toEqual([{ seat: 'orders', batch: ['m1'], ok: false, compact: false, again: false, fresh: false }])
    expect(pendingIds(w, 'orders')).toEqual(['m1'])
    expect(w.host.ledger.open[0]?.deliveredAt).toBeUndefined()
    expect(actionsOf(advance(w, 29 * SECOND))).toEqual([])

    w = advance(w, 30 * SECOND)
    expect(actionsOf(w)).toEqual([{ do: 'run', seat: 'orders', batch: w.host.pending.orders, again: true, fresh: false }])

    // Second failure: 5 minutes. Third: 30.
    w = settle(w, { orders: () => ({ ok: false, error: 'overloaded' }) })
    expect(actionsOf(advance(w, 5 * MINUTE - SECOND))).toEqual([])
    w = settle(advance(w, 5 * MINUTE), { orders: () => ({ ok: false, error: 'overloaded' }) })
    expect(w.host.seats.orders?.attempts).toBe(3)
    expect(actionsOf(advance(w, 14 * MINUTE))).toEqual([])

    // It succeeds: delivered once, the count is back at zero.
    w = settle(advance(w, 30 * MINUTE), { orders: reports('done') })
    expect(w.runs.map(run => [run.ok, run.again])).toEqual([[false, false], [false, true], [false, true], [true, true]])
    expect(w.host.seats.orders?.attempts).toBe(0)
    expect(openIds(w)).toEqual([])
  })

  test('a failed run goes again minus items closed meanwhile', () => {
    let w = ask(order(newWorld(), 'orders'), 'payments', 'orders')

    // The run answered the ask, then was cut off before its result.
    w = settle(w, { orders: batch => ({ ok: false, sends: [{ kind: 'reply', re: first(batch, 'ask')?.id ?? '', text: 'EUR' }] }), payments: nothing })
    expect(pendingIds(w, 'orders')).toEqual(['m1'])

    w = settle(advance(w, 30 * SECOND), { orders: reports('done') })
    expect(w.runs.filter(run => run.seat === 'orders').map(run => run.batch)).toEqual([['m1', 'pa1'], ['m1']])
  })

  test('hold: a seat in error hold is not run', () => {
    const w = tweak(order(newWorld(), 'orders'), d => void ((d.host.seats.orders as { hold?: string }).hold = 'no mod'))

    expect(runsIn(actionsOf(w))).toEqual([])
  })

  test('paused: mail queues, nothing runs', () => {
    const w = setMember(order(newWorld(), 'orders'), 'orders', { paused: true })

    expect(runsIn(actionsOf(w))).toEqual([])
    expect(runsIn(actionsOf(setMember(w, 'orders', { paused: false })))).toEqual([{ seat: 'orders', batch: ['m1'] }])
  })

  test('elsewhere: a seat whose session is open in another process is not run; the others are', () => {
    const w = tweak(order(order(newWorld(), 'orders'), 'payments'), d => void (d.runtime.elsewhere = ['orders']))

    expect(runsIn(actionsOf(w))).toEqual([{ seat: 'payments', batch: ['m2'] }])
  })

  test('elsewhere undefined = nobody able: no run is started on a failed check', () => {
    const w = tweak(order(order(newWorld(), 'orders'), 'payments'), d => void (d.runtime.elsewhere = undefined))

    expect(actionsOf(w)).toEqual([])
    expect(actionsOf(advance(w, 3 * HOUR))).toEqual([])
  })

  test('fresh: a member that never ran starts its conversation; so does one whose conversation was lost', () => {
    const never = order(newWorld({ members: [{ name: 'orders', started: false }] }), 'orders')

    expect(actionsOf(never)[0]).toMatchObject({ do: 'run', seat: 'orders', fresh: true, again: false })

    const lost = tweak(order(newWorld(), 'orders'), d => void ((d.host.seats.orders as { fresh?: boolean }).fresh = true))

    expect(actionsOf(lost)[0]).toMatchObject({ do: 'run', seat: 'orders', fresh: true })
  })
})

describe('startable: the seats worth watching closely (the live check and the fast tick are for them)', () => {
  test('a member with mail that wakes it, whatever the live check last said', () => {
    const w = order(newWorld(), 'orders')

    expect(startable(inputOf(w))).toEqual(['orders'])
    expect(startable(inputOf(tweak(w, d => void (d.runtime.elsewhere = undefined))))).toEqual(['orders'])
    expect(startable(inputOf(tweak(w, d => void (d.runtime.elsewhere = ['orders']))))).toEqual(['orders'])
  })

  test('nobody: a parked tell, mail for a paused or held seat, a seat waiting out a retry, a halted office, a run in progress', () => {
    // A tell alone wakes nobody without an open order: it can wait for days.
    expect(startable(inputOf(post(newWorld(), MANAGER, { kind: 'tell', to: 'orders', text: 'FYI: staging moved' })))).toEqual([])

    const queued = order(newWorld(), 'orders')

    expect(startable(inputOf(setMember(queued, 'orders', { paused: true })))).toEqual([])
    expect(startable(inputOf(tweak(queued, d => void ((d.host.seats.orders ?? (d.host.seats.orders = { runs: 0, costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: 0, baseline: 0, lastRunAt: 0, attempts: 0, directorySeen: 0, lastRequestAt: 0, model: '', cacheShort: false, launchKey: '' })).hold = 'no mod'))))).toEqual([])
    expect(startable(inputOf(tweak(queued, d => void (d.runtime.retryAt.orders = d.now + 60_000))))).toEqual([])
    expect(startable(inputOf(tweak(queued, d => void (d.runtime.halted = 'claude not found'))))).toEqual([])
    // Its run is in progress: nothing more to start for it.
    expect(startable(inputOf(settle(queued, { orders: slow })))).toEqual([])
    expect(startable(inputOf(newWorld()))).toEqual([])
  })
})

describe('plan: manager delivery (PROTOCOL 6 Manager delivery)', () => {
  const two = (): World => order(order(newWorld(), 'orders'), 'payments')

  test('done reports wait until every order of that work has reported; then the whole queue goes as one prompt', () => {
    let w = settle(two(), { orders: reports('done'), payments: slow })

    expect(pendingIds(w, MANAGER)).toEqual(['or1'])
    expect(w.turns).toEqual([])
    expect(actionsOf(w)).toEqual([])

    w = settle(w, { payments: reports('done') })
    expect(w.turns).toEqual([['or1', 'pa1']])
    expect(pendingIds(w, MANAGER)).toEqual([])
    expect(openIds(w)).toEqual([])
  })

  test('a report that is written but still on its way (its sender\u2019s run has not ended) holds the hand-over: one manager turn, not two', () => {
    // Measured with real sessions: the last done report closed its order while its member was still at work, the
    // manager was handed the earlier report alone and woken a second time seconds later.
    const held = settle(two(), { orders: reports('done'), payments: slow })
    const onItsWay = tweak(held, w => {
      const report: Envelope = { id: 'pa1', n: 1, ts: w.now, from: 'payments', to: MANAGER, kind: 'report', status: 'done', work: 'W-1', re: 'm2', text: 'done' }

      // The books already hold payments' report (its order is closed); the envelope waits for the run to end.
      w.host.ledger.open = w.host.ledger.open.filter(item => item.to !== 'payments')
      w.host.outgoing = { ...w.host.outgoing, payments: [report] }
    })

    expect(pendingIds(onItsWay, MANAGER)).toEqual(['or1'])
    expect(handed(actionsOf(onItsWay))).toEqual([])

    // The run ends: the report is routed, and both go as one prompt.
    const routed = tweak(onItsWay, w => {
      w.host.pending = { ...w.host.pending, [MANAGER]: [...(w.host.pending[MANAGER] ?? []), ...(w.host.outgoing.payments ?? [])] }
      w.host.outgoing = {}
      w.runtime.running = {}
    })

    expect(handed(actionsOf(routed))).toEqual([['or1', 'pa1']])

    // Urgent mail does not wait for it.
    const urgent = tweak(onItsWay, w => {
      const queue = w.host.pending[MANAGER] ?? []

      w.host.pending = { ...w.host.pending, [MANAGER]: [...queue, { id: 'o9', n: 9, ts: w.now, from: 'office', to: MANAGER, kind: 'notice', urgent: true, text: 'orders cannot run' }] }
    })

    expect(handed(actionsOf(urgent))).toEqual([['or1', 'o9']])
  })

  test('the 10 minute cap does not apply to done reports', () => {
    const w = settle(two(), { orders: reports('done'), payments: slow })

    expect(handed(actionsOf(advance(w, 11 * MINUTE)))).toEqual([])
    expect(handed(actionsOf(advance(w, 5 * HOUR)))).toEqual([])
  })

  test('the 10 minute cap applies to non-done mail: a partial report is held, then handed over with what else is held', () => {
    let w = newWorld({ members: ['orders', 'payments', 'inventory'] })

    w = settle(order(order(order(w, 'orders'), 'payments'), 'inventory'), { orders: reports('partial'), payments: reports('done'), inventory: slow })

    expect(pendingIds(w, MANAGER)).toEqual(['or1', 'pa1'])
    expect(handed(actionsOf(advance(w, 9 * MINUTE)))).toEqual([])
    expect(handed(actionsOf(advance(w, 10 * MINUTE)))).toEqual([['or1', 'pa1']])
  })

  test('nothing more is expected once every other order has a state', () => {
    const w = settle(two(), { orders: reports('done'), payments: reports('partial') })

    expect(w.turns).toEqual([['or1', 'pa1']])
  })

  test('nothing more is expected from a member that is not able: paused, held, open elsewhere', () => {
    const held = settle(two(), { orders: reports('done'), payments: slow })

    expect(handed(actionsOf(held))).toEqual([])

    const paused = settle(setMember(two(), 'payments', { paused: true }), { orders: reports('done') })

    expect(paused.turns).toEqual([['or1']])
    expect(pendingIds(paused, 'payments')).toEqual(['m2'])

    const inError = settle(tweak(two(), d => void ((d.host.seats.payments as { hold?: string }).hold = 'no mod')), { orders: reports('done') })

    expect(inError.turns).toEqual([['or1']])

    const elsewhere = settle(tweak(two(), d => void (d.runtime.elsewhere = ['payments'])), { orders: reports('done') })

    expect(elsewhere.turns).toEqual([['or1']])
  })

  test('urgent goes at once: a blocked report, and what was held goes with it', () => {
    let w = newWorld({ members: ['orders', 'payments', 'inventory'] })

    w = settle(order(order(order(w, 'orders'), 'payments'), 'inventory'), { inventory: reports('done'), orders: slow, payments: slow })
    expect(w.turns).toEqual([])

    w = settle(w, { orders: reports('blocked'), payments: slow })
    expect(w.turns).toEqual([['in1', 'or1']])
  })

  test('urgent goes at once: an escalate; a forced one rides the held batch', () => {
    const escalates =
      (force: boolean): Behaviour =>
      batch =>
        has(batch, 'order') ? { sends: [{ kind: 'escalate', category: 'contract', text: 'who owns the refund id?', ...(force ? { force: true } : {}) }] } : {}

    const plain = settle(two(), { orders: escalates(false), payments: slow })

    expect(plain.turns).toEqual([['or1']])

    const forced = settle(two(), { orders: escalates(true), payments: slow })

    expect(forced.turns).toEqual([])
    expect(handed(actionsOf(advance(forced, 9 * MINUTE)))).toEqual([])
    expect(handed(actionsOf(advance(forced, 10 * MINUTE)))).toEqual([['or1']])
  })

  test('urgent goes at once: an urgent notice', () => {
    let w = settle(two(), { orders: reports('done'), payments: slow })

    w = post(w, OFFICE, { kind: 'notice', to: MANAGER, text: 'inventory cannot run: no mod', urgent: true })
    expect(handed(actionsOf(w))).toEqual([['or1', 'o1']])
  })

  test('a reply is held while the manager has an open ask in that work', () => {
    let w = post(newWorld(), MANAGER, { kind: 'ask', to: 'orders', work: 'W-1', text: 'can you take refunds?' })

    w = post(w, MANAGER, { kind: 'ask', to: 'payments', work: 'W-1', text: 'can you take refunds?' })
    w = settle(w, { orders: answers, payments: slow })
    expect(pendingIds(w, MANAGER)).toEqual(['or1'])
    expect(w.turns).toEqual([])

    w = settle(w, { payments: answers })
    expect(w.turns).toEqual([['or1', 'pa1']])
  })

  test('held mail waits only on its own works: a reply outside any work goes at once', () => {
    let w = order(newWorld({ works: ['W-1', 'W-2'] }), 'payments', 'W-2')

    w = post(w, MANAGER, { kind: 'ask', to: 'orders', text: 'what does your service own?' })
    w = settle(w, { orders: answers, payments: slow })

    expect(w.turns).toEqual([['or1']])
  })

  test('nothing is delivered while the manager is busy', () => {
    const w = steps(order(newWorld(), 'orders'), 1, { orders: reports('blocked') })

    expect(pendingIds(w, MANAGER)).toEqual(['or1'])
    expect(handed(actionsOf(w))).toEqual([['or1']])
    expect(handed(actionsOf(tweak(w, d => void (d.runtime.managerBusy = true))))).toEqual([])
  })

  test('nothing is delivered while ids are in runtime.submitting', () => {
    const w = steps(order(newWorld(), 'orders'), 1, { orders: reports('blocked') })

    expect(handed(actionsOf(w))).toEqual([['or1']])
    expect(handed(actionsOf(tweak(w, d => void (d.runtime.submitting = ['or0']))))).toEqual([])

    // The hand-over itself puts the ids there: while it is under way nothing is handed over twice.
    const under = apply(w, actionsOf(w))

    expect(under.runtime.submitting).toEqual(['or1'])
    expect(actionsOf(under)).toEqual([])
  })

  test('a hand-over that failed leaves the mail pending; it goes again', () => {
    let w = steps(order(newWorld(), 'orders'), 3, { orders: reports('done'), [MANAGER]: () => ({ ok: false }) })

    expect(w.turns).toEqual([])
    expect(pendingIds(w, MANAGER)).toEqual(['or1'])
    expect(w.runtime.submitting).toEqual([])

    w = settle(w)
    expect(w.turns).toEqual([['or1']])
  })

  test('an empty queue starts no manager turn', () => {
    expect(handed(actionsOf(newWorld()))).toEqual([])
  })
})

// ---------------------------------------------------------------------------------------------------------------
// Obligations
// ---------------------------------------------------------------------------------------------------------------

describe('plan: obligation 1, unanswered (PROTOCOL 6 Obligations)', () => {
  // payments holds an order and asks orders; orders never answers anything.
  const asking: Script = {
    payments: batch => (has(batch, 'order') ? { sends: [{ kind: 'ask', to: 'orders', text: 'which currency?' }] } : has(batch, 'reply') ? { sends: [{ kind: 'report', status: 'done', text: 'done, assumed EUR' }] } : {}),
  }

  test('a member that never answers gets exactly one nudge, then one auto reply in its name', () => {
    const w = settle(order(newWorld(), 'payments'), asking)

    expect(nudges(w)).toHaveLength(1)
    expect(nudges(w)[0]).toMatchObject({ from: OFFICE, to: 'orders', kind: 'nudge', work: 'W-1', text: unanswered(['pa1', 'payments']) })
    expect(nudges(w)[0]?.text).toMatch(/#pa1 from payments/)
    expect(nudges(w)[0]?.text).toMatch(/kind=reply/)
    expect(autos(w)).toHaveLength(1)
    expect(autos(w)[0]).toMatchObject({ from: 'orders', to: 'payments', kind: 'reply', re: 'pa1', work: 'W-1', auto: true, text: 'no answer from orders; decide without it and state the assumption' })
    // One run with the ask, one with the nudge; the asker went on with the auto reply.
    expect(w.runs.filter(run => run.seat === 'orders').map(run => run.batch)).toEqual([['pa1'], ['o1']])
    expect(w.runs.filter(run => run.seat === 'payments').map(run => run.batch)).toEqual([['m1'], ['o2']])
    expect(openIds(w)).toEqual([])
    expect(w.refused).toEqual([])
    expect(actionsOf(advance(w, 3 * HOUR))).toEqual([])
  })

  test('not yet reminded: the items are marked and one nudge names them all', () => {
    let w = ask(ask(newWorld(), 'payments', 'orders'), 'inventory', 'orders', { text: 'do you emit order.cancelled?' })

    w = settle(w, { orders: slow })
    w = finish(w, { orders: nothing })

    const actions = actionsOf(w)

    expect(kinds(actions)).toEqual(['remind', 'write'])
    expect(actions[0]).toEqual({ do: 'remind', ids: ['pa1', 'in1'] })
    expect(written(actions)).toEqual([{ from: OFFICE, to: 'orders', kind: 'nudge', text: unanswered(['pa1', 'payments'], ['in1', 'inventory']) }])
    expect(written(actions)[0]?.text).toMatch(/#pa1 from payments/)
    expect(written(actions)[0]?.text).toMatch(/#in1 from inventory/)

    // Already reminded: one auto reply each.
    w = steps(w, 2)
    expect(w.host.ledger.open.map(item => item.reminded)).toEqual([true, true])
    expect(written(actionsOf(w)).map(draft => [draft.from, draft.to, draft.re, draft.auto])).toEqual([
      ['orders', 'payments', 'pa1', true],
      ['orders', 'inventory', 'in1', true],
    ])
  })

  test('an ask that was answered in the run that read it gets nothing', () => {
    const w = settle(ask(newWorld(), 'payments', 'orders'), { orders: answers })

    expect(nudges(w)).toEqual([])
    expect(autos(w)).toEqual([])
    expect(openIds(w)).toEqual([])
  })

  test('an ask that was not delivered yet is not an obligation: the seat is run, not nudged', () => {
    const w = ask(newWorld(), 'payments', 'orders')

    expect(kinds(actionsOf(w))).toEqual(['run'])
  })

  test('an ask still with its sender (its run has not ended) is nobody’s obligation yet', () => {
    // orders is at work and has sent the ask; it leaves when the run ends.
    let w = settle(order(newWorld(), 'orders'), { orders: slow })

    w = ask(w, 'orders', 'payments')
    expect(w.host.outgoing.orders?.map(env => env.id)).toEqual(['or1'])
    expect(pendingIds(w, 'payments')).toEqual([])
    expect(actionsOf(w)).toEqual([])
    expect(actionsOf(advance(w, 40 * MINUTE))).toEqual([])
  })

  test('obligations wait while the member is running or has mail that will wake it', () => {
    let w = settle(ask(newWorld(), 'payments', 'orders'), { orders: slow })

    // Running.
    expect(actionsOf(w)).toEqual([])

    // The run ended without an answer, and new mail arrived meanwhile: that mail comes first.
    w = ask(w, 'inventory', 'orders')
    w = finish(w, { orders: nothing })
    expect(kinds(actionsOf(w))).toEqual(['run'])
  })

  test('obligations are conditions, checked on every pass: one that was missed is found again', () => {
    // The office stopped after the run ended and before it nudged; the state on disk is all that is left.
    let w = settle(ask(newWorld(), 'payments', 'orders'), { orders: slow })

    w = finish(w, { orders: nothing })

    const restarted = { ...w, runtime: newWorld().runtime, launched: {}, handing: [] }

    expect(kinds(actionsOf(restarted))).toEqual(['remind', 'write'])
    expect(kinds(actionsOf(advance(restarted, 2 * HOUR)))).toEqual(['remind', 'write'])
  })

  test('a chain A→B→C where C is slow: A’s ask is not nudged and not auto-closed while B waits on C', () => {
    // orders (A) asks payments (B); payments asks inventory (C) instead of answering; inventory takes its time.
    const chain: Script = {
      orders: batch => (has(batch, 'order') ? { sends: [{ kind: 'ask', to: 'payments', text: 'what does a refund cost?' }] } : has(batch, 'reply') ? { sends: [{ kind: 'report', status: 'done', text: 'done' }] } : {}),
      payments: batch =>
        has(batch, 'ask')
          ? { sends: [{ kind: 'ask', to: 'inventory', text: 'is restocking charged?' }] }
          : has(batch, 'reply')
            ? { sends: [{ kind: 'reply', re: 'or1', text: 'the fee plus restocking' }] }
            : {},
      inventory: slow,
    }
    let w = settle(order(newWorld(), 'orders'), chain)

    expect(openIds(w)).toEqual(['m1', 'or1', 'pa1'])
    expect(w.runtime.running.inventory).toBeDefined()
    expect(actionsOf(w)).toEqual([])
    // However long C takes.
    expect(actionsOf(advance(w, 40 * MINUTE))).toEqual([])
    expect(nudges(w)).toEqual([])
    expect(autos(w)).toEqual([])

    // C answers: the chain unwinds with real answers only.
    w = settle(advance(w, 40 * MINUTE), { ...chain, inventory: answers })
    expect(openIds(w)).toEqual([])
    expect(nudges(w)).toEqual([])
    expect(autos(w)).toEqual([])
    expect(w.refused).toEqual([])
    expect(w.turns).toEqual([['or2']])
    expect(w.runs.map(run => run.seat)).toEqual(['orders', 'payments', 'inventory', 'payments', 'orders'])
  })

  test('a chain A→B→C where C never answers: only C’s item is auto-answered; B then answers A itself', () => {
    const chain: Script = {
      orders: batch => (has(batch, 'order') ? { sends: [{ kind: 'ask', to: 'payments', text: 'what does a refund cost?' }] } : has(batch, 'reply') ? { sends: [{ kind: 'report', status: 'done', text: 'done' }] } : {}),
      payments: batch =>
        has(batch, 'ask') ? { sends: [{ kind: 'ask', to: 'inventory', text: 'is restocking charged?' }] } : has(batch, 'reply') ? { sends: [{ kind: 'reply', re: 'or1', text: 'the fee; restocking assumed free' }] } : {},
    }
    const w = settle(order(newWorld(), 'orders'), chain)

    expect(nudges(w).map(env => env.to)).toEqual(['inventory'])
    expect(autos(w).map(env => [env.from, env.re])).toEqual([['inventory', 'pa1']])
    expect(last(w, { kind: 'reply', re: 'or1' })).toMatchObject({ from: 'payments', text: 'the fee; restocking assumed free' })
    expect(last(w, { kind: 'reply', re: 'or1' })?.auto).toBeUndefined()
    expect(openIds(w)).toEqual([])
    expect(w.refused).toEqual([])
  })

  test('a mutual ask cycle (A asks B, B asks A instead of answering) ends with every item closed and a bounded number of runs', () => {
    const cycle: Script = {
      // A: asks B about its order; never answers B's question; reports once it has heard back, with or without an answer.
      orders: batch =>
        has(batch, 'order') ? { sends: [{ kind: 'ask', to: 'payments', text: 'which currency do you settle in?' }] } : has(batch, 'reply') ? { sends: [{ kind: 'report', status: 'done', text: 'done, assumed EUR' }] } : {},
      // B: asks back instead of answering, and never answers.
      payments: batch => (has(batch, 'ask') ? { sends: [{ kind: 'ask', to: 'orders', text: 'which currencies do you price in?' }] } : {}),
    }
    const w = settle(order(newWorld(), 'orders'), cycle)

    expect(openIds(w)).toEqual([])
    expect(w.refused).toEqual([])
    // The newer ask (B's) is the one acted on first: A is nudged about it; B is skipped while it waits on A.
    expect(nudges(w).map(env => [env.to, env.text])).toEqual([
      ['orders', unanswered(['pa1', 'payments'])],
      ['payments', unanswered(['or1', 'orders'])],
    ])
    expect(autos(w).map(env => [env.from, env.to, env.re])).toEqual([
      ['orders', 'payments', 'pa1'],
      ['payments', 'orders', 'or1'],
    ])
    expect(runsOf(w, 'orders')).toBe(4)
    expect(runsOf(w, 'payments')).toBe(3)
    expect(w.turns).toEqual([['or2']])
    expect(actionsOf(advance(w, 3 * HOUR))).toEqual([])
  })

  test('a mutual ask cycle where nobody ever cooperates still ends: asks closed, the order reported blocked, runs bounded', () => {
    const cycle: Script = {
      orders: batch => (has(batch, 'order') ? { sends: [{ kind: 'ask', to: 'payments', text: 'which currency do you settle in?' }] } : {}),
      payments: batch => (has(batch, 'ask') ? { sends: [{ kind: 'ask', to: 'orders', text: 'which currencies do you price in?' }] } : {}),
    }
    const w = settle(order(newWorld(), 'orders'), cycle)

    expect(w.host.ledger.open.map(item => [item.id, item.kind, item.state])).toEqual([['m1', 'order', 'blocked']])
    expect(w.runs.length).toBeLessThanOrEqual(8)
    expect(nudges(w)).toHaveLength(3)
    expect(autos(w).map(env => env.kind)).toEqual(['reply', 'reply', 'report'])
    expect(w.turns).toHaveLength(1)
    expect(actionsOf(advance(w, 3 * HOUR))).toEqual([])
  })

  test('a tell that waits for the next wake does not hide an unanswered ask', () => {
    // orders read the ask and did not answer; then a tell arrived that does not wake it (it holds no order).
    let w = settle(ask(newWorld(), 'payments', 'orders'), { orders: slow })

    w = finish(w, { orders: nothing })
    w = post(w, 'inventory', { kind: 'tell', to: 'orders', text: 'stock levels are in units now' })
    expect(runsIn(actionsOf(w))).toEqual([])
    expect(kinds(actionsOf(w))).toEqual(['remind', 'write'])

    // The nudge wakes it, and the tell goes along.
    w = settle(w)
    expect(w.runs.filter(run => run.seat === 'orders').map(run => run.batch)).toEqual([['pa1'], ['in1', 'o1']])
    expect(openIds(w)).toEqual([])
  })

  test('PROTOCOL 6: only an ask of its own sent AFTER the item was delivered exempts a member; an older one of its own does not', () => {
    // orders works on its order while payments asks it something (pending behind the run). Before it has read that
    // ask, orders escalates to the manager and ends its turn. Then it reads the ask and does not answer it.
    let w = settle(order(newWorld(), 'orders'), { orders: slow })

    w = ask(w, 'payments', 'orders')
    w = finish(w, { orders: () => ({ sends: [{ kind: 'escalate', category: 'scope', text: 'is the refund flow in scope?' }] }) })

    const asked = w.host.ledger.open.find(item => item.id === 'pa1')
    const own = w.host.ledger.open.find(item => item.id === 'or1')

    // The escalation is newer than the ask, and older than the moment orders read the ask.
    expect((own?.ts ?? 0) > (asked?.ts ?? 0)).toBe(true)

    // The manager never answers (items addressed to it are never auto-answered), orders never answers payments.
    w = settle(w, { manager: nothing, orders: nothing })

    // orders did not escalate because of that ask: it is not "waiting on someone" for it. payments is not left
    // waiting for good behind an escalation the manager may never answer.
    expect(nudges(w).map(env => [env.to, env.text])).toEqual([['orders', unanswered(['pa1', 'payments'])]])
    expect(autos(w).map(env => [env.from, env.to, env.kind, env.re])).toEqual([['orders', 'payments', 'reply', 'pa1']])
    expect(openIds(w)).toEqual(['m1', 'or1'])
    expect(actionsOf(advance(w, 3 * HOUR))).toEqual([])
  })

  test('PROTOCOL 6: an item counts as delivered from the start of the run that read it, so an ask sent in that run exempts', () => {
    // payments reads the ask of orders and asks inventory onward in the same run: sent after the item was delivered.
    let w = ask(newWorld(), 'orders', 'payments')

    w = settle(w, { payments: batch => (has(batch, 'ask') ? { sends: [{ kind: 'ask', to: 'inventory', text: 'is restocking charged?' }] } : {}), inventory: slow })

    const item = w.host.ledger.open.find(one => one.id === 'or1')
    const onward = w.host.ledger.open.find(one => one.id === 'pa1')
    const run = w.runs.find(one => one.seat === 'payments')

    expect(run?.batch).toEqual(['or1'])
    expect(item?.deliveredAt).toBeDefined()
    expect((onward?.ts ?? 0) > (item?.deliveredAt ?? Infinity)).toBe(true)
    expect(nudges(w)).toEqual([])
    expect(actionsOf(advance(w, 40 * MINUTE))).toEqual([])
  })

  test('two seats that ask each other at the same instant are not both skipped', () => {
    let w = ask(newWorld(), 'orders', 'payments')

    w = ask(w, 'payments', 'orders')
    // Same time on both asks.
    w = tweak(w, d => {
      for (const item of d.host.ledger.open) item.ts = d.now
      for (const queue of Object.values(d.host.pending)) for (const env of queue) env.ts = d.now
    })
    w = settle(w)

    expect(openIds(w)).toEqual([])
    expect(autos(w)).toHaveLength(2)
  })
})

describe('plan: obligation 2, unreported (PROTOCOL 6 Obligations)', () => {
  test('an order that ends without a report gets one nudge, then one auto blocked report, urgent for the manager', () => {
    const w = settle(order(newWorld(), 'orders'))

    expect(nudges(w)).toHaveLength(1)
    expect(nudges(w)[0]).toMatchObject({ from: OFFICE, to: 'orders', kind: 'nudge', work: 'W-1', text: 'report on W-1: done, blocked or partial' })
    expect(autos(w)).toHaveLength(1)
    expect(autos(w)[0]).toMatchObject({ from: 'orders', to: MANAGER, kind: 'report', work: 'W-1', status: 'blocked', re: 'm1', text: 'stopped without reporting', auto: true })
    expect(isUrgent(autos(w)[0] as Envelope)).toBe(true)
    expect(w.runs.map(run => run.batch)).toEqual([['m1'], ['o1']])
    expect(w.turns).toEqual([['o2']])
    // The order stays open, marked; nobody is nudged about it again.
    expect(w.host.ledger.open.map(item => [item.id, item.state])).toEqual([['m1', 'blocked']])
    expect(actionsOf(advance(w, 3 * HOUR))).toEqual([])
  })

  test('the nudge and the reminded mark come together; the auto report only after the nudge was read', () => {
    let w = settle(order(newWorld(), 'orders'), { orders: slow })

    w = finish(w, { orders: nothing })
    expect(actionsOf(w)).toEqual([
      { do: 'remind', ids: ['m1'] },
      { do: 'write', draft: { from: OFFICE, to: 'orders', kind: 'nudge', work: 'W-1', text: 'report on W-1: done, blocked or partial' } },
    ])

    // The nudge is pending: nothing but its run.
    w = apply(w, actionsOf(w))
    expect(kinds(actionsOf(w))).toEqual(['run'])
  })

  test('a member that reports after the nudge is not auto-reported', () => {
    const w = settle(order(newWorld(), 'orders'), { orders: batch => (has(batch, 'nudge') ? { sends: [{ kind: 'report', status: 'done', text: 'done' }] } : {}) })

    expect(nudges(w)).toHaveLength(1)
    expect(autos(w)).toEqual([])
    expect(openIds(w)).toEqual([])
  })

  test('not while a reply is still on its way: the books say "answered" before the reply has left its sender\u2019s run', () => {
    // Seen with real sessions: orders asked, ended its turn, and was asked for a report the moment the reply was
    // written, a second before that reply woke it. It reported "blocked" and the manager was woken for nothing.
    const asksOnce: Behaviour = batch => (has(batch, 'order') ? { sends: [{ kind: 'ask', to: 'payments', text: 'which currency?' }] } : {})
    const asked = settle(order(newWorld(), 'orders'), { orders: asksOnce, payments: slow })

    expect(asked.host.ledger.open.map(item => item.id)).toEqual(['m1', 'or1'])
    expect(Object.keys(asked.runtime.running)).toEqual(['payments'])

    // Payments writes its reply while its run goes on: the ask is closed in the books, the reply has not left.
    const onItsWay = tweak(asked, w => {
      w.host.ledger.open = w.host.ledger.open.filter(item => item.id !== 'or1')
      w.host.outgoing = { payments: [{ id: 'pa1', n: 1, ts: w.now, from: 'payments', to: 'orders', kind: 'reply', re: 'or1', text: 'EUR' }] }
    })

    expect(pendingIds(onItsWay, 'orders')).toEqual([])
    expect(actionsOf(onItsWay)).toEqual([])

    // The same books without the reply on its way: orders went quiet on its order and is asked for a report.
    const quiet = tweak(onItsWay, w => {
      w.host.outgoing = {}
      w.runtime.running = {}
    })

    expect(written(actionsOf(quiet)).map(draft => [draft.kind, draft.to])).toEqual([['nudge', 'orders']])
  })

  test('not while the work is still moving: a colleague with an order in it is at work, or its mail is on its way', () => {
    // "Build once catalog reports it is live": orders ends its turn and waits. Nothing is asked of it while payments
    // is still at work in W-1; when the work has gone quiet it is.
    let w = settle(order(order(newWorld(), 'orders'), 'payments'), { orders: nothing, payments: slow })

    expect(w.runs.map(run => run.seat)).toEqual(['orders'])
    expect(Object.keys(w.runtime.running)).toEqual(['payments'])
    expect(nudges(w)).toEqual([])
    expect(actionsOf(advance(w, HOUR)).filter(action => action.do === 'write')).toEqual([])

    // Payments reports and its run ends: W-1 is quiet, orders is at rest with an order it never reported on.
    w = settle(w, { payments: reports('done'), orders: batch => (has(batch, 'nudge') ? { sends: [{ kind: 'report', status: 'done', text: 'done' }] } : {}) })
    expect(nudges(w)).toHaveLength(1)
    expect(nudges(w)[0]).toMatchObject({ to: 'orders', work: 'W-1' })
    expect(openIds(w)).toEqual([])
  })

  test('mail parked for a colleague that it will not wake moves nothing: the quiet member is still asked, the manager still hears', () => {
    // Found by the correctness review: payments had reported; orders sent it a tell and went quiet. The tell waits
    // for payments' next wake (a tell alone wakes nobody without an open order), so the work looked "moving" for good.
    let w = settle(order(order(newWorld(), 'orders'), 'payments'), {
      orders: batch => (has(batch, 'order') ? { sends: [{ kind: 'tell', to: 'payments', work: 'W-1', text: 'FYI: amounts are integers' }] } : {}),
      payments: reports('done'),
    })

    // The tell is parked; orders was reminded and, still silent, reported for by the office; the manager was told.
    expect(pendingIds(w, 'payments')).toHaveLength(1)
    expect(nudges(w).map(env => env.to)).toEqual(['orders'])
    expect(autos(w).map(env => [env.from, env.status])).toEqual([['orders', 'blocked']])
    expect(w.turns.length).toBeGreaterThan(0)
    // And a day of ticks changes nothing more.
    expect(actionsOf(advance(w, 24 * HOUR)).filter(action => action.do === 'write')).toEqual([])
  })

  test('a colleague at work in another work item does not hold a report back', () => {
    let w = order(order(newWorld({ works: ['W-1', 'W-2'] }), 'orders', 'W-1'), 'payments', 'W-2')

    w = settle(w, { orders: nothing, payments: slow })
    expect(nudges(w)).toHaveLength(1)
    expect(nudges(w)[0]).toMatchObject({ to: 'orders', work: 'W-1' })
  })

  test('not while the member waits on an ask of its own, in any scope', () => {
    // Two orders in two works; the ask is in W-2 only.
    let w = order(order(newWorld({ works: ['W-1', 'W-2'] }), 'orders', 'W-1'), 'orders', 'W-2')
    const script: Script = { orders: batch => (has(batch, 'order') ? { sends: [{ kind: 'ask', to: 'payments', work: 'W-2', text: 'which currency?' }] } : {}), payments: slow }

    w = settle(w, script)
    expect(w.host.ledger.open.map(item => [item.id, item.work, item.deliveredAt !== undefined])).toEqual([
      ['m1', 'W-1', true],
      ['m2', 'W-2', true],
      ['or1', 'W-2', false],
    ])
    expect(actionsOf(w)).toEqual([])
    expect(actionsOf(advance(w, 40 * MINUTE))).toEqual([])
    expect(nudges(w)).toEqual([])

    // The answer comes; orders still does not report: now both orders are due, in one nudge that is in no single work.
    w = settle(w, { ...script, payments: answers })
    expect(nudges(w)).toHaveLength(1)
    expect(nudges(w)[0]?.text).toBe('report on W-1: done, blocked or partial\nreport on W-2: done, blocked or partial')
    expect(nudges(w)[0]?.work).toBeUndefined()
    expect(autos(w).map(env => [env.kind, env.work, env.re])).toEqual([
      ['report', 'W-1', 'm1'],
      ['report', 'W-2', 'm2'],
    ])
    // Both auto reports reach the manager in one turn.
    expect(w.turns).toEqual([['o2', 'o3']])
  })

  test('not while the member waits on an escalation', () => {
    const w = settle(order(newWorld(), 'orders'), { orders: batch => (has(batch, 'order') ? { sends: [{ kind: 'escalate', category: 'architecture', text: 'one database or two?' }] } : {}) })

    expect(nudges(w)).toEqual([])
    expect(autos(w)).toEqual([])
  })

  test('not after a partial report', () => {
    const w = settle(order(newWorld(), 'orders'), { orders: reports('partial') })

    expect(w.host.ledger.open.map(item => [item.id, item.state])).toEqual([['m1', 'partial']])
    expect(nudges(w)).toEqual([])
    expect(autos(w)).toEqual([])
    expect(w.turns).toEqual([['or1']])
    expect(actionsOf(advance(w, 3 * HOUR))).toEqual([])
  })

  test('not after a blocked report', () => {
    const w = settle(order(newWorld(), 'orders'), { orders: reports('blocked') })

    expect(w.host.ledger.open.map(item => [item.id, item.state])).toEqual([['m1', 'blocked']])
    expect(nudges(w)).toEqual([])
    expect(autos(w)).toEqual([])
    expect(actionsOf(advance(w, 3 * HOUR))).toEqual([])
  })

  test('a later envelope in that work clears the mark: the order is watched again', () => {
    // Blocked; the manager answers with a tell; the member works on and stops without reporting.
    let answered = false
    const script: Script = {
      orders: reports('blocked'),
      [MANAGER]: () => {
        if (answered) return {}

        answered = true

        return { sends: [{ kind: 'tell', to: 'orders', work: 'W-1', text: 'use the staging database' }] }
      },
    }
    const w = settle(order(newWorld(), 'orders'), script)

    expect(w.runs.map(run => run.batch)).toEqual([['m1'], ['m2'], ['o1']])
    expect(nudges(w)).toHaveLength(1)
    expect(autos(w).map(env => [env.kind, env.status, env.re])).toEqual([['report', 'blocked', 'm1']])
    expect(w.turns).toEqual([['or1'], ['o2']])
  })

  test('an onboarding order that was reported on holds no seat awake and does not stand in the way of compaction', () => {
    // The hire reported `blocked` on its onboarding: the office consumed the report, the order stays open for good.
    let w = settle(hire(newWorld({ members: ['orders'] }), 'billing'), { billing: reports('blocked', { context: 50_000, firstContext: 10_000 }) })

    expect(w.host.ledger.open.map(item => [item.work, item.state])).toEqual([[ONBOARD, 'blocked']])
    expect(nudges(w)).toEqual([])

    w = post(w, 'orders', { kind: 'tell', to: 'billing', text: 'welcome' })
    expect(actionsOf(w)).toEqual([])

    // Its first real order, done: it is compacted although the onboarding order is still open.
    w = settle(order(w, 'billing'), { billing: batch => (first(batch, 'order') === undefined ? {} : { context: 60_000, sends: [{ kind: 'report', work: 'W-1', status: 'done', text: 'done' }] }) })
    expect(w.runs.filter(run => run.seat === 'billing').map(run => run.compact)).toEqual([false, false, true])
  })

  test('an onboarding order is watched like any other; its auto report is consumed by the office', () => {
    const w = settle(hire(newWorld({ members: ['orders'] }), 'billing'))

    expect(nudges(w).map(env => [env.to, env.work, env.text])).toEqual([['billing', ONBOARD, 'report on onboard: done, blocked or partial']])
    expect(autos(w).map(env => [env.from, env.kind, env.work, env.status])).toEqual([['billing', 'report', ONBOARD, 'blocked']])
    expect(w.host.onboardPending).toEqual([])
    // The report never enters the manager's queue: only the sync notice does.
    expect(w.turns).toEqual([['o4']])
  })
})

describe('plan: items addressed to the manager (PROTOCOL 6 Obligations)', () => {
  test('items addressed to the manager are never nudged and never auto-answered', () => {
    let w = settle(order(newWorld(), 'orders'), { orders: batch => (has(batch, 'order') ? { sends: [{ kind: 'escalate', category: 'architecture', text: 'one database or two?' }] } : {}) })

    // It was handed over once (urgent); the manager's model did not answer.
    expect(w.turns).toEqual([['or1']])
    expect(w.host.ledger.open.map(item => [item.id, item.to, item.deliveredAt !== undefined])).toEqual([
      ['m1', 'orders', true],
      ['or1', MANAGER, true],
    ])
    expect(actionsOf(w)).toEqual([])

    w = settle(advance(w, 5 * HOUR))
    expect(nudges(w)).toEqual([])
    expect(autos(w)).toEqual([])
    expect(notices(w)).toEqual([])
    expect(w.turns).toHaveLength(1)
    expect(openIds(w)).toEqual(['m1', 'or1'])

    // The sender waits: when the manager answers at last, the reply is still accepted.
    w = settle(post(w, MANAGER, { kind: 'reply', re: 'or1', text: 'two' }), { orders: batch => (has(batch, 'reply') ? { sends: [{ kind: 'report', status: 'done', text: 'done' }] } : {}) })
    expect(w.refused).toEqual([])
    expect(openIds(w)).toEqual([])
  })

  test('an ask the manager sent is the member’s obligation, and its auto reply goes to the manager', () => {
    const w = settle(post(newWorld(), MANAGER, { kind: 'ask', to: 'orders', text: 'what does your service own?' }))

    expect(nudges(w).map(env => env.to)).toEqual(['orders'])
    expect(autos(w).map(env => [env.from, env.to, env.re])).toEqual([['orders', MANAGER, 'm1']])
    expect(w.turns).toEqual([['o2']])
  })
})

// ---------------------------------------------------------------------------------------------------------------
// Undeliverable mail
// ---------------------------------------------------------------------------------------------------------------

describe('plan: undeliverable mail (PROTOCOL 6 Undeliverable)', () => {
  // orders cannot be reached; payments asked it and the manager ordered it.
  const waiting = (world: World): World => order(ask(world, 'payments', 'orders'), 'orders')
  const patience = 15 * MINUTE

  test('paused seat: after askPatienceMs an auto reply for the ask, one urgent notice and one tell for the order, each once', () => {
    let w = waiting(setMember(newWorld(), 'orders', { paused: true }))

    expect(actionsOf(w)).toEqual([])
    expect(actionsOf(advance(w, patience - 3 * SECOND))).toEqual([])

    w = advance(w, patience)

    const actions = actionsOf(w)

    expect(kinds(actions)).toEqual(['write', 'write', 'tell'])
    expect(written(actions)).toEqual([
      { from: 'orders', to: 'payments', kind: 'reply', re: 'pa1', text: 'orders is paused; decide without it and state the assumption', auto: true },
      { from: OFFICE, to: MANAGER, kind: 'notice', work: 'W-1', urgent: true, text: 'orders is paused: order #m1 (W-1) has not reached it' },
    ])
    expect(actions[2]).toEqual({ do: 'tell', key: 'stuck:m1', text: 'orders is paused: order #m1 (W-1) waits' })

    // Each once: the reply closed the ask, the key remembers the order.
    w = settle(w)
    expect(autos(w)).toHaveLength(1)
    expect(notices(w)).toHaveLength(1)
    expect(w.boss).toEqual(['orders is paused: order #m1 (W-1) waits'])
    expect(w.host.told).toEqual(['stuck:m1'])
    expect(w.turns).toEqual([['o2']])
    expect(w.runs.map(run => [run.seat, run.batch])).toEqual([['payments', ['o1']]])
    // The ask is gone from the paused seat's queue; the order still waits for it.
    expect(pendingIds(w, 'orders')).toEqual(['m1'])
    expect(openIds(w)).toEqual(['m1'])

    w = settle(advance(w, 5 * HOUR))
    expect(autos(w)).toHaveLength(1)
    expect(notices(w)).toHaveLength(1)
    expect(w.boss).toHaveLength(1)

    // Resumed: the order runs at last.
    w = settle(setMember(w, 'orders', { paused: false }), { orders: reports('done') })
    expect(openIds(w)).toEqual([])
  })

  test('held seat: the reason is "in error"', () => {
    const w = advance(waiting(tweak(newWorld(), d => void ((d.host.seats.orders as { hold?: string }).hold = 'no mod'))), patience)
    const actions = actionsOf(w)

    expect(written(actions).map(draft => draft.text)).toEqual(['orders is in error; decide without it and state the assumption', 'orders is in error: order #m1 (W-1) has not reached it'])
    expect(told(actions)).toEqual(['stuck:m1'])

    const after = settle(advance(settle(w), 5 * HOUR))

    expect(autos(after)).toHaveLength(1)
    expect(notices(after)).toHaveLength(1)
    expect(after.boss).toHaveLength(1)
  })

  test('seat open elsewhere: the reason is "open in another terminal"', () => {
    const w = advance(waiting(tweak(newWorld(), d => void (d.runtime.elsewhere = ['orders']))), patience)
    const actions = actionsOf(w)

    expect(written(actions).map(draft => draft.text)).toEqual([
      'orders is open in another terminal; decide without it and state the assumption',
      'orders is open in another terminal: order #m1 (W-1) has not reached it',
    ])
    expect(told(actions)).toEqual(['stuck:m1'])

    const after = settle(advance(settle(w), 5 * HOUR))

    expect(autos(after)).toHaveLength(1)
    expect(notices(after)).toHaveLength(1)
    expect(after.boss).toHaveLength(1)
  })

  test('a failed liveness check alone tells nobody a seat is gone', () => {
    const w = waiting(tweak(newWorld(), d => void (d.runtime.elsewhere = undefined)))

    expect(actionsOf(advance(w, 5 * HOUR))).toEqual([])
  })

  test('a seat that is able is never undeliverable, however old its mail', () => {
    // No slot is free for it: it waits its turn, and nobody is told it cannot be reached.
    const w = advance(waiting(newWorld({ policy: { maxParallel: 0 } })), 5 * HOUR)

    expect(actionsOf(w)).toEqual([])
  })

  test('a seat waiting out a short retry is not undeliverable: old mail is not answered on one failure', () => {
    // The office restarted during a 20 minute run: the run counts as failed, the batch is 20 minutes old.
    let w = waiting(newWorld())

    w = advance(w, 20 * MINUTE)
    w = tweak(w, d => {
      const stats = d.host.seats.orders as { attempts: number; lastError?: string }

      stats.attempts = 1
      stats.lastError = 'the office stopped during its run'
      d.runtime.retryAt.orders = d.now + 30 * SECOND
    })

    expect(actionsOf(w)).toEqual([])
    expect(actionsOf(advance(w, 29 * SECOND))).toEqual([])
    expect(kinds(actionsOf(advance(w, 30 * SECOND)))).toEqual(['run'])
  })

  test('a seat that keeps failing is undeliverable once a wait has lasted askPatienceMs', () => {
    let w = waiting(newWorld())

    w = tweak(w, d => {
      const stats = d.host.seats.orders as { attempts: number; lastError?: string }

      stats.attempts = 3
      stats.lastError = 'overloaded'
      d.runtime.retryAt.orders = d.now + 30 * MINUTE
    })

    expect(actionsOf(advance(w, patience - SECOND))).toEqual([])
    expect(written(actionsOf(advance(w, patience))).map(draft => draft.text)).toEqual([
      'orders is in error; decide without it and state the assumption',
      'orders is in error: order #m1 (W-1) has not reached it',
    ])
  })

  test('mail that waited behind the seat’s own run has not waited on an unreachable seat', () => {
    // orders ran for 20 minutes with other mail, then the boss paused it.
    let w = settle(ask(newWorld(), 'inventory', 'orders'), { orders: slow })

    w = advance(waiting(w), 20 * MINUTE)
    w = setMember(finish(w, { orders: answers }), 'orders', { paused: true })

    expect(pendingIds(w, 'orders')).toEqual(['pa1', 'm1'])
    expect(written(actionsOf(w)).filter(draft => draft.auto === true)).toEqual([])
    expect(told(actionsOf(advance(w, patience - SECOND)))).toEqual([])
    expect(told(actionsOf(advance(w, patience)))).toEqual(['stuck:m1'])
  })

  test('an ask the seat read and never answered is answered for it too: a nudge cannot wake a seat that cannot run', () => {
    let w = settle(ask(newWorld(), 'payments', 'orders'), { orders: slow })

    w = setMember(finish(w, { orders: nothing }), 'orders', { paused: true })
    expect(w.host.ledger.open[0]?.deliveredAt).toBeDefined()
    expect(actionsOf(w)).toEqual([])

    w = advance(w, patience)
    expect(written(actionsOf(w))).toEqual([{ from: 'orders', to: 'payments', kind: 'reply', re: 'pa1', text: 'orders is paused; decide without it and state the assumption', auto: true }])

    w = settle(w)
    expect(nudges(w)).toEqual([])
    expect(openIds(w)).toEqual([])
  })

  test('an undelivered onboarding order of a paused hire is the boss’s alone: a tell, no notice for the manager', () => {
    const w = advance(hire(newWorld({ members: ['orders'] }), 'billing', { paused: true }), patience)
    const actions = actionsOf(w)

    expect(actions).toEqual([{ do: 'tell', key: 'stuck:o1', text: 'billing is paused: order #o1 (onboard) waits' }])
    expect(actionsOf(apply(w, actions))).toEqual([])
  })

  test('mail to a removed seat is answered at once and dropped', () => {
    let w = ask(newWorld({ members: ['orders', 'payments', 'ghost'] }), 'payments', 'ghost')

    w = post(w, MANAGER, { kind: 'tell', to: 'ghost', text: 'welcome' })
    // The boss cut the seat out of crew.json by hand: its queue and the items to it are still there.
    w = tweak(w, d => void (d.crew.members = d.crew.members.filter(member => member.name !== 'ghost')))

    const actions = actionsOf(w)

    expect(actions).toEqual([
      { do: 'write', draft: { from: OFFICE, to: 'payments', kind: 'notice', text: 'ghost was let go; decide without it' } },
      { do: 'drop', seat: 'ghost', ids: ['pa1', 'm1'] },
    ])

    w = apply(w, actions)
    expect(pendingIds(w, 'ghost')).toEqual([])
    expect(pendingIds(w, 'payments')).toEqual(['o1'])
    expect(actionsOf(w)).toEqual([])
  })

  test('an order that reached a removed seat is the manager’s to know, at once', () => {
    let w = order(newWorld({ members: ['orders', 'ghost'] }), 'ghost')

    w = tweak(w, d => void (d.crew.members = d.crew.members.filter(member => member.name !== 'ghost')))
    expect(actionsOf(w)).toEqual([
      { do: 'write', draft: { from: OFFICE, to: MANAGER, kind: 'notice', urgent: true, text: 'ghost was let go: order #m1 (W-1) reached nobody' } },
      { do: 'drop', seat: 'ghost', ids: ['m1'] },
    ])

    w = settle(w)
    expect(w.turns).toEqual([['o1']])
    expect(notices(w)).toHaveLength(1)
  })

  test('a seat that is running is left alone, whatever its state: its run settles first', () => {
    // The boss paused it while it runs (its run is being stopped); its other mail is old.
    let w = settle(ask(newWorld(), 'inventory', 'orders'), { orders: slow })

    w = setMember(advance(waiting(w), 20 * MINUTE), 'orders', { paused: true })
    expect(actionsOf(w)).toEqual([])
  })

  test('an ask from a seat that is gone needs no answer: nothing is written the ledger would refuse', () => {
    // orders read ghost's ask and did not answer; then the boss cut ghost out of crew.json by hand.
    let w = settle(ask(newWorld({ members: ['orders', 'ghost'] }), 'ghost', 'orders'), { orders: slow })

    w = finish(w, { orders: nothing })
    expect(kinds(actionsOf(w))).toEqual(['remind', 'write'])

    w = tweak(w, d => void (d.crew.members = d.crew.members.filter(member => member.name !== 'ghost')))
    expect(actionsOf(w)).toEqual([])
    expect(actionsOf(setMember(advance(w, HOUR), 'orders', { paused: true }))).toEqual([])
  })

  test('an item in a work that is no longer open is not followed up', () => {
    // The order was read and not reported on; the work was closed in crew.json by hand, so the item is still there.
    let w = settle(order(newWorld(), 'orders'), { orders: slow })

    w = finish(w, { orders: nothing })
    expect(kinds(actionsOf(w))).toEqual(['remind', 'write'])

    w = tweak(w, d => void (d.crew.works = d.crew.works.map(one => ({ ...one, closedAt: d.now }))))
    expect(actionsOf(w)).toEqual([])
    // It holds the seat awake no more: a tell waits for the next wake.
    expect(actionsOf(post(w, 'payments', { kind: 'tell', to: 'orders', text: 'the endpoint is /v2/pay now' }))).toEqual([])
  })

  test('an ask of the manager’s to a seat that is gone does not hold its mail for good', () => {
    let w = post(order(newWorld({ members: ['orders', 'ghost'] }), 'orders'), MANAGER, { kind: 'ask', to: 'ghost', work: 'W-1', text: 'can you take refunds?' })

    w = tweak(w, d => {
      d.crew.members = d.crew.members.filter(member => member.name !== 'ghost')
      d.host.pending.ghost = []
    })
    w = settle(w, { orders: reports('done') })

    expect(openIds(w)).toEqual(['m2'])
    expect(w.turns).toEqual([['or1']])
  })

  test('an ask to a seat that is gone holds nothing up: the asker’s own order is still watched', () => {
    let w = order(newWorld({ members: ['orders', 'payments', 'ghost'] }), 'payments')

    w = settle(w, { payments: batch => (has(batch, 'order') ? { sends: [{ kind: 'ask', to: 'ghost', text: 'are you there?' }] } : {}), ghost: slow })
    w = tweak(w, d => {
      d.crew.members = d.crew.members.filter(member => member.name !== 'ghost')
      d.runtime.running = {}
      d.launched = {}
    })
    w = settle(w)

    // Nobody will answer #pa1; payments is told, then reminded of its order, then reported for.
    expect(notices(w).map(env => [env.to, env.text])).toEqual([['payments', 'ghost was let go; decide without it']])
    expect(nudges(w).map(env => env.text)).toEqual(['report on W-1: done, blocked or partial'])
    expect(autos(w).map(env => [env.kind, env.status])).toEqual([['report', 'blocked']])
  })
})

// ---------------------------------------------------------------------------------------------------------------
// Onboarding sync
// ---------------------------------------------------------------------------------------------------------------

describe('plan: onboarding sync (PROTOCOL 6 Onboarding)', () => {
  const onboards: Behaviour = batch => (has(batch, 'order') ? { sends: [{ kind: 'report', status: 'done', text: 'card written' }] } : {})

  test('one notice when onboardPending empties after a hire; it is delivered when the manager is idle', () => {
    let w = hire(newWorld({ members: ['orders'] }), 'billing')

    // While the hire is onboarding: its first run, nothing for the manager.
    expect(actionsOf(w)).toEqual([{ do: 'run', seat: 'billing', batch: w.host.pending.billing, again: false, fresh: true }])

    w = settle(w, { billing: onboards })
    expect(w.host.onboardPending).toEqual([])
    expect(notices(w)).toHaveLength(1)
    expect(notices(w)[0]).toMatchObject({ from: OFFICE, to: MANAGER, kind: 'notice', text: "the team's cards changed (orders, billing): read them with the card tool and update ARCHITECTURE.md" })
    expect(notices(w)[0]?.urgent).toBeUndefined()
    // Nothing else is expected, so the notice starts the one manager turn of this hire.
    expect(w.turns).toEqual([['o2']])
    expect(w.host.archSynced).toBe(w.host.directory)
    expect(w.host.hiredSinceSync).toBe(false)
    expect(actionsOf(advance(w, 3 * HOUR))).toEqual([])
  })

  test('the notice is written together with `synced`, and not while a hire has yet to report', () => {
    let w = hire(newWorld({ members: ['orders'] }), 'billing')

    w = settle(w, { billing: slow })
    expect(kinds(actionsOf(w))).toEqual([])

    w = finish(w, { billing: onboards })
    expect(kinds(actionsOf(w))).toEqual(['write', 'synced'])
  })

  test('a batch of hires: one notice, one manager turn', () => {
    let w = hire(hire(newWorld({ members: ['orders'] }), 'billing'), 'search')

    w = settle(w, { billing: onboards, search: slow })
    expect(notices(w)).toEqual([])

    w = settle(w, { search: onboards })
    expect(notices(w)).toHaveLength(1)
    expect(w.turns).toHaveLength(1)
  })

  test('the manager is busy when the hire reports: the notice is queued and waits for it to be idle', () => {
    let w = settle(hire(newWorld({ members: ['orders'] }), 'billing'), { billing: slow })

    w = tweak(w, d => void (d.runtime.managerBusy = true))
    w = settle(w, { billing: onboards })
    expect(pendingIds(w, MANAGER)).toEqual(['o2'])
    expect(w.turns).toEqual([])

    w = settle(tweak(w, d => void (d.runtime.managerBusy = false)))
    expect(w.turns).toEqual([['o2']])
  })

  test('after a mere card change: no action that starts a manager turn by itself', () => {
    const w = cardChanged(newWorld())

    expect(w.host.directory).not.toBe(w.host.archSynced)
    expect(actionsOf(w)).toEqual([])
    expect(actionsOf(advance(w, 5 * HOUR))).toEqual([])
    expect(settle(w).turns).toEqual([])
  })

  test('after a mere card change the notice rides along with the next delivery', () => {
    let w = cardChanged(order(order(newWorld(), 'orders'), 'payments'))

    // Mail is held but not due: still nothing.
    w = settle(w, { orders: reports('done'), payments: slow })
    expect(pendingIds(w, MANAGER)).toEqual(['or1'])
    expect(notices(w)).toEqual([])

    // The delivery comes due: the notice is written first and the hand-over waits one pass for it.
    w = finish(w, { payments: reports('done') })
    expect(kinds(actionsOf(w))).toEqual(['write', 'synced'])

    w = settle(w)
    expect(w.turns).toEqual([['or1', 'pa1', 'o1']])
    expect(notices(w)).toHaveLength(1)
    expect(w.host.archSynced).toBe(w.host.directory)
    expect(actionsOf(advance(w, 5 * HOUR))).toEqual([])
  })

  test('a hire that never reports does not hold the sync for good: its order is reported for it', () => {
    const w = settle(hire(newWorld({ members: ['orders'] }), 'billing'))

    expect(w.host.onboardPending).toEqual([])
    expect(notices(w).filter(env => env.to === MANAGER)).toHaveLength(1)
  })

  test('a name in onboardPending that is no member holds nothing', () => {
    const w = tweak(cardChanged(newWorld()), d => {
      d.host.onboardPending = ['gone']
      d.host.hiredSinceSync = true
    })

    expect(kinds(actionsOf(w))).toEqual(['write', 'synced'])
  })
})

// ---------------------------------------------------------------------------------------------------------------
// Compaction
// ---------------------------------------------------------------------------------------------------------------

describe('plan: obligation 3, compaction (PROTOCOL 6 Obligations)', () => {
  // orders has just finished an order with a conversation that grew from 10k to 50k; nothing was planned since.
  const grown = (context = 50_000, firstContext = 10_000): World => steps(order(newWorld(), 'orders'), 1, { orders: reports('done', { context, firstContext }) })
  const compactions = (actions: Step[]): string[] => kinds(actions).filter(kind => kind === 'compact' || kind === 'compacted')

  test('once per done order: one compaction run, noted when it starts', () => {
    let w = settle(order(newWorld(), 'orders'), { orders: reports('done', { context: 50_000, firstContext: 10_000 }) })

    expect(w.runs.map(run => [run.seat, run.compact])).toEqual([
      ['orders', false],
      ['orders', true],
    ])
    expect(w.actions.filter(action => action.do === 'compact' || action.do === 'compacted')).toEqual([
      { do: 'compact', seat: 'orders' },
      { do: 'compacted', seat: 'orders' },
    ])
    // As the office settles it: what the conversation weighed at its first request is what is left (nothing was
    // kept), and the baseline is open until the next run sets it.
    expect(w.host.seats.orders).toMatchObject({ doneOrder: 'm1', compactedFor: 'm1', contextTokens: 10_000, baseline: 0 })

    // The conversation grows again without another finished order: no second compaction.
    w = tweak(w, d => void ((d.host.seats.orders as { contextTokens: number }).contextTokens = 90_000))
    expect(actionsOf(w)).toEqual([])
    expect(actionsOf(advance(w, 5 * HOUR))).toEqual([])
  })

  test('a second done order may be compacted again', () => {
    let w = settle(order(newWorld(), 'orders'), { orders: reports('done', { context: 50_000, firstContext: 10_000 }), [COMPACT]: () => ({ context: 12_000 }) })

    // 12,000 kept and the 10,000 of the first request.
    expect(w.host.seats.orders).toMatchObject({ contextTokens: 22_000, baseline: 0 })

    w = settle(order(w, 'orders'), { orders: reports('done', { context: 60_000, firstContext: 22_500 }), [COMPACT]: () => ({ context: 13_000 }) })
    expect(w.runs.map(run => run.compact)).toEqual([false, true, false, true])
    expect(w.host.seats.orders).toMatchObject({ doneOrder: 'm2', compactedFor: 'm2', contextTokens: 35_500, baseline: 0 })
  })

  test('only above baseline + compactAboveTokens', () => {
    expect(grown(40_000, 10_000).host.seats.orders).toMatchObject({ doneOrder: 'm1', contextTokens: 40_000, baseline: 10_000 })
    expect(compactions(actionsOf(grown(40_000, 10_000)))).toEqual([])
    expect(compactions(actionsOf(grown(40_001, 10_000)))).toEqual(['compact', 'compacted'])
    // Growth, not size: a full-profile member starts near 30k.
    expect(compactions(actionsOf(grown(45_000, 29_500)))).toEqual([])
    expect(compactions(actionsOf(grown(59_501, 29_500)))).toEqual(['compact', 'compacted'])
  })

  test('never with an open order', () => {
    let w = order(order(newWorld({ works: ['W-1', 'W-2'] }), 'orders', 'W-1'), 'orders', 'W-2')

    // W-1 done, W-2 partial: an order is still open.
    w = settle(w, {
      orders: batch => ({ context: 50_000, firstContext: 10_000, sends: batch.filter(env => env.kind === 'order').map(env => ({ kind: 'report', work: env.work ?? '', status: env.work === 'W-1' ? 'done' : 'partial', text: 'x' })) }),
    })
    expect(w.host.seats.orders?.doneOrder).toBe('m1')
    expect(w.runs.some(run => run.compact)).toBe(false)
    expect(actionsOf(w)).toEqual([])

    // The last order is done: now.
    w = settle(post(w, 'orders', { kind: 'report', work: 'W-2', status: 'done', text: 'done' }), { [COMPACT]: slow })
    expect(w.actions.slice(-2)).toEqual([
      { do: 'compact', seat: 'orders' },
      { do: 'compacted', seat: 'orders' },
    ])
  })

  test('never with an open ask or escalation of its own', () => {
    let w = settle(order(newWorld(), 'orders'), {
      orders: batch => (has(batch, 'order') ? { context: 50_000, firstContext: 10_000, sends: [{ kind: 'report', status: 'done', text: 'done' }, { kind: 'ask', to: 'payments', text: 'did the webhook arrive?' }] } : {}),
      payments: slow,
    })

    expect(w.host.seats.orders?.doneOrder).toBe('m1')
    expect(openIds(w)).toEqual(['or2'])
    expect(w.runs.some(run => run.compact)).toBe(false)

    // Answered: orders reads the reply, then it is compacted.
    w = settle(w, { payments: answers })
    expect(w.runs.map(run => [run.seat, run.compact])).toEqual([
      ['orders', false],
      ['payments', false],
      ['orders', false],
      ['orders', true],
    ])
  })

  test('never as a result of a compaction run: one that fails is dropped, not tried again, no attempt counted', () => {
    const w = settle(order(newWorld(), 'orders'), { orders: reports('done', { context: 50_000, firstContext: 10_000 }), [COMPACT]: () => ({ ok: false, error: 'overloaded' }) })

    expect(w.runs.map(run => [run.compact, run.ok])).toEqual([
      [false, true],
      [true, false],
    ])
    // Still large, still able, and left alone.
    expect(w.host.seats.orders).toMatchObject({ contextTokens: 50_000, baseline: 10_000, attempts: 0, compactedFor: 'm1' })
    expect(w.runtime.retryAt).toEqual({})
    expect(able(inputOf(w), 'orders')).toBe(true)
    expect(actionsOf(advance(w, 5 * HOUR))).toEqual([])
  })

  test('a compaction run triggers no obligations and no second compaction while it runs', () => {
    const w = settle(order(newWorld(), 'orders'), { orders: reports('done', { context: 50_000, firstContext: 10_000 }), [COMPACT]: slow })

    expect(w.runtime.running.orders).toMatchObject({ compact: true, batch: [] })
    expect(w.host.inflight).toEqual({})
    expect(actionsOf(w)).toEqual([])
  })

  test('not while the member has mail that wakes it, is paused, or no slot is free', () => {
    // The manager has read the report; orders is at rest.
    const ready = tweak(grown(), d => void (d.host.pending.manager = []))

    expect(kinds(actionsOf(ready))).toEqual(['compact', 'compacted'])
    expect(kinds(actionsOf(ask(ready, 'payments', 'orders')))).toEqual(['run'])
    expect(kinds(actionsOf(setMember(ready, 'orders', { paused: true })))).toEqual([])
    expect(kinds(actionsOf(tweak(ready, d => void ((d.host.seats.orders as { hold?: string }).hold = 'no mod'))))).toEqual([])
    expect(kinds(actionsOf(tweak(ready, d => void (d.runtime.elsewhere = ['orders']))))).toEqual([])
    expect(kinds(actionsOf(tweak(ready, d => void (d.runtime.elsewhere = undefined))))).toEqual([])
    expect(kinds(actionsOf(tweak(ready, d => void (d.crew.policy.maxParallel = 0))))).toEqual([])

    // A tell that waits for the next wake does not stand in the way.
    expect(kinds(actionsOf(post(ready, 'payments', { kind: 'tell', to: 'orders', text: 'the endpoint is /v2/pay now' })))).toEqual(['compact', 'compacted'])

    // A compaction takes a slot: with one slot and mail for someone else, the mail wins.
    const tight = ask(tweak(ready, d => void (d.crew.policy.maxParallel = 1)), 'inventory', 'payments')

    expect(kinds(actionsOf(tight))).toEqual(['run'])

    // And a seat about to be nudged is not compacted in the same pass.
    const owing = tweak(ask(ready, 'payments', 'orders'), d => {
      const item = d.host.ledger.open.find(one => one.id === 'pa1')

      if (item !== undefined) item.deliveredAt = d.now
      d.host.pending.orders = []
    })

    expect(kinds(actionsOf(owing))).toEqual(['remind', 'write'])
  })

  test('a member that never finished an order is not compacted, however large', () => {
    const w = tweak(newWorld(), d => {
      const stats = d.host.seats.orders as { contextTokens: number; baseline: number }

      stats.contextTokens = 150_000
      stats.baseline = 10_000
    })

    expect(actionsOf(w)).toEqual([])
  })
})

// ---------------------------------------------------------------------------------------------------------------
// The contract of plan itself
// ---------------------------------------------------------------------------------------------------------------

describe('plan: a pure function whose actions remove their own preconditions', () => {
  // Everything at once: stale mail, a run, a compaction, a nudge, a boss tell, an urgent hand-over.
  function busy(): World {
    let w = newWorld({ members: ['orders', 'payments', 'inventory'], policy: { maxParallel: 2 } })

    // payments: finished an order and grew; a stale ask sits in its queue.
    w = settle(order(w, 'payments'), { payments: reports('done', { context: 50_000, firstContext: 10_000 }), [COMPACT]: slow, [MANAGER]: slow })
    w = tweak(w, d => {
      d.runtime.running = {}
      d.launched = {}
      d.runtime.submitting = []
      d.handing = []
      d.host.pending.manager = []
      ;(d.host.seats.payments as { compactedFor?: string }).compactedFor = undefined
    })
    w = ask(w, 'inventory', 'payments')
    w = post(w, OFFICE, { from: 'payments', kind: 'reply', to: 'inventory', re: 'in1', text: 'x', auto: true })
    w = tweak(w, d => void (d.host.pending.inventory = []))
    // inventory: read an ask from the manager and did not answer.
    w = post(w, MANAGER, { kind: 'ask', to: 'inventory', text: 'what do you own?' })
    w = tweak(w, d => {
      const item = d.host.ledger.open.find(one => one.to === 'inventory')

      if (item !== undefined) item.deliveredAt = d.now
      d.host.pending.inventory = []
    })
    // billing: a paused hire whose onboarding order has waited too long.
    w = advance(hire(w, 'billing', { paused: true }), 16 * MINUTE)
    // orders: an order to run. The manager: an urgent notice.
    w = order(w, 'orders')
    w = post(w, OFFICE, { kind: 'notice', to: MANAGER, text: 'billing cannot run: no mod', urgent: true })

    return w
  }

  test('planning twice without applying gives the same actions, and the input is not changed', () => {
    const w = busy()
    const before = JSON.stringify(inputOf(w))
    const once = plan(inputOf(w))
    const twice = plan(inputOf(w))

    expect(once).toEqual(twice)
    expect(JSON.stringify(inputOf(w))).toBe(before)
    expect(kinds(once)).toEqual(['drop', 'run', 'manager', 'remind', 'write', 'tell', 'compact', 'compacted'])
  })

  test('the actions come in the documented order: stale mail, runs, manager delivery, obligations, undeliverable, sync, compaction', () => {
    const actions = plan(inputOf(busy()))

    expect(actions[0]).toEqual({ do: 'drop', seat: 'payments', ids: ['in1'] })
    expect(runsIn(actions).map(run => run.seat)).toEqual(['orders'])
    expect(handed(actions)).toHaveLength(1)
    expect(actions[3]).toEqual({ do: 'remind', ids: ['m2'] })
    expect(written(actions).map(draft => [draft.kind, draft.to])).toEqual([['nudge', 'inventory']])
    expect(told(actions)).toEqual(['stuck:o2'])
    expect(actions.slice(-2)).toEqual([
      { do: 'compact', seat: 'payments' },
      { do: 'compacted', seat: 'payments' },
    ])
  })

  test('after applying them all a second plan() on the unchanged world gives none', () => {
    const w = busy()
    const applied = apply(w, plan(inputOf(w)))

    expect(plan(inputOf(applied))).toEqual([])
    // And again, and later, as long as nothing in the world moves but the clock of this pass.
    expect(plan(inputOf(applied))).toEqual([])
  })

  test('no applied action ever comes back, on any step of a long scenario (the world checks every step)', () => {
    // step() throws when an applied action is planned again, when two plans of one input differ, or when plan changes
    // its (frozen) input. Run a scenario that touches every kind of action through it.
    let w = busy()
    let steps = 0

    for (;;) {
      const next = step(w, { orders: reports('done'), payments: answers })

      steps += 1
      w = next.world

      if ((next.actions.length === 0 && Object.keys(w.launched).length === 0) || steps > 40) break
    }

    expect(steps).toBeLessThan(40)
    expect(new Set(w.actions.map(action => action.do))).toEqual(new Set(['drop', 'run', 'manager', 'remind', 'write', 'tell', 'compact', 'compacted']))
    expect(plan(inputOf(w))).toEqual([])
  })

  test('a boss tell is planned once: its key in `told` is its precondition', () => {
    const w = advance(hire(newWorld({ members: ['orders'] }), 'billing', { paused: true }), 16 * MINUTE)
    const next = step(w)

    expect(next.actions).toEqual([{ do: 'tell', key: 'stuck:o1', text: 'billing is paused: order #o1 (onboard) waits' }])
    expect(next.world.host.told).toEqual(['stuck:o1'])
    expect(plan(inputOf(next.world))).toEqual([])
    // Without the key it would be planned again: that is what applying it removes.
    expect(plan(inputOf(tweak(next.world, d => void (d.host.told = [])))).map(action => action.do)).toEqual(['tell'])
  })

  test('`synced` is planned once: a second pass before the notice was read writes no second notice', () => {
    const onboarded = steps(hire(newWorld({ members: ['orders'] }), 'billing'), 1, { billing: () => ({ sends: [{ kind: 'report', status: 'done', text: 'card written' }] }) })
    const actions = plan(inputOf(onboarded))

    expect(kinds(actions)).toEqual(['write', 'synced'])
    expect(kinds(plan(inputOf(apply(onboarded, actions))))).toEqual(['manager'])
  })
})

// ---------------------------------------------------------------------------------------------------------------
// The lenses of the attack on the spec: loops, liveness, cost. Each finding is a scenario that must come out
// right; the ones above are named where they are tested, the rest are here.
// ---------------------------------------------------------------------------------------------------------------

describe('08 loops', () => {
  test('order/report cycle: an order that is replaced starts with a clean reminded flag, and is nudged once itself', () => {
    let w = settle(order(newWorld(), 'orders'))

    expect(nudges(w)).toHaveLength(1)

    // The manager orders again in the same work: the item is replaced.
    w = settle(order(w, 'orders'))
    expect(nudges(w)).toHaveLength(2)
    expect(autos(w).map(env => env.re)).toEqual(['m1', 'm2'])
    expect(w.host.ledger.open.map(item => [item.id, item.state])).toEqual([['m2', 'blocked']])
    expect(actionsOf(advance(w, 5 * HOUR))).toEqual([])
  })

  test('partial report: no nudge, no false blocked report, no urgent manager turn', () => {
    const w = settle(order(newWorld(), 'orders'), { orders: reports('partial') })

    expect(w.runs).toHaveLength(1)
    expect(w.sent.filter(env => env.from === OFFICE || env.auto === true)).toEqual([])
  })

  test('budgets count wakes: every nudge and auto envelope is in its scope’s total', () => {
    const w = settle(order(newWorld(), 'orders'))

    // The order, the nudge, the auto report.
    expect(w.host.ledger.scopes['W-1']?.total).toBe(3)
  })

  test('a compaction run cannot re-fire on itself even when the context does not shrink', () => {
    const w = settle(order(newWorld(), 'orders'), { orders: reports('done', { context: 50_000, firstContext: 10_000 }), [COMPACT]: () => ({ context: 50_000 }) })

    expect(w.runs.filter(run => run.compact)).toHaveLength(1)
    expect(actionsOf(w)).toEqual([])
  })

  test('a tell after a reply does not buy a run: it waits for the next wake', () => {
    // orders asked, payments answered, orders says thanks.
    let w = ask(newWorld(), 'orders', 'payments')

    w = settle(w, { payments: answers, orders: batch => (has(batch, 'reply') ? { sends: [{ kind: 'tell', to: 'payments', text: 'thanks' }] } : {}) })
    expect(w.runs.map(run => run.seat)).toEqual(['payments', 'orders'])
    expect(pendingIds(w, 'payments')).toEqual(['or2'])
    expect(actionsOf(w)).toEqual([])
  })

  test('everything one run sends to a seat arrives as one batch', () => {
    let w = order(newWorld(), 'orders')

    w = settle(w, {
      orders: batch => (has(batch, 'order') ? { sends: [{ kind: 'ask', to: 'payments', text: 'which currency?' }, { kind: 'tell', to: 'payments', text: 'I now emit order.paid' }, { kind: 'ask', to: 'payments', text: 'do you retry webhooks?' }] } : {}),
      payments: slow,
    })

    expect(w.launched.payments?.batch.map(env => env.id)).toEqual(['or1', 'or2', 'or3'])
    expect(w.runs.filter(run => run.seat === 'payments')).toEqual([])
  })

  test('a blocked report and an escalation from one run cost one manager turn', () => {
    const w = settle(order(newWorld(), 'orders'), {
      orders: batch => (has(batch, 'order') ? { sends: [{ kind: 'report', status: 'blocked', text: 'no test database' }, { kind: 'escalate', category: 'blocked', text: 'who can give me a database?' }] } : {}),
    })

    expect(w.turns).toEqual([['or1', 'or2']])
  })
})

describe('08 liveness', () => {
  test('an ask to a seat that cannot run closes, and does not take the asker’s order with it', () => {
    let w = setMember(order(newWorld(), 'payments'), 'orders', { paused: true })

    w = settle(w, { payments: batch => (has(batch, 'order') ? { sends: [{ kind: 'ask', to: 'orders', text: 'which currency?' }] } : has(batch, 'reply') ? { sends: [{ kind: 'report', status: 'done', text: 'done, assumed EUR' }] } : {}) })
    expect(openIds(w)).toEqual(['m1', 'pa1'])
    // payments is not nudged about its order while it waits.
    expect(nudges(w)).toEqual([])

    w = settle(advance(w, 15 * MINUTE), { payments: batch => (has(batch, 'reply') ? { sends: [{ kind: 'report', status: 'done', text: 'done, assumed EUR' }] } : {}) })
    expect(autos(w).map(env => env.text)).toEqual(['orders is paused; decide without it and state the assumption'])
    expect(openIds(w)).toEqual([])
    expect(w.turns).toEqual([['pa2']])
  })

  test('a transient failure does not hold a member: it goes again by itself, with no boss action', () => {
    let failures = 0
    const flaky: Behaviour = (batch, world, seat) => {
      if (failures < 2) {
        failures += 1

        return { ok: false, error: 'overloaded' }
      }

      return reports('done')(batch, world, seat)
    }
    let w = settle(order(newWorld(), 'orders'), { orders: flaky })

    w = settle(advance(w, 30 * SECOND), { orders: flaky })
    w = settle(advance(w, 5 * MINUTE), { orders: flaky })

    expect(w.runs.map(run => run.ok)).toEqual([false, false, true])
    expect(w.host.seats.orders?.hold).toBeUndefined()
    expect(openIds(w)).toEqual([])
  })

  test('the blocked mark is cleared by later mail in that work, so a member that stops silently twice is caught twice', () => {
    let w = settle(order(newWorld(), 'orders'))

    expect(autos(w)).toHaveLength(1)

    // The manager's reaction to "stopped without reporting" is a tell.
    w = settle(post(w, MANAGER, { kind: 'tell', to: 'orders', work: 'W-1', text: 'are you there? use the staging database' }))
    expect(nudges(w)).toHaveLength(2)
    expect(autos(w)).toHaveLength(2)
  })

  test('a first envelope larger than maxBatchChars is run alone, once: no empty batch, no blocked queue', () => {
    let w = order(newWorld(), 'orders', 'W-1', { text: 'x'.repeat(8000), attach: ['work/W-1/a.md', 'work/W-1/b.md', 'work/W-1/c.md'] })

    w = ask(w, 'payments', 'orders')
    w = settle(w, { orders: batch => (has(batch, 'order') ? reports('done')(batch, w, 'orders') : answers(batch, w, 'orders')) })

    expect(w.runs.filter(run => run.seat === 'orders').map(run => run.batch)).toEqual([['m1'], ['pa1']])
    expect(w.runs.every(run => run.compact || run.batch.length > 0)).toBe(true)
    expect(openIds(w)).toEqual([])
  })

  test('a report on a replaced order does not close the replacing one: it is run, watched and reported on its own', () => {
    // orders is at work on m1 when m2 replaces it. The model names no order: its send tool knows the run read m1.
    let w = order(newWorld(), 'orders')

    w = apply(w, actionsOf(w))
    w = order(w, 'orders')
    w = finish(w, { orders: () => ({ sends: [{ kind: 'report', status: 'done', text: 'done (the old task)' }] }) })

    expect(last(w, { kind: 'report', from: 'orders' })).toMatchObject({ re: 'm1', work: 'W-1' })

    expect(openIds(w)).toEqual(['m2'])
    // The stale report is held: the open order has yet to report.
    expect(handed(actionsOf(w))).toEqual([])
    expect(runsIn(actionsOf(w))).toEqual([{ seat: 'orders', batch: ['m2'] }])

    w = settle(w, { orders: reports('done') })
    expect(openIds(w)).toEqual([])
    expect(w.turns).toEqual([['or1', 'or2']])
  })

  test('urgent mail is not lost behind a busy manager: it is handed over when the turn ends', () => {
    let w = tweak(order(newWorld(), 'orders'), d => void (d.runtime.managerBusy = true))

    w = settle(w, { orders: reports('blocked') })
    expect(w.turns).toEqual([])
    expect(pendingIds(w, MANAGER)).toEqual(['or1'])

    w = settle(tweak(w, d => void (d.runtime.managerBusy = false)))
    expect(w.turns).toEqual([['or1']])
  })
})

describe('08 cost', () => {
  test('N reports = 1 manager turn, even when the orders take longer than the hold', () => {
    const names = ['alpha', 'bravo', 'charlie']
    let w = newWorld({ members: names })

    for (const name of names) w = order(w, name)

    w = settle(w, { alpha: reports('done'), bravo: slow, charlie: slow })
    w = settle(advance(w, 12 * MINUTE), { bravo: reports('done'), charlie: slow })
    w = settle(advance(w, 12 * MINUTE), { charlie: reports('done') })

    expect(w.turns).toEqual([['al1', 'br1', 'ch1']])
  })

  test('hiring starts one manager turn per batch of hires, and the onboarding reports never reach the manager', () => {
    const onboards: Behaviour = batch => (has(batch, 'order') ? { sends: [{ kind: 'report', status: 'done', text: 'card written' }] } : {})
    const w = settle(hire(hire(hire(newWorld({ members: [] }), 'orders'), 'payments'), 'inventory'), { orders: onboards, payments: onboards, inventory: onboards })

    expect(w.turns).toHaveLength(1)
    expect(w.turns[0]).toHaveLength(1)
    expect(w.sent.filter(env => env.kind === 'report').map(env => env.work)).toEqual([ONBOARD, ONBOARD, ONBOARD])
  })

  test('nobody idles: a world at rest plans nothing, however much time passes', () => {
    let w = settle(order(order(newWorld(), 'orders'), 'payments'), { orders: reports('done'), payments: reports('done') })

    expect(openIds(w)).toEqual([])

    for (const wait of [MINUTE, 16 * MINUTE, 5 * HOUR, 30 * HOUR]) {
      w = advance(w, wait)
      expect(actionsOf(w)).toEqual([])
    }
  })

  test('compaction never fires while the member is still needed for an open order', () => {
    // An older order parked on an ask; a newer one finished.
    let w = order(newWorld({ works: ['W-1', 'W-2'] }), 'orders', 'W-1')

    w = settle(w, { orders: batch => (has(batch, 'order') ? { firstContext: 10_000, context: 30_000, sends: [{ kind: 'ask', to: 'payments', text: 'which currency?' }] } : {}), payments: slow })
    w = settle(order(w, 'orders', 'W-2'), { orders: batch => (has(batch, 'order') ? { context: 80_000, sends: [{ kind: 'report', work: 'W-2', status: 'done', text: 'done' }] } : {}), payments: slow })

    expect(w.host.seats.orders).toMatchObject({ doneOrder: 'm2', contextTokens: 80_000, baseline: 10_000 })
    expect(openIds(w)).toEqual(['m1', 'or1'])
    expect(w.runs.some(run => run.compact)).toBe(false)
    expect(actionsOf(advance(w, HOUR)).filter(action => action.do === 'compact')).toEqual([])
  })
})

// ---------------------------------------------------------------------------------------------------------------
// Submanagers (PROTOCOL 21)
// ---------------------------------------------------------------------------------------------------------------

/** billing leads orders and payments; inventory stands under the manager. The manager gave billing W-1. */
const module = (more: Parameters<typeof newWorld>[0] = {}): World => newWorld({ modules: { billing: ['orders', 'payments'] }, ...more })
const from = (world: World, giver: string, to: string, work = 'W-1'): World => post(world, giver, { kind: 'order', to, work, text: `${giver} to ${to}` })
/** A submanager that splits its order between its two members and says no more. */
const splits: Behaviour = batch => (has(batch, 'order') ? { sends: ['orders', 'payments'].map(to => ({ kind: 'order', to, work: 'W-1', text: 'your part' })) } : {})
const passes = (actions: Step[]): { seat: string; ids: string[] }[] => actions.flatMap(action => (action.do === 'pass' ? [{ seat: action.seat, ids: action.ids }] : []))
/** billing has read its order and given both members theirs, which they have read and work on. */
const split = (more: Parameters<typeof newWorld>[0] = {}): World => {
  const w = steps(from(module(more), MANAGER, 'billing'), 2, { billing: splits, orders: slow, payments: slow })

  if (Object.keys(w.runtime.running).sort().join() !== 'orders,payments') throw new Error('both members should be at work')

  return w
}
const saysNow = (world: World, status: 'done' | 'blocked' | 'partial'): Did => (world.host.ledger.open.length > 0 ? { sends: [{ kind: 'report', status, work: 'W-1', text: status }] } : {})
const says =
  (status: 'done' | 'blocked' | 'partial'): Behaviour =>
  (_batch, world) =>
    saysNow(world, status)

describe('plan: a submanager is woken once for all reports', () => {
  test('the first of two reports does not wake it; the second does, and it reads both in one run', () => {
    let w = finish(split(), { orders: says('done'), payments: slow })

    expect(pendingIds(w, 'billing')).toHaveLength(1)
    expect(runsIn(actionsOf(w))).toEqual([])
    expect(actionsOf(advance(w, 3 * HOUR))).toEqual([])

    w = finish(w, { payments: says('done') })
    expect(runsIn(actionsOf(w))).toEqual([{ seat: 'billing', batch: pendingIds(w, 'billing') }])
    expect(pendingIds(w, 'billing')).toHaveLength(2)
  })

  test('from the manager\'s order to its report: billing runs twice, the manager has one turn', () => {
    const w = settle(from(module(), MANAGER, 'billing'), { billing: (batch, world, seat) => (has(batch, 'order') ? splits(batch, world, seat) : saysNow(world, 'done')), orders: says('done'), payments: says('done') })

    expect(w.refused).toEqual([])
    expect(runsOf(w, 'billing')).toBe(2)
    expect(w.turns).toHaveLength(1)
    expect(openIds(w)).toEqual([])
    expect(nudges(w)).toEqual([])
    expect(w.sent.filter(env => env.kind === 'report').map(env => [env.from, env.to])).toEqual([['orders', 'billing'], ['payments', 'billing'], ['billing', MANAGER]])
  })

  test('a report that is written but has not left its sender\'s run holds it: the others are not read a moment before', () => {
    let w = finish(split(), { orders: says('done'), payments: slow })

    w = tweak(w, draft => {
      const order = draft.host.ledger.open.find(item => item.to === 'payments')

      if (order === undefined) throw new Error('no order')

      // The report of payments is in the books; its run goes on.
      order.state = 'partial'
      draft.host.outgoing.payments = [{ id: 'pa9', n: 9, ts: draft.now, from: 'payments', to: 'billing', kind: 'report', work: 'W-1', re: order.id, status: 'partial', text: 'half' }]
    })

    expect(runsIn(actionsOf(w))).toEqual([])
  })

  test('a member that cannot say anything holds nobody up: paused, at its limit, in an error; one whose run has begun still does', () => {
    const reported = finish(split(), { orders: says('done'), payments: nothing })

    // payments ended without a word and can still be asked: billing waits.
    expect(runsIn(actionsOf(reported)).map(run => run.seat)).not.toContain('billing')
    expect(runsIn(actionsOf(setMember(reported, 'payments', { paused: true }))).map(run => run.seat)).toEqual(['billing'])
    expect(
      runsIn(
        actionsOf(
          tweak(reported, draft => {
            draft.host.seats.payments = { ...(draft.host.seats.payments as (typeof draft.host.seats)[string]), hold: 'no mod' }
          }),
        ),
      ).map(run => run.seat),
    ).toEqual(['billing'])

    // Paused in the middle of its run: it goes on to its end, and may still report.
    const running = setMember(finish(split(), { orders: says('done'), payments: slow }), 'payments', { paused: true })

    expect(runsIn(actionsOf(running))).toEqual([])
  })

  test('a partial report that is ten minutes old is read without the others; a done one waits as long as it takes', () => {
    const partial = finish(split(), { orders: says('partial'), payments: slow })
    const written = partial.sent.find(env => env.kind === 'report')?.ts ?? 0
    const at = (ms: number): World => ({ ...partial, now: written + ms })

    expect(runsIn(actionsOf(at(10 * MINUTE - 1)))).toEqual([])
    expect(runsIn(actionsOf(at(10 * MINUTE)))).toHaveLength(1)
  })

  test('anything else wakes it at once, and what it held goes along: a blocked report, a question, an ask, an urgent notice', () => {
    const held = finish(split(), { orders: says('done'), payments: slow })
    const wakesOn = (world: World): string[][] => runsIn(actionsOf(world)).filter(run => run.seat === 'billing').map(run => run.batch)

    expect(wakesOn(finish(split(), { orders: says('blocked'), payments: slow }))).toHaveLength(1)

    for (const send of [
      { from: 'inventory', kind: 'ask' as const, to: 'billing', text: 'which currency?' },
      { from: 'orders', kind: 'escalate' as const, category: 'scope' as const, text: 'which one?' },
      { from: 'orders', kind: 'escalate' as const, category: 'scope' as const, force: true, text: 'which other one?' },
      { from: OFFICE, kind: 'notice' as const, to: 'billing', urgent: true, text: 'payments is paused' },
    ]) {
      const w = post(held, send.from, send)

      expect(wakesOn(w)).toEqual([pendingIds(w, 'billing')])
      expect(pendingIds(w, 'billing')).toHaveLength(2)
    }
  })

  test('a tell wakes it as it wakes any member with an order it has read', () => {
    const w = post(finish(split(), { orders: slow, payments: slow }), 'inventory', { kind: 'tell', to: 'billing', text: 'stock is live' })

    expect(runsIn(actionsOf(w)).map(run => run.seat)).toEqual(['billing'])
  })

  test('it waits for what is still open in the works of the held reports alone, an answer to its own question included', () => {
    let w = from(from(split({ works: ['W-1', 'W-2'] }), MANAGER, 'billing', 'W-2'), 'billing', 'inventory', 'W-2')

    // The order of W-2 is loud; once billing has read it, W-2 is nobody's to wait for here.
    w = finish(apply(finish(w, { orders: says('done'), payments: says('done') }), []), {})
    w = tweak(w, draft => {
      draft.host.pending.billing = (draft.host.pending.billing ?? []).filter(env => env.kind === 'report')
    })
    expect(runsIn(actionsOf(w)).map(run => run.seat)).toContain('billing')

    const asking = tweak(w, draft => {
      draft.host.ledger.open.push({ id: 'bi9', kind: 'ask', from: 'billing', to: 'payments', work: 'W-1', scope: 'W-1', ts: draft.now, first: '', reminded: false })
    })

    expect(runsIn(actionsOf(asking)).map(run => run.seat)).not.toContain('billing')
    expect(runsIn(actionsOf(setMember(asking, 'payments', { paused: true }))).map(run => run.seat)).toContain('billing')
  })

  test('a long line of reports is one batch: they are outside maxBatch, and a done one counts with what is read of it', () => {
    const report = (n: number, text: string, status: 'done' | 'partial' = 'done'): Envelope => ({ id: `x${n}`, n, ts: n, from: 'orders', to: 'billing', kind: 'report', work: 'W-1', status, re: 'bi1', text })
    const policy = newWorld().crew.policy
    const ledger = newWorld().host.ledger

    expect(batchFor(Array.from({ length: 14 }, (_unused, n) => report(n, 'r'.repeat(4000))), ledger, policy)).toHaveLength(14)
    // Nor do they take the room of what else is there.
    expect(batchFor([...Array.from({ length: 12 }, (_unused, n) => report(n, 'built')), { ...report(20, 'which?'), kind: 'tell' }], ledger, policy)).toHaveLength(13)
    // A partial one is read whole: 6 of 4,000 characters fill the 24,000.
    expect(batchFor(Array.from({ length: 14 }, (_unused, n) => report(n, 'r'.repeat(4000), 'partial')), ledger, policy)).toHaveLength(6)
    expect(frameSize(report(1, 'r'.repeat(4000)), policy)).toBe(600)
    expect(frameSize({ ...report(1, 'text'), kind: 'order', said: 'x'.repeat(50) }, policy)).toBe(54)
  })
})

describe('plan: what a submanager owes', () => {
  test('it is not asked for its report while somebody who works for it can still speak: at rest, or waiting a day for the manager', () => {
    // payments reported and orders waits for the manager's answer to its own question.
    let w = finish(split(), { orders: () => ({ sends: [{ kind: 'escalate', category: 'scope', text: 'which one?' }] }), payments: says('done') })

    w = settle(w, { billing: batch => (has(batch, 'escalate') ? { sends: [{ kind: 'escalate', category: 'scope', text: 'which one, for orders?' }] } : {}) })
    expect(nudges(w)).toEqual([])
    expect(actionsOf(advance(w, 24 * HOUR))).toEqual([])
  })

  test('its member works on without a word: the member is asked, not billing', () => {
    const w = settle(from(module(), MANAGER, 'billing'), { billing: splits, payments: says('done') })
    const billing = nudges(w).filter(env => env.to === 'billing')

    expect(nudges(w)[0]?.to).toBe('orders')
    // The office said `blocked` for orders, and that woke billing. Only then is billing asked for its own word.
    expect(autos(w)[0]).toMatchObject({ from: 'orders', to: 'billing', kind: 'report', status: 'blocked', text: 'stopped without reporting' })
    expect(billing).toHaveLength(1)

    // It is written to the giver: the office's own lookup when it takes the line in is not what gets it there.
    const step1 = w.actions.find(action => action.do === 'write' && action.draft.auto === true)

    expect(step1).toMatchObject({ draft: { from: 'orders', to: 'billing' } })
    expect((billing[0]?.ts ?? 0) > (autos(w)[0]?.ts ?? Infinity)).toBe(true)
    expect(autos(w)[1]).toMatchObject({ from: 'billing', to: MANAGER, status: 'blocked' })
  })

  test('when its member is paused it is reminded, and can say so', () => {
    const w = setMember(finish(split(), { orders: says('done'), payments: nothing }), 'payments', { paused: true })
    const after = settle(w, { billing: (batch, world) => (has(batch, 'nudge') ? saysNow(world, 'partial') : {}) })

    // It is told why: nobody else says that payments is paused, and its `done` would be refused.
    expect(nudges(after).map(env => [env.to, env.text])).toEqual([['billing', 'report on W-1: blocked or partial, since payments is paused']])
    expect(autos(after)).toEqual([])
    expect(after.sent.filter(env => env.from === 'billing' && env.kind === 'report').map(env => [env.to, env.status])).toEqual([[MANAGER, 'partial']])
  })

  test('a member whose run was cut off goes on by itself in a moment: billing is not asked meanwhile, and reads no report without it; after the third failure it is', () => {
    const failed = (attempts: number, orders: Behaviour): World =>
      tweak(finish(split(), { orders, payments: nothing }), draft => {
        draft.runtime.retryAt.payments = draft.now + MINUTE
        draft.host.seats.payments = { ...(draft.host.seats.payments as (typeof draft.host.seats)[string]), attempts }
      })
    const asked = (world: World): string[] => written(actionsOf(world)).filter(draft => draft.to === 'billing').map(draft => draft.text)
    const quiet = (world: World): World => tweak(world, draft => void (draft.host.ledger.open = draft.host.ledger.open.filter(item => item.to !== 'orders')))

    // An office that ended and starts again finds the runs it had at work, and counts each as failed once.
    for (const attempts of [1, 2]) expect(asked(quiet(failed(attempts, nothing)))).toEqual([])
    expect(asked(quiet(failed(3, nothing)))).toEqual(['report on W-1: blocked or partial, since payments is in error'])
    expect(runsIn(actionsOf(failed(1, says('done')))).map(run => run.seat)).toEqual([])
    expect(runsIn(actionsOf(failed(3, says('done')))).map(run => run.seat)).toEqual(['billing'])
  })

  test('a member that said `blocked` or `partial` does not keep it from being asked', () => {
    const w = settle(split(), { orders: says('done'), payments: says('partial') })

    expect(nudges(w).filter(env => env.to === 'billing')).toHaveLength(1)
  })

  test('a question it read and forgot: one reminder, then it goes to the manager, once', () => {
    const asking = post(module(), 'orders', { kind: 'escalate', category: 'scope', text: 'which currency?' })
    const w = settle(asking)

    expect(asking.sent[0]?.to).toBe('billing')
    expect(nudges(w).map(env => [env.to, env.text])).toEqual([['billing', unanswered(['or1', 'orders'])]])
    expect(passes(w.actions)).toEqual([{ seat: 'billing', ids: ['or1'] }])
    // The manager reads it with the name of the one that did not answer, at once, and it is the manager's to answer.
    expect(w.turns).toEqual([['or1']])
    expect(w.host.ledger.open).toMatchObject([{ id: 'or1', to: MANAGER, reminded: false }])
    expect(autos(w)).toEqual([])
    expect(actionsOf(advance(w, 24 * HOUR))).toEqual([])
  })

  test('a question it answers is over; one it passed up itself is left alone until the answer has come', () => {
    const asking = post(module(), 'orders', { kind: 'escalate', category: 'scope', text: 'which currency?' })
    const answered = settle(asking, { billing: batch => ({ sends: batch.filter(env => env.kind === 'escalate').map(env => ({ kind: 'reply', re: env.id, text: 'euro' })) }) })

    expect(openIds(answered)).toEqual([])
    expect(passes(answered.actions)).toEqual([])

    const up = settle(asking, { billing: batch => (has(batch, 'escalate') ? { sends: [{ kind: 'escalate', category: 'scope', text: 'which currency, for orders?' }] } : {}) })

    expect(nudges(up)).toEqual([])
    expect(openIds(up)).toEqual(['or1', 'bi1'])
    expect(actionsOf(advance(up, 24 * HOUR))).toEqual([])

    // The manager answers billing, and billing forgets to tell orders.
    const forgot = settle(post(up, MANAGER, { kind: 'reply', re: 'bi1', text: 'euro' }))

    expect(nudges(forgot)).toHaveLength(1)
    expect(passes(forgot.actions)).toEqual([{ seat: 'billing', ids: ['or1'] }])
  })

  test('questions the manager was asked are followed up by nobody: the boss sees those', () => {
    const w = settle(post(module(), 'inventory', { kind: 'escalate', category: 'scope', text: 'which?' }))

    expect(nudges(w)).toEqual([])
    expect(passes(advance(w, 24 * HOUR).actions)).toEqual([])
    expect(actionsOf(advance(w, 24 * HOUR))).toEqual([])
  })

  test('behind a submanager that cannot run a question waits a quarter of an hour, read or not, then the manager has it', () => {
    const asked = setMember(post(module(), 'orders', { kind: 'escalate', category: 'scope', text: 'which?' }), 'billing', { paused: true })

    expect(actionsOf(advance(asked, 15 * MINUTE - 2 * SECOND))).toEqual([])
    expect(passes(actionsOf(advance(asked, 15 * MINUTE)))).toEqual([{ seat: 'billing', ids: ['or1'] }])
    expect(settle(advance(asked, 15 * MINUTE)).turns).toEqual([['or1']])

    const read = tweak(asked, draft => {
      draft.host.pending.billing = []
      ;(draft.host.ledger.open[0] as OpenItem).deliveredAt = draft.now
    })

    expect(passes(actionsOf(advance(read, 15 * MINUTE - SECOND)))).toEqual([])
    expect(passes(actionsOf(advance(read, 15 * MINUTE)))).toEqual([{ seat: 'billing', ids: ['or1'] }])

    // The boss talks to billing in its window: the same.
    const window = tweak(asked, draft => {
      ;(draft.crew.members.find(member => member.name === 'billing') as { paused: boolean }).paused = false
      draft.runtime.windows.billing = 'open'
    })

    expect(passes(actionsOf(advance(window, 15 * MINUTE)))).toEqual([{ seat: 'billing', ids: ['or1'] }])
  })

  test('so does an unread `blocked` report, as long as the piece still stands so; done and partial ones wait for billing', () => {
    const stuck = setMember(finish(split(), { orders: says('blocked'), payments: says('partial') }), 'billing', { paused: true })
    const blocked = stuck.sent.find(env => env.status === 'blocked')?.id ?? ''

    expect(passes(actionsOf(advance(stuck, 15 * MINUTE - 5 * SECOND)))).toEqual([])
    expect(passes(actionsOf(advance(stuck, 15 * MINUTE)))).toEqual([{ seat: 'billing', ids: [blocked] }])

    const w = settle(advance(stuck, 15 * MINUTE))

    expect(w.turns).toEqual([[blocked]])
    // The piece is still billing's: a report is passed on, not the work.
    expect(w.host.ledger.open.find(item => item.to === 'orders')).toMatchObject({ from: 'billing', state: 'blocked' })

    // The manager took the piece over in the meantime: the report about it is history.
    const taken = from(stuck, MANAGER, 'orders')

    expect(passes(actionsOf(advance(taken, 15 * MINUTE)))).toEqual([])
  })
})

describe('plan: whom the office tells, and who else may run', () => {
  test('an order that has not reached a paused member is told to whoever gave it, and wakes it', () => {
    const w = settle(advance(setMember(settle(from(module(), MANAGER, 'billing'), { billing: splits, orders: slow, payments: slow }), 'payments', { paused: true }), 0), { orders: slow, payments: slow })
    const parked = from(setMember(module({ works: ['W-2'] }), 'payments', { paused: true }), 'billing', 'payments', 'W-2')
    const told = written(actionsOf(advance(parked, 15 * MINUTE)))

    expect(w.sent.filter(env => env.kind === 'notice')).toEqual([])
    expect(told).toEqual([{ from: OFFICE, to: 'billing', kind: 'notice', work: 'W-2', urgent: true, text: 'payments is paused: order #bi1 (W-2) has not reached it' }])
    expect(runsIn(actionsOf(apply(advance(parked, 15 * MINUTE), actionsOf(advance(parked, 15 * MINUTE))))).map(run => run.seat)).toEqual(['billing'])
  })

  test('an order in the queue of a member that is gone is told to whoever leads the piece now', () => {
    const parked = tweak(from(module(), 'billing', 'payments'), draft => {
      draft.crew.members = draft.crew.members.filter(member => member.name !== 'payments')
    })

    expect(written(actionsOf(parked))).toEqual([{ from: OFFICE, to: 'billing', kind: 'notice', urgent: true, text: 'payments was let go: order #bi1 (W-1) reached nobody' }])

    const taken = tweak(parked, draft => {
      ;(draft.host.ledger.open[0] as OpenItem).from = MANAGER
    })

    expect(written(actionsOf(taken))[0]?.to).toBe(MANAGER)
  })

  test('what waits for a submanager that is gone is the manager\'s: its members\' questions and reports are passed on, the rest is dropped', () => {
    let w = post(from(module(), 'billing', 'orders'), 'payments', { kind: 'escalate', category: 'scope', text: 'which?' })

    w = post(w, 'orders', { kind: 'report', status: 'done', text: 'built' })
    w = post(w, 'inventory', { kind: 'tell', to: 'billing', text: 'fyi' })
    w = tweak(w, draft => {
      draft.crew.members = draft.crew.members.filter(member => member.name !== 'billing')
    })

    const actions = actionsOf(w)

    expect(passes(actions)).toEqual([{ seat: 'billing', ids: ['pa1', 'or1'] }])
    expect(dropped(actions).billing).toEqual(['in1'])
    expect(settle(w).turns).toEqual([['pa1', 'or1']])
  })

  test('all places taken: one submanager more may run, no member and no second submanager', () => {
    const names = ['a1', 'a2', 'a3', 'a4', 'a5']
    let w = newWorld({ members: names, modules: { billing: [], sales: [] }, works: ['W-1'] })

    for (const name of names) w = order(w, name)
    w = steps(w, 1, Object.fromEntries(names.map(name => [name, slow])))
    expect(Object.keys(w.runtime.running)).toHaveLength(4)

    w = order(order(w, 'billing'), 'sales')
    expect(runsIn(actionsOf(w)).map(run => run.seat)).toEqual(['billing'])

    w = steps(w, 1, Object.fromEntries([...names, 'billing'].map(name => [name, slow])))
    expect(Object.keys(w.runtime.running)).toHaveLength(5)
    expect(runsIn(actionsOf(w))).toEqual([])

    // One of the five ends: that place is the one beside the four, so it goes to the other submanager and to no member.
    const one = Object.keys(w.runtime.running).find(name => name.startsWith('a')) ?? ''

    w = finish(w, Object.fromEntries([...names, 'billing'].filter(name => name !== one).map(name => [name, slow])))
    expect(runsIn(actionsOf(w)).map(run => run.seat)).toEqual(['sales'])
  })

  test('the manager waits for the orders it gave itself, not for those of a submanager', () => {
    // billing said `done` in an older way: a member of its still has an open order in that item.
    let w = from(from(module(), MANAGER, 'billing'), MANAGER, 'inventory')

    w = from(w, 'billing', 'orders')
    w = post(w, 'inventory', { kind: 'report', status: 'done', text: 'built' })
    expect(handed(actionsOf(w))).toEqual([])

    w = tweak(w, draft => {
      draft.host.ledger.open = draft.host.ledger.open.filter(item => item.to !== 'billing')
    })
    expect(w.host.ledger.open.map(item => [item.from, item.to, item.state])).toEqual([['billing', 'orders', undefined]])
    expect(handed(actionsOf(w))).toEqual([['in1']])
  })

  test('a mail that passes goes to the manager with what is due: one turn, not two', () => {
    let w = order(newWorld({ modules: { billing: ['orders'] }, members: ['orders', 'inventory'] }), 'inventory')

    w = post(w, 'inventory', { kind: 'report', status: 'done', text: 'built' })
    w = tweak(post(w, 'orders', { kind: 'escalate', category: 'scope', text: 'which?' }), draft => {
      draft.host.pending.billing = []
      Object.assign(draft.host.ledger.open.find(item => item.kind === 'escalate') as OpenItem, { deliveredAt: draft.now, reminded: true })
    })

    expect(handed(actionsOf(w))).toEqual([])
    expect(settle(w).turns).toEqual([['in1', 'or1']])
  })
})

describe('plan: mail that wakes nobody (`quiet`)', () => {
  const quiet = (world: World, to: string): World => post(world, OFFICE, { kind: 'notice', to, quiet: true, work: 'W-1', text: 'W-1 is led by billing now' })

  test('alone, or with an order the seat has read: no run, no turn, however long it waits', () => {
    const w = quiet(quiet(quiet(split(), 'inventory'), MANAGER), 'billing')

    expect(kinds(actionsOf(finish(w, { orders: slow, payments: slow })))).toEqual([])

    const reading = settle(quiet(settle(order(newWorld(), 'orders'), { orders: slow }), 'orders'), { orders: slow })
    const rest = tweak(finish(reading, { orders: () => ({ sends: [{ kind: 'ask', to: 'payments', text: 'which?' }] }) }), draft => {
      draft.host.pending = { orders: draft.host.pending.orders ?? [] }
    })

    expect(pendingIds(rest, 'orders')).toHaveLength(1)
    expect(runsIn(actionsOf(rest))).toEqual([])
    // A plain tell would: the order it has read may wait for it.
    expect(runsIn(actionsOf(tweak(rest, draft => {
      delete ((draft.host.pending.orders ?? [])[0] as { quiet?: true }).quiet
    })))).toHaveLength(1)
  })

  test('nor does it call anybody when it is marked urgent as well', () => {
    const w = post(post(newWorld(), OFFICE, { kind: 'notice', to: 'orders', quiet: true, urgent: true, text: 'x' }), OFFICE, { kind: 'notice', to: MANAGER, quiet: true, urgent: true, text: 'x' })

    expect(actionsOf(w)).toEqual([])
  })

  test('it goes along with the next mail, the next hand-over, the next prompt of the boss', () => {
    const w = ask(quiet(newWorld(), 'orders'), 'payments', 'orders')

    expect(runsIn(actionsOf(w))[0]?.batch).toEqual(['o1', 'pa1'])

    const manager = quiet(newWorld(), MANAGER)

    expect(handed(actionsOf(manager))).toEqual([])
    expect(rideAlong(manager.host.pending[MANAGER] ?? []).map(env => env.id)).toEqual(['o1'])
    expect(handed(actionsOf(post(manager, 'orders', { kind: 'escalate', category: 'scope', text: 'which?' })))).toEqual([['o1', 'or1']])
  })
})

describe('canLead: whether the manager may step in for a submanager', () => {
  const w = module()
  const can = (world: World): boolean => canLead(inputOf(world), 'billing')

  test('not paused, not at its limit, not in an error, not open in a window or elsewhere', () => {
    expect(can(w)).toBe(true)
    expect(can(setMember(w, 'billing', { paused: true }))).toBe(false)
    expect(can({ ...w, runtime: { ...w.runtime, windows: { billing: 'open' } } })).toBe(false)
    expect(can({ ...w, runtime: { ...w.runtime, elsewhere: ['billing'] } })).toBe(false)
    expect(canLead(inputOf(w), 'nobody')).toBe(false)
  })

  test('a check of the sessions that failed, and the short waits after a failed run, let nobody pass it by; a long one does', () => {
    const failed = (attempts: number): World => tweak(w, draft => {
      draft.runtime.retryAt.billing = draft.now + MINUTE
      draft.host.seats.billing = { ...(draft.host.seats.billing as (typeof draft.host.seats)[string]), attempts }
    })

    expect(can({ ...w, runtime: { ...w.runtime, elsewhere: undefined } })).toBe(true)
    expect([1, 2, 3].map(attempts => can(failed(attempts)))).toEqual([true, true, false])
  })
})

describe('plan: a crew without submanagers is planned as ever', () => {
  test('a file of positions that names no seat changes no action, on any step', () => {
    let plain = order(order(newWorld(), 'orders'), 'payments')
    let other: World = { ...plain, crew: { ...plain.crew, modules: { gone: ['orders', 'payments'] } } }

    for (let at = 0; at < 12; at++) {
      expect(actionsOf(other)).toEqual(actionsOf(plain))
      plain = step(plain, { orders: reports('partial'), payments: nothing }).world
      other = step(other, { orders: reports('partial'), payments: nothing }).world
    }
  })
})
