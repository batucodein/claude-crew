import { describe, expect, test } from 'claude-code/testing'

import { CUSTOM_DEFAULTS, SERVICE_DEFAULTS, effective, findMember, normalizeCrew, parseSet, setCompactAt, setLimit, setMember } from '../src/core/config'
import { renderBatch } from '../src/core/frames'
import { plan, startable } from '../src/core/schedule'
import { MANAGER } from '../src/core/types'
import type { CrewFile, Envelope, Member, SeatRow, SeatStats } from '../src/core/types'
import { buildView } from '../src/core/view'
import { advance, inputOf, MINUTE, newWorld, post, settle, setMember as patched, step, steps } from './helpers/world'
import type { Behaviour, Did, Step, World } from './helpers/world'

// The controls as pure rules (design E10 to E13): the mark of a compaction the boss asked for and what the scheduler
// makes of it, the `compact at` setting and when a compaction is due by it, the head of a cleared member's first
// frame, and the two fields of a row that say which buttons it has. The office that applies them is in
// tests/office-controls.test.ts, the typed commands and the manager's own compaction in tests/register.test.tsx.

function tweak(world: World, change: (draft: World) => void): World {
  const next = JSON.parse(JSON.stringify(world)) as World

  change(next)

  return next
}

const actionsOf = (world: World): Step[] => plan(inputOf(world))
const kinds = (actions: Step[]): string[] => actions.map(action => `${action.do}${'seat' in action ? ` ${action.seat}` : ''}`)
const order = (world: World, to: string): World => post(world, MANAGER, { kind: 'order', to, work: 'W-1', text: 'build your part of W-1' })
/** The boss asked for `seat` to be compacted now. */
const marked = (world: World, seat: string): World => tweak(world, d => void (d.runtime.compactAsked[seat] = true))
const stats = (world: World, seat: string, change: Partial<SeatStats>): World => tweak(world, d => void Object.assign(d.host.seats[seat] as SeatStats, change))
const reports =
  (more: Did = {}): Behaviour =>
  batch =>
    batch.some(env => env.kind === 'order') ? { ...more, sends: [{ kind: 'report', status: 'done', text: 'done', work: 'W-1' }] } : {}
const row = (world: World, seat: string): SeatRow => buildView(inputOf(world), '/home/b/crew/shop').rows.find(one => one.name === seat) as SeatRow

describe('compact now (E10): a seat the boss asked to compact', () => {
  test('is compacted first and left out of the runs; the mark leaves with the `compacted` action', () => {
    const w = marked(order(newWorld(), 'orders'), 'orders')

    expect(kinds(actionsOf(w))).toEqual(['compact orders', 'compacted orders'])

    const started = steps(w, 1, { '/compact': () => ({ stay: true }) })

    expect(started.runtime.compactAsked).toEqual({})
    expect(started.runtime.running.orders).toMatchObject({ compact: true })
    expect(started.host.compacting).toEqual(['orders'])

    // Then its mail: the compaction, then the run.
    const done = settle(w, { orders: reports() })

    expect(done.runs.map(run => [run.seat, run.compact])).toEqual([
      ['orders', true],
      ['orders', false],
    ])
    expect(done.host.compacting).toEqual([])
  })

  test('none of the natural rule’s tests apply: no finished order, no growth, an open order, an ask of its own', () => {
    // orders has read an order and asked payments, who is slow: nothing of it is finished.
    let w = settle(order(newWorld(), 'orders'), { orders: () => ({ sends: [{ kind: 'ask', to: 'payments', text: 'which queue?' }] }), payments: () => ({ stay: true }) })

    expect(w.host.seats.orders?.doneOrder).toBeUndefined()
    expect(kinds(actionsOf(w))).toEqual([])

    w = marked(w, 'orders')
    expect(kinds(actionsOf(w))).toEqual(['compact orders', 'compacted orders'])
  })

  test('a pause does not stop it; every other reason does, and the mark waits', () => {
    const base = marked(newWorld(), 'orders')
    const compacts = (world: World): boolean => kinds(actionsOf(world)).includes('compact orders')

    expect(compacts(base)).toBe(true)
    expect(compacts(patched(base, 'orders', { paused: true }))).toBe(true)

    const limited = setLimit(base.crew, 'orders', '1')

    if ('error' in limited) throw new Error(limited.error)

    expect(compacts(tweak({ ...base, crew: limited.crew }, d => void (d.host.spend.seats.orders = 1)))).toBe(false)
    expect(compacts(stats(base, 'orders', { hold: 'no mod' }))).toBe(false)
    expect(compacts(tweak(base, d => void (d.runtime.windows.orders = 'open')))).toBe(false)
    expect(compacts(tweak(base, d => void (d.runtime.elsewhere = ['orders'])))).toBe(false)
    expect(compacts(tweak(base, d => void (d.runtime.retryAt.orders = d.now + MINUTE)))).toBe(false)
    expect(compacts(tweak(base, d => void delete d.runtime.elsewhere))).toBe(false)
    // Paused and held: the hold stops it all the same.
    expect(compacts(stats(patched(base, 'orders', { paused: true }), 'orders', { hold: 'no mod' }))).toBe(false)
    // Nothing is lost: the wait over, it is compacted.
    expect(compacts(advance(tweak(base, d => void (d.runtime.retryAt.orders = d.now + MINUTE)), 2 * MINUTE))).toBe(true)
  })

  test('it needs a conversation: a member that never ran, lost its conversation or was just cleared is run as usual', () => {
    for (const world of [patched(newWorld(), 'orders', { started: false }), stats(newWorld(), 'orders', { fresh: true }), stats(newWorld(), 'orders', { cleared: true })]) {
      expect(kinds(actionsOf(marked(order(world, 'orders'), 'orders')))).toEqual(['run orders'])
    }
  })

  test('it takes a free place, and takes it before a colleague’s run; nothing while the seat itself runs', () => {
    const one = marked(order(newWorld({ policy: { maxParallel: 1 } }), 'payments'), 'orders')

    expect(kinds(actionsOf(one))).toEqual(['compact orders', 'compacted orders'])
    // No place: payments is at work.
    expect(kinds(actionsOf(marked(steps(order(newWorld({ policy: { maxParallel: 1 } }), 'payments'), 1, { payments: () => ({ stay: true }) }), 'orders')))).toEqual([])
    // Its own run first: the mark waits for the run's end.
    expect(kinds(actionsOf(marked(steps(order(newWorld(), 'orders'), 1, { orders: () => ({ stay: true }) }), 'orders')))).toEqual([])
  })

  test('once: a seat that is due by the natural rule too gets one compaction, and the liveness check is asked for it', () => {
    const w = marked(steps(order(newWorld(), 'orders'), 1, { orders: reports({ context: 50_000, firstContext: 10_000 }) }), 'orders')

    expect(kinds(actionsOf(w)).filter(kind => kind.startsWith('compact'))).toEqual(['compact orders', 'compacted orders'])
    expect(startable(inputOf(marked(newWorld(), 'orders')))).toEqual(['orders'])
    // The world holds `plan` to its contract with the mark too (an applied action does not come back).
    expect(step(marked(newWorld(), 'orders')).actions).toHaveLength(2)
  })
})

describe('compact at (E11): the setting', () => {
  const crewOf = (): CrewFile => newWorld().crew
  const orders = (crew: CrewFile): Member => findMember(crew, 'orders') as Member

  test('`compactat=<n|default>`: a whole percentage from 10 to 95; `compact` and `autocompact` stay the engine’s flag', () => {
    expect(parseSet(['compactat=40'])).toEqual({ patch: { compactAt: 40 } })
    expect(parseSet(['compactAt', '40%'])).toEqual({ patch: { compactAt: 40 } })
    expect(parseSet(['compactat=10', 'compactat=95'])).toEqual({ patch: { compactAt: 95 } })
    expect(parseSet(['compactat=default'])).toEqual({ patch: { compactAt: 'default' } })
    expect(parseSet(['compactat=none'])).toEqual({ patch: { compactAt: null } })
    expect(parseSet(['compact=150k'])).toEqual({ patch: { autocompact: '150k' } })

    for (const bad of ['9', '96', '40.5', '0', '-40', 'soon', '4e1']) expect(parseSet([`compactat=${bad}`])).toEqual({ error: 'compactAt is a whole percentage from 10 to 95, or default.' })
  })

  test('a member’s own value, else the default of its kind, which is none', () => {
    expect([SERVICE_DEFAULTS.compactAt, CUSTOM_DEFAULTS.compactAt]).toEqual([null, null])
    expect(effective(crewOf(), orders(crewOf())).compactAt).toBeNull()

    const set = setMember(crewOf(), 'orders', { compactAt: 40 }) as CrewFile

    expect(orders(set).settings).toEqual({ compactAt: 40 })
    expect(effective(set, orders(set)).compactAt).toBe(40)
    expect(orders(setMember(set, 'orders', { compactAt: 'default' }) as CrewFile).settings).toEqual({})
    expect(setMember(crewOf(), 'orders', { compactAt: 5 })).toEqual({ error: 'compactAt is a whole percentage from 10 to 95, or default.' })
  })

  test('crew.json keeps a member’s value and the manager’s; a value that is none is not read', () => {
    const raw = (compactAt: unknown, managerAt: unknown): unknown => ({ ...crewOf(), manager: { sessionId: 's-manager', readRepos: false, compactAt: managerAt }, members: [{ ...orders(crewOf()), settings: { compactAt } }] })
    const read = normalizeCrew(raw(60, 70)) as CrewFile

    expect(orders(read).settings).toEqual({ compactAt: 60 })
    expect(read.manager).toEqual({ sessionId: 's-manager', readRepos: false, compactAt: 70 })
    expect((normalizeCrew(raw('soon', 200)) as CrewFile).manager).toEqual({ sessionId: 's-manager', readRepos: false })
    expect(orders(normalizeCrew(raw('soon', 200)) as CrewFile).settings).toEqual({})
  })

  test('the manager’s: `crew.manager.compactAt`, none by default and with `default`', () => {
    const set = setCompactAt(crewOf(), MANAGER, '60')

    expect(crewOf().manager.compactAt).toBeUndefined()
    expect('error' in set ? set.error : set.manager.compactAt).toBe(60)
    expect('error' in set ? set.error : (setCompactAt(set, MANAGER, 'default') as CrewFile).manager).toEqual({ sessionId: 's-manager', readRepos: false })
    expect(setCompactAt(crewOf(), MANAGER, '5')).toEqual({ error: 'compactAt is a whole percentage from 10 to 95, or default.' })
    // A member's goes the way of every member setting.
    expect(orders(setCompactAt(crewOf(), 'orders', '40') as CrewFile).settings).toEqual({ compactAt: 40 })
    expect(setCompactAt(crewOf(), 'billing', '40')).toEqual({ error: 'No member named billing.' })
  })
})

describe('compact at (E11): when a compaction between jobs is due', () => {
  // orders has just finished an order; its conversation grew from `first` to `context` tokens, in a window of a
  // million that the engine compacts at 200k (the default `autocompact`): 50k is 25%.
  const grown = (context: number, first: number, compactAt: number | null, window = 1_000_000): World => {
    const w = steps(order(newWorld(), 'orders'), 1, { orders: reports({ context, firstContext: first }) })

    return stats(patched(w, 'orders', { settings: compactAt === null ? {} : { compactAt } }), 'orders', window > 0 ? { contextWindow: window } : {})
  }
  const due = (world: World): boolean => kinds(actionsOf(world)).includes('compact orders')

  test('with a value and the window known: the percentage reached and grown compactAboveTokens above the baseline', () => {
    expect(due(grown(50_000, 10_000, null))).toBe(true)
    // 25% of where the engine would compact: not yet at 40%, due at 25% and at 20%.
    expect(due(grown(50_000, 10_000, 40))).toBe(false)
    expect(due(grown(50_000, 10_000, 25))).toBe(true)
    expect(due(grown(50_000, 10_000, 20))).toBe(true)
    expect(due(grown(90_000, 10_000, 40))).toBe(true)
  })

  test('the floor: a small value does not compact after every order', () => {
    // 15% is above 10%, but the conversation grew 20k, not more than 30k.
    expect(due(grown(30_000, 10_000, 10))).toBe(false)
    expect(due(grown(40_001, 10_000, 10))).toBe(true)
  })

  test('with no window known the growth rule stands alone', () => {
    expect(due(grown(50_000, 10_000, 90, 0))).toBe(true)
    expect(due(grown(30_000, 10_000, 90, 0))).toBe(false)
  })
})

describe('clear (E12): the head of the first frame after it', () => {
  const world = order(newWorld(), 'orders')
  const env = (id: string, kind: 'order' | 'ask', from: string, text: string): Envelope => ({ id, n: 1, ts: world.now, from, to: 'orders', kind, text, ...(kind === 'order' ? { work: 'W-1' } : {}) })
  const frame = (given: Envelope[]): string[] =>
    renderBatch([env('m9', 'order', MANAGER, 'Now the refunds.')], { seat: 'orders', crew: world.crew, ledger: world.host.ledger, cards: {}, files: {}, directory: false, again: false, lost: { orders: given } }).split('\n')

  test('every open order, then every ask the seat had read and not answered, each with its text and how to answer it', () => {
    expect(frame([env('m1', 'order', MANAGER, 'Build checkout.'), env('pa2', 'ask', 'payments', 'Which queue do refunds go to?')]).slice(0, 8)).toEqual([
      '[crew] your earlier conversation is gone; re-read .crew/SERVICE.md. Your open orders:',
      '',
      '#m1 order from manager · W-1',
      '  Build checkout.',
      '',
      '#pa2 ask from payments — answer with send kind=reply re=pa2',
      '  Which queue do refunds go to?',
      '',
    ])
  })

  test('asks alone follow the head as they are', () => {
    expect(frame([env('pa2', 'ask', 'payments', 'Which queue do refunds go to?')]).slice(0, 4)).toEqual(['[crew] your earlier conversation is gone; re-read .crew/SERVICE.md', '', '#pa2 ask from payments — answer with send kind=reply re=pa2', '  Which queue do refunds go to?'])
  })
})

describe('clear (E12): `cleared` in the world the rules are played in', () => {
  test('it leaves where a run succeeded, as the office settles it: a compaction asked afterwards is carried out', () => {
    const done = settle(stats(order(newWorld(), 'orders'), 'orders', { cleared: true }), { orders: reports() })

    expect(done.host.seats.orders?.cleared).toBeUndefined()
    expect(kinds(actionsOf(marked(done, 'orders')))).toContain('compact orders')
  })
})

describe('two buttons (E13): what a row offers', () => {
  const offers = (world: World, seat = 'orders'): [string, boolean] => [row(world, seat).action, row(world, seat).canOpen]
  const limited = (world: World): World => {
    const set = setLimit(world.crew, 'orders', '1')

    if ('error' in set) throw new Error(set.error)

    return tweak({ ...world, crew: set.crew }, d => void (d.host.spend.seats.orders = 1))
  }

  test('`retry` when the seat is held or waits out a retry', () => {
    expect(offers(stats(newWorld(), 'orders', { hold: 'no mod' }))).toEqual(['retry', true])
    expect(offers(tweak(stats(newWorld(), 'orders', { attempts: 1, lastError: 'exit 1' }), d => void (d.runtime.retryAt.orders = d.now + MINUTE)))).toEqual(['retry', true])
    // Before a pause and before the limit.
    expect(offers(stats(patched(newWorld(), 'orders', { paused: true }), 'orders', { hold: 'no mod' }))[0]).toBe('retry')
    expect(offers(stats(limited(newWorld()), 'orders', { hold: 'no mod' }))).toEqual(['retry', false])
  })

  test('else `resume` when the member is paused', () => {
    expect(offers(patched(newWorld(), 'orders', { paused: true }))).toEqual(['resume', true])
    expect(offers(patched(limited(newWorld()), 'orders', { paused: true }))).toEqual(['resume', false])
  })

  test('else none when it is at its limit', () => {
    expect(offers(limited(newWorld()))).toEqual(['', false])
  })

  test('else `pause`: idle, queued, waiting, working, elsewhere, and `needs you` for a blocked order', () => {
    expect(offers(newWorld())).toEqual(['pause', true])
    // Queued: mail waits and no place is free.
    expect(offers(order(newWorld({ policy: { maxParallel: 0 } }), 'orders'))).toEqual(['pause', true])
    // Working: no window beside a run. A compaction is a run.
    expect(offers(steps(order(newWorld(), 'orders'), 1, { orders: () => ({ stay: true }) }))).toEqual(['pause', false])
    expect(offers(steps(marked(newWorld(), 'orders'), 1, { '/compact': () => ({ stay: true }) }))).toEqual(['pause', false])
    // Its window is open, or was asked for.
    expect(offers(tweak(newWorld(), d => void (d.runtime.windows.orders = 'open')))).toEqual(['pause', false])
    expect(offers(tweak(newWorld(), d => void (d.runtime.windows.orders = 'opening')))).toEqual(['pause', false])
    // Open in a terminal by hand, with mail waiting.
    expect(offers(tweak(order(newWorld(), 'orders'), d => void (d.runtime.elsewhere = ['orders'])))).toEqual(['pause', true])

    const blocked = settle(order(newWorld(), 'orders'), { orders: batch => (batch.some(env => env.kind === 'order') ? { sends: [{ kind: 'report', status: 'blocked', text: 'no schema', work: 'W-1' }] } : {}) })

    expect(row(blocked, 'orders').phase).toBe('needs you')
    expect(offers(blocked)).toEqual(['pause', true])
  })

  test('the manager’s row has neither; a row carries its `compact at`', () => {
    const set = setCompactAt(setMember(newWorld().crew, 'orders', { compactAt: 40 }) as CrewFile, MANAGER, '60') as CrewFile

    expect(offers(newWorld(), MANAGER)).toEqual(['', false])
    expect([MANAGER, 'orders', 'payments'].map(seat => row({ ...newWorld(), crew: set }, seat).compactAt)).toEqual([60, 40, null])
  })
})
