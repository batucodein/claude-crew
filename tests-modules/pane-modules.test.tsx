import { describe, expect, test } from 'claude-code/testing'

import type { PaneUi, SeatRow, View } from '../src/core/types'
import { drawPane } from '../src/ui/pane'
import type { PaneElements } from '../src/ui/pane'
import { heirsOf, ringIn } from '../src/ui/ring'
import { BY, IDLE, SLOW, SURFACES, at, boss, detailsOf, dice, elements, keys, keysIn, laid, listOf, many, mount, onBranch, placed, rightsRow, rootOf, runsOf, seat, shown, stand, under, viewOf, walk, wide } from '../tests/helpers/team-pane'
import type { Node, Pane } from '../tests/helpers/team-pane'

// The tab `Team` of a crew with submanagers: the list by module, whom a member stands under, whom a submanager leads.

const ROWS = placed({ sales: ['catalog', 'search', 'orders'], billing: ['payments', 'invoices', 'refunds', 'tax'] }, ['docs'], {
  manager: { contextPercent: 9, warmth: 'warm' },
  docs: { contextPercent: 6 },
  sales: { phase: 'waiting', note: 'on orders', contextPercent: 21, warmth: 'warm' },
  catalog: { contextPercent: 12 },
  search: { contextPercent: 62 },
  orders: { phase: 'working', note: 'Edit src/pricing.ts', task: 'W-3 Take the discount off', contextPercent: 31 },
  billing: { phase: 'waiting', note: 'on payments, invoices', contextPercent: 17, monthUsd: 0.61, costUsd: 1.33, teamUsd: 7.05 },
  payments: { phase: 'needs you', monthUsd: 5.02, limitUsd: 5, contextPercent: 44 },
  invoices: { phase: 'waiting', note: 'for billing' },
  refunds: { contextPercent: 8 },
  tax: { contextPercent: 12 },
})

const edited = (over: Record<string, Partial<SeatRow>>, rows: readonly SeatRow[] = ROWS): SeatRow[] => rows.map(row => ({ ...row, ...over[row.name] }))

/** The pane at a size, without a surface. */
function drawn(els: PaneElements, view: View, over: Partial<PaneUi>, columns: number, lines: number, viewOnly = false): Node {
  return rootOf(drawPane(els, view, at(over), IDLE, columns, lines, viewOnly))
}

const picture = (root: Node, columns: number): string[] => laid(root, columns).map(line => line.trimEnd())

/** What is wrong with a drawing: a line that does not fit, a seat that is there twice or not at all, two buttons of one key, a word that is none, what would move the cursor. */
function faults(root: Node, view: View, columns: number): string[] {
  const all = keysIn(root)
  const lines = laid(root, columns)

  return [
    ...lines.filter(line => line.includes('!!') || wide(line) > columns).map(line => `too wide: ${line}`),
    ...all.filter((key, n) => all.indexOf(key) !== n).map(key => `twice: ${key}`),
    ...view.rows.filter(row => all.filter(key => key === `Button seat:${row.name}` || key === `Button seat:${row.name}:open`).length !== 1).map(row => `not once: ${row.name}`),
    ...(/undefined|NaN|[\u0000-\u0009\u000b-\u001f]/.test(shown(root)) ? ['no text'] : []),
  ]
}

// ---------------------------------------------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------------------------------------------

describe('Team: the list by module', () => {
  test('who needs the boss first, with its module; then the manager and those directly under it; then each submanager with its members, those at work first', async ($, on) => {
    stand(on, viewOf({ rows: ROWS }))

    for (const surface of SURFACES) {
      const pane = await mount($, 49, 60, surface)

      expect(await listOf(pane, 49)).toEqual([
        '▌ payments  billing                    ━━───  44%',
        '▌ Limit reached, $5.02 of $5.00',
        '▌ [ Raise to $10 ] [ Open ]',
        '',
        '◌ manager   idle                $0.00  ━────   9%',
        '◌ docs      idle                $0.00  ━────   6%',
        '',
        '~ sales     waits on orders ─────────  ━────  21%',
        '● orders    Edit src/pricing.ts        ━━───  31%',
        '  W-3 Take the discount off',
        '◌ catalog   idle                $0.00  ━────  12%',
        '◌ search    idle                $0.00  ━━━──  62%',
        '',
        '~ billing   waits on payments, invoi…  ━────  17%',
        '~ invoices  waits for billing',
        '◌ refunds   idle                $0.00  ━────   8%',
        '◌ tax       idle                $0.00  ━────  12%',
        '',
        'Hire: folder',
      ])
      await pane.unmount()
    }
  })

  test('a submanager that needs the boss stands first with its whole module; a member of it that needs them too stands above', async ($, on) => {
    const stage = stand(on, viewOf({ rows: edited({ billing: { phase: 'needs you', note: 'W-3 blocked' }, payments: { phase: 'idle' } }) }))
    const pane = await mount($, 49)

    expect((await listOf(pane, 49)).slice(0, 10)).toEqual([
      '▌ billing                              ━────  17%',
      '▌ W-3 blocked',
      '▌ [ Open ]',
      '~ invoices  waits for billing',
      '◌ payments  idle                $5.02  ━━───  44%',
      '◌ refunds   idle                $0.00  ━────   8%',
      '◌ tax       idle                $0.00  ━────  12%',
      '',
      '◌ manager   idle                $0.00  ━────   9%',
      '◌ docs      idle                $0.00  ━────   6%',
    ])
    stage.view = viewOf({ rows: edited({ billing: { phase: 'needs you', note: 'W-3 blocked' } }) })
    await pane.redraw()
    expect((await listOf(pane, 49)).filter(line => line.startsWith('▌')).map(line => line.slice(2, 19).trim())).toEqual(['payments  billing', 'Limit reached, $5', '[ Raise to $10 ]', 'billing', 'W-3 blocked', '[ Open ]'])
    await pane.unmount()
  })

  test('the row of a submanager is a button like any other, and its line is dim', async ($, on) => {
    const stage = stand(on, viewOf({ rows: ROWS }))
    const pane = await mount($, 49)

    expect(await runsOf(pane, 'seat:sales')).toEqual([['~ ', ''], ['sales     ', 'bold'], ['waits on orders ', ''], ['─────────', 'dim'], ['  ', ''], ['━', 'claude'], ['────', 'dim'], ['  21%', '']])
    await pane.press({ key: 'seat:sales', ...BY })
    expect(stage.calls).toEqual(['pick sales'])
    await pane.unmount()
  })

  test('closer: first the columns, then the tasks, then the empty lines, then the buttons, and last the words of those at work', async ($, on) => {
    const els = await elements($, on)
    const list = (lines: number): string[] => picture(drawn(els, viewOf({ rows: ROWS }), {}, 49, lines), 49).slice(2)
    const has = (lines: number): string => {
      const all = list(lines)
      const parts: [string, boolean][] = [['rows', all.some(line => line.startsWith('◌ refunds   idle'))], ['tasks', all.some(line => line.includes('W-3 Take'))], ['gaps', all.filter(line => line === '').length > 1], ['buttons', all.some(line => line.includes('Raise to'))], ['words', all.some(line => line.includes('Edit src'))]]

      return parts.filter(([, there]) => there).map(([what]) => what).join(' ')
    }

    // The pane leaves the details their share of the lines, so the list has fewer than the pane.
    expect([34, 33, 28, 27, 22, 20].map(has)).toEqual(['rows tasks gaps buttons words', 'tasks gaps buttons words', 'gaps buttons words', 'buttons words', 'words', ''])
    expect(list(24)).toEqual([
      '▌ payments  billing                    ━━───  44%',
      '▌ Limit reached, $5.02 of $5.00',
      '▌ [ Raise to $10 ] [ Open ]',
      '◌ manager   9%  ◌ docs      6%',
      '~ sales     waits on orders ─────────  ━────  21%',
      '● orders    Edit src/pricing.ts        ━━───  31%',
      '◌ catalog  12%  ◌ search   62%',
      '~ billing   waits on payments, invoi…  ━────  17%',
      '~ invoices  waits for billing',
      '◌ refunds   8%  ◌ tax      12%',
      '',
      'Hire: folder',
    ])
    expect(list(20)).toEqual([
      // A limit gives way to its figures: the module is named beside it.
      '▌ payments  billing  $5.02 of $5.00           44%',
      '◌ manager    9%  ◌ docs       6%',
      '~ sales     waits on orders ─────────  ━────  21%',
      '● orders    31%  ◌ catalog   12%  ◌ search    62%',
      '~ billing   waits on payments, invoi…  ━────  17%',
      '~ invoices       ◌ refunds    8%  ◌ tax       12%',
      '',
      'Hire: folder',
    ])
  })

  test('however close, an empty line stands between a module that needs the boss and the manager’s own, whose rows no line parts', async ($, on) => {
    const els = await elements($, on)
    const view = viewOf({ rows: edited({ billing: { phase: 'needs you', note: 'W-3 blocked' } }) })

    expect(picture(drawn(els, view, {}, 49, 20), 49).slice(2)).toEqual([
      '▌ payments  billing  $5.02 of $5.00           44%',
      '▌ billing   W-3 blocked ─────────────  ━────  17%',
      '~ invoices       ◌ refunds    8%  ◌ tax       12%',
      '',
      '◌ manager    9%  ◌ docs       6%',
      '~ sales     waits on orders ─────────  ━────  21%',
      '● orders    31%  ◌ catalog   12%  ◌ search    62%',
      '',
      'Hire: folder',
    ])
  })

  test('a submanager that is paused says so, also while mail waits for it', async ($, on) => {
    const els = await elements($, on)
    const line = (over: Partial<SeatRow>): string | undefined => picture(drawn(els, viewOf({ rows: edited({ billing: { phase: 'paused', paused: true, action: 'resume', ...over } }) }), {}, 60, 60), 60).find(one => one.startsWith('‖'))

    expect(line({ note: '' })).toStartWith('‖ billing   paused ─')
    expect(line({ note: '2 waiting', pending: 2 })).toStartWith('‖ billing   paused · 2 waiting ─')
  })

  test('a module without members is its submanager’s row alone, and a crew of submanagers alone is one too', async ($, on) => {
    stand(on, viewOf({ rows: placed({ sales: [], billing: [] }) }))
    const pane = await mount($, 40)

    expect(await listOf(pane, 40)).toEqual(['◌ manager  idle                    $0.00', '', `◌ sales    idle ${'─'.repeat(24)}`, '', `◌ billing  idle ${'─'.repeat(24)}`, '', 'Hire: folder'])
    await pane.unmount()
  })

  test('without submanagers a limit that does not fit into the one line is cut, as it always was, and no row names a module', async ($, on) => {
    const els = await elements($, on)
    const view = viewOf({ rows: [boss(), seat({ name: 'payments', phase: 'needs you', monthUsd: 5.02, limitUsd: 5, contextPercent: 44 })] })

    expect(picture(drawn(els, view, {}, 36, 8), 36).filter(line => line.startsWith('▌'))).toEqual(['▌ payments  Limit reached, $5.02 of…'])
  })
})

describe('Team: every screen of a crew with submanagers', () => {
  const LONG = placed({ 'warehouse-and-transport': ['a-very-long-service-name', 'reconciliation', 'x1'], hr: ['payroll-and-attendance'] }, ['documentation'])
  const STATES: Partial<SeatRow>[] = [
    { phase: 'working', note: 'Bash npm test', task: 'W-3 Do it' },
    { phase: 'waiting', note: 'on 3 members' },
    { phase: 'waiting', note: 'for warehouse-and-transport' },
    { phase: 'needs you', note: '', monthUsd: 5.1, limitUsd: 5 },
    { phase: 'needs you', note: 'the session could not be started: no such model' },
    { phase: 'retrying', note: 'API error 529, the provider is overloaded · again in 40s' },
    { phase: 'paused', note: '', action: 'resume', paused: true, pending: 3 },
    { phase: 'queued', note: '2 waiting', pending: 2 },
    { phase: 'elsewhere', note: 'window open' },
  ]

  test('no line wider than the pane, every seat there once, no two buttons of one key: any state, any seat open, any size', SLOW, async ($, on) => {
    const els = await elements($, on)
    const roll = dice(7)
    const crews = [ROWS, LONG, many(4), many(8), placed({ sales: [], billing: ['payments'] })]
    const pick = <T,>(all: readonly T[]): T => all[roll(all.length)] as T

    for (let n = 0; n < 250; n++) {
      const crew = pick(crews)
      const rows = crew.map(row => (roll(4) === 0 ? { ...row, ...pick(STATES) } : row))
      const given = rows.map(row => (roll(5) === 0 ? { ...row, given: [{ work: 'W-3', from: pick(crew).name }, { work: 'W-12', from: 'manager' }], paused: row.phase === 'paused' } : row))
      const view = viewOf({ rows: given, rights: given.map(row => rightsRow({ name: row.name })) })
      const open = roll(4) === 0 ? '' : pick(given).name
      const [columns, lines, viewOnly] = [12 + roll(130), 14 + roll(60), roll(5) === 0]
      const root = drawn(els, view, { seat: open, naming: roll(4) === 0, picking: roll(3) === 0 ? Object.fromEntries(crew.map(row => [row.name, row.lead])) : null }, columns, lines, viewOnly)

      expect({ n, columns, lines, open, faults: faults(root, view, columns) }).toEqual({ n, columns, lines, open, faults: [] })
      if (viewOnly) expect(keysIn(root).filter(key => !/^Button (seat|title):/.test(key))).toEqual([])
    }
  })

  test('forty-five members in four and in eight modules stand whole in 49 cells by 40 lines, up to sixteen at work, with the details under them', SLOW, async ($, on) => {
    const els = await elements($, on)
    const roll = dice(11)

    for (const modules of [4, 8]) {
      for (const busy of [0, 4, 8, 12, 16]) {
        for (let n = 0; n < 3; n++) {
          const members = many(modules).filter(row => row.kind === 'service')
          const works = new Set<string>()

          while (works.size < busy) works.add(members[roll(members.length)]?.name ?? '')

          const view = viewOf({ rows: many(modules).map(row => (works.has(row.name) ? { ...row, phase: 'working', note: 'Bash npm test', task: 'W-3 Do it' } : row)) })
          const root = drawn(els, view, { seat: 'catalog' }, 49, 40)
          const lines = picture(root, 49)
          const part = lines.findIndex(line => /^─+$/.test(line))

          // The details scroll under the list: that has a place of its own only where the least of them fits.
          expect({ modules, busy, faults: faults(root, view, 49), scrolls: walk(root).filter(one => one.props.overflowY === 'scroll').length, whole: part > 0 && part <= 31 }).toEqual({ modules, busy, faults: [], scrolls: 1, whole: true })
          // What each of a few does is said, though the details then have the least of their lines.
          if (modules === 4 && busy === 4) expect(lines.filter(line => line.includes('Bash npm test')).length).toBe(4)
          // Nothing moves when the details open.
          expect(picture(drawn(els, view, {}, 49, 40), 49)).toEqual(lines.slice(0, part))
        }
      }
    }
  })

  test('in a wide pane the details stand beside the list of 42 cells, which is the same whoever is open', async ($, on) => {
    const els = await elements($, on)
    const view = viewOf({ rows: many(4) })
    const left = (open: string): string[] => laid(drawn(els, view, { seat: open }, 140, 60), 140).map(line => line.slice(0, 42).trimEnd()).filter(line => /^[◌~●▌]/.test(line))

    expect(left('').length).toBe(50)
    expect(left('billing')).toEqual(left(''))
    expect(left('payments')).toEqual(left(''))
  })
})

// ---------------------------------------------------------------------------------------------------------------
// Whom a member stands under
// ---------------------------------------------------------------------------------------------------------------

/** The picker `Under`: the value it stands on, and what it offers. */
async function picker(pane: Pane, name: string): Promise<{ value: unknown; labels: string[] }> {
  const found = await pane.find({ key: `under:${name}` })
  const options = (found?.props as { options?: { label: string }[] } | undefined)?.options ?? []

  return { value: (found?.props as { value?: unknown } | undefined)?.value, labels: options.map(one => one.label) }
}

describe('Team: the line `Under`', () => {
  test('the manager, every submanager and `new…`; a pick moves the member at once, and the one it stands under already does nothing', async ($, on) => {
    const stage = stand(on, viewOf({ rows: ROWS }), { seat: 'orders' })

    for (const surface of SURFACES) {
      stage.calls = []
      const pane = await mount($, 49, 60, surface)

      expect(under(await detailsOf(pane, 49), 'Under')).toEqual(['Under      sales ▾'])
      expect(await picker(pane, 'orders')).toEqual({ value: 'sales', labels: ['manager', 'sales', 'billing', 'new…'] })
      await pane.select({ key: 'under:orders', value: 'billing', ...BY })
      await pane.select({ key: 'under:orders', value: 'manager', ...BY })
      await pane.select({ key: 'under:orders', value: 'sales', ...BY })
      expect(stage.calls).toEqual(['under orders billing', 'under orders manager'])
      await pane.unmount()
    }
  })

  test('without submanagers: the manager and `new…`', async ($, on) => {
    stand(on, viewOf({ rows: [boss(), seat({ name: 'orders' })] }), { seat: 'orders' })
    const pane = await mount($, 49)

    expect(await picker(pane, 'orders')).toEqual({ value: 'manager', labels: ['manager', 'new…'] })
    await pane.unmount()
  })

  test('`new…` opens a field for a name in its place; what is typed goes out as it is, and `Cancel` brings the picker back, a new one', async ($, on) => {
    const stage = stand(on, viewOf({ rows: ROWS }), { seat: 'orders' })
    const pane = await mount($, 49)

    await pane.select({ key: 'under:orders', value: '*new', ...BY })
    await pane.redraw()
    expect(under(await detailsOf(pane, 49), 'Under')).toEqual(['Under      Submanager: name', '           [ Cancel ]'])
    expect(await pane.find({ key: 'under:orders' })).toBeUndefined()
    await pane.input({ key: 'naming:orders', text: 'delivery', ...BY })
    await pane.press({ key: 'unname:orders', ...BY })
    await pane.redraw()
    expect(stage.calls).toEqual(['naming true', 'named orders delivery', 'naming false'])
    expect((await keys(pane)).filter(key => key.includes('under:') || key.includes('naming:'))).toEqual(['Select under:orders:2'])
    await pane.unmount()
  })

  test('in a narrow pane the field has a shorter label, and fits', async ($, on) => {
    const els = await elements($, on)
    const label = (columns: number): string => laid(drawn(els, viewOf({ rows: ROWS }), { seat: 'orders', naming: true }, columns, 60), columns).find(line => line.includes(': name'))?.trim() ?? ''

    expect(label(27)).toBe('Under      Submanager: name')
    expect(label(26)).toBe('Under      Name: name')
    expect(label(15)).toBe('Name: name')
  })

  test('the manager, a submanager and the member that changes Crew have no such line; another custom member has, whatever its name', async ($, on) => {
    const stage = stand(on, viewOf({ rows: [...ROWS, seat({ name: 'crew-dev', kind: 'custom', dev: true }), seat({ name: 'notes', kind: 'custom' })] }))
    const pane = await mount($, 60)
    const has = async (name: string): Promise<number> => {
      stage.ui = at({ seat: name, naming: true })
      await pane.redraw()

      return under(await detailsOf(pane, 60), 'Under').length
    }

    expect([await has('manager'), await has('billing'), await has('crew-dev'), await has('notes'), await has('orders')]).toEqual([0, 0, 0, 2, 2])
    await pane.unmount()
  })
})

describe('Team: work that somebody else gave', () => {
  const given = (...all: SeatRow['given']): Record<string, Partial<SeatRow>> => ({ orders: { given: all, phase: 'idle', note: '', task: '' } })

  test('a line for each such work item, with the button that hands it to whom the member stands under', async ($, on) => {
    const stage = stand(on, viewOf({ rows: edited(given({ work: 'W-3', from: 'billing' }, { work: 'W-4', from: 'sales' }, { work: 'W-5', from: 'manager' })) }), { seat: 'orders' })
    const pane = await mount($, 60)

    expect(under(await detailsOf(pane, 60), 'Given by')).toEqual(['Given by   billing · W-3  [ Hand to sales ]', '           manager · W-5  [ Hand to sales ]'])
    await pane.press({ key: 'hand:orders-W-3', ...BY })
    await pane.press({ key: 'hand:orders-W-5', ...BY })
    expect(stage.calls).toEqual(['handOver orders W-3', 'handOver orders W-5'])

    // Taken back to the manager, it is the other one that differs.
    stage.view = viewOf({ rows: edited({ orders: { ...given({ work: 'W-4', from: 'sales' }, { work: 'W-5', from: 'manager' }).orders, lead: '' } }) })
    await pane.redraw()
    expect(under(await detailsOf(pane, 60), 'Given by')).toEqual(['Given by   sales · W-4  [ Hand to manager ]'])
    await pane.unmount()
  })

  test('none where the one it stands under gave all of it', async ($, on) => {
    stand(on, viewOf({ rows: edited(given({ work: 'W-3', from: 'sales' })) }), { seat: 'orders' })
    const pane = await mount($, 60)

    expect(under(await detailsOf(pane, 60), 'Given by')).toEqual([])
    await pane.unmount()
  })

  test('narrow: the button under its line, then in fewer words; in the narrowest pane one label for all of them', async ($, on) => {
    const els = await elements($, on)
    const rows = placed({ 'warehouse-and-transport': ['orders'] }, [], { orders: { given: [{ work: 'W-3', from: 'manager' }, { work: 'W-5', from: 'manager' }] } })
    const lines = (columns: number): string[] => {
      const all = picture(drawn(els, viewOf({ rows }), { seat: 'orders' }, columns, 90), columns)
      const from = all.findIndex(line => line.startsWith('Given by'))

      return all.slice(from, from + 4)
    }

    expect(lines(49)).toEqual(['Given by   manager · W-3', '           [ Hand to warehouse-and-transport ]', '           manager · W-5', '           [ Hand to warehouse-and-transport ]'])
    expect(lines(40)).toEqual(['Given by   manager · W-3', '           [ Hand over ]', '           manager · W-5', '           [ Hand over ]'])
    // No label of its own for the second one, and no empty line in its place.
    expect(picture(drawn(els, viewOf({ rows }), { seat: 'orders' }, 20, 90), 20).join('\n')).toContain('Given by\nmanager · W-3\n[ Hand over ]\nmanager · W-5\n[ Hand over ]')
  })
})

// ---------------------------------------------------------------------------------------------------------------
// A submanager
// ---------------------------------------------------------------------------------------------------------------

describe('Team: the details of a submanager', () => {
  test('60 columns: every line, exactly; no folder, no rights and nobody it stands under', async ($, on) => {
    const row: Partial<SeatRow> = { given: [{ work: 'W-3', from: 'manager' }], task: 'W-3 Charge the lowered amount', last: 'payments lowers the charge', waits: ['#bi1 order → payments · W-3'], contextBase: 200_000, warmth: 'warm', warmMin: 9 }
    const stage = stand(on, viewOf({ rows: edited({ billing: row }), rights: [], books: [{ book: 'billing', lead: '', module: true, count: 4, old: 1, proposed: 2 }] }), { seat: 'billing' })

    for (const surface of SURFACES) {
      stage.calls = []
      const pane = await mount($, 60, 60, surface)

      expect(await detailsOf(pane, 60)).toEqual([
        'billing ×               [ Pause ] [ Stop ] [ Open ] [ Fire ]',
        '',
        'Members    payments · invoices · refunds · tax',
        '',
        'Now        waits on payments, invoices',
        'Task       W-3 Charge the lowered amount',
        'Last       payments lowers the charge',
        'Waits      #bi1 order → payments · W-3',
        '',
        'Notes      4 · 2 proposed · 1 may be old',
        '',
        'Context    ━━────────── 17% of 200k · warm 9m',
        '           [ Compact ] [ Clear ]',
        'Spent      $0.61 this month · $1.33 in all',
        '           its module $7.05 this month',
        '',
        'Model      default (sonnet 5.6) ▾',
        'Effort     default (medium) ▾',
        'Compact at default (30k growth) ▾',
        'Limit      default (none) ▾',
        '',
        'Window     /home/b/crew/shop/.crew/open/billing.command',
      ])

      const all = await keys(pane)

      expect(all.slice(all.indexOf('Button title:seat:billing'))).toEqual(['title:seat', 'state', 'stop', 'open', 'fire', 'team', 'notes', 'compact', 'clear'].map(key => `Button ${key}:billing`).concat(['model', 'effort', 'compactat', 'limit'].map(key => `Select ${key}:billing`)))
      await pane.press({ key: 'fire:billing', ...BY })
      await pane.press({ key: 'notes:billing', ...BY })
      expect(stage.calls).toEqual(['fireSub billing', 'openNote billing '])
      stage.ui = at({ seat: 'billing' })
      await pane.unmount()
    }
  })

  test('what it was given or refused beyond its start stands in its details, and leads to the tab where that is changed', async ($, on) => {
    const stage = stand(on, viewOf({ rows: ROWS, rights: [rightsRow({ name: 'billing', kind: 'custom', may: ['edit', 'run'] })] }), { seat: 'billing' })
    const pane = await mount($, 60)

    expect((await detailsOf(pane, 60)).filter(line => line.startsWith('May'))).toEqual(['May        edit · run'])
    await pane.press({ key: 'may:billing', ...BY })
    expect(stage.calls).toEqual(['showRights billing'])
    await pane.unmount()
  })

  test('nobody but a submanager can be let go from here', async ($, on) => {
    const stage = stand(on, viewOf({ rows: ROWS }))
    const pane = await mount($, 60)

    for (const name of ['manager', 'orders', 'docs']) {
      stage.ui = at({ seat: name })
      await pane.redraw()
      expect(await pane.find({ key: `fire:${name}` })).toBeUndefined()
      expect(await pane.find({ key: `team:${name}` })).toBeUndefined()
    }

    await pane.unmount()
  })

  test('who only looks on: the same lines, and nothing to press but the names', async ($, on) => {
    const stage = stand(on, viewOf({ rows: edited({ orders: { given: [{ work: 'W-3', from: 'billing' }] } }) }), { seat: 'billing' })

    stage.viewOnly = true
    const pane = await mount($, 60)

    expect(under(await detailsOf(pane, 60), 'Members')).toEqual(['Members    payments · invoices · refunds · tax'])
    expect((await keys(pane)).filter(key => !key.startsWith('Button seat:'))).toEqual(['Button title:seat:billing'])
    stage.ui = at({ seat: 'orders', naming: true })
    await pane.redraw()
    expect(under(await detailsOf(pane, 60), 'Under')).toEqual(['Under      sales'])
    expect(under(await detailsOf(pane, 60), 'Given by')).toEqual(['Given by   billing · W-3'])
    expect((await keys(pane)).filter(key => !key.startsWith('Button seat:'))).toEqual(['Button title:seat:orders'])
    await pane.unmount()
  })
})

describe('Team: the boxes under `Members`', () => {
  const boxes = async (pane: Pane): Promise<string[]> => {
    const lines = await detailsOf(pane, 49)
    const from = lines.findIndex(line => line.startsWith('Members'))

    return lines.slice(from + 1, lines.indexOf('', from))
  }

  test('a press opens every member of the crew with a box, its own first, in columns filled downwards; another one closes them', async ($, on) => {
    const stage = stand(on, viewOf({ rows: [...ROWS, seat({ name: 'crew-dev', kind: 'custom', dev: true })] }), { seat: 'billing' })
    const pane = await mount($, 49)

    expect(await boxes(pane)).toEqual([])
    await pane.press({ key: 'team:billing', ...BY })
    await pane.redraw()
    expect(await boxes(pane)).toEqual(['[x] payments  [x] tax       [ ] search', '[x] invoices  [ ] docs      [ ] orders', '[x] refunds   [ ] catalog'])
    await pane.press({ key: 'team:billing', ...BY })
    await pane.redraw()
    expect(await boxes(pane)).toEqual([])
    expect(stage.calls).toEqual(['pickTeam', 'pickTeam'])
    await pane.unmount()
  })

  test('a tick puts the member here; the tick taken back brings it to where it stood when the boxes were opened; no box moves meanwhile', async ($, on) => {
    const stage = stand(on, viewOf({ rows: ROWS }), { seat: 'billing', picking: Object.fromEntries(ROWS.map(row => [row.name, row.lead])) })
    const pane = await mount($, 49)
    const order = (await keys(pane)).filter(key => key.startsWith('Button tick:'))

    await pane.press({ key: 'tick:billing-orders', ...BY })
    // The list itself puts whoever moved under its new submanager, as the office hands it over.
    const moved = edited({ orders: { lead: 'billing' }, payments: { lead: '' } })

    stage.view = viewOf({ rows: [...moved.filter(row => row.name === 'orders'), ...moved.filter(row => row.name !== 'orders')] })
    await pane.redraw()
    expect(await boxes(pane)).toEqual(['[ ] payments  [x] tax       [ ] search', '[x] invoices  [ ] docs      [x] orders', '[x] refunds   [ ] catalog'])
    expect((await keys(pane)).filter(key => key.startsWith('Button tick:'))).toEqual(order)
    await pane.press({ key: 'tick:billing-orders', ...BY })
    // Its own one, unticked and ticked again.
    await pane.press({ key: 'tick:billing-payments', ...BY })
    // Its own one that is unticked goes to the manager: it stood nowhere else.
    await pane.press({ key: 'tick:billing-tax', ...BY })
    expect(stage.calls).toEqual(['tick orders billing sales', 'tick orders billing sales', 'tick payments billing manager', 'tick tax billing manager'])
    await pane.unmount()
  })

  test('where it stood before may be gone, and a member that was hired since stood nowhere: the manager', async ($, on) => {
    const stage = stand(on, viewOf({ rows: edited({ docs: { lead: 'billing' }, orders: { lead: 'billing' } }).filter(row => row.name !== 'sales') }), { seat: 'billing', picking: { orders: 'sales' } })
    const pane = await mount($, 49)

    await pane.press({ key: 'tick:billing-orders', ...BY })
    await pane.press({ key: 'tick:billing-docs', ...BY })
    expect(stage.calls).toEqual(['tick orders billing manager', 'tick docs billing manager'])
    await pane.unmount()
  })

  test('a submanager with nobody says so, and many names end in how many are left out', async ($, on) => {
    const stage = stand(on, viewOf({ rows: placed({ sales: [] }) }), { seat: 'sales' })
    const pane = await mount($, 49)

    expect(under(await detailsOf(pane, 49), 'Members')).toEqual(['Members    none'])
    stage.view = viewOf({ rows: many(1) })
    await pane.redraw()

    const lines = under(await detailsOf(pane, 49), 'Members')

    expect(lines.length).toBe(3)
    expect(lines[2]).toMatch(/ · \+\d+$/)
    await pane.unmount()
  })

  test('a long name is cut only where that gives a second column', async ($, on) => {
    const els = await elements($, on)
    const rows = placed({ hr: ['a-very-long-service-name', 'x1'] })
    const lines = (columns: number): string[] => picture(drawn(els, viewOf({ rows }), { seat: 'hr', picking: {} }, columns, 60), columns).filter(line => line.startsWith('['))

    // Two columns of names of 12 cells take 34.
    expect(lines(34).slice(-1)[0]).toMatch(/^\[x\] a-very…-name {2}\[x\] x1$/)
    expect(lines(33).filter(line => line.startsWith('[x]'))).toEqual(['[x] a-very-long-service-name', '[x] x1'])
    expect(lines(20).filter(line => line.startsWith('[x]'))).toEqual(['[x] a-very-l…ce-name', '[x] x1'])
  })
})

// ---------------------------------------------------------------------------------------------------------------
// A file that cannot be read, and the keyboard
// ---------------------------------------------------------------------------------------------------------------

test('a file of positions or of notes that cannot be read is the first line of every tab, and the list has a line less for it', async ($, on) => {
  const els = await elements($, on)
  const broken = 'positions unreadable: /home/b/crew/shop/.crew/modules.json'

  for (const tab of ['team', 'work', 'mail', 'notes', 'permissions', 'instructions', 'hooks'] as const) {
    for (const viewOnly of [false, true]) {
      const lines = picture(drawn(els, viewOf({ rows: ROWS, broken }), { tab }, 60, 40, viewOnly), 60)

      expect(lines[0]).toBe(broken)
      expect(lines[1]).toStartWith('Team  Work  Mail  Notes  Rules')
    }
  }

  // With the reason why an office looks on above it, and cut where the pane is narrow.
  expect(picture(drawn(els, viewOf({ halted: 'office closed', broken }), {}, 30, 40, true), 30).slice(0, 2)).toEqual(['office closed', 'positions unreadable: …es.json'])

  for (let lines = 12; lines < 60; lines++) {
    const with_ = picture(drawn(els, viewOf({ rows: ROWS, broken }), {}, 49, lines + 1), 49)

    expect(with_.slice(1)).toEqual(picture(drawn(els, viewOf({ rows: ROWS }), {}, 49, lines), 49))
  }
})

describe('the keyboard in a crew with submanagers', () => {
  test('every button of the details that goes away leads to the name at their top', async ($, on) => {
    const els = await elements($, on)
    const all = (rows: SeatRow[], over: Partial<PaneUi>): string[] => keysIn(drawn(els, viewOf({ rows }), over, 49, 60)).map(key => key.replace(/^\w+ /, ''))
    const picking = Object.fromEntries(ROWS.map(row => [row.name, row.lead]))
    const worked = edited({ orders: { given: [{ work: 'W-3', from: 'billing' }] } })
    const leads = (from: string[], to: string[], title: string): void => {
      const gone = from.filter(key => !to.includes(key))

      expect(gone.length).toBeGreaterThan(0)
      for (const key of gone) expect({ key, to: ringIn({ key, at: from.indexOf(key) }, to)?.key }).toEqual({ key, to: title })
    }

    leads(all(ROWS, { seat: 'billing', picking }), all(ROWS, { seat: 'billing' }), 'title:seat:billing')
    leads(all(worked, { seat: 'orders' }), all(ROWS, { seat: 'orders' }), 'title:seat:orders')
    leads(all(ROWS, { seat: 'orders', naming: true }), all(ROWS, { seat: 'orders', turn: 2 }), 'title:seat:orders')
    leads(all(ROWS, { seat: 'orders' }), all(ROWS, { seat: 'orders', naming: true }), 'title:seat:orders')
  })

  test('a submanager that was let go has neither: the keyboard goes to the tab, and not to a neighbour that comes to stand there', () => {
    const left = ['tab:team', 'tab:work', 'seat:manager', 'seat:payments', 'raise:payments', 'hire']

    expect(ringIn({ key: 'fire:billing', at: 4 }, left)?.key).toBe('tab:team')
    expect(ringIn({ key: 'fire:billing', at: 4 }, [...left, 'title:seat:billing'])?.key).toBe('title:seat:billing')
  })

  test('a name can hold a `-` itself: the longest one that is there counts', () => {
    expect(ringIn({ key: 'hand:orders-api-W-3', at: 9 }, ['title:seat:orders', 'title:seat:orders-api'])?.key).toBe('title:seat:orders-api')
    expect(ringIn({ key: 'tick:billing-orders-api', at: 9 }, ['seat:orders', 'title:seat:billing'])?.key).toBe('title:seat:billing')
    for (const key of ['team:billing', 'under:billing', 'under:billing:3']) expect(ringIn({ key, at: 9 }, ['tab:team', 'seat:billing:open', 'title:seat:billing'])?.key).toBe('title:seat:billing')
    expect(heirsOf('unname:orders-api')).toEqual(['title:seat:orders-api', 'seat:orders-api:open', 'seat:orders-api'])
  })

  test('the member with the keyboard is moved: it stays on that member, in whatever module it stands now', async ($, on) => {
    const els = await elements($, on)
    const all = (rows: SeatRow[]): string[] => keysIn(drawn(els, viewOf({ rows }), {}, 49, 60)).map(key => key.replace(/^\w+ /, ''))
    const [before, after] = [all(ROWS), all(edited({ orders: { lead: 'billing' } }))]

    expect(after.indexOf('seat:orders')).not.toBe(before.indexOf('seat:orders'))
    expect(ringIn({ key: 'seat:orders', at: before.indexOf('seat:orders') }, after)?.key).toBe('seat:orders')
  })
})

test('the branch of a member of a module is said as everywhere: only where it is not the one it rests on', async ($, on) => {
  stand(on, viewOf({ rows: placed({ sales: ['orders'] }, [], { orders: { head: onBranch('hotfix') } }) }))
  const pane = await mount($, 49)

  expect((await listOf(pane, 49)).find(line => line.includes('orders'))).toBe('◌ orders   idle · hotfix                    $0.00')
  await pane.unmount()
})
