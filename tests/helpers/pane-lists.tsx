// What the tests of the pane's frame and of its tabs beside the team share: made-up rows of the view, a stage that
// draws the pane and does to `ui` what the wiring does, and a picture of what was drawn, line by line.

import type { On } from 'claude-code'
import { test as kitTest } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { BookRow, GearRow, HookRow, InstructionRow, LatestRow, MailLine, NoteRow, OpenBook, PaneUi, RightsRow, SeatRow, View, WorkRow } from '../../src/core/types'
import { drawPane } from '../../src/ui/pane'
import type { PaneActions } from '../../src/ui/pane'
import { keptFirst, keptWith } from '../../src/ui/rights'

/** A test with a minute to run: some draw the pane a few hundred times, which a busy machine does not do in the five seconds a test has otherwise. */
export function test(name: string, body: ($: Engine, on: On) => unknown): void {
  kitTest(name, { timeoutMs: 60_000 }, body)
}

export const SURFACES = ['terminal', 'desktop'] as const
export type Surface = (typeof SURFACES)[number]
/** Widths and heights at which something else is drawn than one cell or line further, and the ends. */
export const WIDTHS = [12, 13, 16, 20, 21, 24, 30, 36, 40, 41, 42, 46, 47, 48, 56, 64, 80, 83, 84, 85, 100, 120, 200] as const
export const HEIGHTS = [8, 12, 16, 24, 32, 45, 60] as const
/** 07:05 on the machine's own clock, which the mail is shown in. */
export const AT = new Date(2026, 10, 10, 7, 5).getTime()
/** The kit files an element under the plugin whose hook drew it; a test's own hooks are the plugin `test`. */
export const BY = { plugin: 'test' } as const

/** Texts that a row has to stand: none, a very long one, one of several lines, wide ones, and control characters. */
export const ODD: readonly string[] = ['', 'x'.repeat(500), 'line one\nline two\r\nline three', '注文サービスの再試行を一回追加してテストも書く、それから報告する', '🚀 ship 👩‍💻 it ❤️ now 🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉', '\tta\tb\u0007bell \u001b[31mred\u001b[0m\u2028end', '\n\n']

export function seat(over: Partial<SeatRow> & { name: string }): SeatRow {
  const none = { own: '', base: '' }

  return {
    kind: 'service',
    lead: '',
    given: [],
    team: [],
    teamUsd: 0,
    phase: 'idle',
    note: '',
    model: 'sonnet',
    effort: 'medium',
    pending: 0,
    paused: false,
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
    choices: { model: none, effort: none, compactAt: none, limit: none },
    ...over,
  }
}

export function work(over: Partial<WorkRow> & { id: string }): WorkRow {
  return { title: '', open: true, orders: 0, reported: 0, blocked: 0, messages: 0, budget: 80, paused: false, costUsd: 0, ...over }
}

export function mail(over: Partial<MailLine> & { id: string }): MailLine {
  return { ts: AT, from: 'orders', to: 'manager', kind: 'tell', work: '', first: '', ...over }
}

export function rightsRow(over: Partial<RightsRow> & { name: string }): RightsRow {
  return { kind: 'service', may: ['edit', 'run'], skills: [], servers: [], plugins: [], later: [], host: '', refused: [], ...over }
}

export function viewOf(over: Partial<View> = {}): View {
  return { product: 'shop', office: '/home/b/crew/shop', halted: '', script: '', rows: [], monthUsd: 8.19, models: [], works: [], mail: [], rights: [], instructions: [], hooks: [], books: [], latest: [], ...over }
}

export const WORKS: WorkRow[] = [
  work({ id: 'W-1', title: 'checkout retries', orders: 3, reported: 2, messages: 41, costUsd: 1.2 }),
  work({ id: 'W-2', title: 'refund flow', open: false, orders: 1, reported: 1, messages: 9 }),
  work({ id: 'W-3', title: 'Add discount codes to checkout', orders: 3, reported: 1, blocked: 1, messages: 80, paused: true, costUsd: 5.5 }),
  work({ id: 'W-4', title: 'old search', open: false, orders: 2, reported: 2, messages: 12, costUsd: 0.3 }),
  work({ id: 'W-10', title: 'invoices as PDF' }),
]
export const MAIL: MailLine[] = [
  mail({ id: 'm4', from: 'manager', to: 'orders', kind: 'order', work: 'W-1', first: 'Add one retry to checkout' }),
  mail({ id: 'pa2', ts: AT + 60_000, from: 'payments', to: 'orders', kind: 'ask', work: 'W-1', first: 'Which status do you send on a retry?' }),
  mail({ id: 'or7', ts: AT + 300_000, kind: 'report', work: 'W-1', first: 'done: retries once' }),
]
export const RULES: InstructionRow[] = [
  { id: 1, whom: 'all', text: 'Never change a file under migrations/.' },
  { id: 3, whom: 'orders, payments', text: 'Answer the boss in Turkish.' },
  { id: 12, whom: 'orders, ghost (no such seat)', text: 'Run the tests before every report and say which ones failed.\nNever skip a failing test.' },
]
export const HOOKS: HookRow[] = [
  { id: 2, whom: 'orders, payments', kind: 'guard', when: 'before', tool: 'Bash', match: 'git commit', run: 'node C:\\tools\\check-commit.js', timeoutSec: 30 },
  { id: 3, whom: 'all', kind: 'help', when: 'after', tool: '*', match: '', run: '"C:\\Program Files\\nodejs\\node.exe" "C:\\my tools\\log.js" --seat orders --quiet', timeoutSec: 600 },
  { id: 12, whom: 'orders, ghost (no such seat)', kind: 'help', when: 'before', tool: 'Edit', match: '', run: './fmt.sh', timeoutSec: 30 },
]
export const GIVEN: RightsRow = rightsRow({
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
export const CREW: View = viewOf({
  rows: [seat({ name: 'manager', kind: 'manager' }), seat({ name: 'orders' }), seat({ name: 'payments' })],
  works: WORKS,
  mail: MAIL,
  instructions: RULES,
  hooks: HOOKS,
  rights: [GIVEN, rightsRow({ name: 'payments', host: 'Azure DevOps' }), rightsRow({ name: 'notes', kind: 'custom', may: [] })],
})

export const CLOSED: PaneUi = { tab: 'team', seat: '', typing: '', amount: '', turn: 0, work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [], book: '', note: '', picking: null, naming: false, older: 0, leaf: 0 }

export type Stage = { view: View | undefined; ui: PaneUi; calls: string[]; viewOnly: boolean; gear: GearRow[] | null; notes: OpenBook | null }

/** Draws the pane and records every action; the actions do to `ui` what the wiring does, so a redraw shows the result of a press. */
export function stand(on: On, view: View | undefined, at: Partial<PaneUi> = {}): Stage {
  const keep = (name: string): PaneUi['kept'] => keptFirst(stage.view?.rights.find(one => one.name === name))
  const note = (text: string, change: Partial<PaneUi> = {}): void => {
    stage.calls.push(text)
    stage.ui = { ...stage.ui, ...change }
  }
  const stage: Stage = { view, ui: { ...CLOSED, kept: keptFirst(view?.rights.find(one => one.name === at.member)), ...at }, calls: [], viewOnly: false, gear: null, notes: null }
  const act: PaneActions = {
    tab: tab => note(`tab ${tab}`, { tab }),
    pick: name => note(`pick ${name}`, { seat: stage.ui.seat === name ? '' : name }),
    pickWork: id => note(`pickWork ${id}`, { work: stage.ui.work === id ? '' : id }),
    pickInstruction: id => note(`pickInstruction ${id}`, { instruction: stage.ui.instruction === id ? 0 : id, hook: 0 }),
    drop: id => note(`drop ${id}`),
    pickHook: id => note(`pickHook ${id}`, { hook: stage.ui.hook === id ? 0 : id, instruction: 0 }),
    dropHook: id => note(`dropHook ${id}`),
    set: (name, key, value) => note(`set ${name} ${key} ${value}`),
    typing: what => note(`typing ${what}`, { typing: what, turn: stage.ui.turn + (what === '' ? 0 : 1) }),
    typed: (name, what, text) => note(`typed ${name} ${what} ${text}`),
    run: name => note(`run ${name}`),
    pause: (name, held) => note(`pause ${name} ${held}`),
    halt: name => note(`halt ${name}`),
    limit: (name, value) => note(`limit ${name} ${value}`),
    open: name => note(`open ${name}`),
    compact: name => note(`compact ${name}`),
    clear: name => note(`clear ${name}`),
    sync: name => note(`sync ${name}`),
    noSync: name => note(`noSync ${name}`),
    hire: path => note(`hire ${path}`),
    budget: (id, extra) => note(`budget ${id} ${extra}`),
    close: id => note(`close ${id}`),
    changeNow: () => note('now'),
    under: (name, lead) => note(`under ${name} ${lead}`),
    tick: (name, sub, was) => note(`tick ${name} ${sub} ${was}`),
    naming: on => {
      note(`naming ${on}`)
      stage.ui = { ...stage.ui, naming: on, turn: stage.ui.turn + 1 }
    },
    named: (name, text) => note(`named ${name} ${text}`),
    pickTeam: () => {
      note('pickTeam')
      stage.ui = { ...stage.ui, picking: stage.ui.picking === null ? Object.fromEntries((stage.view?.rows ?? []).filter(row => row.kind !== 'manager' && row.kind !== 'submanager').map(row => [row.name, row.lead])) : null }
    },
    fireSub: name => note(`fireSub ${name}`),
    handOver: (name, id) => note(`handOver ${name} ${id}`),
    pickBook: book => {
      note(`pickBook ${book}`)
      stage.ui = { ...stage.ui, book: stage.ui.book === book ? '' : book, note: '', older: 0, leaf: 0 }
    },
    pickNote: (ref, page, last) => {
      note(`pickNote ${ref}${last === undefined ? '' : ` to ${last}`}`)
      stage.ui = { ...stage.ui, note: stage.ui.note === ref ? '' : ref, older: page, leaf: 0 }
    },
    openNote: (book, ref) => {
      note(`openNote ${book} ${ref}`)
      stage.ui = { ...stage.ui, tab: 'notes', book, note: ref, older: 0, leaf: 0 }
    },
    shareNote: (name, id) => note(`shareNote ${name} ${id}`),
    refuseNote: (name, id) => note(`refuseNote ${name} ${id}`),
    dropNote: (book, ref) => note(`dropNote ${book} ${ref}`),
    turnNotes: (what, page) => {
      note(`turnNotes ${what} ${page}`)
      stage.ui = { ...stage.ui, [what]: page, ...(what === 'older' ? { note: '' } : {}) }
    },
    pickRights: name => note(`pickRights ${name}`, { member: stage.ui.member === name ? '' : name, list: '', page: 0, kept: keep(name) }),
    showRights: name => note(`showRights ${name}`, { tab: 'permissions', member: name, kept: keep(name) }),
    pressRight: (name, word, listed) => {
      const row = stage.view?.rights.find(one => one.name === name)

      note(`pressRight ${name} ${word}${listed === true ? ' listed' : ''}`, row !== undefined && word.includes(':') ? { kept: keptWith(stage.ui.kept, row, word, listed === true) } : {})
    },
    pickGear: kind => note(`pickGear ${kind}`, { list: stage.ui.list === kind ? '' : kind, page: 0, kept: keep(stage.ui.member) }),
    pageGear: (step, last) => note(`pageGear ${step} of ${last}`, { page: Math.min(stage.ui.page, last) + step }),
  }

  on('ui.render', { component: 'Pane' }, ($, e) => drawPane($.ui.resolve(e), stage.view, stage.ui, act, e.props.bodyColumns, e.props.scroll.bodyRows, stage.viewOnly, stage.gear, stage.notes))

  return stage
}

export function mount($: Engine, surface: 'terminal' | 'desktop' | 'vscode' | 'mobile', columns = 80, rows = 40) {
  return $.ui.mount({ plugin: 'crew', component: 'Pane', requestId: 'crew-drawing', props: { title: 'Crew', isFocused: true, bodyColumns: columns, placement: 'dock', scroll: { offset: 0, bodyRows: rows }, view: {} }, surface })
}

/** One drawing for each call, without a surface: some thousand widths and heights can be looked at in one test. */
export type Draw = (view: View, at: Partial<PaneUi>, columns: number, rows: number, more?: { viewOnly?: boolean; gear?: GearRow[]; notes?: OpenBook }) => unknown

/** Hands `look` a function that draws the pane, inside a hook, where alone the surface's elements are known. What `look` throws fails the test. */
export async function inside($: Engine, on: On, look: (draw: Draw) => void): Promise<void> {
  let failed: unknown
  let ran = false
  const none = new Proxy({}, { get: () => () => undefined }) as PaneActions

  on('ui.render', { component: 'Pane' }, ($, e) => {
    const els = $.ui.resolve(e)

    if (!ran) {
      ran = true

      try {
        look((view, at, columns, rows, more = {}) => drawPane(els, view, { ...CLOSED, kept: keptFirst(view.rights.find(one => one.name === at.member)), ...at }, none, columns, rows, more.viewOnly === true, more.gear ?? null, more.notes ?? null))
      } catch (error) {
        failed = error
      }
    }

    return drawPane(els, undefined, CLOSED, none, 80, 40)
  })

  await (await mount($, 'terminal')).unmount()

  if (failed !== undefined) throw failed
  if (!ran) throw new Error('nothing was drawn')
}

export type Pane = Awaited<ReturnType<typeof mount>>

// ---------------------------------------------------------------------------------------------------------------
// What was drawn
// ---------------------------------------------------------------------------------------------------------------

/** A run of text with its look, as it was drawn. */
export type Run = { text: string; color?: unknown; dim: boolean; bold: boolean; ground?: unknown }
type Node = { type: string; props: Record<string, unknown>; children: unknown[] }

function nodeOf(value: unknown): Node | undefined {
  if (typeof value !== 'object' || value === null) return undefined

  const { type, props, children } = value as Partial<Node>

  return typeof type === 'string' ? { type, props: props ?? {}, children: Array.isArray(children) ? children : [] } : undefined
}

function textIn(value: unknown): string {
  return typeof value === 'string' ? value : (nodeOf(value)?.children ?? []).map(textIn).join('')
}

/** The cells of a line by a rule of its own, so that a fault in the pane's count is seen: a mark that joins takes none, everything from the scripts of East Asia on and every picture two. */
export function cells(text: string): number {
  if (/^[ -~·×→…─]*$/.test(text)) return text.length

  return [...text.replace(/[\u200d\u0300-\u036f]/g, '')].reduce((sum, char) => sum + (char === '\ufe0f' ? 1 : /[\u2e80-\ud7ff\uf900-\ufaff\uff00-\uff60]/.test(char) || (char.codePointAt(0) ?? 0) >= 0x1f300 ? 2 : 1), 0)
}

/** The elements of one type or of all, top to bottom. */
export function nodes(value: unknown, type?: string): Node[] {
  const node = nodeOf(value)

  return node === undefined ? [] : [...(type === undefined || node.type === type ? [node] : []), ...node.children.flatMap(child => nodes(child, type))]
}

/** The runs a drawn element holds, each with the look it is drawn in: a run in a Text, and a run in a dim Button that has no colour of its own. */
export function runsIn(value: unknown, look: Omit<Run, 'text'> = { dim: false, bold: false }): Run[] {
  if (typeof value === 'string') return value === '' ? [] : [{ ...look, text: value }]

  const node = nodeOf(value)

  if (node === undefined) return []

  const { color, dimColor, bold, backgroundColor } = node.props
  const own = { ...look, ...(color === undefined ? {} : { color }), ...(backgroundColor === undefined ? {} : { ground: backgroundColor }), dim: look.dim || dimColor === true, bold: look.bold || bold === true }

  return node.children.flatMap(child => runsIn(child, { ...own, dim: own.dim && own.color === undefined }))
}

/**
 * A drawing of `node` as lines, as a terminal lays the few things out that the pane uses: Boxes in a column or a row, one
 * that wraps, gaps, padding, `[ label ]`. Nothing is cut here, so what is too wide is seen.
 */
export function laid(value: unknown, room = Infinity): string[] {
  const node = nodeOf(value)

  if (node === undefined) return []

  const { props } = node

  if (node.type === 'Text') return textIn(node).split('\n')
  if (node.type === 'Button') return props.plain === true ? textIn(node).split('\n') : [`[ ${String(props.label)} ]`]
  if (node.type !== 'Box') return [`<${node.type} ${String(props.key)}>`]

  const left = typeof props.paddingLeft === 'number' ? props.paddingLeft : 0
  const inner = (typeof props.width === 'number' ? props.width : room) - left
  const gap = typeof props.columnGap === 'number' ? props.columnGap : 0
  const drawn = node.children.flat(Infinity).map(child => ({ part: laid(child, inner), width: nodeOf(child)?.props.width })).filter(one => one.part.length > 0)
  const parts = drawn.map(one => one.part)
  // A Box with a width of its own takes that, however little it holds.
  const widths = drawn.map(({ part, width }) => Math.max(typeof width === 'number' ? width : 0, ...part.map(cells)))

  if (props.flexDirection === 'column') return parts.flat().map(text => ' '.repeat(left) + text)

  // What wraps holds parts of one line each: they go on in the next line where the room ends.
  if (props.flexWrap === 'wrap') {
    return parts.map(part => part.join(' ')).reduce<string[]>((lines, part) => {
      const last = lines[lines.length - 1]

      return last !== undefined && cells(last) + gap + cells(part) <= inner ? [...lines.slice(0, -1), last + ' '.repeat(gap) + part] : [...lines, part]
    }, [])
  }

  const between = props.justifyContent === 'space-between' && parts.length > 1 ? Math.max(gap, inner - widths.reduce((sum, one) => sum + one, 0)) : gap

  return Array.from({ length: Math.max(0, ...parts.map(part => part.length)) }, (_, line) =>
    parts.reduce((text, part, at) => {
      const start = widths.slice(0, at).reduce((sum, one) => sum + one + between, left)

      return part[line] === undefined ? text : text + ' '.repeat(Math.max(0, start - cells(text))) + part[line]
    }, ' '.repeat(left)),
  )
}

/** The pane as it is drawn, line by line, without the spaces at the end of a line. */
export async function picture(pane: Pane): Promise<string[]> {
  const tree = await pane.drawn()

  return laid(tree).map(text => text.trimEnd())
}

/** The picture without the frame: what stands under the tabs and the empty line. */
export async function below(pane: Pane): Promise<string[]> {
  const lines = await picture(pane)

  return lines.slice(lines.indexOf('') + 1)
}

/** The details that stand under the list, below the line that parts them. */
export async function details(pane: Pane): Promise<string[]> {
  const lines = await picture(pane)
  const at = lines.findIndex(line => /^─+$/.test(line))

  return at < 0 ? [] : lines.slice(at + 1)
}

/** The list above that line, or the whole of it where nothing is open. */
export async function listed(pane: Pane): Promise<string[]> {
  const lines = await below(pane)
  const at = lines.findIndex(line => /^─+$/.test(line))

  return at < 0 ? lines : lines.slice(0, at)
}

/** Every control drawn, top to bottom, as `<tag> <key>`. */
export async function keys(pane: Pane): Promise<string[]> {
  return nodes(await pane.drawn())
    .filter(node => node.type === 'Button' || node.type === 'Select' || node.type === 'Input')
    .map(node => `${node.type} ${String(node.props.key)}`)
}

/** Those under the tabs, without the word `Button`. */
export async function pressable(pane: Pane): Promise<string[]> {
  return (await keys(pane)).filter(key => !key.startsWith('Button tab:')).map(key => key.replace(/^Button /, ''))
}

/** What the button with this key shows. */
export async function textOf(pane: Pane, key: string): Promise<string> {
  const found = await pane.find({ key })

  return found === undefined ? `(nothing keyed ${key})` : found.props.plain === true ? found.text : String(found.props.label)
}

/** The runs of the button with this key. */
export async function look(pane: Pane, key: string): Promise<Run[]> {
  return runsIn(nodes(await pane.drawn(), 'Button').find(node => node.props.key === key))
}

/**
 * What is wrong with a drawing at this width, one line each: a line that is wider than the pane, a line that a surface
 * would break, a control character, a button without a key or with one that another has, anything but strings and Texts in
 * a button.
 */
export function wrong(tree: unknown, columns: number): string[] {
  const out = laid(tree, columns).filter(text => cells(text) > columns).map(text => `${cells(text)} cells: ${text}`)
  const seen = new Set<string>()

  for (const node of nodes(tree)) {
    const text = textIn(node)

    if (node.type === 'Text' && /[^\P{Cc}\n]/u.test(text)) out.push(`control character: ${JSON.stringify(text)}`)
    if (node.type !== 'Button') continue

    const key = String(node.props.key ?? '')
    const inside = nodes(node).slice(1)
    const how = text.includes('\n') ? 'wrap' : 'truncate-end'

    if (key === '' || seen.has(key)) out.push(`key: ${JSON.stringify(key)}`)
    if (inside.some(one => one.type !== 'Text')) out.push(`in a button: ${key}`)
    if (inside.some(one => one.props.wrap !== how)) out.push(`wrap: ${key}`)

    seen.add(key)
  }

  // A line that stands by itself is one line, and a surface that counts otherwise cuts it.
  const alone = (value: unknown): Node[] => nodeOf(value)?.children.flat(Infinity).flatMap(child => (nodeOf(child)?.type === 'Text' ? [nodeOf(child) as Node] : nodeOf(child)?.type === 'Box' ? alone(child) : [])) ?? []

  for (const node of alone(tree)) {
    const text = textIn(node)

    if (text.includes('\n') || (text !== ' ' && node.props.wrap !== 'truncate-end')) out.push(`line: ${JSON.stringify(text)}`)
  }

  return out
}

// ---------------------------------------------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------------------------------------------

export function note(ref: string, says: string, over: Partial<NoteRow> = {}): NoteRow {
  return { ref, says, why: '', said: '', where: '', whom: '', from: '', work: '', when: '', commit: '', replaces: '', old: false, state: '', ...over }
}

export function book(name: string, count: number, over: Partial<BookRow> = {}): BookRow {
  return { book: name, lead: '', module: false, count, old: 0, proposed: 0, ...over }
}

export const PROPOSED: NoteRow = note('payments 9', 'A charge can stay “pending” for 30 seconds; do not send it again.', { why: 'The bank answers late. A second charge takes the money twice.', where: 'src/charge.ts · waitFor', whom: 'orders', from: 'payments', work: 'W-3', when: '17:31', commit: '51e07ab', state: 'proposed' })

/** The open books of a small crew, by their name. */
export const OPENED: Record<string, OpenBook> = {
  '*shared': {
    book: '*shared',
    all: [
      PROPOSED,
      note('6', 'Discounts are rounded per line, not per order.', { why: 'The payment provider adds up the lines.', where: 'src/pricing.ts · roundLine', whom: 'orders, payments', from: 'orders', work: 'W-3', when: '26 Dec', commit: 'bff67ce' }),
      note('5', 'All amounts between services are whole cents.', { whom: 'everybody', from: 'payments', work: 'W-1', when: '12 Dec', state: 'doubt' }),
      note('2', 'The event can arrive twice.', { where: 'src/events.ts', whom: 'orders, payments', from: 'orders', when: '3 Dec', old: true }),
    ],
  },
  '*decisions': {
    book: '*decisions',
    all: [
      note('5', 'Old discount codes stay valid until 31 January.', { why: 'The Christmas mail promised it.', said: 'the old codes must work until the end of january', whom: 'orders', work: 'W-3', when: '18:20', state: 'yours' }),
      note('2', 'Tests run before every pull request.', { whom: 'everybody', when: '9 Dec', state: 'manager' }),
    ],
  },
  orders: {
    book: 'orders',
    all: [
      note('14', 'Discounts are rounded per line, not per order.', { why: 'The payment provider adds up the lines.', where: 'src/pricing.ts · roundLine', whom: 'payments', work: 'W-3', when: '26 Dec', commit: 'bff67ce', state: 'shared', replaces: '6 · Discounts are rounded per order, at the end.' }),
      note('9', 'Old orders have no country; read them as DE.', { why: 'The field came later.', where: 'src/order.ts · country', work: 'W-1', when: '3 Dec' }),
      note('4', 'The mail service refuses more than 10 mails a second.', { where: 'src/mail.ts · send', when: '2 Dec', old: true }),
    ],
    text: { name: 'SERVICE.md', when: '26 Dec', body: '# orders\nTakes a cart to a paid order.\n\n## Run it\nnpm test' },
  },
  billing: {
    book: 'billing',
    all: [
      { ...PROPOSED, whom: 'invoices', part: 'Notes' },
      note('7', 'A refund needs the id of the first charge.', { part: 'Notes', whom: 'billing (payments, refunds)', from: 'payments', when: '20 Dec' }),
      note('5', 'A refund goes back to the card it came from.', { part: 'Decisions', whom: 'billing', from: 'billing', when: '20 Dec', state: 'submanager' }),
      note('3', 'Invoices are never deleted.', { part: 'Decisions', whom: 'billing', when: '9 Dec', state: 'yours', said: 'never delete an invoice' }),
    ],
    text: { name: 'MODULE.md', when: '27 Dec', body: '# billing\nTakes the money and gives it back.' },
  },
}
export const BOOKS: BookRow[] = [book('*shared', 3, { old: 1, proposed: 1 }), book('*decisions', 2), book('orders', 3, { old: 1 }), book('payments', 1, { lead: 'billing' }), book('billing', 3, { module: true, proposed: 1 })]
export const LATEST: LatestRow[] = [
  { book: '*decisions', ref: '5', says: 'Old discount codes stay valid until 31 January.', when: '18:20', proposed: false },
  { book: 'payments', ref: '9', says: PROPOSED.says, when: '17:31', proposed: true },
  { book: 'billing', ref: 'd5', says: 'A refund goes back to the card it came from.', when: '20 Dec', proposed: false },
]
