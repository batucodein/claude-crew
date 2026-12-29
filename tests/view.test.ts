import { describe, expect, test } from 'claude-code/testing'

import { effective, findMember, launchKey } from '../src/core/config'
import type { Harness } from '../src/core/harness'
import { MANAGER, OFFICE } from '../src/core/types'
import type { Envelope, Kind, Member, OpenItem, SeatRecord, SeatRow, SeatStats, View, WorkRow } from '../src/core/types'
import { OFFICE_ELSEWHERE, buildView, instructionRows, phaseOf, statusLine, statusText } from '../src/core/view'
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
    expect(phase(order(open, 'orders'), 'orders')).toEqual({ phase: 'elsewhere', note: 'session open · 1 waiting' })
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
  test('how far a seat is behind: a member’s row takes what the look knew, judged by the view’s own clock; the manager’s row and a seat nobody looked at hold null', () => {
    const follows = { kind: 'remote', upstream: 'refs/remotes/origin/main', remote: 'origin', remoteRef: 'refs/heads/main', short: 'origin/main' } as const
    const w = newWorld()
    const facts = { base: 'main', follows, count: 3, shallow: false, crewAt: w.now - 10 * MINUTE }
    const at = (world: World, name: string): View['rows'][number]['behind'] => view(world).rows.find(row => row.name === name)?.behind ?? null
    const looked = tweak(w, d => void (d.runtime.behind = { orders: facts, manager: facts }))

    expect(at(looked, 'orders')).toEqual({ state: 'number', count: 3, base: 'main', target: 'origin/main', local: false, remote: 'origin', shallow: false, fetched: { at: w.now - 10 * MINUTE, daysAgo: 0 }, failed: null })
    expect(at(looked, 'payments')).toBeNull()
    expect(at(looked, MANAGER)).toBeNull()
    expect(at(w, 'orders')).toBeNull()
    // The same facts 16 minutes later: the target was fetched 26 minutes ago.
    expect(at(advance(looked, 16 * MINUTE), 'orders')).toMatchObject({ state: 'stale', count: null })
  })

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
      lead: '',
      given: [],
      team: [],
      teamUsd: 0,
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
      contextBase: null,
      warmth: '',
      warmMin: null,
      nextUsd: null,
      task: '',
      last: '',
      files: null,
      branch: '',
      commit: '',
      names: [],
      head: null,
      behind: null,
      core: null,
      coreBase: null,
      work: '',
      sessionId: 's-orders',
      root: '/code/orders',
      owes: [],
      waits: [],
      action: 'pause',
      canOpen: true,
      compactAt: null,
      choices: { model: { own: '', base: 'sonnet' }, effort: { own: '', base: 'medium' }, compactAt: { own: '', base: '30k growth' }, limit: { own: '', base: 'none' } },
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
      lead: '',
      given: [],
      team: [],
      teamUsd: 0,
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
      contextBase: null,
      warmth: '',
      warmMin: null,
      nextUsd: null,
      task: '',
      last: '',
      files: null,
      branch: '',
      commit: '',
      names: [],
      head: null,
      behind: null,
      core: null,
      coreBase: null,
      work: '',
      sessionId: 's-manager',
      root: DESK,
      owes: ['#or1 escalate from orders · W-1 — one database or two?'],
      waits: ['#m1 order → orders · W-1', '#m2 order → payments · W-1'],
      action: '',
      canOpen: false,
      compactAt: null,
      choices: { model: { own: '', base: '' }, effort: { own: '', base: '' }, compactAt: { own: '', base: '' }, limit: { own: '', base: 'none' } },
      asks: true,
    })
    // He turned the questions off that stand before a command it runs for him. Of a member there is no such setting.
    expect(row(tweak(w, d => void (d.crew.manager.ask = false)), MANAGER).asks).toBe(false)
    expect('asks' in row(w, 'orders')).toBe(false)
  })

  test('what the pickers show: the values a seat has of its own, and beside each what the default is now', () => {
    const own = setMember(newWorld(), 'orders', { settings: { model: 'opus', effort: 'high', compactAt: 40, limit: 12.5 } })

    expect(row(own, 'orders').choices).toEqual({ model: { own: 'opus', base: 'sonnet' }, effort: { own: 'high', base: 'medium' }, compactAt: { own: '40%', base: '30k growth' }, limit: { own: '$12.50', base: 'none' } })
    // `none` is a value of its own: the flag is left out, no percentage, no limit.
    expect(row(setMember(newWorld(), 'orders', { settings: { model: null, effort: null, compactAt: null, limit: null } }), 'orders').choices).toMatchObject({ model: { own: 'none' }, effort: { own: 'none' }, compactAt: { own: 'none' }, limit: { own: 'none' } })

    // The team’s defaults changed (`/crew limit all 5`, crew.json): every member that has no value of its own shows the new one.
    const team = tweak(newWorld(), d => {
      d.crew.defaults.service = { ...d.crew.defaults.service, model: null, effort: null, compactAt: 60, limit: 5 }
      d.crew.policy.compactAboveTokens = 45_000
    })

    expect(row(team, 'orders').choices).toEqual({ model: { own: '', base: '' }, effort: { own: '', base: '' }, compactAt: { own: '', base: '60%' }, limit: { own: '', base: '$5' } })
    expect(row(tweak(newWorld(), d => void (d.crew.policy.compactAboveTokens = 45_000)), 'orders').choices.compactAt.base).toBe('45k growth')
  })

  test('the member that changes Crew falls back to what it came with, not to the team’s defaults; the manager has two pickers', () => {
    const w = tweak(newWorld(), d => {
      const dev = d.crew.members.find(member => member.name === 'orders')

      if (dev !== undefined) Object.assign(dev, { kind: 'custom', dev: true })
      d.crew.defaults.custom = { ...d.crew.defaults.custom, model: 'haiku', limit: 5 }
      d.crew.manager = { ...d.crew.manager, compactAt: 70, limit: 20 }
    })

    expect(row(w, 'orders').choices).toMatchObject({ model: { own: '', base: 'opus' }, effort: { own: '', base: 'high' }, limit: { own: '', base: 'none' } })
    expect(row(w, MANAGER).choices).toEqual({ model: { own: '', base: '' }, effort: { own: '', base: '' }, compactAt: { own: '70%', base: '' }, limit: { own: '$20', base: 'none' } })
  })

  test('the month’s sum holds every seat of the books, also one that is gone; the names of the models are Claude Code’s own', () => {
    const w = tweak(newWorld(), d => {
      d.host.spend.seats = { [MANAGER]: 2.5, orders: 0.42, gone: 1 }
      d.runtime.models = { at: 1, names: [{ word: 'sonnet', name: 'sonnet 5.6', listed: true }] }
    })

    expect(Math.round(view(w).monthUsd * 100)).toBe(392)
    expect(view(newWorld()).monthUsd).toBe(0)
    expect(view(w).models).toEqual([{ word: 'sonnet', name: 'sonnet 5.6', listed: true }])
    expect(view(newWorld()).models).toEqual([])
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
    // A change to Crew that waits is the last line.
    expect(statusText({ ...view(w), change: { text: 'change · a star · waits for orders', until: ' · waits for orders', now: true } })).toBe(`${statusText(view(w))}\nchange · a star · waits for orders`)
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
      d.host.seats.manager = { runs: 3, costUsd: 0.4, tokensIn: 0, tokensOut: 0, contextTokens: 18_000, baseline: 0, lastRunAt: 0, attempts: 0, directorySeen: 0, contextWindow: 200_000, lastRequestAt: 0, model: '', cacheShort: false, launchKey: '' }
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
// The rows of the pane's harness tab (G7)
// ---------------------------------------------------------------------------------------------------------------

describe('buildView: the instructions of the boss’s harness (G7)', () => {
  const harness: Harness = {
    v: 1,
    nextInstruction: 6,
    instructions: [
      { id: 3, for: ['orders', 'payments'], text: 'Answer the boss in Turkish.' },
      { id: 1, for: 'all', text: 'Never change a file under migrations/.\nAsk first.' },
      { id: 5, for: 'manager', text: 'Write a plan before every order.' },
      { id: 4, for: ['orders', 'ghost', 'manager'], text: 'Never push.' },
    ],
    nextHook: 2,
    hooks: [{ id: 1, for: 'all', kind: 'guard', when: 'before', tool: 'Bash', run: ['node', 'check.js'] }],
  }

  test('one row for each instruction, in the order of the copy: its id, whom it is for as a line says it, and its whole text', () => {
    expect(buildView(inputOf(newWorld()), DESK, '', harness).instructions).toEqual([
      { id: 3, whom: 'orders, payments', text: 'Answer the boss in Turkish.' },
      { id: 1, whom: 'all', text: 'Never change a file under migrations/.\nAsk first.' },
      { id: 5, whom: 'manager', text: 'Write a plan before every order.' },
      { id: 4, whom: 'orders, ghost (no such seat), manager', text: 'Never push.' },
    ])
  })

  test('a name that is no seat is marked `(no such seat)`; `all` and `manager` are words, never names; a member that was let go is no seat', () => {
    const rows = instructionRows({ ...newWorld().crew, members: newWorld().crew.members.filter(one => one.name !== 'payments') }, harness)

    expect(rows.map(one => one.whom)).toEqual(['orders, payments (no such seat)', 'all', 'manager', 'orders, ghost (no such seat), manager'])
  })

  test('no harness, or one with no instruction: no rows; a hook is no row among the instructions', () => {
    expect(view(newWorld()).instructions).toEqual([])
    expect(buildView(inputOf(newWorld()), DESK, '', { v: 1, nextInstruction: 4, instructions: [], hooks: harness.hooks }).instructions).toEqual([])
    expect(JSON.stringify(buildView(inputOf(newWorld()), DESK, '', harness).instructions)).not.toContain('guard')
  })

  test('one row for each hook, in the order of the copy (G8): its id, whom it is for, what it is, its match, its command as one line and its time; none without a harness, and none for a copy whose hooks cannot be read', () => {
    const hooks: Harness['hooks'] = [
      { id: 4, for: ['orders', 'ghost'], kind: 'guard', when: 'before', tool: 'Bash', match: 'git commit', run: ['C:\\Program Files\\node.exe', 'check.js'], timeoutSec: 5 },
      { id: 1, for: 'all', kind: 'help', when: 'after', tool: '*', run: ['node', 'log.js'] },
    ]

    expect(buildView(inputOf(newWorld()), DESK, '', { ...harness, hooks }).hooks).toEqual([
      { id: 4, whom: 'orders, ghost (no such seat)', kind: 'guard', when: 'before', tool: 'Bash', match: 'git commit', run: '"C:\\Program Files\\node.exe" check.js', timeoutSec: 5 },
      { id: 1, whom: 'all', kind: 'help', when: 'after', tool: '*', match: '', run: 'node log.js', timeoutSec: 30 },
    ])
    expect(view(newWorld()).hooks).toEqual([])
    expect(buildView(inputOf(newWorld()), DESK, '', { v: 1, nextInstruction: 1, instructions: [] }).hooks).toEqual([])
    expect(buildView(inputOf(newWorld()), DESK, '', { ...harness, hooks: null }).hooks).toEqual([])
  })

  test('the harness is not changed, and the rest of the view is what it is without one', () => {
    const before = JSON.stringify(harness)
    const { instructions: _with, hooks: _hooked, ...withOne } = buildView(inputOf(newWorld()), DESK, '', harness)
    const { instructions: _without, hooks: _none, ...without } = view(newWorld())

    expect(JSON.stringify(harness)).toBe(before)
    expect(withOne).toEqual(without)
  })
})

// ---------------------------------------------------------------------------------------------------------------
// The figures of a row: warm or cold, the next prompt, what the seat last did (G2, G4, G6)
// ---------------------------------------------------------------------------------------------------------------

describe('buildView: warm or cold, the price of the next prompt, what the seat last did', () => {
  const keyOf = (world: World, seat: string): string => launchKey(effective(world.crew, findMember(world.crew, seat) as Member))
  /** The books after `seat`'s model last answered `agoMs` before now, with the settings it has now: 90,000 tokens of 200,000. */
  const ran = (world: World, seat: string, agoMs: number, more: Partial<SeatStats> = {}): World =>
    tweak(world, d => {
      const before = d.host.seats[seat] ?? { runs: 0, costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: 0, baseline: 0, lastRunAt: 0, attempts: 0, directorySeen: 0, lastRequestAt: 0, model: '', cacheShort: false, launchKey: '' }

      d.host.seats[seat] = { ...before, lastRequestAt: d.now - agoMs, launchKey: seat === MANAGER ? '' : keyOf(world, seat), contextTokens: 90_000, contextWindow: 200_000, model: 'claude-sonnet-5', ...more }
    })
  const cache = (world: World, seat: string): Pick<SeatRow, 'warmth' | 'warmMin' | 'nextUsd'> => {
    const { warmth, warmMin, nextUsd } = row(world, seat)

    return { warmth, warmMin, nextUsd }
  }
  const RECORD: SeatRecord = { at: 0, task: 'W-3 Add discount codes to checkout', last: 'Discount codes are validated in checkout.ts; tests pass', branch: 'crew/orders/W-3', commit: 'bff67ce', files: 3, names: ['src/checkout.ts', 'src/discount.ts', 'tests/discount.test.ts'] }

  test('a seat that made no request in its present conversation has no word, no age and no price', () => {
    expect(cache(newWorld(), 'orders')).toEqual({ warmth: '', warmMin: null, nextUsd: null })
    expect(cache(newWorld(), MANAGER)).toEqual({ warmth: '', warmMin: null, nextUsd: null })
  })

  test('a seat is warm while its last request is younger than 55 minutes, with its age in whole minutes; cold from then on, with no age', () => {
    expect(cache(ran(newWorld(), 'orders', 59 * SECOND), 'orders')).toEqual({ warmth: 'warm', warmMin: 0, nextUsd: null })
    expect(cache(ran(newWorld(), 'orders', 12 * MINUTE + 30 * SECOND), 'orders')).toEqual({ warmth: 'warm', warmMin: 12, nextUsd: null })
    expect(cache(ran(newWorld(), 'orders', 55 * MINUTE - SECOND), 'orders')).toEqual({ warmth: 'warm', warmMin: 54, nextUsd: null })
    expect(cache(ran(newWorld(), 'orders', 55 * MINUTE), 'orders')).toMatchObject({ warmth: 'cold', warmMin: null })
    expect(cache(ran(newWorld(), 'orders', 300 * MINUTE), 'orders')).toMatchObject({ warmth: 'cold', warmMin: null })
  })

  test('a seat whose last run wrote five-minute cache entries is warm for 4 minutes', () => {
    expect(cache(ran(newWorld(), 'orders', 3 * MINUTE, { cacheShort: true }), 'orders')).toMatchObject({ warmth: 'warm', warmMin: 3 })
    expect(cache(ran(newWorld(), 'orders', 4 * MINUTE, { cacheShort: true }), 'orders')).toMatchObject({ warmth: 'cold', warmMin: null })
  })

  test('a seat whose run is in progress is warm and has no age, whatever its books say; a compaction is a run too', () => {
    const running = (compact: boolean) => (d: World) => void (d.runtime.running.orders = { startedAt: d.now, activity: 'starting', compact, batch: [] })

    expect(cache(tweak(newWorld(), running(false)), 'orders')).toEqual({ warmth: 'warm', warmMin: null, nextUsd: null })
    expect(cache(tweak(ran(newWorld(), 'orders', 300 * MINUTE), running(false)), 'orders')).toEqual({ warmth: 'warm', warmMin: null, nextUsd: null })
    expect(cache(tweak(ran(newWorld(), 'orders', 300 * MINUTE), running(true)), 'orders')).toEqual({ warmth: 'warm', warmMin: null, nextUsd: null })
    // Its colleague is not running: its own books speak.
    expect(cache(tweak(ran(newWorld(), 'payments', 300 * MINUTE), running(false)), 'payments')).toMatchObject({ warmth: 'cold' })
  })

  test('the manager: warm while its turn runs, by the clock otherwise; it has no settings here, so only the clock makes it cold', () => {
    expect(cache(tweak(newWorld(), d => void (d.runtime.managerBusy = true)), MANAGER)).toEqual({ warmth: 'warm', warmMin: null, nextUsd: null })
    expect(cache(ran(newWorld(), MANAGER, 10 * MINUTE), MANAGER)).toEqual({ warmth: 'warm', warmMin: 10, nextUsd: null })
    expect(cache(ran(newWorld(), MANAGER, 56 * MINUTE), MANAGER)).toMatchObject({ warmth: 'cold', warmMin: null })
  })

  test('a member whose model, effort or tools changed since its last run is cold whatever the clock says, and has no price', () => {
    const w = ran(newWorld(), 'orders', MINUTE, { model: 'claude-fable-5-2' })

    expect(cache(w, 'orders')).toMatchObject({ warmth: 'warm', warmMin: 1 })
    expect(cache(setMember(w, 'orders', { settings: { model: 'opus' } }), 'orders')).toEqual({ warmth: 'cold', warmMin: null, nextUsd: null })
    expect(cache(setMember(w, 'orders', { settings: { effort: 'high' } }), 'orders')).toEqual({ warmth: 'cold', warmMin: null, nextUsd: null })
    expect(cache(setMember(w, 'orders', { settings: { tools: 'Read' } }), 'orders')).toEqual({ warmth: 'cold', warmMin: null, nextUsd: null })
    // A setting that the start of a request does not depend on leaves it warm.
    expect(cache(setMember(w, 'orders', { settings: { autocompact: '100k' } }), 'orders')).toMatchObject({ warmth: 'warm' })
  })

  test('the next prompt of a cold seat costs its conversation at the cache-write price of the model that last ran; a warm seat and a model nobody priced have no price', () => {
    const cold = ran(newWorld(), 'orders', 120 * MINUTE, { model: 'claude-fable-5-2', contextTokens: 230_000, contextWindow: 1_000_000 })

    // 230,000 tokens at 16 dollars a million.
    expect(cache(cold, 'orders').warmth).toBe('cold')
    expect(Math.round((cache(cold, 'orders').nextUsd ?? 0) * 100)).toBe(368)
    expect(cache(ran(newWorld(), 'orders', MINUTE, { model: 'claude-fable-5-2', contextTokens: 230_000 }), 'orders').nextUsd).toBeNull()
    // `sonnet` is what a hire gets, and the table has no price for it.
    expect(cache(ran(newWorld(), 'orders', 120 * MINUTE), 'orders')).toEqual({ warmth: 'cold', warmMin: null, nextUsd: null })
    // The manager's seat is priced the same way.
    expect(Math.round((cache(ran(newWorld(), MANAGER, 120 * MINUTE, { model: 'claude-fable-5-2', contextTokens: 100_000 }), MANAGER).nextUsd ?? 0) * 100)).toBe(160)
  })

  test('a price the boss entered in crew.json prices a seat the table does not', () => {
    const w = tweak(ran(newWorld(), 'orders', 120 * MINUTE), d => void (d.crew.prices = { 'claude-sonnet': { input: 3, cacheWrite: 6, cacheRead: 0.3, output: 15 } }))

    // 90,000 tokens at 6 dollars a million.
    expect(Math.round((cache(w, 'orders').nextUsd ?? 0) * 100)).toBe(54)
  })

  test('what a member last did is its record: the task, the last words, and what git said of its folder', () => {
    const w = tweak(newWorld(), d => void ((d.host.seats.orders as SeatStats).record = RECORD))

    expect(row(w, 'orders')).toMatchObject({ task: 'W-3 Add discount codes to checkout', last: 'Discount codes are validated in checkout.ts; tests pass', files: 3, branch: 'crew/orders/W-3', commit: 'bff67ce', names: ['src/checkout.ts', 'src/discount.ts', 'tests/discount.test.ts'] })
    // No record yet: nothing to say.
    expect(row(w, 'payments')).toMatchObject({ task: '', last: '', files: null, branch: '', commit: '', names: [] })
  })

  test('a run is about the order its mail holds, or the one its mail goes back to; without such a one, and at rest, it is what the last run worked on', () => {
    const order = (id: string, work: string, first: string): OpenItem => ({ id, kind: 'order', from: MANAGER, to: 'orders', work, scope: work, ts: 1, first, reminded: false })
    const mail = (id: string, kind: Envelope['kind'], work: string): Envelope => ({ id, n: 1, ts: 1, from: MANAGER, to: 'orders', kind, work, text: 'x' })
    const at = (batch?: string[]) =>
      row(
        tweak(newWorld(), d => {
          ;(d.host.seats.orders as SeatStats).record = { ...RECORD, task: 'W-1 The first one' }
          d.host.ledger.open = [order('m1', 'W-3', 'Add discount codes'), order('m4', 'W-5', 'Round per line')]
          d.host.pending.orders = [mail('m4', 'order', 'W-5'), mail('m7', 'reply', 'W-3')]
          if (batch !== undefined) d.runtime.running.orders = { startedAt: 0, activity: '', compact: false, batch }
        }),
        'orders',
      ).task

    expect(at(['m4'])).toBe('W-5 Round per line')
    // The answer to its question about W-3: it goes on with that.
    expect(at(['m7'])).toBe('W-3 Add discount codes')
    // Mail for the next run says nothing of this one.
    expect([at(['m9']), at([]), at()]).toEqual(Array(3).fill('W-1 The first one'))
  })

  test('the member that changes Crew works on a wish, and the wish is what its row says: its order begins with a heading', () => {
    const seen = row(
      tweak(newWorld({ works: ['W-1'] }), d => {
        ;(d.crew.members.find(one => one.name === 'orders') as Member).dev = true
        ;(d.crew.works[0] as { title: string }).title = 'Crew: a star on the open tab'
        d.host.ledger.open = [{ id: 'm1', kind: 'order', from: MANAGER, to: 'orders', work: 'W-1', scope: 'W-1', ts: 1, first: 'The boss typed, oldest first:', reminded: false }]
        d.runtime.running.orders = { startedAt: 0, activity: '', compact: false, batch: ['m1'] }
      }),
      'orders',
    )

    expect(seen.task).toBe('W-1 Crew: a star on the open tab')
  })

  test('a member git was not asked about (a custom member has no repository) has no count: null, which is not 0', () => {
    const asked = (files: number | null) => tweak(newWorld(), d => void ((d.host.seats.orders as SeatStats).record = { ...RECORD, files, branch: '', commit: '', names: [] }))

    expect(row(asked(null), 'orders').files).toBeNull()
    expect(row(asked(0), 'orders').files).toBe(0)
  })

  test('where a seat’s folder stands now (G11) is its own key, beside the record of its last run: taken from the office’s memory, null when that names nothing', () => {
    const w = tweak(newWorld(), d => {
      ;(d.host.seats.orders as SeatStats).record = RECORD
      d.runtime.heads = { orders: { branch: 'hotfix', commit: '' }, manager: { branch: '', commit: '1a2b3c4' } }
    })

    // The record says where its last run left it; `head` says where it stands at this look. They may differ.
    expect(row(w, 'orders')).toMatchObject({ branch: 'crew/orders/W-3', commit: 'bff67ce', files: 3, head: { branch: 'hotfix', commit: '' } })
    expect(row(w, MANAGER).head).toEqual({ branch: '', commit: '1a2b3c4' })
    expect(row(w, 'payments').head).toBeNull()
    // A runtime nobody has looked for (an older fixture, an office before its first look): every row holds null.
    expect(view(newWorld()).rows.map(one => one.head)).toEqual([null, null, null, null])
  })

  test('the view shares nothing with the office’s memory: a branch read later does not change a view built before', () => {
    const w = tweak(newWorld(), d => void (d.runtime.heads = { orders: { branch: 'main', commit: '' } }))
    const input = inputOf(w)
    const built = buildView(input, DESK)

    ;(input.runtime.heads?.orders as { branch: string }).branch = 'other'
    expect(built.rows.find(one => one.name === 'orders')?.head).toEqual({ branch: 'main', commit: '' })
  })

  test('an office that only looks on shows the branches it read itself', () => {
    const w = tweak(newWorld(), d => {
      d.runtime.halted = OFFICE_ELSEWHERE
      d.runtime.heads = { orders: { branch: 'crew/orders/W-3', commit: '' } }
    })

    expect(row(w, 'orders').head).toEqual({ branch: 'crew/orders/W-3', commit: '' })
  })

  test('the status text a model reads does not name the branch (it is the pane’s alone)', () => {
    const w = tweak(newWorld(), d => void (d.runtime.heads = { orders: { branch: 'crew/orders/W-3', commit: '' } }))

    expect(statusText(view(w))).toBe(statusText(view(newWorld())))
    expect(statusText(view(w))).not.toContain('W-3')
  })

  test('the manager’s row holds no record, whatever its books hold', () => {
    const w = tweak(ran(newWorld(), MANAGER, MINUTE), d => void ((d.host.seats.manager as SeatStats).record = RECORD))

    expect(row(w, MANAGER)).toMatchObject({ task: '', last: '', files: null, branch: '', commit: '', names: [] })
  })

  test('the record stays through a clear: the row has no word and an empty conversation, and still says what the seat last did', () => {
    const w = tweak(newWorld(), d => {
      const stats = d.host.seats.orders as SeatStats

      stats.record = RECORD
      stats.cleared = true
      stats.contextWindow = 200_000
    })

    expect(row(w, 'orders')).toMatchObject({ warmth: '', warmMin: null, contextPercent: 0, task: 'W-3 Add discount codes to checkout', files: 3 })
  })

  test('what the percentage is a share of: the smaller of the window and where the engine compacts; null while no window is known', () => {
    expect(row(ran(newWorld(), 'orders', MINUTE, { contextWindow: 1_000_000 }), 'orders')).toMatchObject({ contextPercent: 45, contextBase: 200_000 })
    expect(row(setMember(ran(newWorld(), 'orders', MINUTE, { contextWindow: 1_000_000 }), 'orders', { settings: { autocompact: null } }), 'orders')).toMatchObject({ contextPercent: 9, contextBase: 1_000_000 })
    expect(row(ran(newWorld(), MANAGER, MINUTE), MANAGER)).toMatchObject({ contextPercent: 45, contextBase: 200_000 })
    expect(row(newWorld(), 'orders').contextBase).toBeNull()
  })

  test('a conversation above where the engine would compact reads above 100%: the row and the status text say the figure whole', () => {
    const w = ran(newWorld({ members: ['orders'], works: [] }), 'orders', MINUTE, { contextTokens: 280_000, contextWindow: 1_000_000 })

    expect(row(w, 'orders')).toMatchObject({ contextTokens: 280_000, contextPercent: 140, contextBase: 200_000, warmth: 'warm', warmMin: 1 })
    expect(statusText(view(w)).split('\n')[1]).toBe('orders · idle · sonnet·medium · 140% · warm')
  })

  test('the view of a team at rest changes once a minute, not with every look: a second later it is the same view', () => {
    const w = ran(ran(newWorld(), 'orders', 12 * MINUTE + 10 * SECOND), 'payments', 300 * MINUTE)
    const later = (ms: number): string => JSON.stringify(view(tweak(w, d => void (d.now += ms))))

    expect(later(SECOND)).toBe(JSON.stringify(view(w)))
    expect(later(40 * SECOND)).toBe(JSON.stringify(view(w)))
    expect(later(50 * SECOND)).not.toBe(JSON.stringify(view(w)))
    // A cold seat's row holds no age at all: hours later it is the same row.
    expect(JSON.stringify(row(tweak(w, d => void (d.now += 300 * MINUTE)), 'payments'))).toBe(JSON.stringify(row(w, 'payments')))
  })
})

// ---------------------------------------------------------------------------------------------------------------
// statusText and statusLine
// ---------------------------------------------------------------------------------------------------------------

describe('statusText', () => {
  test('behind a seat what it may do beyond the start of its kind and what it was refused; nothing where there is nothing', () => {
    const plain = statusText(view(newWorld())).split('\n')
    const w = tweak(newWorld(), d => {
      d.crew.members = d.crew.members.map(one => (one.name === 'orders' ? { ...one, settings: { may: { push: true, 'read-remote': true, pr: true, run: false }, skills: ['products-manual'], servers: ['claude.ai Gmail'], plugins: ['manual@market'] } } : one))
      ;(d.host.seats.orders ??= { runs: 0, costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: 0, baseline: 0, lastRunAt: 0, attempts: 0, directorySeen: 0, lastRequestAt: 0, model: '', cacheShort: false, launchKey: '' }).refused = [{ need: 'merge', what: 'gh pr merge 12', n: 2, at: d.now }]
    })
    const lines = statusText(view(w)).split('\n')

    expect(lines[1]).toBe(`${plain[1]} · may push, read-remote, pr, skill:products-manual, "mcp:claude.ai Gmail", plugin:manual · refused merge 2×`)
    expect([lines[0], ...lines.slice(2)]).toEqual([plain[0], ...plain.slice(2)])
    expect(plain.join('\n')).not.toMatch(/may|refused/)
  })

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
      // A run in progress is warm; no window is known yet, so no percentage.
      'inventory · working · Bash go test ./... · W-1 · sonnet·medium · warm',
      'W-1 work W-1 · 2/3 reported · 1 blocked · 5/80 msgs · $1.25',
    ])
  })

  test('a seat’s line ends with how full its conversation is and with `warm` or `cold`, so the manager’s model can answer for both (G6)', () => {
    const w = tweak(newWorld({ members: ['orders', 'payments'], works: [] }), d => {
      const key = launchKey(effective(d.crew, findMember(d.crew, 'orders') as Member))
      const stats = { runs: 1, costUsd: 0, tokensIn: 0, tokensOut: 0, baseline: 0, lastRunAt: 0, attempts: 0, directorySeen: 0, cacheShort: false, model: 'claude-sonnet-5', contextWindow: 200_000 }

      d.host.seats.manager = { ...stats, contextTokens: 18_000, lastRequestAt: d.now - MINUTE, launchKey: '' }
      d.host.seats.orders = { ...stats, contextTokens: 90_000, lastRequestAt: d.now - 120 * MINUTE, launchKey: key }
      d.host.seats.payments = { ...stats, contextTokens: 24_000, lastRequestAt: d.now - 5 * MINUTE, launchKey: key }
      d.host.spend = { month: '2026-11', seats: { payments: 0.42 } }
    })

    expect(statusText(view(w)).split('\n')).toEqual(['manager · idle · 9% · warm', 'orders · idle · sonnet·medium · 45% · cold', 'payments · idle · sonnet·medium · $0.42 · 12% · warm'])
    // A seat that never ran has neither.
    expect(statusText(view(newWorld({ members: ['orders'], works: [] }))).split('\n')).toEqual(['manager · idle', 'orders · idle · sonnet·medium'])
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
    expect(statusLine(view(tweak(newWorld(), d => void ['orders', 'payments'].forEach(name => (d.host.seats[name] = { ...d.host.seats[name], hold: 'no mod' } as SeatStats)))))).toBe('2 need you')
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

test('a member that ran since Claude Code was asked shows in the pickers what its word stands for now', () => {
  const w = tweak(newWorld(), d => {
    const member = d.crew.members.find(one => one.name === 'orders')

    d.runtime.models = { at: 1, names: [{ word: 'sonnet', name: 'sonnet 5.6', listed: true }] }
    if (member !== undefined) d.host.seats.orders = { ...(d.host.seats.orders as SeatStats), lastRequestAt: 2, model: 'claude-sonnet-5-7', launchKey: launchKey(effective(d.crew, member)) }
  })

  expect(view(w).models).toEqual([{ word: 'sonnet', name: 'sonnet 5.7', listed: true }])
})
