import type { On } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'

import type { Phase, SeatRow, View } from '../src/core/types'
import { cutName, cutStart, cutText, size, spread, widthOf, wrap } from '../src/ui/cells'
import { kitOf } from '../src/ui/kit'
import { drawPane } from '../src/ui/pane'
import type { PaneActions, PaneElements } from '../src/ui/pane'
import { teamSheet } from '../src/ui/team'
import { BY, IDLE, ODD, SLOW, SURFACES, WIDTHS, at, boss, coreOf, elements, far, keys, keysIn, laid, listIn, listOf, mount, nameOf, onBranch, rootOf, runsIn, runsOf, screen, seat, shown, stand, treeOf, viewOf, walk, wide } from './helpers/team-pane'
import type { Node, Pane } from './helpers/team-pane'

const BOSS = boss({ monthUsd: 2.31, contextPercent: 9, warmth: 'warm' })
const ORDERS = seat({ name: 'orders', phase: 'working', note: 'Edit src/checkout.ts', task: 'W-3 Add discount codes to checkout', head: onBranch('crew/orders/W-3'), behind: far({ count: 0 }), contextPercent: 31, warmth: 'warm', monthUsd: 0.42, canOpen: false })
const CATALOG = seat({ name: 'catalog', phase: 'working', note: 'Bash npm test', task: 'W-3 List discount codes with their products', head: onBranch('crew/catalog/W-3'), behind: far(), core: coreOf(), contextPercent: 12, warmth: 'warm', canOpen: false })
const PAYMENTS = seat({ name: 'payments', phase: 'needs you', note: 'limit reached ($5.00)', monthUsd: 5.02, limitUsd: 5, contextPercent: 44, warmth: 'cold', action: '' })
const SEARCH = seat({ name: 'search', head: onBranch('crew/search/_home'), behind: far({ count: 2 }), monthUsd: 0.11, contextPercent: 62, warmth: 'cold' })
/** The crew of the pictures, in the order of the team and not in that of the list. */
const CREW = viewOf({ rows: [BOSS, ORDERS, CATALOG, PAYMENTS, SEARCH] })

const PHASES: readonly Phase[] = ['idle', 'working', 'queued', 'waiting', 'needs you', 'paused', 'elsewhere', 'retrying']

/** A crew of so many seats, the manager among them: in every twenty-three one that needs the boss and four at work. */
function crewOf(count: number, name: (n: number) => string = n => `seat-${n}`): View {
  return viewOf({
    rows: Array.from({ length: count }, (_, n) => {
      const figures = { contextPercent: (n * 17) % 100, warmth: n % 2 === 0 ? ('warm' as const) : ('cold' as const), monthUsd: n / 10 }

      if (n === 0) return boss(figures)
      if (n % 23 === 3) return seat({ ...figures, name: name(n), phase: 'needs you', note: `W-${n} blocked` })
      if (n % 5 === 1) return seat({ ...figures, name: name(n), phase: 'working', note: 'Bash npm test', task: `W-${n} Do something that takes a while`, behind: far() })

      return seat({ ...figures, name: name(n) })
    }),
  })
}

type Drawn = { view: View; room: number; lines: number; open: string; viewOnly: boolean; least: number; calls: string[] }

/** Draws the list alone, in a room and in a number of lines that the test sets, and notes the least it says it can stand in. */
function listAlone(on: On, view: View): Drawn {
  const drawn: Drawn = { view, room: 48, lines: 60, open: '', viewOnly: false, least: 0, calls: [] }
  const act = new Proxy({}, { get: (_, name) => (...args: unknown[]) => void drawn.calls.push([String(name), ...args].join(' ')) }) as PaneActions

  on('ui.render', { component: 'Pane' }, ($, e) => {
    const sheet = teamSheet({ kit: kitOf($.ui.resolve(e)), view: drawn.view, ui: at({ seat: drawn.open }), act, width: drawn.room, viewOnly: drawn.viewOnly, gear: null, notes: null })

    drawn.least = sheet.least(drawn.room)

    return sheet.list(drawn.room, drawn.lines)
  })

  return drawn
}

/** The list of a view and the least lines it says it can stand in, drawn without a pane. */
function listWith(els: PaneElements, view: View, room: number, lines: number, viewOnly = false): { root: Node; all: string[]; least: number } {
  const sheet = teamSheet({ kit: kitOf(els), view, ui: at(), act: IDLE, width: room, viewOnly, gear: null, notes: null })
  const root = rootOf(sheet.list(room, lines))

  return { root, all: laid(root, room).map(line => line.trimEnd()), least: sheet.least(room) }
}

/** The lines of a list that is drawn alone. */
async function linesOf(pane: Pane, room: number): Promise<string[]> {
  return laid(await treeOf(pane), room).map(line => line.trimEnd())
}

describe('Team: the list', () => {
  test('roomy, 48 columns: who needs the boss with the button that solves it, who works with its task and how its branch lies, who rests in one line', async ($, on) => {
    stand(on, CREW)

    for (const surface of SURFACES) {
      const pane = await mount($, 48, 60, surface)

      expect(await listOf(pane, 48)).toEqual([
        '▌ payments                            ━━───  44%',
        '▌ Limit reached, $5.02 of $5.00',
        '▌ [ Raise to $10 ] [ Open ]',
        '',
        '● orders    Edit src/checkout.ts      ━━───  31%',
        '  W-3 Add discount codes to checkout  up to date',
        '● catalog   Bash npm test             ━────  12%',
        '  W-3 List discount cod…  3 behind · core behind',
        '',
        '◌ manager   idle               $2.31  ━────   9%',
        '◌ search    idle · 2 behind    $0.11  ━━━──  62%',
        '',
        'Hire: folder',
      ])
      expect(await keys(pane)).toEqual(['Button seat:payments', 'Button raise:payments', 'Button card-open:payments', 'Button seat:orders', 'Button seat:catalog', 'Button seat:manager', 'Button seat:search', 'Input hire'])
      await pane.unmount()
    }
  })

  test('the three groups stand in their order, each in the order of the team, and a group without seats takes no line', async ($, on) => {
    const drawn = listAlone(on, viewOf({ rows: PHASES.map((phase, n) => seat({ name: `s${n}`, phase })) }))

    drawn.viewOnly = true
    const pane = await mount($)

    expect((await linesOf(pane, 48)).map(line => line.slice(0, 5).trim())).toEqual(['▌ s4', '▌ Nee', '', '● s1', '○ s2', '~ s3', '» s6', '× s7', '', '◌ s0', '‖ s5'])

    drawn.view = viewOf({ rows: [seat({ name: 'b' }), seat({ name: 'a' })] })
    await pane.redraw()
    expect((await linesOf(pane, 48)).map(line => line.slice(0, 3))).toEqual(['◌ b', '◌ a'])

    drawn.view = viewOf({ rows: [seat({ name: 'b', phase: 'working' }), seat({ name: 'a', phase: 'needs you', note: 'x' })] })
    await pane.redraw()
    expect((await linesOf(pane, 48)).map(line => line.slice(0, 3))).toEqual(['▌ a', '▌ X', '', '● b'])
    await pane.unmount()
  })

  test('every seat looks alike: the name is bold and never dim in every phase, roomy and in columns; the sign alone says the state', async ($, on) => {
    const drawn = listAlone(on, viewOf({ rows: PHASES.map((phase, n) => seat({ name: `s${n}`, phase, note: 'x' })) }))
    const signs: Record<Phase, [string, string]> = { idle: ['◌ ', ''], working: ['● ', 'success'], queued: ['○ ', ''], waiting: ['~ ', ''], 'needs you': ['▌ ', 'warning'], paused: ['‖ ', ''], elsewhere: ['» ', ''], retrying: ['× ', 'error'] }

    for (const lines of [60, 1]) {
      drawn.lines = lines
      const pane = await mount($)

      for (const [n, phase] of PHASES.entries()) {
        const [sign, name] = await runsOf(pane, `seat:s${n}`)

        expect(sign).toEqual(signs[phase])
        expect(name?.[0]).toStartWith(`s${n} `)
        expect(name?.[1]).toBe('bold')
      }

      await pane.unmount()
    }

    expect(new Set(Object.values(signs).map(([sign]) => sign)).size).toBe(PHASES.length)
  })

  test('a press on a row opens it and a second one closes it; the open row has the key of an open row and stands on its ground over its whole width, on all its lines', async ($, on) => {
    const stage = stand(on, CREW)

    for (const surface of SURFACES) {
      stage.ui = at()
      stage.calls = []
      const pane = await mount($, 48, 60, surface)

      expect((await runsOf(pane, 'seat:orders')).every(([, look]) => !look.includes('open'))).toBe(true)
      await pane.press({ key: 'seat:orders', ...BY })
      await pane.redraw()

      const runs = await runsOf(pane, 'seat:orders:open')

      expect(runs.every(([, look]) => look.includes('open'))).toBe(true)
      expect(runs.map(([text]) => text).join('').split('\n').map(line => line.length)).toEqual([48, 48])
      expect(await pane.find({ key: 'title:seat:orders' })).toBeDefined()

      await pane.press({ key: 'seat:orders:open', ...BY })
      await pane.redraw()
      expect(await pane.find({ key: 'title:seat:orders' })).toBeUndefined()

      // A row that needs the boss: the line with its buttons stands on that ground too.
      await pane.press({ key: 'seat:payments', ...BY })
      await pane.redraw()
      expect(walk(await treeOf(pane)).find(one => one.type === 'Box' && one.props.backgroundColor !== undefined && walk(one).some(child => child.key === 'raise:payments'))?.props.width).toBe(48)
      expect(stage.calls).toEqual(['pick orders', 'pick orders', 'pick payments'])
      await pane.unmount()
    }
  })

  test('no seats: one short line above the hire line', async ($, on) => {
    stand(on, viewOf())
    const pane = await mount($, 48)

    expect(await listOf(pane, 48)).toEqual(['no seats', '', 'Hire: folder'])
    await pane.unmount()
  })

  test('a seat that left: no row is open, and there are no details', async ($, on) => {
    stand(on, CREW, { seat: 'gone' })
    const pane = await mount($, 48)

    expect((await keys(pane)).filter(key => key.includes('open') && !key.includes('card-open') || key.includes('title:'))).toEqual([])
    await pane.unmount()
  })

  test('the hire line hires the folder typed, and nothing for blanks or for a text that is still being typed', async ($, on) => {
    const stage = stand(on, CREW, { seat: 'orders' })

    for (const surface of SURFACES) {
      stage.calls = []
      const pane = await mount($, 48, 60, surface)

      expect((await pane.find({ key: 'hire' }))?.props).toMatchObject({ label: 'Hire', placeholder: 'folder', submitLabel: 'hire' })
      expect((await pane.find({ key: 'hire' }))?.props.value).toBeUndefined()
      await pane.input({ key: 'hire', text: ' ~/code/search ', ...BY })
      await pane.input({ key: 'hire', text: 'C:\\code\\my shop', ...BY })
      await pane.input({ key: 'hire', text: '   ', ...BY })
      await pane.input({ key: 'hire', text: '/tmp/x', kind: 'change', ...BY })
      expect(stage.calls).toEqual(['hire "~/code/search"', 'hire "C:\\\\code\\\\my shop"'])
      await pane.unmount()
    }
  })

  test('the tree draws on every surface', async ($, on) => {
    stand(on, CREW, { seat: 'orders' })

    for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
      const pane = await $.ui.mount({ plugin: 'crew', component: 'Pane', requestId: 'crew-drawing', surface, props: { title: 'Crew', isFocused: true, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} } })

      expect((await pane.find({ key: 'seat:orders:open' }))?.text).toStartWith('● orders    Edit src/checkout.ts')
      expect((await pane.find({ key: 'title:seat:orders' }))?.text).toBe('orders ×')
      await pane.unmount()
    }
  })
})

describe('Team: a seat that needs the boss', () => {
  const card = async (pane: Pane): Promise<string[]> => (await linesOf(pane, 48)).slice(0, -2)

  test('at its limit: what it spent of what, and the next step of the limit as the main button; above the last step there is none', async ($, on) => {
    const drawn = listAlone(on, viewOf({ rows: [PAYMENTS] }))
    const pane = await mount($)

    expect(await card(pane)).toEqual(['▌ payments                            ━━───  44%', '▌ Limit reached, $5.02 of $5.00', '▌ [ Raise to $10 ] [ Open ]'])
    expect((await pane.find({ key: 'raise:payments' }))?.props.variant).toBe('primary')
    await pane.press({ key: 'raise:payments', ...BY })
    await pane.press({ key: 'card-open:payments', ...BY })
    expect(drawn.calls).toEqual(['limit payments $10', 'open payments'])

    // The step is above what was spent, not only above the limit.
    drawn.view = viewOf({ rows: [seat({ ...PAYMENTS, monthUsd: 21, limitUsd: 5 })] })
    await pane.redraw()
    expect((await card(pane))[2]).toBe('▌ [ Raise to $50 ] [ Open ]')

    drawn.view = viewOf({ rows: [seat({ ...PAYMENTS, monthUsd: 112.5, limitUsd: 100 })] })
    await pane.redraw()
    expect((await card(pane)).slice(1)).toEqual(['▌ Limit reached, $112.50 of $100.00', '▌ [ Open ]'])

    // A month's sum that is a hair under the limit is at it, as the office judges it.
    drawn.view = viewOf({ rows: [seat({ ...PAYMENTS, monthUsd: 5 - 1e-9 })] })
    await pane.redraw()
    expect((await card(pane)).slice(1)).toEqual(['▌ Limit reached, $5.00 of $5.00', '▌ [ Raise to $10 ] [ Open ]'])
    await pane.unmount()
  })

  test('for any other reason: the reason with a capital, `Retry` where the seat can be run again, and `Open`, dim while it cannot be opened', async ($, on) => {
    const drawn = listAlone(on, viewOf({ rows: [seat({ name: 'orders', phase: 'needs you', note: 'exit 1: no space left\nsecond line', action: 'retry' })] }))
    const pane = await mount($)

    expect(await card(pane)).toEqual(['▌ orders', '▌ Exit 1: no space left', '▌ [ Retry ] [ Open ]'])
    expect((await pane.find({ key: 'card-state:orders' }))?.props.variant).toBe('primary')
    expect((await pane.find({ key: 'card-open:orders' }))?.props.dimColor ?? false).toBe(false)
    await pane.press({ key: 'card-state:orders', ...BY })
    expect(drawn.calls).toEqual(['run orders'])

    drawn.view = viewOf({ rows: [seat({ name: 'orders', phase: 'needs you', note: 'W-5 blocked', canOpen: false })] })
    await pane.redraw()
    expect(await card(pane)).toEqual(['▌ orders', '▌ W-5 blocked', '▌ [ Open ]'])
    expect((await pane.find({ key: 'card-open:orders' }))?.props.dimColor).toBe(true)
    await pane.unmount()
  })

  test('the manager: two lines, and at its limit the button that raises it, but never `Open`', async ($, on) => {
    const drawn = listAlone(on, viewOf({ rows: [boss({ phase: 'needs you', note: '#or3 escalate from orders · W-1', contextPercent: 9, warmth: 'warm' })] }))
    const pane = await mount($)

    expect(await card(pane)).toEqual(['▌ manager                             ━────   9%', '▌ #or3 escalate from orders · W-1'])

    drawn.view = viewOf({ rows: [boss({ phase: 'needs you', note: 'limit reached ($20.00)', monthUsd: 20.4, limitUsd: 20 })] })
    await pane.redraw()
    expect(await card(pane)).toEqual(['▌ manager', '▌ Limit reached, $20.40 of $20.00', '▌ [ Raise to $50 ]'])
    await pane.press({ key: 'raise:manager', ...BY })
    expect(drawn.calls).toEqual(['limit manager $50'])

    drawn.view = viewOf({ rows: [boss({ phase: 'needs you', note: 'limit reached ($100.00)', monthUsd: 101, limitUsd: 100 })] })
    await pane.redraw()
    expect(await card(pane)).toEqual(['▌ manager', '▌ Limit reached, $101.00 of $100.00'])
    await pane.unmount()
  })

  test('narrow: `Open` leaves before the button that solves it, which says the amount alone at last', async ($, on) => {
    const drawn = listAlone(on, viewOf({ rows: [PAYMENTS] }))

    for (const [room, line] of [[27, '▌ [ Raise to $10 ] [ Open ]'], [26, '▌ [ Raise to $10 ]'], [18, '▌ [ Raise to $10 ]'], [17, '▌ [ $10 ]'], [12, '▌ [ $10 ]']] as const) {
      drawn.room = room
      const pane = await mount($)

      expect((await linesOf(pane, room))[2]).toBe(line)
      await pane.unmount()
    }
  })

  test('in one line the reason is read before the figures: the percentage gives way before a character of it is cut', async ($, on) => {
    const drawn = listAlone(on, viewOf({ rows: [PAYMENTS] }))

    drawn.lines = 1

    for (const [room, line] of [[60, '▌ payments  Limit reached, $5.02 of $5.00                44%'], [48, '▌ payments  Limit reached, $5.02 of $5.00    44%'], [47, '▌ payments  Limit reached, $5.02 of $5.00   44%'], [46, '▌ payments  Limit reached, $5.02 of $5.00'], [41, '▌ payments  Limit reached, $5.02 of $5.00'], [40, '▌ payments  Limit reached, $5.02 of $5.…']] as const) {
      drawn.room = room
      const pane = await mount($)

      expect((await linesOf(pane, room))[0]).toBe(line)
      expect(await keys(pane)).toEqual(['Button seat:payments', 'Input hire'])
      await pane.unmount()
    }
  })
})

describe('Team: a seat at work', () => {
  // Seven seats with names and branches as a real team has them: one for each sign, each number part and no sign.
  const work = (name: string, branch: string, over: Partial<SeatRow>): SeatRow => seat({ name, phase: 'working', note: 'Read', head: onBranch(branch), ...over })
  const SEVEN = viewOf({
    rows: [
      work('payments', 'crew/payments/W-12-add-refund-captures', { behind: far(), core: coreOf() }),
      work('messages', 'crew/messages/direct', { behind: far({ count: 12 }), core: coreOf({ sign: 'core ?' }) }),
      work('orders', 'release/2.5', { behind: far({ count: 0 }), core: coreOf({ sign: 'sync ordered', warn: false }) }),
      work('catalog', 'feature/PAY-1482-refund-partial-captures', { behind: far({ count: 128, local: true }), core: coreOf() }),
      work('search', 'crew/search/W-7', { behind: far({ state: 'gone', count: null }), core: coreOf({ sign: 'syncing', warn: false }) }),
      work('billing', 'crew/billing/W-1', { behind: far({ state: 'stale', count: null }), core: coreOf({ sign: 'core ?' }) }),
      work('legacy', 'crew/legacy/_home', { behind: far({ count: 2 }), core: coreOf({ sign: '', warn: false }) }),
    ],
  })
  const second = async (pane: Pane, room: number): Promise<string[]> => (await linesOf(pane, room)).filter((line, n) => n % 2 === 1 && n < 14)

  const LAID: readonly [number, string[]][] = [
    [30, ['  …/W-12-add-ref…  core behind', '  …/direct  12 behind · core ?', '  release/2.5     sync ordered', '  feature/PAY-14…  core behind', '  …/W-7                syncing', '  …/W-1   not fetched · core ?', '2 behind'.padStart(30)]],
    [46, ['  …/W-12-add-refund-c…  3 behind · core behind', '  …/direct                  12 behind · core ?', '  release/2.5        up to date · sync ordered', '  feature/PAY-1482-refund-partia…  core behind', '  …/W-7               gone on origin · syncing', '  …/W-1                   not fetched · core ?', '2 behind'.padStart(46)]],
    [80, ['  …/W-12-add-refund-captures                              3 behind · core behind', '  …/direct                                                    12 behind · core ?', '  release/2.5                                          up to date · sync ordered', '  feature/PAY-1482-refund-partial-captures      128 behind · local · core behind', '  …/W-7                                                 gone on origin · syncing', '  …/W-1                                                     not fetched · core ?', '2 behind'.padStart(80)]],
  ]

  for (const [room, wanted] of LAID) {
    test(`${room} columns: the branch of each of seven seats without a task, and flush right how it lies; the number gives way before the sign of the core`, async ($, on) => {
      const drawn = listAlone(on, SEVEN)

      drawn.room = room

      for (const surface of SURFACES) {
        const pane = await mount($, 80, 60, surface)

        expect(await second(pane, room)).toEqual(wanted)
        await pane.unmount()
      }
    })
  }

  test('a new member at its first work stands on the branch it rests on: that is not named, and with nothing else to say there is no second line', async ($, on) => {
    const drawn = listAlone(on, viewOf({ rows: [work('legacy', 'crew/legacy/_home', { behind: far({ count: 0 }) }), work('orders', 'crew/orders/_home', { behind: far({ count: 0 }), task: 'W-3 Add discount codes' })] }))
    const pane = await mount($)

    // With a task that branch is not the one to be expected, and it is said.
    expect((await linesOf(pane, drawn.room)).slice(0, 4).map(line => line.trimEnd())).toEqual(['● legacy  Read', '● orders  Read', expect.stringMatching(/^ {2}…\/_home · W-3 Add discount codes +up to date$/), ''])
    await pane.unmount()
  })

  test('the second line is dim but for the sign of the core, which is in the warning colour where the row says so', async ($, on) => {
    const drawn = listAlone(on, SEVEN)

    drawn.room = 80
    const pane = await mount($)
    const after = async (name: string): Promise<[string, string][]> => {
      const runs = await runsOf(pane, `seat:${name}`)

      return runs.slice(runs.findIndex(([text]) => text.includes('\n')) + 1).map(([text, look]) => [text.trim(), look])
    }

    expect(await after('payments')).toEqual([['…/W-12-add-refund-captures', 'dim'], ['', ''], ['3 behind ·', 'dim'], ['core behind', 'warning']])
    expect((await after('orders')).at(-1)).toEqual(['sync ordered', ''])
    expect((await after('legacy')).at(-1)).toEqual(['2 behind', 'dim'])
    await pane.unmount()
  })

  test('where it stands: the task alone on the branch of that work, the branch before it on any other, the branch alone without a task, nothing where nothing is known', async ($, on) => {
    const drawn = listAlone(on, viewOf())
    const pane = await mount($)
    const drawnFor = async (over: Partial<SeatRow>): Promise<string[]> => {
      drawn.view = viewOf({ rows: [seat({ name: 'orders', phase: 'working', note: 'Read', ...over })] })
      await pane.redraw()

      return (await linesOf(pane, 48)).slice(1, -2)
    }

    expect(await drawnFor({ task: 'W-3 Add codes', head: onBranch('crew/orders/W-3') })).toEqual(['  W-3 Add codes'])
    expect(await drawnFor({ task: 'W-3 Add codes', head: onBranch('crew/orders/W-33') })).toEqual(['  …/W-33 · W-3 Add codes'])
    expect(await drawnFor({ task: 'W-3 Add codes', head: onBranch('crew/orders/_home') })).toEqual(['  …/_home · W-3 Add codes'])
    expect(await drawnFor({ task: 'W-3 Add codes', head: { branch: '', commit: '1a2b3c4' } })).toEqual(['  no branch · W-3 Add codes'])
    expect(await drawnFor({ task: 'W-3 Add codes' })).toEqual(['  W-3 Add codes'])
    expect(await drawnFor({ head: onBranch('main') })).toEqual(['  main'])
    expect(await drawnFor({ behind: far() })).toEqual([`${' '.repeat(40)}3 behind`])
    // No count yet, or a base that names no branch: nothing is said of it.
    expect(await drawnFor({ head: onBranch('main'), behind: far({ state: 'wait', count: null }) })).toEqual(['  main'])
    expect(await drawnFor({ head: onBranch('main'), behind: far({ state: 'missing', count: null }) })).toEqual(['  main'])
    expect(await drawnFor({})).toEqual([])
    await pane.unmount()
  })

  test('what it does: its note, `waits` before whom it waits on, the phase where there is no note; the first line of a text of several', async ($, on) => {
    const drawn = listAlone(on, viewOf({ rows: [
      seat({ name: 'a', phase: 'working', note: '\nRead src/a.ts\nmore' }),
      seat({ name: 'b', phase: 'waiting', note: 'on orders #or7' }),
      seat({ name: 'c', phase: 'queued' }),
      seat({ name: 'd', phase: 'elsewhere', note: 'window open' }),
      seat({ name: 'e', phase: 'waiting' }),
    ] }))
    const pane = await mount($)

    expect((await linesOf(pane, 48)).slice(0, 5)).toEqual(['● a  Read src/a.ts', '~ b  waits on orders #or7', '○ c  queued', '» d  window open', '~ e  waiting'])
    expect(drawn.least).toBe(7)
    await pane.unmount()
  })

  test('a seat that is tried again: why is whole before its figures stand, the bar first', async ($, on) => {
    const drawn = listAlone(on, viewOf({ rows: [seat({ name: 'orders', phase: 'retrying', note: 'overloaded · again in 3m', contextPercent: 45, warmth: 'cold' })] }))

    for (const [room, line] of [[46, '× orders  overloaded · again in 3m  ━━───  45%'], [45, '× orders  overloaded · again in 3m        45%'], [40, '× orders  overloaded · again in 3m   45%'], [39, '× orders  overloaded · again in 3m'], [34, '× orders  overloaded · again in 3m'], [30, '× orders  overloaded · again…']] as const) {
      drawn.room = room
      const pane = await mount($)

      expect((await linesOf(pane, room))[0]).toBe(line)
      await pane.unmount()
    }
  })
})

describe('Team: a seat at rest', () => {
  const rests = async (pane: Pane, room: number): Promise<string[]> => (await linesOf(pane, room)).slice(0, -2)

  test('what is not as it should be follows the phase: mail that waits, a branch that is not the parked one, how far behind, the sign of the core', async ($, on) => {
    const one = (name: string, over: Partial<SeatRow>): SeatRow => seat({ name, contextPercent: 5, ...over })
    const drawn = listAlone(on, viewOf({ rows: [
      one('a', { head: onBranch('crew/a/_home'), behind: far({ count: 0 }) }),
      one('b', { phase: 'paused', pending: 3 }),
      one('c', { head: onBranch('crew/c/W-7'), behind: far() }),
      one('d', { head: onBranch('main') }),
      one('e', { head: { branch: '', commit: '1a2b3c4' } }),
      one('f', { behind: far({ state: 'stale', count: null }), head: onBranch('crew/f/_home') }),
      one('g', { behind: far({ state: 'gone', count: null }) }),
      one('h', { behind: far({ count: 0, local: true }), core: coreOf(), pending: 1 }),
      one('i', { behind: far({ count: 2, local: true }), core: coreOf({ sign: 'syncing', warn: false }), head: onBranch('release/2.5') }),
      // The parked branch of another seat is a branch like any other.
      one('j', { head: onBranch('crew/a/_home') }),
    ] }))

    drawn.room = 90
    const pane = await mount($)

    expect((await rests(pane, 90)).map(line => line.slice(5).split('   ')[0])).toEqual(['idle', 'paused · 3 pending', 'idle · …/W-7 · 3 behind', 'idle · main', 'idle · no branch', 'idle · not fetched', 'idle · gone on origin', 'idle · 1 pending · core behind', 'idle · release/2.5 · 2 behind · local · syncing', 'idle · crew/a/_home'])
    // All of it dim but the name and the sign of the core.
    expect((await runsOf(pane, 'seat:h')).filter(([text]) => text.trim() !== '').map(([text, look]) => [text.trim(), look])).toEqual([['◌', ''], ['h', 'bold'], ['idle · 1 pending ·', 'dim'], ['core behind', 'warning'], ['$0.00', 'dim'], ['━', ''], ['────', 'dim'], ['5%', '']])
    await pane.unmount()
  })

  test('the bar leaves under 36 columns, and the spend wherever it would cost the row a word, then the word of the state; the figures stand under each other, also under a seat without a percentage', async ($, on) => {
    const drawn = listAlone(on, viewOf({ rows: [seat({ name: 'a', monthUsd: 11.05, contextPercent: 9, warmth: 'warm' }), seat({ name: 'bb', monthUsd: 0.42, contextPercent: 100, warmth: 'cold', behind: far() }), seat({ name: 'c' })] }))

    for (const [room, wanted] of [
      [44, ['◌ a   idle                $11.05  ━────   9%', '◌ bb  idle · 3 behind      $0.42  ━━━━━ 100%', '◌ c   idle                 $0.00']],
      [40, ['◌ a   idle            $11.05  ━────   9%', '◌ bb  idle · 3 behind  $0.42  ━━━━━ 100%', '◌ c   idle             $0.00']],
      [39, ['◌ a   idle           $11.05  ━────   9%', '◌ bb  idle · 3 behind        ━━━━━ 100%', '◌ c   idle            $0.00']],
      [35, ['◌ a   idle             $11.05    9%', '◌ bb  idle · 3 behind   $0.42  100%', '◌ c   idle              $0.00']],
      [27, ['◌ a   idle     $11.05    9%', '◌ bb  idle · 3 behind  100%', '◌ c   idle      $0.00']],
      [24, ['◌ a   idle  $11.05    9%', '◌ bb  3 behind      100%', '◌ c   idle   $0.00']],
      [23, ['◌ a   idle           9%', '◌ bb  3 behind     100%', '◌ c   idle  $0.00']],
    ] as const) {
      drawn.room = room
      const pane = await mount($)

      expect(await rests(pane, room)).toEqual([...wanted])
      await pane.unmount()
    }
  })

  test('a row too narrow for all of it: the end of a long branch, the spend, the word of the state, the bar, the number, the branch, and last the sign of the core', async ($, on) => {
    const drawn = listAlone(on, viewOf({ rows: [
      seat({ name: 'orders', head: onBranch('crew/orders/W-12-add-discounts'), behind: far(), core: coreOf(), monthUsd: 1.5, contextPercent: 45 }),
      // What it is asked for most: how far a seat on its own resting branch is behind.
      seat({ name: 'payments', head: onBranch('crew/payments/_home'), behind: far(), core: coreOf(), monthUsd: 0.5, contextPercent: 45 }),
      seat({ name: 'search', head: onBranch('release/2.5'), behind: far(), phase: 'paused', pending: 2, contextPercent: 4 }),
      seat({ name: 'legacy', pending: 3, contextPercent: 7 }),
    ] }))
    const PICTURES: readonly [number, string[]][] = [
      [83, ['◌ orders    idle · …/W-12-add-discounts · 3 behind · core behind  $1.50  ━━───  45%', '◌ payments  idle · 3 behind · core behind                         $0.50  ━━───  45%', '‖ search    paused · 2 pending · release/2.5 · 3 behind           $0.00  ━────   4%', '◌ legacy    idle · 3 pending                                      $0.00  ━────   7%']],
      [75, ['◌ orders    idle · … -discounts · 3 behind · core behind  $1.50  ━━───  45%', '◌ payments  idle · 3 behind · core behind                 $0.50  ━━───  45%', '‖ search    paused · 2 pending · release/2.5 · 3 behind   $0.00  ━────   4%', '◌ legacy    idle · 3 pending                              $0.00  ━────   7%']],
      [60, ['◌ orders    … discounts · 3 behind · core behind  ━━───  45%', '◌ payments  idle · 3 behind · core behind  $0.50  ━━───  45%', '‖ search    2 pending · release/2.5 · 3 behind    ━────   4%', '◌ legacy    idle · 3 pending               $0.00  ━────   7%']],
      [49, ['◌ orders    … discounts · core behind  ━━───  45%', '◌ payments  3 behind · core behind     ━━───  45%', '‖ search    2 pending · release/2.5    ━────   4%', '◌ legacy    idle · 3 pending    $0.00  ━────   7%']],
      [42, ['◌ orders    … iscounts · core behind   45%', '◌ payments  3 behind · core behind     45%', '‖ search    2 pending · release/2.5     4%', '◌ legacy    idle · 3 pending    ━────   7%']],
      [38, ['◌ orders    core behind     ━━───  45%', '◌ payments  core behind     ━━───  45%', '‖ search    2 pending       ━────   4%', '◌ legacy    3 pending       ━────   7%']],
      [26, ['◌ orders    idle       45%', '◌ payments  idle       45%', '‖ search    paused…     4%', '◌ legacy    idle ·…     7%']],
    ]

    for (const [room, wanted] of PICTURES) {
      drawn.room = room
      const pane = await mount($)

      expect(await rests(pane, room)).toEqual(wanted)
      await pane.unmount()
    }
  })

  test('the bar and the percentage: at least one cell from 1%, never more than all, the percentage said whole; warm and cold each in its colour, also where the percentage stands alone', async ($, on) => {
    const filled = [0, 1, 50, 99, 100, 140]
    const drawn = listAlone(on, viewOf({ rows: [...filled.map(percent => seat({ name: `s${percent}`, contextPercent: percent, warmth: percent < 60 ? 'warm' : 'cold' })), seat({ name: 'new', contextPercent: 7 })] }))
    const pane = await mount($)

    expect((await rests(pane, 48)).slice(0, 6).map(line => line.slice(-10))).toEqual(['─────   0%', '━────   1%', '━━━──  50%', '━━━━━  99%', '━━━━━ 100%', '━━━━━ 140%'])
    expect((await runsOf(pane, 'seat:s50')).find(([text]) => text.startsWith('━'))?.[1]).toBe('claude')
    expect((await runsOf(pane, 'seat:s99')).find(([text]) => text.startsWith('━'))?.[1]).toBe('#5f87af')
    // No request in its present conversation: no word for it, so no colour.
    expect((await runsOf(pane, 'seat:new')).find(([text]) => text.startsWith('━'))?.[1]).toBe('')
    await pane.unmount()

    for (const [room, lines] of [[30, 60], [80, 1]] as const) {
      drawn.room = room
      drawn.lines = lines
      const closer = await mount($)

      expect((await runsOf(closer, 'seat:s50')).at(-1)).toEqual([' 50%', 'claude'])
      expect((await runsOf(closer, 'seat:s140')).at(-1)).toEqual(['140%', '#5f87af'])
      expect((await runsOf(closer, 'seat:new')).at(-1)?.map(text => text.trim())).toEqual(['7%', ''])
      await closer.unmount()
    }
  })
})

describe('Team: closer, the more seats there are', () => {
  test('six seats: the seats at rest go into columns first, then the task of those at work leaves, then the buttons of those that need the boss', async ($, on) => {
    const drawn = listAlone(on, viewOf({ rows: [BOSS, ORDERS, PAYMENTS, SEARCH, seat({ name: 'reviews', contextPercent: 8, warmth: 'cold' }), seat({ name: 'emails' })] }))
    const pictures: Record<string, string[]> = {
      roomy: ['▌ payments                            ━━───  44%', '▌ Limit reached, $5.02 of $5.00', '▌ [ Raise to $10 ] [ Open ]', '', '● orders    Edit src/checkout.ts      ━━───  31%', '  W-3 Add discount codes to checkout  up to date', '', '◌ manager   idle               $2.31  ━────   9%', '◌ search    idle · 2 behind    $0.11  ━━━──  62%', '◌ reviews   idle               $0.00  ━────   8%', '◌ emails    idle               $0.00', '', 'Hire: folder'],
      columns: ['▌ payments                            ━━───  44%', '▌ Limit reached, $5.02 of $5.00', '▌ [ Raise to $10 ] [ Open ]', '', '● orders    Edit src/checkout.ts      ━━───  31%', '  W-3 Add discount codes to checkout  up to date', '', '◌ manager   9%  ◌ reviews   8%', '◌ search   62%  ◌ emails', '', 'Hire: folder'],
      noTask: ['▌ payments                            ━━───  44%', '▌ Limit reached, $5.02 of $5.00', '▌ [ Raise to $10 ] [ Open ]', '', '● orders    Edit src/checkout.ts      ━━───  31%', '', '◌ manager   9%  ◌ reviews   8%', '◌ search   62%  ◌ emails', '', 'Hire: folder'],
      tight: ['▌ payments  Limit reached, $5.02 of $5.00    44%', '', '● orders    Edit src/checkout.ts      ━━───  31%', '', '◌ manager   9%  ◌ reviews   8%', '◌ search   62%  ◌ emails', '', 'Hire: folder'],
    }

    for (const [lines, name] of [[60, 'roomy'], [13, 'roomy'], [12, 'columns'], [11, 'columns'], [10, 'noTask'], [9, 'tight'], [8, 'tight'], [3, 'tight']] as const) {
      drawn.lines = lines
      const pane = await mount($)

      expect(await linesOf(pane, 48)).toEqual(pictures[name] ?? [])
      expect(drawn.least).toBe(8)
      await pane.unmount()
    }
  })

  test('1, 6, 12 and 46 seats in 10 to 60 lines, in every width: the list never takes more lines than it was given or than the least it said, every seat stands in it once, and it is as roomy as fits', SLOW, async ($, on) => {
    const els = await elements($, on)

    for (const count of [1, 6, 12, 46]) {
      const view = crewOf(count)
      const names = view.rows.map(row => `Button seat:${row.name}`).sort()

      for (const viewOnly of [false, true]) {
        for (const room of viewOnly ? [48] : [12, 30, 42, 48, 80]) {
          let last = 0

          for (let lines = 10; lines <= 60; lines += 5) {
            const { root, all, least } = listWith(els, view, room, lines, viewOnly)

            expect(all.length).toBeLessThanOrEqual(Math.max(lines, least))
            // More lines never make it closer.
            expect(all.length).toBeGreaterThanOrEqual(last)
            last = all.length
            expect(keysIn(root).filter(key => key.startsWith('Button seat:')).sort()).toEqual(names)
            expect(all.filter(line => line.includes('!!'))).toEqual([])
          }
        }
      }
    }
  })

  test('46 seats and one of them open stand in one screen of 45 lines, 48 columns, with room for the details', async ($, on) => {
    stand(on, crewOf(46), { seat: 'seat-7' })
    const pane = await mount($, 48, 45)
    const all = await screen(pane, 48)
    const rule = all.findIndex(line => line.startsWith('───'))

    expect(rule).toBeGreaterThan(0)
    expect(45 - rule - 1).toBeGreaterThanOrEqual(8)
    expect(all[rule + 1]).toContain('seat-7 ×')
    for (let n = 1; n < 46; n += 1) expect(all.slice(0, rule).some(line => new RegExp(`seat-${n}\\b`).test(line))).toBe(true)
    await pane.unmount()
  })

  test('no row moves when one opens: the same list whichever seat is open, but for the ground of that row', SLOW, async ($, on) => {
    const els = await elements($, on)

    for (const [count, columns, rows] of [[1, 48, 40], [6, 48, 40], [6, 48, 24], [12, 48, 40], [12, 100, 30], [46, 48, 45], [46, 100, 45]] as const) {
      const view = crewOf(count)
      const drawn = (name: string): Node => rootOf(drawPane(els, view, at({ seat: name }), IDLE, columns, rows))
      const before = listIn(drawn(''), columns)

      expect(before.length).toBeGreaterThan(2)

      for (const { name } of view.rows) {
        const root = drawn(name)
        const grounds = walk(root).filter(one => one.type === 'Button' && one.children.some(child => typeof child !== 'string' && child.props.backgroundColor !== undefined))

        expect(listIn(root, columns)).toEqual(before)
        expect(grounds.map(one => one.key)).toEqual([`seat:${name}:open`])
      }
    }
  })

  test('in a pane too low for both the details stand right under the open row, under its buttons, or under all columns', async ($, on) => {
    const stage = stand(on, crewOf(12), { seat: 'seat-3' })
    const pane = await mount($, 48, 14)
    const order = async (): Promise<string[]> => (await keys(pane)).filter(key => /seat:|card-open|hire/.test(key))

    let all = await order()

    expect(all.slice(0, 2)).toEqual(['Button seat:seat-3:open', 'Button title:seat:seat-3'])

    // One more line: the row that needs the boss has its buttons, and the details come after them.
    await pane.unmount()
    const taller = await mount($, 48, 16)

    all = (await keys(taller)).filter(key => /seat:|card-open|hire/.test(key))
    expect(all.slice(0, 3)).toEqual(['Button seat:seat-3:open', 'Button card-open:seat-3', 'Button title:seat:seat-3'])

    stage.ui = at({ seat: 'seat-5' })
    await taller.redraw()
    all = (await keys(taller)).filter(key => /seat:|hire/.test(key))
    expect(all.slice(-2)).toEqual(['Button title:seat:seat-5', 'Input hire'])
    await taller.unmount()
  })

  test('columns: filled downwards, as many as fit, a seat its sign, its name and its percentage', async ($, on) => {
    const drawn = listAlone(on, viewOf({ rows: Array.from({ length: 7 }, (_, n) => seat({ name: `s${n}`, contextPercent: n * 10, ...(n === 2 ? { phase: 'paused' as const } : {}) })) }))

    drawn.lines = 1

    for (const [room, wanted] of [
      [20, ['◌ s0   0%  ◌ s4  40%', '◌ s1  10%  ◌ s5  50%', '‖ s2  20%  ◌ s6  60%', '◌ s3  30%']],
      [31, ['◌ s0   0%  ◌ s3  30%  ◌ s6  60%', '◌ s1  10%  ◌ s4  40%', '‖ s2  20%  ◌ s5  50%']],
      // Four columns fit, and four rows of two fill them: none is left empty.
      [42, ['◌ s0   0%  ◌ s2  20%  ◌ s4  40%  ◌ s6  60%', '◌ s1  10%  ◌ s3  30%  ◌ s5  50%'].map(line => line.replace('◌ s2', '‖ s2'))],
      // Not even two: a line for each, as at rest.
      [19, ['◌ s0  idle       0%', '◌ s1  idle      10%', '‖ s2  paused    20%', '◌ s3  idle      30%', '◌ s4  idle      40%', '◌ s5  idle      50%', '◌ s6  idle      60%']],
    ] as const) {
      drawn.room = room
      const pane = await mount($)

      expect((await linesOf(pane, room)).slice(0, -2)).toEqual([...wanted])
      await pane.unmount()
    }
  })

  test('names of 1 to 24 characters: a name takes at most two fifths of a row; in the columns it is cut to 12 only where that gives a second column', SLOW, async ($, on) => {
    const els = await elements($, on)

    for (let length = 1; length <= 24; length += 1) {
      const other = nameOf(length).replace(/^a/, 'b')
      const view = viewOf({ rows: [seat({ name: nameOf(length), phase: 'working', note: 'Read' }), seat({ name: other, contextPercent: 45 }), seat({ name: 'c', contextPercent: 5 })] })

      for (const room of [12, 30, 42, 48, 60, 80]) {
        const most = Math.min(length, Math.floor(room * 0.4))
        const [sign, name, text] = runsIn(listWith(els, view, room, 60).root, `seat:${nameOf(length)}`)

        expect(sign?.[0]).toBe('● ')
        expect(name?.[0]).toBe(cutName(nameOf(length), most).padEnd(most + 2))
        expect(text?.[0]).toStartWith('Read')

        const closest = listWith(els, view, room, 1).all
        const across = (width: number): number => Math.floor((room + 2) / (2 + width + 5 + 2))
        const kept = across(length) >= 2 ? length : across(Math.min(12, length)) >= 2 ? 12 : 0

        // Two columns, or a line for each seat.
        if (kept > 0) expect(closest[2]).toBe(`◌ ${cutName(other, kept).padEnd(kept)}  45%  ◌ ${'c'.padEnd(kept)}   5%`)
        else expect(closest.slice(2, 4).map(line => line.slice(0, 3))).toEqual(['◌ b', '◌ c'])
      }
    }
  })
})

describe('Team: a pane that only looks on', () => {
  test('the rows open and close, and there is no button, no picker and no hire line', async ($, on) => {
    const stage = stand(on, viewOf({ ...CREW, halted: 'office closed' }))

    stage.viewOnly = true

    for (const surface of SURFACES) {
      stage.ui = at()
      stage.calls = []
      const pane = await mount($, 48, 60, surface)

      expect((await screen(pane, 48))[0]).toBe('office closed')
      expect(await keys(pane)).toEqual(['payments', 'orders', 'catalog', 'manager', 'search'].map(name => `Button seat:${name}`))
      expect((await screen(pane, 48)).slice(3)).toEqual(['▌ payments                            ━━───  44%', '▌ Limit reached, $5.02 of $5.00', '', '● orders    Edit src/checkout.ts      ━━───  31%', '  W-3 Add discount codes to checkout  up to date', '● catalog   Bash npm test             ━────  12%', '  W-3 List discount cod…  3 behind · core behind', '', '◌ manager   idle               $2.31  ━────   9%', '◌ search    idle · 2 behind    $0.11  ━━━──  62%'])
      await pane.press({ key: 'seat:search', ...BY })
      await pane.redraw()
      expect(await pane.find({ key: 'title:seat:search' })).toBeDefined()
      await pane.press({ key: 'title:seat:search', ...BY })
      await pane.redraw()
      expect(await pane.find({ key: 'title:seat:search' })).toBeUndefined()
      expect(stage.calls).toEqual(['pick search', 'pick search'])
      await pane.unmount()
    }
  })
})

describe('Team: a change to Crew that waits', () => {
  const waits = { text: 'change · a star behind the tab · waits for orders', until: ' · waits for orders' }

  test('is the last line of the list, with the button that has it not wait; no button where nobody is waited for, and none for who only looks on', async ($, on) => {
    const stage = stand(on, viewOf({ ...CREW, change: { ...waits, now: true } }))

    for (const surface of SURFACES) {
      stage.calls = []
      stage.viewOnly = false
      stage.view = viewOf({ ...CREW, change: { ...waits, now: true } })
      const pane = await mount($, 80, 60, surface)

      expect((await listOf(pane, 80)).slice(-3)).toEqual(['', 'Hire: folder', `${waits.text} [ Now ]`])
      await pane.press({ key: 'change:now', ...BY })
      expect(stage.calls).toEqual(['now'])

      stage.view = viewOf({ ...CREW, change: { ...waits, now: false } })
      await pane.redraw()
      expect((await listOf(pane, 80)).at(-1)).toBe(waits.text)

      stage.view = viewOf({ ...CREW, change: { ...waits, now: true } })
      stage.viewOnly = true
      await pane.redraw()
      expect((await screen(pane, 80)).slice(-2)).toEqual(['', waits.text])
      expect(await keys(pane)).not.toContain('Button change:now')
      await pane.unmount()
    }
  })

  test('where one line does not hold it, whom it waits for stands in the next: that is never cut away, and the list counts its lines', async ($, on) => {
    const drawn = listAlone(on, viewOf({ ...CREW, change: { ...waits, now: true } }))
    const many = { text: `change · a star behind the tab · waits for ${Array.from({ length: 12 }, (_, at) => `member-${at}`).join(', ')}`, until: ` · waits for ${Array.from({ length: 12 }, (_, at) => `member-${at}`).join(', ')}` }

    drawn.room = 49
    const pane = await mount($)
    const least = drawn.least

    expect((await linesOf(pane, 49)).slice(-2)).toEqual(['change · a star behind the tab', '  waits for orders [ Now ]'])

    // Nobody to press `Now` for: the line has all of the room, and here that is enough.
    drawn.view = viewOf({ ...CREW, change: { ...waits, now: false } })
    await pane.redraw()
    expect((await linesOf(pane, 49)).at(-1)).toBe(waits.text)
    expect(drawn.least).toBe(least - 1)

    // So many that not even two lines hold them.
    drawn.view = viewOf({ ...CREW, change: { ...many, now: true } })
    await pane.redraw()
    expect((await linesOf(pane, 49)).slice(-3)).toEqual(['change · a star behind the tab', '  waits for member-0, member-1, member-2,', '  member-3, member-4, member-5, member-6… [ Now ]'])
    expect(drawn.least).toBe(least + 1)

    drawn.view = CREW
    await pane.redraw()
    expect(drawn.least).toBe(least - 2)
    await pane.unmount()
  })
})

describe('Team: every line is within its room', () => {
  /** One seat of each phase with the same odd text wherever a text can stand. */
  const oddly = (text: string): View =>
    viewOf({
      change: { text: `change · ${text} · waits for orders`, until: ' · waits for orders', now: true },
      rows: [
        boss({ phase: 'needs you', note: text }),
        ...PHASES.map((phase, n) => seat({ name: nameOf(3 * n + 1), phase, note: text, task: text, head: onBranch(text), behind: far({ count: 1234 }), core: coreOf(), pending: n, contextPercent: 7 * n, warmth: 'cold', monthUsd: 1234.5, action: 'retry' })),
        seat({ name: 'at-limit', phase: 'needs you', note: text, monthUsd: 90, limitUsd: 5, contextPercent: 140 }),
      ],
    })

  test('every width, every level, whatever a text holds: no line is wider than the list, and the list has the lines it says it has', SLOW, async ($, on) => {
    const els = await elements($, on)

    for (const text of ODD) {
      const view = oddly(text)

      for (const room of WIDTHS.filter((_, n) => n % 6 === 0 || n > 45)) {
        for (const lines of [1, 24, 60]) {
          const { root, all, least } = listWith(els, view, room, lines)

          expect(all.filter(line => line.includes('!!') || wide(line) > room)).toEqual([])
          expect(shown(root)).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u202e]/)
          if (lines === 1) expect(all.length).toBe(least)
        }
      }
    }
  })

  test('the whole pane, drawn 40 wide where it was not measured and at least 12', async ($, on) => {
    stand(on, CREW, { seat: 'orders' })

    for (const [columns, width] of [[0, 40], [-3, 40], [45.7, 45], [5, 12]] as const) {
      const pane = await mount($, columns)

      expect((await treeOf(pane)).props.width).toBe(width)
      expect((await screen(pane, width)).filter(line => line.includes('!!') || wide(line) > width)).toEqual([])
      await pane.unmount()
    }
  })

  test('cells, not characters, are counted: a wide character takes two, and none is cut in half', () => {
    expect(widthOf('割引 ok ✅ 🚀')).toBe(13)
    expect(cutText('割引コード', 6)).toBe('割引…')
    expect(cutText('割引コード', 10)).toBe('割引コード')
    expect(cutStart('割引コード', 6)).toBe('…ード')
    expect(cutText('🚀🚀🚀', 4)).toBe('🚀…')
    expect(size(spread(12, [{ text: '割引コード' }], [{ text: ' 45%' }]))).toBe(12)
    expect(wrap('割引コード ab', 4)).toEqual(['割引', 'コー', 'ド', 'ab'])
    expect(wrap('割引', 1)).toEqual(['割', '引'])
  })
})

test('why a seat needs the boss stands in the warning colour, in its card and in one line', async ($, on) => {
  const drawn = listAlone(on, viewOf({ rows: [PAYMENTS] }))

  for (const lines of [60, 1]) {
    drawn.lines = lines
    const pane = await mount($)

    expect((await runsOf(pane, 'seat:payments')).find(([text]) => text.includes('Limit reached'))?.[1]).toBe('warning')
    await pane.unmount()
  }
})

test('a seat that is held and at its limit too has the button that raises it alone: `Retry` would be refused', async ($, on) => {
  const drawn = listAlone(on, viewOf({ rows: [seat({ ...PAYMENTS, action: 'retry' })] }))
  const pane = await mount($)

  expect(await keys(pane)).toEqual(['Button seat:payments', 'Button raise:payments', 'Button card-open:payments', 'Input hire'])
  expect(drawn.calls).toEqual([])
  await pane.unmount()
})

test('beside the details the list is as roomy as the whole height of the pane allows', async ($, on) => {
  stand(on, crewOf(12), { seat: 'seat-7' })
  // 8 seats at rest in a line each, 3 at work in two, one card, and what stands between and under them: 22 lines, and 2 for the tabs.
  const pane = await mount($, 100, 24)

  expect((await listOf(pane, 100)).filter(line => /^◌ .* idle /.test(line))).toHaveLength(8)
  await pane.unmount()
})
