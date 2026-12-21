import { describe, expect, test } from 'claude-code/testing'

import { PRICES, priceOf } from '../src/core/prices'
import type { Price } from '../src/core/types'
import { COMPACT_RUN, TOOLS_RUN } from './fixtures/stream'

// What a model costs (G4). Pure: an id in, four rates out. The table is checked against what the engine itself
// charged in the recorded runs (tests/fixtures/stream.ts), so a wrong figure in it fails here.

type Json = Record<string, unknown>

/** The per-model usage of a recorded run's result: what it spent since the result before it. */
function usageOf(lines: readonly string[], model: string): Record<string, number> {
  const result = lines.map(line => JSON.parse(line) as Json).find(event => event.type === 'result')
  const since = (result?.model_usage_since_last_result ?? {}) as Record<string, Record<string, number>>
  const usage = since[model]

  if (usage === undefined) throw new Error(`the recorded run names no usage of ${model}`)

  return usage
}

/** Millionths of a dollar: the precision the engine's own cost has. */
const micro = (usd: number): number => Math.round(usd * 1e8) / 100

describe('the table of prices (G4)', () => {
  test('it holds the two models that were measured, each with four rates in US dollars for a million tokens', () => {
    expect(PRICES).toEqual({
      'claude-fable-5-2': { input: 8, cacheWrite: 16, cacheRead: 0.2, output: 40 },
      'claude-haiku-5-5': { input: 0.1, cacheWrite: 0.2, cacheRead: 0.01, output: 0.5 },
    })
  })

  test('the rates give the cost of a recorded run again, to the last digit the engine names', () => {
    const haiku = PRICES['claude-haiku-5-5']
    const used = usageOf(TOOLS_RUN, 'claude-haiku-5-5')

    if (haiku === undefined) throw new Error('no price of the recorded model')

    // Every cache write of that run was a one-hour entry: `cacheWrite` is that rate.
    expect(used.cacheCreationEphemeral5mInputTokens).toBe(0)
    expect(micro(((used.inputTokens ?? 0) * haiku.input + (used.cacheCreationInputTokens ?? 0) * haiku.cacheWrite + (used.cacheReadInputTokens ?? 0) * haiku.cacheRead + (used.outputTokens ?? 0) * haiku.output) / 1e6)).toBe(micro(used.costUSD ?? 0))
  })

  // The run the table names beside the Fable row is not among the recorded streams of this folder: the figures are
  // the ones the table's own comment gives. This holds the comment and the rates together, and proves no more.
  test('the Fable rates give the cost the table names for the run they were solved from: 6,782 written, 5,206 read, 2 in, 4 out are $0.1097292', () => {
    const fable = PRICES['claude-fable-5-2']

    if (fable === undefined) throw new Error('no price of the measured model')

    expect(micro((2 * fable.input + 6782 * fable.cacheWrite + 5206 * fable.cacheRead + 4 * fable.output) / 1e6)).toBe(micro(0.1097292))
  })

  test('a five-minute entry has another rate, which the table does not hold: a recorded compaction does not add up with the one-hour rate', () => {
    const haiku = PRICES['claude-haiku-5-5']
    const used = usageOf(COMPACT_RUN, 'claude-haiku-5-5')

    if (haiku === undefined) throw new Error('no price of the recorded model')

    expect(used.cacheCreationEphemeral5mInputTokens).toBe(36)
    expect(used.cacheCreationEphemeral1hInputTokens).toBe(0)
    expect(micro(((used.inputTokens ?? 0) * haiku.input + (used.cacheCreationInputTokens ?? 0) * haiku.cacheWrite + (used.cacheReadInputTokens ?? 0) * haiku.cacheRead + (used.outputTokens ?? 0) * haiku.output) / 1e6)).toBeGreaterThan(micro(used.costUSD ?? 0))
  })

  test('the table cannot be changed by whoever reads it', () => {
    expect(Object.isFrozen(PRICES)).toBe(true)
    expect(Object.values(PRICES).every(price => Object.isFrozen(price))).toBe(true)
  })
})

describe('the price of a model (G4)', () => {
  const OWN: Record<string, Price> = {
    'claude-sonnet-5': { input: 3, cacheWrite: 6, cacheRead: 0.3, output: 15 },
    'claude-sonnet-5-1': { input: 4, cacheWrite: 8, cacheRead: 0.4, output: 20 },
    'claude-haiku-5-5': { input: 1, cacheWrite: 2, cacheRead: 0.1, output: 5 },
  }

  test('a model is priced by the key its id starts with: a dated id, a suffix of the engine', () => {
    expect(priceOf('claude-haiku-5-5')).toBe(PRICES['claude-haiku-5-5'])
    expect(priceOf('claude-haiku-5-5-20261001')).toBe(PRICES['claude-haiku-5-5'])
    expect(priceOf('claude-fable-5-2[1m]')).toBe(PRICES['claude-fable-5-2'])
    expect(priceOf('  Claude-Fable-5-2 ')).toBe(PRICES['claude-fable-5-2'])
  })

  test('of several keys the id starts with, the longest one prices it', () => {
    expect(priceOf('claude-sonnet-5', OWN)).toBe(OWN['claude-sonnet-5'])
    expect(priceOf('claude-sonnet-5-1-20270101', OWN)).toBe(OWN['claude-sonnet-5-1'])
    expect(priceOf('claude-sonnet-5-2', OWN)).toBe(OWN['claude-sonnet-5'])
  })

  test('a key of the boss’s own map wins over the same key of the table, and adds a model the table lacks', () => {
    expect(priceOf('claude-haiku-5-5', OWN)).toBe(OWN['claude-haiku-5-5'])
    expect(priceOf('claude-fable-5-2', OWN)).toBe(PRICES['claude-fable-5-2'])
    expect(priceOf('claude-sonnet-5')).toBeUndefined()
  })

  test('a model nobody priced has no price: no id, an alias, an id that only ends like a key, a key that is longer than the id', () => {
    expect(priceOf('')).toBeUndefined()
    expect(priceOf('sonnet')).toBeUndefined()
    expect(priceOf('opus', OWN)).toBeUndefined()
    expect(priceOf('us.claude-haiku-5-5')).toBeUndefined()
    expect(priceOf('claude-haiku-5')).toBeUndefined()
    expect(priceOf('claude-fable-5')).toBeUndefined()
    // A key of nothing prices nothing.
    expect(priceOf('claude-opus-5', { '': { input: 1, cacheWrite: 1, cacheRead: 1, output: 1 } })).toBeUndefined()
    // Nor does a name every object answers to.
    expect(priceOf('constructor')).toBeUndefined()
  })
})
