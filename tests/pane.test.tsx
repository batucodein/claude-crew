import type { On } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { EFFORTS } from '../src/core/config'
import type { PaneUi, Phase, SeatRow, View, WorkRow } from '../src/core/types'
import { COMPACT_ATS, drawPane, LIMITS, MODELS } from '../src/ui/pane'
import type { PaneActions } from '../src/ui/pane'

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
  return { product: 'shop', office: '/home/b/crew/shop', halted: '', script: '/home/b/crew/shop/.crew/open/{name}.command', rows: [], works: [], mail: [], ...over }
}

const MANAGER = seat({
  name: 'manager',
  kind: 'manager',
  phase: 'needs you',
  note: '#or3 escalate from orders',
  model: '',
  effort: '',
  monthUsd: 2.5,
  contextPercent: 9,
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
  contextPercent: 45,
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

type Stage = { view: View | undefined; ui: PaneUi; calls: string[]; viewOnly?: boolean }

/**
 * Draws the pane from the bottom of the `ui.render` chain and records every action. The actions also do to `ui` what
 * the wiring does (a second pick of the same row closes its detail), so a `redraw()` shows the result of a press.
 */
function stand(on: On, view: View | undefined, at: Partial<PaneUi> = {}): Stage {
  const stage: Stage = { view, ui: { tab: 'team', seat: '', work: '', ...at }, calls: [] }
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
    set: (name, key, value) => void stage.calls.push(`set ${name} ${key} ${value}`),
    run: name => void stage.calls.push(`run ${name}`),
    pause: (name, on) => void stage.calls.push(`pause ${name} ${on}`),
    halt: name => void stage.calls.push(`halt ${name}`),
    limit: (name, value) => void stage.calls.push(`limit ${name} ${value}`),
    open: name => void stage.calls.push(`open ${name}`),
    compact: name => void stage.calls.push(`compact ${name}`),
    clear: name => void stage.calls.push(`clear ${name}`),
    hire: path => void stage.calls.push(`hire ${JSON.stringify(path)}`),
    budget: (id, extra) => void stage.calls.push(`budget ${id} ${extra}`),
    close: id => void stage.calls.push(`close ${id}`),
  }

  on('ui.render', { component: 'Pane' }, ($, e) => drawPane($.ui.resolve(e), stage.view, stage.ui, act, e.props.bodyColumns, stage.viewOnly === true))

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

async function textOf(pane: Pane, key: string): Promise<string> {
  return (await pane.find({ key }))?.text ?? `(nothing keyed ${key})`
}

type Drawn = { type: string; key: string; props: Record<string, unknown>; text: string; under: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** Every element of a drawn tree in document order, each with its parent's tag and its own string children. */
function walk(node: unknown, under = ''): Drawn[] {
  if (!isRecord(node) || typeof node.type !== 'string') return []

  const props = isRecord(node.props) ? node.props : {}
  const children: unknown[] = Array.isArray(node.children) ? node.children : []
  const text = children.filter(child => typeof child === 'string').join('')
  const type = node.type

  return [{ type, key: typeof props.key === 'string' ? props.key : '', props, text, under }, ...children.flatMap(child => walk(child, type))]
}

/** The lines of text that stand by themselves (not a Button's label), top to bottom. */
async function lines(pane: Pane): Promise<string[]> {
  return walk(await pane.drawn())
    .filter(one => one.type === 'Text' && one.under !== 'Button')
    .map(one => one.text)
}

/** Every control drawn, top to bottom, as `<tag> <key>`. */
async function keys(pane: Pane): Promise<string[]> {
  return walk(await pane.drawn())
    .filter(one => one.type === 'Button' || one.type === 'Select' || one.type === 'Input')
    .map(one => `${one.type} ${one.key}`)
}

const TAB_KEYS = ['Button tab:team', 'Button tab:work', 'Button tab:mail']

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
  test('team, work and mail are keyed `tab:<name>` and a press asks for that tab', async ($, on) => {
    const stage = stand(on, CREW)

    for (const surface of SURFACES) {
      stage.ui = { tab: 'team', seat: '', work: '' }
      stage.calls = []
      const pane = await mount($, surface)

      expect((await keys(pane)).slice(0, 3)).toEqual(TAB_KEYS)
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
  test('one row per seat: glyph, name, phase, note, model·effort, pending when > 0, the month’s spend, the context percentage when known (design E14)', async ($, on) => {
    stand(on, CREW)

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect((await keys(pane)).slice(3)).toEqual(['Button seat:manager', 'Button seat:orders', 'Button seat:payments', 'Button seat:notes', 'Input hire'])
      // The manager's row has no model and shows its own spend and percentage.
      expect(flat(await textOf(pane, 'seat:manager'))).toBe('! manager needs you #or3 escalate from orders $2.50 9%')
      // The spend is the month's (0.42), not everything the seat ever cost (7).
      expect(flat(await textOf(pane, 'seat:orders'))).toBe('● orders working Edit src/checkout.ts sonnet·medium 2 pending $0.42 45%')
      expect(flat(await textOf(pane, 'seat:payments'))).toBe('‖ payments paused opus·high $1.10')
      expect(flat(await textOf(pane, 'seat:notes'))).toBe('◌ notes idle haiku $0.00')
      // Nothing but the rows: no heading, no hint.
      expect(await lines(pane)).toEqual([])
      await pane.unmount()
    }
  })

  test('a row too narrow for its figures: model·effort leaves first, then pending, then the spend, the percentage last (design E14)', async ($, on) => {
    stand(on, viewOf({ rows: [ORDERS] }))

    // 46 columns is the docked pane of a 120-column terminal: the spend and the percentage are still there.
    const kept: [number, string, string[]][] = [
      [80, '  sonnet·medium  2 pending  $0.42  45%', []],
      [56, '  2 pending  $0.42  45%', ['sonnet']],
      [46, '  $0.42  45%', ['sonnet', 'pending']],
      [34, '  45%', ['sonnet', 'pending', '$']],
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
    expect(rows[0]).toEndWith(' $2.50  9%')
    expect(rows[1]).toStartWith('● orders   working   Edit src/checkout.ts ')
    expect(rows[1]).toEndWith(' sonnet·medium  2 pending  $0.42  45%')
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
      stage.ui = { tab: 'team', seat: '', work: '' }
      stage.calls = []
      const pane = await mount($, surface)

      expect(await pane.find({ key: 'stop:orders' })).toBeUndefined()

      await pane.press({ key: 'seat:orders', ...BY })
      await pane.redraw()
      const open = await keys(pane)

      // The detail sits between its own row and the next seat's, in the order the keyboard walks it.
      expect(open.slice(open.indexOf('Button seat:orders'), open.indexOf('Button seat:payments'))).toEqual([
        'Button seat:orders',
        'Select model:orders',
        'Select effort:orders',
        'Select compactat:orders',
        'Select limit:orders',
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
      await pane.press({ key: 'seat:payments', ...BY })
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
      expect((await keys(pane)).filter(key => key.startsWith('Button ') && key.endsWith(':notes'))).toEqual(['Button seat:notes', 'Button open:notes', 'Button state:notes', 'Button stop:notes', 'Button compact:notes', 'Button clear:notes'])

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

  test('`open` is drawn only for a row that can be opened', async ($, on) => {
    const stage = stand(on, viewOf({ rows: [seat({ name: 'orders', canOpen: true })] }), { seat: 'orders' })
    const pane = await mount($, 'terminal')

    expect(await pane.find({ key: 'open:orders' })).toBeDefined()

    stage.view = viewOf({ rows: [seat({ name: 'orders', canOpen: false })] })
    await pane.redraw()
    expect(await pane.find({ key: 'open:orders' })).toBeUndefined()
    expect(await pane.find({ key: 'state:orders' })).toBeDefined()
    await pane.unmount()
  })

  test('the detail lists what the seat owes and waits on, its folder and the path of its window script; no say box, no answer, no resume command', async ($, on) => {
    stand(on, CREW, { seat: 'orders' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await lines(pane)).toEqual([
        'owes   #pa2 ask from payments · W-1',
        '       #pa5 ask from payments · W-2',
        'waits  #or3 escalate to manager · W-1',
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
    const texts = async (): Promise<Drawn[]> => walk(await pane.drawn()).filter(one => one.type === 'Text' && one.under !== 'Button')

    expect((await texts()).map(one => [one.text, one.props.dimColor])).toEqual([
      ['/code/orders', true],
      ['/home/b/crew/shop/.crew/open/orders.command', true],
    ])

    // The kind of machine is not known (yet): no path to show.
    stage.view = viewOf({ script: '', rows: [seat({ name: 'orders' })] })
    await pane.redraw()
    expect(await lines(pane)).toEqual(['/code/orders'])
    expect(await pane.find({ key: 'stop:orders' })).toBeDefined()
    await pane.unmount()
  })

  test("the manager's open row: compact at and limit, one button `compact`, then its open items or `nothing open` (design E15)", async ($, on) => {
    const stage = stand(on, CREW, { seat: 'manager' })

    for (const surface of SURFACES) {
      stage.view = CREW
      stage.calls = []
      const pane = await mount($, surface)

      expect(await lines(pane)).toEqual(['owes   #or3 escalate from orders · W-1'])
      // No model of its own, nothing to open, pause, stop or clear: it is the boss's own session.
      expect((await keys(pane)).filter(key => key.endsWith(':manager'))).toEqual(['Button seat:manager', 'Select compactat:manager', 'Select limit:manager', 'Button compact:manager'])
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
      expect(await lines(pane)).toEqual(['nothing open'])
      expect((await pane.find({ key: 'compactat:manager' }))?.props.value).toBe('60%')
      expect((await pane.find({ key: 'limit:manager' }))?.props.value).toBe('$20')
      await pane.unmount()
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
      expect((await keys(pane)).slice(3)).toEqual(['Input hire'])
      await pane.unmount()
    }
  })

  test('a detail open for a seat that left draws nothing', async ($, on) => {
    stand(on, CREW, { seat: 'gone' })
    const pane = await mount($, 'terminal')

    expect(await lines(pane)).toEqual([])
    expect((await keys(pane)).slice(3)).toEqual(['Button seat:manager', 'Button seat:orders', 'Button seat:payments', 'Button seat:notes', 'Input hire'])
    await pane.unmount()
  })
})

describe('Work tab (PROTOCOL 10 Pane)', () => {
  test('one row per work item: id, title, reported/orders, blocked when > 0, messages/budget, spend, paused', async ($, on) => {
    stand(on, CREW, { tab: 'work' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect((await keys(pane)).slice(3)).toEqual(['Button work:W-1', 'Button work:W-2', 'Button work:W-10'])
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
      stage.ui = { tab: 'work', seat: '', work: '' }
      stage.calls = []
      const pane = await mount($, surface)

      expect(await pane.find({ key: 'budget:W-1' })).toBeUndefined()

      await pane.press({ key: 'work:W-1', ...BY })
      await pane.redraw()
      expect((await keys(pane)).slice(3)).toEqual(['Button work:W-1', 'Button budget:W-1', 'Button close:W-1', 'Button work:W-2', 'Button work:W-10'])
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
      await pane.press({ key: 'work:W-2', ...BY })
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
      expect((await pane.find({ key: 'work:W-10' }))?.props.dimColor).toBe(true)
      expect((await pane.find({ key: 'work:W-1' }))?.props.dimColor).toBe(false)
      await pane.unmount()
    }
  })

  test('no work: one short line', async ($, on) => {
    stand(on, viewOf({ rows: [MANAGER] }), { tab: 'work' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await lines(pane)).toEqual(['no work'])
      expect((await keys(pane)).slice(3)).toEqual([])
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
      expect((await keys(pane)).slice(3)).toEqual([])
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
    monthUsd: 0.42,
    contextPercent: 45,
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

  test('30 columns, a seat detail: the folder and the script keep their ends, the rest is cut at the end', async ($, on) => {
    stand(on, TIGHT, { seat: 'orders' })
    const pane = await mount($, 'terminal', NARROW)

    expect(await lines(pane)).toEqual([
      'owes   #pa2 ask from payme …',
      'waits  #or3 escalate to ma …',
      '… /code/shop/services/orders',
      '… /.crew/open/orders.command',
    ])
    await pane.unmount()
  })

  for (const columns of [24, NARROW, 47, 48, WIDE, 200]) {
    test(`${columns} columns: nothing drawn is wider than the pane or more than one line`, async ($, on) => {
      const stage = stand(on, TIGHT)
      const places: PaneUi[] = [
        { tab: 'team', seat: 'orders', work: '' },
        { tab: 'team', seat: 'manager', work: '' },
        { tab: 'work', seat: '', work: 'W-1' },
        { tab: 'mail', seat: '', work: '' },
      ]

      for (const surface of SURFACES) {
        for (const place of places) {
          stage.ui = place
          const pane = await mount($, surface, columns)
          const tree = walk(await pane.drawn())

          expect(tree[0]?.props.width).toBe(columns)

          for (const text of tree.filter(one => one.type === 'Text' && one.under !== 'Button')) {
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
      stage.ui = { tab: 'team', seat: 'manager', work: '' }
      const pane = await mount($, surface)

      expect(await keys(pane)).toEqual([
        ...TAB_KEYS,
        'Button seat:manager',
        'Select compactat:manager',
        'Select limit:manager',
        'Button compact:manager',
        'Button seat:orders',
        'Button seat:payments',
        'Button seat:notes',
        'Input hire',
      ])

      stage.ui = { tab: 'team', seat: 'notes', work: '' }
      await pane.redraw()
      expect(await keys(pane)).toEqual([
        ...TAB_KEYS,
        'Button seat:manager',
        'Button seat:orders',
        'Button seat:payments',
        'Button seat:notes',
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

      stage.ui = { tab: 'work', seat: 'orders', work: 'W-2' }
      await pane.redraw()
      expect(await keys(pane)).toEqual([...TAB_KEYS, 'Button work:W-1', 'Button work:W-2', 'Button budget:W-2', 'Button close:W-2', 'Button work:W-10'])

      stage.ui = { tab: 'mail', seat: 'orders', work: 'W-2' }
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
      expect(flat((await pane.find({ key: 'seat:orders' }))?.text)).toBe('● orders working Edit src/checkout.ts sonnet·medium 2 pending $0.42 45%')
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

      expect(await keys(pane)).toEqual([...TAB_KEYS, 'Button seat:manager', 'Button seat:orders', 'Button seat:payments', 'Button seat:notes'])
      // The open row still shows what the seat owes and waits on, its folder and its script.
      expect(await lines(pane)).toEqual([
        'owes   #pa2 ask from payments · W-1',
        '       #pa5 ask from payments · W-2',
        'waits  #or3 escalate to manager · W-1',
        '/home/b/code/orders',
        '/home/b/crew/shop/.crew/open/orders.command',
      ])

      await pane.press({ key: 'seat:payments', ...BY })
      await pane.press({ key: 'tab:work', ...BY })
      expect(stage.calls).toEqual(['pick payments', 'tab work'])
      stage.ui = { ...stage.ui, work: 'W-2' }
      await pane.redraw()
      // A work item opens to its title; nothing in it can be pressed.
      expect(await keys(pane)).toEqual([...TAB_KEYS, 'Button work:W-1', 'Button work:W-2', 'Button work:W-10'])
      stage.ui = { tab: 'team', seat: 'orders', work: '' }
      stage.calls = []
      await pane.unmount()
    }
  })

  test('every seat’s open row is without its pickers and buttons, the manager’s too', async ($, on) => {
    const stage = stand(on, CREW, { seat: 'manager' })

    stage.viewOnly = true

    for (const surface of SURFACES) {
      for (const name of ['manager', 'orders', 'payments', 'notes']) {
        stage.ui = { tab: 'team', seat: name, work: '' }
        const pane = await mount($, surface)

        expect(await keys(pane)).toEqual([...TAB_KEYS, 'Button seat:manager', 'Button seat:orders', 'Button seat:payments', 'Button seat:notes'])
        await pane.unmount()
      }
    }

    stage.ui = { tab: 'team', seat: 'manager', work: '' }
    stage.view = viewOf({ rows: [seat({ name: 'manager', kind: 'manager', model: '', effort: '' })] })
    const pane = await mount($, 'terminal')

    expect(await lines(pane)).toEqual(['nothing open'])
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
