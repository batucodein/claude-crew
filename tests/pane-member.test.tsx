import { describe, expect, test } from 'claude-code/testing'

import type { SeatRow } from '../src/core/types'
import { kitOf } from '../src/ui/kit'
import { memberDetails } from '../src/ui/member'
import type { PaneElements } from '../src/ui/pane'
import { BY, FETCHED, IDLE, ODD, SLOW, SURFACES, WIDTHS, at, boss, coreOf, detailsOf, elements, far, keys, laid, mount, onBranch, rightsRow, rootOf, runsOf, seat, shown, stand, treeOf, under, viewOf, walk, wide } from './helpers/team-pane'
import type { Node, Pane, Stage } from './helpers/team-pane'

const FAILED = new Date(2026, 10, 10, 10, 10).getTime()
const BASE: NonNullable<SeatRow['coreBase']> = { base: 'main', target: 'origin/main', behind: 3, ahead: 0, pull: 'C:\\code\\orders', line: 'main · 3 behind origin/main · pull in C:\\code\\orders' }

/** A member with something to say on every line. */
const ORDERS = seat({
  name: 'orders',
  phase: 'working',
  note: 'Edit src/checkout.ts',
  task: 'W-3 Add discount codes to checkout',
  last: 'Discount codes are validated in checkout.ts; tests pass',
  owes: ['#m2 order from manager · W-3'],
  waits: ['#or2 ask → catalog · W-3'],
  files: 3,
  names: ['src/checkout.ts', 'src/discount.ts'],
  branch: 'crew/orders/W-3',
  commit: 'bff67ce',
  head: onBranch('crew/orders/W-3'),
  behind: far(),
  core: coreOf(),
  coreBase: BASE,
  contextPercent: 31,
  contextBase: 200_000,
  warmth: 'warm',
  warmMin: 12,
  nextUsd: 0.55,
  monthUsd: 0.42,
  costUsd: 1.1,
  root: 'C:\\Users\\you\\crew\\shop\\members\\orders\\repo',
})
const RIGHTS = rightsRow({ name: 'orders', may: ['edit', 'run', 'push', 'pr'], skills: ['release-notes'], servers: ['github'], plugins: ['design@acme-tools'], refused: [{ need: 'merge', what: 'gh pr merge', n: 2, at: 1 }] })
const CREW = viewOf({ script: 'C:\\Users\\you\\crew\\shop\\.crew\\open\\{name}.cmd', rows: [boss(), ORDERS], rights: [RIGHTS] })

const PICTURE = [
  'orders ×                         [ Pause ] [ Stop ] [ Open ]',
  '',
  'Now        Edit src/checkout.ts',
  'Task       W-3 Add discount codes to checkout',
  'Last       Discount codes are validated in checkout.ts;',
  '           tests pass',
  'Owes       #m2 order from manager · W-3',
  'Waits      #or2 ask → catalog · W-3',
  '',
  'Changed    3 files · bff67ce',
  '           src/checkout.ts',
  '           src/discount.ts',
  '           +1 more',
  'Branch     crew/orders/W-3 · 3 behind origin/main',
  '           fetched 09:50',
  'Core       2 commits behind origin/main  [ Sync ]',
  'Base       main · 3 behind origin/main',
  '           pull in C:\\code\\orders',
  '',
  'Context    ━━━━──────── 31% of 200k · warm 12m',
  '           next prompt ~$0.55',
  '           [ Compact ] [ Clear ]',
  'Spent      $0.42 this month · $1.10 in all',
  '',
  'Under      manager ▾',
  'Model      default (sonnet 5.6) ▾',
  'Effort     default (medium) ▾',
  'Compact at default (30k growth) ▾',
  'Limit      default (none) ▾',
  '',
  'May        edit · run · push · pr',
  'Skills     release-notes',
  'MCP        github',
  'Plugins    design',
  'Refused    merge 2×',
  'Folder     C:\\Users\\you\\crew\\shop\\members\\orders\\repo',
  'Window     C:\\Users\\you\\crew\\shop\\.crew\\open\\orders.cmd',
]

/** The lines behind one label for a row that is `orders` with these differences. */
async function said(stage: Stage, pane: Pane, label: string, over: Partial<SeatRow>, columns = 80): Promise<string[]> {
  stage.view = viewOf({ rows: [seat({ name: 'orders', ...over })] })
  stage.ui = at({ seat: 'orders' })
  await pane.redraw()

  return under(await detailsOf(pane, columns), label)
}

describe('Team: the details of a seat', () => {
  test('60 columns: every group and every line, exactly; the keyboard walks them from top to bottom', async ($, on) => {
    stand(on, CREW, { seat: 'orders' })

    for (const surface of SURFACES) {
      const pane = await mount($, 60, 60, surface)

      expect(await detailsOf(pane, 60)).toEqual(PICTURE)

      const order = await keys(pane)

      expect(order.slice(order.indexOf('Button title:seat:orders'))).toEqual([
        'Button title:seat:orders',
        'Button state:orders',
        'Button stop:orders',
        'Button open:orders',
        'Button sync:orders',
        'Button compact:orders',
        'Button clear:orders',
        'Select under:orders',
        'Select model:orders',
        'Select effort:orders',
        'Select compactat:orders',
        'Select limit:orders',
        'Button may:orders',
        'Button refused:orders',
      ])
      await pane.unmount()
    }
  })

  test('a seat that never ran: no line for what is not known, the buttons of its conversation all the same, what it spent as $0.00', async ($, on) => {
    const stage = stand(on, viewOf({ rows: [seat({ name: 'billing' })] }), { seat: 'billing' })
    const pane = await mount($, 60)
    const NEW = ['billing ×                        [ Pause ] [ Stop ] [ Open ]', '', 'Now        idle', '', 'Context', '           [ Compact ] [ Clear ]', 'Spent      $0.00 this month · $0.00 in all', '', 'Under      manager ▾', 'Model      default (sonnet 5.6) ▾', 'Effort     default (medium) ▾', 'Compact at default (30k growth) ▾', 'Limit      default (none) ▾', '', 'Folder     /code/billing']

    expect(await detailsOf(pane, 60)).toEqual([...NEW, 'Window     /home/b/crew/shop/.crew/open/billing.command'])

    // The kind of machine is not known yet: no path to show.
    stage.view = viewOf({ script: '', rows: [seat({ name: 'billing' })] })
    await pane.redraw()
    expect(await detailsOf(pane, 60)).toEqual(NEW)
    await pane.unmount()
  })

  test('the manager: what it owes, its branch, its conversation with `Compact` alone, what it spent, three settings; whatever else its row holds is not drawn', async ($, on) => {
    const row = boss({ monthUsd: 2.5, costUsd: 9.75, contextPercent: 9, contextBase: 1_000_000, warmth: 'warm', warmMin: 3, asks: true, head: onBranch('main'), owes: ['#or3 escalate from orders · W-1'], task: 'W-3 x', last: 'y', files: 2, names: ['a.ts'], commit: 'abc1234' })
    const stage = stand(on, viewOf({ rows: [row], rights: [rightsRow({ name: 'manager' })] }), { seat: 'manager' })

    for (const surface of SURFACES) {
      stage.calls = []
      const pane = await mount($, 60, 60, surface)

      expect(await detailsOf(pane, 60)).toEqual([
        'manager ×',
        '',
        'Now        idle',
        'Owes       #or3 escalate from orders · W-1',
        '',
        'Branch     main',
        '',
        'Context    ━─────────── 9% of 1M · warm 3m',
        '           [ Compact ]',
        'Spent      $2.50 this month · $9.75 in all',
        '',
        'Compact at default (Claude Code decides) ▾',
        'Limit      none ▾',
        'Ask        on ▾',
      ])
      await pane.press({ key: 'compact:manager', ...BY })
      await pane.select({ key: 'compactat:manager', value: '60%', ...BY })
      await pane.select({ key: 'limit:manager', value: '$20', ...BY })
      await pane.select({ key: 'ask:manager', value: 'off', ...BY })
      expect(stage.calls).toEqual(['compact manager', 'set manager compactat 60%', 'limit manager $20', 'set manager ask off'])
      await pane.unmount()
    }
  })

  test('whether the manager asks first is on or off as its row says, and no member has it', async ($, on) => {
    const stage = stand(on, viewOf({ rows: [boss({ asks: false }), seat({ name: 'orders' })] }), { seat: 'manager' })
    const pane = await mount($, 60)

    expect((await pane.find({ key: 'ask:manager' }))?.props).toMatchObject({ value: 'off', options: [{ value: 'on', label: 'on' }, { value: 'off', label: 'off' }] })
    stage.ui = at({ seat: 'orders' })
    await pane.redraw()
    expect(await pane.find({ key: 'ask:orders' })).toBeUndefined()

    // A row that says nothing of the questions has no such picker.
    stage.view = viewOf({ rows: [boss()] })
    stage.ui = at({ seat: 'manager' })
    await pane.redraw()
    expect(await pane.find({ key: 'ask:manager' })).toBeUndefined()
    await pane.unmount()
  })

  test('a custom member: no line `Changed`, since it has no repository to ask git about, also where a row names files', async ($, on) => {
    const stage = stand(on, viewOf())
    const pane = await mount($, 60)

    expect(await said(stage, pane, 'Changed', { kind: 'custom', names: ['notes/W-3.md'], branch: 'main' })).toEqual([])
    expect(await said(stage, pane, 'Folder', { kind: 'custom', root: '/home/b/crew/shop/members/notes' })).toEqual(['Folder     /home/b/crew/shop/members/notes'])
    await pane.unmount()
  })
})

describe('Team: the title line and its buttons', () => {
  test('the name closes the details; every button says which seat', async ($, on) => {
    const stage = stand(on, CREW, { seat: 'orders' })

    for (const surface of SURFACES) {
      stage.ui = at({ seat: 'orders' })
      stage.calls = []
      const pane = await mount($, 60, 60, surface)

      expect(await runsOf(pane, 'title:seat:orders')).toEqual([['orders', 'bold'], [' ×', 'dim']])
      for (const key of ['state', 'stop', 'open', 'sync', 'compact', 'clear']) await pane.press({ key: `${key}:orders`, ...BY })
      await pane.press({ key: 'title:seat:orders', ...BY })
      await pane.redraw()
      expect(stage.calls).toEqual(['pause orders true', 'halt orders', 'open orders', 'sync orders', 'compact orders', 'clear orders', 'pick orders'])
      expect(await detailsOf(pane, 60)).toEqual([])
      expect(await pane.find({ key: 'seat:orders' })).toBeDefined()
      await pane.unmount()
    }
  })

  test('the state button reads the row’s action: `Resume` and `Retry` run the seat, `Pause` holds it, none draws no button', async ($, on) => {
    const stage = stand(on, viewOf(), { seat: 'orders' })
    const pane = await mount($, 60)

    for (const [action, label, call] of [['pause', 'Pause', 'pause orders true'], ['resume', 'Resume', 'run orders'], ['retry', 'Retry', 'run orders']] as const) {
      stage.view = viewOf({ rows: [seat({ name: 'orders', action })] })
      stage.calls = []
      await pane.redraw()
      expect((await detailsOf(pane, 60))[0]).toMatch(new RegExp(`^orders × +\\[ ${label} \\] \\[ Stop \\] \\[ Open \\]$`))
      await pane.press({ key: 'state:orders', ...BY })
      expect(stage.calls).toEqual([call])
    }

    stage.view = viewOf({ rows: [seat({ name: 'orders', action: '' })] })
    await pane.redraw()
    expect((await detailsOf(pane, 60))[0]).toMatch(/^orders × +\[ Stop \] \[ Open \]$/)
    await pane.unmount()
  })

  test('`Open` is dim while the seat cannot be opened, and never gone; a press asks the office all the same, which says why not', async ($, on) => {
    const stage = stand(on, viewOf({ rows: [seat({ name: 'orders', canOpen: false })] }), { seat: 'orders' })
    const pane = await mount($, 60)
    const before = (await keys(pane)).filter(key => key.endsWith(':orders'))

    expect((await pane.find({ key: 'open:orders' }))?.props.dimColor).toBe(true)
    await pane.press({ key: 'open:orders', ...BY })
    expect(stage.calls).toEqual(['open orders'])
    stage.view = viewOf({ rows: [seat({ name: 'orders', canOpen: true, action: 'resume' })] })
    await pane.redraw()
    expect((await pane.find({ key: 'open:orders' }))?.props.dimColor ?? false).toBe(false)
    expect((await keys(pane)).filter(key => key.endsWith(':orders'))).toEqual(before)
    await pane.unmount()
  })

  test('at its limit the next step is the first button and the main one, with a key of its own beside the one in the list; above the last step it is left out', async ($, on) => {
    const stage = stand(on, viewOf({ rows: [seat({ name: 'orders', phase: 'needs you', note: 'limit reached ($5.00)', monthUsd: 5.02, limitUsd: 5, action: '' })] }), { seat: 'orders' })
    const pane = await mount($, 60)

    expect((await detailsOf(pane, 60))[0]).toBe('orders ×                  [ Raise to $10 ] [ Stop ] [ Open ]')
    expect((await pane.find({ key: 'title-raise:orders' }))?.props.variant).toBe('primary')
    await pane.press({ key: 'title-raise:orders', ...BY })
    expect(stage.calls).toEqual(['limit orders $10'])

    const all = await keys(pane)

    // The keyboard is found again by the key: no two elements of one drawing share one.
    expect(new Set(all).size).toBe(all.length)

    stage.view = viewOf({ rows: [seat({ name: 'orders', phase: 'needs you', monthUsd: 100, limitUsd: 100, action: '' })] })
    await pane.redraw()
    expect((await detailsOf(pane, 60))[0]).toMatch(/^orders × +\[ Stop \] \[ Open \]$/)

    stage.view = viewOf({ rows: [boss({ monthUsd: 20, limitUsd: 20 })] })
    stage.ui = at({ seat: 'manager' })
    await pane.redraw()
    expect((await detailsOf(pane, 60))[0]).toMatch(/^manager × +\[ Raise to \$50 \]$/)
    await pane.unmount()
  })

  test('where the name and the buttons do not fit into one line the buttons go under it, as many to a line as fit', async ($, on) => {
    stand(on, viewOf({ rows: [seat({ name: 'orders' })] }), { seat: 'orders' })

    for (const [columns, lines] of [
      [37, ['orders ×  [ Pause ] [ Stop ] [ Open ]', '']],
      [36, ['orders ×', '[ Pause ] [ Stop ] [ Open ]', '']],
      [26, ['orders ×', '[ Pause ] [ Stop ]', '[ Open ]', '']],
      [12, ['orders ×', '[ Pause ]', '[ Stop ]', '[ Open ]', '']],
    ] as const) {
      const pane = await mount($, columns)

      expect((await detailsOf(pane, columns)).slice(0, lines.length)).toEqual([...lines])
      await pane.unmount()
    }
  })
})

describe('Team: what a seat did and what it holds', () => {
  test('a text of the boss’s own work goes on in the next line, at most four; a text with a line break is its first line', async ($, on) => {
    const stage = stand(on, viewOf())
    const pane = await mount($, 40)
    const long = 'one two three four five six seven eight nine ten '.repeat(5).trim()

    expect(await said(stage, pane, 'Last', { last: 'one two three four five six seven eight nine ten' }, 40)).toEqual(['Last       one two three four five six', '           seven eight nine ten'])

    const all: [string, Partial<SeatRow>][] = [['Task', { task: long }], ['Last', { last: long }], ['Owes', { owes: [long] }], ['Waits', { waits: [long] }]]

    for (const [label, over] of all) {
      const lines = await said(stage, pane, label, over, 40)

      expect(lines.length).toBe(4)
      expect(lines[3]).toEndWith('…')
      expect(lines.map(line => line.slice(11)).join(' ').slice(0, -1)).toBe(long.slice(0, lines.map(line => line.slice(11)).join(' ').length - 1))
    }

    // Each item has its own four lines.
    expect((await said(stage, pane, 'Owes', { owes: [long, '#pa5 ask from payments'] }, 40)).slice(4)).toEqual(['           #pa5 ask from payments'])
    expect(await said(stage, pane, 'Task', { task: 'W-3 Add discount codes\nto checkout' }, 40)).toEqual(['Task       W-3 Add discount codes'])
    expect(await said(stage, pane, 'Last', { last: '\n\nTests pass\r\nmore' }, 40)).toEqual(['Last       Tests pass'])
    await pane.unmount()
  })

  test('`Changed`: how many files, the commit, the names one to a line and how many more; the branch of that run only where the folder stands on another one', async ($, on) => {
    const stage = stand(on, viewOf())
    const pane = await mount($, 60)
    const run = { files: 3, branch: 'crew/orders/W-3', commit: 'bff67ce', names: ['src/a.ts', 'src/b.ts', 'src/c.ts'] }

    expect(await said(stage, pane, 'Changed', { ...run, head: onBranch('crew/orders/W-3') })).toEqual(['Changed    3 files · bff67ce', '           src/a.ts', '           src/b.ts', '           src/c.ts'])
    expect(await said(stage, pane, 'Changed', { ...run, files: 14, head: onBranch('crew/orders/_home') })).toEqual(['Changed    14 files · crew/orders/W-3 · bff67ce', '           src/a.ts', '           src/b.ts', '           src/c.ts', '           +11 more'])
    // Nothing says where the folder stands: the branch of the run is all there is.
    expect(await said(stage, pane, 'Changed', { ...run, files: 1, names: ['src/a.ts\nb.ts', '\n'] })).toEqual(['Changed    1 file · crew/orders/W-3 · bff67ce', '           src/a.ts'])
    expect(await said(stage, pane, 'Changed', { ...run, files: 0, names: [], head: { branch: '', commit: '1a2b3c4' } })).toEqual(['Changed    0 files · crew/orders/W-3 · bff67ce'])
    await pane.unmount()
  })

  test('a file, a folder, a script and a branch that are wider than a line are cut at their start', async ($, on) => {
    const stage = stand(on, viewOf())
    const pane = await mount($, 30)

    expect(await said(stage, pane, 'Changed', { files: 1, names: ['src/components/checkout/total.ts'] }, 30)).toEqual(['Changed    1 file', '           …/checkout/total.ts'])
    expect(await said(stage, pane, 'Folder', { root: '/Users/b/code/shop/services/orders' }, 30)).toEqual(['Folder     …op/services/orders'])
    expect(await said(stage, pane, 'Window', {}, 30)).toEqual(['Window     …pen/orders.command'])
    expect(await said(stage, pane, 'Branch', { head: onBranch('crew/orders/W-12-add-discount-codes-to-checkout') }, 30)).toEqual(['Branch     …-codes-to-checkout'])
    await pane.unmount()
  })

  test('`Branch`: the whole name or `none` and the commit, what it is compared with, and when that was fetched; the manager’s and a custom member’s where known', async ($, on) => {
    const stage = stand(on, viewOf())
    const pane = await mount($, 78)
    const branch = async (behind: SeatRow['behind'], head: SeatRow['head'] = onBranch('crew/orders/W-3')): Promise<string> => (await said(stage, pane, 'Branch', { head, behind }, 78)).map(line => line.slice(11)).join(' · ')

    expect(await branch(far())).toBe('crew/orders/W-3 · 3 behind origin/main · fetched 09:50')
    expect(await branch(far({ count: 0 }))).toBe('crew/orders/W-3 · up to date with origin/main · fetched 09:50')
    expect(await branch(far({ state: 'stale', count: null, fetched: null }))).toBe('crew/orders/W-3 · origin/main · never fetched')
    expect(await branch(far({ state: 'stale', count: null, fetched: null, failed: { at: FAILED, daysAgo: 0 } }))).toBe('crew/orders/W-3 · origin/main · fetch failed 10:10 · never fetched')
    expect(await branch(far({ failed: { at: FAILED, daysAgo: 0 } }))).toBe('crew/orders/W-3 · 3 behind origin/main · fetch failed 10:10 · last fetched 09:50')
    expect(await branch(far({ state: 'stale', count: null, fetched: { at: FETCHED, daysAgo: 3 } }))).toBe('crew/orders/W-3 · origin/main · fetched 3 d ago')
    expect(await branch(far({ shallow: true }))).toBe('crew/orders/W-3 · 3 behind origin/main (shallow clone) · fetched 09:50')
    expect(await branch(far({ local: true, target: 'main', remote: '', fetched: null }))).toBe('crew/orders/W-3 · 3 behind main (local)')
    expect(await branch(far({ state: 'wait', count: null, local: true, target: 'main' }))).toBe('crew/orders/W-3 · main (local)')
    expect(await branch(far({ state: 'gone', count: null, target: 'origin/release/2.5' }))).toBe('crew/orders/W-3 · origin/release/2.5 is gone on origin')
    expect(await branch(far({ state: 'missing', count: null, base: 'release/2.5', target: '' }))).toBe('crew/orders/W-3 · base release/2.5 is not a branch here')
    expect(await branch(far(), { branch: '', commit: '1a2b3c4' })).toBe('none · 1a2b3c4 · 3 behind origin/main · fetched 09:50')
    expect(await branch(null)).toBe('crew/orders/W-3')
    expect(await branch(null, null)).toBe('')
    await pane.unmount()

    // Narrow: each part on a line of its own.
    const narrow = await mount($, 34)

    expect(await said(stage, narrow, 'Branch', { head: onBranch('crew/orders/W-3'), behind: far({ failed: { at: FAILED, daysAgo: 0 } }) }, 34)).toEqual(['Branch     crew/orders/W-3', '           3 behind origin/main', '           fetch failed 10:10', '           last fetched 09:50'])
    await narrow.unmount()
  })

  test('`Core`: the row’s own words, and `Sync` or `No sync` as the row offers it, behind them or under them', async ($, on) => {
    const stage = stand(on, viewOf())
    const pane = await mount($, 60)

    for (const [line, offer, wanted] of [
      ['2 commits behind origin/main', 'sync', 'Core       2 commits behind origin/main  [ Sync ]'],
      ['never checked', 'sync', 'Core       never checked  [ Sync ]'],
      ['sync ordered', 'no sync', 'Core       sync ordered  [ No sync ]'],
      ['syncing', null, 'Core       syncing'],
      ['up to date', null, 'Core       up to date'],
      // A merge would still change a file: the row offers it, and the pane draws it.
      ['up to date at the last fetch', 'sync', 'Core       up to date at the last fetch  [ Sync ]'],
    ] as const) {
      expect(await said(stage, pane, 'Core', { core: coreOf({ line, offer }) })).toEqual([wanted])
    }

    stage.calls = []
    await said(stage, pane, 'Core', { core: coreOf({ line: 'sync ordered', offer: 'no sync' }) })
    await pane.press({ key: 'nosync:orders', ...BY })
    expect(await pane.find({ key: 'sync:orders' })).toBeUndefined()
    expect(stage.calls).toEqual(['noSync orders'])
    expect(await said(stage, pane, 'Core', {})).toEqual([])
    await pane.unmount()

    const narrow = await mount($, 46)

    expect(await said(stage, narrow, 'Core', { core: coreOf() }, 46)).toEqual(['Core       2 commits behind origin/main', '           [ Sync ]'])
    await narrow.unmount()
  })

  test('`Base`: behind with the step `pull in <folder>`, ahead, and both; a folder wider than a line is cut at its start', async ($, on) => {
    const stage = stand(on, viewOf())
    const pane = await mount($, 78)
    const base = async (coreBase: SeatRow['coreBase']): Promise<string[]> => said(stage, pane, 'Base', { coreBase }, 78)

    expect(await base(BASE)).toEqual(['Base       main · 3 behind origin/main · pull in C:\\code\\orders'])
    expect(await base({ ...BASE, pull: '', line: 'main · 3 behind origin/main' })).toEqual(['Base       main · 3 behind origin/main'])
    expect(await base({ ...BASE, behind: 0, ahead: 2, pull: '', line: 'main · 2 ahead of origin/main' })).toEqual(['Base       main · 2 ahead of origin/main'])
    expect(await base({ ...BASE, ahead: 2, pull: '/Users/b/my code/orders', line: 'main · 3 behind, 2 ahead of origin/main · pull in /Users/b/my code/orders' })).toEqual(['Base       main · 3 behind, 2 ahead of origin/main', '           pull in /Users/b/my code/orders'])
    expect(await base(null)).toEqual([])
    await pane.unmount()

    const narrow = await mount($, 40)
    const pull = 'C:\\Users\\b\\source\\repos\\company\\shop\\services\\orders'

    expect(await said(stage, narrow, 'Base', { coreBase: { ...BASE, pull, line: `main · 3 behind origin/main · pull in ${pull}` } }, 40)).toEqual(['Base       main · 3 behind origin/main', '           pull in …shop\\services\\orders'])
    await narrow.unmount()
  })

  test('`Context`: the bar of 12 cells, the percentage of what, warm or cold in its colour with its age, and what the next prompt costs; a part that is not known is left out', async ($, on) => {
    const stage = stand(on, viewOf())
    const pane = await mount($, 78)
    const context = async (over: Partial<SeatRow>): Promise<string | undefined> => (await said(stage, pane, 'Context', { contextPercent: 45, contextBase: 200_000, ...over }, 78))[0]

    expect(await context({ warmth: 'warm', warmMin: 54 })).toBe('Context    ━━━━━─────── 45% of 200k · warm 54m')
    expect(await context({ warmth: 'warm', warmMin: 0 })).toBe('Context    ━━━━━─────── 45% of 200k · warm 0m')
    // A run of it is in progress: warm, and no age.
    expect(await context({ warmth: 'warm' })).toBe('Context    ━━━━━─────── 45% of 200k · warm')
    expect(await context({ warmth: 'cold', nextUsd: 3.68, contextPercent: 23, contextBase: 1_000_000 })).toBe('Context    ━━━───────── 23% of 1M · cold · next prompt ~$3.68')
    expect(await context({ warmth: 'cold' })).toBe('Context    ━━━━━─────── 45% of 200k · cold')
    expect(await context({ contextPercent: 140 })).toBe('Context    ━━━━━━━━━━━━ 140% of 200k')
    expect(await context({ contextBase: null })).toBe('Context    ━━━━━─────── 45%')
    expect(await context({ contextPercent: null, contextBase: null, warmth: 'warm', warmMin: 12 })).toBe('Context    warm 12m')

    const colour = async (warmth: 'warm' | 'cold'): Promise<unknown[]> => {
      await context({ warmth })

      return walk(await treeOf(pane)).filter(one => one.type === 'Text' && one.children[0] === warmth).map(one => one.props.color)
    }

    expect(await colour('warm')).toEqual(['claude'])
    expect(await colour('cold')).toEqual(['#5f87af'])
    await pane.unmount()

    // Narrow: a shorter bar, then none, and each part whole on a line of its own.
    for (const [columns, lines] of [[34, ['Context    ━━─── 45% of 200k', '           cold', '           next prompt ~$3.68']], [26, ['Context    45% of 200k', '           cold', '           next prompt ~$…']]] as const) {
      const narrow = await mount($, columns)

      expect((await said(stage, narrow, 'Context', { contextPercent: 45, contextBase: 200_000, warmth: 'cold', nextUsd: 3.68 }, columns)).slice(0, 3)).toEqual([...lines])
      await narrow.unmount()
    }
  })
})

describe('Team: the settings of a seat', () => {
  type Shown = { value: unknown; labels: unknown[]; values: unknown[] }

  const picker = async (pane: Pane, key: string): Promise<Shown> => {
    const props = (await pane.find({ key }))?.props
    const options = Array.isArray(props?.options) ? (props.options as { value: string; label: string }[]) : []

    return { value: props?.value, labels: options.map(one => one.label), values: options.map(one => one.value) }
  }

  test('each picker offers what it says, a model with its number and a default with what it is now, and a pick sets it', async ($, on) => {
    const stage = stand(on, CREW, { seat: 'orders' })

    for (const surface of SURFACES) {
      stage.calls = []
      const pane = await mount($, 60, 60, surface)

      expect((await pane.find({ key: 'model:orders' }))?.props.label).toBeUndefined()
      expect(await picker(pane, 'model:orders')).toEqual({ value: 'default', labels: ['default (sonnet 5.6)', 'sonnet 5.6', 'opus 5.6'], values: ['default', 'sonnet', 'opus'] })
      expect((await picker(pane, 'effort:orders')).labels.slice(0, 2)).toEqual(['default (medium)', 'low'])
      expect(await picker(pane, 'compactat:orders')).toEqual({ value: 'default', labels: ['default (30k growth)', '20%', '40%', '60%', '80%', 'other…'], values: ['default', '20%', '40%', '60%', '80%', 'other'] })
      expect((await picker(pane, 'limit:orders')).labels).toEqual(['default (none)', 'none', '$1', '$2', '$5', '$10', '$20', '$50', '$100', 'other…'])

      for (const [key, value] of [['model', 'opus'], ['model', 'default'], ['effort', 'high'], ['compactat', '40%'], ['limit', '$5'], ['limit', 'default']] as const) await pane.select({ key: `${key}:orders`, value, ...BY })

      expect(stage.calls).toEqual(['set orders model opus', 'set orders model default', 'set orders effort high', 'set orders compactat 40%', 'limit orders $5', 'limit orders default'])
      await pane.unmount()
    }
  })

  test('a value that was set by hand stands in its picker and among its options: an amount, a percentage, the whole id of a model', async ($, on) => {
    const own = (over: Partial<SeatRow['choices']>): SeatRow => seat({ name: 'orders', choices: { ...seat({ name: 'orders' }).choices, ...over } })
    const stage = stand(on, viewOf({ rows: [own({ limit: { own: '$12.50', base: 'none' }, compactAt: { own: '35%', base: '30k growth' }, model: { own: 'claude-opus-4-8', base: 'sonnet' } })] }), { seat: 'orders' })
    const pane = await mount($, 60)
    const lines = (await detailsOf(pane, 60)).filter(line => line.endsWith('▾'))

    expect(lines).toEqual(['Under      manager ▾', 'Model      opus 4.8 (claude-opus-4-8) ▾', 'Effort     default (medium) ▾', 'Compact at 35% ▾', 'Limit      $12.50 ▾'])

    for (const [key, value] of [['limit', '$12.50'], ['compactat', '35%'], ['model', 'claude-opus-4-8']] as const) {
      const shownNow = await picker(pane, `${key}:orders`)

      expect(shownNow.value).toBe(value)
      expect(shownNow.values).toContain(value)
    }

    // A large limit is written as it can be typed again, and a set limit of none is not the default.
    stage.view = viewOf({ rows: [own({ limit: { own: '$1500', base: '$5' } })] })
    await pane.redraw()
    expect((await picker(pane, 'limit:orders')).value).toBe('$1500')
    stage.view = viewOf({ rows: [own({ limit: { own: 'none', base: '$5' } })] })
    await pane.redraw()
    expect(await picker(pane, 'limit:orders')).toMatchObject({ value: 'none', labels: ['default ($5)', 'none', '$1', '$2', '$5', '$10', '$20', '$50', '$100', 'other…'] })
    await pane.unmount()
  })

  test('`other…` opens a field in the place of that picker alone; what is typed goes to the office as it is, and `Cancel` closes the field', async ($, on) => {
    const stage = stand(on, CREW, { seat: 'orders' })

    for (const surface of SURFACES) {
      for (const [what, other, label, placeholder, line] of [['limit', 'compactat', '$ a month', '12.50', 'Limit      $ a month: 12.50'], ['compactat', 'limit', '%', '10 to 95', 'Compact at %: 10 to 95']] as const) {
        stage.ui = at({ seat: 'orders' })
        stage.calls = []
        const pane = await mount($, 60, 60, surface)

        await pane.select({ key: `${what}:orders`, value: 'other', ...BY })
        await pane.redraw()
        expect(stage.calls).toEqual([`typing ${what}`])
        expect(await pane.find({ key: `${what}:orders` })).toBeUndefined()
        expect(await pane.find({ key: `${other}:orders:1` })).toBeDefined()
        expect((await pane.find({ key: `field:${what}:orders` }))?.props).toMatchObject({ label, placeholder, submitLabel: 'set', autoFocus: true })

        const lines = await detailsOf(pane, 60)

        expect(lines.slice(lines.indexOf(line), lines.indexOf(line) + 2)).toEqual([line, '           [ Cancel ]'])
        await pane.input({ key: `field:${what}:orders`, text: '12,5 ', kind: 'change', ...BY })
        await pane.input({ key: `field:${what}:orders`, text: '12.50', ...BY })
        await pane.press({ key: 'cancel:orders', ...BY })
        await pane.redraw()
        expect(stage.calls).toEqual([`typing ${what}`, `typed orders ${what} 12.50`, 'typing '])
        // A picker that comes back is a new one: the engine shows in the old one what was picked last, `other…`.
        expect(await pane.find({ key: `${what}:orders` })).toBeUndefined()
        expect((await pane.find({ key: `${what}:orders:1` }))?.props.value).toBe('default')
        expect(await pane.find({ key: 'cancel:orders' })).toBeUndefined()
        await pane.unmount()
      }
    }
  })

  test('the manager’s amounts are typed too', async ($, on) => {
    const stage = stand(on, viewOf({ rows: [boss()] }), { seat: 'manager', typing: 'limit' })
    const pane = await mount($, 60)

    await pane.input({ key: 'field:limit:manager', text: '7', ...BY })
    expect(stage.calls).toEqual(['typed manager limit 7'])
    await pane.unmount()
  })
})

describe('Team: what a member may do', () => {
  test('what it may do and what is assigned to it are one button, what it was refused is the next, in the warning colour; each opens the member in the tab `Permissions`', async ($, on) => {
    const stage = stand(on, viewOf({ ...CREW, rights: [{ ...RIGHTS, later: ['push', 'mcp:github'], refused: [{ need: 'merge', what: '', n: 2, at: 1 }, { need: 'skill:ux', what: '', n: 1, at: 1 }, { need: 'claude', what: 'curl', n: 3, at: 1 }] }] }))

    for (const surface of SURFACES) {
      for (const key of ['may:orders', 'refused:orders']) {
        stage.ui = at({ seat: 'orders' })
        stage.calls = []
        const pane = await mount($, 60, 60, surface)
        const runs = await runsOf(pane, 'refused:orders')

        expect((await runsOf(pane, 'may:orders')).map(([text]) => text).join('').split('\n')).toEqual(['May        edit · run · push · pr', 'Skills     release-notes', 'MCP        github', 'Plugins    design', 'Next start push, mcp github'])
        expect(runs).toEqual([['Refused    ', 'dim'], ['merge 2×, skill ux 1×, claude 3×', 'warning']])
        await pane.press({ key, ...BY })
        expect(stage.calls).toEqual(['showRights orders'])
        await pane.unmount()
      }
    }
  })

  test('nothing assigned and nothing refused: the one line; a member that may do nothing says so; a list takes three lines and says how many more there are', async ($, on) => {
    const stage = stand(on, viewOf({ rows: [seat({ name: 'orders' })], rights: [rightsRow({ name: 'orders' })] }), { seat: 'orders' })
    const pane = await mount($, 40)

    expect(await runsOf(pane, 'may:orders')).toEqual([['May        ', 'dim'], ['edit', ''], [' · ', 'dim'], ['run', '']])
    expect(await pane.find({ key: 'refused:orders' })).toBeUndefined()

    stage.view = viewOf({ rows: [seat({ name: 'orders' })], rights: [rightsRow({ name: 'orders', may: [], skills: Array.from({ length: 30 }, (_, n) => `skill-${n}`), servers: ['*'] })] })
    await pane.redraw()

    const lines = await detailsOf(pane, 40)

    expect(under(lines, 'May')).toEqual(['May        nothing'])
    expect(under(lines, 'Skills')).toEqual(['Skills     skill-0 · skill-1 · skill-2', '           skill-3 · skill-4 · skill-5', '           skill-6 · skill-7 · +22'])
    expect(under(lines, 'MCP')).toEqual(['MCP        every MCP server'])
    await pane.unmount()
  })
})

describe('Team: the details for who only looks on', () => {
  test('the same lines without a button but the name, and the settings as text', async ($, on) => {
    const stage = stand(on, CREW, { seat: 'orders' })

    stage.viewOnly = true

    for (const surface of SURFACES) {
      const pane = await mount($, 60, 60, surface)

      expect(await detailsOf(pane, 60)).toEqual(
        PICTURE.filter(line => !line.includes('[ Compact ]')).map(line => (line.startsWith('orders ×') ? 'orders ×' : line.replace('  [ Sync ]', '').replace(' ▾', ''))),
      )
      expect((await keys(pane)).filter(key => !key.startsWith('Button seat:'))).toEqual(['Button title:seat:orders'])
      await pane.unmount()
    }
  })

  test('at a limit, with a field open, for the manager: still nothing to press or to set', async ($, on) => {
    const stage = stand(on, viewOf({ rows: [boss({ monthUsd: 20, limitUsd: 20, asks: false }), seat({ name: 'orders', monthUsd: 9, limitUsd: 5, core: coreOf({ offer: 'no sync' }) })] }))

    stage.viewOnly = true
    const pane = await mount($, 60)

    for (const name of ['manager', 'orders']) {
      stage.ui = at({ seat: name, typing: 'limit' })
      await pane.redraw()
      expect((await keys(pane)).filter(key => !key.startsWith('Button seat:'))).toEqual([`Button title:seat:${name}`])
      expect(under(await detailsOf(pane, 60), 'Limit')).toEqual([name === 'manager' ? 'Limit      none' : 'Limit      default (none)'])
    }

    await pane.unmount()
  })
})

describe('Team: every line of the details is within its room', () => {
  const drawn = (els: PaneElements, row: SeatRow, rights: ReturnType<typeof rightsRow>, room: number, viewOnly: boolean, typing: '' | 'limit' | 'compactat' = ''): Node =>
    rootOf(memberDetails({ kit: kitOf(els), view: viewOf({ rows: [row], rights: [rights] }), ui: at({ seat: row.name, typing }), act: IDLE, width: room, viewOnly, gear: null, notes: null }, row, room))

  /** The lines that are wider than their room, and the texts that hold what would move the cursor. */
  const faults = (root: Node, room: number): string[] => [
    ...laid(root, room).filter(line => line.includes('!!') || wide(line) > room),
    ...(/[\u0000-\u0009\u000b-\u001f\u202e]/.test(shown(root)) ? ['a control character'] : []),
  ]

  test('every width, for a member and for the manager, to press, to type and to look at', SLOW, async ($, on) => {
    const els = await elements($, on)

    for (const room of WIDTHS) {
      for (const [viewOnly, typing] of [[false, ''], [false, 'limit'], [false, 'compactat'], [true, '']] as const) {
        for (const row of [{ ...ORDERS, name: 'a-seat-with-a-longer-name', monthUsd: 60, limitUsd: 50, action: '' as const }, boss({ monthUsd: 60, limitUsd: 50, asks: true })]) {
          expect(faults(drawn(els, row, { ...RIGHTS, name: row.name }, room, viewOnly, typing), room)).toEqual([])
        }
      }
    }
  })

  test('whatever a text holds, wherever it stands', SLOW, async ($, on) => {
    const els = await elements($, on)

    for (const text of ODD) {
      const row = seat({
        name: 'orders', task: text, last: text, owes: [text, text], waits: [text], files: 1234, names: [text, text], branch: text, commit: text, head: onBranch(text),
        behind: far({ target: text, remote: text }), core: coreOf({ line: text }), coreBase: { ...BASE, base: text, pull: text, line: `${text} · 3 behind · pull in ${text}` },
        contextPercent: 140, contextBase: 12_345, warmth: 'cold', nextUsd: 1234, monthUsd: 123_456, costUsd: 123_456, root: text,
        choices: { model: { own: text, base: text }, effort: { own: '', base: text }, compactAt: { own: '35%', base: '' }, limit: { own: '$123456.50', base: '' } },
      })
      const rights = rightsRow({ name: 'orders', skills: [text, 'ux'], servers: [text], plugins: [text], later: [`skill:${text}`, text], refused: [{ need: text, what: text, n: 12, at: 1 }, { need: `mcp:${text}`, what: '', n: 1, at: 1 }] })

      for (const room of WIDTHS.filter(one => one % 3 === 0)) expect(faults(drawn(els, row, rights, room, room === 48), room)).toEqual([])
    }
  })
})

test('why a seat needs the boss, or is tried again, stands whole in its details and in the colour of its state; so does the number of mails that wait', async ($, on) => {
  const stage = stand(on, viewOf())
  const pane = await mount($, 40)
  const note = 'exit 1: no space left on the device while the tests were running'
  const colour = async (): Promise<unknown[]> => walk(await treeOf(pane)).filter(one => one.type === 'Text' && one.children[0] === 'device while the tests were').map(one => one.props.color)

  expect(await said(stage, pane, 'Needs you', { phase: 'needs you', note, action: 'retry' }, 40)).toEqual(['Needs you  Exit 1: no space left on the', '           device while the tests were', '           running'])
  expect(await colour()).toEqual(['warning'])
  expect(await said(stage, pane, 'Needs you', { phase: 'needs you', note: 'limit reached ($5.00)', monthUsd: 5.02, limitUsd: 5 }, 40)).toEqual(['Needs you  Limit reached, $5.02 of $5.00'])
  expect(await said(stage, pane, 'Retrying', { phase: 'retrying', note, action: 'retry' }, 40)).toEqual(['Retrying   Exit 1: no space left on the', '           device while the tests were', '           running'])
  expect(await colour()).toEqual(['error'])
  expect(await said(stage, pane, 'Pending', { phase: 'working', pending: 2 }, 40)).toEqual(['Pending    2'])
  expect(await said(stage, pane, 'Pending', {}, 40)).toEqual([])
  await pane.unmount()
})

test('each member shows its own permissions and its own refusals, wherever it stands in the team', async ($, on) => {
  const rights = [rightsRow({ name: 'payments', may: ['edit', 'run', 'push', 'merge'], skills: ['refunds'], refused: [{ need: 'pr', what: '', n: 4, at: 1 }] }), RIGHTS]
  const stage = stand(on, viewOf({ rows: [boss(), seat({ name: 'payments' }), ORDERS], rights }), { seat: 'orders' })
  const pane = await mount($, 60)
  const may = async (): Promise<string[]> => (await detailsOf(pane, 60)).filter(line => /^(May|Skills|Refused) /.test(line))

  expect(await may()).toEqual(['May        edit · run · push · pr', 'Skills     release-notes', 'Refused    merge 2×'])
  stage.ui = at({ seat: 'payments' })
  await pane.redraw()
  expect(await may()).toEqual(['May        edit · run · push · merge', 'Skills     refunds', 'Refused    pr 4×'])
  await pane.unmount()
})

test('a custom member has the same settings and buttons as any other member', async ($, on) => {
  stand(on, viewOf({ rows: [seat({ name: 'notes', kind: 'custom' })] }), { seat: 'notes' })
  const pane = await mount($, 60)

  expect((await keys(pane)).filter(key => key.endsWith(':notes'))).toEqual(['Button title:seat:notes', 'Button state:notes', 'Button stop:notes', 'Button open:notes', 'Button compact:notes', 'Button clear:notes', 'Select under:notes', 'Select model:notes', 'Select effort:notes', 'Select compactat:notes', 'Select limit:notes'])
  await pane.unmount()
})

test('the line `Core` stands in the warning colour where its row says so, and only there', async ($, on) => {
  const stage = stand(on, viewOf())
  const pane = await mount($, 60)
  const colour = async (warn: boolean): Promise<unknown[]> => {
    await said(stage, pane, 'Core', { core: coreOf({ warn }) })

    return walk(await treeOf(pane)).filter(one => one.type === 'Text' && one.children[0] === '2 commits behind origin/main').map(one => one.props.color)
  }

  expect(await colour(true)).toEqual(['warning'])
  expect(await colour(false)).toEqual([undefined])
  await pane.unmount()
})

test('the first line of the details says in words what a seat does now, whole: its row may have cut that, or have its sign alone', async ($, on) => {
  const stage = stand(on, viewOf())
  const pane = await mount($, 43)
  const now = (over: Partial<SeatRow>): Promise<string[]> => said(stage, pane, 'Now', over, 43)

  expect(await now({ phase: 'working', note: 'Bash npm run test:integration -- --grep "refund"' })).toEqual(['Now        Bash npm run test:integration --', '           --grep "refund"'])
  expect(await now({ phase: 'working' })).toEqual(['Now        working'])
  expect(await now({ phase: 'waiting', note: 'on payments #or7' })).toEqual(['Now        waits on payments #or7'])
  expect(await now({ phase: 'queued', note: 'cannot check sessions' })).toEqual(['Now        queued · cannot check sessions'])
  expect(await now({ phase: 'elsewhere', note: 'window open · 2 waiting', pending: 2 })).toEqual(['Now        window open · 2 waiting'])
  // What waits for one at rest is said by `Pending`.
  expect(await now({ phase: 'paused', note: '2 waiting', pending: 2 })).toEqual(['Now        paused'])
  expect(await now({})).toEqual(['Now        idle'])
  // Two states have a word of their own for it, and a colour.
  expect(await now({ phase: 'needs you', note: 'W-3 blocked' })).toEqual([])
  expect(await now({ phase: 'retrying', note: 'exit 1' })).toEqual([])
  await pane.unmount()
})
