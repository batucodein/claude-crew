import { describe, expect, test } from 'claude-code/testing'

import { DUST, WARM_MS, WARM_SHORT_MS, contextBase, contextPercent, lastOf, monthTotals, nextPromptUsd, periodOf, spendText, taskOf, tokenCount, unseenOf, warmthOf } from '../src/core/books'
import { LIMIT_CUT, NESTED_SESSION } from '../src/core/frames'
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

// ---------------------------------------------------------------------------------------------------------------
// Warm or cold (G2), the price of a cold seat's next prompt (G4), what a seat last did (G6)
// ---------------------------------------------------------------------------------------------------------------

const MINUTE = 60_000
const KEY = 'sonnet|medium|Bash,Read||'

/** What the books hold of a seat's last request: made `ago` before noon, by a run started with `KEY`. */
const asked = (ago: number, more: { cacheShort?: boolean; launchKey?: string } = {}): { lastRequestAt: number; cacheShort: boolean; launchKey: string } => ({ lastRequestAt: NOON - ago, cacheShort: false, launchKey: KEY, ...more })

describe('warm or cold (G2)', () => {
  test('the 55 minutes are the figure the office holds the team’s shared start to, and a five-minute entry is given four', () => {
    expect(WARM_MS).toBe(55 * MINUTE)
    expect(WARM_SHORT_MS).toBe(4 * MINUTE)
  })

  test('a seat is warm while its last request is younger than 55 minutes, and cold from then on; the age is that of the request', () => {
    expect(warmthOf(asked(0), NOON, { key: KEY })).toEqual({ word: 'warm', ageMs: 0 })
    expect(warmthOf(asked(12 * MINUTE), NOON, { key: KEY })).toEqual({ word: 'warm', ageMs: 12 * MINUTE })
    expect(warmthOf(asked(55 * MINUTE - 1), NOON, { key: KEY })).toEqual({ word: 'warm', ageMs: 55 * MINUTE - 1 })
    expect(warmthOf(asked(55 * MINUTE), NOON, { key: KEY })).toEqual({ word: 'cold', ageMs: 55 * MINUTE })
    expect(warmthOf(asked(3 * 60 * MINUTE), NOON, { key: KEY })).toEqual({ word: 'cold', ageMs: 3 * 60 * MINUTE })
  })

  test('a seat whose last run wrote five-minute entries is warm for 4 minutes only', () => {
    expect(warmthOf(asked(4 * MINUTE - 1, { cacheShort: true }), NOON, { key: KEY })).toEqual({ word: 'warm', ageMs: 4 * MINUTE - 1 })
    expect(warmthOf(asked(4 * MINUTE, { cacheShort: true }), NOON, { key: KEY })).toEqual({ word: 'cold', ageMs: 4 * MINUTE })
    expect(warmthOf(asked(12 * MINUTE, { cacheShort: true }), NOON, { key: KEY })?.word).toBe('cold')
  })

  test('a seat whose base is another one than the base of its last run is cold whatever the clock says; books that name no base of a last run make no seat cold', () => {
    expect(warmthOf({ ...asked(MINUTE), launchBase: 'main' }, NOON, { key: KEY, base: 'main' })).toEqual({ word: 'warm', ageMs: MINUTE })
    expect(warmthOf({ ...asked(MINUTE), launchBase: 'main' }, NOON, { key: KEY, base: 'release/2.5' })).toEqual({ word: 'cold', ageMs: MINUTE })
    // Hired on no branch, and given a base later.
    expect(warmthOf({ ...asked(MINUTE), launchBase: '' }, NOON, { key: KEY, base: 'main' })?.word).toBe('cold')
    // The books of a build that kept no base: the upgrade alone turns nobody cold.
    expect(warmthOf(asked(MINUTE), NOON, { key: KEY, base: 'release/2.5' })).toEqual({ word: 'warm', ageMs: MINUTE })
    // A seat without a copy has no base to hold against anything.
    expect(warmthOf({ ...asked(MINUTE), launchBase: 'main' }, NOON, { key: KEY })?.word).toBe('warm')
    // The price of a cold seat's next prompt does not leave with the base: the model that will answer is the same.
    expect(nextPromptUsd({ contextTokens: 90_000, model: 'claude-fable-5-2', cacheShort: false, launchKey: KEY }, { word: 'cold', ageMs: MINUTE }, { key: KEY })).toBe(1.44)
  })

  test('a seat whose settings no longer give the key of its last run is cold whatever the clock says', () => {
    expect(warmthOf(asked(MINUTE), NOON, { key: 'opus|medium|Bash,Read||' })).toEqual({ word: 'cold', ageMs: MINUTE })
    expect(warmthOf(asked(MINUTE, { launchKey: '' }), NOON, { key: KEY })?.word).toBe('cold')
    // The manager has no settings here: no key is given, and only the clock decides.
    expect(warmthOf(asked(MINUTE, { launchKey: '' }), NOON)).toEqual({ word: 'warm', ageMs: MINUTE })
  })

  test('a seat that made no request in its present conversation has no word', () => {
    expect(warmthOf(undefined, NOON, { key: KEY })).toBeUndefined()
    expect(warmthOf({ lastRequestAt: 0, cacheShort: false, launchKey: '' }, NOON, { key: KEY })).toBeUndefined()
    expect(warmthOf({ lastRequestAt: 0, cacheShort: true, launchKey: KEY }, NOON)).toBeUndefined()
  })

  test('a seat whose run is in progress is warm, whatever the books say of its last request', () => {
    expect(warmthOf(undefined, NOON, { running: true })).toEqual({ word: 'warm', ageMs: 0 })
    expect(warmthOf(asked(3 * 60 * MINUTE), NOON, { key: KEY, running: true })).toEqual({ word: 'warm', ageMs: 0 })
    expect(warmthOf(asked(MINUTE), NOON, { key: 'another', running: true })).toEqual({ word: 'warm', ageMs: 0 })
  })

  test('a clock that was set back makes no request one of the future', () => {
    expect(warmthOf(asked(-5 * MINUTE), NOON, { key: KEY })).toEqual({ word: 'warm', ageMs: 0 })
  })

  test('the stats are not changed', () => {
    const stats = frozen(asked(12 * MINUTE))

    expect(warmthOf(stats, NOON, frozen({ key: KEY }))?.word).toBe('warm')
  })
})

describe('what the next prompt of a cold seat costs (G4)', () => {
  const COLD = { word: 'cold', ageMs: 2 * 60 * MINUTE } as const
  const WARM = { word: 'warm', ageMs: 12 * MINUTE } as const
  const seat = (more: Partial<{ contextTokens: number; model: string; cacheShort: boolean; launchKey: string }> = {}): { contextTokens: number; model: string; cacheShort: boolean; launchKey: string } => ({ contextTokens: 230_000, model: 'claude-fable-5-2', cacheShort: false, launchKey: KEY, ...more })

  test('its conversation at the price of writing it to the cache for the model that last ran: 230,000 tokens on Fable are $3.68', () => {
    expect(micro(nextPromptUsd(seat(), COLD, { key: KEY }) ?? 0)).toBe(3_680_000)
    expect(micro(nextPromptUsd(seat({ contextTokens: 90_000, model: 'claude-haiku-5-5-20261001' }), COLD, { key: KEY }) ?? 0)).toBe(18_000)
    // The manager: no key to compare.
    expect(micro(nextPromptUsd(seat({ contextTokens: 100_000, launchKey: '' }), COLD) ?? 0)).toBe(1_600_000)
  })

  test('only a cold seat has a price: a warm one and one with no word have none', () => {
    expect(nextPromptUsd(seat(), WARM, { key: KEY })).toBeUndefined()
    expect(nextPromptUsd(seat(), undefined, { key: KEY })).toBeUndefined()
    expect(nextPromptUsd(undefined, COLD, { key: KEY })).toBeUndefined()
  })

  test('a seat whose model has no price shows none, until the boss enters one in crew.json', () => {
    const own = { 'claude-sonnet-5': { input: 3, cacheWrite: 6, cacheRead: 0.3, output: 15 } }

    expect(nextPromptUsd(seat({ model: 'claude-sonnet-5' }), COLD, { key: KEY })).toBeUndefined()
    expect(nextPromptUsd(seat({ model: '' }), COLD, { key: KEY })).toBeUndefined()
    expect(micro(nextPromptUsd(seat({ model: 'claude-sonnet-5', contextTokens: 50_000 }), COLD, { key: KEY, own }) ?? 0)).toBe(300_000)
    // His own figure for a model the table knows wins.
    expect(micro(nextPromptUsd(seat({ contextTokens: 50_000 }), COLD, { key: KEY, own: { 'claude-fable-5-2': { input: 1, cacheWrite: 2, cacheRead: 0.1, output: 5 } } }) ?? 0)).toBe(100_000)
  })

  test('no price when the seat’s settings changed since its last run: the model that will answer has not run yet', () => {
    expect(nextPromptUsd(seat(), COLD, { key: 'haiku|medium|Bash,Read||' })).toBeUndefined()
  })

  test('no price for a seat whose entries live five minutes: that rate is not in the table', () => {
    expect(nextPromptUsd(seat({ cacheShort: true }), COLD, { key: KEY })).toBeUndefined()
  })

  test('no price while the books hold no size of the conversation', () => {
    expect(nextPromptUsd(seat({ contextTokens: 0 }), COLD, { key: KEY })).toBeUndefined()
  })
})

describe('what a seat last did, in two lines (G6)', () => {
  test('task: the work id and the first line of the order, cut to 80 characters; nothing without an order', () => {
    expect(taskOf({ work: 'W-3', text: 'Add discount codes to checkout\n\nThe codes are in the catalog service.' })).toBe('W-3 Add discount codes to checkout')
    expect(taskOf({ work: 'W-3', text: '\n\n  Add discount codes  \n' })).toBe('W-3 Add discount codes')
    // An order about Crew begins with a heading over what the boss typed: its work item says what it is about.
    expect(taskOf({ work: 'W-3', text: 'The boss typed, oldest first:\n  a star' }, 'Crew: a star')).toBe('W-3 Crew: a star')
    expect(taskOf({ work: 'W-3', text: 'x'.repeat(200) })).toBe(`W-3 ${'x'.repeat(78)} …`)
    expect(taskOf({ work: 'W-3', text: '' })).toBe('W-3')
    expect(taskOf({ text: 'An order outside any work' })).toBe('An order outside any work')
    expect(taskOf(undefined)).toBe('')
  })

  test('task: the onboarding order is the office’s own text, so its task is the work id alone', () => {
    expect(taskOf({ work: 'onboard', text: 'Read your repo, write your service document, save your card.' })).toBe('onboard')
  })

  test('last: the first line of the run’s last report, cut to 120 characters', () => {
    expect(lastOf('Discount codes are validated in checkout.ts; tests pass\n\nDetails follow.', 'done')).toBe('Discount codes are validated in checkout.ts; tests pass')
    expect(lastOf('y'.repeat(300), 'done')).toBe(`${'y'.repeat(118)} …`)
  })

  test('last: without a report, the first line of the run’s final text', () => {
    expect(lastOf(undefined, 'I asked payments which queue to use.\nWaiting for the answer.')).toBe('I asked payments which queue to use.')
    expect(lastOf('   ', 'Nothing to do.')).toBe('Nothing to do.')
  })

  test('last: never one of the mod’s own texts (the closing word, the line of a cut turn, the line of a nested session)', () => {
    expect(lastOf(undefined, 'done')).toBe('')
    expect(lastOf(undefined, ' Done.\n')).toBe('')
    expect(lastOf(undefined, 'DONE')).toBe('')
    expect(lastOf(undefined, LIMIT_CUT)).toBe('')
    expect(lastOf(undefined, NESTED_SESSION)).toBe('')
    expect(lastOf(undefined, '')).toBe('')
    // A sentence of the model's own that begins with the word is its own.
    expect(lastOf(undefined, 'Done with the refund path; the tests pass.')).toBe('Done with the refund path; the tests pass.')
  })
})
