// What the tests of the pane's tab `Team` share: rows of a view, the pane mounted with a wiring that records every press,
// and `screen`, which lays a drawn tree out in cells as a terminal does, so that a test can hold a whole picture.

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import type { PaneUi, RightsRow, SeatRow, View } from '../../src/core/types'
import { drawPane } from '../../src/ui/pane'
import type { PaneActions, PaneElements } from '../../src/ui/pane'
import { keptFirst } from '../../src/ui/rights'

export const SURFACES = ['terminal', 'desktop'] as const

// The kit files an element under the plugin whose hook drew it: here the test's own.
export const BY = { plugin: 'test' } as const

const PANE = {
  plugin: 'crew',
  component: 'Pane',
  requestId: 'crew-drawing',
  props: { title: 'Crew', isFocused: true, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
} as const

export function seat(over: Partial<SeatRow> & { name: string }): SeatRow {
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
    choices: { model: { own: '', base: 'sonnet' }, effort: { own: '', base: 'medium' }, compactAt: { own: '', base: '30k growth' }, limit: { own: '', base: 'none' } },
    ...over,
  }
}

export function boss(over: Partial<SeatRow> = {}): SeatRow {
  return seat({
    name: 'manager',
    kind: 'manager',
    model: '',
    effort: '',
    action: '',
    canOpen: false,
    choices: { model: { own: '', base: '' }, effort: { own: '', base: '' }, compactAt: { own: '', base: '' }, limit: { own: '', base: 'none' } },
    ...over,
  })
}

export function rightsRow(over: Partial<RightsRow> & { name: string }): RightsRow {
  return { kind: 'service', may: ['edit', 'run'], skills: [], servers: [], plugins: [], later: [], host: '', refused: [], ...over }
}

export function viewOf(over: Partial<View> = {}): View {
  return {
    product: 'shop',
    office: '/home/b/crew/shop',
    halted: '',
    script: '/home/b/crew/shop/.crew/open/{name}.command',
    rows: [],
    monthUsd: 0,
    models: [{ word: 'default', name: 'opus 5.6', listed: true }, { word: 'sonnet', name: 'sonnet 5.6', listed: true }, { word: 'opus', name: 'opus 5.6', listed: true }],
    works: [],
    mail: [],
    rights: [],
    instructions: [],
    hooks: [],
    books: [],
    latest: [],
    ...over,
  }
}

export type Behind = NonNullable<SeatRow['behind']>
export type Core = NonNullable<SeatRow['core']>

// 09:50 on the machine's own clock.
export const FETCHED = new Date(2026, 10, 10, 9, 50).getTime()

export function far(over: Partial<Behind> = {}): Behind {
  return { state: 'number', count: 3, base: 'main', target: 'origin/main', local: false, remote: 'origin', shallow: false, fetched: { at: FETCHED, daysAgo: 0 }, failed: null, ...over }
}

export function coreOf(over: Partial<Core> = {}): Core {
  return { state: 'behind', count: 2, target: 'origin/main', local: false, sign: 'core behind', warn: true, line: '2 commits behind origin/main', offer: 'sync', ask: null, ...over }
}

export function onBranch(branch: string): SeatRow['head'] {
  return { branch, commit: '' }
}

export type Stage = { view: View; ui: PaneUi; calls: string[]; viewOnly: boolean }

export function at(over: Partial<PaneUi> = {}): PaneUi {
  return { tab: 'team', seat: '', typing: '', amount: '', turn: 0, work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [], book: '', note: '', picking: null, naming: false, older: 0, leaf: 0, ...over }
}

/** Draws the pane and records every action. The actions also do to `ui` what the wiring does, so a `redraw()` shows the result of a press. */
export function stand(on: On, view: View, over: Partial<PaneUi> = {}): Stage {
  const stage: Stage = { view, ui: at(over), calls: [], viewOnly: false }
  const say = (text: string): void => void stage.calls.push(text)
  const act: PaneActions = {
    tab: tab => {
      say(`tab ${tab}`)
      stage.ui = { ...stage.ui, tab, typing: '' }
    },
    pick: name => {
      say(`pick ${name}`)
      stage.ui = { ...stage.ui, typing: '', seat: stage.ui.seat === name ? '' : name }
    },
    pickWork: id => say(`pickWork ${id}`),
    pickInstruction: id => say(`pickInstruction ${id}`),
    drop: id => say(`drop ${id}`),
    pickHook: id => say(`pickHook ${id}`),
    dropHook: id => say(`dropHook ${id}`),
    set: (name, key, value) => say(`set ${name} ${key} ${value}`),
    typing: what => {
      say(`typing ${what}`)
      stage.ui = { ...stage.ui, typing: what, turn: stage.ui.turn + (what === '' ? 0 : 1) }
    },
    typed: (name, what, text) => say(`typed ${name} ${what} ${text}`),
    run: name => say(`run ${name}`),
    pause: (name, held) => say(`pause ${name} ${held}`),
    halt: name => say(`halt ${name}`),
    limit: (name, value) => say(`limit ${name} ${value}`),
    open: name => say(`open ${name}`),
    compact: name => say(`compact ${name}`),
    clear: name => say(`clear ${name}`),
    sync: name => say(`sync ${name}`),
    noSync: name => say(`noSync ${name}`),
    hire: path => say(`hire ${JSON.stringify(path)}`),
    budget: (id, extra) => say(`budget ${id} ${extra}`),
    close: id => say(`close ${id}`),
    changeNow: () => say('now'),
    under: (name, lead) => say(`under ${name} ${lead}`),
    tick: (name, sub, was) => say(`tick ${name} ${sub} ${was}`),
    naming: on => {
      say(`naming ${on}`)
      stage.ui = { ...stage.ui, naming: on, turn: stage.ui.turn + 1 }
    },
    named: (name, text) => say(`named ${name} ${text}`),
    pickTeam: () => {
      say('pickTeam')
      stage.ui = { ...stage.ui, picking: stage.ui.picking === null ? Object.fromEntries((stage.view?.rows ?? []).filter(row => row.kind !== 'manager' && row.kind !== 'submanager').map(row => [row.name, row.lead])) : null }
    },
    fireSub: name => say(`fireSub ${name}`),
    handOver: (name, id) => say(`handOver ${name} ${id}`),
    pickBook: book => {
      say(`pickBook ${book}`)
      stage.ui = { ...stage.ui, book: stage.ui.book === book ? '' : book, note: '', older: 0, leaf: 0 }
    },
    pickNote: (ref, page, last) => {
      say(`pickNote ${ref}${last === undefined ? '' : ` to ${last}`}`)
      stage.ui = { ...stage.ui, note: stage.ui.note === ref ? '' : ref, older: page, leaf: 0 }
    },
    openNote: (book, ref) => {
      say(`openNote ${book} ${ref}`)
      stage.ui = { ...stage.ui, tab: 'notes', book, note: ref, older: 0, leaf: 0 }
    },
    shareNote: (name, id) => say(`shareNote ${name} ${id}`),
    refuseNote: (name, id) => say(`refuseNote ${name} ${id}`),
    dropNote: (book, ref) => say(`dropNote ${book} ${ref}`),
    turnNotes: (what, page) => {
      say(`turnNotes ${what} ${page}`)
      stage.ui = { ...stage.ui, [what]: page, ...(what === 'older' ? { note: '' } : {}) }
    },
    pickRights: name => say(`pickRights ${name}`),
    showRights: name => {
      say(`showRights ${name}`)
      stage.ui = { ...stage.ui, tab: 'permissions', member: name, kept: keptFirst(stage.view.rights.find(one => one.name === name)) }
    },
    pressRight: (name, word) => say(`pressRight ${name} ${word}`),
    pickGear: kind => say(`pickGear ${kind}`),
    pageGear: step => say(`pageGear ${step}`),
  }

  on('ui.render', { component: 'Pane' }, ($, e) => drawPane($.ui.resolve(e), stage.view, stage.ui, act, e.props.bodyColumns, e.props.scroll.bodyRows, stage.viewOnly))

  return stage
}

/** The pane at a size. 60 lines unless said otherwise: room for a small team as roomy as it gets. */
export function mount($: Engine, columns = 80, rows = 60, surface: (typeof SURFACES)[number] = 'terminal') {
  return $.ui.mount({ ...PANE, surface, props: { ...PANE.props, bodyColumns: columns, scroll: { offset: 0, bodyRows: rows } } })
}

export type Pane = Awaited<ReturnType<typeof mount>>

export type Node = { type: string; key: string; props: Record<string, unknown>; children: (Node | string)[] }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function nodeOf(value: unknown): Node | string | undefined {
  if (typeof value === 'string') return value
  if (!isRecord(value) || typeof value.type !== 'string') return undefined

  const props = isRecord(value.props) ? value.props : {}
  const children: unknown[] = Array.isArray(value.children) ? value.children : []

  return { type: value.type, key: typeof props.key === 'string' ? props.key : '', props, children: children.flatMap(child => nodeOf(child) ?? []) }
}

/** A drawn element as a tree. */
export function rootOf(drawn: unknown): Node {
  const root = nodeOf(drawn)

  if (root === undefined || typeof root === 'string') throw new Error('nothing drawn')

  return root
}

export async function treeOf(pane: Pane): Promise<Node> {
  return rootOf(await pane.drawn())
}

/** The elements of a surface, to draw with outside a pane: a test that goes through some hundred sizes and texts mounts none of them. */
export async function elements($: Engine, on: On, surface: (typeof SURFACES)[number] = 'terminal'): Promise<PaneElements> {
  const found: PaneElements[] = []

  on('ui.render', { component: 'Pane' }, ($, e) => {
    const els = $.ui.resolve(e)

    found.push(els)

    return drawPane(els, undefined, at(), IDLE, 80, 40)
  })

  const pane = await mount($, 80, 40, surface)

  await pane.unmount()

  const [els] = found

  if (els === undefined) throw new Error('nothing drawn')

  return els
}

/** Actions for a drawing that nobody presses. */
export const IDLE = new Proxy({}, { get: () => () => undefined }) as PaneActions

/** Every element of a tree in document order. */
export function walk(node: Node | string): Node[] {
  return typeof node === 'string' ? [] : [node, ...node.children.flatMap(walk)]
}

export function shown(node: Node | string): string {
  return typeof node === 'string' ? node : node.children.map(shown).join('')
}

/** Cells of a line, counted apart from the code under test: a character of an East Asian script or an emoji takes two. */
export function wide(text: string): number {
  return [...text].reduce((sum, one) => sum + (/\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}|\p{Emoji_Presentation}/u.test(one) ? 2 : /\p{Mn}/u.test(one) ? 0 : 1), 0)
}

/** For a test that draws some hundred times: a busy machine is no fault of it. */
export const SLOW = { timeoutMs: 60_000 } as const

/** Every width from the least a pane is drawn in up to where nothing changes any more. */
export const WIDTHS: readonly number[] = [...Array.from({ length: 49 }, (_, n) => n + 12), 66, 80, 101]

const num = (value: unknown): number => (typeof value === 'number' ? value : 0)
const fill = (text: string, width: number): string => text + ' '.repeat(Math.max(0, width - wide(text)))
const widest = (lines: readonly string[]): number => Math.max(0, ...lines.map(wide))

/** An element as the lines a terminal draws, in a room of so many cells. A line that is wider than its room goes on in the next one, as it would there. */
export function laid(node: Node | string, room: number): string[] {
  const broken = (text: string): string[] => text.split('\n').flatMap(line => (wide(line) <= room ? [line] : [line.slice(0, room), `!! ${line.slice(room)}`]))

  if (typeof node === 'string') return broken(node)

  switch (node.type) {
    case 'Text':
      return broken(shown(node))
    case 'Button':
      return node.props.plain === true ? broken(shown(node)) : broken(`[ ${String(node.props.label)} ]`)
    case 'Input':
      return broken(`${String(node.props.label)}: ${String(node.props.placeholder)}`)
    case 'Select': {
      const options = Array.isArray(node.props.options) ? node.props.options.filter(isRecord) : []

      return broken(`${String(options.find(one => one.value === node.props.value)?.label)} ▾`)
    }
    default: {
      const width = typeof node.props.width === 'number' ? node.props.width : room
      const left = num(node.props.paddingLeft)
      const gap = num(node.props.columnGap)
      const inner = width - left
      let lines: string[] = []

      if (node.props.flexDirection === 'column') {
        lines = node.children.flatMap(child => laid(child, inner))
      } else {
        const parts = node.children.map(child => laid(child, inner))
        const taken = parts.reduce((sum, one) => sum + widest(one), 0)
        const between = node.props.justifyContent === 'space-between' && parts.length > 1 ? Math.max(gap, Math.floor((inner - taken) / (parts.length - 1))) : gap

        // The tabs alone go on in a second line; nothing of a sheet leaves that to the surface.
        if (node.props.flexWrap === 'wrap') {
          for (const [text = ''] of parts) {
            const last = lines[lines.length - 1]

            if (last !== undefined && wide(last) + gap + wide(text) <= inner) lines[lines.length - 1] = `${last}${' '.repeat(gap)}${text}`
            else lines.push(text)
          }
        } else {
          const tall = Math.max(0, ...parts.map(one => one.length))

          lines = Array.from({ length: tall }, (_, line) => parts.map((one, part) => (part === parts.length - 1 ? (one[line] ?? '') : fill(one[line] ?? '', widest(one) + between))).join(''))
        }
      }

      // `!!` marks a line that did not fit: a picture that holds one is wrong, and so is one that is wider than its Box.
      return lines.map(line => (wide(line) > inner ? `!! ${line}` : fill(' '.repeat(left) + line, typeof node.props.width === 'number' ? width : 0)))
    }
  }
}

/** The pane as a terminal shows it, line by line, without the blanks at the end of a line. */
export async function screen(pane: Pane, columns: number): Promise<string[]> {
  return laid(await treeOf(pane), columns).map(line => line.trimEnd())
}

/** The Box of the list of the team alone: the one that holds the rows. */
function boxWith(root: Node, has: (key: string) => boolean): Node | undefined {
  const boxes = walk(root).filter(one => one.type === 'Box' && one.props.flexDirection === 'column' && typeof one.props.width === 'number' && walk(one).some(child => has(child.key)))

  return boxes[boxes.length - 1]
}

/** The lines of the list of the team, from its first row to the last line under it. `hire` stands in it alone, but not in a view-only pane. */
export async function listOf(pane: Pane, columns: number): Promise<string[]> {
  return listIn(await treeOf(pane), columns)
}

export function listIn(root: Node, columns: number): string[] {
  const found = boxWith(root, key => key === 'hire')

  return found === undefined ? [] : laid(found, columns).map(line => line.trimEnd())
}

/** The lines of the details, from their title line on; none while nothing is open. */
export async function detailsOf(pane: Pane, columns: number): Promise<string[]> {
  const root = await treeOf(pane)
  // The title may stand in a Box of its own beside the buttons: that one is no column.
  const found = boxWith(root, key => key.startsWith('title:seat:'))

  return found === undefined ? [] : laid(found, columns).map(line => line.trimEnd())
}

/** The lines of the details from the one with this label up to the next label or empty line. */
export function under(lines: readonly string[], label: string): string[] {
  const from = lines.findIndex(line => line.startsWith(label.padEnd(11)) || line === label)

  if (from < 0) return []

  const next = lines.slice(from + 1).findIndex(line => !line.startsWith(' '.repeat(11)))

  return lines.slice(from, next < 0 ? undefined : from + 1 + next)
}

/** Every control drawn, top to bottom, as `<tag> <key>`, without the tabs. */
export async function keys(pane: Pane): Promise<string[]> {
  return keysIn(await treeOf(pane))
}

export function keysIn(root: Node): string[] {
  return walk(root)
    .filter(one => ['Button', 'Select', 'Input'].includes(one.type) && !one.key.startsWith('tab:'))
    .map(one => `${one.type} ${one.key}`)
}

/** The runs a button is drawn in, each with how it looks: `bold`, `dim`, `open` (on the ground of the open row) and its colour. */
export async function runsOf(pane: Pane, key: string): Promise<[string, string][]> {
  return runsIn(await treeOf(pane), key)
}

export function runsIn(root: Node, key: string): [string, string][] {
  const found = walk(root).find(one => one.key === key)

  return (found?.children ?? []).flatMap((one): [string, string][] =>
    typeof one === 'string' ? [[one, '']] : [[shown(one), [one.props.bold === true ? 'bold' : '', one.props.dimColor === true ? 'dim' : '', one.props.backgroundColor === undefined ? '' : 'open', typeof one.props.color === 'string' ? one.props.color : ''].filter(word => word !== '').join(' ')]],
  )
}

/** A name of 1 to 24 characters, the most a seat's name can have. */
export function nameOf(length: number): string {
  return 'a-seat-with-the-longest-n'.slice(0, length).replace(/-$/, 'x')
}

/** Texts that are hard to draw: empty, very long, with line breaks, with wide characters, with characters that are no text. */
export const ODD: readonly string[] = ['', 'x'.repeat(300), 'one two '.repeat(60), 'first line\nsecond line', '\r\n\r\nafter two empty ones', '割引コードを決済に追加する'.repeat(5), 'W-3 done ✅ 🚀 all of it '.repeat(6), '\u001b[31mred\u001b[0m\u0007 and\ta tab', '\u202eturned\u202c round']

/**
 * A crew with submanagers as the view hands it on: the manager, those directly under it, then each submanager with its members.
 * `over`: what differs in a row, by its name. A submanager whose row is not named rests.
 */
export function placed(modules: Record<string, readonly string[]>, own: readonly string[] = [], over: Record<string, Partial<SeatRow>> = {}): SeatRow[] {
  return [
    boss(over.manager),
    ...own.map(name => seat({ name, ...over[name] })),
    ...Object.entries(modules).flatMap(([lead, team]) => [seat({ name: lead, kind: 'submanager', model: 'opus', effort: 'high', team: [...team], root: `/desk/${lead}`, ...over[lead] }), ...team.map(name => seat({ name, lead, ...over[name] }))]),
  ]
}

const NAMES =
  'catalog search cart checkout orders reviews offers promos coupons gifts wishlist products pricing images payments invoices refunds tax gateway fraud currency exports reports payouts stock shipping returns stores tracking labels carriers sellers auth accounts emails notify profiles loyalty support media help metrics feeds partners docs'.split(' ')

/** Forty-five members in so many modules, each with a percentage, all at rest. */
export function many(modules: number): SeatRow[] {
  const leads = ['sales', 'billing', 'delivery', 'users', 'growth', 'content', 'partner', 'finance'].slice(0, modules)
  const teams = Object.fromEntries(leads.map((lead, at) => [lead, NAMES.filter((_, n) => n % modules === at)]))

  return placed(teams).map((row, n) => ({ ...row, contextPercent: 4 + ((n * 17) % 61), warmth: n % 4 === 0 ? ('warm' as const) : ('cold' as const) }))
}

/** Numbers that look like chance and are the same in every run. */
export function dice(seed: number): (sides: number) => number {
  let state = seed

  return sides => {
    state = (state + 0x6d2b79f5) >>> 0

    let t = Math.imul(state ^ (state >>> 15), 1 | state)

    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) % sides
  }
}
