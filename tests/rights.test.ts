import { describe, expect, test } from 'claude-code/testing'

import { itemWord } from '../src/core/permissions'
import type { Item } from '../src/core/permissions'
import type { GearRow, KeptName, PaneUi, RightsRow, View } from '../src/core/types'
import { entryNames, gearFor, keptFirst, keptWith, lateNames, pressOf, rightsActs, rightsForList } from '../src/ui/rights'
import type { Hand, RightsPort } from '../src/ui/rights'

// What a press in the tab `permissions` does, up to the items the office is given: src/ui/rights.ts with an office that
// only writes down what it is asked. The drawing is in tests/pane.test.tsx, the wiring in tests/register-pane.test.tsx.

function row(over: Partial<RightsRow> = {}): RightsRow {
  return { name: 'orders', kind: 'service', may: ['edit', 'run'], skills: [], servers: [], plugins: [], later: [], host: '', refused: [], ...over }
}

const WITH_PR = ['edit', 'run', 'push', 'read-remote', 'pr']

function desk(rights: RightsRow[]) {
  const calls: string[][] = []
  const told: string[] = []
  const kept: GearRow[][] = []
  const hands: (Hand | undefined)[] = []
  const memo: RightsPort['memo'] = {}
  const at = { ui: { tab: 'permissions', seat: '', typing: '', amount: '', turn: 0, work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [], book: '', note: '', picking: null, naming: false, older: 0, leaf: 0 } as PaneUi, rights, office: true, gearFails: false }
  const office = {
    press: async (verb: 'allow' | 'deny', name: string, items: readonly Item[]) => (calls.push([verb, name, ...items.map(itemWord)]), verb === 'allow' ? 'given' : 'taken'),
    gear: async () => {
      calls.push(['gear'])

      if (at.gearFails) throw new Error('no')

      return [{ kind: 'skill' as const, name: 'ux', from: 'yours' as const }]
    },
  }
  // Drawn anew at each call, as the pane is: only `memo` outlives a drawing.
  const acts = () =>
    rightsActs({
      office: () => (at.office ? office : undefined),
      view: () => ({ rights: at.rights }) as View,
      ui: at.ui,
      moved: (change, hand) => {
        at.ui = change(at.ui)
        hands.push(hand?.(at.ui))
      },
      keep: rows => void kept.push(rows),
      told: line => void line.then(text => told.push(text)),
      memo,
    })

  return { calls, told, kept, hands, at, acts }
}

/** The office has answered every press it was handed: what it did is in the view, as `at.rights` says. */
async function answered(): Promise<void> {
  for (let turn = 0; turn < 5; turn++) await Promise.resolve()
}

describe('a press on a line of a member', () => {
  test('what is off is given, by its own word alone; the answer is told', async () => {
    const d = desk([row()])

    d.acts().pressRight('orders', 'pr')
    await Promise.resolve()
    await Promise.resolve()
    expect(d.calls).toEqual([['allow', 'orders', 'pr']])
    expect(d.told).toEqual(['given'])
  })

  test('the second press takes back everything the first one added, and only once', async () => {
    const d = desk([row()])

    d.acts().pressRight('orders', 'pr')
    d.at.rights = [row({ may: WITH_PR })]
    await answered()
    d.acts().pressRight('orders', 'pr')
    expect(d.calls[1]).toEqual(['deny', 'orders', 'push', 'read-remote', 'pr'])
    await answered()

    // On by another way later: a press takes the line it is on.
    d.acts().pressRight('orders', 'pr')
    expect(d.calls[2]).toEqual(['deny', 'orders', 'pr'])
  })

  test('the second press comes before the office has done the first: it takes that back all the same, and does not ask for it again', async () => {
    const d = desk([row({ skills: ['ux'] })])

    d.acts().pressRight('orders', 'pr')
    d.acts().pressRight('orders', 'pr')
    d.acts().pressRight('orders', 'skill:ux')
    d.acts().pressRight('orders', 'skill:ux')
    d.acts().pressRight('orders', 'skill:new', true)
    d.acts().pressRight('orders', 'skill:new', true)
    expect(d.calls).toEqual([
      ['allow', 'orders', 'pr'],
      ['deny', 'orders', 'push', 'read-remote', 'pr'],
      ['deny', 'orders', 'skill:ux'],
      ['allow', 'orders', 'skill:ux'],
      ['allow', 'orders', 'skill:new'],
      ['deny', 'orders', 'skill:new'],
    ])
    // Once all is answered, what the office says counts again.
    d.at.rights = [row({ skills: ['ux'] })]
    await answered()
    d.acts().pressRight('orders', 'skill:ux')
    expect(d.calls.at(-1)).toEqual(['deny', 'orders', 'skill:ux'])
  })

  test('what the member had before the first press stays', () => {
    const d = desk([row({ may: ['edit', 'run', 'push'] })])

    d.acts().pressRight('orders', 'pr')
    d.at.rights = [row({ may: WITH_PR })]
    d.acts().pressRight('orders', 'pr')
    expect(d.calls[1]).toEqual(['deny', 'orders', 'read-remote', 'pr'])
  })

  test('anything else of that member that changed in between, or another line or member: the line alone', async () => {
    const d = desk([row(), row({ name: 'payments', may: WITH_PR })])

    d.acts().pressRight('orders', 'pr')
    d.at.rights = [row({ may: WITH_PR, skills: ['ux'] }), row({ name: 'payments', may: WITH_PR })]
    await answered()
    d.acts().pressRight('orders', 'pr')
    expect(d.calls[1]).toEqual(['deny', 'orders', 'pr'])

    d.at.rights = [row(), row({ name: 'payments', may: WITH_PR })]
    await answered()
    d.acts().pressRight('orders', 'pr')
    await answered()
    d.acts().pressRight('payments', 'pr')
    await answered()
    expect(d.calls[3]).toEqual(['deny', 'payments', 'pr'])

    d.acts().pressRight('orders', 'pr')
    d.at.rights = [row({ may: WITH_PR })]
    d.acts().pressRight('orders', 'push')
    expect(d.calls[5]).toEqual(['deny', 'orders', 'push'])
  })

  test('what waits for the next start and what is refused is no change: the second press still takes all back', () => {
    const d = desk([row({ refused: [{ need: 'pr', what: 'gh pr create', n: 1, at: 1 }] })])

    d.acts().pressRight('orders', 'pr')
    d.at.rights = [row({ may: WITH_PR, later: ['push', 'pr'] })]
    d.acts().pressRight('orders', 'pr')
    expect(d.calls[1]).toEqual(['deny', 'orders', 'push', 'read-remote', 'pr'])
  })

  test('the office did not give it: the next press asks for it again', async () => {
    const d = desk([row()])

    d.acts().pressRight('orders', 'pr')
    await answered()
    d.acts().pressRight('orders', 'pr')
    expect(d.calls).toEqual([['allow', 'orders', 'pr'], ['allow', 'orders', 'pr']])
  })

  test('a name goes in one piece whatever stands in it, and `*` as it is typed', () => {
    const d = desk([row({ servers: ['claude.ai Gmail'], skills: ['*'], plugins: ['manual@official'] })])

    d.acts().pressRight('orders', 'mcp:claude.ai Gmail')
    d.acts().pressRight('orders', 'skill:*')
    d.acts().pressRight('orders', 'plugin:manual@official')
    d.acts().pressRight('orders', 'mcp:claude.ai Google Drive')
    expect(d.calls).toEqual([['deny', 'orders', 'mcp:claude.ai Gmail'], ['deny', 'orders', 'skill:*'], ['deny', 'orders', 'plugin:manual@official'], ['allow', 'orders', 'mcp:claude.ai Google Drive']])
  })

  test('no office in this session, a member that left, a word that is no item: nothing', () => {
    const d = desk([row()])

    d.acts().pressRight('billing', 'pr')
    d.acts().pressRight('orders', 'nonsense')
    d.at.office = false
    d.acts().pressRight('orders', 'pr')
    d.acts().pickGear('skill')
    expect(d.calls).toEqual([])
    expect(pressOf(row(), 'nonsense', undefined)).toBeUndefined()
  })
})

describe('where the boss is in the tab', () => {
  test('one member is open at a time, and a list closes with it; from the team’s tab the member is opened, never closed', () => {
    const d = desk([row(), row({ name: 'payments' })])

    d.acts().pickRights('orders')
    d.acts().pickGear('skill')
    d.acts().pageGear(1, 5)
    expect(d.at.ui).toMatchObject({ member: 'orders', list: 'skill', page: 1 })
    d.acts().pickRights('payments')
    expect(d.at.ui).toMatchObject({ member: 'payments', list: '', page: 0, kept: [] })
    d.acts().pickRights('payments')
    expect(d.at.ui).toMatchObject({ member: '', list: '' })

    d.at.ui = { ...d.at.ui, tab: 'team', seat: 'orders' }
    d.acts().showRights('orders')
    expect(d.at.ui).toMatchObject({ tab: 'permissions', member: 'orders', seat: 'orders' })
    d.acts().showRights('orders')
    expect(d.at.ui).toMatchObject({ tab: 'permissions', member: 'orders' })
  })

  test('a press that changes what is drawn above it names the button that has the keyboard then, by a key the drawing before it has not', () => {
    const d = desk([row(), row({ name: 'payments' })])
    const handed = (press: () => void): Hand | undefined => {
      press()

      return d.hands.at(-1)
    }

    // From the team's tab: the member's name, so that the next Enter switches nothing. It is brought into view as well, for a click.
    d.at.ui = { ...d.at.ui, tab: 'team', seat: 'orders' }
    expect(handed(() => d.acts().showRights('orders'))).toEqual({ key: 'title:rights:orders', show: 'center' })
    expect(handed(() => d.acts().pickRights('payments'))).toEqual({ key: 'title:rights:payments', show: 'center' })
    // From there a second press closes it, and the keyboard is back on the row.
    expect(handed(() => d.acts().pickRights('payments'))).toEqual({ key: 'rights:payments' })
    expect(handed(() => d.acts().pickRights('payments'))).toEqual({ key: 'title:rights:payments', show: 'center' })
    // A list that opens is brought to the top of the pane; one that closes gives its names back to the entry above.
    expect(handed(() => d.acts().pickGear('skill'))).toEqual({ key: 'add:payments:skill:open', show: 'start' })
    expect(handed(() => d.acts().pickGear('mcp'))).toEqual({ key: 'add:payments:mcp:open', show: 'start' })
    expect(handed(() => d.acts().pickGear('mcp'))).toEqual({ key: 'add:payments:mcp' })
    d.acts().pickGear('skill')
    // `more` can be pressed through to the last page, and `back` to the first one.
    expect(handed(() => d.acts().pageGear(1, 2))).toEqual({ key: 'more:payments:1' })
    expect(handed(() => d.acts().pageGear(1, 2))).toEqual({ key: 'back:payments:2' })
    expect(handed(() => d.acts().pageGear(-1, 2))).toEqual({ key: 'back:payments:1' })
    expect(handed(() => d.acts().pageGear(-1, 2))).toEqual({ key: 'more:payments:0' })

    // Two presses on one drawing turn two pages, and none goes beyond the ends.
    const drawn = d.acts()

    drawn.pageGear(1, 2)
    expect(handed(() => drawn.pageGear(1, 2))).toEqual({ key: 'back:payments:2' })
    expect(handed(() => drawn.pageGear(1, 2))).toEqual({ key: 'back:payments:2' })
    expect(d.at.ui.page).toBe(2)
  })

  test('a name that is pressed keeps its line until the entry or its list is opened or closed; a permission has one anyway', () => {
    const d = desk([row({ skills: ['ux'], refused: [{ need: 'skill:asked', what: '', n: 1, at: 1 }, { need: 'merge', what: '', n: 1, at: 1 }] }), row({ name: 'payments' })])

    // The name that was refused by then keeps it from the start: a press on any other may take its refusal away.
    const asked = { word: 'skill:asked', at: 'refused' }

    d.acts().pickRights('orders')
    d.acts().pressRight('orders', 'merge')
    expect(d.at.ui.kept).toEqual([asked])
    d.acts().pressRight('orders', 'skill:ux')
    d.acts().pressRight('orders', 'skill:ux')
    expect(d.at.ui.kept).toEqual([asked, { word: 'skill:ux', at: 'had' }])

    for (const [press, kept] of [[() => d.acts().pickGear('skill'), [asked]], [() => d.acts().pickGear('skill'), [asked]], [() => d.acts().pickRights('payments'), []], [() => d.acts().showRights('orders'), [asked]]] as const) {
      press()
      expect(d.at.ui.kept).toEqual([...kept])
      d.acts().pressRight('orders', 'skill:new', true)
      expect(d.at.ui.kept).toContainEqual({ word: 'skill:new', at: 'list' })
    }

    // Another page of the list is the same list.
    d.acts().pageGear(1, 2)
    expect(d.at.ui.kept).toContainEqual({ word: 'skill:new', at: 'list' })
  })

  test('opening a list asks the office for it, closing it asks nothing, and a failure leaves what was read', async () => {
    const d = desk([row()])

    d.acts().pickGear('skill')
    d.acts().pickGear('skill')
    await new Promise<void>(done => void Promise.resolve().then(() => Promise.resolve().then(() => done())))
    expect(d.calls).toEqual([['gear']])
    expect(d.kept).toEqual([[{ kind: 'skill', name: 'ux', from: 'yours' }]])
    d.at.gearFails = true
    d.acts().pickGear('mcp')
    await new Promise<void>(done => void Promise.resolve().then(() => Promise.resolve().then(() => done())))
    expect(d.kept).toHaveLength(1)
    expect(d.at.ui.list).toBe('mcp')
  })
})

test('what can be given: one kind, each name once, the boss’s own first; not what it has, nor another member’s repository', () => {
  const gear: GearRow[] = [
    { kind: 'skill', name: 'b', from: 'built-in' },
    { kind: 'skill', name: 'z', from: 'yours' },
    { kind: 'skill', name: 'a', from: 'yours' },
    { kind: 'skill', name: 'a', from: 'repository', of: 'orders' },
    { kind: 'skill', name: 'theirs', from: 'repository', of: 'payments' },
    { kind: 'skill', name: 'has', from: 'yours' },
    { kind: 'mcp', name: 'github', from: 'yours' },
  ]

  expect(gearFor(gear, 'skill', row(), name => name === 'has').map(one => one.name)).toEqual(['a', 'z', 'b'])
})

describe('the lines that stay (PROTOCOL 10 Pane)', () => {
  const words = (one: RightsRow, kept: KeptName[]): string[] => entryNames(one, kept).map(itemWord)

  test('an entry has its names by kind and then by name, whether they are on or off', () => {
    const one = row({ skills: ['m', 'z'], servers: ['b'], plugins: ['a@x'], refused: [{ need: 'mcp:a', what: '', n: 1, at: 1 }, { need: 'skill:n', what: '', n: 1, at: 1 }, { need: 'claude', what: '', n: 1, at: 1 }] })
    const all = ['skill:m', 'skill:n', 'skill:z', 'mcp:a', 'mcp:b', 'plugin:a@x']

    expect(words(one, keptFirst(one))).toEqual(all)

    // Whatever is given and taken: the same lines in the same order.
    const kept = keptWith(keptFirst(one), one, 'skill:z', false)

    expect(words({ ...one, skills: ['m'] }, kept)).toEqual(all)
    expect(words({ ...one, skills: ['m', 'n'], refused: [] }, keptWith(kept, one, 'skill:n', false))).toEqual(all)
  })

  test('a plugin that is given takes the refusals of all that comes with it away: their lines stay', () => {
    const one = row({ refused: [{ need: 'skill:kit:words', what: '', n: 1, at: 1 }, { need: 'plugin:kit', what: '', n: 1, at: 1 }] })
    const kept = keptWith(keptFirst(one), one, 'plugin:kit@x', true)

    expect(words(one, kept)).toEqual(['skill:kit:words', 'plugin:kit'])
    expect(words({ ...one, plugins: ['kit@x'], refused: [] }, kept)).toEqual(['skill:kit:words', 'plugin:kit'])
  })

  test('what is refused after the entry was opened has its line at the end, and keeps it there', () => {
    const before = row({ skills: ['m'] })
    const after = row({ skills: ['m'], refused: [{ need: 'skill:a', what: '', n: 1, at: 1 }] })
    const late = (one: RightsRow, kept: KeptName[]): string[] => lateNames(one, kept).map(itemWord)

    expect([words(after, keptFirst(before)), late(after, keptFirst(before))]).toEqual([['skill:m'], ['skill:a']])

    const kept = keptWith(keptFirst(before), after, 'skill:a', false)

    expect(kept).toEqual([{ word: 'skill:a', at: 'late' }])
    expect([words(row({ skills: ['a', 'm'] }), kept), late(row({ skills: ['a', 'm'] }), kept)]).toEqual([['skill:m'], ['skill:a']])
    expect(keptWith(kept, row({ skills: ['a', 'm'] }), 'skill:a', false)).toEqual(kept)
  })

  test('the list is made from what the member had when it was opened: what was given from it is still there, what was taken away above it is not', () => {
    const kept: KeptName[] = [{ word: 'skill:new', at: 'list' }, { word: 'skill:asked', at: 'refused' }, { word: 'skill:old', at: 'had' }, { word: 'mcp:docs', at: 'had' }]

    expect(rightsForList(row({ skills: ['asked', 'new', 'other'], servers: [] }), kept)).toMatchObject({ skills: ['other', 'old'], servers: ['docs'] })
    // Every one taken away: now each of them can be given.
    expect(rightsForList(row(), [{ word: 'skill:*', at: 'had' }]).skills).toEqual([])
  })
})
