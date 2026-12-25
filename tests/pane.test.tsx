import type { On } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { EFFORTS } from '../src/core/config'
import type { GearRow, HookRow, InstructionRow, PaneUi, Phase, RightsRow, SeatRow, View, WorkRow } from '../src/core/types'
import { COMPACT_ATS, drawPane, GEAR_PAGE, LIMITS, MODELS } from '../src/ui/pane'
import type { PaneActions } from '../src/ui/pane'
import { keptFirst, keptWith } from '../src/ui/rights'

const SURFACES = ['terminal', 'desktop'] as const
const WIDE = 80
const NARROW = 30
const SESSION = '0b7c1d4e-2f3a-4b5c-8d6e-7f8091a2b3c4'
// 07:05 on the machine's own clock: the Mail tab shows the boss's local time.
const AT = new Date(2026, 10, 10, 7, 5).getTime()

// The kit files an element under the plugin whose hook drew it. The pane is drawn by this file's own hook (the hooks
// module of the repo draws nothing yet), and a test's hooks are the plugin `test`.
const BY = { plugin: 'test' } as const

const PANE = {
  plugin: 'crew',
  component: 'Pane',
  requestId: 'crew-drawing',
  props: { title: 'Crew', isFocused: true, bodyColumns: WIDE, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

function seat(over: Partial<SeatRow> & { name: string }): SeatRow {
  return {
    kind: 'service',
    phase: 'idle',
    note: '',
    model: 'sonnet',
    effort: 'medium',
    pending: 0,
    paused: over.phase === 'paused',
    costUsd: 0,
    monthUsd: 0,
    limitUsd: null,
    contextTokens: 0,
    contextPercent: null,
    contextBase: null,
    warmth: '',
    warmMin: null,
    nextUsd: null,
    task: '',
    last: '',
    files: null,
    branch: '',
    commit: '',
    names: [],
    head: null,
    behind: null,
    core: null,
    coreBase: null,
    work: '',
    sessionId: `id-${over.name}`,
    root: `/code/${over.name}`,
    owes: [],
    waits: [],
    action: 'pause',
    canOpen: true,
    compactAt: null,
    ...over,
  }
}

function work(over: Partial<WorkRow> & { id: string }): WorkRow {
  return { title: '', open: true, orders: 0, reported: 0, blocked: 0, messages: 0, budget: 80, paused: false, costUsd: 0, ...over }
}

function viewOf(over: Partial<View> = {}): View {
  return { product: 'shop', office: '/home/b/crew/shop', halted: '', script: '/home/b/crew/shop/.crew/open/{name}.command', rows: [], works: [], mail: [], rights: [], instructions: [], hooks: [], ...over }
}

const MANAGER = seat({
  name: 'manager',
  kind: 'manager',
  phase: 'needs you',
  note: '#or3 escalate from orders',
  model: '',
  effort: '',
  costUsd: 9.75,
  monthUsd: 2.5,
  contextTokens: 18_000,
  contextPercent: 9,
  contextBase: 200_000,
  warmth: 'warm',
  warmMin: 3,
  root: '/home/b/shop',
  owes: ['#or3 escalate from orders · W-1'],
  action: '',
  canOpen: false,
})

const ORDERS = seat({
  name: 'orders',
  phase: 'working',
  note: 'Edit src/checkout.ts',
  pending: 2,
  costUsd: 7,
  monthUsd: 0.42,
  contextTokens: 90_000,
  contextPercent: 45,
  contextBase: 200_000,
  // A run of it is in progress: warm, and no age to show.
  warmth: 'warm',
  task: 'W-1 Add one retry to checkout',
  last: 'partial: the retry is in, its test is not',
  files: 3,
  branch: 'crew/orders/W-1',
  commit: 'bff67ce',
  names: ['src/checkout.ts', 'src/retry.ts', 'tests/retry.test.ts'],
  work: 'W-1',
  sessionId: SESSION,
  root: '/home/b/code/orders',
  owes: ['#pa2 ask from payments · W-1', '#pa5 ask from payments · W-2'],
  waits: ['#or3 escalate to manager · W-1'],
  canOpen: false,
})

const PAYMENTS = seat({ name: 'payments', phase: 'paused', model: 'opus', effort: 'high', monthUsd: 1.1, action: 'resume' })
const NOTES = seat({ name: 'notes', kind: 'custom', model: 'haiku', effort: '', root: '/home/b/crew/shop/desks/notes' })

const CREW = viewOf({
  rows: [MANAGER, ORDERS, PAYMENTS, NOTES],
  works: [
    work({ id: 'W-1', title: 'checkout retries', orders: 3, reported: 2, blocked: 1, messages: 41, costUsd: 1.2 }),
    work({ id: 'W-2', title: 'refund flow', orders: 1, messages: 80, paused: true }),
    work({ id: 'W-10', title: 'old search', open: false, orders: 2, reported: 2, messages: 12, costUsd: 0.3 }),
  ],
  mail: [
    { id: 'm4', ts: AT, from: 'manager', to: 'orders', kind: 'order', work: 'W-1', first: 'Add one retry to checkout' },
    { id: 'pa2', ts: AT + 60_000, from: 'payments', to: 'orders', kind: 'ask', work: 'W-1', first: 'Which status do you send on a retry?' },
    { id: 'or7', ts: AT + 300_000, from: 'orders', to: 'manager', kind: 'report', work: 'W-1', first: 'done: retries once' },
  ],
})

type Stage = { view: View | undefined; ui: PaneUi; calls: string[]; viewOnly?: boolean; gear?: GearRow[] | null }

/**
 * Draws the pane from the bottom of the `ui.render` chain and records every action. The actions also do to `ui` what
 * the wiring does (a second pick of the same row closes its detail), so a `redraw()` shows the result of a press.
 */
function stand(on: On, view: View | undefined, at: Partial<PaneUi> = {}): Stage {
  const first = (name: string): PaneUi['kept'] => keptFirst(stage.view?.rights.find(one => one.name === name))
  const stage: Stage = { view, ui: { tab: 'team', seat: '', work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: keptFirst(view?.rights.find(one => one.name === at.member)), ...at }, calls: [] }
  const act: PaneActions = {
    tab: tab => {
      stage.calls.push(`tab ${tab}`)
      stage.ui = { ...stage.ui, tab }
    },
    pick: name => {
      stage.calls.push(`pick ${name}`)
      stage.ui = { ...stage.ui, seat: stage.ui.seat === name ? '' : name }
    },
    pickWork: id => {
      stage.calls.push(`pickWork ${id}`)
      stage.ui = { ...stage.ui, work: stage.ui.work === id ? '' : id }
    },
    pickInstruction: id => {
      stage.calls.push(`pickInstruction ${id}`)
      stage.ui = { ...stage.ui, instruction: stage.ui.instruction === id ? 0 : id, hook: 0 }
    },
    drop: id => void stage.calls.push(`drop ${id}`),
    pickHook: id => {
      stage.calls.push(`pickHook ${id}`)
      stage.ui = { ...stage.ui, hook: stage.ui.hook === id ? 0 : id, instruction: 0 }
    },
    dropHook: id => void stage.calls.push(`dropHook ${id}`),
    set: (name, key, value) => void stage.calls.push(`set ${name} ${key} ${value}`),
    run: name => void stage.calls.push(`run ${name}`),
    pause: (name, on) => void stage.calls.push(`pause ${name} ${on}`),
    halt: name => void stage.calls.push(`halt ${name}`),
    limit: (name, value) => void stage.calls.push(`limit ${name} ${value}`),
    open: name => void stage.calls.push(`open ${name}`),
    compact: name => void stage.calls.push(`compact ${name}`),
    clear: name => void stage.calls.push(`clear ${name}`),
    sync: name => void stage.calls.push(`sync ${name}`),
    noSync: name => void stage.calls.push(`noSync ${name}`),
    hire: path => void stage.calls.push(`hire ${JSON.stringify(path)}`),
    budget: (id, extra) => void stage.calls.push(`budget ${id} ${extra}`),
    close: id => void stage.calls.push(`close ${id}`),
    changeNow: () => void stage.calls.push('now'),
    pickRights: name => {
      stage.calls.push(`pickRights ${name}`)
      stage.ui = { ...stage.ui, member: stage.ui.member === name ? '' : name, list: '', page: 0, kept: first(name) }
    },
    showRights: name => {
      stage.calls.push(`showRights ${name}`)
      stage.ui = { ...stage.ui, tab: 'permissions', member: name, kept: first(name) }
    },
    pressRight: (name, word, listed) => {
      stage.calls.push(`pressRight ${name} ${word}${listed === true ? ' listed' : ''}`)

      const row = stage.view?.rights.find(one => one.name === name)

      if (row !== undefined && word.includes(':')) stage.ui = { ...stage.ui, kept: keptWith(stage.ui.kept, row, word, listed === true) }
    },
    pickGear: kind => {
      stage.calls.push(`pickGear ${kind}`)
      stage.ui = { ...stage.ui, list: stage.ui.list === kind ? '' : kind, page: 0, kept: first(stage.ui.member) }
    },
    pageGear: (step, last) => {
      stage.calls.push(`pageGear ${step} of ${last}`)
      stage.ui = { ...stage.ui, page: Math.min(stage.ui.page, last) + step }
    },
  }

  on('ui.render', { component: 'Pane' }, ($, e) => drawPane($.ui.resolve(e), stage.view, stage.ui, act, e.props.bodyColumns, stage.viewOnly === true, stage.gear ?? null))

  return stage
}

function mount($: Engine, surface: (typeof SURFACES)[number], columns: number = WIDE) {
  return $.ui.mount({ ...PANE, surface, props: { ...PANE.props, bodyColumns: columns } })
}

type Pane = Awaited<ReturnType<typeof mount>>

/** A row as its fields read, without the padding that sets them in columns. */
function flat(text: string | undefined): string {
  return (text ?? '').replace(/ +/g, ' ').trim()
}

/** What the button with this key shows; a row by the key it has while it is closed, open or not. */
async function textOf(pane: Pane, key: string): Promise<string> {
  return (await pane.find({ key }))?.text ?? (await pane.find({ key: `${key}:open` }))?.text ?? `(nothing keyed ${key})`
}

type Drawn = { type: string; key: string; props: Record<string, unknown>; text: string; under: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** What a node shows: its strings, and those of the elements inside it, in document order. */
function shown(node: unknown): string {
  if (typeof node === 'string') return node

  return isRecord(node) && Array.isArray(node.children) ? node.children.map(shown).join('') : ''
}

/**
 * Every element of a drawn tree in document order, each with its parent's tag and its text: a Text's is all it shows
 * (a word in a colour of its own is a Text inside the line's Text), any other element's its own string children.
 */
function walk(node: unknown, under = ''): Drawn[] {
  if (!isRecord(node) || typeof node.type !== 'string') return []

  const props = isRecord(node.props) ? node.props : {}
  const children: unknown[] = Array.isArray(node.children) ? node.children : []
  const type = node.type
  const text = type === 'Text' ? shown(node) : children.filter(child => typeof child === 'string').join('')

  return [{ type, key: typeof props.key === 'string' ? props.key : '', props, text, under }, ...children.flatMap(child => walk(child, type))]
}

/** A line of text that stands by itself: not a part of a Button's label, not a coloured word inside a line. */
function alone(one: Drawn): boolean {
  return one.type === 'Text' && one.under !== 'Button' && one.under !== 'Text'
}

/** The lines of text that stand by themselves, top to bottom. */
async function lines(pane: Pane): Promise<string[]> {
  return walk(await pane.drawn())
    .filter(alone)
    .map(one => one.text)
}

/** The runs a seat's row is drawn in, left to right, each with its colour ('' = none). */
async function runsOf(pane: Pane, name: string): Promise<[string, string][]> {
  const row = await pane.find({ key: `seat:${name}` })

  return walk(row)
    .filter(one => one.type === 'Text')
    .map(one => [one.text, typeof one.props.color === 'string' ? one.props.color : ''])
}

/** The coloured words inside the lines that stand by themselves, top to bottom, each with its colour. */
async function coloured(pane: Pane): Promise<[string, unknown][]> {
  return walk(await pane.drawn())
    .filter(one => one.type === 'Text' && one.under === 'Text')
    .map(one => [one.text, one.props.color])
}

/** Every control drawn, top to bottom, as `<tag> <key>`. */
async function keys(pane: Pane): Promise<string[]> {
  return walk(await pane.drawn())
    .filter(one => one.type === 'Button' || one.type === 'Select' || one.type === 'Input')
    .map(one => `${one.type} ${one.key}`)
}

const TAB_KEYS = ['Button tab:team', 'Button tab:work', 'Button tab:mail', 'Button tab:permissions', 'Button tab:harness']

describe('no crew, or an office that is not working', () => {
  test('`view` undefined: one line, `no crew in this session`', async ($, on) => {
    stand(on, undefined)

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await lines(pane)).toEqual(['no crew in this session'])
      expect(await keys(pane)).toEqual([])
      await pane.unmount()
    }
  })

  test('halted: one line with the reason and nothing else (PROTOCOL 2: the pane names the file)', async ($, on) => {
    const stage = stand(on, viewOf({ ...CREW, halted: '/home/b/crew/shop/crew.json cannot be read' }), { seat: 'orders' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await lines(pane)).toEqual(['/home/b/crew/shop/crew.json cannot be read'])
      expect(await keys(pane)).toEqual([])
      await pane.unmount()
    }

    // A reason of several lines or wider than the pane is still one line within it.
    stage.view = viewOf({ halted: `the office is running in another terminal\n${'x'.repeat(200)}` })
    const narrow = await mount($, 'terminal', NARROW)
    const [only = '', ...more] = await lines(narrow)

    expect(more).toEqual([])
    expect(only.length).toBeLessThanOrEqual(NARROW)
    expect(only).toStartWith('the office is running in')
    await narrow.unmount()
  })
})

describe('tabs', () => {
  test('team, work, mail, permissions and harness are keyed `tab:<name>` and a press asks for that tab', async ($, on) => {
    const stage = stand(on, CREW)

    for (const surface of SURFACES) {
      stage.ui = { tab: 'team', seat: '', work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] }
      stage.calls = []
      const pane = await mount($, surface)

      expect((await keys(pane)).slice(0, 5)).toEqual(TAB_KEYS)
      expect(await textOf(pane, 'tab:team')).toBe('team')
      expect(await textOf(pane, 'tab:work')).toBe('work')
      expect(await textOf(pane, 'tab:mail')).toBe('mail')
      // Team is drawn: its rows are there, the other tabs' are not.
      expect(await pane.find({ key: 'seat:orders' })).toBeDefined()
      expect(await pane.find({ key: 'work:W-1' })).toBeUndefined()

      await pane.press({ key: 'tab:work', ...BY })
      await pane.redraw()
      expect(await pane.find({ key: 'work:W-1' })).toBeDefined()
      expect(await pane.find({ key: 'seat:orders' })).toBeUndefined()
      expect(await pane.find({ key: 'hire' })).toBeUndefined()

      await pane.press({ key: 'tab:mail', ...BY })
      await pane.redraw()
      expect(await pane.find({ key: 'work:W-1' })).toBeUndefined()
      expect(await pane.find({ type: 'Text', text: /orders → manager report/ })).toBeDefined()

      await pane.press({ key: 'tab:team', ...BY })
      await pane.redraw()
      expect(await pane.find({ key: 'seat:orders' })).toBeDefined()
      expect(stage.calls).toEqual(['tab work', 'tab mail', 'tab team'])
      await pane.unmount()
    }
  })

  test('the tab in view is the one drawn strong', async ($, on) => {
    stand(on, CREW, { tab: 'work' })
    const pane = await mount($, 'terminal')

    expect((await pane.find({ key: 'tab:work' }))?.props.dimColor).toBe(false)
    expect((await pane.find({ key: 'tab:team' }))?.props.dimColor).toBe(true)
    expect((await pane.find({ key: 'tab:mail' }))?.props.dimColor).toBe(true)
    await pane.unmount()
  })
})

describe('Team tab (PROTOCOL 10 Pane)', () => {
  test('one row per seat: glyph, name, phase, note, model·effort, pending when > 0, the month’s spend, `warm` or `cold`, and the bar and the percentage when known (design E14, G2, G3)', async ($, on) => {
    stand(on, CREW)

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect((await keys(pane)).slice(TAB_KEYS.length)).toEqual(['Button seat:manager', 'Button seat:orders', 'Button seat:payments', 'Button seat:notes', 'Input hire'])
      // The manager's row has no model and shows its own spend, its word, its bar and its percentage.
      expect(flat(await textOf(pane, 'seat:manager'))).toBe('! manager needs you #or3 escalate from orders $2.50 warm █░░░░░░░ 9%')
      // The spend is the month's (0.42), not everything the seat ever cost (7). At 80 columns its model and effort
      // have given way to the note and the five figures behind them.
      expect(flat(await textOf(pane, 'seat:orders'))).toBe('● orders working Edit src/checkout.ts 2 pending $0.42 warm ███░░░░░ 45%')
      // A seat that never ran has no window, so no bar and no percentage, and no word.
      expect(flat(await textOf(pane, 'seat:payments'))).toBe('‖ payments paused opus·high $1.10')
      expect(flat(await textOf(pane, 'seat:notes'))).toBe('◌ notes idle haiku $0.00')
      // Nothing but the rows: no heading, no hint.
      expect(await lines(pane)).toEqual([])
      await pane.unmount()

      // Wide enough for all six: model·effort, pending, the spend, the word, the bar, the percentage, in that order.
      const wide = await mount($, surface, 100)

      expect(flat(await textOf(wide, 'seat:orders'))).toBe('● orders working Edit src/checkout.ts sonnet·medium 2 pending $0.42 warm ███░░░░░ 45%')
      await wide.unmount()
    }
  })

  test('a row too narrow for its figures gives up, first to last: model·effort, pending, the spend, the word, the bar, the percentage (G3)', async ($, on) => {
    stand(on, viewOf({ rows: [ORDERS] }))

    // 46 columns is the docked pane of a 120-column terminal: the word, the bar and the percentage are still there,
    // and the month's spend is in the open row.
    const kept: [number, string, string[]][] = [
      [100, '  sonnet·medium  2 pending  $0.42  warm  ███░░░░░  45%', []],
      [80, '  2 pending  $0.42  warm  ███░░░░░  45%', ['sonnet']],
      [64, '  $0.42  warm  ███░░░░░  45%', ['sonnet', 'pending']],
      [56, '  $0.42  warm  ██░░░  45%', ['sonnet', 'pending']],
      [46, '  warm  ██░░░  45%', ['sonnet', 'pending', '$']],
      [40, '  ██░░░  45%', ['sonnet', 'pending', '$', 'warm']],
      [34, '  45%', ['sonnet', 'pending', '$', 'warm', '█', '░']],
    ]

    for (const [columns, end, gone] of kept) {
      const pane = await mount($, 'terminal', columns)
      const row = await textOf(pane, 'seat:orders')

      expect(row.length).toBeLessThanOrEqual(columns)
      expect(row).toEndWith(end)
      for (const text of gone) expect(row).not.toContain(text)
      await pane.unmount()
    }
  })

  test('every phase has its glyph, with the phase word beside it', async ($, on) => {
    const glyphs: Record<Phase, string> = {
      idle: '◌',
      working: '●',
      queued: '○',
      waiting: '~',
      'needs you': '!',
      paused: '‖',
      elsewhere: '»',
      retrying: '×',
    }
    const phases = Object.keys(glyphs) as Phase[]

    stand(on, viewOf({ rows: phases.map((phase, at) => seat({ name: `s${at}`, phase })) }))
    const pane = await mount($, 'terminal')

    for (const [at, phase] of phases.entries()) {
      expect(flat(await textOf(pane, `seat:s${at}`))).toStartWith(`${glyphs[phase]} s${at} ${phase} `)
    }

    // Eight phases, eight different marks, each one cell.
    expect(new Set(Object.values(glyphs)).size).toBe(phases.length)
    expect(Object.values(glyphs).every(mark => mark.length === 1)).toBe(true)
    await pane.unmount()
  })

  test('from 48 columns the rows read as columns and the figures sit flush right', async ($, on) => {
    stand(on, CREW)
    const pane = await mount($, 'terminal')
    const rows = await Promise.all(['manager', 'orders', 'payments', 'notes'].map(name => textOf(pane, `seat:${name}`)))

    expect(rows.map(row => row.length)).toEqual([WIDE, WIDE, WIDE, WIDE])
    expect(rows[0]).toStartWith('! manager  needs you #or3 escalate from orders ')
    // The percentages stand flush right under each other, so the bars do too.
    expect(rows[0]).toEndWith('  $2.50  warm  █░░░░░░░   9%')
    expect(rows[1]).toStartWith('● orders   working   Edit src/checkout.ts ')
    expect(rows[1]).toEndWith('  2 pending  $0.42  warm  ███░░░░░  45%')
    expect(rows[2]).toStartWith('‖ payments paused ')
    expect(rows[2]).toEndWith(' opus·high  $1.10')
    expect(rows[3]).toStartWith('◌ notes    idle ')
    await pane.unmount()
  })

  test('a note of several lines shows its first; a note wider than the row is cut, the figures stay', async ($, on) => {
    stand(on, viewOf({ rows: [seat({ name: 'orders', phase: 'retrying', note: `exit 1: ${'boom '.repeat(30)}\nsecond line`, monthUsd: 3 })] }))
    const pane = await mount($, 'terminal')
    const row = await textOf(pane, 'seat:orders')

    expect(row.length).toBe(WIDE)
    expect(row).toStartWith('× orders retrying exit 1: boom boom')
    expect(row).toContain(' …  ')
    expect(row).not.toContain('second line')
    expect(row).toEndWith('  $3.00')
    await pane.unmount()
  })

  test('a press on a row toggles its detail under it: the pickers, the buttons (design E15)', async ($, on) => {
    const stage = stand(on, CREW)

    for (const surface of SURFACES) {
      stage.ui = { tab: 'team', seat: '', work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] }
      stage.calls = []
      const pane = await mount($, surface)

      expect(await pane.find({ key: 'stop:orders' })).toBeUndefined()

      await pane.press({ key: 'seat:orders', ...BY })
      await pane.redraw()
      const open = await keys(pane)

      // The detail sits between its own row and the next seat's, in the order the keyboard walks it.
      expect(open.slice(open.indexOf('Button seat:orders:open'), open.indexOf('Button seat:payments'))).toEqual([
        'Button seat:orders:open',
        'Select model:orders',
        'Select effort:orders',
        'Select compactat:orders',
        'Select limit:orders',
        'Button open:orders',
        'Button state:orders',
        'Button stop:orders',
        'Button compact:orders',
        'Button clear:orders',
      ])

      // Another row: the detail moves there.
      await pane.press({ key: 'seat:payments', ...BY })
      await pane.redraw()
      expect(await pane.find({ key: 'stop:orders' })).toBeUndefined()
      expect(await pane.find({ key: 'stop:payments' })).toBeDefined()

      // The same row again: closed.
      await pane.press({ key: 'seat:payments:open', ...BY })
      await pane.redraw()
      expect(await pane.find({ key: 'stop:payments' })).toBeUndefined()
      expect(stage.calls).toEqual(['pick orders', 'pick payments', 'pick payments'])
      await pane.unmount()
    }
  })

  test('the pickers hold MODELS, the efforts plus default, the compact-at values and the limits, and a pick sets it', async ($, on) => {
    const stage = stand(on, CREW, { seat: 'orders' })

    expect(MODELS).toEqual(['default', 'haiku', 'sonnet', 'opus', 'fable'])
    expect(COMPACT_ATS).toEqual(['default', '20%', '40%', '60%', '80%'])
    expect(LIMITS).toEqual(['default', 'none', '$1', '$2', '$5', '$10', '$20', '$50', '$100'])

    for (const surface of SURFACES) {
      stage.calls = []
      const pane = await mount($, surface)
      const model = await pane.find({ key: 'model:orders' })
      const effort = await pane.find({ key: 'effort:orders' })
      const compactAt = await pane.find({ key: 'compactat:orders' })
      const limit = await pane.find({ key: 'limit:orders' })

      expect(model?.type).toBe('Select')
      expect(model?.props.label).toBe('model')
      expect(model?.props.value).toBe('sonnet')
      expect(model?.props.options).toEqual(MODELS.map(value => ({ value })))
      expect(effort?.type).toBe('Select')
      expect(effort?.props.label).toBe('effort')
      expect(effort?.props.value).toBe('medium')
      expect(effort?.props.options).toEqual(['default', ...EFFORTS].map(value => ({ value })))
      expect(compactAt?.type).toBe('Select')
      expect(compactAt?.props.label).toBe('compact at')
      expect(compactAt?.props.value).toBe('default')
      expect(compactAt?.props.options).toEqual(COMPACT_ATS.map(value => ({ value })))
      expect(limit?.type).toBe('Select')
      expect(limit?.props.label).toBe('limit')
      expect(limit?.props.value).toBe('none')
      expect(limit?.props.options).toEqual(LIMITS.map(value => ({ value })))

      for (const value of MODELS) await pane.select({ key: 'model:orders', value, ...BY })
      for (const value of ['default', ...EFFORTS]) await pane.select({ key: 'effort:orders', value, ...BY })
      for (const value of COMPACT_ATS) await pane.select({ key: 'compactat:orders', value, ...BY })
      for (const value of LIMITS) await pane.select({ key: 'limit:orders', value, ...BY })

      expect(stage.calls).toEqual([
        ...MODELS.map(value => `set orders model ${value}`),
        ...['default', ...EFFORTS].map(value => `set orders effort ${value}`),
        ...COMPACT_ATS.map(value => `set orders compactat ${value}`),
        ...LIMITS.map(value => `limit orders ${value}`),
      ])
      await pane.unmount()
    }
  })

  test('a setting left to its default shows `default`; a model outside MODELS joins the options', async ($, on) => {
    stand(on, viewOf({ rows: [seat({ name: 'orders', model: 'claude-opus-4-8', effort: '' })] }), { seat: 'orders' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect((await pane.find({ key: 'model:orders' }))?.props.value).toBe('claude-opus-4-8')
      expect((await pane.find({ key: 'model:orders' }))?.props.options).toEqual([...MODELS, 'claude-opus-4-8'].map(value => ({ value })))
      expect((await pane.find({ key: 'effort:orders' }))?.props.value).toBe('default')
      expect(flat(await textOf(pane, 'seat:orders'))).toBe('◌ orders idle claude-opus-4-8 $0.00')
      await pane.unmount()
    }
  })

  test('compact at and limit show the set value: one of the listed ones as it is listed, any other joins the options', async ($, on) => {
    const stage = stand(on, viewOf({ rows: [seat({ name: 'orders', compactAt: 40, limitUsd: 5 })] }), { seat: 'orders' })
    const pane = await mount($, 'terminal')
    const shown = async (key: string): Promise<{ value: unknown; options: unknown }> => {
      const found = await pane.find({ key })

      return { value: found?.props.value, options: found?.props.options }
    }

    expect(await shown('compactat:orders')).toEqual({ value: '40%', options: COMPACT_ATS.map(value => ({ value })) })
    expect(await shown('limit:orders')).toEqual({ value: '$5', options: LIMITS.map(value => ({ value })) })

    stage.view = viewOf({ rows: [seat({ name: 'orders', compactAt: 35, limitUsd: 12.5 })] })
    await pane.redraw()
    expect(await shown('compactat:orders')).toEqual({ value: '35%', options: [...COMPACT_ATS, '35%'].map(value => ({ value })) })
    expect(await shown('limit:orders')).toEqual({ value: '$12.50', options: [...LIMITS, '$12.50'].map(value => ({ value })) })

    // A large limit is written as the office reads it back (`/crew limit orders $1500`), never shortened.
    stage.view = viewOf({ rows: [seat({ name: 'orders', limitUsd: 1500 })] })
    await pane.redraw()
    expect((await shown('limit:orders')).value).toBe('$1500')
    await pane.unmount()
  })

  test('open, the state button, stop, compact and clear: each calls its action for that seat', async ($, on) => {
    const stage = stand(on, CREW, { seat: 'notes' })

    for (const surface of SURFACES) {
      stage.calls = []
      const pane = await mount($, surface)

      expect(await textOf(pane, 'open:notes')).toBe('open')
      expect(await textOf(pane, 'state:notes')).toBe('pause')
      expect(await textOf(pane, 'stop:notes')).toBe('stop')
      expect(await textOf(pane, 'compact:notes')).toBe('compact')
      expect(await textOf(pane, 'clear:notes')).toBe('clear')
      // No third state button: `run` is a command.
      expect(await pane.find({ key: 'run:notes' })).toBeUndefined()
      expect((await keys(pane)).filter(key => key.startsWith('Button ') && key.endsWith(':notes'))).toEqual(['Button open:notes', 'Button state:notes', 'Button stop:notes', 'Button compact:notes', 'Button clear:notes'])

      for (const key of ['open', 'state', 'stop', 'compact', 'clear']) await pane.press({ key: `${key}:notes`, ...BY })

      expect(stage.calls).toEqual(['open notes', 'pause notes true', 'halt notes', 'compact notes', 'clear notes'])
      await pane.unmount()
    }
  })

  test('the state button reads the row’s action: `resume` and `retry` run the seat, `pause` holds it, none draws no button (design E13)', async ($, on) => {
    const stage = stand(on, CREW, { seat: 'payments' })
    const withAction = (action: SeatRow['action']): View => ({ ...CREW, rows: CREW.rows.map(row => (row.name === 'payments' ? { ...row, action } : row)) })

    for (const surface of SURFACES) {
      stage.calls = []
      stage.view = CREW
      const pane = await mount($, surface)

      expect(await textOf(pane, 'state:payments')).toBe('resume')
      await pane.press({ key: 'state:payments', ...BY })

      stage.view = withAction('retry')
      await pane.redraw()
      expect(await textOf(pane, 'state:payments')).toBe('retry')
      await pane.press({ key: 'state:payments', ...BY })

      stage.view = withAction('pause')
      await pane.redraw()
      expect(await textOf(pane, 'state:payments')).toBe('pause')
      await pane.press({ key: 'state:payments', ...BY })
      expect(stage.calls).toEqual(['run payments', 'run payments', 'pause payments true'])

      // At its limit: the limit picker beside it is the way out.
      stage.view = withAction('')
      await pane.redraw()
      expect(await pane.find({ key: 'state:payments' })).toBeUndefined()
      expect(await pane.find({ key: 'stop:payments' })).toBeDefined()
      await pane.unmount()
    }
  })

  test('`open` is dim for a row that cannot be opened now, and never gone: `stop` does not move to where `resume` was pressed', async ($, on) => {
    const stage = stand(on, viewOf({ rows: [seat({ name: 'orders', canOpen: true })] }), { seat: 'orders' })
    const pane = await mount($, 'terminal')

    const buttons = await keys(pane)

    expect((await pane.find({ key: 'open:orders' }))?.props.dimColor).toBe(false)

    stage.view = viewOf({ rows: [seat({ name: 'orders', canOpen: false, action: 'resume' })] })
    await pane.redraw()
    expect((await pane.find({ key: 'open:orders' }))?.props.dimColor).toBe(true)
    expect(await keys(pane)).toEqual(buttons)
    // The office says why not.
    await pane.press({ key: 'open:orders', ...BY })
    expect(stage.calls).toEqual(['open orders'])
    await pane.unmount()
  })

  test('the detail lists what the seat last did and what it holds (G6), what it owes and waits on, its folder and the path of its window script; no say box, no answer, no resume command', async ($, on) => {
    stand(on, CREW, { seat: 'orders' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await lines(pane)).toEqual([
        'task     W-1 Add one retry to checkout',
        'last     partial: the retry is in, its test is not',
        'changed  3 files · crew/orders/W-1 · bff67ce',
        '         src/checkout.ts  src/retry.ts  tests/retry.test.ts',
        'context  ███░░░░░  45% of 200k · warm',
        'spent    $0.42 this month · $7.00 in all',
        'owes     #pa2 ask from payments · W-1',
        '         #pa5 ask from payments · W-2',
        'waits    #or3 escalate to manager · W-1',
        '/home/b/code/orders',
        '/home/b/crew/shop/.crew/open/orders.command',
      ])
      expect(await pane.find({ key: 'say:orders' })).toBeUndefined()
      await pane.unmount()
    }
  })

  test('the folder and the script are drawn dim; no open items: no line for them; no script known: the folder alone', async ($, on) => {
    const stage = stand(on, viewOf({ rows: [seat({ name: 'orders' })] }), { seat: 'orders' })
    const pane = await mount($, 'terminal')
    const texts = async (): Promise<Drawn[]> => walk(await pane.drawn()).filter(alone)

    // A seat that never ran: nothing it did, no context known; what it spent is a line all the same.
    expect((await texts()).map(one => [one.text, one.props.dimColor === true])).toEqual([
      ['spent    $0.00 this month · $0.00 in all', false],
      ['/code/orders', true],
      ['/home/b/crew/shop/.crew/open/orders.command', true],
    ])

    // The kind of machine is not known (yet): no path to show.
    stage.view = viewOf({ script: '', rows: [seat({ name: 'orders' })] })
    await pane.redraw()
    expect(await lines(pane)).toEqual(['spent    $0.00 this month · $0.00 in all', '/code/orders'])
    expect(await pane.find({ key: 'stop:orders' })).toBeDefined()
    await pane.unmount()
  })

  test("the manager's open row: compact at and limit, one button `compact`, `context` and `spent` only (G6), then its open items or `nothing open` (design E15)", async ($, on) => {
    const stage = stand(on, CREW, { seat: 'manager' })

    for (const surface of SURFACES) {
      stage.view = CREW
      stage.calls = []
      const pane = await mount($, surface)

      expect(await lines(pane)).toEqual(['context  █░░░░░░░  9% of 200k · warm 3m', 'spent    $2.50 this month · $9.75 in all', 'owes     #or3 escalate from orders · W-1'])
      // No model of its own, nothing to open, pause, stop or clear: it is the boss's own session.
      expect((await keys(pane)).filter(key => key.endsWith(':manager'))).toEqual(['Select compactat:manager', 'Select limit:manager', 'Button compact:manager'])
      expect((await pane.find({ key: 'compactat:manager' }))?.props).toMatchObject({ label: 'compact at', value: 'default', options: COMPACT_ATS.map(value => ({ value })) })
      expect((await pane.find({ key: 'limit:manager' }))?.props).toMatchObject({ label: 'limit', value: 'none', options: LIMITS.map(value => ({ value })) })
      expect(await textOf(pane, 'compact:manager')).toBe('compact')

      await pane.select({ key: 'compactat:manager', value: '60%', ...BY })
      await pane.select({ key: 'limit:manager', value: '$20', ...BY })
      await pane.press({ key: 'compact:manager', ...BY })
      expect(stage.calls).toEqual(['set manager compactat 60%', 'limit manager $20', 'compact manager'])

      // Nothing open: one short line under the controls.
      stage.view = viewOf({ rows: [seat({ name: 'manager', kind: 'manager', model: '', effort: '', action: '', canOpen: false, compactAt: 60, limitUsd: 20 })] })
      await pane.redraw()
      expect(await lines(pane)).toEqual(['spent    $0.00 this month · $0.00 in all', 'nothing open'])
      expect((await pane.find({ key: 'compactat:manager' }))?.props.value).toBe('60%')
      expect((await pane.find({ key: 'limit:manager' }))?.props.value).toBe('$20')
      // A row that says nothing of the questions draws no switch.
      expect(await pane.find({ key: 'ask:manager' })).toBeUndefined()
      await pane.unmount()
    }
  })

  test("whether the manager's commands ask first is a switch of its open row, on or off as it stands, and of no member's", async ($, on) => {
    const stage = stand(on, CREW, { seat: 'manager' })

    for (const surface of SURFACES) {
      for (const [asks, value] of [[true, 'on'], [false, 'off']] as const) {
        stage.calls = []
        stage.view = viewOf({ rows: [seat({ name: 'manager', kind: 'manager', model: '', effort: '', action: '', canOpen: false, asks }), seat({ name: 'orders' })] })
        const pane = await mount($, surface)

        expect((await pane.find({ key: 'ask:manager' }))?.props).toMatchObject({ label: 'ask', value, options: [{ value: 'on' }, { value: 'off' }] })
        await pane.select({ key: 'ask:manager', value: asks ? 'off' : 'on', ...BY })
        expect(stage.calls).toEqual([`set manager ask ${asks ? 'off' : 'on'}`])
        expect((await keys(pane)).filter(key => key.includes('ask:'))).toEqual(['Select ask:manager'])
        await pane.unmount()
      }
    }
  })

  test('the hire box sits at the bottom of the tab and hires the path typed', async ($, on) => {
    const stage = stand(on, CREW, { seat: 'notes' })

    for (const surface of SURFACES) {
      stage.calls = []
      const pane = await mount($, surface)
      const all = walk(await pane.drawn())
      const box = await pane.find({ key: 'hire' })

      // The last thing drawn, under the last seat's open detail.
      expect(all[all.length - 1]?.key).toBe('hire')
      expect(box?.type).toBe('Input')
      expect(box?.props.label).toBe('hire')
      expect(box?.props.submitLabel).toBe('hire')
      expect(box?.props.value).toBeUndefined()

      await pane.input({ key: 'hire', text: ' ~/code/search ', ...BY })
      await pane.input({ key: 'hire', text: 'C:\\code\\my shop', ...BY })
      await pane.input({ key: 'hire', text: '   ', ...BY })
      await pane.input({ key: 'hire', text: '/tmp/x', kind: 'change', ...BY })
      expect(stage.calls).toEqual(['hire "~/code/search"', 'hire "C:\\\\code\\\\my shop"'])
      await pane.unmount()
    }
  })

  test('no seats: one short line above the hire box', async ($, on) => {
    stand(on, viewOf())

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await lines(pane)).toEqual(['no seats'])
      expect((await keys(pane)).slice(TAB_KEYS.length)).toEqual(['Input hire'])
      await pane.unmount()
    }
  })

  test('a detail open for a seat that left draws nothing', async ($, on) => {
    stand(on, CREW, { seat: 'gone' })
    const pane = await mount($, 'terminal')

    expect(await lines(pane)).toEqual([])
    expect((await keys(pane)).slice(TAB_KEYS.length)).toEqual(['Button seat:manager', 'Button seat:orders', 'Button seat:payments', 'Button seat:notes', 'Input hire'])
    await pane.unmount()
  })
})

describe('the figures of a seat: warm or cold, the bar, what it last did (G2, G3, G4, G6)', () => {
  const BOSS = seat({ name: 'manager', kind: 'manager', model: '', effort: '', action: '', canOpen: false, costUsd: 9.75, monthUsd: 2.5, contextTokens: 18_000, contextPercent: 9, contextBase: 200_000, warmth: 'warm', warmMin: 3, root: '/home/b/crew/shop' })
  // Warm, at rest, with all five lines to show.
  const WARM = seat({
    name: 'orders',
    costUsd: 1.1,
    monthUsd: 0.42,
    contextTokens: 90_000,
    contextPercent: 45,
    contextBase: 200_000,
    warmth: 'warm',
    warmMin: 12,
    task: 'W-3 Add discount codes to checkout',
    last: 'Discount codes are validated in checkout.ts; tests pass',
    files: 3,
    branch: 'crew/orders/W-3',
    commit: 'bff67ce',
    names: ['src/checkout.ts', 'src/discount.ts', 'tests/discount.test.ts'],
    root: '/home/b/code/orders',
  })
  // Cold, on a model that has a price: 230,000 tokens at 16 dollars a million.
  const COLD = seat({
    name: 'payments',
    model: 'fable',
    effort: 'high',
    costUsd: 12.3,
    monthUsd: 4.2,
    contextTokens: 230_000,
    contextPercent: 23,
    contextBase: 1_000_000,
    warmth: 'cold',
    nextUsd: 3.68,
    task: 'W-3 Charge the discounted total',
    last: 'blocked: the price service has no discount field',
    files: 0,
    branch: 'crew/payments/W-3',
    commit: '41c0de9',
    root: '/home/b/code/payments',
  })
  // Cold, on a model nobody priced.
  const UNPRICED = seat({ name: 'search', phase: 'paused', action: 'resume', costUsd: 0.9, monthUsd: 0.9, contextTokens: 52_000, contextPercent: 26, contextBase: 200_000, warmth: 'cold', last: 'Indexed 4112 products', files: 1, branch: 'main', commit: '9a1b2c3', names: ['index/build.ts'], root: '/home/b/code/search' })
  // Hired, never ran.
  const NEW = seat({ name: 'billing', root: '/home/b/code/billing' })
  // A custom member has no repository: git was not asked.
  const DESK = seat({ name: 'notes', kind: 'custom', model: 'haiku', effort: '', costUsd: 0.05, monthUsd: 0.05, contextTokens: 4_000, contextPercent: 2, contextBase: 200_000, warmth: 'warm', warmMin: 0, task: 'W-3 Write the release note', last: 'The release note is in notes/W-3.md', root: '/home/b/crew/shop/members/notes' })
  const TEAM = viewOf({ rows: [BOSS, WARM, COLD, UNPRICED, NEW, DESK] })
  const NAMES = ['manager', 'orders', 'payments', 'search', 'billing', 'notes']
  const rowsOf = (pane: Pane): Promise<string[]> => Promise.all(NAMES.map(name => textOf(pane, `seat:${name}`)))

  test('the word `warm` is drawn in the theme colour `claude` and `cold` in #5f87af, each a run of its own in the row; nothing else of the row has a colour', async ($, on) => {
    stand(on, TEAM)

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await runsOf(pane, 'orders')).toEqual([
        ['◌', ''],
        [' orders   idle                        sonnet·medium  $0.42  ', ''],
        ['warm', 'claude'],
        ['  ███░░░░░  45%', ''],
      ])
      expect(await runsOf(pane, 'payments')).toEqual([
        ['◌', ''],
        [' payments idle                           fable·high  $4.20  ', ''],
        ['cold', '#5f87af'],
        ['  █░░░░░░░  23%', ''],
      ])
      // No request in its present conversation: no word, and so no colour.
      expect(await runsOf(pane, 'billing')).toEqual([
        ['◌', ''],
        [' billing  idle                                             sonnet·medium  $0.00', ''],
      ])
      // The row is still one Button under its own key, and its text is the runs side by side.
      expect((await pane.find({ key: 'seat:orders' }))?.type).toBe('Button')
      expect(await textOf(pane, 'seat:orders')).toBe('◌ orders   idle                        sonnet·medium  $0.42  warm  ███░░░░░  45%')
      await pane.unmount()
    }
  })

  test('the word in the open row has the same colour, inside its line; the open row is drawn strong, every run of it', async ($, on) => {
    const stage = stand(on, TEAM, { seat: 'orders' })
    const pane = await mount($, 'terminal')
    const strong = async (name: string): Promise<unknown[]> => walk((await pane.find({ key: `seat:${name}` })) ?? (await pane.find({ key: `seat:${name}:open` }))).filter(one => one.type === 'Text').slice(1).map(one => one.props.bold)

    expect(await coloured(pane)).toEqual([['warm', 'claude']])
    expect(await strong('orders')).toEqual([true, true, true])
    expect(await strong('payments')).toEqual([false, false, false])

    stage.ui = { tab: 'team', seat: 'payments', work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] }
    await pane.redraw()
    expect(await coloured(pane)).toEqual([['cold', '#5f87af']])

    // No word, no coloured run.
    stage.ui = { tab: 'team', seat: 'billing', work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] }
    await pane.redraw()
    expect(await coloured(pane)).toEqual([])
    await pane.unmount()
  })

  test('the bar: one full cell for each full share, at least one from 1%, never more than all; 8 cells from 64 columns, 5 below; no colour', async ($, on) => {
    const filled = [0, 1, 50, 99, 100, 140]

    stand(on, viewOf({ rows: filled.map(percent => seat({ name: `s${percent}`, contextPercent: percent, contextBase: 200_000 })) }))

    const drawn = async (columns: number): Promise<string[]> => {
      const pane = await mount($, 'terminal', columns)
      const ends = await Promise.all(filled.map(async percent => /[█░]+ +\d+%$/.exec(await textOf(pane, `seat:s${percent}`))?.[0] ?? '(no bar)'))

      // The bar has no colour: a row without a word is its mark and one run.
      for (const percent of filled) expect((await runsOf(pane, `s${percent}`)).map(run => run[1])).toEqual(['', ''])
      await pane.unmount()

      return ends
    }

    // A share is 12.5% of 8 cells: 99% is seven full shares, and only 100% fills the bar.
    expect(await drawn(80)).toEqual(['░░░░░░░░    0%', '█░░░░░░░    1%', '████░░░░   50%', '███████░   99%', '████████  100%', '████████  140%'])
    expect(await drawn(64)).toEqual(['░░░░░░░░    0%', '█░░░░░░░    1%', '████░░░░   50%', '███████░   99%', '████████  100%', '████████  140%'])
    // A share is 20% of 5 cells.
    expect(await drawn(63)).toEqual(['░░░░░    0%', '█░░░░    1%', '██░░░   50%', '████░   99%', '█████  100%', '█████  140%'])
    expect(await drawn(48)).toEqual(['░░░░░    0%', '█░░░░    1%', '██░░░   50%', '████░   99%', '█████  100%', '█████  140%'])
  })

  test('the percentages of all rows end in one column at every width, so the bars stand under each other', async ($, on) => {
    stand(on, viewOf({ rows: [seat({ name: 'a', contextPercent: 9, contextBase: 200_000 }), seat({ name: 'bb', contextPercent: 100, contextBase: 200_000 }), seat({ name: 'ccc', contextPercent: 45, contextBase: 200_000 })] }))

    for (const columns of [46, 80]) {
      const pane = await mount($, 'terminal', columns)
      const rows = await Promise.all(['a', 'bb', 'ccc'].map(name => textOf(pane, `seat:${name}`)))

      expect(rows.map(row => row.length)).toEqual([columns, columns, columns])
      expect(new Set(rows.map(row => row.indexOf('█'))).size).toBe(1)
      expect(rows.map(row => row.slice(-4))).toEqual(['  9%', '100%', ' 45%'])
      await pane.unmount()
    }
  })

  test('a row that needs the boss gives its figures up in the same order, before one char of its reason: the word before the bar, the bar before the percentage', async ($, on) => {
    const stopped = seat({ name: 'orders', phase: 'needs you', note: 'limit reached ($0.01)', monthUsd: 0.04, limitUsd: 0.01, contextPercent: 5, contextBase: 200_000, warmth: 'cold' })

    stand(on, viewOf({ rows: [stopped] }))

    const at = async (columns: number): Promise<string> => {
      const pane = await mount($, 'terminal', columns)
      const row = await textOf(pane, 'seat:orders')

      await pane.unmount()

      return row
    }

    // Each width is the first at which one more figure fits behind the whole reason.
    expect(await at(46)).toBe('! orders needs you limit reached ($0.01)    5%')
    expect(await at(50)).toBe('! orders needs you limit reached ($0.01)        5%')
    expect(await at(51)).toBe('! orders needs you limit reached ($0.01)  █░░░░  5%')
    expect(await at(56)).toBe('! orders needs you limit reached ($0.01)       █░░░░  5%')
    expect(await at(57)).toBe('! orders needs you limit reached ($0.01)  cold  █░░░░  5%')
    expect(await at(66)).toBe('! orders needs you limit reached ($0.01)        cold  █░░░░░░░  5%')
    expect(await at(67)).toBe('! orders needs you limit reached ($0.01)  $0.04  cold  █░░░░░░░  5%')
  })

  test('the open row of a warm seat: task, last, changed with its names on a second line, context with `warm` and its age, spent', async ($, on) => {
    stand(on, TEAM, { seat: 'orders' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await lines(pane)).toEqual([
        'task     W-3 Add discount codes to checkout',
        'last     Discount codes are validated in checkout.ts; tests pass',
        'changed  3 files · crew/orders/W-3 · bff67ce',
        '         src/checkout.ts  src/discount.ts  tests/discount.test.ts',
        'context  ███░░░░░  45% of 200k · warm 12m',
        'spent    $0.42 this month · $1.10 in all',
        '/home/b/code/orders',
        '/home/b/crew/shop/.crew/open/orders.command',
      ])
      await pane.unmount()
    }
  })

  test('the age beside `warm` is whole minutes since the last request; a seat whose run is in progress has none', async ($, on) => {
    const stage = stand(on, viewOf({ rows: [{ ...WARM, warmMin: 0 }] }), { seat: 'orders' })
    const pane = await mount($, 'terminal')
    const context = async (): Promise<string | undefined> => (await lines(pane)).find(line => line.startsWith('context'))

    expect(await context()).toBe('context  ███░░░░░  45% of 200k · warm 0m')

    stage.view = viewOf({ rows: [{ ...WARM, warmMin: 54 }] })
    await pane.redraw()
    expect(await context()).toBe('context  ███░░░░░  45% of 200k · warm 54m')

    stage.view = viewOf({ rows: [{ ...WARM, phase: 'working', warmMin: null }] })
    await pane.redraw()
    expect(await context()).toBe('context  ███░░░░░  45% of 200k · warm')
    await pane.unmount()
  })

  test('the open row of a cold seat with a price: its context line ends `· cold · next prompt ~$3.68`', async ($, on) => {
    stand(on, TEAM, { seat: 'payments' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await lines(pane)).toEqual([
        'task     W-3 Charge the discounted total',
        'last     blocked: the price service has no discount field',
        // Git answered: nothing is changed there. No names, so no second line.
        'changed  0 files · crew/payments/W-3 · 41c0de9',
        'context  █░░░░░░░  23% of 1M · cold · next prompt ~$3.68',
        'spent    $4.20 this month · $12.30 in all',
        '/home/b/code/payments',
        '/home/b/crew/shop/.crew/open/payments.command',
      ])
      await pane.unmount()
    }
  })

  test('the open row of a cold seat without a price: its context line ends `· cold`; a run with no order has no task line', async ($, on) => {
    stand(on, TEAM, { seat: 'search' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await lines(pane)).toEqual([
        'last     Indexed 4112 products',
        'changed  1 file · main · 9a1b2c3',
        '         index/build.ts',
        'context  ██░░░░░░  26% of 200k · cold',
        'spent    $0.90 this month · $0.90 in all',
        '/home/b/code/search',
        '/home/b/crew/shop/.crew/open/search.command',
      ])
      await pane.unmount()
    }
  })

  test('the open row of a seat that never ran: no task, no last, no changed, no context; what it spent is $0.00', async ($, on) => {
    stand(on, TEAM, { seat: 'billing' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await lines(pane)).toEqual(['spent    $0.00 this month · $0.00 in all', '/home/b/code/billing', '/home/b/crew/shop/.crew/open/billing.command'])
      await pane.unmount()
    }
  })

  test('the open row of a custom member: no `changed` line, since it has no repository to ask git about', async ($, on) => {
    const stage = stand(on, TEAM, { seat: 'notes' })

    for (const surface of SURFACES) {
      stage.view = TEAM
      const pane = await mount($, surface)

      expect(await lines(pane)).toEqual([
        'task     W-3 Write the release note',
        'last     The release note is in notes/W-3.md',
        'context  █░░░░░░░  2% of 200k · warm 0m',
        'spent    $0.05 this month · $0.05 in all',
        '/home/b/crew/shop/members/notes',
        '/home/b/crew/shop/.crew/open/notes.command',
      ])

      // Names with no count (git did not answer) are not a line either.
      stage.view = viewOf({ rows: [{ ...DESK, names: ['notes/W-3.md'] }] })
      await pane.redraw()
      expect((await lines(pane)).filter(line => line.includes('W-3.md'))).toEqual(['last     The release note is in notes/W-3.md'])
      await pane.unmount()
    }
  })

  test('the open row of the manager: `context` and `spent` only, whatever else its row holds', async ($, on) => {
    const stage = stand(on, TEAM, { seat: 'manager' })

    for (const surface of SURFACES) {
      stage.view = TEAM
      const pane = await mount($, surface)

      expect(await lines(pane)).toEqual(['context  █░░░░░░░  9% of 200k · warm 3m', 'spent    $2.50 this month · $9.75 in all', 'nothing open'])

      // The manager's seat keeps no record; a row that held one would not draw it.
      stage.view = viewOf({ rows: [{ ...BOSS, task: 'W-3 x', last: 'y', files: 2, branch: 'main', commit: 'abc1234', names: ['a.ts'] }] })
      await pane.redraw()
      expect(await lines(pane)).toEqual(['context  █░░░░░░░  9% of 200k · warm 3m', 'spent    $2.50 this month · $9.75 in all', 'nothing open'])
      await pane.unmount()
    }
  })

  test('a word without a known window: the context line is the word alone; a window without a word: the bar and the size alone', async ($, on) => {
    const stage = stand(on, viewOf({ rows: [{ ...WARM, contextPercent: null, contextBase: null }] }), { seat: 'orders' })
    const pane = await mount($, 'terminal')
    const context = async (): Promise<string | undefined> => (await lines(pane)).find(line => line.startsWith('context'))

    expect(await context()).toBe('context  warm 12m')

    stage.view = viewOf({ rows: [{ ...WARM, warmth: '', warmMin: null }] })
    await pane.redraw()
    expect(await context()).toBe('context  ███░░░░░  45% of 200k')
    await pane.unmount()
  })

  test('80 columns, the team with `orders` open: every row and every line, exactly', async ($, on) => {
    stand(on, TEAM, { seat: 'orders' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface, 80)

      expect(await rowsOf(pane)).toEqual([
        '◌ manager  idle                                       $2.50  warm  █░░░░░░░   9%',
        '◌ orders   idle                        sonnet·medium  $0.42  warm  ███░░░░░  45%',
        '◌ payments idle                           fable·high  $4.20  cold  █░░░░░░░  23%',
        '‖ search   paused                      sonnet·medium  $0.90  cold  ██░░░░░░  26%',
        '◌ billing  idle                                             sonnet·medium  $0.00',
        '◌ notes    idle                                haiku  $0.05  warm  █░░░░░░░   2%',
      ])
      expect(await lines(pane)).toEqual([
        'task     W-3 Add discount codes to checkout',
        'last     Discount codes are validated in checkout.ts; tests pass',
        'changed  3 files · crew/orders/W-3 · bff67ce',
        '         src/checkout.ts  src/discount.ts  tests/discount.test.ts',
        'context  ███░░░░░  45% of 200k · warm 12m',
        'spent    $0.42 this month · $1.10 in all',
        '/home/b/code/orders',
        '/home/b/crew/shop/.crew/open/orders.command',
      ])
      await pane.unmount()
    }
  })

  test('56 columns, the team with `search` open: the bar has 5 cells, and model·effort has left the rows that are full', async ($, on) => {
    stand(on, TEAM, { seat: 'search' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface, 56)

      expect(await rowsOf(pane)).toEqual([
        '◌ manager  idle                  $2.50  warm  █░░░░   9%',
        '◌ orders   idle                  $0.42  warm  ██░░░  45%',
        '◌ payments idle      fable·high  $4.20  cold  █░░░░  23%',
        '‖ search   paused                $0.90  cold  █░░░░  26%',
        '◌ billing  idle                     sonnet·medium  $0.00',
        '◌ notes    idle           haiku  $0.05  warm  █░░░░   2%',
      ])
      expect(await lines(pane)).toEqual([
        'last     Indexed 4112 products',
        'changed  1 file · main · 9a1b2c3',
        '         index/build.ts',
        'context  █░░░░  26% of 200k · cold',
        'spent    $0.90 this month · $0.90 in all',
        '/home/b/code/search',
        '/home/b/crew/shop/.crew/open/search.command',
      ])
      await pane.unmount()
    }
  })

  test('46 columns (the docked pane of a 120-column terminal), `payments` open: the word, the bar and the percentage stand in every row, and the price goes on a line of its own instead of being cut', async ($, on) => {
    stand(on, TEAM, { seat: 'payments' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface, 46)

      expect(await rowsOf(pane)).toEqual([
        '◌ manager idle         $2.50  warm  █░░░░   9%',
        '◌ orders idle          $0.42  warm  ██░░░  45%',
        '◌ payments idle        $4.20  cold  █░░░░  23%',
        '‖ search paused        $0.90  cold  █░░░░  26%',
        '◌ billing idle            sonnet·medium  $0.00',
        '◌ notes idle    haiku  $0.05  warm  █░░░░   2%',
      ])
      expect(await lines(pane)).toEqual([
        'task     W-3 Charge the discounted total',
        'last     blocked: the price service has no …',
        'changed  0 files · crew/payments/W-3',
        '         41c0de9',
        'context  █░░░░  23% of 1M · cold',
        '         next prompt ~$3.68',
        'spent    $4.20 this month · $12.30 in all',
        '/home/b/code/payments',
        '… me/b/crew/shop/.crew/open/payments.command',
      ])
      await pane.unmount()
    }
  })

  test('a conversation above where the engine would compact: the bar is full and no more, the percentage is said whole, in the row and in the open row', async ($, on) => {
    const over = { ...COLD, name: 'orders', contextTokens: 280_000, contextPercent: 140, contextBase: 200_000, nextUsd: 4.48 }

    stand(on, viewOf({ rows: [BOSS, over] }), { seat: 'orders' })

    for (const [columns, row, context] of [
      [80, '◌ orders  idle                           fable·high  $4.20  cold  ████████  140%', ['context  ████████  140% of 200k · cold · next prompt ~$4.48']],
      [46, '◌ orders idle         $4.20  cold  █████  140%', ['context  █████  140% of 200k · cold', '         next prompt ~$4.48']],
    ] as const) {
      const pane = await mount($, 'terminal', columns)
      const drawn = await lines(pane)
      const at = drawn.findIndex(line => line.startsWith('context'))

      expect(await textOf(pane, 'seat:orders')).toBe(row)
      // The manager's percentage is set flush right under it.
      expect(await textOf(pane, 'seat:manager')).toEndWith('    9%')
      expect(drawn.slice(at, at + context.length)).toEqual([...context])
      await pane.unmount()
    }
  })

  test('a text of the record that holds a line break is drawn as its first line: a row is one line whatever the view holds', async ($, on) => {
    const odd = { ...WARM, task: 'W-3 Add discount codes\nto checkout', last: '\n\nTests pass\r\nmore', branch: 'crew/orders/W-3\n', names: ['src/a.ts\nb.ts', '\n', 'src/c.ts'] }

    stand(on, viewOf({ rows: [odd] }), { seat: 'orders' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect((await lines(pane)).slice(0, 4)).toEqual(['task     W-3 Add discount codes', 'last     Tests pass', 'changed  3 files · crew/orders/W-3 · bff67ce', '         src/a.ts  src/c.ts'])
      await pane.unmount()
    }
  })

  test('12 columns, the least a row is laid out in: every row and every line of every open row is one line within the pane', async ($, on) => {
    const over = { ...COLD, name: 'billing', contextTokens: 280_000, contextPercent: 140, contextBase: 200_000 }
    const stage = stand(on, viewOf({ rows: [BOSS, WARM, COLD, UNPRICED, over, DESK] }))

    for (const surface of SURFACES) {
      for (const name of NAMES) {
        stage.ui = { tab: 'team', seat: name, work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] }

        // A surface that names a narrower pane is drawn at 12 too.
        for (const columns of [12, 5]) {
          const pane = await mount($, surface, columns)
          const tree = walk(await pane.drawn())

          expect(tree[0]?.props.width).toBe(12)
          expect(tree.filter(alone).length).toBeGreaterThan(1)

          for (const text of tree.filter(alone)) {
            expect(text.text.length).toBeLessThanOrEqual(12)
            expect(text.text).not.toContain('\n')
          }

          for (const row of NAMES) {
            expect((await textOf(pane, `seat:${row}`)).length).toBeLessThanOrEqual(12)
          }

          await pane.unmount()
        }
      }
    }

    // What is left of a row there: the mark, the name and what fits of the phase; no figure.
    stage.ui = { tab: 'team', seat: 'payments', work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] }

    const pane = await mount($, 'terminal', 12)

    expect(await rowsOf(pane)).toEqual(['◌ manager …', '◌ orders i …', '◌ payments …', '‖ search p …', '◌ billing …', '◌ notes idle'])
    // A line of the open row has one cell beside its label there: its figures cannot be read, and none is cut loose
    // onto a line that is wider than the pane.
    expect(await lines(pane)).toEqual(['task …', 'last …', 'changed …', ' …', ' …', 'context …', ' …', ' …', 'spent …', ' …', '… payments', '… .command'])
    await pane.unmount()
  })

  test('30 columns: a row keeps the bar and the percentage, and the word where there is room; every line of the open row is within the pane', async ($, on) => {
    stand(on, TEAM, { seat: 'payments' })
    const pane = await mount($, 'terminal', NARROW)

    expect(await rowsOf(pane)).toEqual([
      '◌ manager idle      █░░░░   9%',
      '◌ orders idle       ██░░░  45%',
      '◌ payments idle     █░░░░  23%',
      '‖ search paused     █░░░░  26%',
      '◌ billing idle           $0.00',
      '◌ notes idle  warm  █░░░░   2%',
    ])
    expect(await lines(pane)).toEqual([
      'task     W-3 Charge the di …',
      'last     blocked: the pric …',
      'changed  0 files',
      '         crew/payments/W-3',
      '         41c0de9',
      'context  █░░░░  23% of 1M',
      '         cold',
      '         next prompt ~$3.68',
      'spent    $4.20 this month',
      '         $12.30 in all',
      '/home/b/code/payments',
      '… crew/open/payments.command',
    ])
    await pane.unmount()
  })
})

describe('the branch a seat’s folder stands on now (G11): read only, in the row and in the open row', () => {
  const LONG = 'crew/orders/W-12-add-discount-codes-to-checkout'
  const BOSS = seat({ name: 'manager', kind: 'manager', model: '', effort: '', action: '', canOpen: false, monthUsd: 2.5, costUsd: 9.75, contextTokens: 18_000, contextPercent: 9, contextBase: 200_000, warmth: 'warm', warmMin: 3, root: '/home/b/crew/shop', head: { branch: 'main', commit: '' } })
  // At rest, on the branch of its work; its last run ended on another one.
  const ON = seat({ name: 'orders', monthUsd: 0.42, costUsd: 1.1, contextTokens: 90_000, contextPercent: 45, contextBase: 200_000, warmth: 'warm', warmMin: 12, task: 'W-3 Add discount codes to checkout', last: 'Discount codes are validated', files: 3, branch: 'crew/orders/_home', commit: 'bff67ce', names: ['src/checkout.ts'], root: '/home/b/code/orders', head: { branch: 'crew/orders/W-3', commit: '' } })
  // On no branch: a detached head, a rebase under way.
  const OFF = seat({ name: 'payments', monthUsd: 4.2, costUsd: 12.3, contextTokens: 230_000, contextPercent: 23, contextBase: 1_000_000, warmth: 'cold', files: 0, branch: 'crew/payments/W-3', commit: '41c0de9', root: '/home/b/code/payments', head: { branch: '', commit: '1a2b3c4' } })
  // Nothing known: a folder git does not know, a HEAD that cannot be read.
  const UNKNOWN = seat({ name: 'search', monthUsd: 0.9, costUsd: 0.9, files: 1, branch: 'main', commit: '9a1b2c3', root: '/home/b/code/search' })
  // A custom member has no repository.
  const DESK = seat({ name: 'notes', kind: 'custom', model: 'haiku', effort: '', root: '/home/b/crew/shop/desks/notes' })
  const FAR = seat({ ...ON, name: 'web', root: '/home/b/code/web', head: { branch: LONG, commit: '' } })
  const TEAM = viewOf({ rows: [BOSS, ON, OFF, UNKNOWN, DESK, FAR] })
  const at = (name: string): PaneUi => ({ tab: 'team', seat: name, work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] })

  test('the branch is no figure of the first line any more: it stands on a line of its own under the row, two cells in; `no branch` on none; no line when nothing is known', async ($, on) => {
    stand(on, TEAM)

    for (const surface of SURFACES) {
      const pane = await mount($, surface, 120)

      expect(flat(await textOf(pane, 'seat:orders'))).toBe('◌ orders idle sonnet·medium $0.42 warm ███░░░░░ 45%')
      // A branch of the seat's own is written `…/` and the rest: the seat's name stands directly above it.
      expect(await textOf(pane, 'branch:orders')).toBe('  …/W-3')
      expect(flat(await textOf(pane, 'seat:payments'))).toBe('◌ payments idle sonnet·medium $4.20 cold █░░░░░░░ 23%')
      expect(await textOf(pane, 'branch:payments')).toBe('  no branch')
      expect(flat(await textOf(pane, 'seat:search'))).toBe('◌ search idle sonnet·medium $0.90')
      expect(await pane.find({ key: 'branch:search' })).toBeUndefined()
      expect(flat(await textOf(pane, 'seat:notes'))).toBe('◌ notes idle haiku $0.00')
      expect(await pane.find({ key: 'branch:notes' })).toBeUndefined()
      // The manager has a branch and none of the rest: any other name than a seat's own is written whole.
      expect(flat(await textOf(pane, 'seat:manager'))).toBe('◌ manager idle $2.50 warm █░░░░░░░ 9%')
      expect(await textOf(pane, 'branch:manager')).toBe('  main')
      // The word `warm` is still the only coloured run of the row.
      expect((await runsOf(pane, 'orders')).filter(([, color]) => color !== '')).toEqual([['warm', 'claude']])
      await pane.unmount()
    }
  })

  test('the first line gives up its figures in the order it had before the branch was one of them: model·effort, pending, the spend, the word, the bar, the percentage', async ($, on) => {
    stand(on, viewOf({ rows: [{ ...ORDERS, head: { branch: 'crew/orders/W-1', commit: '' } }] }))

    const kept: [number, string, string[]][] = [
      [120, '  sonnet·medium  2 pending  $0.42  warm  ███░░░░░  45%', []],
      [80, '  2 pending  $0.42  warm  ███░░░░░  45%', ['sonnet']],
      [64, '  $0.42  warm  ███░░░░░  45%', ['sonnet', 'pending']],
      [56, '  $0.42  warm  ██░░░  45%', ['sonnet', 'pending']],
      [46, '  warm  ██░░░  45%', ['sonnet', 'pending', '$']],
      [40, '  ██░░░  45%', ['sonnet', 'pending', '$', 'warm']],
      [34, '  45%', ['sonnet', 'pending', '$', 'warm', '█', '░']],
    ]

    for (const [columns, end, gone] of kept) {
      const pane = await mount($, 'terminal', columns)
      const row = await textOf(pane, 'seat:orders')

      expect(row.length).toBeLessThanOrEqual(columns)
      expect(row).toEndWith(end)
      expect(row).not.toContain('crew/')
      for (const text of gone) expect(row).not.toContain(text)
      // The branch keeps its own line at every one of these widths.
      expect(await textOf(pane, 'branch:orders')).toBe('  …/W-1')
      await pane.unmount()
    }
  })

  test('the open row: `branch` and the whole name, directly above `changed`; the line `changed` still says where the last run ended', async ($, on) => {
    stand(on, TEAM, { seat: 'orders' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await lines(pane)).toEqual([
        'task     W-3 Add discount codes to checkout',
        'last     Discount codes are validated',
        'branch   crew/orders/W-3',
        'changed  3 files · crew/orders/_home · bff67ce',
        '         src/checkout.ts',
        'context  ███░░░░░  45% of 200k · warm 12m',
        'spent    $0.42 this month · $1.10 in all',
        '/home/b/code/orders',
        '/home/b/crew/shop/.crew/open/orders.command',
      ])
      await pane.unmount()
    }
  })

  test('the open row on no branch: `branch   none · 1a2b3c4`; with nothing known, and for a custom member, the line is left out', async ($, on) => {
    const stage = stand(on, TEAM, { seat: 'payments' })
    const pane = await mount($, 'terminal')

    expect((await lines(pane)).slice(0, 3)).toEqual(['branch   none · 1a2b3c4', 'changed  0 files · crew/payments/W-3 · 41c0de9', 'context  █░░░░░░░  23% of 1M · cold'])

    stage.ui = at('search')
    await pane.redraw()
    expect(await lines(pane)).toEqual(['changed  1 file · main · 9a1b2c3', 'spent    $0.90 this month · $0.90 in all', '/home/b/code/search', '/home/b/crew/shop/.crew/open/search.command'])

    stage.ui = at('notes')
    await pane.redraw()
    expect((await lines(pane)).filter(text => text.startsWith('branch'))).toEqual([])
    await pane.unmount()
  })

  test('the manager’s open row: `branch` stands above `context`; an office in no repository has no such line', async ($, on) => {
    const stage = stand(on, TEAM, { seat: 'manager' })
    const pane = await mount($, 'terminal')

    expect(await lines(pane)).toEqual(['branch   main', 'context  █░░░░░░░  9% of 200k · warm 3m', 'spent    $2.50 this month · $9.75 in all', 'nothing open'])

    stage.view = viewOf({ rows: [{ ...BOSS, head: null }] })
    await pane.redraw()
    expect(await lines(pane)).toEqual(['context  █░░░░░░░  9% of 200k · warm 3m', 'spent    $2.50 this month · $9.75 in all', 'nothing open'])
    await pane.unmount()
  })

  test('the whole name stands in the open row where the pane has room; in a narrow one it is cut at its start, and `none` and the commit go under each other', async ($, on) => {
    const stage = stand(on, TEAM, { seat: 'web' })
    const wide = await mount($, 'terminal', WIDE)

    expect(await lines(wide)).toContain(`branch   ${LONG}`)
    await wide.unmount()

    const narrow = await mount($, 'terminal', NARROW)
    const line = (await lines(narrow)).find(text => text.startsWith('branch')) ?? ''

    // 30 columns, 2 of them the indent, 9 the label: the last 17 characters of the name behind `… `.
    expect(line).toBe('branch   … codes-to-checkout')
    expect(line.length).toBe(NARROW - 2)

    stage.ui = at('payments')
    await narrow.redraw()
    expect((await lines(narrow)).slice(0, 1)).toEqual(['branch   none · 1a2b3c4'])
    await narrow.unmount()

    const slim = await mount($, 'terminal', 20)

    expect((await lines(slim)).slice(0, 2)).toEqual(['branch   none', '         1a2b3c4'])
    await slim.unmount()
  })

  test('read only: a branch adds no button, no picker and no input, in the office’s pane and in a view-only one', async ($, on) => {
    const stage = stand(on, TEAM, { seat: 'orders' })
    const pane = await mount($, 'terminal')
    const withBranch = await keys(pane)

    stage.view = viewOf({ rows: TEAM.rows.map(row => ({ ...row, head: null })) })
    await pane.redraw()
    // Nothing but the second lines, which are the rows' own buttons: no picker, no input, no button of another kind.
    expect(await keys(pane)).toEqual(withBranch.filter(one => !one.startsWith('Button branch:')))

    stage.view = TEAM
    stage.viewOnly = true
    await pane.redraw()
    // A seat with a branch has one more button, its second line, which opens the row as the first line does.
    expect(await keys(pane)).toEqual([...TAB_KEYS, ...TEAM.rows.flatMap(row => [`Button seat:${row.name}${row.name === 'orders' ? ':open' : ''}`, ...(row.head === null ? [] : [`Button branch:${row.name}`])])])
    // A member's own window draws the same two places.
    expect(await lines(pane)).toContain('branch   crew/orders/W-3')
    expect(await textOf(pane, 'branch:orders')).toBe('  …/W-3')
    await pane.unmount()
  })

  for (const columns of [12, 20, 24, NARROW, 40, 46, 47, 48, 56, 64, WIDE, 100, 120, 200]) {
    test(`${columns} columns: with a branch in every row, no row and no line is wider than the pane or more than one line`, async ($, on) => {
      const stage = stand(on, TEAM)

      for (const surface of SURFACES) {
        for (const name of ['', 'manager', 'orders', 'payments', 'web']) {
          for (const viewOnly of [false, true]) {
            stage.ui = at(name)
            stage.viewOnly = viewOnly

            const pane = await mount($, surface, columns)
            const tree = walk(await pane.drawn())

            for (const text of tree.filter(alone)) {
              expect(text.props.wrap).toBe('truncate-end')
              expect(text.text.length).toBeLessThanOrEqual(columns)
              expect(text.text).not.toContain('\n')
            }

            for (const button of await pane.findAll({ type: 'Button' })) {
              expect(button.text.length).toBeLessThanOrEqual(columns)
              expect(button.text).not.toContain('\n')
            }

            await pane.unmount()
          }
        }
      }
    })
  }
})

describe('Work tab (PROTOCOL 10 Pane)', () => {
  test('one row per work item: id, title, reported/orders, blocked when > 0, messages/budget, spend, paused', async ($, on) => {
    stand(on, CREW, { tab: 'work' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect((await keys(pane)).slice(TAB_KEYS.length)).toEqual(['Button work:W-1', 'Button work:W-2', 'Button work:W-10'])
      expect(flat(await textOf(pane, 'work:W-1'))).toBe('W-1 checkout retries 2/3 reported 1 blocked 41/80 msgs $1.20')
      expect(flat(await textOf(pane, 'work:W-2'))).toBe('W-2 refund flow 0/1 reported 80/80 msgs $0.00 paused')
      expect(flat(await textOf(pane, 'work:W-10'))).toBe('W-10 old search 2/2 reported 12/80 msgs $0.30 closed')
      expect(await lines(pane)).toEqual([])
      await pane.unmount()
    }
  })

  test('the rows read as columns: ids padded, figures flush right', async ($, on) => {
    stand(on, CREW, { tab: 'work' })
    const pane = await mount($, 'terminal')

    expect((await textOf(pane, 'work:W-1')).length).toBe(WIDE)
    expect(await textOf(pane, 'work:W-1')).toStartWith('W-1  checkout retries ')
    expect(await textOf(pane, 'work:W-10')).toStartWith('W-10 old search ')
    expect(await textOf(pane, 'work:W-2')).toEndWith('  $0.00  paused')
    await pane.unmount()
  })

  test('a press toggles the detail; +20 raises the budget, close closes the work item', async ($, on) => {
    const stage = stand(on, CREW, { tab: 'work' })

    for (const surface of SURFACES) {
      stage.ui = { tab: 'work', seat: '', work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] }
      stage.calls = []
      const pane = await mount($, surface)

      expect(await pane.find({ key: 'budget:W-1' })).toBeUndefined()

      await pane.press({ key: 'work:W-1', ...BY })
      await pane.redraw()
      expect((await keys(pane)).slice(TAB_KEYS.length)).toEqual(['Button work:W-1:open', 'Button budget:W-1', 'Button close:W-1', 'Button work:W-2', 'Button work:W-10'])
      expect(await textOf(pane, 'budget:W-1')).toBe('+20')
      expect(await textOf(pane, 'close:W-1')).toBe('close')
      // The row shows the whole title, so the detail does not say it again.
      expect(await lines(pane)).toEqual([])

      await pane.press({ key: 'budget:W-1', ...BY })
      await pane.press({ key: 'close:W-1', ...BY })
      await pane.press({ key: 'work:W-2', ...BY })
      await pane.redraw()
      expect(await pane.find({ key: 'budget:W-1' })).toBeUndefined()
      expect(await pane.find({ key: 'budget:W-2' })).toBeDefined()

      await pane.press({ key: 'budget:W-2', ...BY })
      await pane.press({ key: 'work:W-2:open', ...BY })
      await pane.redraw()
      expect(await pane.find({ key: 'budget:W-2' })).toBeUndefined()
      expect(stage.calls).toEqual(['pickWork W-1', 'budget W-1 20', 'close W-1', 'pickWork W-2', 'budget W-2 20', 'pickWork W-2'])
      await pane.unmount()
    }
  })

  test('a closed work item has nothing to raise or close', async ($, on) => {
    stand(on, CREW, { tab: 'work', work: 'W-10' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await pane.find({ key: 'budget:W-10' })).toBeUndefined()
      expect(await pane.find({ key: 'close:W-10' })).toBeUndefined()
      expect((await pane.find({ key: 'work:W-10:open' }))?.props.dimColor).toBe(true)
      expect((await pane.find({ key: 'work:W-1' }))?.props.dimColor).toBe(false)
      await pane.unmount()
    }
  })

  test('no work: one short line', async ($, on) => {
    stand(on, viewOf({ rows: [MANAGER] }), { tab: 'work' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await lines(pane)).toEqual(['no work'])
      expect((await keys(pane)).slice(TAB_KEYS.length)).toEqual([])
      await pane.unmount()
    }
  })
})

describe('Mail tab (PROTOCOL 10 Pane)', () => {
  test('the latest envelopes, one line each, newest first: `HH:MM from → to kind first`', async ($, on) => {
    stand(on, CREW, { tab: 'mail' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await lines(pane)).toEqual([
        '07:10 orders → manager report done: retries once',
        '07:06 payments → orders ask Which status do you send on a retry?',
        '07:05 manager → orders order Add one retry to checkout',
      ])
      expect((await keys(pane)).slice(TAB_KEYS.length)).toEqual([])
      await pane.unmount()
    }
  })

  test('a line with no text ends at its kind; a text of several lines shows its first', async ($, on) => {
    stand(
      on,
      viewOf({
        mail: [
          { id: 'o1', ts: AT, from: 'office', to: 'orders', kind: 'nudge', work: '', first: '' },
          { id: 'm1', ts: AT + 3_600_000, from: 'manager', to: 'orders', kind: 'tell', work: '', first: 'status?\nand the branch' },
        ],
      }),
      { tab: 'mail' },
    )
    const pane = await mount($, 'terminal')

    expect(await lines(pane)).toEqual(['08:05 manager → orders tell status?', '07:05 office → orders nudge'])
    await pane.unmount()
  })

  test('all 40 lines the view holds are drawn', async ($, on) => {
    const mail = Array.from({ length: 40 }, (_, at) => {
      return { id: `or${at}`, ts: AT + at * 60_000, from: 'orders', to: 'payments', kind: 'tell' as const, work: 'W-1', first: `note ${at}` }
    })

    stand(on, viewOf({ mail }), { tab: 'mail' })
    const pane = await mount($, 'terminal')
    const drawn = await lines(pane)

    expect(drawn).toHaveLength(40)
    expect(drawn[0]).toBe('07:44 orders → payments tell note 39')
    expect(drawn[39]).toBe('07:05 orders → payments tell note 0')
    await pane.unmount()
  })

  test('no mail: one short line', async ($, on) => {
    stand(on, viewOf({ rows: [MANAGER] }), { tab: 'mail' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await lines(pane)).toEqual(['no mail'])
      await pane.unmount()
    }
  })
})

describe('every row is one line sized to `columns`', () => {
  const LONG = seat({
    name: 'orders',
    phase: 'working',
    note: 'Edit src/checkout.ts',
    pending: 2,
    costUsd: 7,
    monthUsd: 0.42,
    contextTokens: 90_000,
    contextPercent: 45,
    contextBase: 200_000,
    warmth: 'warm',
    task: 'W-1 Add one retry to checkout',
    last: 'done: retries once',
    files: 3,
    branch: 'crew/orders/W-1',
    commit: 'bff67ce',
    names: ['src/checkout.ts', 'src/retry.ts', 'tests/retry.test.ts'],
    sessionId: SESSION,
    root: '/Users/b/code/shop/services/orders',
    owes: ['#pa2 ask from payments about the retry status code · W-1'],
    waits: ['#or3 escalate to manager · W-1'],
    canOpen: false,
  })
  const TIGHT = viewOf({ ...CREW, rows: [MANAGER, LONG, PAYMENTS, NOTES] })

  test('a row that needs the boss keeps its reason whole: figures give way before one char of `limit reached ($0.01)` is cut', async ($, on) => {
    const stopped = seat({ name: 'orders', phase: 'needs you', note: 'limit reached ($0.01)', model: 'sonnet', effort: 'medium', monthUsd: 0.04, limitUsd: 0.01, contextPercent: 5, root: '/home/b/shop/orders' })

    stand(on, viewOf({ rows: [stopped] }))

    for (const surface of SURFACES) {
      // 46 columns: the body of the pane docked beside a 120-column terminal.
      const pane = await mount($, surface, 46)

      expect(await textOf(pane, 'seat:orders')).toBe('! orders needs you limit reached ($0.01)    5%')
    }
  })

  test('30 columns, Team: figures give way to the name, the phase and a piece of the note', async ($, on) => {
    stand(on, TIGHT)

    for (const surface of SURFACES) {
      const pane = await mount($, surface, NARROW)

      expect(await textOf(pane, 'seat:manager')).toBe('! manager needs you #or3 esc …')
      expect(await textOf(pane, 'seat:orders')).toBe('● orders working Edit s …  45%')
      expect(await textOf(pane, 'seat:payments')).toBe('‖ payments paused        $1.10')
      expect(await textOf(pane, 'seat:notes')).toBe('◌ notes idle      haiku  $0.00')
      await pane.unmount()
    }
  })

  test('30 columns, Work: the title keeps a piece, the detail says it whole', async ($, on) => {
    stand(on, TIGHT, { tab: 'work', work: 'W-1' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface, NARROW)

      expect(await textOf(pane, 'work:W-1')).toBe('W-1 checkout retr …  1 blocked')
      expect(await textOf(pane, 'work:W-2')).toBe('W-2 refund flow         paused')
      expect(await textOf(pane, 'work:W-10')).toBe('W-10 old search         closed')
      expect(await lines(pane)).toEqual(['checkout retries'])
      await pane.unmount()
    }
  })

  test('30 columns, Mail: a line is cut at its end', async ($, on) => {
    stand(on, TIGHT, { tab: 'mail' })
    const pane = await mount($, 'terminal', NARROW)

    expect(await lines(pane)).toEqual(['07:10 orders → manager repor …', '07:06 payments → orders ask …', '07:05 manager → orders order …'])
    await pane.unmount()
  })

  test('30 columns, a seat detail: the folder and the script keep their ends, a text is cut at its end, and the parts of a line of figures go on under each other', async ($, on) => {
    stand(on, TIGHT, { seat: 'orders' })
    const pane = await mount($, 'terminal', NARROW)

    expect(await lines(pane)).toEqual([
      'task     W-1 Add one retry …',
      'last     done: retries once',
      'changed  3 files',
      '         crew/orders/W-1',
      '         bff67ce',
      '         src/checkout.ts …',
      'context  ██░░░  45% of 200k',
      '         warm',
      'spent    $0.42 this month',
      '         $7.00 in all',
      'owes     #pa2 ask from pay …',
      'waits    #or3 escalate to …',
      '… /code/shop/services/orders',
      '… /.crew/open/orders.command',
    ])
    await pane.unmount()
  })

  for (const columns of [24, NARROW, 47, 48, WIDE, 200]) {
    test(`${columns} columns: nothing drawn is wider than the pane or more than one line`, async ($, on) => {
      const stage = stand(on, TIGHT)
      const places: PaneUi[] = [
        { tab: 'team', seat: 'orders', work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] },
        { tab: 'team', seat: 'manager', work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] },
        { tab: 'work', seat: '', work: 'W-1', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] },
        { tab: 'mail', seat: '', work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] },
      ]

      for (const surface of SURFACES) {
        for (const place of places) {
          stage.ui = place
          const pane = await mount($, surface, columns)
          const tree = walk(await pane.drawn())

          expect(tree[0]?.props.width).toBe(columns)

          for (const text of tree.filter(alone)) {
            expect(text.props.wrap).toBe('truncate-end')
            expect(text.text.length).toBeLessThanOrEqual(columns)
            expect(text.text).not.toContain('\n')
          }

          for (const button of await pane.findAll({ type: 'Button' })) {
            expect(button.text.length).toBeLessThanOrEqual(columns)
            expect(button.text).not.toContain('\n')
            expect(button.key).toBeDefined()
          }

          await pane.unmount()
        }
      }
    })
  }

  test('a pane the surface has not measured is drawn 40 wide; a width with a fraction is floored', async ($, on) => {
    stand(on, CREW)

    for (const [columns, width] of [[0, 40], [-3, 40], [45.7, 45], [5, 12]] as const) {
      const pane = await mount($, 'terminal', columns)

      expect(walk(await pane.drawn())[0]?.props.width).toBe(width)
      expect((await textOf(pane, 'seat:orders')).length).toBeLessThanOrEqual(width)
      await pane.unmount()
    }
  })
})

describe('keys', () => {
  test('every Button, Select and Input is keyed in the agreed form', async ($, on) => {
    const stage = stand(on, CREW, { seat: 'manager' })

    for (const surface of SURFACES) {
      stage.ui = { tab: 'team', seat: 'manager', work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] }
      const pane = await mount($, surface)

      expect(await keys(pane)).toEqual([
        ...TAB_KEYS,
        'Button seat:manager:open',
        'Select compactat:manager',
        'Select limit:manager',
        'Button compact:manager',
        'Button seat:orders',
        'Button seat:payments',
        'Button seat:notes',
        'Input hire',
      ])

      stage.ui = { tab: 'team', seat: 'notes', work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] }
      await pane.redraw()
      expect(await keys(pane)).toEqual([
        ...TAB_KEYS,
        'Button seat:manager',
        'Button seat:orders',
        'Button seat:payments',
        'Button seat:notes:open',
        'Select model:notes',
        'Select effort:notes',
        'Select compactat:notes',
        'Select limit:notes',
        'Button open:notes',
        'Button state:notes',
        'Button stop:notes',
        'Button compact:notes',
        'Button clear:notes',
        'Input hire',
      ])

      stage.ui = { tab: 'work', seat: 'orders', work: 'W-2', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] }
      await pane.redraw()
      expect(await keys(pane)).toEqual([...TAB_KEYS, 'Button work:W-1', 'Button work:W-2:open', 'Button budget:W-2', 'Button close:W-2', 'Button work:W-10'])

      stage.ui = { tab: 'mail', seat: 'orders', work: 'W-2', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] }
      await pane.redraw()
      expect(await keys(pane)).toEqual(TAB_KEYS)
      await pane.unmount()
    }
  })

  test('the tree draws on every surface', async ($, on) => {
    stand(on, CREW, { seat: 'orders' })

    for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
      const pane = await $.ui.mount({ ...PANE, surface })

      expect((await pane.drawn()).type).toBe('Box')
      expect(flat((await pane.find({ key: 'seat:orders:open' }))?.text)).toBe('● orders working Edit src/checkout.ts 2 pending $0.42 warm ███░░░░░ 45%')
      await pane.unmount()
    }
  })
})

describe('view only (design E16): what a member’s own window draws', () => {
  test('no pickers, no buttons, no hire line; tabs and rows still open', async ($, on) => {
    const stage = stand(on, CREW, { seat: 'orders' })

    stage.viewOnly = true

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await keys(pane)).toEqual([...TAB_KEYS, 'Button seat:manager', 'Button seat:orders:open', 'Button seat:payments', 'Button seat:notes'])
      // The open row still shows what the seat last did and holds, what it owes and waits on, its folder and its script.
      expect(await lines(pane)).toEqual([
        'task     W-1 Add one retry to checkout',
        'last     partial: the retry is in, its test is not',
        'changed  3 files · crew/orders/W-1 · bff67ce',
        '         src/checkout.ts  src/retry.ts  tests/retry.test.ts',
        'context  ███░░░░░  45% of 200k · warm',
        'spent    $0.42 this month · $7.00 in all',
        'owes     #pa2 ask from payments · W-1',
        '         #pa5 ask from payments · W-2',
        'waits    #or3 escalate to manager · W-1',
        '/home/b/code/orders',
        '/home/b/crew/shop/.crew/open/orders.command',
      ])

      await pane.press({ key: 'seat:payments', ...BY })
      await pane.press({ key: 'tab:work', ...BY })
      expect(stage.calls).toEqual(['pick payments', 'tab work'])
      stage.ui = { ...stage.ui, work: 'W-2' }
      await pane.redraw()
      // A work item opens to its title; nothing in it can be pressed.
      expect(await keys(pane)).toEqual([...TAB_KEYS, 'Button work:W-1', 'Button work:W-2:open', 'Button work:W-10'])
      stage.ui = { tab: 'team', seat: 'orders', work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] }
      stage.calls = []
      await pane.unmount()
    }
  })

  test('every seat’s open row is without its pickers and buttons, the manager’s too', async ($, on) => {
    const stage = stand(on, CREW, { seat: 'manager' })

    stage.viewOnly = true

    for (const surface of SURFACES) {
      for (const name of ['manager', 'orders', 'payments', 'notes']) {
        stage.ui = { tab: 'team', seat: name, work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] }
        const pane = await mount($, surface)

        expect(await keys(pane)).toEqual([...TAB_KEYS, ...['manager', 'orders', 'payments', 'notes'].map(one => `Button seat:${one}${one === name ? ':open' : ''}`)])
        await pane.unmount()
      }
    }

    stage.ui = { tab: 'team', seat: 'manager', work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] }
    stage.view = viewOf({ rows: [seat({ name: 'manager', kind: 'manager', model: '', effort: '' })] })
    const pane = await mount($, 'terminal')

    expect(await lines(pane)).toEqual(['spent    $0.00 this month · $0.00 in all', 'nothing open'])
    await pane.unmount()
  })

  test('an office that is not working is the first line, and the rows stand under it', async ($, on) => {
    const stage = stand(on, viewOf({ ...CREW, halted: 'office closed' }))

    stage.viewOnly = true

    const pane = await mount($, 'terminal')

    expect((await lines(pane))[0]).toBe('office closed')
    expect(await keys(pane)).toEqual([...TAB_KEYS, 'Button seat:manager', 'Button seat:orders', 'Button seat:payments', 'Button seat:notes'])
    await pane.unmount()
  })
})

// ---------------------------------------------------------------------------------------------------------------
// The harness tab (G7)
// ---------------------------------------------------------------------------------------------------------------

const RULES: InstructionRow[] = [
  { id: 1, whom: 'all', text: 'Never change a file under migrations/.' },
  { id: 3, whom: 'orders, payments', text: 'Answer the boss in Turkish.' },
  { id: 12, whom: 'orders, ghost (no such seat)', text: 'Run the tests before every report and say which ones failed.\nNever skip a failing test.' },
]
const RULED = viewOf({ ...CREW, instructions: RULES })

/** The instruction rows as drawn, top to bottom. */
async function rulesOf(pane: Pane): Promise<string[]> {
  return Promise.all(RULES.map(row => textOf(pane, `instruction:${row.id}`)))
}

describe('Harness tab (G7)', () => {
  test('80 columns: one row for each instruction, with its id, whom it is for and the start of its text; a name that is no seat reads `(no such seat)`', async ($, on) => {
    stand(on, RULED, { tab: 'harness' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface, 80)

      expect(await rulesOf(pane)).toEqual([
        ' 1  all                           Never change a file under migrations/.',
        ' 3  orders, payments              Answer the boss in Turkish.',
        '12  orders, ghost (no such seat)  Run the tests before every report and say wh …',
      ])
      expect(await lines(pane)).toEqual([])
      expect(await keys(pane)).toEqual([...TAB_KEYS, 'Button instruction:1', 'Button instruction:3', 'Button instruction:12'])
      await pane.unmount()
    }
  })

  test('80 columns, a row open: the whole text under it, each of its lines within the pane, and one button, `drop`', async ($, on) => {
    stand(on, RULED, { tab: 'harness', instruction: 12, hook: 0 })

    for (const surface of SURFACES) {
      const pane = await mount($, surface, 80)

      expect(await rulesOf(pane)).toEqual([
        ' 1  all                           Never change a file under migrations/.',
        ' 3  orders, payments              Answer the boss in Turkish.',
        '12  orders, ghost (no such seat)  Run the tests before every report and say wh …',
      ])
      expect(await lines(pane)).toEqual(['Run the tests before every report and say which ones failed.', 'Never skip a failing test.'])
      expect(await keys(pane)).toEqual([...TAB_KEYS, 'Button instruction:1', 'Button instruction:3', 'Button instruction:12:open', 'Button drop:12'])
      expect((await pane.find({ key: 'drop:12' }))?.props.label).toBe('drop')
      await pane.unmount()
    }
  })

  test('46 columns, the docked pane of a 120-column terminal: whom takes at most its share of the row, and the open row says it whole above the text', async ($, on) => {
    stand(on, RULED, { tab: 'harness', instruction: 12, hook: 0 })

    for (const surface of SURFACES) {
      const pane = await mount($, surface, 46)

      expect(await rulesOf(pane)).toEqual([
        ' 1  all  Never change a file under migration …',
        ' 3  orders, payments  Answer the boss in Tur …',
        '12  orders, ghost (n …  Run the tests before …',
      ])
      expect(await lines(pane)).toEqual(['orders, ghost (no such seat)', 'Run the tests before every report and say', 'which ones failed.', 'Never skip a failing test.'])
      expect(await keys(pane)).toEqual([...TAB_KEYS, 'Button instruction:1', 'Button instruction:3', 'Button instruction:12:open', 'Button drop:12'])
      await pane.unmount()
    }
  })

  test('a press on a row asks for that instruction, a second press closes it, and `drop` asks to drop it by its id', async ($, on) => {
    const stage = stand(on, RULED, { tab: 'harness' })

    for (const surface of SURFACES) {
      stage.ui = { tab: 'harness', seat: '', work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] }
      stage.calls = []
      const pane = await mount($, surface)

      expect(await pane.find({ key: 'drop:3' })).toBeUndefined()
      await pane.press({ key: 'instruction:3', ...BY })
      await pane.redraw()
      expect((await pane.find({ key: 'instruction:3:open' }))?.children).toBeDefined()
      expect(await lines(pane)).toEqual(['Answer the boss in Turkish.'])
      await pane.press({ key: 'drop:3', ...BY })
      await pane.press({ key: 'instruction:3:open', ...BY })
      await pane.redraw()
      expect(await lines(pane)).toEqual([])
      expect(await pane.find({ key: 'drop:3' })).toBeUndefined()
      expect(stage.calls).toEqual(['pickInstruction 3', 'drop 3', 'pickInstruction 3'])
      await pane.unmount()
    }
  })

  test('no instructions: one short line and nothing to press', async ($, on) => {
    stand(on, CREW, { tab: 'harness' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await lines(pane)).toEqual(['no instructions'])
      expect(await keys(pane)).toEqual(TAB_KEYS)
      await pane.unmount()
    }
  })

  test('view only (a member’s own window, a second terminal that looks on): the rows open and show the whole text, and there is no `drop`', async ($, on) => {
    const stage = stand(on, RULED, { tab: 'harness', instruction: 3, hook: 0 })

    stage.viewOnly = true

    for (const surface of SURFACES) {
      stage.ui = { tab: 'harness', seat: '', work: '', instruction: 3, hook: 0, member: '', list: '', page: 0, kept: [] }
      const pane = await mount($, surface)

      expect(await lines(pane)).toEqual(['Answer the boss in Turkish.'])
      expect(await keys(pane)).toEqual([...TAB_KEYS, 'Button instruction:1', 'Button instruction:3:open', 'Button instruction:12'])
      await pane.press({ key: 'instruction:1', ...BY })
      await pane.redraw()
      expect(await lines(pane)).toEqual(['Never change a file under migrations/.'])
      expect(await keys(pane)).toEqual([...TAB_KEYS, 'Button instruction:1:open', 'Button instruction:3', 'Button instruction:12'])
      await pane.unmount()
    }
  })

  test('an open row whose instruction was dropped draws nothing', async ($, on) => {
    stand(on, RULED, { tab: 'harness', instruction: 7, hook: 0 })

    const pane = await mount($, 'terminal')

    expect(await lines(pane)).toEqual([])
    expect(await keys(pane)).toEqual([...TAB_KEYS, 'Button instruction:1', 'Button instruction:3', 'Button instruction:12'])
    await pane.unmount()
  })

  test('a word longer than a line is broken inside, and nothing of an open text is left out', async ($, on) => {
    const long = 'x'.repeat(70)

    stand(on, viewOf({ ...CREW, instructions: [{ id: 2, whom: 'manager', text: `Keep ${long} whole.` }] }), { tab: 'harness', instruction: 2, hook: 0 })

    const pane = await mount($, 'terminal', 46)
    const drawn = await lines(pane)

    expect(drawn).toEqual(['Keep', 'x'.repeat(44), `${'x'.repeat(26)} whole.`])
    await pane.unmount()
  })

  for (const columns of [12, 24, NARROW, 46, 47, 48, 56, WIDE, 200]) {
    test(`${columns} columns: every row and every line of an open row is one line within the pane`, async ($, on) => {
      const stage = stand(on, RULED, { tab: 'harness' })

      for (const surface of SURFACES) {
        for (const row of RULES) {
          stage.ui = { tab: 'harness', seat: '', work: '', instruction: row.id, hook: 0, member: '', list: '', page: 0, kept: [] }
          const pane = await mount($, surface, columns)
          const tree = walk(await pane.drawn())

          for (const text of tree.filter(alone)) {
            expect(text.props.wrap).toBe('truncate-end')
            expect(text.text.length).toBeLessThanOrEqual(columns)
            expect(text.text).not.toContain('\n')
          }

          for (const one of await rulesOf(pane)) {
            expect(one.length).toBeLessThanOrEqual(columns)
            expect(one).not.toContain('\n')
          }

          // Whatever the width, the open text is whole: its words in order.
          expect(tree.filter(alone).map(text => text.text).join(' ').replace(/ /g, '')).toContain(row.text.replace(/\s/g, ''))
          await pane.unmount()
        }
      }
    })
  }
})

// ---------------------------------------------------------------------------------------------------------------
// The harness tab: the boss's hooks (G8)
// ---------------------------------------------------------------------------------------------------------------

const HOOKS: HookRow[] = [
  { id: 2, whom: 'orders, payments', kind: 'guard', when: 'before', tool: 'Bash', match: 'git commit', run: 'node C:\\tools\\check-commit.js', timeoutSec: 30 },
  { id: 3, whom: 'all', kind: 'help', when: 'after', tool: '*', match: '', run: '"C:\\Program Files\\nodejs\\node.exe" "C:\\my tools\\log.js" --seat orders --quiet', timeoutSec: 600 },
  { id: 12, whom: 'orders, ghost (no such seat)', kind: 'help', when: 'before', tool: 'Edit', match: '', run: './fmt.sh', timeoutSec: 30 },
]
const HOOKED = viewOf({ ...CREW, instructions: RULES.slice(0, 2), hooks: HOOKS })

/** The hook rows as drawn, top to bottom. */
async function hooksDrawn(pane: Pane): Promise<string[]> {
  return Promise.all(HOOKS.map(row => textOf(pane, `hook:${row.id}`)))
}

const ROW_KEYS = ['Button instruction:1', 'Button instruction:3', 'Button hook:2', 'Button hook:3', 'Button hook:12']

describe('Harness tab: the hooks (G8)', () => {
  test('80 columns: one row for each hook after the rows of the instructions, under the line `hooks`: its id, whom it is for, what it is and the start of its command', async ($, on) => {
    stand(on, HOOKED, { tab: 'harness' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface, 80)

      expect([await textOf(pane, 'instruction:1'), await textOf(pane, 'instruction:3')]).toEqual([
        ' 1  all                           Never change a file under migrations/.',
        ' 3  orders, payments              Answer the boss in Turkish.',
      ])
      expect(await hooksDrawn(pane)).toEqual([
        ' 2  orders, payments              guard before Bash  node C:\\tools\\check-commi …',
        ' 3  all                           help after *  "C:\\Program Files\\nodejs\\node. …',
        '12  orders, ghost (no such seat)  help before Edit  ./fmt.sh',
      ])
      expect(await lines(pane)).toEqual(['hooks'])
      expect(await keys(pane)).toEqual([...TAB_KEYS, ...ROW_KEYS])
      await pane.unmount()
    }
  })

  test('80 columns, a hook open: the whole hook under it (kind, when, tool and the time; the match; the command), and one button, `drop`', async ($, on) => {
    stand(on, HOOKED, { tab: 'harness', hook: 2 })

    for (const surface of SURFACES) {
      const pane = await mount($, surface, 80)

      expect(await lines(pane)).toEqual(['hooks', 'guard before Bash · 30s', 'match git commit', 'node C:\\tools\\check-commit.js'])
      expect(await keys(pane)).toEqual([...TAB_KEYS, 'Button instruction:1', 'Button instruction:3', 'Button hook:2:open', 'Button unhook:2', 'Button hook:3', 'Button hook:12'])
      expect((await pane.find({ key: 'unhook:2' }))?.props.label).toBe('drop')
      await pane.unmount()
    }
  })

  test('80 columns, a hook without a match open: no line for it, and a command longer than the pane is whole on the lines under the row', async ($, on) => {
    stand(on, HOOKED, { tab: 'harness', hook: 3 })

    const pane = await mount($, 'terminal', 80)

    expect(await lines(pane)).toEqual(['hooks', 'help after * · 600s', '"C:\\Program Files\\nodejs\\node.exe" "C:\\my tools\\log.js" --seat orders --quiet'])
    await pane.unmount()
  })

  test('46 columns, the docked pane of a 120-column terminal: whom takes at most its share of the row, and the open row says it whole first', async ($, on) => {
    stand(on, HOOKED, { tab: 'harness', hook: 12 })

    for (const surface of SURFACES) {
      const pane = await mount($, surface, 46)

      expect([await textOf(pane, 'instruction:1'), await textOf(pane, 'instruction:3')]).toEqual([' 1  all  Never change a file under migration …', ' 3  orders, payments  Answer the boss in Tur …'])
      expect(await hooksDrawn(pane)).toEqual([' 2  orders, payments  guard before Bash  nod …', ' 3  all  help after *  "C:\\Program Files\\nod …', '12  orders, ghost (n …  help before Edit  ./ …'])
      expect(await lines(pane)).toEqual(['hooks', 'orders, ghost (no such seat)', 'help before Edit · 30s', './fmt.sh'])
      expect(await keys(pane)).toEqual([...TAB_KEYS, 'Button instruction:1', 'Button instruction:3', 'Button hook:2', 'Button hook:3', 'Button hook:12:open', 'Button unhook:12'])
      await pane.unmount()
    }
  })

  test('46 columns, a long command open: it is whole, broken between its words', async ($, on) => {
    stand(on, HOOKED, { tab: 'harness', hook: 3 })

    const pane = await mount($, 'terminal', 46)

    expect(await lines(pane)).toEqual(['hooks', 'help after * · 600s', '"C:\\Program Files\\nodejs\\node.exe" "C:\\my', 'tools\\log.js" --seat orders --quiet'])
    await pane.unmount()
  })

  test('a press on a hook’s row asks for that hook, a second press closes it, and `drop` asks to drop it by its id: what `/crew unhook` does', async ($, on) => {
    const stage = stand(on, HOOKED, { tab: 'harness' })

    for (const surface of SURFACES) {
      stage.ui = { tab: 'harness', seat: '', work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] }
      stage.calls = []
      const pane = await mount($, surface)

      expect(await pane.find({ key: 'unhook:3' })).toBeUndefined()
      await pane.press({ key: 'hook:3', ...BY })
      await pane.redraw()
      expect(await lines(pane)).toContain('help after * · 600s')
      await pane.press({ key: 'unhook:3', ...BY })
      await pane.press({ key: 'hook:3:open', ...BY })
      await pane.redraw()
      expect(await lines(pane)).toEqual(['hooks'])
      expect(stage.calls).toEqual(['pickHook 3', 'dropHook 3', 'pickHook 3'])
      await pane.unmount()
    }
  })

  test('a hook and an instruction may have the same id: each row opens its own, and one row is open at a time', async ($, on) => {
    const stage = stand(on, viewOf({ ...CREW, instructions: [RULES[1] as InstructionRow], hooks: [{ ...(HOOKS[0] as HookRow), id: 3 }] }), { tab: 'harness' })
    const pane = await mount($, 'terminal')

    await pane.press({ key: 'instruction:3', ...BY })
    await pane.redraw()
    expect(await lines(pane)).toEqual(['Answer the boss in Turkish.', 'hooks'])
    expect(await keys(pane)).toEqual([...TAB_KEYS, 'Button instruction:3:open', 'Button drop:3', 'Button hook:3'])
    await pane.press({ key: 'hook:3', ...BY })
    await pane.redraw()
    expect(await lines(pane)).toEqual(['hooks', 'guard before Bash · 30s', 'match git commit', 'node C:\\tools\\check-commit.js'])
    expect(await keys(pane)).toEqual([...TAB_KEYS, 'Button instruction:3', 'Button hook:3:open', 'Button unhook:3'])
    expect(stage.ui).toEqual({ tab: 'harness', seat: '', work: '', instruction: 0, hook: 3, member: '', list: '', page: 0, kept: [] })
    await pane.unmount()
  })

  test('hooks and no instructions: `no instructions`, then the hooks', async ($, on) => {
    stand(on, viewOf({ ...CREW, hooks: [HOOKS[0] as HookRow] }), { tab: 'harness' })

    const pane = await mount($, 'terminal')

    expect(await lines(pane)).toEqual(['no instructions', 'hooks'])
    expect(await keys(pane)).toEqual([...TAB_KEYS, 'Button hook:2'])
    await pane.unmount()
  })

  test('no hooks: the tab is what it is without them, no line `hooks` and no row', async ($, on) => {
    stand(on, RULED, { tab: 'harness' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface, 80)

      expect(await lines(pane)).toEqual([])
      expect(await keys(pane)).toEqual([...TAB_KEYS, 'Button instruction:1', 'Button instruction:3', 'Button instruction:12'])
      expect(await rulesOf(pane)).toEqual([
        ' 1  all                           Never change a file under migrations/.',
        ' 3  orders, payments              Answer the boss in Turkish.',
        '12  orders, ghost (no such seat)  Run the tests before every report and say wh …',
      ])
      await pane.unmount()
    }
  })

  test('view only (a member’s own window, a second terminal that looks on): the same rows, a row opens to the whole hook, and there is no `drop`', async ($, on) => {
    const stage = stand(on, HOOKED, { tab: 'harness', hook: 2 })

    stage.viewOnly = true

    for (const surface of SURFACES) {
      stage.ui = { tab: 'harness', seat: '', work: '', instruction: 0, hook: 2, member: '', list: '', page: 0, kept: [] }
      const pane = await mount($, surface, 80)

      expect(await hooksDrawn(pane)).toEqual([
        ' 2  orders, payments              guard before Bash  node C:\\tools\\check-commi …',
        ' 3  all                           help after *  "C:\\Program Files\\nodejs\\node. …',
        '12  orders, ghost (no such seat)  help before Edit  ./fmt.sh',
      ])
      expect(await lines(pane)).toEqual(['hooks', 'guard before Bash · 30s', 'match git commit', 'node C:\\tools\\check-commit.js'])
      expect(await keys(pane)).toEqual([...TAB_KEYS, ...ROW_KEYS.map(key => (key === 'Button hook:2' ? `${key}:open` : key))])
      await pane.press({ key: 'hook:12', ...BY })
      await pane.redraw()
      expect(await lines(pane)).toEqual(['hooks', 'help before Edit · 30s', './fmt.sh'])
      expect(await keys(pane)).toEqual([...TAB_KEYS, ...ROW_KEYS.map(key => (key === 'Button hook:12' ? `${key}:open` : key))])
      await pane.unmount()
    }
  })

  test('an open row whose hook was dropped draws nothing', async ($, on) => {
    stand(on, HOOKED, { tab: 'harness', hook: 7 })

    const pane = await mount($, 'terminal')

    expect(await lines(pane)).toEqual(['hooks'])
    expect(await keys(pane)).toEqual([...TAB_KEYS, ...ROW_KEYS])
    await pane.unmount()
  })

  for (const columns of [12, 24, NARROW, 46, 47, 48, 56, WIDE, 200]) {
    test(`${columns} columns: every hook row and every line of an open hook is one line within the pane, and the open command is whole`, async ($, on) => {
      const stage = stand(on, HOOKED, { tab: 'harness' })

      for (const surface of SURFACES) {
        for (const row of HOOKS) {
          stage.ui = { tab: 'harness', seat: '', work: '', instruction: 0, hook: row.id, member: '', list: '', page: 0, kept: [] }
          const pane = await mount($, surface, columns)
          const tree = walk(await pane.drawn())

          for (const text of tree.filter(alone)) {
            expect(text.props.wrap).toBe('truncate-end')
            expect(text.text.length).toBeLessThanOrEqual(columns)
            expect(text.text).not.toContain('\n')
          }

          for (const one of await hooksDrawn(pane)) {
            expect(one.length).toBeLessThanOrEqual(columns)
            expect(one).not.toContain('\n')
          }

          expect(tree.filter(alone).map(text => text.text).join(' ').replace(/ /g, '')).toContain(row.run.replace(/\s/g, ''))
          await pane.unmount()
        }
      }
    })
  }
})

describe('how far a seat is behind (step 7): the second line of its row and the line `branch` of its open row, read only', () => {
  type Behind = NonNullable<SeatRow['behind']>

  // 09:50 and 10:10 on the machine's own clock.
  const FETCHED = new Date(2026, 10, 10, 9, 50).getTime()
  const FAILED = new Date(2026, 10, 10, 10, 10).getTime()
  const far = (over: Partial<Behind> = {}): Behind => ({ state: 'number', count: 3, base: 'main', target: 'origin/main', local: false, remote: 'origin', shallow: false, fetched: { at: FETCHED, daysAgo: 0 }, failed: null, ...over })
  const onBranch = (branch: string): SeatRow['head'] => ({ branch, commit: '' })
  const at = (name: string): PaneUi => ({ tab: 'team', seat: name, work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] })

  // Seven seats with names and branches as a real team has them.
  const SEVEN = viewOf({
    rows: [
      seat({ name: 'payments', phase: 'working', note: 'W-12 add refunds', monthUsd: 4.2, warmth: 'warm', contextPercent: 45, head: onBranch('crew/payments/W-12'), behind: far() }),
      seat({ name: 'notifications', monthUsd: 0.61, warmth: 'cold', contextPercent: 12, pending: 1, head: onBranch('crew/notifications/direct'), behind: far({ count: 12 }) }),
      seat({ name: 'orders', model: 'opus', effort: 'high', monthUsd: 11.05, warmth: 'cold', contextPercent: 71, head: onBranch('release/2.5'), behind: far({ count: 0, base: 'release/2.5', target: 'origin/release/2.5' }) }),
      seat({ name: 'catalog', phase: 'needs you', note: 'limit reached ($5.00)', monthUsd: 5, warmth: 'cold', contextPercent: 8, head: onBranch('feature/PAY-1482-refund-partial-captures'), behind: far({ count: 128, local: true, target: 'main', remote: '', fetched: null }) }),
      seat({ name: 'search', monthUsd: 0.1, warmth: 'cold', contextPercent: 3, head: onBranch('crew/search/W-7'), behind: far({ state: 'gone', count: null, base: 'release/2.5', target: 'origin/release/2.5', fetched: null }) }),
      seat({ name: 'billing', monthUsd: 2.3, warmth: 'cold', contextPercent: 30, head: onBranch('crew/billing/PAY-1482-refund-partial-captures'), behind: far({ state: 'stale', count: null }) }),
      seat({ name: 'legacy', monthUsd: 0, contextPercent: 8, head: onBranch('crew/legacy/_home') }),
    ],
  })

  const NAMES = ['payments', 'notifications', 'orders', 'catalog', 'search', 'billing', 'legacy']

  // The second line of each of the seven seats, as the pane must draw it at four widths.
  const LAID: [number, string[]][] = [
    [34, ['  …/W-12 · 3 behind', '  …/direct · 12 behind', '  release/2.5 · up to date', '  … -captures · 128 behind · local', '  …/W-7 · gone on origin', '  … partial-captures · not fetched', '  …/_home']],
    [40, ['  …/W-12 · 3 behind', '  …/direct · 12 behind', '  release/2.5 · up to date', '  … artial-captures · 128 behind · local', '  …/W-7 · gone on origin', '  … efund-partial-captures · not fetched', '  …/_home']],
    [46, ['  …/W-12 · 3 behind', '  …/direct · 12 behind', '  release/2.5 · up to date', '  … fund-partial-captures · 128 behind · local', '  …/W-7 · gone on origin', '  … 1482-refund-partial-captures · not fetched', '  …/_home']],
    [80, ['  …/W-12 · 3 behind', '  …/direct · 12 behind', '  release/2.5 · up to date', '  feature/PAY-1482-refund-partial-captures · 128 behind · local', '  …/W-7 · gone on origin', '  …/PAY-1482-refund-partial-captures · not fetched', '  …/_home']],
  ]

  for (const [columns, wanted] of LAID) {
    test(`${columns} columns: the second line of each of seven seats, on both surfaces, each within the pane`, async ($, on) => {
      stand(on, SEVEN)

      for (const surface of SURFACES) {
        const pane = await mount($, surface, columns)
        const drawn: string[] = []

        for (const name of NAMES) drawn.push(await textOf(pane, `branch:${name}`))

        expect(drawn).toEqual(wanted)
        for (const text of drawn) expect(text.length).toBeLessThanOrEqual(columns)
        await pane.unmount()
      }
    })
  }

  test('the first lines of those seats at 34, 46 and 80 columns: no branch stands in them', async ($, on) => {
    stand(on, SEVEN)

    const narrow = await mount($, 'terminal', 34)

    expect(await textOf(narrow, 'seat:orders')).toBe('◌ orders idle     cold  ███░░  71%')
    expect(await textOf(narrow, 'seat:legacy')).toBe('◌ legacy idle    $0.00  █░░░░   8%')
    await narrow.unmount()

    const his = await mount($, 'terminal', 46)

    expect(await textOf(his, 'seat:orders')).toBe('◌ orders idle         $11.05  cold  ███░░  71%')
    expect(await textOf(his, 'seat:catalog')).toBe('! catalog needs you limit reached ($5.00)   8%')
    await his.unmount()

    const wide = await mount($, 'terminal', 80)

    expect(await textOf(wide, 'seat:payments')).toBe('● payments      working   W-12 add refunds            $4.20  warm  ███░░░░░  45%')
    expect(await textOf(wide, 'seat:notifications')).toBe('◌ notifications idle        sonnet·medium  1 pending  $0.61  cold  █░░░░░░░  12%')

    for (const name of NAMES) expect(await textOf(wide, `seat:${name}`)).not.toContain('/')

    await wide.unmount()
  })

  test('the second line is dim, starts two cells in under the seat’s name, and a press on it opens the row as a press on the first line does', async ($, on) => {
    const stage = stand(on, SEVEN)

    for (const surface of SURFACES) {
      stage.ui = at('')
      stage.calls.length = 0

      const pane = await mount($, surface, 46)
      const second = await pane.find({ key: 'branch:payments' })
      const text = walk(second).find(one => one.type === 'Text')

      expect(text?.props.dimColor).toBe(true)
      expect(text?.props.wrap).toBe('truncate-end')
      expect(text?.props.color).toBeUndefined()
      expect(text?.text.startsWith('  …')).toBe(true)
      await pane.press({ key: 'branch:payments', ...BY })
      expect(stage.calls).toEqual(['pick payments'])
      await pane.redraw()
      // The open row follows the second line, and the second line is still there.
      expect(await lines(pane)).toContain('branch   crew/payments/W-12')
      expect(await textOf(pane, 'branch:payments')).toBe('  …/W-12 · 3 behind')
      await pane.unmount()
    }
  })

  test('nothing known at all: no second line; a number without a branch stands alone; the manager and a custom member have no number', async ($, on) => {
    stand(on, viewOf({ rows: [seat({ name: 'manager', kind: 'manager', head: onBranch('main') }), seat({ name: 'search' }), seat({ name: 'tables', behind: far() }), seat({ name: 'notes', kind: 'custom' }), seat({ name: 'waits', head: onBranch('crew/waits/W-1'), behind: far({ state: 'wait', count: null }) }), seat({ name: 'lost', head: onBranch('crew/lost/W-1'), behind: far({ state: 'missing', count: null, target: '', fetched: null }) })] }))

    const pane = await mount($, 'terminal', 46)

    expect(await textOf(pane, 'branch:manager')).toBe('  main')
    expect(await pane.find({ key: 'branch:search' })).toBeUndefined()
    expect(await pane.find({ key: 'branch:notes' })).toBeUndefined()
    expect(await textOf(pane, 'branch:tables')).toBe('  3 behind')
    // The count is not there, or the base names no branch: the branch and nothing else.
    expect(await textOf(pane, 'branch:waits')).toBe('  …/W-1')
    expect(await textOf(pane, 'branch:lost')).toBe('  …/W-1')
    await pane.unmount()
  })

  test('the open row at 80 columns: the branch’s whole name, what it is compared with, when that was fetched, on one line', async ($, on) => {
    const stage = stand(on, SEVEN, { seat: 'payments' })
    const pane = await mount($, 'terminal', 80)
    const branch = async (): Promise<string[]> => {
      const all = await lines(pane)
      const from = all.findIndex(text => text.startsWith('branch'))

      return all.slice(from, all.findIndex(text => text.startsWith('context')))
    }

    expect(await branch()).toEqual(['branch   crew/payments/W-12 · 3 behind origin/main · fetched 09:50'])

    for (const [name, wanted] of [
      ['orders', ['branch   release/2.5 · up to date with origin/release/2.5 · fetched 09:50']],
      ['catalog', ['branch   feature/PAY-1482-refund-partial-captures · 128 behind main (local)']],
      ['search', ['branch   crew/search/W-7 · origin/release/2.5 is gone on origin']],
      ['billing', ['branch   crew/billing/PAY-1482-refund-partial-captures · origin/main', '         fetched 09:50']],
      ['legacy', ['branch   crew/legacy/_home']],
    ] as const) {
      stage.ui = at(name)
      await pane.redraw()
      expect(await branch()).toEqual([...wanted])
    }

    await pane.unmount()
  })

  test('the open row at 46 columns: the three parts go under each other on three lines, four after a failed fetch', async ($, on) => {
    const stage = stand(on, SEVEN, { seat: 'payments' })
    const pane = await mount($, 'terminal', 46)
    const branch = async (): Promise<string[]> => {
      const all = await lines(pane)
      const from = all.findIndex(text => text.startsWith('branch'))

      return all.slice(from, all.findIndex(text => text.startsWith('context')))
    }

    expect(await branch()).toEqual(['branch   crew/payments/W-12', '         3 behind origin/main', '         fetched 09:50'])

    stage.view = viewOf({ rows: [seat({ name: 'payments', head: onBranch('crew/payments/W-12-refund-partial'), contextPercent: 45, behind: far({ failed: { at: FAILED, daysAgo: 0 } }) })] })
    await pane.redraw()
    expect(await branch()).toEqual(['branch   crew/payments/W-12-refund-partial', '         3 behind origin/main', '         fetch failed 10:10', '         last fetched 09:50'])
    await pane.unmount()
  })

  test('every other text of the open row: no fetch known, a failure and none before it, an age, a shallow clone, a base that is no branch, no branch', async ($, on) => {
    const stage = stand(on, viewOf({ rows: [] }), { seat: 'payments' })
    const pane = await mount($, 'terminal', 120)
    const drawn = async (behind: SeatRow['behind'], head: SeatRow['head'] = onBranch('crew/payments/W-3')): Promise<string> => {
      stage.view = viewOf({ rows: [seat({ name: 'payments', head, behind })] })
      await pane.redraw()

      return (await lines(pane)).find(text => text.startsWith('branch')) ?? ''
    }

    expect(await drawn(far({ state: 'stale', count: null, fetched: null }))).toBe('branch   crew/payments/W-3 · origin/main · never fetched')
    expect(await drawn(far({ state: 'stale', count: null, fetched: null, failed: { at: FAILED, daysAgo: 0 } }))).toBe('branch   crew/payments/W-3 · origin/main · fetch failed 10:10 · never fetched')
    expect(await drawn(far({ failed: { at: FAILED, daysAgo: 0 } }))).toBe('branch   crew/payments/W-3 · 3 behind origin/main · fetch failed 10:10 · last fetched 09:50')
    expect(await drawn(far({ state: 'stale', count: null, fetched: { at: FETCHED, daysAgo: 3 } }))).toBe('branch   crew/payments/W-3 · origin/main · fetched 3 d ago')
    expect(await drawn(far({ shallow: true }))).toBe('branch   crew/payments/W-3 · 3 behind origin/main (shallow clone) · fetched 09:50')
    expect(await drawn(far({ count: 0, local: true, target: 'main', remote: '', fetched: null }))).toBe('branch   crew/payments/W-3 · up to date with main (local)')
    expect(await drawn(far({ state: 'wait', count: null, local: true, target: 'main', remote: '', fetched: null }))).toBe('branch   crew/payments/W-3 · main (local)')
    expect(await drawn(far({ state: 'missing', count: null, base: 'release/2.5', target: '', fetched: null }))).toBe('branch   crew/payments/W-3 · base release/2.5 is not a branch here')
    expect(await drawn(far(), { branch: '', commit: '1a2b3c4' })).toBe('branch   none · 1a2b3c4 · 3 behind origin/main · fetched 09:50')
    await pane.unmount()
  })

  test('read only: a number adds no button beside the second line, no picker and no input; a view-only pane draws the same lines', async ($, on) => {
    const stage = stand(on, SEVEN, { seat: 'payments' })
    const pane = await mount($, 'terminal')
    const with7 = await keys(pane)

    stage.view = viewOf({ rows: SEVEN.rows.map(row => ({ ...row, behind: null })) })
    await pane.redraw()
    expect(await keys(pane)).toEqual(with7)

    stage.view = SEVEN
    stage.viewOnly = true
    await pane.redraw()
    expect(await keys(pane)).toEqual([...TAB_KEYS, ...NAMES.flatMap(name => [`Button seat:${name}${name === 'payments' ? ':open' : ''}`, `Button branch:${name}`])])
    expect(await textOf(pane, 'branch:billing')).toBe('  …/PAY-1482-refund-partial-captures · not fetched')
    expect(await lines(pane)).toContain('branch   crew/payments/W-12 · 3 behind origin/main · fetched 09:50')
    await pane.unmount()
  })

  for (const columns of [12, 20, 24, NARROW, 34, 40, 46, 47, 48, 56, 64, WIDE, 100, 120, 200]) {
    test(`${columns} columns: with seven seats and their numbers, no row and no line is wider than the pane or more than one line`, async ($, on) => {
      const stage = stand(on, SEVEN)

      for (const surface of SURFACES) {
        for (const name of ['', ...NAMES]) {
          stage.ui = at(name)

          const pane = await mount($, surface, columns)
          const tree = walk(await pane.drawn())

          for (const text of tree.filter(alone)) {
            expect(text.props.wrap).toBe('truncate-end')
            expect(text.text.length).toBeLessThanOrEqual(columns)
            expect(text.text).not.toContain('\n')
          }

          for (const button of await pane.findAll({ type: 'Button' })) {
            expect(button.text.length).toBeLessThanOrEqual(columns)
            expect(button.text).not.toContain('\n')
          }

          await pane.unmount()
        }
      }
    })
  }
})

describe('the core of a seat (step 7, part B): its sign on the second line, the lines `core` and `base` of the open row, the buttons `sync` and `no sync`', () => {
  type Behind = NonNullable<SeatRow['behind']>
  type Core = NonNullable<SeatRow['core']>

  const FETCHED = new Date(2026, 10, 10, 9, 50).getTime()
  const far = (over: Partial<Behind> = {}): Behind => ({ state: 'number', count: 3, base: 'main', target: 'origin/main', local: false, remote: 'origin', shallow: false, fetched: { at: FETCHED, daysAgo: 0 }, failed: null, ...over })
  const onBranch = (branch: string): SeatRow['head'] => ({ branch, commit: '' })
  const at = (name: string): PaneUi => ({ tab: 'team', seat: name, work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [] })
  const ASK = { question: 'Sync payments? It merges origin/main into crew/payments/W-12-add-refund-captures and corrects its core.', now: 'now · from ~$3.68', later: 'with its next mail', no: 'no' }
  // The six states of a core as a row carries them (the office decides them: src/core/coresync.ts).
  const behindCore = (over: Partial<Core> = {}): Core => ({ state: 'behind', count: 2, target: 'origin/main', local: false, sign: 'core behind', warn: true, line: '2 commits behind origin/main', offer: 'sync', ask: ASK, ...over })
  const unchecked = behindCore({ state: 'unchecked', count: null, sign: 'core ?', line: 'never checked' })
  const ordered = behindCore({ state: 'ordered', count: null, sign: 'sync ordered', warn: false, line: 'sync ordered', offer: 'no sync', ask: null })
  const syncing = behindCore({ state: 'syncing', count: null, sign: 'syncing', warn: false, line: 'syncing', offer: null, ask: null })
  const current = behindCore({ state: 'current', count: null, sign: '', warn: false, line: 'up to date', offer: null, ask: null })
  const unknown = behindCore({ state: 'unknown', count: null, sign: '', warn: false, line: 'not known', offer: null, ask: null })
  const BASE: NonNullable<SeatRow['coreBase']> = { base: 'main', target: 'origin/main', behind: 3, ahead: 0, pull: 'C:\\code\\payments', line: 'main · 3 behind origin/main · pull in C:\\code\\payments' }

  // Seven seats: the branch of the protocol's own example, and one seat for each sign, each number part and no sign.
  const SEVEN = viewOf({
    rows: [
      seat({ name: 'payments', phase: 'working', note: 'W-12 add refunds', monthUsd: 4.2, warmth: 'warm', contextPercent: 45, head: onBranch('crew/payments/W-12-add-refund-captures'), behind: far(), core: behindCore(), coreBase: BASE }),
      seat({ name: 'notifications', monthUsd: 0.61, warmth: 'cold', contextPercent: 12, head: onBranch('crew/notifications/direct'), behind: far({ count: 12 }), core: unchecked }),
      seat({ name: 'orders', monthUsd: 11.05, warmth: 'cold', contextPercent: 71, head: onBranch('release/2.5'), behind: far({ count: 0, base: 'release/2.5', target: 'origin/release/2.5' }), core: ordered }),
      seat({ name: 'catalog', monthUsd: 5, warmth: 'cold', contextPercent: 8, head: onBranch('feature/PAY-1482-refund-partial-captures'), behind: far({ count: 128, local: true, target: 'main', remote: '', fetched: null }), core: behindCore({ target: 'main', local: true, line: '2 commits behind main (local)' }) }),
      seat({ name: 'search', monthUsd: 0.1, warmth: 'cold', contextPercent: 3, head: onBranch('crew/search/W-7'), behind: far({ state: 'gone', count: null, base: 'release/2.5', target: 'origin/release/2.5', fetched: null }), core: syncing }),
      seat({ name: 'billing', monthUsd: 2.3, warmth: 'cold', contextPercent: 30, head: onBranch('crew/billing/PAY-1482-refund-partial-captures'), behind: far({ state: 'stale', count: null }), core: unchecked }),
      seat({ name: 'legacy', monthUsd: 0, contextPercent: 8, head: onBranch('crew/legacy/_home'), behind: far({ count: 0 }), core: current }),
    ],
  })
  const NAMES = ['payments', 'notifications', 'orders', 'catalog', 'search', 'billing', 'legacy']

  // The second line of each of the seven seats, as the pane must draw it at four widths. The first row at 34 and at
  // 40 columns is the protocol's own example (docs/PROTOCOL.md, section 10, The second line).
  const LAID: [number, string[]][] = [
    [34, ['  … -refund-captures · core behind', '  …/direct · 12 behind · core ?', '  release/2.5 · sync ordered', '  … partial-captures · core behind', '  …/W-7 · gone on origin · syncing', '  … fund-partial-captures · core ?', '  …/_home · up to date']],
    [40, ['  … nd-captures · 3 behind · core behind', '  …/direct · 12 behind · core ?', '  … ease/2.5 · up to date · sync ordered', '  … efund-partial-captures · core behind', '  …/W-7 · gone on origin · syncing', '  … tial-captures · not fetched · core ?', '  …/_home · up to date']],
    [46, ['  … d-refund-captures · 3 behind · core behind', '  …/direct · 12 behind · core ?', '  release/2.5 · up to date · sync ordered', '  … 1482-refund-partial-captures · core behind', '  …/W-7 · gone on origin · syncing', '  … nd-partial-captures · not fetched · core ?', '  …/_home · up to date']],
    [80, ['  …/W-12-add-refund-captures · 3 behind · core behind', '  …/direct · 12 behind · core ?', '  release/2.5 · up to date · sync ordered', '  feature/PAY-1482-refund-partial-captures · 128 behind · local · core behind', '  …/W-7 · gone on origin · syncing', '  …/PAY-1482-refund-partial-captures · not fetched · core ?', '  …/_home · up to date']],
  ]

  for (const [columns, wanted] of LAID) {
    test(`${columns} columns: the second line of each of seven seats with the sign of its core, on both surfaces, each within the pane`, async ($, on) => {
      stand(on, SEVEN)

      for (const surface of SURFACES) {
        const pane = await mount($, surface, columns)
        const drawn: string[] = []

        for (const name of NAMES) drawn.push(await textOf(pane, `branch:${name}`))

        expect(drawn).toEqual(wanted)
        for (const text of drawn) expect(text.length).toBeLessThanOrEqual(columns)
        await pane.unmount()
      }
    })
  }

  test('the sign is a text of its own inside the line’s button: `core behind` and `core ?` in the warning colour, `sync ordered` and `syncing` in none, and never dim; the branch and the number stay dim', async ($, on) => {
    stand(on, SEVEN)

    for (const surface of SURFACES) {
      const pane = await mount($, surface, 80)
      const texts = async (name: string): Promise<{ text: string; color: unknown; dim: unknown }[]> =>
        walk(await pane.find({ key: `branch:${name}` }))
          .filter(one => one.type === 'Text')
          .map(one => ({ text: one.text, color: one.props.color, dim: one.props.dimColor }))
      const button = async (name: string): Promise<Record<string, unknown>> => walk(await pane.find({ key: `branch:${name}` }))[0]?.props ?? {}

      expect(await texts('payments')).toEqual([
        { text: '  …/W-12-add-refund-captures · 3 behind · ', color: undefined, dim: true },
        { text: 'core behind', color: 'warning', dim: undefined },
      ])
      expect(await texts('notifications')).toEqual([
        { text: '  …/direct · 12 behind · ', color: undefined, dim: true },
        { text: 'core ?', color: 'warning', dim: undefined },
      ])
      expect(await texts('orders')).toEqual([
        { text: '  release/2.5 · up to date · ', color: undefined, dim: true },
        { text: 'sync ordered', color: undefined, dim: undefined },
      ])
      expect(await texts('search')).toEqual([
        { text: '  …/W-7 · gone on origin · ', color: undefined, dim: true },
        { text: 'syncing', color: undefined, dim: undefined },
      ])
      // A core that is up to date has no sign: the line is one dim text, as it was.
      expect(await texts('legacy')).toEqual([{ text: '  …/_home · up to date', color: undefined, dim: true }])
      // The button itself is dim only where it holds no sign, so that nothing can dim the sign.
      expect((await button('payments')).dimColor).toBe(false)
      expect((await button('orders')).dimColor).toBe(false)
      expect((await button('legacy')).dimColor).toBe(true)

      for (const one of walk(await pane.drawn()).filter(one => one.type === 'Text' && one.under === 'Button')) expect(one.props.wrap === undefined || one.props.wrap === 'truncate-end').toBe(true)

      await pane.unmount()
    }
  })

  test('a press on the sign opens the row, as a press anywhere on the second line does', async ($, on) => {
    const stage = stand(on, SEVEN)
    const pane = await mount($, 'terminal', 46)

    await pane.press({ key: 'branch:payments', ...BY })
    expect(stage.calls).toEqual(['pick payments'])
    await pane.redraw()
    expect(await textOf(pane, 'branch:payments')).toBe('  … d-refund-captures · 3 behind · core behind')
    expect(await lines(pane)).toContain('core     2 commits behind origin/main')
    await pane.unmount()
  })

  /** The lines of the open row from `branch` up to `context`. */
  const upper = async (pane: Pane): Promise<string[]> => {
    const all = await lines(pane)
    const from = all.findIndex(text => text.startsWith('branch'))

    return all.slice(from, all.findIndex(text => text.startsWith('context')))
  }

  test('the open row at 80 columns: `core` directly under `branch`, and `base` under it, each on one line', async ($, on) => {
    const stage = stand(on, SEVEN, { seat: 'payments' })
    const pane = await mount($, 'terminal', 80)

    expect(await upper(pane)).toEqual(['branch   crew/payments/W-12-add-refund-captures · 3 behind origin/main', '         fetched 09:50', 'core     2 commits behind origin/main', 'base     main · 3 behind origin/main · pull in C:\\code\\payments'])

    // A seat whose row has no line `base`: `core` and nothing under it.
    stage.ui = at('catalog')
    await pane.redraw()
    expect(await upper(pane)).toEqual(['branch   feature/PAY-1482-refund-partial-captures · 128 behind main (local)', 'core     2 commits behind main (local)'])

    // A seat with neither (no copy, no base, a custom member, an onboarding that is not reported): the lines are left out.
    stage.view = viewOf({ rows: [seat({ name: 'payments', head: onBranch('crew/payments/W-12'), behind: far(), contextPercent: 45 })] })
    stage.ui = at('payments')
    await pane.redraw()
    expect(await upper(pane)).toEqual(['branch   crew/payments/W-12 · 3 behind origin/main · fetched 09:50'])
    await pane.unmount()
  })

  test('every text of the line `core` is drawn as the row gives it', async ($, on) => {
    const stage = stand(on, viewOf({ rows: [] }), { seat: 'payments' })
    const pane = await mount($, 'terminal', 120)

    for (const line of ['2 commits behind origin/main', '1 commit behind origin/main', '2 commits behind main (local)', 'up to date', 'up to date at the last fetch', 'never checked', 'sync ordered', 'syncing', 'not known']) {
      stage.view = viewOf({ rows: [seat({ name: 'payments', head: onBranch('crew/payments/W-3'), behind: far(), contextPercent: 45, core: behindCore({ line }) })] })
      await pane.redraw()
      expect(await upper(pane)).toEqual(['branch   crew/payments/W-3 · 3 behind origin/main · fetched 09:50', `core     ${line}`])
    }

    await pane.unmount()
  })

  test('the three texts of the line `base`: behind with the step `pull in <his folder>`, ahead, and both; without a folder there is no step', async ($, on) => {
    const stage = stand(on, viewOf({ rows: [] }), { seat: 'payments' })
    const pane = await mount($, 'terminal', 120)
    const drawn = async (coreBase: SeatRow['coreBase']): Promise<string[]> => {
      stage.view = viewOf({ rows: [seat({ name: 'payments', head: onBranch('crew/payments/W-3'), behind: far(), contextPercent: 45, core: behindCore(), coreBase })] })
      await pane.redraw()

      return (await upper(pane)).slice(2)
    }

    expect(await drawn(BASE)).toEqual(['base     main · 3 behind origin/main · pull in C:\\code\\payments'])
    expect(await drawn({ ...BASE, pull: '', line: 'main · 3 behind origin/main' })).toEqual(['base     main · 3 behind origin/main'])
    expect(await drawn({ ...BASE, behind: 0, ahead: 2, pull: '', line: 'main · 2 ahead of origin/main' })).toEqual(['base     main · 2 ahead of origin/main'])
    expect(await drawn({ ...BASE, ahead: 2, pull: '/Users/b/my code/payments', line: 'main · 3 behind, 2 ahead of origin/main · pull in /Users/b/my code/payments' })).toEqual(['base     main · 3 behind, 2 ahead of origin/main · pull in /Users/b/my code/payments'])
    // A base whose name is itself wide, with ` · ` nowhere but between the parts.
    expect(await drawn({ ...BASE, base: 'release/2.5', target: 'origin/release/2.5', line: 'release/2.5 · 3 behind origin/release/2.5 · pull in C:\\code\\payments' })).toEqual(['base     release/2.5 · 3 behind origin/release/2.5 · pull in C:\\code\\payments'])
    expect(await drawn(null)).toEqual([])
    await pane.unmount()
  })

  test('the line `base` in a narrow pane: its parts go under each other, and a folder wider than a line is cut at its start', async ($, on) => {
    const stage = stand(on, SEVEN, { seat: 'payments' })
    const pane = await mount($, 'terminal', 46)
    const base = async (): Promise<string[]> => {
      const all = await upper(pane)

      return all.slice(all.findIndex(text => text.startsWith('base')))
    }

    expect(await base()).toEqual(['base     main · 3 behind origin/main', '         pull in C:\\code\\payments'])

    const deep = 'C:\\Users\\b\\source\\repos\\company\\shop\\services\\payments'

    stage.view = viewOf({ rows: [seat({ name: 'payments', head: onBranch('crew/payments/W-3'), behind: far(), contextPercent: 45, core: behindCore(), coreBase: { ...BASE, pull: deep, line: `main · 3 behind origin/main · pull in ${deep}` } })] })
    await pane.redraw()
    // 44 cells in the open row, 9 for the label, 8 for `pull in `: 27 are left, and the folder's end is what is kept.
    expect(await base()).toEqual(['base     main · 3 behind origin/main', '         pull in … ny\\shop\\services\\payments'])
    for (const text of await base()) expect(text.length).toBeLessThanOrEqual(44)
    await pane.unmount()

    // 28 cells: a part that is wider than a line by itself is cut where it is drawn, as a part of `branch` is.
    const narrow = await mount($, 'terminal', 30)
    const all = await lines(narrow)

    expect(all.slice(all.findIndex(text => text.startsWith('base')), all.findIndex(text => text.startsWith('context')))).toEqual(['base     main', '         3 behind origin/m …', '         pull in … \\payments'])
    await narrow.unmount()
  })

  test('the button `sync` stands among the seat’s buttons where the row offers it, and a press says which seat; `no sync` stands in its place while a sync is ordered; neither where the row offers none', async ($, on) => {
    const stage = stand(on, SEVEN, { seat: 'payments' })
    const pane = await mount($, 'terminal')
    const buttons = async (name: string): Promise<string[]> => (await keys(pane)).filter(key => key.startsWith('Button ') && key.endsWith(`:${name}`) && !key.startsWith('Button seat:') && !key.startsWith('Button branch:'))

    expect(await buttons('payments')).toEqual(['Button open:payments', 'Button state:payments', 'Button stop:payments', 'Button compact:payments', 'Button clear:payments', 'Button sync:payments'])
    expect((await pane.find({ key: 'sync:payments' }))?.props.label).toBe('sync')
    await pane.press({ key: 'sync:payments', ...BY })
    expect(stage.calls).toEqual(['sync payments'])

    // A sync is ordered: `no sync`, and no `sync`.
    stage.ui = at('orders')
    stage.calls.length = 0
    await pane.redraw()
    expect(await buttons('orders')).toEqual(['Button open:orders', 'Button state:orders', 'Button stop:orders', 'Button compact:orders', 'Button clear:orders', 'Button nosync:orders'])
    expect((await pane.find({ key: 'nosync:orders' }))?.props.label).toBe('no sync')
    await pane.press({ key: 'nosync:orders', ...BY })
    expect(stage.calls).toEqual(['noSync orders'])

    // Syncing, up to date with nothing to merge, not known, and a seat with no core: no button of either kind.
    for (const [name, core] of [['search', syncing], ['legacy', current], ['legacy', unknown], ['legacy', null]] as const) {
      stage.view = viewOf({ rows: SEVEN.rows.map(row => (row.name === name ? { ...row, core } : row)) })
      stage.ui = at(name)
      await pane.redraw()
      expect(await buttons(name)).toEqual([`Button open:${name}`, `Button state:${name}`, `Button stop:${name}`, `Button compact:${name}`, `Button clear:${name}`])
    }

    // A core that is up to date while a merge would change a file: the row offers `sync`, and the pane draws it.
    stage.view = viewOf({ rows: SEVEN.rows.map(row => (row.name === 'legacy' ? { ...row, core: { ...current, offer: 'sync' as const, ask: ASK } } : row)) })
    await pane.redraw()
    expect(await buttons('legacy')).toContain('Button sync:legacy')
    await pane.unmount()
  })

  test('a pane that only looks (a member’s own window, an office in a second terminal) draws the sign and the lines `core` and `base` as they are stored, and no button', async ($, on) => {
    const stage = stand(on, SEVEN, { seat: 'payments' })

    stage.viewOnly = true

    for (const surface of SURFACES) {
      for (const name of NAMES) {
        stage.ui = at(name)

        const pane = await mount($, surface)

        // Whatever the row offers: the tabs and the rows' own two lines, and nothing to press beside them.
        expect(await keys(pane)).toEqual([...TAB_KEYS, ...NAMES.flatMap(one => [`Button seat:${one}${one === name ? ':open' : ''}`, `Button branch:${one}`])])
        await pane.unmount()
      }
    }

    stage.ui = at('payments')

    const pane = await mount($, 'terminal')

    expect(await textOf(pane, 'branch:payments')).toBe('  …/W-12-add-refund-captures · 3 behind · core behind')
    expect(await textOf(pane, 'branch:orders')).toBe('  release/2.5 · up to date · sync ordered')
    expect(await upper(pane)).toEqual(['branch   crew/payments/W-12-add-refund-captures · 3 behind origin/main', '         fetched 09:50', 'core     2 commits behind origin/main', 'base     main · 3 behind origin/main · pull in C:\\code\\payments'])
    await pane.unmount()
  })

  for (const columns of [12, 20, 24, NARROW, 34, 40, 46, 47, 48, 56, 64, WIDE, 100, 120, 200]) {
    test(`${columns} columns: with the signs, the lines \`core\` and \`base\` and the buttons, no row and no line is wider than the pane or more than one line`, async ($, on) => {
      const stage = stand(on, SEVEN)

      for (const surface of SURFACES) {
        for (const name of ['', ...NAMES]) {
          stage.ui = at(name)

          const pane = await mount($, surface, columns)
          const tree = walk(await pane.drawn())

          for (const text of tree.filter(alone)) {
            expect(text.props.wrap).toBe('truncate-end')
            expect(text.text.length).toBeLessThanOrEqual(columns)
            expect(text.text).not.toContain('\n')
          }

          for (const button of await pane.findAll({ type: 'Button' })) {
            expect(button.text.length).toBeLessThanOrEqual(columns)
            expect(button.text).not.toContain('\n')
          }

          await pane.unmount()
        }
      }
    })
  }
})

describe('a change to Crew that waits', () => {
  const waits = { text: 'change · a star behind the tab · waits for orders', until: ' · waits for orders' }

  test('is the last line of the team’s tab, with the button that has it not wait; no button where nobody is waited for, and none in a member’s own window', async ($, on) => {
    const stage = stand(on, viewOf({ ...CREW, change: { ...waits, now: true } }))

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect((await lines(pane)).at(-1)).toStartWith(waits.text)
      expect((await keys(pane)).at(-1)).toBe('Button change:now')
      stage.calls = []
      await pane.press({ key: 'change:now', ...BY })
      expect(stage.calls).toEqual(['now'])
      stage.viewOnly = true
      await pane.redraw()
      expect(await keys(pane)).not.toContain('Button change:now')
      stage.viewOnly = false
      stage.view = viewOf({ ...CREW, change: { ...waits, now: false } })
      await pane.redraw()
      expect((await lines(pane)).at(-1)).toBe(waits.text)
      expect(await keys(pane)).not.toContain('Button change:now')
      stage.view = viewOf({ ...CREW, change: { ...waits, now: true } })
      await pane.unmount()
    }
  })

  test('a narrow pane cuts the note, not the names', async ($, on) => {
    stand(on, viewOf({ ...CREW, change: { ...waits, now: false } }))

    const pane = await mount($, 'terminal', 38)

    expect((await lines(pane)).at(-1)).toMatch(/^change · a star.*… · waits for orders$/)
    await pane.unmount()
  })
})

// ---------------------------------------------------------------------------------------------------------------
// The permissions tab (PROTOCOL 19)
// ---------------------------------------------------------------------------------------------------------------

function rightsRow(over: Partial<RightsRow> & { name: string }): RightsRow {
  return { kind: 'service', may: ['edit', 'run'], skills: [], servers: [], plugins: [], later: [], host: '', refused: [], ...over }
}

const GIVEN = rightsRow({
  name: 'orders',
  may: ['edit', 'run', 'push', 'read-remote', 'pr'],
  skills: ['manual:wording', 'products-manual'],
  servers: ['claude.ai Gmail', 'github'],
  plugins: ['manual@acme-tools-and-packages'],
  later: ['push', 'mcp:github'],
  host: 'GitHub',
  refused: [
    { need: 'merge', what: 'gh pr merge 12', n: 2, at: AT },
    { need: 'skill:ux', what: 'ux', n: 1, at: AT - 1 },
    { need: 'claude', what: 'curl', n: 3, at: AT - 2 },
  ],
})
const PLAIN = rightsRow({ name: 'payments', host: 'Azure DevOps' })
const SHUT_OFF = rightsRow({ name: 'notes', kind: 'custom', may: [] })
const RIGHTS = viewOf({ ...CREW, rights: [GIVEN, PLAIN, SHUT_OFF] })
const MEMBER_KEYS = ['Button rights:orders', 'Button rights:payments', 'Button rights:notes']
const IDS = ['edit', 'run', 'push', 'push-any', 'read-remote', 'pr', 'merge', 'issues', 'pipelines', 'publish', 'admin', 'web', 'agents', 'settings']
const ADDS = ['skill', 'mcp', 'plugin']

const owned = (kind: GearRow['kind'], name: string, from: GearRow['from'] = 'yours', of?: string): GearRow => ({ kind, name, from, ...(of === undefined ? {} : { of }) })

/** Every line of the pane under its tabs, top to bottom, the buttons' too. */
async function all(pane: Pane): Promise<string[]> {
  const tree = walk(await pane.drawn())
  const buttons = new Map((await pane.findAll({ type: 'Button' })).map(one => [String(one.key), one.text]))

  return tree
    .filter(one => alone(one) || (one.type === 'Button' && !one.key.startsWith('tab:')))
    .map(one => (one.type === 'Button' ? (one.props.plain === true ? (buttons.get(one.key) ?? '') : `<${String(one.props.label)}>`) : one.text))
}

describe('Permissions tab (PROTOCOL 19)', () => {
  test('80 columns: a member’s row says what it may do and where its repository lies; under it what is assigned, what waits for its next start, what it was refused', async ($, on) => {
    stand(on, RIGHTS, { tab: 'permissions' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await all(pane)).toEqual([
        `orders   edit · run · push · read-remote · pr${' '.repeat(29)}GitHub`,
        'skills   manual:wording · products-manual',
        'mcp      claude.ai Gmail · github',
        'plugins  manual',
        'from next start: push, mcp github',
        'refused  merge 2×, skill ux 1×, claude 3×',
        `payments edit · run${' '.repeat(49)}Azure DevOps`,
        'notes    nothing',
      ])
      expect(await keys(pane)).toEqual([...TAB_KEYS, ...MEMBER_KEYS])

      // What needs the boss stands in the colour the pane has for it.
      const tinted = await coloured(pane)

      expect(tinted).toEqual([['refused  merge 2×, skill ux 1×, claude 3×', 'warning']])
      await pane.unmount()
    }
  })

  test('30 columns: what does not fit goes on in the next line, so no permission and no name is cut away; the server gives way', async ($, on) => {
    stand(on, RIGHTS, { tab: 'permissions' })
    const pane = await mount($, 'terminal', NARROW)

    expect(await all(pane)).toEqual([
      'orders\n  edit · run · push\n  read-remote · pr',
      'skills   manual:wording',
      '         products-manual',
      'mcp      claude.ai Gmail',
      '         github',
      'plugins  manual',
      'from next start: push,',
      '         mcp github',
      'refused  merge 2×,',
      '         skill ux 1×,',
      '         claude 3×',
      'payments edit · run',
      'notes nothing',
    ])
    await pane.unmount()
  })

  test('47 columns, the pane beside a terminal of 120: the permissions that do not fit stand under the first ones', async ($, on) => {
    stand(on, viewOf({ rights: [{ ...GIVEN, may: ['edit', 'run', 'push', 'read-remote', 'pr', 'issues'], skills: [], servers: [], plugins: [], later: [], refused: [] }] }), { tab: 'permissions' })
    const pane = await mount($, 'terminal', 47)

    expect(await all(pane)).toEqual(['orders edit · run · push · read-remote · pr\n       issues'])
    await pane.unmount()
  })

  test('a long list of names takes three lines, and says how many more there are; the open member has all of them', async ($, on) => {
    const skills = Array.from({ length: 200 }, (_, at) => `guide-${at}`)
    const stage = stand(on, viewOf({ rows: [ORDERS], rights: [rightsRow({ name: 'orders', skills })] }), { tab: 'permissions' })
    const pane = await mount($, 'terminal', 47)
    const three = ['skills   guide-0 · guide-1 · guide-2', '         guide-3 · guide-4 · guide-5', '         guide-6 · guide-7 · guide-8 · +191']

    expect((await all(pane)).slice(1)).toEqual(three)
    stage.ui = { ...stage.ui, tab: 'team', seat: 'orders' }
    await pane.redraw()
    expect(await textOf(pane, 'may:orders')).toBe(['may      edit · run', ...three].join('\n'))
    stage.ui = { ...stage.ui, tab: 'permissions', member: 'orders' }
    await pane.redraw()
    expect((await all(pane)).filter(text => text.startsWith('[x] skill '))).toHaveLength(200)
    await pane.unmount()
  })

  test('no members: one short line', async ($, on) => {
    stand(on, viewOf({ rows: [MANAGER] }), { tab: 'permissions' })
    const pane = await mount($, 'terminal')

    expect(await all(pane)).toEqual(['no members'])
    await pane.unmount()
  })

  test('80 columns, a member open: a box for the whole catalog, then for each name it has or was refused, by kind and name, then the three lines that add', async ($, on) => {
    stand(on, RIGHTS, { tab: 'permissions', member: 'orders' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect((await all(pane)).slice(1, -2)).toEqual([
        '[x] change files in its own copy',
        '[x] run commands and programs',
        '[x] push its own branches, never with force · from next start',
        '[ ] push to any branch, with force, delete branches, push tags',
        '[x] read pull requests, issues, work items and pipelines',
        '[x] open, change and comment on pull requests',
        '[ ] approve and merge pull requests · refused 2×',
        '[ ] create, change and close issues and work items',
        '[ ] start, stop and repeat pipelines',
        '[ ] publish releases and packages',
        '[ ] change repository settings, secrets and policies, and run what Crew does\n    not know',
        "[ ] search the web and read pages with Claude's own tools\n    its programs still can",
        '[ ] start helper agents',
        '[ ] load your personal Claude Code settings',
        '[x] skill manual:wording',
        '[x] skill products-manual',
        '[ ] skill ux · refused 1×',
        '[x] MCP server claude.ai Gmail',
        '[x] MCP server github · from next start',
        '[x] plugin manual',
        "    Claude Code's own check · refused 3× · curl",
        '<add a skill>',
        '<add an MCP server>',
        '<add a plugin>',
      ])
      expect(await keys(pane)).toEqual([
        ...TAB_KEYS,
        'Button rights:orders:open',
        ...IDS.map(id => `Button right:orders:${id}`),
        'Button right:orders:skill:manual:wording',
        'Button right:orders:skill:products-manual',
        'Button right:orders:skill:ux',
        'Button right:orders:mcp:claude.ai Gmail',
        'Button right:orders:mcp:github',
        'Button right:orders:plugin:manual@acme-tools-and-packages',
        ...ADDS.map(kind => `Button add:orders:${kind}`),
        'Button rights:payments',
        'Button rights:notes',
      ])
      expect(walk(await pane.find({ key: 'right:orders:merge' })).filter(one => one.type === 'Text').map(one => [one.text, one.props.color])).toEqual([
        ['[ ] approve and merge pull requests · ', undefined],
        ['refused 2×', 'warning'],
      ])
      // Its boxes say what it may do: the row does not say it again.
      expect(await textOf(pane, 'rights:orders')).toBe(`orders${' '.repeat(68)}GitHub`)
      // What is off is dim, and as a button: that is drawn at full strength while it has the keyboard.
      expect(walk(await pane.drawn()).filter(one => one.key.startsWith('right:orders:') && one.props.dimColor === true).map(one => one.key.slice('right:orders:'.length))).toEqual([...IDS.filter(id => !(GIVEN.may as string[]).includes(id)), 'skill:ux'])
      await pane.unmount()
    }
  })

  test('30 columns, a member open: a line goes on under itself, so no word of a label and nothing that is said of it is lost', async ($, on) => {
    stand(on, viewOf({ ...RIGHTS, rights: [{ ...GIVEN, host: 'Azure DevOps', name: 'orders-service' }] }), { tab: 'permissions', member: 'orders-service' })
    const pane = await mount($, 'terminal', NARROW)

    expect(await all(pane)).toEqual([
      'orders-service    Azure DevOps',
      '[x] change files in its own\n    copy',
      '[x] run commands and\n    programs',
      '[x] push its own branches,\n    never with force\n    from next start',
      '[ ] push to any branch, with\n    force, delete branches,\n    push tags',
      '[x] read pull requests,\n    issues, work items and\n    pipelines',
      '[x] open, change and comment\n    on pull requests',
      '[ ] approve and merge pull\n    requests · refused 2×',
      '[ ] create, change and close\n    issues and work items',
      '[ ] start, stop and repeat\n    pipelines',
      '[ ] publish releases and\n    packages',
      '[ ] change repository\n    settings, secrets and\n    policies, and run what\n    Crew does not know',
      "[ ] search the web and read\n    pages with Claude's own\n    tools\n    its programs still can",
      '[ ] start helper agents',
      '[ ] load your personal\n    Claude Code settings',
      '[x] skill manual:wording',
      '[x] skill products-manual',
      '[ ] skill ux · refused 1×',
      '[x] MCP server claude.ai\n    Gmail',
      '[x] MCP server github\n    from next start',
      '[x] plugin manual',
      "    Claude Code's own chec …",
      '<add a skill>',
      '<add an MCP server>',
      '<add a plugin>',
    ])
    await pane.unmount()
  })

  test('`its programs still can` stands only where a program can do what is off: not without `run`, not where it is on', async ($, on) => {
    const stage = stand(on, viewOf({ rights: [rightsRow({ name: 'docs', may: ['run'] })] }), { tab: 'permissions', member: 'docs' })
    const pane = await mount($, 'terminal')
    const still = async (): Promise<string[]> => (await all(pane)).filter(text => text.includes('its programs still can')).map(text => text.slice(0, 14))

    expect(await still()).toEqual(['[ ] change fil', '[ ] search the'])
    stage.view = viewOf({ rights: [rightsRow({ name: 'docs', may: [] })] })
    await pane.redraw()
    expect(await still()).toEqual([])
    stage.view = viewOf({ rights: [rightsRow({ name: 'docs', may: ['edit', 'run', 'web'] })] })
    await pane.redraw()
    expect(await still()).toEqual([])
    await pane.unmount()
  })

  test('a press on a row opens the member and closes it again; a press on a line says whose and which, the word in one piece', async ($, on) => {
    const stage = stand(on, RIGHTS, { tab: 'permissions' })

    for (const surface of SURFACES) {
      stage.calls = []
      const pane = await mount($, surface)

      await pane.press({ key: 'rights:orders', ...BY })
      await pane.redraw()
      await pane.press({ key: 'right:orders:pr', ...BY })
      await pane.press({ key: 'right:orders:merge', ...BY })
      await pane.press({ key: 'right:orders:mcp:claude.ai Gmail', ...BY })
      await pane.press({ key: 'right:orders:skill:ux', ...BY })
      await pane.press({ key: 'rights:orders:open', ...BY })
      await pane.redraw()
      expect(await keys(pane)).toEqual([...TAB_KEYS, ...MEMBER_KEYS])
      expect(stage.calls).toEqual(['pickRights orders', 'pressRight orders pr', 'pressRight orders merge', 'pressRight orders mcp:claude.ai Gmail', 'pressRight orders skill:ux', 'pickRights orders'])
      await pane.unmount()
    }
  })

  test('`*` reads `every skill`, in the row and in the open member, and there is nothing of that kind to add', async ($, on) => {
    const stage = stand(on, viewOf({ rights: [rightsRow({ name: 'orders', skills: ['*'], servers: ['*'], refused: [{ need: 'skill:ux', what: 'ux', n: 1, at: AT }] })] }), { tab: 'permissions' })
    const pane = await mount($, 'terminal')

    expect((await all(pane)).slice(1, 3)).toEqual(['skills   every skill', 'mcp      every MCP server'])
    stage.ui = { ...stage.ui, member: 'orders' }
    await pane.redraw()
    // A refusal from before it had every one is not offered again.
    expect((await all(pane)).slice(-3)).toEqual(['[x] every skill', '[x] every MCP server', '<add a plugin>'])
    expect(await pane.find({ key: 'right:orders:skill:*' })).toBeDefined()
    await pane.unmount()
  })

  test('no list is drawn unasked; a press on `add a skill` asks for it: `reading` until it is there, then the names by where they come from, without what the member has', async ($, on) => {
    const stage = stand(on, RIGHTS, { tab: 'permissions', member: 'orders' })

    for (const surface of SURFACES) {
      stage.ui = { ...stage.ui, list: '' }
      stage.calls = []
      stage.gear = null
      const pane = await mount($, surface)

      await pane.press({ key: 'add:orders:skill', ...BY })
      await pane.redraw()

      const under = async (): Promise<string[]> => {
        const drawn = await all(pane)

        return drawn.slice(drawn.indexOf('<add a skill>') + 1, drawn.indexOf('<add an MCP server>'))
      }

      expect(await under()).toEqual(['reading'])

      stage.gear = [
        owned('skill', 'code-review', 'built-in'),
        owned('skill', 'zeta'),
        owned('skill', 'alpha'),
        owned('skill', 'products-manual'),
        // With the plugin `design`, which it has whole.
        owned('skill', 'manual:critique', 'plugin'),
        owned('skill', 'chats:digest', 'plugin'),
        owned('skill', 'deploy', 'repository', 'orders'),
        owned('skill', 'refund', 'repository', 'payments'),
        // A name that stands in two places is one line.
        owned('skill', 'alpha', 'repository', 'orders'),
        owned('mcp', 'linear'),
      ]
      await pane.redraw()
      expect(await under()).toEqual(['yours', '    alpha', '    zeta', 'repository', '    deploy', 'plugin', '    chats:digest', 'built-in', '    code-review'])

      await pane.press({ key: 'give:orders:skill:chats:digest', ...BY })
      await pane.press({ key: 'add:orders:skill:open', ...BY })
      await pane.redraw()
      expect(await under()).toEqual([])
      expect(stage.calls).toEqual(['pickGear skill', 'pressRight orders skill:chats:digest listed', 'pickGear skill'])

      await pane.press({ key: 'add:orders:plugin', ...BY })
      await pane.redraw()
      expect((await all(pane)).slice(-4)).toEqual(['<add a plugin>', 'none', ...(await all(pane)).slice(-2)])
      await pane.unmount()
    }
  })

  /** The names of an open member, top to bottom. */
  const namesDrawn = async (pane: Pane): Promise<string[]> => (await keys(pane)).flatMap(key => (/^Button right:orders:(skill|mcp|plugin):/.test(key) ? [key.slice('Button right:orders:'.length)] : []))

  test('a name that is given or taken keeps its line until the entry is opened anew, so the next press hits it again', async ($, on) => {
    const had = rightsRow({ name: 'orders', skills: ['b', 'd'], servers: ['github'], refused: [{ need: 'skill:c', what: 'c', n: 1, at: AT }, { need: 'plugin:a@acme', what: '', n: 1, at: AT }] })
    const stage = stand(on, viewOf({ rights: [had] }), { tab: 'permissions', member: 'orders' })

    for (const surface of SURFACES) {
      stage.view = viewOf({ rights: [had] })
      stage.ui = { ...stage.ui, kept: keptFirst(had) }
      const pane = await mount($, surface)
      const places = await keys(pane)

      // By kind and then by name, whether it is on or off.
      expect(await namesDrawn(pane)).toEqual(['skill:b', 'skill:c', 'skill:d', 'mcp:github', 'plugin:a@acme'])

      await pane.press({ key: 'right:orders:skill:b', ...BY })
      await pane.redraw()
      expect(await keys(pane)).toEqual(places)
      stage.view = viewOf({ rights: [{ ...had, skills: ['d'] }] })
      await pane.redraw()
      expect(await keys(pane)).toEqual(places)
      expect(await textOf(pane, 'right:orders:skill:b')).toBe('[ ] skill b')

      // Once it is given, what was refused is no longer in the books: its line stays.
      await pane.press({ key: 'right:orders:skill:c', ...BY })
      stage.view = viewOf({ rights: [{ ...had, skills: ['c', 'd'], refused: [] }] })
      await pane.redraw()
      expect(await keys(pane)).toEqual(places)
      expect(await textOf(pane, 'right:orders:skill:c')).toBe('[x] skill c')
      expect(await textOf(pane, 'right:orders:plugin:a@acme')).toBe('[ ] plugin a')

      // Closed and opened: what it has, and nothing else.
      await pane.press({ key: 'rights:orders:open', ...BY })
      await pane.redraw()
      await pane.press({ key: 'rights:orders', ...BY })
      await pane.redraw()
      expect(await namesDrawn(pane)).toEqual(['skill:c', 'skill:d', 'mcp:github'])
      await pane.unmount()
    }
  })

  test('a name that is given from the list keeps its line there, with a box, and has none above as well; one that was refused keeps both; the pages stay as they are', async ($, on) => {
    const had = rightsRow({ name: 'orders', skills: ['zz'], refused: [{ need: 'skill:s01', what: '', n: 1, at: AT }] })
    const stage = stand(on, viewOf({ rights: [had] }), { tab: 'permissions', member: 'orders', list: 'skill' })

    stage.gear = Array.from({ length: 25 }, (_, at) => owned('skill', `s${String(at).padStart(2, '0')}`))

    for (const surface of SURFACES) {
      stage.view = viewOf({ rights: [had] })
      stage.ui = { ...stage.ui, list: 'skill', page: 0, kept: keptFirst(had) }
      const pane = await mount($, surface)
      const places = await keys(pane)

      expect(await textOf(pane, 'give:orders:skill:s00')).toBe('    s00')
      await pane.press({ key: 'give:orders:skill:s00', ...BY })
      stage.view = viewOf({ rights: [{ ...had, skills: ['s00', 'zz'] }] })
      await pane.redraw()
      expect(await keys(pane)).toEqual(places)
      expect(await textOf(pane, 'give:orders:skill:s00')).toBe('[x] s00')
      expect(await lines(pane)).toContain('1–20 of 25')

      await pane.press({ key: 'give:orders:skill:s01', ...BY })
      stage.view = viewOf({ rights: [{ ...had, skills: ['s00', 's01', 'zz'], refused: [] }] })
      await pane.redraw()
      expect(await keys(pane)).toEqual(places)
      expect(await textOf(pane, 'give:orders:skill:s01')).toBe('[x] s01')
      expect(await textOf(pane, 'right:orders:skill:s01')).toBe('[x] skill s01')

      await pane.press({ key: 'give:orders:skill:s00', ...BY })
      stage.view = viewOf({ rights: [{ ...had, skills: ['s01', 'zz'], refused: [] }] })
      await pane.redraw()
      expect(await keys(pane)).toEqual(places)
      expect(await textOf(pane, 'give:orders:skill:s00')).toBe('[ ] s00')

      // The list closed: what was given stands above, in its place.
      await pane.press({ key: 'add:orders:skill:open', ...BY })
      await pane.redraw()
      expect(await namesDrawn(pane)).toEqual(['skill:s01', 'skill:zz'])
      await pane.unmount()
    }
  })

  test('what is refused while the entry is open stands at its end, so no button above it moves; opened anew, it has its place', async ($, on) => {
    const had = rightsRow({ name: 'orders', skills: ['b', 'd'], servers: ['github'] })
    const stage = stand(on, viewOf({ rights: [had] }), { tab: 'permissions', member: 'orders', list: 'skill' })

    stage.gear = [owned('skill', 'x'), owned('skill', 'y')]

    for (const surface of SURFACES) {
      stage.view = viewOf({ rights: [had] })
      stage.ui = { ...stage.ui, member: 'orders', list: 'skill', kept: keptFirst(had) }
      const pane = await mount($, surface)
      const places = await keys(pane)

      // Its model asks for `a`: by its name it would stand in front of all.
      stage.view = viewOf({ rights: [{ ...had, refused: [{ need: 'skill:a', what: 'a', n: 1, at: AT }] }] })
      await pane.redraw()
      expect(await keys(pane)).toEqual([...places, 'Button right:orders:skill:a'])
      expect(await textOf(pane, 'right:orders:skill:a')).toBe('[ ] skill a · refused 1×')

      // Given there, it stays there.
      await pane.press({ key: 'right:orders:skill:a', ...BY })
      stage.view = viewOf({ rights: [{ ...had, skills: ['a', 'b', 'd'] }] })
      await pane.redraw()
      expect(await keys(pane)).toEqual([...places, 'Button right:orders:skill:a'])
      expect(await textOf(pane, 'right:orders:skill:a')).toBe('[x] skill a')

      await pane.press({ key: 'rights:orders:open', ...BY })
      await pane.redraw()
      await pane.press({ key: 'rights:orders', ...BY })
      await pane.redraw()
      expect(await namesDrawn(pane)).toEqual(['skill:a', 'skill:b', 'skill:d', 'mcp:github'])
      await pane.unmount()
    }
  })

  test('a name of the list that is wider than the pane goes on under itself: two that differ in their last letters are told apart', async ($, on) => {
    const stage = stand(on, viewOf({ rights: [rightsRow({ name: 'orders' })] }), { tab: 'permissions', member: 'orders', list: 'skill' })

    stage.gear = [owned('skill', 'quarterly-financial-report-for-asia'), owned('skill', 'quarterly-financial-report-for-europe')]
    const pane = await mount($, 'terminal', NARROW)

    expect(await textOf(pane, 'give:orders:skill:quarterly-financial-report-for-asia')).toBe('    quarterly-financial-re\n    port-for-asia')
    expect(await textOf(pane, 'give:orders:skill:quarterly-financial-report-for-europe')).toBe('    quarterly-financial-re\n    port-for-europe')
    await pane.unmount()
  })

  test('300 names: at most 20 are drawn at once, with `more` and `back`, and every one of them can be reached', async ($, on) => {
    const stage = stand(on, RIGHTS, { tab: 'permissions', member: 'orders', list: 'skill' })

    stage.gear = Array.from({ length: 300 }, (_, at) => owned('skill', `s${String(at).padStart(3, '0')}`, at < 150 ? 'yours' : 'built-in'))

    for (const [surface, columns] of [['terminal', WIDE], ['desktop', NARROW]] as const) {
      stage.ui = { ...stage.ui, page: 0, kept: [] }
      const pane = await mount($, surface, columns)
      const names = async (): Promise<string[]> => (await keys(pane)).filter(key => key.startsWith('Button give:')).map(key => key.slice('Button give:orders:skill:'.length))
      const seen: string[] = []

      expect(await pane.find({ key: 'back:orders:0' })).toBeUndefined()

      for (let page = 0; page < 15; page++) {
        const drawn = await names()

        expect(drawn).toHaveLength(GEAR_PAGE)
        expect(await lines(pane)).toContain(`${page * 20 + 1}–${page * 20 + 20} of 300`)
        seen.push(...drawn)

        if (page < 14) {
          await pane.press({ key: `more:orders:${page}`, ...BY })
          await pane.redraw()
        }
      }

      expect(new Set(seen).size).toBe(300)
      expect(await pane.find({ key: 'more:orders:14' })).toBeUndefined()
      await pane.press({ key: 'back:orders:14', ...BY })
      await pane.redraw()
      expect((await names())[0]).toBe('s260')
      await pane.unmount()
    }

    // The list was read again and is shorter: the page before is drawn, not an empty one.
    stage.gear = stage.gear.slice(0, 20)
    stage.ui = { ...stage.ui, page: 1 }
    const pane = await mount($, 'terminal')

    expect((await keys(pane)).filter(key => key.startsWith('Button give:'))).toHaveLength(20)
    expect((await keys(pane)).filter(key => /^Button (more|back):/.test(key))).toEqual([])
    await pane.unmount()
  })

  test('view only: the tab and the rows open, the boxes are lines of text, and there is nothing to switch or to add', async ($, on) => {
    const stage = stand(on, RIGHTS, { tab: 'permissions', member: 'orders', list: 'skill' })

    stage.viewOnly = true
    stage.gear = [owned('skill', 'alpha')]

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await keys(pane)).toEqual([...TAB_KEYS, ...MEMBER_KEYS.map(key => (key === 'Button rights:orders' ? `${key}:open` : key))])

      const drawn = await lines(pane)

      expect(drawn).toContain('[x] open, change and comment on pull requests')
      expect(drawn).toContain('[ ] approve and merge pull requests · refused 2×')
      expect(drawn).not.toContain('    alpha')

      // What is off is dim here too, and what was refused is not.
      const parts = walk(await pane.drawn()).filter(one => one.under === 'Text')

      expect(parts.filter(one => one.props.dimColor === true).map(one => one.text)).toContain('[ ] approve and merge pull requests · ')
      expect(parts.filter(one => one.props.dimColor === true && one.text.startsWith('[x]'))).toEqual([])
      expect(parts.filter(one => one.text === 'refused 2×').map(one => [one.props.color, one.props.dimColor])).toEqual([['warning', undefined]])
      await pane.unmount()
    }
  })

  test('a member that left draws nothing open', async ($, on) => {
    stand(on, RIGHTS, { tab: 'permissions', member: 'billing', list: 'skill' })
    const pane = await mount($, 'terminal')

    expect(await keys(pane)).toEqual([...TAB_KEYS, ...MEMBER_KEYS])
    await pane.unmount()
  })

  test('Team, a member’s open row: `refused` where there is something, and a press on it opens that member in the tab `permissions`', async ($, on) => {
    const stage = stand(on, RIGHTS, { seat: 'orders' })

    for (const surface of SURFACES) {
      stage.ui = { ...stage.ui, tab: 'team', seat: 'orders', member: '' }
      stage.calls = []
      const pane = await mount($, surface)

      expect(await textOf(pane, 'refused:orders')).toBe('refused  merge 2×, skill ux 1×, claude 3×')
      await pane.press({ key: 'refused:orders', ...BY })
      await pane.redraw()
      expect(stage.calls).toEqual(['showRights orders'])
      expect(await pane.find({ key: 'right:orders:merge' })).toBeDefined()

      // Nothing refused: no line.
      stage.ui = { ...stage.ui, tab: 'team', seat: 'payments' }
      await pane.redraw()
      expect((await keys(pane)).filter(key => key.includes('refused:'))).toEqual([])
      await pane.unmount()
    }

    stage.ui = { ...stage.ui, tab: 'team', seat: 'orders' }
    const narrow = await mount($, 'terminal', NARROW)

    expect(await textOf(narrow, 'refused:orders')).toBe('refused  merge 2×,\n         skill ux 1×,\n         claude 3×')
    await narrow.unmount()

    // View only: the line, and nothing to press.
    stage.viewOnly = true
    const looking = await mount($, 'terminal')

    expect(await lines(looking)).toContain('refused  merge 2×, skill ux 1×, claude 3×')
    expect(await looking.find({ key: 'refused:orders' })).toBeUndefined()
    await looking.unmount()
  })

  test('Team, a member’s open row: what it may do and what it has, in the words of the tab `permissions`, and a press opens it there', async ($, on) => {
    const stage = stand(on, RIGHTS, { seat: 'orders' })
    const said = ['may      edit · run · push · read-remote · pr', 'skills   manual:wording · products-manual', 'mcp      claude.ai Gmail · github', 'plugins  manual', 'from next start: push, mcp github']

    for (const surface of SURFACES) {
      stage.viewOnly = false
      stage.ui = { ...stage.ui, tab: 'team', seat: 'orders', member: '' }
      stage.calls = []
      const pane = await mount($, surface)

      expect(await textOf(pane, 'may:orders')).toBe(said.join('\n'))
      // One stop for the keyboard, right before the line `refused`.
      const order = await keys(pane)

      expect(order.indexOf('Button refused:orders')).toBe(order.indexOf('Button may:orders') + 1)
      await pane.press({ key: 'may:orders', ...BY })
      await pane.redraw()
      expect(stage.calls).toEqual(['showRights orders'])
      expect(await pane.find({ key: 'right:orders:merge' })).toBeDefined()

      // Nothing assigned: the one line. The manager is the boss's own session, and has none.
      stage.ui = { ...stage.ui, tab: 'team', seat: 'payments' }
      await pane.redraw()
      expect(await textOf(pane, 'may:payments')).toBe('may      edit · run')
      stage.ui = { ...stage.ui, seat: 'notes' }
      await pane.redraw()
      expect(await textOf(pane, 'may:notes')).toBe('may      nothing')
      stage.ui = { ...stage.ui, seat: 'manager' }
      await pane.redraw()
      expect((await keys(pane)).filter(key => key.includes('may:'))).toEqual([])

      // View only: the lines, and nothing to press.
      stage.viewOnly = true
      stage.ui = { ...stage.ui, seat: 'orders' }
      await pane.redraw()
      const drawn = await lines(pane)

      expect(drawn.slice(drawn.indexOf(said[0] ?? ''), drawn.indexOf(said[0] ?? '') + said.length)).toEqual(said)
      expect(await pane.find({ key: 'may:orders' })).toBeUndefined()
      await pane.unmount()
    }
  })

  for (const columns of [12, 24, NARROW, 46, 47, 48, 56, WIDE, 200]) {
    test(`${columns} columns: every line of the tab and of a member’s open row is within the pane, whatever a name holds`, async ($, on) => {
      const odd = `line one\nline two ${'x'.repeat(90)}`
      const stage = stand(on, viewOf({ ...CREW, rights: [GIVEN, rightsRow({ ...GIVEN, name: 'a-member-with-a-long-name', skills: [odd], servers: [odd], plugins: [odd], later: [`skill:${odd}`], refused: [{ need: 'claude', what: odd, n: 12, at: AT }, { need: `mcp:${'y'.repeat(90)}`, what: '', n: 1, at: AT }] })] }), { tab: 'permissions' })

      stage.gear = [owned('skill', odd), ...Array.from({ length: 50 }, (_, at) => owned('skill', `skill-${at}`))]

      for (const surface of SURFACES) {
        for (const [tab, member] of [['permissions', ''], ['permissions', 'orders'], ['permissions', 'a-member-with-a-long-name'], ['team', 'orders']] as const) {
          stage.ui = { ...stage.ui, tab, seat: member, member, list: 'skill', page: 0, kept: [] }
          const pane = await mount($, surface, columns)

          for (const text of walk(await pane.drawn()).filter(alone)) {
            expect(text.props.wrap).toBe('truncate-end')
            expect(text.text.length).toBeLessThanOrEqual(columns)
            expect(text.text).not.toContain('\n')
          }

          // The three that add are buttons with a frame of the surface's own; every row is the pane's to cut, and a row
          // of several lines breaks them itself.
          for (const button of (await pane.findAll({ type: 'Button' })).filter(one => one.props.plain === true)) {
            for (const text of button.text.split('\n')) expect(text.length).toBeLessThanOrEqual(columns)
          }

          await pane.unmount()
        }
      }
    })
  }
})
