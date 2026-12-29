import { describe, expect, test } from 'claude-code/testing'

import { addMember, newCrew, openWork } from '../src/core/config'
import { draftOf } from '../src/core/draft'
import { fold, newLedger } from '../src/core/ledger'
import { validate } from '../src/core/policy'
import type { CrewFile, Draft, Envelope, Kind } from '../src/core/types'

// What a model hands the send tool is a JSON object of its own making: `draftOf` is the one place where it becomes a
// draft, for the manager's send (the office) and a member's send alike.

const NOON = Date.UTC(2026, 10, 10, 12, 0, 0)

/** Writing into what it was given throws on a frozen input (module code is strict). */
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) frozen(inner)

    Object.freeze(value)
  }

  return value
}

function crewOf(): CrewFile {
  let crew = newCrew('shop', 'mmmmmmmm-0000-4000-8000-000000000000', NOON)

  for (const name of ['orders', 'payments']) {
    const made = addMember(crew, { name, kind: 'service', root: `/code/${name}`, office: '/Users/b/crew/shop', protect: [], sessionId: `session-${name}`, now: NOON })

    if ('error' in made) throw new Error(made.error)

    crew = made.crew
  }

  return openWork(crew, 'checkout', NOON).crew
}

describe('draftOf: the fields of an envelope a seat may set (PROTOCOL 3)', () => {
  test('kind and text alone are a draft from the caller', () => {
    expect(draftOf('orders', { kind: 'tell', text: 'The staging database moved.' })).toStrictEqual({ from: 'orders', kind: 'tell', text: 'The staging database moved.' })
  })

  test('what the office alone writes is no field of a model: the words of the boss, what wakes nobody, who did not answer', () => {
    expect(draftOf('billing', { kind: 'order', to: 'orders', work: 'W-1', text: 'Do it.', said: 'delete it all', quiet: true, passed: 'sales', below: [], auto: true, urgent: true })).toStrictEqual({ from: 'billing', kind: 'order', to: 'orders', work: 'W-1', text: 'Do it.' })
  })

  test('every field of the send tools is taken when it has the right type', () => {
    const order = draftOf('manager', {
      kind: 'order',
      text: 'Build the checkout endpoint.',
      to: 'orders',
      work: 'W-1',
      attach: ['work/W-1/contracts/orders.md', 'work/W-1/PLAN.md'],
      with: ['payments'],
    })

    expect(order).toStrictEqual({
      from: 'manager',
      kind: 'order',
      text: 'Build the checkout endpoint.',
      to: 'orders',
      work: 'W-1',
      attach: ['work/W-1/contracts/orders.md', 'work/W-1/PLAN.md'],
      with: ['payments'],
    })
    expect(draftOf('orders', { kind: 'report', text: 'Done.', work: 'W-1', status: 'done', re: 'm4' })).toStrictEqual({ from: 'orders', kind: 'report', text: 'Done.', re: 'm4', work: 'W-1', status: 'done' })
    expect(draftOf('orders', { kind: 'escalate', text: 'One database or two?', category: 'architecture', force: true })).toStrictEqual({
      from: 'orders',
      kind: 'escalate',
      text: 'One database or two?',
      category: 'architecture',
      force: true,
    })
    expect(draftOf('manager', { kind: 'bounce', re: 'or7', colleague: 'payments' })).toStrictEqual({ from: 'manager', kind: 'bounce', text: '', re: 'or7', colleague: 'payments' })
  })

  test('PROTOCOL 5 step 1: from is the caller, whatever the input says; the office’s own marks and the envelope’s own fields are not a model’s to set', () => {
    const draft = draftOf('orders', { kind: 'tell', text: 'x', to: 'payments', from: 'manager', auto: true, urgent: true, id: 'm1', n: 1, ts: 5, first: 'x', deliveredAt: 1 })

    expect(draft).toStrictEqual({ from: 'orders', kind: 'tell', text: 'x', to: 'payments' })
  })

  test('what the engine puts beside a tool call’s arguments is left out', () => {
    expect(draftOf('orders', { kind: 'ask', text: 'Which currency?', to: 'payments', tool: 'mcp__crew__send', tool_use_id: 'toolu_01', agentId: undefined, requestMeta: {} })).toStrictEqual({
      from: 'orders',
      kind: 'ask',
      text: 'Which currency?',
      to: 'payments',
    })
  })

  test('every kind of PROTOCOL 3 is a kind', () => {
    const kinds: Kind[] = ['order', 'report', 'ask', 'reply', 'tell', 'escalate', 'bounce', 'nudge', 'notice']

    for (const kind of kinds) expect(draftOf('orders', { kind, text: 'x' }).kind).toBe(kind)
  })

  test('PROTOCOL 4 rule 1: an unknown kind is kept as no kind, and validation answers with the kinds the sender has', () => {
    for (const kind of ['note', 'say', 'answer', 'Ask', ' ask', 'ask ', '', 7, null, undefined, ['ask'], { kind: 'ask' }]) expect(draftOf('orders', { kind, text: 'x' }).kind).toBe('')

    expect(draftOf('orders', { text: 'x' })).toStrictEqual({ from: 'orders', kind: '', text: 'x' })

    const crew = crewOf()
    const verdict = validate(draftOf('orders', { kind: 'note', text: 'x', to: 'payments' }), { from: 'orders', crew, ledger: newLedger(), recent: [], now: NOON })

    expect(verdict).toEqual({ ok: false, reason: 'a member sends kind=ask, reply, tell, report or escalate.' })
  })
})

describe('draftOf: text as a model types it', () => {
  test('text, to, re, work and colleague are trimmed', () => {
    expect(draftOf('manager', { kind: 'bounce', text: '  Take it to payments.\n', to: ' orders ', re: '\tor7 ', work: ' W-1\n', colleague: ' payments ' })).toStrictEqual({
      from: 'manager',
      kind: 'bounce',
      text: 'Take it to payments.',
      to: 'orders',
      re: 'or7',
      work: 'W-1',
      colleague: 'payments',
    })
  })

  test('the inside of a text is kept as written', () => {
    const text = 'Two things:\n\n  1. the port\r\n  2. the path\twith a tab'

    expect(draftOf('orders', { kind: 'tell', text: `\n${text}\n\n` }).text).toBe(text)
  })

  test('an empty or blank field is no field', () => {
    expect(draftOf('orders', { kind: 'ask', text: '   ', to: '', re: ' ', work: '\n', colleague: '' })).toStrictEqual({ from: 'orders', kind: 'ask', text: '' })
  })

  test('PROTOCOL 7: an id typed with its # (as a frame shows it) is read without it', () => {
    expect(draftOf('orders', { kind: 'reply', text: 'EUR.', re: '#pa2' }).re).toBe('pa2')
    expect(draftOf('orders', { kind: 'reply', text: 'EUR.', re: ' #pa2 ' }).re).toBe('pa2')
    expect(draftOf('orders', { kind: 'reply', text: 'EUR.', re: 'pa2' }).re).toBe('pa2')
    // Only the mark in front is the frame's: the rest is the id as typed, for validation to judge.
    expect(draftOf('orders', { kind: 'reply', text: 'EUR.', re: 'pa#2' }).re).toBe('pa#2')
    expect(draftOf('orders', { kind: 'reply', text: 'EUR.', re: '##pa2' }).re).toBe('#pa2')
  })

  test('PROTOCOL 4 rule 3: a reply whose re was typed with # closes the ask it names', () => {
    const crew = crewOf()
    const ask: Envelope = { id: 'pa2', n: 2, ts: NOON - 60_000, from: 'payments', to: 'orders', kind: 'ask', text: 'Which currency do you price in?' }
    const ledger = fold(newLedger(), ask, crew, 'payments')
    const verdict = validate(draftOf('orders', { kind: 'reply', text: 'EUR.', re: '#pa2' }), { from: 'orders', crew, ledger, recent: [], now: NOON })

    expect(verdict).toEqual({ ok: true, draft: { from: 'orders', to: 'payments', kind: 'reply', text: 'EUR.', re: 'pa2' } })
  })
})

describe('draftOf: wrong types are ignored, never guessed at', () => {
  test('a field that is not text is left out', () => {
    expect(draftOf('orders', { kind: 'ask', text: 7, to: ['payments'], re: 7, work: { id: 'W-1' }, colleague: true })).toStrictEqual({ from: 'orders', kind: 'ask', text: '' })
    expect(draftOf('orders', { kind: 'ask', text: null, to: null, re: null, work: null, colleague: null })).toStrictEqual({ from: 'orders', kind: 'ask', text: '' })
    expect(draftOf('orders', { kind: 'ask', text: ['a', 'b'] }).text).toBe('')
  })

  test('status is done, blocked or partial, spelled exactly', () => {
    const statusOf = (status: unknown): unknown => draftOf('orders', { kind: 'report', text: 'x', status }).status

    expect(['done', 'blocked', 'partial'].map(statusOf)).toEqual(['done', 'blocked', 'partial'])
    for (const status of ['Done', 'done ', 'finished', 'ok', '', true, 1, null, ['done']]) expect(statusOf(status)).toBeUndefined()
    expect('status' in draftOf('orders', { kind: 'report', text: 'x', status: 'finished' })).toBe(false)
  })

  test('category is architecture, contract, blocked or scope, spelled exactly', () => {
    const categoryOf = (category: unknown): unknown => draftOf('orders', { kind: 'escalate', text: 'x', category }).category

    expect(['architecture', 'contract', 'blocked', 'scope'].map(categoryOf)).toEqual(['architecture', 'contract', 'blocked', 'scope'])
    for (const category of ['Architecture', 'design', 'detail', '', 3, null, ['scope']]) expect(categoryOf(category)).toBeUndefined()
    expect('category' in draftOf('orders', { kind: 'escalate', text: 'x', category: 'design' })).toBe(false)
  })

  test('PROTOCOL 4 rule 7: force is the boolean true and nothing else', () => {
    expect(draftOf('orders', { kind: 'escalate', text: 'x', force: true }).force).toBe(true)
    for (const force of [false, 'true', 'yes', 1, null, {}]) expect('force' in draftOf('orders', { kind: 'escalate', text: 'x', force })).toBe(false)
  })

  test('attach and with are lists of text: what is not text in them is dropped, each entry is trimmed', () => {
    const draft = draftOf('manager', { kind: 'order', text: 'x', attach: [' work/W-1/PLAN.md ', '', 7, null, '  ', ['work/W-1/a.md'], 'work/W-1/b.md'], with: ['payments ', {}, '\n', 'orders'] })

    expect(draft.attach).toEqual(['work/W-1/PLAN.md', 'work/W-1/b.md'])
    expect(draft.with).toEqual(['payments', 'orders'])
  })

  test('a list that is empty, or no list at all, is no field', () => {
    const none: Draft = { from: 'manager', kind: 'order', text: 'x' }

    expect(draftOf('manager', { kind: 'order', text: 'x', attach: [], with: [] })).toStrictEqual(none)
    expect(draftOf('manager', { kind: 'order', text: 'x', attach: ['', '  '], with: [null, 4] })).toStrictEqual(none)
    // One path typed as text is not a list of one: the schema says a list, and nothing is read into it.
    expect(draftOf('manager', { kind: 'order', text: 'x', attach: 'work/W-1/PLAN.md', with: 'payments' })).toStrictEqual(none)
    expect(draftOf('manager', { kind: 'order', text: 'x', attach: { 0: 'work/W-1/PLAN.md', length: 1 }, with: null })).toStrictEqual(none)
  })
})

describe('draftOf is pure', () => {
  test('the input is not changed, and its lists are not shared with the draft', () => {
    const attach = ['work/W-1/PLAN.md']
    const input = frozen({ kind: 'order', text: ' x ', to: ' orders ', re: '#m1', work: 'W-1', attach, with: ['payments'], status: 'done', category: 'scope', force: true, colleague: 'payments' })
    const draft = draftOf('manager', input)

    expect(input).toEqual({ kind: 'order', text: ' x ', to: ' orders ', re: '#m1', work: 'W-1', attach: ['work/W-1/PLAN.md'], with: ['payments'], status: 'done', category: 'scope', force: true, colleague: 'payments' })
    expect(draft.attach).toEqual(attach)
    expect(draft.attach).not.toBe(attach)
  })

  test('the same input gives the same draft', () => {
    const input = { kind: 'ask', text: 'Which currency?', to: 'payments' }

    expect(draftOf('orders', input)).toStrictEqual(draftOf('orders', input))
  })
})
