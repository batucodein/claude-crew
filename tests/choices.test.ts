import { describe, expect, test } from 'claude-code/testing'

import { EFFORTS } from '../src/core/config'
import type { Choice, ModelName, SeatRow } from '../src/core/types'
import { askChoices, compactChoices, effortChoices, limitChoices, modelChoices, raised } from '../src/ui/choices'
import type { Choices } from '../src/ui/choices'

const NAMES: ModelName[] = [
  { word: 'default', name: 'opus 5.6', listed: true },
  { word: 'opus', name: 'opus 5.6', listed: true },
  { word: 'fable', name: 'fable 5.2', listed: true },
  { word: 'sonnet', name: 'sonnet 5.6', listed: true },
  { word: 'haiku', name: 'haiku 5.5', listed: true },
]
const NONE: Choice = { own: '', base: '' }
const row = (over: Partial<SeatRow['choices']>, kind: SeatRow['kind'] = 'service'): Pick<SeatRow, 'choices' | 'kind'> => ({ kind, choices: { model: NONE, effort: NONE, compactAt: NONE, limit: NONE, ...over } })
/** What the picker shows while it is closed. */
const shows = (all: Choices): string | undefined => all.options.find(one => one.value === all.value)?.label
const labels = (all: Choices): string[] => all.options.map(one => one.label)
const values = (all: Choices): string[] => all.options.map(one => one.value)

describe('the model', () => {
  test('every model stands with its number, and the default says which one it is', () => {
    const all = modelChoices(row({ model: { own: '', base: 'sonnet' } }), NAMES)

    expect(shows(all)).toBe('default (sonnet 5.6)')
    expect(labels(all)).toEqual(['default (sonnet 5.6)', 'haiku 5.5', 'sonnet 5.6', 'opus 5.6', 'fable 5.2'])
    // What a pick sets is the word: which model that is may change with the next update of Claude Code.
    expect(values(all)).toEqual(['default', 'haiku', 'sonnet', 'opus', 'fable'])
  })

  test('a model of its own', () => {
    expect(shows(modelChoices(row({ model: { own: 'opus', base: 'sonnet' } }), NAMES))).toBe('opus 5.6')
  })

  test('nobody knows the numbers yet: the words alone, and nothing is made up', () => {
    const all = modelChoices(row({ model: { own: '', base: 'sonnet' } }), [])

    expect(labels(all)).toEqual(['default (sonnet)', 'haiku', 'sonnet', 'opus', 'fable'])
  })

  test('only what this Claude Code offers is offered; what it has beside the four words stands behind them', () => {
    const some: ModelName[] = [{ word: 'sonnet', name: 'sonnet 5.6', listed: true }, { word: 'sonnet[1m]', name: 'sonnet 5.6 1M', listed: true }, { word: 'haiku', name: 'haiku 5.5', listed: true }]

    expect(values(modelChoices(row({ model: { own: '', base: 'sonnet' } }), some))).toEqual(['default', 'haiku', 'sonnet', 'sonnet[1m]'])
  })

  test('known from a member’s run alone, with no list of Claude Code’s: that word has its number, and all four are still offered', () => {
    const all = modelChoices(row({ model: { own: '', base: 'sonnet' } }), [{ word: 'sonnet', name: 'sonnet 5.6', listed: false }])

    expect(labels(all)).toEqual(['default (sonnet 5.6)', 'haiku', 'sonnet 5.6', 'opus', 'fable'])
  })

  test('a model set by hand joins the list, an id behind its name: it cannot be taken for the word that has the same number today', () => {
    const all = modelChoices(row({ model: { own: 'claude-opus-4-8', base: 'sonnet' } }), NAMES)

    expect(all.value).toBe('claude-opus-4-8')
    expect(shows(all)).toBe('opus 4.8 (claude-opus-4-8)')
    expect(shows(modelChoices(row({ model: { own: 'house-model', base: 'sonnet' } }), NAMES))).toBe('house-model')
    expect(labels(modelChoices(row({ model: { own: 'claude-opus-5-6', base: 'sonnet' } }), NAMES))).toEqual(['default (sonnet 5.6)', 'haiku 5.5', 'sonnet 5.6', 'opus 5.6', 'fable 5.2', 'opus 5.6 (claude-opus-5-6)'])
  })

  test('no model named by the seat or by the team: what Claude Code runs then, where that is known', () => {
    expect(shows(modelChoices(row({ model: { own: '', base: '' } }), NAMES))).toBe('default (opus 5.6)')
    expect(shows(modelChoices(row({ model: { own: 'none', base: 'sonnet' } }), NAMES))).toBe('none (opus 5.6)')
    expect(shows(modelChoices(row({ model: { own: 'none', base: 'sonnet' } }), []))).toBe('Claude Code decides')
    expect(shows(modelChoices(row({ model: { own: '', base: '' } }), []))).toBe('default (Claude Code decides)')
  })
})

describe('the effort, compact at, the limit', () => {
  test('the effort', () => {
    const all = effortChoices(row({ effort: { own: '', base: 'medium' } }))

    expect(shows(all)).toBe('default (medium)')
    expect(values(all)).toEqual(['default', ...EFFORTS])
    expect(shows(effortChoices(row({ effort: { own: 'xhigh', base: 'medium' } })))).toBe('xhigh')
    expect(shows(effortChoices(row({ effort: { own: '', base: '' } })))).toBe('default (Claude Code decides)')
  })

  test('compact at: the default is the growth rule of the team, or its percentage; the manager’s is Claude Code’s own', () => {
    const all = compactChoices(row({ compactAt: { own: '', base: '30k growth' } }))

    expect(labels(all)).toEqual(['default (30k growth)', '20%', '40%', '60%', '80%', 'other…'])
    expect(shows(compactChoices(row({ compactAt: { own: '', base: '60%' } })))).toBe('default (60%)')
    expect(shows(compactChoices(row({ compactAt: { own: '', base: '' } }, 'manager')))).toBe('default (Claude Code decides)')
    expect(values(compactChoices(row({ compactAt: { own: '35%', base: '30k growth' } })))).toEqual(['default', '20%', '40%', '60%', '80%', '35%', 'other'])
    expect(shows(compactChoices(row({ compactAt: { own: 'none', base: '60%' } })))).toBe('by growth alone')
  })

  test('the limit of a member: its default, no limit, the steps, an amount of its own, and `other…` last', () => {
    expect(labels(limitChoices(row({ limit: { own: '', base: 'none' } })))).toEqual(['default (none)', 'none', '$1', '$2', '$5', '$10', '$20', '$50', '$100', 'other…'])
    expect(shows(limitChoices(row({ limit: { own: '', base: '$5' } })))).toBe('default ($5)')

    const own = limitChoices(row({ limit: { own: '$12.50', base: '$5' } }))

    expect(shows(own)).toBe('$12.50')
    expect(values(own).slice(-2)).toEqual(['$12.50', 'other'])
  })

  test('the manager’s limit has no default but none', () => {
    const all = limitChoices(row({ limit: { own: '', base: 'none' } }, 'manager'))

    expect(shows(all)).toBe('none')
    expect(values(all)).toEqual(['none', '$1', '$2', '$5', '$10', '$20', '$50', '$100', 'other'])
    expect(shows(limitChoices(row({ limit: { own: '$20', base: 'none' } }, 'manager')))).toBe('$20')
  })

  test('the value a picker stands on is always one of its options, each once', () => {
    for (const own of ['', 'none', 'opus', '$5', '$7.25', '40%', '41%', 'high', 'x y'])
      for (const base of ['', 'none', 'sonnet', '$5', '30k growth'])
        for (const kind of ['service', 'manager'] as const)
          for (const all of [modelChoices(row({ model: { own, base } }, kind), NAMES), effortChoices(row({ effort: { own, base } }, kind)), compactChoices(row({ compactAt: { own, base } }, kind)), limitChoices(row({ limit: { own, base } }, kind))]) {
            expect(values(all)).toContain(all.value)
            expect(new Set(values(all)).size).toBe(all.options.length)
            expect(labels(all).every(label => label !== '')).toBe(true)
            // No two of them read the same: the closed picker shows the label alone.
            expect(new Set(labels(all)).size).toBe(all.options.length)
          }
  })

  test('the questions before the manager’s commands', () => {
    expect(askChoices({ asks: true })).toEqual({ value: 'on', options: [{ value: 'on', label: 'on' }, { value: 'off', label: 'off' }] })
    expect(askChoices({ asks: false }).value).toBe('off')
  })
})

describe('the next step of a limit', () => {
  test('is above the limit and above what was spent; there is none above the last step', () => {
    for (const [spent, limit, next] of [[5.02, 5, '$10'], [10.4, 5, '$20'], [0.5, 0.25, '$1'], [5, 5, '$10'], [3, 12.5, '$20'], [101, 100, undefined], [99, 100, undefined], [0, null, '$1']] as const)
      expect(raised({ monthUsd: spent, limitUsd: limit })).toBe(next)
  })
})

test('an effort that was set to none reads as what it does', () => {
  expect(shows(effortChoices(row({ effort: { own: 'none', base: 'medium' } })))).toBe('Claude Code decides')
})
