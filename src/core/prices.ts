// What a model costs (G4): the one place where the mod knows a price. Every other dollar figure of the books is the
// engine's own (a run's result, a session's running total); a price is needed only for money that has not been spent
// yet, which no result can name. Pure.
//
// The figures are list prices in US dollars for a million tokens. Only models that were measured here are in the
// table; a seat on any other model has no price until the boss enters one in crew.json (`prices`).

import type { Price } from './types'

/**
 * By the start of a model's id. Each figure was solved from the per-model usage and cost of recorded `claude -p`
 * runs on that model, and gives their cost again to the last digit.
 *
 * not run: a request above 200,000 tokens (whether another rate holds there was never measured).
 */
export const PRICES: Readonly<Record<string, Price>> = Object.freeze({
  // measured 2026-11-21, list price. One run: 6,782 tokens written for an hour, 5,206 read, 2 in, 4 out = $0.1097292.
  'claude-fable-5-2': Object.freeze({ input: 8.0, cacheWrite: 16.0, cacheRead: 0.2, output: 40.0 }),
  // measured 2026-11-21, list price. One run: 8,592 tokens written for an hour, 55,863 read, 8 in, 337 out = $0.00244633.
  'claude-haiku-5-5': Object.freeze({ input: 0.1, cacheWrite: 0.2, cacheRead: 0.01, output: 0.5 }),
})

/**
 * The price of a model: the entry with the longest key the id starts with (`claude-haiku-5-5-20261001` is priced by
 * `claude-haiku-5-5`), letter case aside. `own` is the boss's map from crew.json: its entry wins over the table's for
 * the same key. Undefined for a model nobody priced, and for no id.
 */
export function priceOf(model: string, own: Readonly<Record<string, Price>> = {}): Price | undefined {
  const id = model.trim().toLowerCase()
  let found: { key: string; price: Price } | undefined

  if (id === '') return undefined

  // The table first, the boss's entries after it: of two equal keys the later one stays.
  for (const [name, price] of [...Object.entries(PRICES), ...Object.entries(own)]) {
    const key = name.trim().toLowerCase()

    if (key !== '' && id.startsWith(key) && (found === undefined || key.length >= found.key.length)) found = { key, price }
  }

  return found?.price
}
