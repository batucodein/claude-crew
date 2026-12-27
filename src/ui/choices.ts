// What the pickers of an open seat offer and how each value reads: a model with its number, a default with what it is
// now, and `other…` where an amount can be typed. Pure.

import { EFFORTS } from '../core/config'
import { modelShown } from '../core/models'
import type { ModelName, SeatRow } from '../core/types'

/** What a picker is drawn from: the value it stands on and what it offers. `value` always stands among the options. */
export type Choices = { value: string; options: { value: string; label: string }[] }

/** The words for the models where Claude Code has not said which ones it has. */
export const MODELS: readonly string[] = Object.freeze(['haiku', 'sonnet', 'opus', 'fable'])
export const COMPACT_ATS: readonly string[] = Object.freeze(['20%', '40%', '60%', '80%'])
/** US dollars a month. */
export const LIMITS: readonly string[] = Object.freeze(['none', '$1', '$2', '$5', '$10', '$20', '$50', '$100'])
/** The value of the last option of `compact at` and of `limit`: a field opens in which an amount is typed. */
export const OTHER = 'other'

/** What a setting reads where neither the seat nor the team names a value. */
const ENGINE = 'Claude Code decides'

function picker(own: string, base: string, known: readonly string[], label: (value: string) => string, more: { value: string; label: string }[] = []): Choices {
  const value = own === '' ? 'default' : own
  const values = ['default', ...known, ...(value === 'default' || known.includes(value) ? [] : [value])]

  return { value, options: [...values.map(one => ({ value: one, label: one === 'default' ? `default (${base})` : label(one) })), ...more] }
}

export function modelChoices(row: Pick<SeatRow, 'choices'>, names: readonly ModelName[]): Choices {
  const { own, base } = row.choices.model
  const engine = names.find(one => one.word === 'default')?.name ?? ENGINE
  const said = names.filter(one => one.listed && one.word !== 'default').map(one => one.word)
  // Claude Code's own list where there is one: it holds what this account can run. The four words in their usual order first.
  const known = said.length === 0 ? MODELS : [...MODELS.filter(word => said.includes(word)), ...said.filter(word => !MODELS.includes(word))]
  const shown = (word: string): string => (word === 'none' ? engine : modelShown(word, names))
  // A value that was set by hand names itself: `opus 5.6 (claude-opus-5-6)` stays that model, while `opus 5.6` follows the word.
  const label = (word: string): string => {
    const name = shown(word)

    if (word === 'none') return name === ENGINE ? name : `none (${name})`

    return known.includes(word) || name === word ? name : `${name} (${word})`
  }

  return picker(own, base === '' ? engine : shown(base), known, label)
}

export function effortChoices(row: Pick<SeatRow, 'choices'>): Choices {
  const { own, base } = row.choices.effort

  return picker(own, base === '' ? ENGINE : base, EFFORTS, word => (word === 'none' ? ENGINE : word))
}

export function compactChoices(row: Pick<SeatRow, 'choices'>): Choices {
  const { own, base } = row.choices.compactAt

  // `none` set by hand: no percentage of its own, so the growth rule alone.
  return picker(own, base === '' ? ENGINE : base, COMPACT_ATS, word => (word === 'none' ? 'by growth alone' : word), [{ value: OTHER, label: 'other…' }])
}

/** The manager's limit has no default but none, so it is not offered one. */
export function limitChoices(row: Pick<SeatRow, 'choices' | 'kind'>): Choices {
  const { own, base } = row.choices.limit
  const all = picker(own, base === '' ? 'none' : base, LIMITS, word => word, [{ value: OTHER, label: 'other…' }])

  if (row.kind !== 'manager') return all

  return { value: own === '' ? 'none' : own, options: all.options.filter(one => one.value !== 'default') }
}

export function askChoices(row: Pick<SeatRow, 'asks'>): Choices {
  return { value: row.asks === false ? 'off' : 'on', options: ['on', 'off'].map(value => ({ value, label: value })) }
}

/** The next step of the limit above what was spent and above the limit itself; undefined above the last one. */
export function raised(row: Pick<SeatRow, 'monthUsd' | 'limitUsd'>): string | undefined {
  return LIMITS.find(one => one !== 'none' && Number(one.slice(1)) > Math.max(row.monthUsd, row.limitUsd ?? 0))
}
