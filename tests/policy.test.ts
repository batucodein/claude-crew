import { describe, expect, test } from 'claude-code/testing'

import { admissible, deliver, fold, newLedger, reportIsCurrent, statsOf, unpause } from '../src/core/ledger'
import { TRIAGE_LABELS, TRIAGE_REFUSAL, capFor, complete, needsTriage, validate } from '../src/core/policy'
import type { SendCtx } from '../src/core/policy'
import type { CrewFile, Draft, Envelope, Kind, Ledger, Member, MemberSettings, Policy, Ready } from '../src/core/types'

// 2026-11-10 09:00 UTC.
const T0 = Date.UTC(2026, 10, 10, 9, 0)
const DAY = 86_400_000
const MIN = 60_000
/** When the sends under test happen: later the same day. */
const NOW = T0 + 6 * 60 * MIN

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

function folded(envs: Envelope[], crew: CrewFile = CREW, start: Ledger = newLedger()): Ledger {
  return envs.reduce((ledger, env) => fold(ledger, env, crew, env.auto === true ? 'office' : env.from), start)
}

const order = (id: string, to: string, work: string, more: Partial<Envelope> = {}): Envelope => mail(id, 'manager', to, 'order', { work, ...more })

/** m1 order → orders (W-1) · m2 order → payments (W-1) · or1 ask orders → payments · m3 ask manager → orders · or2 escalate. */
const BASE = folded([
  order('m1', 'orders', 'W-1'),
  order('m2', 'payments', 'W-1'),
  mail('or1', 'orders', 'payments', 'ask', { work: 'W-1' }),
  mail('m3', 'manager', 'orders', 'ask', { work: 'W-1' }),
  mail('or2', 'orders', 'manager', 'escalate', { work: 'W-1', category: 'contract' }),
])

function ctxOf(from: string, ledger: Ledger = BASE, more: Partial<SendCtx> = {}): SendCtx {
  return { from, crew: CREW, ledger, recent: [], now: NOW, ...more }
}

function draft(from: string, kind: Kind, more: Partial<Draft> = {}): Draft {
  return { from, kind, text: `a ${kind} from ${from}`, ...more }
}

/** The completed draft of an accepted send; fails the test with the refusal otherwise. */
function sent(input: Draft, ctx: SendCtx = ctxOf(input.from)): Ready {
  const verdict = validate(input, ctx)

  if (!verdict.ok) throw new Error(`refused: ${verdict.reason}`)

  return verdict.draft
}

/** The refusal; '' when the send was accepted. */
function refused(input: Draft, ctx: SendCtx = ctxOf(input.from)): string {
  const verdict = validate(input, ctx)

  return verdict.ok ? '' : verdict.reason
}

function completed(input: Draft, ctx: SendCtx = ctxOf(input.from)): Ready {
  const made = complete(input, ctx)

  if ('error' in made) throw new Error(`not completed: ${made.error}`)

  return made.draft
}

function errorOf(input: Draft, ctx: SendCtx = ctxOf(input.from)): string {
  const made = complete(input, ctx)

  return 'error' in made ? made.error : ''
}

function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const inner of Object.values(value)) frozen(inner)
  }

  return value
}

const NOTHING_OPEN = 'nothing open with that id — a tell or a reply is never answered.'

describe('capFor (PROTOCOL 4 rule 2)', () => {
  test('1500 for ask, tell, escalate and bounce', () => {
    for (const kind of ['ask', 'tell', 'escalate', 'bounce'] as const) expect(capFor(kind, POLICY)).toBe(1500)
  })

  test('4000 for reply and report', () => {
    for (const kind of ['reply', 'report'] as const) expect(capFor(kind, POLICY)).toBe(4000)
  })

  test('8000 for an order', () => {
    expect(capFor('order', POLICY)).toBe(8000)
  })

  test('the caps are the policy\'s', () => {
    const policy = { ...POLICY, maxChars: 10, maxReportChars: 20, maxOrderChars: 30 }

    expect([capFor('ask', policy), capFor('report', policy), capFor('order', policy)]).toEqual([10, 20, 30])
  })

  test('what only the office writes has no cap', () => {
    for (const kind of ['nudge', 'notice'] as const) expect(capFor(kind, POLICY)).toBe(Infinity)
  })

  test('validate and the ingest re-check refuse at the same length', () => {
    const cases: [string, Draft][] = [
      ['orders', draft('orders', 'ask', { to: 'inventory' })],
      ['orders', draft('orders', 'tell', { to: 'inventory' })],
      ['payments', draft('payments', 'escalate', { category: 'scope' })],
      ['manager', draft('manager', 'bounce', { re: 'or2' })],
      ['payments', draft('payments', 'reply', { re: 'or1' })],
      ['orders', draft('orders', 'report', { status: 'done' })],
      ['manager', draft('manager', 'order', { to: 'inventory', work: 'W-1' })],
    ]

    for (const [from, input] of cases) {
      const cap = capFor(input.kind, POLICY)

      expect(refused({ ...input, text: 'x'.repeat(cap) }, ctxOf(from))).toBe('')
      expect(refused({ ...input, text: 'x'.repeat(cap + 1) }, ctxOf(from))).toContain('shorten it')
    }
  })
})

describe('complete: inference (PROTOCOL 3)', () => {
  const TWO = fold(BASE, order('m4', 'orders', 'W-2'), CREW, 'manager')

  test('reply: to and work come from the item named by re', () => {
    expect(completed(draft('payments', 'reply', { re: 'or1', text: 'Yes.' }))).toEqual({ from: 'payments', to: 'orders', kind: 'reply', text: 'Yes.', work: 'W-1', re: 'or1' })
    expect(completed(draft('orders', 'reply', { re: 'm3' }))).toMatchObject({ to: 'manager', work: 'W-1' })
    expect(completed(draft('manager', 'reply', { re: 'or2' }))).toMatchObject({ to: 'orders', work: 'W-1' })
  })

  test('reply: what the model typed for to and work gives way to the item', () => {
    expect(completed(draft('payments', 'reply', { re: 'or1', to: 'inventory', work: 'W-2' }))).toMatchObject({ to: 'orders', work: 'W-1' })
  })

  test('reply: an item without a work gives a reply without one', () => {
    const asked = fold(BASE, mail('in1', 'inventory', 'payments', 'ask'), CREW, 'inventory')
    const made = completed(draft('payments', 'reply', { re: 'in1', work: 'W-1' }), ctxOf('payments', asked))

    expect(made.to).toBe('inventory')
    expect('work' in made).toBe(false)
  })

  test('reply: an id typed with # is read without it', () => {
    expect(completed(draft('payments', 'reply', { re: '#or1' }))).toMatchObject({ to: 'orders', re: 'or1' })
  })

  test('bounce: to and work come from the escalation', () => {
    expect(completed(draft('manager', 'bounce', { re: 'or2', text: 'Ask payments.' }))).toEqual({ from: 'manager', to: 'orders', kind: 'bounce', text: 'Ask payments.', work: 'W-1', re: 'or2' })
  })

  test('bounce with colleague and no text becomes "Take this to <colleague> directly."', () => {
    const made = completed(draft('manager', 'bounce', { re: 'or2', text: '', colleague: 'payments' }))

    expect(made).toEqual({ from: 'manager', to: 'orders', kind: 'bounce', text: 'Take this to payments directly.', work: 'W-1', re: 'or2' })
    expect('colleague' in made).toBe(false)
  })

  test('bounce with colleague and a text keeps the text', () => {
    const made = completed(draft('manager', 'bounce', { re: 'or2', text: 'Payments owns the ledger.', colleague: 'payments' }))

    expect(made.text).toBe('Payments owns the ledger.')
    expect('colleague' in made).toBe(false)
  })

  test('bounce: the colleague has to be another member', () => {
    expect(errorOf(draft('manager', 'bounce', { re: 'or2', text: '', colleague: 'paymnts' }))).toBe('colleague: no member named "paymnts". The team: payments, inventory.')
    // Sending the member back to itself is no answer.
    expect(errorOf(draft('manager', 'bounce', { re: 'or2', text: '', colleague: 'orders' }))).toContain('colleague: no member named "orders"')
    expect(errorOf(draft('manager', 'bounce', { re: 'or2', text: '', colleague: 'manager' }))).toContain('colleague: no member named "manager"')
  })

  test('report and escalate go to the manager, whatever was typed', () => {
    expect(completed(draft('orders', 'report', { status: 'done' })).to).toBe('manager')
    expect(completed(draft('orders', 'report', { status: 'done', to: 'payments' })).to).toBe('manager')
    expect(completed(draft('orders', 'escalate', { category: 'scope' })).to).toBe('manager')
    expect(completed(draft('orders', 'escalate', { category: 'scope', to: 'boss' })).to).toBe('manager')
  })

  test("a member's ask, tell, escalate and report without work take the work of its only open order", () => {
    expect(completed(draft('orders', 'ask', { to: 'payments' })).work).toBe('W-1')
    expect(completed(draft('orders', 'tell', { to: 'inventory' })).work).toBe('W-1')
    expect(completed(draft('orders', 'escalate', { category: 'contract' })).work).toBe('W-1')
    expect(completed(draft('orders', 'report', { status: 'partial' })).work).toBe('W-1')
  })

  test('none when it has no open order', () => {
    for (const input of [draft('inventory', 'ask', { to: 'orders' }), draft('inventory', 'tell', { to: 'orders' }), draft('inventory', 'escalate', { category: 'scope' })]) {
      expect('work' in completed(input)).toBe(false)
    }
  })

  test('refused ("name the work") when it has several', () => {
    const ctx = ctxOf('orders', TWO)

    expect(errorOf(draft('orders', 'ask', { to: 'payments' }), ctx)).toBe('name the work: work=W-1 or work=W-2.')
    expect(errorOf(draft('orders', 'tell', { to: 'payments' }), ctx)).toBe('name the work: work=W-1 or work=W-2.')
    expect(errorOf(draft('orders', 'escalate', { category: 'scope' }), ctx)).toBe('name the work: work=W-1 or work=W-2.')
    expect(errorOf(draft('orders', 'report', { status: 'done' }), ctx)).toBe('name the work: work=W-1 or work=W-2.')
    expect(refused(draft('orders', 'report', { status: 'done' }), ctx)).toBe('name the work: work=W-1 or work=W-2.')
  })

  test('a work that was named is kept', () => {
    const ctx = ctxOf('orders', TWO)

    expect(completed(draft('orders', 'ask', { to: 'payments', work: 'W-2' }), ctx).work).toBe('W-2')
    expect(completed(draft('orders', 'report', { status: 'done', work: 'W-2' }), ctx)).toMatchObject({ work: 'W-2', re: 'm4' })
  })

  test('an open ask addressed to a member is no order: nothing is inferred from it', () => {
    // payments has one order (W-1) and an ask from orders: still exactly one order.
    expect(completed(draft('payments', 'tell', { to: 'inventory' })).work).toBe('W-1')

    const asked = fold(BASE, mail('or5', 'orders', 'inventory', 'ask', { work: 'W-1' }), CREW, 'orders')

    expect('work' in completed(draft('inventory', 'ask', { to: 'payments' }), ctxOf('inventory', asked))).toBe(false)
  })

  test('the manager has no order: its mail gets no work unless it names one', () => {
    expect('work' in completed(draft('manager', 'ask', { to: 'orders' }))).toBe(false)
    expect(completed(draft('manager', 'tell', { to: 'orders', work: 'W-2' })).work).toBe('W-2')
  })

  test('the onboarding order: the report on it is in work onboard, other mail is not', () => {
    const hired = fold(newLedger(), mail('o1', 'office', 'inventory', 'order', { work: 'onboard' }), CREW, 'office')
    const ctx = ctxOf('inventory', hired)

    expect(completed(draft('inventory', 'report', { status: 'done' }), ctx)).toEqual({ from: 'inventory', to: 'manager', kind: 'report', text: 'a report from inventory', work: 'onboard', re: 'o1', status: 'done' })
    expect('work' in completed(draft('inventory', 'ask', { to: 'orders' }), ctx)).toBe(false)
    expect('work' in completed(draft('inventory', 'escalate', { category: 'blocked' }), ctx)).toBe(false)
    expect(refused(draft('inventory', 'report', { status: 'done' }), ctx)).toBe('')
    expect(refused(draft('inventory', 'ask', { to: 'orders' }), ctx)).toBe('')
  })

  test('report: re is filled with the id of the open order for that work', () => {
    expect(completed(draft('orders', 'report', { status: 'done' }))).toEqual({ from: 'orders', to: 'manager', kind: 'report', text: 'a report from orders', work: 'W-1', re: 'm1', status: 'done' })
    expect(completed(draft('payments', 'report', { status: 'blocked' })).re).toBe('m2')
  })

  test('report: an re the caller gave stands when it names the open order or one that order replaced', () => {
    const replaced = fold(BASE, order('m7', 'orders', 'W-1'), CREW, 'manager')

    expect(completed(draft('orders', 'report', { status: 'done', re: 'm1' }), ctxOf('orders', replaced)).re).toBe('m1')
    expect(completed(draft('orders', 'report', { status: 'done', re: '#m1' }), ctxOf('orders', replaced)).re).toBe('m1')
    expect(completed(draft('orders', 'report', { status: 'done', re: 'm7' }), ctxOf('orders', replaced)).re).toBe('m7')
    expect(completed(draft('orders', 'report', { status: 'done' }), ctxOf('orders', replaced)).re).toBe('m7')
  })

  test('report: an re that names no order of that work is not taken from the model: the tool fills it (PROTOCOL 3 Reports)', () => {
    // A mistyped id would file the report as "about a replaced order" and leave the order open without a word.
    for (const typed of ['m2', 'or1', 'm3', 'W-1', 'm99', 'done']) {
      expect(completed(draft('orders', 'report', { status: 'done', re: typed })).re).toBe('m1')
    }

    const replaced = fold(BASE, order('m7', 'orders', 'W-1'), CREW, 'manager')

    expect(completed(draft('orders', 'report', { status: 'done', re: 'm2' }), ctxOf('orders', replaced)).re).toBe('m7')
  })

  test('report: refused when the member has no open order', () => {
    expect(errorOf(draft('inventory', 'report', { status: 'done' }))).toBe('you have no open order: there is nothing to report.')
    expect(refused(draft('inventory', 'report', { status: 'done' }))).toBe('you have no open order: there is nothing to report.')
  })

  test('a member naming a work it has no part in: a report there is refused', () => {
    expect(errorOf(draft('orders', 'report', { status: 'done', work: 'W-2' }))).toBe('you have no open order in W-2: there is nothing to report.')
    expect(errorOf(draft('inventory', 'report', { status: 'done', work: 'W-1' }))).toBe('you have no open order in W-1: there is nothing to report.')
    expect(errorOf(draft('orders', 'report', { status: 'done', work: 'W-9' }))).toBe('you have no open order in W-9: there is nothing to report.')
  })

  test('report: refused after its order was reported done, even with the id typed', () => {
    const done = fold(BASE, mail('or3', 'orders', 'manager', 'report', { work: 'W-1', status: 'done', re: 'm1' }), CREW, 'orders')

    expect(refused(draft('orders', 'report', { status: 'done', re: 'm1', work: 'W-1' }), ctxOf('orders', done))).toBe('you have no open order in W-1: there is nothing to report.')
    expect(refused(draft('orders', 'report', { status: 'done' }), ctxOf('orders', done))).toBe('you have no open order: there is nothing to report.')
  })

  test('a recipient that cannot be inferred is asked for', () => {
    expect(errorOf(draft('orders', 'ask'))).toBe('name the recipient: to=<seat>. The team: payments, inventory.')
    expect(errorOf(draft('manager', 'order', { work: 'W-1' }))).toBe('name the recipient: to=<seat>. The team: orders, payments, inventory.')
    expect(errorOf(draft('orders', 'tell', { to: '   ' }))).toContain('name the recipient')
  })

  test('a reply whose re names nothing open has no recipient: the id is what is wrong', () => {
    expect(errorOf(draft('payments', 'reply', { re: 'or77' }))).toBe(NOTHING_OPEN)
    expect(errorOf(draft('payments', 'reply'))).toBe('a reply needs re=<id of what it answers>. Open for you: #or1 from orders.')
    expect(errorOf(draft('orders', 'reply', { re: 'm1' }))).toBe('#m1 is an order: answer it with kind=report.')
  })

  test('the text is trimmed and its line ends are read as \\n', () => {
    expect(completed(draft('orders', 'ask', { to: 'payments', text: '  first\r\nsecond \r\n\r\n' })).text).toBe('first\nsecond')
  })

  test('the sender is the caller, whatever the draft says', () => {
    expect(completed({ from: 'payments', kind: 'tell', to: 'inventory', text: 'x' }, ctxOf('orders')).from).toBe('orders')
  })

  test('fields that belong to another kind are left out', () => {
    const made = completed(draft('orders', 'ask', { to: 'payments', re: 'm1', status: 'done', category: 'scope', force: true }))

    expect(made).toEqual({ from: 'orders', to: 'payments', kind: 'ask', text: 'a ask from orders', work: 'W-1' })
    expect(Object.keys(made).sort()).toEqual(['from', 'kind', 'text', 'to', 'work'])
  })

  test('escalate keeps category and force', () => {
    expect(completed(draft('orders', 'escalate', { category: 'contract', force: true }))).toEqual({ from: 'orders', to: 'manager', kind: 'escalate', text: 'a escalate from orders', work: 'W-1', category: 'contract', force: true })
    expect('force' in completed(draft('orders', 'escalate', { category: 'contract', force: false }))).toBe(false)
  })

  test('only the office marks an envelope auto or urgent, and only it writes in another seat\'s name', () => {
    const forged = completed({ from: 'payments', kind: 'tell', to: 'inventory', text: 'x', auto: true, urgent: true }, ctxOf('orders'))

    expect(forged.from).toBe('orders')
    expect('auto' in forged).toBe(false)
    expect('urgent' in forged).toBe(false)

    const written = completed({ from: 'payments', kind: 'reply', re: 'or1', text: 'no answer from payments; decide without it and state the assumption', auto: true }, ctxOf('office'))

    expect(written).toMatchObject({ from: 'payments', to: 'orders', work: 'W-1', auto: true })
    expect(completed({ from: 'office', kind: 'notice', to: 'manager', text: 'orders cannot run', urgent: true }, ctxOf('office'))).toMatchObject({ from: 'office', urgent: true })
    // Without auto the office writes as itself.
    expect(completed({ from: 'payments', kind: 'notice', to: 'manager', text: 'x' }, ctxOf('office')).from).toBe('office')
  })

  test('order: attach paths are normalised, with is cleaned of repeats and of the recipient', () => {
    const made = completed(
      draft('manager', 'order', { to: 'orders', work: 'W-1', attach: ['./work/W-1/PLAN.md', 'work\\W-1\\contracts\\orders.md', 'work/W-1/PLAN.md'], with: ['payments', 'orders', 'payments', ' inventory '] }),
    )

    expect(made.attach).toEqual(['work/W-1/PLAN.md', 'work/W-1/contracts/orders.md'])
    expect(made.with).toEqual(['payments', 'inventory'])
  })

  test('order: empty attach and with lists are left out', () => {
    const made = completed(draft('manager', 'order', { to: 'orders', work: 'W-1', attach: [], with: ['orders'] }))

    expect('attach' in made).toBe(false)
    expect('with' in made).toBe(false)
  })

  test('complete folds the envelopes the ledger has not ingested first', () => {
    // orders reported done in this run; the office has not read it yet.
    const recent = [mail('or3', 'orders', 'manager', 'report', { work: 'W-1', status: 'done', re: 'm1' })]
    const ctx = ctxOf('orders', BASE, { recent })

    expect('work' in completed(draft('orders', 'tell', { to: 'payments' }), ctx)).toBe(false)
    expect(errorOf(draft('orders', 'report', { status: 'done' }), ctx)).toBe('you have no open order: there is nothing to report.')
  })

  test('complete changes nothing it was given', () => {
    const input = frozen(draft('manager', 'order', { to: 'orders', work: 'W-1', attach: ['./work/W-1/PLAN.md'], with: ['payments', 'payments'] }))
    const ctx = frozen(ctxOf('manager', JSON.parse(JSON.stringify(BASE)) as Ledger, { crew: crewOf(), recent: [mail('m9', 'manager', 'payments', 'tell')] }))

    expect(completed(input, ctx).attach).toEqual(['work/W-1/PLAN.md'])
    expect(input.attach).toEqual(['./work/W-1/PLAN.md'])
  })
})

describe('validate rule 1: the kind table (PROTOCOL 3)', () => {
  test('order: manager → member', () => {
    expect(sent(draft('manager', 'order', { to: 'inventory', work: 'W-1', text: 'Add stock holds.' }))).toEqual({ from: 'manager', to: 'inventory', kind: 'order', text: 'Add stock holds.', work: 'W-1' })
  })

  test('order: office → member in work onboard', () => {
    expect(sent(draft('office', 'order', { to: 'inventory', work: 'onboard' }), ctxOf('office'))).toMatchObject({ from: 'office', to: 'inventory', work: 'onboard' })
  })

  test('order: refused from a member and to anyone who is not a member', () => {
    expect(refused(draft('orders', 'order', { to: 'payments', work: 'W-1' }))).toBe('a member sends kind=ask, reply, tell, report or escalate.')
    expect(refused(draft('manager', 'order', { to: 'manager', work: 'W-1' }))).toBe('you cannot write to yourself.')
    expect(refused(draft('manager', 'order', { to: 'boss', work: 'W-1' }))).toBe('an order goes to a member. The team: orders, payments, inventory.')
    expect(refused(draft('manager', 'order', { to: 'paymnts', work: 'W-1' }))).toBe('no seat named "paymnts". The team: orders, payments, inventory.')
    expect(refused(draft('manager', 'order', { to: 'billing', work: 'W-1' }))).toBe('billing was let go; decide without it.')
  })

  test('report: member → manager', () => {
    expect(sent(draft('orders', 'report', { status: 'done', text: 'POST /orders is live.' }))).toEqual({ from: 'orders', to: 'manager', kind: 'report', text: 'POST /orders is live.', work: 'W-1', re: 'm1', status: 'done' })
  })

  test('report: refused from the manager', () => {
    expect(refused(draft('manager', 'report', { status: 'done', work: 'W-1', re: 'm1' }))).toBe('the manager sends kind=order, ask, reply, tell or bounce.')
  })

  test('ask: member → member, manager → member', () => {
    expect(sent(draft('orders', 'ask', { to: 'inventory', text: ' How do I reserve stock? ' }))).toEqual({ from: 'orders', to: 'inventory', kind: 'ask', text: 'How do I reserve stock?', work: 'W-1' })
    expect(sent(draft('manager', 'ask', { to: 'payments' }))).toEqual({ from: 'manager', to: 'payments', kind: 'ask', text: 'a ask from manager' })
    expect(sent(draft('inventory', 'ask', { to: 'orders' })).to).toBe('orders')
  })

  test('ask: refused member → manager, anything → boss, to itself, to nobody', () => {
    expect(refused(draft('orders', 'ask', { to: 'manager' }))).toBe('a member reaches the manager with report or escalate: use kind=escalate with a category, or ask the colleague who owns it.')
    expect(refused(draft('orders', 'ask', { to: 'boss' }))).toBe('only the manager talks to the boss: send a report or an escalate.')
    expect(refused(draft('manager', 'ask', { to: 'boss' }))).toBe('the boss reads your own answer: say it there, send is for the team.')
    expect(refused(draft('orders', 'ask', { to: 'orders' }))).toBe('you cannot write to yourself.')
    expect(refused(draft('orders', 'ask', { to: 'search' }))).toBe('no seat named "search". The team: payments, inventory.')
    expect(refused(draft('orders', 'ask'))).toBe('name the recipient: to=<seat>. The team: payments, inventory.')
  })

  test('tell: member → member, manager → member', () => {
    expect(sent(draft('payments', 'tell', { to: 'orders' }))).toMatchObject({ from: 'payments', to: 'orders', kind: 'tell', work: 'W-1' })
    expect(sent(draft('manager', 'tell', { to: 'inventory', work: 'W-2' }))).toMatchObject({ to: 'inventory', work: 'W-2' })
  })

  test('tell: refused member → manager and anything → boss', () => {
    expect(refused(draft('orders', 'tell', { to: 'manager' }))).toBe('a member reaches the manager with report or escalate: put it in your report.')
    expect(refused(draft('orders', 'tell', { to: 'boss' }))).toBe('only the manager talks to the boss: send a report or an escalate.')
    expect(refused(draft('manager', 'tell', { to: 'boss' }))).toContain('the boss reads your own answer')
  })

  test('reply: the addressee of an open ask or escalation → its sender', () => {
    expect(sent(draft('payments', 'reply', { re: 'or1' }))).toMatchObject({ to: 'orders', re: 'or1', work: 'W-1' })
    expect(sent(draft('orders', 'reply', { re: 'm3' }))).toMatchObject({ to: 'manager', re: 'm3' })
    expect(sent(draft('manager', 'reply', { re: 'or2' }))).toMatchObject({ to: 'orders', re: 'or2' })
  })

  test('reply: refused when re is not an open item addressed to the sender', () => {
    expect(refused(draft('payments', 'reply', { re: 'or99' }))).toBe(NOTHING_OPEN)
    expect(refused(draft('inventory', 'reply', { re: 'or1' }))).toBe(NOTHING_OPEN)
    expect(refused(draft('inventory', 'reply', { re: 'or1', to: 'orders' }))).toBe(NOTHING_OPEN)
    expect(refused(draft('orders', 'reply', { re: 'or1', to: 'payments' }))).toBe(NOTHING_OPEN)
    expect(refused(draft('payments', 'reply'))).toBe('a reply needs re=<id of what it answers>. Open for you: #or1 from orders.')
  })

  test('reply: an ask is answered exactly once', () => {
    const recent = [mail('pa1', 'payments', 'orders', 'reply', { work: 'W-1', re: 'or1' })]

    // The first reply is still in the member's outbox, unread by the office.
    expect(refused(draft('payments', 'reply', { re: 'or1', text: 'One more thing.' }), ctxOf('payments', BASE, { recent }))).toBe(NOTHING_OPEN)
  })

  test('escalate: member → manager', () => {
    expect(sent(draft('payments', 'escalate', { category: 'architecture', text: 'Who owns refunds?' }))).toEqual({ from: 'payments', to: 'manager', kind: 'escalate', text: 'Who owns refunds?', work: 'W-1', category: 'architecture' })
  })

  test('escalate: refused from the manager', () => {
    expect(refused(draft('manager', 'escalate', { category: 'scope' }))).toBe('the manager sends kind=order, ask, reply, tell or bounce.')
  })

  test('bounce: manager → the member whose escalation is open', () => {
    expect(sent(draft('manager', 'bounce', { re: 'or2', text: '', colleague: 'payments' }))).toEqual({ from: 'manager', to: 'orders', kind: 'bounce', text: 'Take this to payments directly.', work: 'W-1', re: 'or2' })
  })

  test('bounce: refused from a member, and without an open escalation', () => {
    expect(refused(draft('payments', 'bounce', { re: 'or1' }))).toBe('a member sends kind=ask, reply, tell, report or escalate.')
    expect(refused(draft('manager', 'bounce', { re: 'or99' }))).toBe(NOTHING_OPEN)
    expect(refused(draft('manager', 'bounce', { re: 'm3' }))).toBe(NOTHING_OPEN)
    expect(refused(draft('manager', 'bounce', { text: 'no' }))).toBe('a bounce needs re=<id of what it answers>. Open for you: #or2 from orders.')
    // Nothing to send without a text or a colleague.
    expect(refused(draft('manager', 'bounce', { re: 'or2', text: '' }))).toBe('the text is empty: write what you have to say.')
  })

  test('say and answer are kinds no more: nobody sends them, the boss and the office included', () => {
    expect(refused({ from: 'orders', kind: 'say' as Kind, to: 'payments', text: 'status?' }, ctxOf('orders'))).toBe('a member sends kind=ask, reply, tell, report or escalate.')
    expect(refused({ from: 'manager', kind: 'say' as Kind, to: 'payments', text: 'status?' }, ctxOf('manager'))).toBe('the manager sends kind=order, ask, reply, tell or bounce.')
    expect(refused({ from: 'boss', kind: 'say' as Kind, to: 'payments', text: 'status?' }, ctxOf('boss'))).toBe('boss is not on the team.')
    expect(refused({ from: 'orders', kind: 'answer' as Kind, to: 'boss', re: 'm3', text: 'All green.', auto: true }, ctxOf('office'))).toBe('a member sends kind=ask, reply, tell, report or escalate.')
  })

  test('nudge and notice: office → any seat', () => {
    expect(sent(draft('office', 'nudge', { to: 'orders' }), ctxOf('office'))).toMatchObject({ from: 'office', to: 'orders', kind: 'nudge' })
    expect(sent(draft('office', 'notice', { to: 'manager' }), ctxOf('office'))).toMatchObject({ from: 'office', to: 'manager', kind: 'notice' })
  })

  test('nudge and notice: refused from a seat', () => {
    expect(refused(draft('orders', 'nudge', { to: 'payments' }))).toBe('a member sends kind=ask, reply, tell, report or escalate.')
    expect(refused(draft('manager', 'notice', { to: 'payments' }))).toBe('the manager sends kind=order, ask, reply, tell or bounce.')
  })

  test('an unknown kind is refused with the kinds the sender has', () => {
    expect(refused(draft('orders', '' as Kind, { to: 'payments' }))).toBe('a member sends kind=ask, reply, tell, report or escalate.')
    expect(refused(draft('manager', 'command' as Kind))).toBe('the manager sends kind=order, ask, reply, tell or bounce.')
  })
})

describe('validate rule 2: the text (PROTOCOL 4)', () => {
  test('an empty text is refused', () => {
    expect(refused(draft('orders', 'ask', { to: 'payments', text: '' }))).toBe('the text is empty: write what you have to say.')
    expect(refused(draft('orders', 'report', { status: 'done', text: ' \n ' }))).toBe('the text is empty: write what you have to say.')
    expect(refused(draft('manager', 'order', { to: 'orders', work: 'W-1', text: '' }))).toBe('the text is empty: write what you have to say.')
  })

  test('too long: "shorten it", with the length and the cap', () => {
    expect(refused(draft('orders', 'ask', { to: 'inventory', text: 'x'.repeat(1830) }))).toBe('shorten it: 1830 chars, an ask takes 1500.')
    expect(refused(draft('orders', 'tell', { to: 'inventory', text: 'x'.repeat(1501) }))).toBe('shorten it: 1501 chars, a tell takes 1500.')
    expect(refused(draft('payments', 'escalate', { category: 'scope', text: 'x'.repeat(1501) }))).toBe('shorten it: 1501 chars, an escalate takes 1500.')
    expect(refused(draft('manager', 'bounce', { re: 'or2', text: 'x'.repeat(1501) }))).toBe('shorten it: 1501 chars, a bounce takes 1500.')
    expect(refused(draft('payments', 'reply', { re: 'or1', text: 'x'.repeat(4001) }))).toBe('shorten it: 4001 chars, a reply takes 4000.')
    expect(refused(draft('manager', 'order', { to: 'orders', work: 'W-1', text: 'x'.repeat(8001) }))).toBe('shorten it: 8001 chars, an order takes 8000.')
  })

  test('a report that is too long: "…and keep the detail in your repo"', () => {
    expect(refused(draft('orders', 'report', { status: 'done', text: 'x'.repeat(4630) }))).toBe('shorten it and keep the detail in your repo: 4630 chars, a report takes 4000.')
  })

  test('the length is that of the trimmed text', () => {
    expect(refused(draft('orders', 'ask', { to: 'inventory', text: `  ${'x'.repeat(1500)}\n\n` }))).toBe('')
  })
})

describe('validate rule 3: what the kind needs (PROTOCOL 3, 4)', () => {
  test('an order needs an open work item', () => {
    expect(refused(draft('manager', 'order', { to: 'orders' }))).toBe('an order needs work=<id>. Open: W-1, W-2.')
    expect(refused(draft('manager', 'order', { to: 'orders', work: 'W-9' }))).toBe('W-9 is closed. Open: W-1, W-2.')
    expect(refused(draft('manager', 'order', { to: 'orders', work: 'W-77' }))).toBe('no work item W-77. Open: W-1, W-2.')
    expect(refused(draft('manager', 'order', { to: 'orders', work: 'onboard' }))).toBe("onboard is the office's own work item: name an open work item.")
    expect(refused(draft('manager', 'order', { to: 'orders' }), ctxOf('manager', newLedger(), { crew: crewOf({ works: [] }) }))).toBe(
      'an order needs a work item: open one with the work tool first, then send the order with work=<id>.',
    )
  })

  test('a report needs a status', () => {
    expect(refused(draft('orders', 'report'))).toBe('a report needs status=done, blocked or partial.')
    expect(refused(draft('orders', 'report', { status: 'finished' as 'done' }))).toBe('a report needs status=done, blocked or partial.')

    for (const status of ['done', 'blocked', 'partial'] as const) expect(sent(draft('orders', 'report', { status })).status).toBe(status)
  })

  test('an escalate needs a category', () => {
    expect(refused(draft('orders', 'escalate'))).toBe('an escalate needs category=architecture, contract, blocked or scope.')

    for (const category of ['architecture', 'contract', 'blocked', 'scope'] as const) expect(sent(draft('payments', 'escalate', { category })).category).toBe(category)
  })

  test('a member naming a work it has no part in is refused', () => {
    expect(refused(draft('orders', 'ask', { to: 'payments', work: 'W-2' }))).toBe('you have no open order or ask in W-2: leave work out, or name W-1.')
    expect(refused(draft('orders', 'tell', { to: 'payments', work: 'W-2' }))).toBe('you have no open order or ask in W-2: leave work out, or name W-1.')
    expect(refused(draft('orders', 'escalate', { category: 'scope', work: 'W-2' }))).toBe('you have no open order or ask in W-2: leave work out, or name W-1.')
    expect(refused(draft('inventory', 'ask', { to: 'orders', work: 'W-1' }))).toBe('you have no open order or ask in W-1: leave work out.')
    expect(refused(draft('orders', 'ask', { to: 'payments', work: 'W-9' }))).toBe('W-9 is closed: leave work out.')
    expect(refused(draft('orders', 'ask', { to: 'payments', work: 'W-55' }))).toBe('no work item W-55: leave work out.')
  })

  test('a member may name a work in which an open ask is addressed to it', () => {
    const asked = fold(BASE, mail('or5', 'orders', 'inventory', 'ask', { work: 'W-1' }), CREW, 'orders')

    expect(sent(draft('inventory', 'ask', { to: 'payments', work: 'W-1' }), ctxOf('inventory', asked)).work).toBe('W-1')
    expect(sent(draft('inventory', 'tell', { to: 'payments', work: 'W-1' }), ctxOf('inventory', asked)).work).toBe('W-1')
  })

  test('the manager names any open work, and only an open one', () => {
    expect(sent(draft('manager', 'ask', { to: 'inventory', work: 'W-2' })).work).toBe('W-2')
    expect(refused(draft('manager', 'ask', { to: 'inventory', work: 'W-9' }))).toBe('W-9 is closed. Open: W-1, W-2.')
    expect(refused(draft('manager', 'tell', { to: 'inventory', work: 'onboard' }))).toBe("onboard is the office's own work item: name an open work item.")
  })

  test('attach and with only on an order', () => {
    expect(refused(draft('manager', 'tell', { to: 'orders', work: 'W-1', attach: ['work/W-1/PLAN.md'] }))).toBe('attach and with go on an order only: put it in the text.')
    expect(refused(draft('manager', 'ask', { to: 'orders', with: ['payments'] }))).toBe('attach and with go on an order only: put it in the text.')
  })

  test('attach: at most 3', () => {
    const files = ['work/W-1/PLAN.md', 'work/W-1/contracts/orders.md', 'work/W-1/contracts/payments.md']

    expect(sent(draft('manager', 'order', { to: 'orders', work: 'W-1', attach: files })).attach).toEqual(files)
    expect(refused(draft('manager', 'order', { to: 'orders', work: 'W-1', attach: [...files, 'work/W-1/notes.md'] }))).toBe('at most 3 attach files: merge them or put the rest in the text.')
    // The same file twice is one file.
    expect(sent(draft('manager', 'order', { to: 'orders', work: 'W-1', attach: [...files, './work/W-1/PLAN.md'] })).attach).toEqual(files)
  })

  test('attach: an office-relative path that stays under work/<that work>/', () => {
    const attach = (path: string): string => refused(draft('manager', 'order', { to: 'orders', work: 'W-1', attach: [path] }))

    expect(attach('work/W-1/contracts/orders.md')).toBe('')
    expect(attach('work\\W-1\\contracts\\orders.md')).toBe('')
    expect(attach('notes.md')).toBe('attach "notes.md" is not a file under work/W-1/: write it there and give its path from the office folder, like work/W-1/contracts/orders.md.')
    expect(attach('work/W-2/PLAN.md')).toContain('is not a file under work/W-1/')
    expect(attach('work/W-1/../../crew.json')).toContain('is not a file under work/W-1/')
    expect(attach('work/W-1/../W-2/PLAN.md')).toContain('is not a file under work/W-1/')
    expect(attach('/Users/b/crew/shop/work/W-1/PLAN.md')).toContain('is not a file under work/W-1/')
    expect(attach('C:\\crew\\shop\\work\\W-1\\PLAN.md')).toContain('is not a file under work/W-1/')
    expect(attach('~/crew/shop/work/W-1/PLAN.md')).toContain('is not a file under work/W-1/')
    expect(attach('.crew/host.json')).toContain('is not a file under work/W-1/')
    expect(attach('work/W-1')).toContain('is not a file under work/W-1/')
  })

  test('with: at most 4, each a member', () => {
    const crew = crewOf({ members: ['orders', 'payments', 'inventory', 'search', 'mail', 'users'].map(name => member(name, name.slice(0, 2))) })
    const ctx = ctxOf('manager', BASE, { crew })

    expect(sent(draft('manager', 'order', { to: 'orders', work: 'W-1', with: ['payments', 'inventory', 'search', 'mail'] }), ctx).with).toEqual(['payments', 'inventory', 'search', 'mail'])
    expect(refused(draft('manager', 'order', { to: 'payments', work: 'W-1', with: ['orders', 'inventory', 'search', 'mail', 'users'] }), ctx)).toBe('at most 4 names in with.')
    expect(refused(draft('manager', 'order', { to: 'orders', work: 'W-1', with: ['manager'] }))).toBe('with: no member named "manager". The team: orders, payments, inventory.')
    expect(refused(draft('manager', 'order', { to: 'orders', work: 'W-1', with: ['billing'] }))).toContain('with: no member named "billing".')
  })
})

describe('validate rule 4: a paused scope (PROTOCOL 4)', () => {
  const tight = crewOf({ policy: { ...POLICY, workMessageBudget: 4 } })
  // Four envelopes in W-1: the budget is reached and the scope is paused.
  const paused = folded(
    [
      order('m1', 'orders', 'W-1'),
      order('m2', 'payments', 'W-1'),
      mail('or1', 'orders', 'payments', 'ask', { work: 'W-1' }),
      mail('or2', 'orders', 'manager', 'escalate', { work: 'W-1', category: 'contract' }),
    ],
    tight,
  )
  const at = (from: string): SendCtx => ctxOf(from, paused, { crew: tight })
  const MEMBER = 'W-1 is paused: its message budget is used up and only report and reply go out. Decide with what you have and say so in your report.'
  const MANAGER = 'W-1 is paused: its message budget (4) is used up and only a reply goes out. Tell the boss: /crew budget W-1 +20 raises it.'

  test('the scope is paused', () => {
    expect(statsOf(paused, 'W-1')).toMatchObject({ total: 4, paused: true })
  })

  test('a report still passes', () => {
    expect(refused(draft('orders', 'report', { status: 'done' }), at('orders'))).toBe('')
    expect(refused(draft('payments', 'report', { status: 'blocked' }), at('payments'))).toBe('')
  })

  test('a reply still passes', () => {
    expect(refused(draft('payments', 'reply', { re: 'or1' }), at('payments'))).toBe('')
    expect(refused(draft('manager', 'reply', { re: 'or2' }), at('manager'))).toBe('')
  })

  test("a member's ask, tell and escalate are refused", () => {
    expect(refused(draft('orders', 'ask', { to: 'inventory' }), at('orders'))).toBe(MEMBER)
    expect(refused(draft('orders', 'tell', { to: 'inventory' }), at('orders'))).toBe(MEMBER)
    expect(refused(draft('payments', 'escalate', { category: 'scope' }), at('payments'))).toBe(MEMBER)
  })

  test("the manager's order, ask, tell and bounce are refused, with the command that raises the budget", () => {
    expect(refused(draft('manager', 'order', { to: 'inventory', work: 'W-1' }), at('manager'))).toBe(MANAGER)
    expect(refused(draft('manager', 'ask', { to: 'orders', work: 'W-1' }), at('manager'))).toBe(MANAGER)
    expect(refused(draft('manager', 'tell', { to: 'orders', work: 'W-1' }), at('manager'))).toBe(MANAGER)
    expect(refused(draft('manager', 'bounce', { re: 'or2', text: 'Ask payments.' }), at('manager'))).toBe(MANAGER)
  })

  test('envelopes from the office always pass', () => {
    expect(refused(draft('office', 'nudge', { to: 'orders', work: 'W-1' }), at('office'))).toBe('')
    expect(refused(draft('office', 'notice', { to: 'manager', work: 'W-1' }), at('office'))).toBe('')
    expect(refused(draft('office', 'order', { to: 'inventory', work: 'W-1' }), at('office'))).toBe('')
    // Written by the office in a seat's name.
    expect(refused({ from: 'orders', kind: 'report', work: 'W-1', re: 'm1', status: 'blocked', text: 'stopped without reporting', auto: true }, at('office'))).toBe('')
  })

  test('another scope is not paused', () => {
    expect(refused(draft('manager', 'order', { to: 'inventory', work: 'W-2' }), at('manager'))).toBe('')
    expect(refused(draft('inventory', 'tell', { to: 'orders' }), at('inventory'))).toBe('')
  })

  test('the pause is judged before the budgets and the duplicate rule', () => {
    const recent = [mail('or1', 'orders', 'payments', 'ask', { work: 'W-1' })]

    expect(refused(draft('orders', 'ask', { to: 'payments', text: 'ask or1' }), ctxOf('orders', paused, { crew: tight, recent }))).toBe(MEMBER)
  })

  test('rule 3 is judged before the pause', () => {
    expect(refused(draft('orders', 'escalate'), at('orders'))).toBe('an escalate needs category=architecture, contract, blocked or scope.')
  })

  test('once the boss raised the budget, mail passes again', () => {
    expect(refused(draft('orders', 'ask', { to: 'inventory' }), ctxOf('orders', unpause(paused, 'W-1'), { crew: tight }))).toBe('')
  })

  test('envelopes the office has not read yet can pause the scope', () => {
    const quiet = folded([order('m1', 'orders', 'W-1'), order('m2', 'payments', 'W-1')], tight)
    const recent = [mail('or1', 'orders', 'payments', 'tell', { work: 'W-1' }), mail('or2', 'orders', 'inventory', 'tell', { work: 'W-1' })]

    expect(refused(draft('orders', 'tell', { to: 'inventory', text: 'a third thing' }), ctxOf('orders', quiet, { crew: tight }))).toBe('')
    expect(refused(draft('orders', 'tell', { to: 'inventory', text: 'a third thing' }), ctxOf('orders', quiet, { crew: tight, recent }))).toBe(MEMBER)
  })
})

describe('validate rule 4: the day scope (PROTOCOL 4 Totals)', () => {
  const tight = crewOf({ policy: { ...POLICY, workMessageBudget: 2 } })
  // Two envelopes that name no work on 2026-11-10: that day's scope is paused. pa1 stays open for inventory.
  const monday = folded([mail('in1', 'inventory', 'payments', 'tell'), mail('pa1', 'payments', 'inventory', 'ask')], tight)
  const tuesday = (from: string, ledger: Ledger = monday): SendCtx => ctxOf(from, ledger, { crew: tight, now: NOW + DAY })
  const MEMBER = "today's mail outside a work item is paused: its message budget is used up and only report and reply go out. Decide with what you have and say so in your report."

  test('mail without a work is refused once the day is paused', () => {
    expect(statsOf(monday, 'day:2026-11-10').paused).toBe(true)
    expect(refused(draft('inventory', 'tell', { to: 'orders' }), ctxOf('inventory', monday, { crew: tight }))).toBe(MEMBER)
  })

  test('day-scope pause carried to the next day', () => {
    expect(refused(draft('inventory', 'tell', { to: 'orders' }), tuesday('inventory'))).toBe(MEMBER)
    expect(refused(draft('inventory', 'ask', { to: 'orders' }), tuesday('inventory'))).toBe(MEMBER)
    expect(refused(draft('inventory', 'escalate', { category: 'scope' }), tuesday('inventory'))).toBe(MEMBER)
    expect(refused(draft('manager', 'tell', { to: 'orders' }), tuesday('manager'))).toBe(
      "today's mail outside a work item is paused: its message budget (2) is used up and only a reply goes out. Tell the boss: /crew budget today +20 raises it.",
    )
  })

  test('carried on over days on which nothing was sent', () => {
    expect(refused(draft('inventory', 'tell', { to: 'orders' }), ctxOf('inventory', monday, { crew: tight, now: NOW + 5 * DAY }))).toBe(MEMBER)
  })

  test('a reply still passes the next day', () => {
    expect(refused(draft('inventory', 'reply', { re: 'pa1' }), tuesday('inventory'))).toBe('')
  })

  test('mail in a work item is not touched by the day', () => {
    const working = fold(monday, order('m1', 'orders', 'W-1'), tight, 'manager')

    expect(refused(draft('orders', 'tell', { to: 'payments' }), tuesday('orders', working))).toBe('')
    expect(refused(draft('manager', 'tell', { to: 'orders', work: 'W-1' }), tuesday('manager', working))).toBe('')
  })

  test('cleared by the boss, the day is open again', () => {
    expect(refused(draft('inventory', 'tell', { to: 'orders' }), tuesday('inventory', unpause(monday, 'day:2026-11-11')))).toBe('')
  })
})

describe('validate rule 5: budgets in the scope (PROTOCOL 4)', () => {
  const working = [order('m1', 'orders', 'W-1'), order('m2', 'payments', 'W-1')]

  test('ask: asks between the two seats, both directions, below askBudgetPerPair (6)', () => {
    // Three asks each way, every one answered.
    const six = folded([
      ...working,
      mail('or1', 'orders', 'payments', 'ask', { work: 'W-1' }),
      mail('pa1', 'payments', 'orders', 'reply', { work: 'W-1', re: 'or1' }),
      mail('pa2', 'payments', 'orders', 'ask', { work: 'W-1' }),
      mail('or2', 'orders', 'payments', 'reply', { work: 'W-1', re: 'pa2' }),
      mail('or3', 'orders', 'payments', 'ask', { work: 'W-1' }),
      mail('pa3', 'payments', 'orders', 'reply', { work: 'W-1', re: 'or3' }),
      mail('pa4', 'payments', 'orders', 'ask', { work: 'W-1' }),
      mail('or4', 'orders', 'payments', 'reply', { work: 'W-1', re: 'pa4' }),
      mail('or5', 'orders', 'payments', 'ask', { work: 'W-1' }),
      mail('pa5', 'payments', 'orders', 'reply', { work: 'W-1', re: 'or5' }),
    ])
    const full = folded([mail('pa6', 'payments', 'orders', 'ask', { work: 'W-1' }), mail('or6', 'orders', 'payments', 'reply', { work: 'W-1', re: 'pa6' })], CREW, six)
    const reason = (who: string): string => `no more asks between you and ${who} in W-1 (6 of 6): decide with what you have and state the assumption in your report, or escalate.`

    expect(refused(draft('orders', 'ask', { to: 'payments' }), ctxOf('orders', six))).toBe('')
    expect(refused(draft('orders', 'ask', { to: 'payments' }), ctxOf('orders', full))).toBe(reason('payments'))
    expect(refused(draft('payments', 'ask', { to: 'orders' }), ctxOf('payments', full))).toBe(reason('orders'))
    // Another pair and another scope have budgets of their own.
    expect(refused(draft('orders', 'ask', { to: 'inventory' }), ctxOf('orders', full))).toBe('')
    expect(refused(draft('manager', 'ask', { to: 'orders', work: 'W-1' }), ctxOf('manager', full))).toBe('')
    expect(refused(draft('manager', 'ask', { to: 'orders' }), ctxOf('manager', full))).toBe('')
  })

  test('ask: open asks sender → recipient below maxOpenAsksPerPair (2)', () => {
    const one = folded([...working, mail('or1', 'orders', 'payments', 'ask', { work: 'W-1' })])
    const two = fold(one, mail('or2', 'orders', 'payments', 'ask', { work: 'W-1' }), CREW, 'orders')
    const answered = fold(two, mail('pa1', 'payments', 'orders', 'reply', { work: 'W-1', re: 'or1' }), CREW, 'payments')

    expect(refused(draft('orders', 'ask', { to: 'payments' }), ctxOf('orders', one))).toBe('')
    expect(refused(draft('orders', 'ask', { to: 'payments' }), ctxOf('orders', two))).toBe(
      'payments still owes you 2 answers in W-1: end your turn and wait, or decide with what you have and state the assumption in your report, or escalate.',
    )
    // The other direction and another colleague are not held up by it.
    expect(refused(draft('payments', 'ask', { to: 'orders' }), ctxOf('payments', two))).toBe('')
    expect(refused(draft('orders', 'ask', { to: 'inventory' }), ctxOf('orders', two))).toBe('')
    expect(refused(draft('orders', 'ask', { to: 'payments' }), ctxOf('orders', answered))).toBe('')
  })

  test("ask: the manager's refusals name the boss, not a report", () => {
    const two = folded([...working, mail('m3', 'manager', 'orders', 'ask', { work: 'W-1' }), mail('m4', 'manager', 'orders', 'ask', { work: 'W-1' })])
    const crew = crewOf({ policy: { ...POLICY, askBudgetPerPair: 2, maxOpenAsksPerPair: 5 } })

    expect(refused(draft('manager', 'ask', { to: 'orders', work: 'W-1' }), ctxOf('manager', two))).toBe('orders still owes you 2 answers in W-1: wait for them, or decide with what you have.')
    expect(refused(draft('manager', 'ask', { to: 'orders', work: 'W-1' }), ctxOf('manager', two, { crew }))).toBe(
      'no more asks between you and orders in W-1 (2 of 2): decide with what you have, or tell the boss what is stuck.',
    )
  })

  test('tell: tells sender → recipient below tellBudgetPerPair (4)', () => {
    const three = folded([...working, ...[1, 2, 3].map(n => mail(`or${n}`, 'orders', 'payments', 'tell', { work: 'W-1' }))])
    const four = fold(three, mail('or4', 'orders', 'payments', 'tell', { work: 'W-1' }), CREW, 'orders')

    expect(refused(draft('orders', 'tell', { to: 'payments' }), ctxOf('orders', three))).toBe('')
    expect(refused(draft('orders', 'tell', { to: 'payments' }), ctxOf('orders', four))).toBe('no more tells to payments in W-1 (4 of 4): put what matters in your report.')
    // One way only: the other direction and another colleague have their own.
    expect(refused(draft('payments', 'tell', { to: 'orders' }), ctxOf('payments', four))).toBe('')
    expect(refused(draft('orders', 'tell', { to: 'inventory' }), ctxOf('orders', four))).toBe('')
  })

  test("tell: the manager's refusal", () => {
    const four = folded([...working, ...[3, 4, 5, 6].map(n => mail(`m${n}`, 'manager', 'orders', 'tell', { work: 'W-1' }))])

    expect(refused(draft('manager', 'tell', { to: 'orders', work: 'W-1' }), ctxOf('manager', four))).toBe('no more tells to orders in W-1 (4 of 4): put what matters in an order, or tell the boss what is stuck.')
    expect(refused(draft('manager', 'tell', { to: 'orders', work: 'W-2' }), ctxOf('manager', four))).toBe('')
  })

  test('escalate: by the sender below escalateBudget (3), answered or not', () => {
    const raised = (n: number): Envelope[] => [mail(`or${n}`, 'orders', 'manager', 'escalate', { work: 'W-1', category: 'contract' }), mail(`m${n + 10}`, 'manager', 'orders', 'reply', { work: 'W-1', re: `or${n}` })]
    const two = folded([...working, ...raised(1), ...raised(2)])
    const three = folded(raised(3), CREW, two)

    expect(refused(draft('orders', 'escalate', { category: 'scope' }), ctxOf('orders', two))).toBe('')
    expect(refused(draft('orders', 'escalate', { category: 'scope' }), ctxOf('orders', three))).toBe(
      'no more escalations in W-1 (3 of 3): decide with what you have and state the assumption in your report, or report blocked.',
    )
    expect(refused(draft('payments', 'escalate', { category: 'scope' }), ctxOf('payments', three))).toBe('')
  })

  test('order: orders to one member in one work below orderBudget (4) — "tell the boss what is stuck"', () => {
    const three = folded([1, 2, 3].map(n => order(`m${n}`, 'orders', 'W-1')))
    const four = fold(three, order('m4', 'orders', 'W-1'), CREW, 'manager')

    expect(refused(draft('manager', 'order', { to: 'orders', work: 'W-1' }), ctxOf('manager', three))).toBe('')
    expect(refused(draft('manager', 'order', { to: 'orders', work: 'W-1' }), ctxOf('manager', four))).toBe('no more orders to orders in W-1 (4 of 4): tell the boss what is stuck.')
    // Another member and another work have their own.
    expect(refused(draft('manager', 'order', { to: 'payments', work: 'W-1' }), ctxOf('manager', four))).toBe('')
    expect(refused(draft('manager', 'order', { to: 'orders', work: 'W-2' }), ctxOf('manager', four))).toBe('')
  })

  test('budgets are counted per scope: mail without a work has the day as its scope', () => {
    const today = folded([1, 2, 3, 4].map(n => mail(`in${n}`, 'inventory', 'orders', 'tell', { ts: NOW - n * MIN })))

    expect(refused(draft('inventory', 'tell', { to: 'orders' }), ctxOf('inventory', today))).toBe('no more tells to orders today outside a work item (4 of 4): put what matters in your report.')
    // A new day is a new scope.
    expect(refused(draft('inventory', 'tell', { to: 'orders' }), ctxOf('inventory', today, { now: NOW + DAY }))).toBe('')
  })

  test('the budgets come from the policy', () => {
    const none = crewOf({ policy: { ...POLICY, tellBudgetPerPair: 0, escalateBudget: 0, orderBudget: 0, askBudgetPerPair: 0 } })
    const ledger = folded(working)

    expect(refused(draft('orders', 'tell', { to: 'payments' }), ctxOf('orders', ledger, { crew: none }))).toContain('no more tells to payments in W-1 (0 of 0)')
    expect(refused(draft('orders', 'ask', { to: 'payments' }), ctxOf('orders', ledger, { crew: none }))).toContain('no more asks between you and payments in W-1 (0 of 0)')
    expect(refused(draft('orders', 'escalate', { category: 'scope' }), ctxOf('orders', ledger, { crew: none }))).toContain('no more escalations in W-1 (0 of 0)')
    expect(refused(draft('manager', 'order', { to: 'inventory', work: 'W-1' }), ctxOf('manager', ledger, { crew: none }))).toContain('no more orders to inventory in W-1 (0 of 0)')
  })

  test('report, reply and bounce have no budget', () => {
    const crew = crewOf({ policy: { ...POLICY, tellBudgetPerPair: 0, escalateBudget: 0, orderBudget: 0, askBudgetPerPair: 0, maxOpenAsksPerPair: 0 } })

    expect(refused(draft('orders', 'report', { status: 'partial' }), ctxOf('orders', BASE, { crew }))).toBe('')
    expect(refused(draft('payments', 'reply', { re: 'or1' }), ctxOf('payments', BASE, { crew }))).toBe('')
    expect(refused(draft('manager', 'bounce', { re: 'or2' }), ctxOf('manager', BASE, { crew }))).toBe('')
  })
})

describe('validate: envelopes the ledger has not ingested are folded first (PROTOCOL 4)', () => {
  const office = folded([order('m1', 'orders', 'W-1'), order('m2', 'payments', 'W-1')])
  const asks = [mail('or1', 'orders', 'payments', 'ask', { work: 'W-1', text: 'first' }), mail('or2', 'orders', 'payments', 'ask', { work: 'W-1', text: 'second' })]

  test('two asks sent in one run count as two', () => {
    expect(office.seq.orders).toBeUndefined()
    expect(refused(draft('orders', 'ask', { to: 'payments', text: 'third' }), ctxOf('orders', office, { recent: asks }))).toBe(
      'payments still owes you 2 answers in W-1: end your turn and wait, or decide with what you have and state the assumption in your report, or escalate.',
    )
    // One unread ask leaves room for one more.
    expect(refused(draft('orders', 'ask', { to: 'payments', text: 'third' }), ctxOf('orders', office, { recent: asks.slice(0, 1) }))).toBe('')
  })

  test('they count toward the pair budget too', () => {
    const crew = crewOf({ policy: { ...POLICY, askBudgetPerPair: 2, maxOpenAsksPerPair: 9 } })

    expect(refused(draft('orders', 'ask', { to: 'payments', text: 'third' }), ctxOf('orders', office, { crew, recent: asks }))).toContain('no more asks between you and payments in W-1 (2 of 2)')
    expect(refused(draft('orders', 'ask', { to: 'payments', text: 'third' }), ctxOf('orders', office, { crew, recent: asks.slice(0, 1) }))).toBe('')
  })

  test('an envelope the office has already ingested is not counted twice', () => {
    const crew = crewOf({ policy: { ...POLICY, askBudgetPerPair: 3, maxOpenAsksPerPair: 9 } })
    const read = folded(asks, CREW, office)

    expect(read.seq.orders).toBe(2)
    expect(refused(draft('orders', 'ask', { to: 'payments', text: 'third' }), ctxOf('orders', read, { crew, recent: asks }))).toBe('')
    // Ingested up to or1: only or2 is folded in.
    const half = fold(office, asks[0] as Envelope, CREW, 'orders')

    expect(refused(draft('orders', 'ask', { to: 'payments', text: 'third' }), ctxOf('orders', half, { crew, recent: asks }))).toBe('')
    expect(refused(draft('orders', 'ask', { to: 'payments', text: 'fourth' }), ctxOf('orders', half, { crew, recent: [...asks, mail('or3', 'orders', 'payments', 'ask', { work: 'W-1', text: 'third' })] }))).toContain('(3 of 3)')
  })

  test('unread tells and escalations count toward their budgets', () => {
    const tells = [1, 2, 3, 4].map(n => mail(`or${n}`, 'orders', 'payments', 'tell', { work: 'W-1', text: `fact ${n}` }))
    const raised = [1, 2, 3].map(n => mail(`or${n}`, 'orders', 'manager', 'escalate', { work: 'W-1', category: 'scope', text: `question ${n}` }))

    expect(refused(draft('orders', 'tell', { to: 'payments' }), ctxOf('orders', office, { recent: tells }))).toBe('no more tells to payments in W-1 (4 of 4): put what matters in your report.')
    expect(refused(draft('orders', 'escalate', { category: 'scope' }), ctxOf('orders', office, { recent: raised }))).toContain('no more escalations in W-1 (3 of 3)')
  })

  test("the manager's unread orders count toward the order budget", () => {
    const orders = [3, 4, 5].map(n => order(`m${n}`, 'orders', 'W-1', { text: `revision ${n}` }))

    expect(refused(draft('manager', 'order', { to: 'orders', work: 'W-1' }), ctxOf('manager', office, { recent: orders }))).toBe('no more orders to orders in W-1 (4 of 4): tell the boss what is stuck.')
    expect(refused(draft('manager', 'order', { to: 'orders', work: 'W-1' }), ctxOf('manager', office, { recent: orders.slice(0, 2) }))).toBe('')
  })

  test('an unread report closes its order for the sends that follow', () => {
    const recent = [mail('or1', 'orders', 'manager', 'report', { work: 'W-1', status: 'done', re: 'm1' })]

    expect(refused(draft('orders', 'report', { status: 'done' }), ctxOf('orders', office, { recent }))).toBe('you have no open order: there is nothing to report.')
    expect(refused(draft('orders', 'ask', { to: 'payments', work: 'W-1' }), ctxOf('orders', office, { recent }))).toBe('you have no open order or ask in W-1: leave work out.')
    expect('work' in sent(draft('orders', 'ask', { to: 'payments' }), ctxOf('orders', office, { recent }))).toBe(false)
  })

  test('an unread envelope the office would skip is skipped here too', () => {
    // A line that fails the re-check (a member cannot order) changes no count.
    const recent = [mail('or1', 'orders', 'payments', 'order', { work: 'W-1' }), mail('or2', 'orders', 'payments', 'ask', { work: 'W-1', text: 'first' })]

    expect(refused(draft('orders', 'ask', { to: 'payments', text: 'second' }), ctxOf('orders', office, { recent }))).toBe('')
    expect(refused(draft('orders', 'ask', { to: 'payments', text: 'third' }), ctxOf('orders', office, { recent: [...recent, mail('or3', 'orders', 'payments', 'ask', { work: 'W-1', text: 'second' })] }))).toContain('payments still owes you 2 answers')
  })

  test('the lines of an outbox are the owner\'s, whatever from they carry', () => {
    const recent = [mail('or1', 'payments', 'inventory', 'ask', { work: 'W-1', text: 'first' }), mail('or2', 'payments', 'inventory', 'ask', { work: 'W-1', text: 'second' })]

    expect(refused(draft('orders', 'ask', { to: 'inventory', text: 'third' }), ctxOf('orders', office, { recent }))).toContain('inventory still owes you 2 answers')
  })

  test('recent is folded in the order of n, however it was handed in', () => {
    const recent = [mail('or2', 'orders', 'manager', 'report', { work: 'W-1', status: 'done', re: 'm1' }), mail('or1', 'orders', 'payments', 'ask', { work: 'W-1' })]

    // or1 (an ask in W-1) is folded while the order is still open, then the report closes it.
    expect(refused(draft('orders', 'ask', { to: 'payments', text: 'again?' }), ctxOf('orders', office, { recent }))).toBe('')
    expect(refused(draft('orders', 'report', { status: 'done' }), ctxOf('orders', office, { recent }))).toBe('you have no open order: there is nothing to report.')
  })

  test('validate changes nothing it was given', () => {
    const ctx = frozen(ctxOf('orders', JSON.parse(JSON.stringify(office)) as Ledger, { crew: crewOf(), recent: asks.map(env => ({ ...env })) }))

    expect(refused(frozen(draft('orders', 'ask', { to: 'payments', text: 'third' })), ctx)).toContain('still owes you 2 answers')
    expect(ctx.ledger.open).toHaveLength(2)
    expect(ctx.ledger.seq).toEqual({ manager: 2 })
  })
})

describe('validate rule 6: duplicates (PROTOCOL 4) — ask, tell, escalate only', () => {
  const ASKED = mail('or1', 'orders', 'payments', 'ask', { work: 'W-1', text: 'How do refunds settle?' })
  const ledger = folded([order('m1', 'orders', 'W-1'), order('m2', 'payments', 'W-1'), ASKED])

  test('ask: same from, to, kind, scope and normalised text as one sent today → "already sent as #id"', () => {
    const ctx = ctxOf('orders', ledger, { recent: [ASKED] })

    expect(refused(draft('orders', 'ask', { to: 'payments', text: 'How do refunds settle?' }), ctx)).toBe('already sent as #or1: the answer wakes you, end your turn.')
    expect(refused(draft('orders', 'ask', { to: 'payments', text: '  how do\n REFUNDS   settle?  ' }), ctx)).toBe('already sent as #or1: the answer wakes you, end your turn.')
  })

  test('ask: another text, recipient or work is no duplicate', () => {
    const two = fold(ledger, order('m3', 'orders', 'W-2'), CREW, 'manager')
    const ctx = ctxOf('orders', two, { recent: [ASKED] })

    expect(refused(draft('orders', 'ask', { to: 'payments', work: 'W-1', text: 'How do refunds settle in EUR?' }), ctx)).toBe('')
    expect(refused(draft('orders', 'ask', { to: 'inventory', work: 'W-1', text: 'How do refunds settle?' }), ctx)).toBe('')
    expect(refused(draft('orders', 'ask', { to: 'payments', work: 'W-2', text: 'How do refunds settle?' }), ctx)).toBe('')
    // Another kind with the same words.
    expect(refused(draft('orders', 'tell', { to: 'payments', work: 'W-1', text: 'How do refunds settle?' }), ctx)).toBe('')
  })

  test('ask: one that was answered says so', () => {
    const answered = fold(ledger, mail('pa1', 'payments', 'orders', 'reply', { work: 'W-1', re: 'or1' }), CREW, 'payments')

    expect(refused(draft('orders', 'ask', { to: 'payments', text: 'How do refunds settle?' }), ctxOf('orders', answered, { recent: [ASKED] }))).toBe('already sent as #or1 and answered: work with that answer.')
  })

  test('ask: one sent in this very run, not yet read by the office', () => {
    const office = folded([order('m1', 'orders', 'W-1'), order('m2', 'payments', 'W-1')])

    expect(refused(draft('orders', 'ask', { to: 'payments', text: 'How do refunds settle?' }), ctxOf('orders', office, { recent: [ASKED] }))).toBe('already sent as #or1: the answer wakes you, end your turn.')
  })

  test('tell: today', () => {
    const told = mail('or2', 'orders', 'payments', 'tell', { work: 'W-1', text: 'POST /orders is live.' })
    const ctx = ctxOf('orders', fold(ledger, told, CREW, 'orders'), { recent: [ASKED, told] })

    expect(refused(draft('orders', 'tell', { to: 'payments', text: 'post /orders is live.' }), ctx)).toBe('already sent as #or2.')
    expect(refused(draft('orders', 'tell', { to: 'inventory', text: 'POST /orders is live.' }), ctx)).toBe('')
  })

  test('escalate: today', () => {
    const raised = mail('or2', 'orders', 'manager', 'escalate', { work: 'W-1', category: 'contract', text: 'Who owns the refund ledger?' })
    const ctx = ctxOf('orders', fold(ledger, raised, CREW, 'orders'), { recent: [raised] })

    expect(refused(draft('orders', 'escalate', { category: 'scope', text: 'Who owns the refund ledger?' }), ctx)).toBe('already sent as #or2: the answer wakes you, end your turn.')
    expect(refused(draft('orders', 'escalate', { category: 'scope', text: 'Who owns the payout ledger?' }), ctx)).toBe('')
  })

  test('yesterday: a duplicate in a work item', () => {
    const old = { ...ASKED, ts: NOW - DAY }
    const ctx = ctxOf('orders', folded([order('m1', 'orders', 'W-1'), order('m2', 'payments', 'W-1'), old]), { recent: [old] })

    expect(refused(draft('orders', 'ask', { to: 'payments', text: 'How do refunds settle?' }), ctx)).toBe('already sent as #or1: the answer wakes you, end your turn.')
  })

  test('yesterday: a duplicate without a work, although the day scope is a new one', () => {
    const tell = mail('in1', 'inventory', 'orders', 'tell', { ts: NOW - DAY, text: 'Stock sync runs at noon.' })
    const ask = mail('in2', 'inventory', 'orders', 'ask', { ts: NOW - DAY, text: 'Which SKU format?' })
    const raised = mail('in3', 'inventory', 'manager', 'escalate', { ts: NOW - DAY, category: 'scope', text: 'Is returns in scope?' })
    const ctx = ctxOf('inventory', folded([tell, ask, raised]), { recent: [tell, ask, raised] })

    expect(refused(draft('inventory', 'tell', { to: 'orders', text: 'Stock sync runs at noon.' }), ctx)).toBe('already sent as #in1.')
    expect(refused(draft('inventory', 'ask', { to: 'orders', text: 'Which SKU format?' }), ctx)).toBe('already sent as #in2: the answer wakes you, end your turn.')
    expect(refused(draft('inventory', 'escalate', { category: 'scope', text: 'Is returns in scope?' }), ctx)).toBe('already sent as #in3: the answer wakes you, end your turn.')
  })

  test('older than yesterday is no duplicate', () => {
    const tell = mail('in1', 'inventory', 'orders', 'tell', { ts: NOW - 2 * DAY, text: 'Stock sync runs at noon.' })

    expect(refused(draft('inventory', 'tell', { to: 'orders', text: 'Stock sync runs at noon.' }), ctxOf('inventory', folded([tell]), { recent: [tell] }))).toBe('')
  })

  test('mail in a work and mail without one are not the same scope', () => {
    const tell = mail('in1', 'inventory', 'orders', 'tell', { text: 'Stock sync runs at noon.' })
    const working = folded([tell, order('m1', 'inventory', 'W-1')])

    // inventory now has an order: the same words are sent in W-1.
    expect(sent(draft('inventory', 'tell', { to: 'orders', text: 'Stock sync runs at noon.' }), ctxOf('inventory', working, { recent: [tell] })).work).toBe('W-1')
  })

  test('the rule does not apply to reply: the same short answer to two asks passes', () => {
    const second = mail('or2', 'orders', 'payments', 'ask', { work: 'W-1', text: 'And in EUR?' })
    const yes = mail('pa1', 'payments', 'orders', 'reply', { work: 'W-1', re: 'or1', text: 'Yes.' })
    const ctx = ctxOf('payments', folded([second, yes], CREW, ledger), { recent: [yes] })

    expect(sent(draft('payments', 'reply', { re: 'or2', text: 'Yes.' }), ctx)).toMatchObject({ to: 'orders', re: 'or2', text: 'Yes.' })
  })

  test('the rule does not apply to report: the same words on the same order pass', () => {
    const first = mail('or2', 'orders', 'manager', 'report', { work: 'W-1', status: 'partial', re: 'm1', text: 'Half of it is in.' })
    const ctx = ctxOf('orders', fold(ledger, first, CREW, 'orders'), { recent: [ASKED, first] })

    expect(refused(draft('orders', 'report', { status: 'partial', text: 'Half of it is in.' }), ctx)).toBe('')
    expect(refused(draft('orders', 'report', { status: 'done', text: 'Half of it is in.' }), ctx)).toBe('')
  })

  test('the rule does not apply to order or bounce', () => {
    const first = order('m3', 'inventory', 'W-1', { text: 'Add stock holds.' })
    const raised = [mail('or2', 'orders', 'manager', 'escalate', { work: 'W-1', category: 'scope' }), mail('pa2', 'payments', 'manager', 'escalate', { work: 'W-1', category: 'scope' })]
    const bounced = mail('m4', 'manager', 'orders', 'bounce', { work: 'W-1', re: 'or2', text: 'Take this to inventory directly.' })
    const ctx = ctxOf('manager', folded([first, ...raised, bounced], CREW, ledger), { recent: [first, bounced] })

    expect(refused(draft('manager', 'order', { to: 'inventory', work: 'W-1', text: 'Add stock holds.' }), ctx)).toBe('')
    expect(refused(draft('manager', 'bounce', { re: 'pa2', text: '', colleague: 'inventory' }), ctx)).toBe('')
  })

  test('the budgets are judged before the duplicate rule', () => {
    const tells = [1, 2, 3, 4].map(n => mail(`or${n + 1}`, 'orders', 'payments', 'tell', { work: 'W-1', text: 'same words' }))

    expect(refused(draft('orders', 'tell', { to: 'payments', text: 'same words' }), ctxOf('orders', folded(tells, CREW, ledger), { recent: tells }))).toContain('no more tells to payments')
  })
})

describe('reports with re (PROTOCOL 3 Reports)', () => {
  const write = (ready: Ready, id: string): Envelope => ({ ...ready, id, n: Number(/\d+$/.exec(id)?.[0] ?? 0), ts: NOW })

  test('the current order: the report names it, and folding it closes the order', () => {
    const report = write(sent(draft('orders', 'report', { status: 'done' })), 'or9')
    const ledger = fold(BASE, report, CREW, 'orders')

    expect(report.re).toBe('m1')
    expect(ledger.open.some(item => item.id === 'm1')).toBe(false)
    expect(ledger.doneOrders).toEqual(['m1'])
  })

  test('a replaced order: the report is accepted and filed, and the open order stays as it is', () => {
    // The manager revised the order while orders worked on m1; the run read m1 and says so.
    const replaced = fold(BASE, order('m7', 'orders', 'W-1'), CREW, 'manager')
    const report = write(sent(draft('orders', 'report', { status: 'done', re: 'm1' }), ctxOf('orders', replaced)), 'or9')
    const ledger = fold(replaced, report, CREW, 'orders')

    expect(report).toMatchObject({ to: 'manager', work: 'W-1', re: 'm1' })
    expect(ledger.open.find(item => item.kind === 'order' && item.to === 'orders')).toMatchObject({ id: 'm7', reminded: false })
    expect(ledger.open.find(item => item.id === 'm7')?.state).toBeUndefined()
    expect(ledger.doneOrders).toEqual([])
    // The revised order is still to be reported on.
    expect(sent(draft('orders', 'report', { status: 'done' }), ctxOf('orders', ledger, { recent: [report] })).re).toBe('m7')
  })

  // PROTOCOL 3 Reports: "`re` is filled by the tool: the id of the order for that work last delivered to the sender."
  // In a run the office started the tool knows what the run was handed (`batch`, the ids of host.json `inflight`).
  test('the tool fills re from what the run read: an order that replaced it mid-run is not closed by the report', () => {
    // The run was started with m1; the manager revised the order while orders worked. The model types no re.
    const replaced = fold(BASE, order('m7', 'orders', 'W-1'), CREW, 'manager')
    const ctx = ctxOf('orders', replaced, { batch: ['m1', 'm3'] })
    const report = write(sent(draft('orders', 'report', { status: 'done', text: 'Done (the first task).' }), ctx), 'or9')
    const ledger = fold(replaced, report, CREW, 'orders')

    expect(report).toMatchObject({ to: 'manager', work: 'W-1', re: 'm1', status: 'done' })
    expect(ledger.open.find(item => item.kind === 'order' && item.to === 'orders')).toMatchObject({ id: 'm7', reminded: false })
    expect(ledger.open.find(item => item.id === 'm7')?.state).toBeUndefined()
    expect(ledger.doneOrders).toEqual([])
    expect(reportIsCurrent(ledger, report)).toBe(false)
    // A blocked report on the old order does not mark the new one either.
    const blocked = write(sent(draft('orders', 'report', { status: 'blocked', text: 'No database.' }), ctx), 'or9')

    expect(fold(replaced, blocked, CREW, 'orders').open.find(item => item.id === 'm7')?.state).toBeUndefined()
  })

  test('the tool fills re from what the run read: an order read in an earlier run and replaced during this one', () => {
    // m1 was delivered by an earlier run; this run was woken by other mail (o4), and m7 replaced m1 while it worked.
    const read = deliver(BASE, [order('m1', 'orders', 'W-1')], 'orders', T0 + 30 * MIN)
    const replaced = fold(read, order('m7', 'orders', 'W-1'), CREW, 'manager')

    expect(sent(draft('orders', 'report', { status: 'done' }), ctxOf('orders', replaced, { batch: ['o4'] })).re).toBe('m1')
  })

  test('the tool fills re from what the run read: the replacing order itself, once it was in a batch or delivered', () => {
    const replaced = fold(BASE, order('m7', 'orders', 'W-1'), CREW, 'manager')

    // The run was started with the replacing order.
    expect(sent(draft('orders', 'report', { status: 'done' }), ctxOf('orders', replaced, { batch: ['m7'] })).re).toBe('m7')
    // An earlier run read it; this one was woken by a nudge.
    expect(sent(draft('orders', 'report', { status: 'done' }), ctxOf('orders', deliver(replaced, [order('m7', 'orders', 'W-1')], 'orders', NOW - MIN), { batch: ['o5'] })).re).toBe('m7')
    // The plain case: the run read the one order there is.
    expect(sent(draft('orders', 'report', { status: 'done' }), ctxOf('orders', BASE, { batch: ['m1'] })).re).toBe('m1')
  })

  test('the tool fills re from what the run read: of several orders replaced in a row, the newest one the member read', () => {
    // m1 in the batch, then m7 and m8 while it worked: it read m1.
    const twice = folded([order('m7', 'orders', 'W-1'), order('m8', 'orders', 'W-1')], CREW, BASE)

    expect(sent(draft('orders', 'report', { status: 'done' }), ctxOf('orders', twice, { batch: ['m1'] })).re).toBe('m1')

    // m1 read by an earlier run, m7 in this run's batch, m8 while it worked: it read m7.
    const read = deliver(BASE, [order('m1', 'orders', 'W-1')], 'orders', T0 + 30 * MIN)
    const later = folded([order('m7', 'orders', 'W-1'), order('m8', 'orders', 'W-1')], CREW, read)

    expect(sent(draft('orders', 'report', { status: 'done' }), ctxOf('orders', later, { batch: ['m7'] })).re).toBe('m7')
    expect(fold(later, write(sent(draft('orders', 'report', { status: 'done' }), ctxOf('orders', later, { batch: ['m7'] })), 'or9'), CREW, 'orders').open.some(item => item.id === 'm8')).toBe(true)
  })

  test('an order that arrived during the run and replaced nothing cannot be reported on yet', () => {
    // orders reported m1 done; a new order for the same work arrived while the run went on.
    const first = write(sent(draft('orders', 'report', { status: 'done' }), ctxOf('orders', BASE, { batch: ['m1'] })), 'or9')
    const again = fold(fold(BASE, first, CREW, 'orders'), order('m7', 'orders', 'W-1'), CREW, 'manager')
    const reason = refused(draft('orders', 'report', { status: 'done', text: 'Also added tests.' }), ctxOf('orders', again, { batch: ['m1'], recent: [first] }))

    expect(reason).toBe('#m7, a new order in W-1, has not reached you yet: end your turn, it wakes you.')
    expect(fold(fold(BASE, first, CREW, 'orders'), order('m7', 'orders', 'W-1'), CREW, 'manager').open.some(item => item.id === 'm7')).toBe(true)
    // Typing the id the refusal names does not get past it: the order would be closed unread.
    expect(refused(draft('orders', 'report', { status: 'done', re: 'm7', text: 'Also added tests.' }), ctxOf('orders', again, { batch: ['m1'], recent: [first] }))).toBe(reason)
    expect(refused(draft('orders', 'report', { status: 'done', re: '#m7', text: 'Done as well.' }), ctxOf('orders', again, { batch: ['m1'], recent: [first] }))).toBe(reason)
    // Once it is in a batch, it is reported on like any order, typed or not.
    expect(sent(draft('orders', 'report', { status: 'done' }), ctxOf('orders', again, { batch: ['m7'], recent: [first] })).re).toBe('m7')
    expect(sent(draft('orders', 'report', { status: 'done', re: 'm7' }), ctxOf('orders', again, { batch: ['m7'], recent: [first] })).re).toBe('m7')
  })

  test('without a batch (a session opened by hand, the manager\u2019s side) re is the open order', () => {
    const replaced = fold(BASE, order('m7', 'orders', 'W-1'), CREW, 'manager')

    expect(sent(draft('orders', 'report', { status: 'done' }), ctxOf('orders', replaced)).re).toBe('m7')
    expect(sent(draft('orders', 'report', { status: 'done' }), ctxOf('orders', BASE)).re).toBe('m1')
  })

  test('a report the office writes for a member keeps the re it was given', () => {
    const replaced = fold(BASE, order('m7', 'orders', 'W-1'), CREW, 'manager')
    const auto = completed({ from: 'orders', kind: 'report', work: 'W-1', status: 'blocked', re: 'm7', text: 'stopped without reporting', auto: true }, ctxOf('office', replaced))

    expect(auto).toMatchObject({ from: 'orders', to: 'manager', re: 'm7', auto: true })
  })

  test('an already-done order: a second report from the member is refused, nothing is left to close', () => {
    const first = write(sent(draft('orders', 'report', { status: 'done' })), 'or9')

    // Unread by the office, and read by it: the same answer.
    expect(refused(draft('orders', 'report', { status: 'done', text: 'Also added tests.' }), ctxOf('orders', BASE, { recent: [first] }))).toBe('you have no open order: there is nothing to report.')
    expect(refused(draft('orders', 'report', { status: 'done', text: 'Also added tests.' }), ctxOf('orders', fold(BASE, first, CREW, 'orders'), { recent: [first] }))).toBe(
      'you have no open order: there is nothing to report.',
    )
  })

  test('blocked and partial keep the order open, and the member may report again', () => {
    const blocked = write(sent(draft('orders', 'report', { status: 'blocked', text: 'No test database.' })), 'or9')
    const ledger = fold(BASE, blocked, CREW, 'orders')

    expect(ledger.open.find(item => item.id === 'm1')?.state).toBe('blocked')
    expect(sent(draft('orders', 'report', { status: 'done', text: 'Found one.' }), ctxOf('orders', ledger, { recent: [blocked] }))).toMatchObject({ re: 'm1', status: 'done' })
  })
})

describe('loops the rules stop (the lens "loops")', () => {
  test('a reply is never answered', () => {
    const reply = mail('pa1', 'payments', 'orders', 'reply', { work: 'W-1', re: 'or1', text: 'Net 2 days.' })
    const ledger = fold(BASE, reply, CREW, 'payments')

    expect(refused(draft('orders', 'reply', { re: 'pa1', text: 'Thanks!' }), ctxOf('orders', ledger))).toBe(NOTHING_OPEN)
    expect(refused(draft('orders', 'reply', { re: 'or1', text: 'Thanks!' }), ctxOf('orders', ledger))).toBe(NOTHING_OPEN)
  })

  test('a tell is never answered', () => {
    const tell = mail('pa1', 'payments', 'orders', 'tell', { work: 'W-1', text: 'Webhooks are live.' })
    const ledger = fold(BASE, tell, CREW, 'payments')

    expect(refused(draft('orders', 'reply', { re: 'pa1', text: 'Got it.' }), ctxOf('orders', ledger))).toBe(NOTHING_OPEN)
  })

  test('order → blocked → order ends at the order budget', () => {
    let ledger = newLedger()

    for (let n = 1; n <= 4; n++) {
      expect(refused(draft('manager', 'order', { to: 'orders', work: 'W-1', text: `try ${n}` }), ctxOf('manager', ledger))).toBe('')

      ledger = fold(ledger, order(`m${n}`, 'orders', 'W-1'), CREW, 'manager')
      ledger = fold(ledger, mail(`or${n}`, 'orders', 'manager', 'report', { work: 'W-1', status: 'blocked', re: `m${n}` }), CREW, 'orders')
    }

    expect(refused(draft('manager', 'order', { to: 'orders', work: 'W-1', text: 'try 5' }), ctxOf('manager', ledger))).toBe('no more orders to orders in W-1 (4 of 4): tell the boss what is stuck.')
  })

  test('a work id made up by a member opens no fresh scope', () => {
    expect(refused(draft('orders', 'ask', { to: 'payments', work: 'W-1b' }))).toBe('no work item W-1b: leave work out.')
    expect(refused(draft('orders', 'tell', { to: 'payments', work: 'day:2026-11-12' }))).toBe('no work item day:2026-11-12: leave work out.')
  })

  test('a member with one open order cannot move its mail out of that work', () => {
    expect(sent(draft('orders', 'ask', { to: 'inventory' })).work).toBe('W-1')
    expect(sent(draft('orders', 'tell', { to: 'inventory', work: '' })).work).toBe('W-1')
  })

  test('the whole scope stops at its message budget, whoever writes', () => {
    const crew = crewOf({ policy: { ...POLICY, workMessageBudget: 6, askBudgetPerPair: 99, maxOpenAsksPerPair: 99 } })
    let ledger = folded([order('m1', 'orders', 'W-1'), order('m2', 'payments', 'W-1')], crew)
    let passed = 0

    for (let n = 1; n <= 20; n++) {
      const from = n % 2 === 0 ? 'orders' : 'payments'
      const to = n % 2 === 0 ? 'payments' : 'orders'

      if (refused(draft(from, 'ask', { to, text: `question ${n}` }), ctxOf(from, ledger, { crew })) !== '') break

      ledger = fold(ledger, mail(`${from.slice(0, 2)}${n}`, from, to, 'ask', { work: 'W-1', text: `question ${n}` }), crew, from)
      passed += 1
    }

    expect(passed).toBe(4)
    expect(statsOf(ledger, 'W-1')).toMatchObject({ total: 6, paused: true })
  })
})

describe('validate: the verdict', () => {
  test('the first failing rule wins', () => {
    // Rule 1 before rule 2.
    expect(refused(draft('orders', 'tell', { to: 'manager', text: '' }))).toContain('a member reaches the manager')
    // Rule 2 before rule 3.
    expect(refused(draft('orders', 'escalate', { text: 'x'.repeat(2000) }))).toContain('shorten it')
    // Inference (complete) comes first of all.
    const two = fold(BASE, order('m4', 'orders', 'W-2'), CREW, 'manager')

    expect(refused(draft('orders', 'ask', { to: 'payments', text: '' }), ctxOf('orders', two))).toBe('name the work: work=W-1 or work=W-2.')
  })

  test('every reason is one line', () => {
    const reasons = [
      refused(draft('orders', 'ask', { to: 'manager' })),
      refused(draft('orders', 'ask', { to: 'payments', text: '' })),
      refused(draft('orders', 'report')),
      refused(draft('payments', 'reply', { re: 'zz1' })),
      refused(draft('manager', 'order', { to: 'orders', work: 'W-1', attach: ['a\nb'] })),
      refused(draft('manager', 'order', { to: 'orders' })),
    ]

    for (const reason of reasons) {
      expect(reason).not.toBe('')
      expect(reason.includes('\n')).toBe(false)
      expect(reason.length).toBeLessThanOrEqual(240)
    }
  })

  test('what validate accepts, the office admits at ingest', () => {
    const accepted: [string, Draft][] = [
      ['orders', draft('orders', 'ask', { to: 'inventory' })],
      ['orders', draft('orders', 'tell', { to: 'payments' })],
      ['orders', draft('orders', 'report', { status: 'blocked' })],
      ['payments', draft('payments', 'reply', { re: 'or1' })],
      ['payments', draft('payments', 'escalate', { category: 'architecture', force: true })],
      ['manager', draft('manager', 'order', { to: 'inventory', work: 'W-2', attach: ['work/W-2/PLAN.md'], with: ['orders'] })],
      ['manager', draft('manager', 'bounce', { re: 'or2', text: '', colleague: 'payments' })],
      ['manager', draft('manager', 'reply', { re: 'or2' })],
      ['office', draft('office', 'notice', { to: 'manager', urgent: true })],
    ]

    for (const [from, input] of accepted) {
      const ready = sent(input, ctxOf(from))

      expect(admissible(BASE, { ...ready, id: 'x1', n: 1, ts: NOW }, CREW)).toBeUndefined()
    }
  })
})

describe('triage (PROTOCOL 4 rule 7)', () => {
  const escalation = sent(draft('orders', 'escalate', { category: 'contract' }))

  test("a member's escalate without force, while policy.triage is on, needs triage", () => {
    expect(needsTriage(escalation, CREW)).toBe(true)
  })

  test('force goes past it', () => {
    expect(needsTriage(sent(draft('orders', 'escalate', { category: 'contract', force: true })), CREW)).toBe(false)
  })

  test('with policy.triage off nothing is classified', () => {
    expect(needsTriage(escalation, crewOf({ policy: { ...POLICY, triage: false } }))).toBe(false)
  })

  test('no other kind is classified', () => {
    expect(needsTriage(sent(draft('orders', 'ask', { to: 'payments' })), CREW)).toBe(false)
    expect(needsTriage(sent(draft('orders', 'report', { status: 'blocked' })), CREW)).toBe(false)
    expect(needsTriage(sent(draft('orders', 'tell', { to: 'payments' })), CREW)).toBe(false)
  })

  test('only a member is classified', () => {
    expect(needsTriage({ from: 'manager', to: 'manager', kind: 'escalate', text: 'x', category: 'scope' }, CREW)).toBe(false)
    expect(needsTriage({ from: 'billing', to: 'manager', kind: 'escalate', text: 'x', category: 'scope' }, CREW)).toBe(false)
  })

  test('two labels: the first lets it through, the second refuses it', () => {
    expect(TRIAGE_LABELS).toHaveLength(2)
    expect(TRIAGE_LABELS[0]).not.toBe(TRIAGE_LABELS[1])
    expect(TRIAGE_LABELS[0]).toContain('decision')
    expect(TRIAGE_LABELS[1]).toContain('detail')
  })

  test('the refusal is worded as PROTOCOL 4 has it', () => {
    expect(TRIAGE_REFUSAL).toBe(
      'this reads as an implementation question; ask the colleague who owns it. If it needs a decision from whoever gave you the work, send it again with force=true and one sentence why.',
    )
  })
})

// ---------------------------------------------------------------------------------------------------------------
// Submanagers (PROTOCOL 21)
// ---------------------------------------------------------------------------------------------------------------

describe('sends in a crew with submanagers', () => {
  const lead = (name: string, tag: string): Member => ({ ...member(name, tag), kind: 'custom' })
  /** billing leads orders and payments, sales leads inventory; stock stands under the manager. */
  const TEAM = crewOf({
    members: [member('orders', 'or'), member('payments', 'pa'), member('inventory', 'in'), member('stock', 'st'), lead('billing', 'bi'), lead('sales', 'sa'), { ...lead('crew-dev', 'cd'), dev: true }],
    retired: [],
    modules: { billing: ['orders', 'payments'], sales: ['inventory'] },
  })
  const gives = (id: string, from: string, to: string, work = 'W-1'): Envelope => mail(id, from, to, 'order', { work })
  const said = (id: string, from: string, to: string, status: 'done' | 'blocked' | 'partial', re: string, work = 'W-1'): Envelope => mail(id, from, to, 'report', { work, status, re })
  const books = (...envs: Envelope[]): Ledger => folded(envs, TEAM)
  const at = (from: string, ledger: Ledger, more: Partial<SendCtx> = {}): SendCtx => ctxOf(from, ledger, { crew: TEAM, ...more })
  const to = (input: Draft, ledger: Ledger): string => sent(input, at(input.from, ledger)).to
  const no = (input: Draft, ledger: Ledger, more: Partial<SendCtx> = {}): string => refused(input, at(input.from, ledger, more))

  const LED = books(gives('m1', 'manager', 'billing'), gives('bi1', 'billing', 'payments'), gives('m2', 'manager', 'stock'))

  test('a report goes to whoever gave the order, wherever the member stands', () => {
    expect(to(draft('payments', 'report', { status: 'done' }), LED)).toBe('billing')
    expect(to(draft('stock', 'report', { status: 'done' }), LED)).toBe('manager')
    expect(to(draft('billing', 'report', { status: 'partial' }), LED)).toBe('manager')
    // The manager stepped in: a member of billing that works for the manager reports to it.
    expect(to(draft('orders', 'report', { status: 'done' }), books(gives('m1', 'manager', 'orders')))).toBe('manager')
    // It moved to sales with the work of billing still open.
    expect(sent(draft('payments', 'report', { status: 'done' }), at('payments', LED, { crew: { ...TEAM, modules: { billing: ['orders'], sales: ['inventory', 'payments'] } } })).to).toBe('billing')
  })

  test('a recipient the model typed is not what decides', () => {
    expect(to(draft('payments', 'report', { status: 'done', to: 'manager' }), LED)).toBe('billing')
    expect(to(draft('payments', 'escalate', { category: 'scope', to: 'sales' }), LED)).toBe('billing')
  })

  test('a question goes to whoever gave the piece it is about, without one to whom the seat stands under', () => {
    const both = books(gives('m1', 'manager', 'billing'), gives('bi1', 'billing', 'payments'), gives('m2', 'manager', 'payments', 'W-2'))

    expect(to(draft('payments', 'escalate', { category: 'scope' }), LED)).toBe('billing')
    expect(to(draft('payments', 'escalate', { category: 'scope', work: 'W-1' }), both)).toBe('billing')
    expect(to(draft('payments', 'escalate', { category: 'scope', work: 'W-2' }), both)).toBe('manager')
    expect(no(draft('payments', 'escalate', { category: 'scope' }), both)).toBe('name the work: work=W-1 or work=W-2.')
    expect(to(draft('orders', 'escalate', { category: 'scope' }), LED)).toBe('billing')
    expect(to(draft('stock', 'escalate', { category: 'scope' }), newLedger())).toBe('manager')
    expect(to(draft('billing', 'escalate', { category: 'scope' }), LED)).toBe('manager')
    expect(to(draft('crew-dev', 'escalate', { category: 'scope' }), LED)).toBe('manager')
  })

  test('the report on `onboard` goes to the manager, whomever the hire stands under', () => {
    expect(to(draft('orders', 'report', { status: 'done' }), books(gives('o1', 'office', 'orders', 'onboard')))).toBe('manager')
  })

  test('a giver that leads no module any more gets nothing: the report goes to whom the member stands under', () => {
    const crew = { ...TEAM, modules: { sales: ['inventory', 'payments'] } }

    expect(sent(draft('payments', 'report', { status: 'done' }), at('payments', LED, { crew })).to).toBe('sales')
    expect(sent(draft('payments', 'report', { status: 'done' }), at('payments', LED, { crew: { ...TEAM, modules: undefined } })).to).toBe('manager')
  })

  test('orders: whoever may not give this member work is told what to do instead', () => {
    expect(no(draft('billing', 'order', { to: 'orders', work: 'W-1' }), LED)).toBe('')
    expect(no(draft('billing', 'order', { to: 'payments', work: 'W-1' }), LED)).toBe('')
    expect(no(draft('billing', 'order', { to: 'inventory', work: 'W-1' }), LED)).toBe('inventory does not stand under you: ask sales, its submanager.')
    expect(no(draft('billing', 'order', { to: 'stock', work: 'W-1' }), LED)).toBe('stock works on W-1 for the manager: ask it, or escalate.')
    expect(no(draft('billing', 'order', { to: 'sales', work: 'W-1' }), LED)).toContain('sales is a submanager')
    expect(no(draft('billing', 'order', { to: 'orders', work: 'W-2' }), LED)).toBe('you have no part in W-2: only the manager gives you one.')
    expect(no(draft('manager', 'order', { to: 'orders', work: 'W-1' }), LED)).toBe('billing leads its module in W-1: order billing, or tell it what orders has to do.')
    expect(no(draft('manager', 'order', { to: 'orders', work: 'W-2' }), LED)).toBe('')
  })

  test('the second service of a module in one item is its submanager\'s, also when the first order was sent a moment ago', () => {
    const first = gives('m3', 'manager', 'orders', 'W-2')

    expect(no(draft('manager', 'order', { to: 'payments', work: 'W-2' }), LED, { recent: [first] })).toBe('orders works on W-2 too: order billing, their submanager. It takes over what orders does.')
  })

  test('for a submanager that cannot run the manager steps in; without a word about it every one can', () => {
    const order = draft('manager', 'order', { to: 'payments', work: 'W-1' })

    expect(no(order, LED)).not.toBe('')
    expect(no(order, LED, { able: seat => seat !== 'billing' })).toBe('')
    expect(no(order, LED, { able: seat => seat !== 'sales' })).not.toBe('')
  })

  test('the office is asked for no position: what it writes in the manager\'s name for a hand-over passes', () => {
    expect(validate({ from: 'manager', to: 'orders', kind: 'order', work: 'W-1', text: 'x', auto: true }, at('office', LED)).ok).toBe(true)
  })

  test('`done` of a submanager is refused while somebody it gave work has said nothing; `partial` and `blocked` pass', () => {
    const two = books(gives('m1', 'manager', 'billing'), gives('bi1', 'billing', 'payments'), gives('bi2', 'billing', 'orders'))
    const done = draft('billing', 'report', { status: 'done' })

    expect(no(done, two)).toBe('payments and orders have not reported on W-1 yet. End your turn: their reports wake you. If one cannot go on, report partial.')
    expect(no(done, LED)).toBe('payments has not reported on W-1 yet. End your turn: its report wakes you. If one cannot go on, report partial.')
    for (const status of ['partial', 'blocked'] as const) expect(no(draft('billing', 'report', { status }), two)).toBe('')
    expect(no(done, folded([said('pa1', 'payments', 'billing', 'partial', 'bi1'), said('or1', 'orders', 'billing', 'blocked', 'bi2')], TEAM, two))).toBe('')
    expect(no(done, folded([said('pa1', 'payments', 'billing', 'done', 'bi1')], TEAM, LED))).toBe('')
  })

  test('an order it sent in the same run counts: nobody is done over the head of a member it just gave work', () => {
    const start = books(gives('m1', 'manager', 'billing'))

    expect(no(draft('billing', 'report', { status: 'done' }), start, { recent: [gives('bi1', 'billing', 'orders')] })).toContain('orders has not reported on W-1 yet')
  })

  test('only its members in that item are asked for: not those of another item, not those the manager ordered', () => {
    const start = books(gives('m1', 'manager', 'billing'), gives('m2', 'manager', 'billing', 'W-2'), gives('bi1', 'billing', 'orders', 'W-2'), gives('m3', 'manager', 'stock'))

    expect(no(draft('billing', 'report', { status: 'done', work: 'W-1' }), start)).toBe('')
  })

  test('orders are counted for each giver: a new giver does not find them used', () => {
    const four = books(gives('m1', 'manager', 'billing'), ...[1, 2, 3, 4].map(n => gives(`bi${n}`, 'billing', 'payments')))

    expect(no(draft('billing', 'order', { to: 'payments', work: 'W-1' }), four)).toBe('no more orders to payments in W-1 (4 of 4): say what is stuck in your report.')
    expect(no(draft('billing', 'order', { to: 'orders', work: 'W-1' }), four)).toBe('')
    expect(no(draft('manager', 'order', { to: 'payments', work: 'W-1' }), four, { able: () => false })).toBe('')
  })

  test('six questions for a submanager in one item, three for a member', () => {
    const questions = (from: string, reader: string, count: number): Ledger => folded(Array.from({ length: count }, (_unused, n) => mail(`x${n + 10}`, from, reader, 'escalate', { work: 'W-1', category: 'scope' })), TEAM, LED)

    expect(no(draft('billing', 'escalate', { category: 'scope' }), questions('billing', 'manager', 5))).toBe('')
    expect(no(draft('billing', 'escalate', { category: 'scope' }), questions('billing', 'manager', 6))).toContain('no more escalations in W-1 (6 of 6)')
    expect(no(draft('payments', 'escalate', { category: 'scope' }), questions('payments', 'billing', 3))).toContain('(3 of 3)')
  })

  test('in a paused item a submanager gives no order, and is told what to do with what is left', () => {
    const paused = { ...LED, scopes: { ...LED.scopes, 'W-1': { ...statsOf(LED, 'W-1'), paused: true } } }

    expect(no(draft('billing', 'order', { to: 'orders', work: 'W-1' }), paused)).toBe('W-1 is paused: its message budget is used up and only report and reply go out. Report partial and say what is left to do.')
    expect(no(draft('billing', 'report', { status: 'partial' }), paused)).toBe('')
  })

  test('it answers a question of its member, or sends it to a colleague, never to itself', () => {
    const asked = folded([mail('pa1', 'payments', 'billing', 'escalate', { work: 'W-1', category: 'scope' })], TEAM, LED)

    expect(sent(draft('billing', 'reply', { re: 'pa1' }), at('billing', asked))).toMatchObject({ to: 'payments', work: 'W-1' })
    expect(sent(draft('billing', 'bounce', { re: 'pa1', text: '', colleague: 'orders' }), at('billing', asked))).toMatchObject({ to: 'payments', text: 'Take this to orders directly.' })
    expect(no(draft('billing', 'bounce', { re: 'pa1', text: '', colleague: 'billing' }), asked)).toBe('colleague: no member named "billing". The team: orders, inventory, stock, sales.')
  })

  test('a submanager\'s questions pass without triage; those of its members do not', () => {
    expect(needsTriage(sent(draft('billing', 'escalate', { category: 'scope' }), at('billing', LED)), TEAM)).toBe(false)
    expect(needsTriage(sent(draft('payments', 'escalate', { category: 'scope' }), at('payments', LED)), TEAM)).toBe(true)
  })

  test('the boss\'s words go along with an order alone', () => {
    expect(sent(draft('billing', 'order', { to: 'orders', work: 'W-1', said: ' Refunds\r\nin parts.\n' }), at('billing', LED)).said).toBe('Refunds\nin parts.')
    expect(sent(draft('billing', 'order', { to: 'orders', work: 'W-1' }), at('billing', LED))).not.toHaveProperty('said')
    expect(sent(draft('billing', 'tell', { to: 'orders', said: 'Refunds in parts.' }), at('billing', LED))).not.toHaveProperty('said')
  })
})
