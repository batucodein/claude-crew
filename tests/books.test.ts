import { describe, expect, test } from 'claude-code/testing'

import { DUST, contextBase, contextPercent, monthTotals, periodOf, spendText, tokenCount, unseenOf } from '../src/core/books'
import type { SpendKind, SpendLine } from '../src/core/types'

// The books in figures: how full a conversation is, what a running total says was spent, what the spend log says a
// month cost. Pure, so every case is a figure in and a figure out.

const NOON = Date.UTC(2026, 10, 10, 12, 0, 0)

function line(seat: string, kind: SpendKind, usd: number, works: string[] = []): SpendLine {
  return { ts: NOON, seat, kind, works, model: seat === 'manager' ? 'claude-fable-5' : 'claude-haiku-5-5', in: 1000, out: 100, usd }
}

/** Millionths of a dollar: sums of fractions are compared at the precision money has here. */
const micro = (usd: number): number => Math.round(usd * 1e6)

function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) frozen(inner)

    Object.freeze(value)
  }

  return value
}

describe('how full a conversation is', () => {
  test('a token count as the autocompact setting writes one', () => {
    expect(tokenCount('200k')).toBe(200_000)
    expect(tokenCount('200K')).toBe(200_000)
    expect(tokenCount('1M')).toBe(1_000_000)
    expect(tokenCount('0.5m')).toBe(500_000)
    expect(tokenCount('150000')).toBe(150_000)
    expect(tokenCount(' 1.5k ')).toBe(1500)
    // `auto` leaves the cut to the engine, and none is no cut: neither is a count.
    expect(tokenCount('auto')).toBeUndefined()
    expect(tokenCount(null)).toBeUndefined()
    expect(tokenCount('')).toBeUndefined()
    expect(tokenCount('0')).toBeUndefined()
    expect(tokenCount('0k')).toBeUndefined()
    expect(tokenCount('20%')).toBeUndefined()
    expect(tokenCount('-200k')).toBeUndefined()
    expect(tokenCount('200kk')).toBeUndefined()
  })

  test('a member is measured against the smaller of its window and where the engine compacts it', () => {
    // The models here report a window of a million tokens; a member is compacted by the engine at 200k.
    expect(contextBase(1_000_000, '200k')).toBe(200_000)
    // A setting above the window cannot be reached: the window is the end.
    expect(contextBase(200_000, '1M')).toBe(200_000)
    expect(contextBase(1_000_000, 'auto')).toBe(1_000_000)
    expect(contextBase(1_000_000, null)).toBe(1_000_000)
    // No window is known: there is nothing to measure against, whatever the setting says.
    expect(contextBase(0, '200k')).toBeUndefined()
    expect(contextBase(-1, '200k')).toBeUndefined()
    expect(contextBase(Number.NaN, null)).toBeUndefined()
  })

  test('the percentage is whole, of that base; null when no window is known', () => {
    expect(contextPercent(24_000, 1_000_000, '200k')).toBe(12)
    expect(contextPercent(24_000, 1_000_000, null)).toBe(2)
    expect(contextPercent(0, 1_000_000, '200k')).toBe(0)
    expect(contextPercent(199_000, 1_000_000, '200k')).toBe(100)
    expect(contextPercent(1_100, 200_000, null)).toBe(1)
    expect(contextPercent(900, 200_000, null)).toBe(0)
    // Past where the engine would cut: said as it is.
    expect(contextPercent(230_000, 1_000_000, '200k')).toBe(115)
    expect(contextPercent(24_000, 0, '200k')).toBeNull()
    expect(contextPercent(0, 0, null)).toBeNull()
    expect(contextPercent(-5, 200_000, null)).toBe(0)
  })
})

describe('what a running total says was spent unseen', () => {
  test('the total, less what the books cover, less what is booked with it', () => {
    // A run cost 0.03 and the conversation's total grew from 0.50 to 0.61: 0.08 was spent where nobody looked.
    expect(micro(unseenOf(0.61, 0.5, 0.03))).toBe(80_000)
    // Nothing in between: the total grew by the run's own cost.
    expect(unseenOf(0.53, 0.5, 0.03)).toBe(0)
    // A run without a cost of its own (it was cut) after spend nobody saw.
    expect(micro(unseenOf(0.75, 0.5, 0))).toBe(250_000)
    // A new conversation: the books cover nothing of it yet.
    expect(micro(unseenOf(0.05, 0, 0.01))).toBe(40_000)
  })

  test('nothing while the books have never seen the conversation’s total: what it cost before is not theirs', () => {
    expect(unseenOf(12.5, undefined, 0.03)).toBe(0)
    expect(unseenOf(12.5, undefined, 0)).toBe(0)
  })

  test('never negative, and the arithmetic’s dust is not money', () => {
    // A total below what the books cover books nothing.
    expect(unseenOf(0.2, 0.5, 0.03)).toBe(0)
    expect(unseenOf(0.5, 0.5, 0.03)).toBe(0)
    // As recorded (tests/fixtures/stream.ts, a resumed conversation): three figures that do not add up to the last digit.
    expect(0.20172039999999997 - 0.20123035999999997 - 0.00049004).not.toBe(0)
    expect(unseenOf(0.20172039999999997, 0.20123035999999997, 0.00049004)).toBe(0)
    expect(unseenOf(0.1 + 0.2, 0.3, 0)).toBe(0)
    expect(unseenOf(1 + DUST / 2, 1, 0)).toBe(0)
    expect(unseenOf(1 + DUST * 3, 1, 0)).toBeGreaterThan(0)
  })
})

describe('the spend log in figures', () => {
  test('a month’s record is each seat’s lines added up, every kind of line', () => {
    const lines = frozen([line('orders', 'run', 0.02, ['W-1']), line('manager', 'turn', 0.25), line('orders', 'unseen', 0.5), line('orders', 'compact', 0.01), line('orders', 'window', 0.1), line('payments', 'run', 0)])

    expect(monthTotals(lines)).toEqual({ orders: 0.02 + 0.5 + 0.01 + 0.1, manager: 0.25, payments: 0 })
    expect(monthTotals([])).toEqual({})
  })

  test('a seat named like a property of every object is a seat', () => {
    const totals = monthTotals([line('constructor', 'run', 1), line('__proto__', 'run', 2)])

    expect(Object.keys(totals).sort()).toEqual(['__proto__', 'constructor'])
    expect(Object.hasOwn(totals, '__proto__')).toBe(true)
  })

  test('the period a question names: this month, the last one, a month, or all', () => {
    expect(periodOf('', '2026-11')).toEqual({ label: '2026-11', month: '2026-11' })
    expect(periodOf('month', '2026-11')).toEqual({ label: '2026-11', month: '2026-11' })
    expect(periodOf('last', '2026-11')).toEqual({ label: '2026-10', month: '2026-10' })
    // The month before January is last year's December.
    expect(periodOf('last', '2027-01')).toEqual({ label: '2026-12', month: '2026-12' })
    expect(periodOf('2026-03', '2026-11')).toEqual({ label: '2026-03', month: '2026-03' })
    expect(periodOf('all', '2026-11')).toEqual({ label: 'all', month: undefined })
    expect(periodOf('  LAST ', '2026-11')).toEqual({ label: '2026-10', month: '2026-10' })
    expect(periodOf('All', '2026-11')).toEqual({ label: 'all', month: undefined })
  })

  test('a word that is no period answers the usage line', () => {
    for (const word of ['november', '2026-13', '2026-00', '2026-1', '26-11', '2026-11-10', 'orders', '../2026-11']) {
      expect(periodOf(word, '2026-11')).toEqual({ error: 'usage: /crew spend [month|last|YYYY-MM|all]' })
    }
  })

  test('the text: the total, one line per seat with the highest first, one line of works', () => {
    const lines = frozen([
      ...Array.from({ length: 7 }, () => line('manager', 'turn', 0.27 / 7)),
      ...Array.from({ length: 7 }, (_, n) => line('orders', 'run', 0.02 / 7, [n < 4 ? 'W-1' : 'W-2'])),
      ...Array.from({ length: 7 }, (_, n) => line('catalog', 'run', 0.01 / 7, [n < 4 ? 'W-2' : 'W-1'])),
      line('payments', 'run', 0.001, ['W-3']),
    ])

    expect(spendText('2026-11', lines).split('\n')).toEqual(['spend 2026-11 · $0.30', 'manager $0.27 · 7 turns', 'orders $0.02 · 7 runs', 'catalog $0.01 · 7 runs', 'payments $0.00 · 1 run', 'W-1 $0.02 · W-2 $0.01 · W-3 $0.00'])
  })

  test('a run’s cost is split evenly over its works; a line with no work is in no work', () => {
    const text = spendText('2026-11', [line('orders', 'run', 0.5, ['W-1', 'W-2']), line('orders', 'run', 0.25, ['W-2']), line('orders', 'run', 0.1), line('manager', 'turn', 1)])

    expect(text.split('\n')).toEqual(['spend 2026-11 · $1.85', 'manager $1.00 · 1 turn', 'orders $0.85 · 3 runs', 'W-1 $0.25 · W-2 $0.50'])
  })

  test('works stand in the order they were first charged, not by their numbers', () => {
    const text = spendText('2026-11', [line('orders', 'run', 0.2, ['W-2']), line('orders', 'run', 0.1, ['W-10', 'W-1']), line('orders', 'run', 0.3, ['W-2'])])

    expect(text.split('\n')[2]).toBe('W-2 $0.50 · W-10 $0.05 · W-1 $0.05')
  })

  test('what was found unseen, a compaction and a window turn count in the seat’s figure and not in its runs', () => {
    const text = spendText('2026-11', [line('orders', 'run', 0.1, ['W-1']), line('orders', 'unseen', 0.4), line('orders', 'compact', 0.02), line('orders', 'window', 0.3), line('manager', 'unseen', 0.05), line('manager', 'compact', 0.2)])

    expect(text.split('\n')).toEqual(['spend 2026-11 · $1.07', 'orders $0.82 · 1 run', 'manager $0.25 · 0 turns', 'W-1 $0.10'])
  })

  test('no work line when no line names a work; seats that spent the same stay in the order they first spent', () => {
    expect(spendText('all', [line('payments', 'run', 0.1), line('orders', 'run', 0.1), line('manager', 'turn', 0.1)]).split('\n')).toEqual(['spend all · $0.30', 'payments $0.10 · 1 run', 'orders $0.10 · 1 run', 'manager $0.10 · 1 turn'])
  })

  test('a period with nothing on record says so in one line', () => {
    expect(spendText('2026-11', [])).toBe('spend 2026-11 · nothing recorded')
    expect(spendText('all', [])).toBe('spend all · nothing recorded')
  })
})
