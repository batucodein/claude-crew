// The tab `Team`: every seat in one list, and the details of the one that is open (src/ui/member.tsx). Who needs the boss
// stands first, then who works, then who rests. Every seat looks alike: its sign says its state, and its name is never dim.

import type { RenderElement } from 'claude-code'

import { behindWord, branchShort, rowParts } from '../core/behind'
import { homeBranch } from '../core/copies'
import { usd } from '../core/text'
import type { Phase, SeatRow } from '../core/types'
import { WARMTH, cutName, cutText, headed, joined, meter, plain, size, spread, widthOf } from './cells'
import type { Seg } from './cells'
import { rowKey } from './keys'
import { OPEN } from './kit'
import type { Ctx, Sheet } from './kit'
import { atLimit, doing, memberDetails, opener, raise, stateOf, why } from './member'
import { broken, padded, presses, pressesWidth } from './parts'
import type { Press } from './parts'

/** One sign per phase, a single cell wide in a terminal, with a space behind it. */
const SIGNS: Record<Phase, Seg> = {
  'needs you': { text: '▌ ', color: 'warning' },
  working: { text: '● ', color: 'success' },
  queued: { text: '○ ' },
  waiting: { text: '~ ' },
  elsewhere: { text: '» ' },
  retrying: { text: '× ', color: 'error' },
  idle: { text: '◌ ' },
  paused: { text: '‖ ' },
}
const SIGN = 2

/** The phases with nothing going on. */
const RESTING: readonly Phase[] = ['idle', 'paused']

/** The share of a row that a name may take. */
const NAME_SHARE = 0.4
/** Cells of the bar in a row. In a list narrower than `BAR_FROM` the percentage stands alone. */
const BAR = 5
const BAR_FROM = 36
/** Cells a percentage takes, up to `100%`. */
const PERCENT = 4
/** What a name is cut to in the columns, where that gives a second one. */
const COLUMN_NAME = 12
/** Cells between two columns. */
const BETWEEN = 2
/** The least that is left of where a seat stands before a part of how that lies gives way, in cells. */
const PLACE_LEAST = 12
/** The least room in which a cut branch still says something, and what a long one keeps before anything else gives way, in cells. */
const BRANCH_LEAST = 6
const BRANCH_KEPT = 10
/** Cells the button `Now` takes beside a line, with the cell before it. */
const NOW_ROOM = 8
/** The most lines a change to Crew that waits takes. */
const CHANGE_LINES = 3

/**
 * How close the list stands, from roomy to tight. What matters least gives way first: the seats at rest go into columns, then
 * those at work lose the line with their task, then those that need the boss their buttons (the details have them).
 */
type Level = { card: boolean; task: boolean; columns: 'no' | 'rest' | 'all'; gaps: boolean }

const CLOSEST: Level = { card: false, task: false, columns: 'rest', gaps: true }
const LEVELS: readonly Level[] = [
  { card: true, task: true, columns: 'no', gaps: true },
  { card: true, task: true, columns: 'rest', gaps: true },
  { card: true, task: false, columns: 'rest', gaps: true },
  CLOSEST,
]
/** With submanagers their rows part the modules, so the empty lines go before the buttons; and at last those at work stand in the columns too. */
const TIGHT: Level = { card: false, task: false, columns: 'rest', gaps: false }
const TIGHTEST: Level = { ...TIGHT, columns: 'all' }
const MODULES: readonly Level[] = [...LEVELS.slice(0, 3), { ...TIGHT, card: true }, TIGHT]

function hasModules(ctx: Ctx): boolean {
  return ctx.view.rows.some(row => row.kind === 'submanager')
}

/** A seat in the list: the lines of its button, and the buttons on a line of their own under it. */
type Entry = { row: SeatRow; lines: Seg[][]; buttons: Press[] }

/** One group of the list: entries under each other, or columns of them, filled downwards. */
type Group = { entries: Entry[] } | { columns: Entry[][]; width: number }

/** What every row of the list is laid out by: its width, the width of the names, whether any percentage is known, and whether there are modules. */
type Frame = { room: number; name: number; figures: boolean; modules: boolean }

/** The sign and the name, which stands in a column of its own. */
function head(row: SeatRow, name: number): Seg[] {
  return [SIGNS[row.phase] ?? SIGNS.idle, { text: padded(cutName(plain(row.name), name), name + 2), bold: true }]
}

/** The percentage alone, in the colour of `warm` or `cold`, which the bar has where there is one. */
function percent(row: SeatRow): Seg[] {
  return row.contextPercent === null ? [] : [{ text: `${row.contextPercent}%`.padStart(PERCENT), ...(row.warmth === '' ? {} : { color: WARMTH[row.warmth] }) }]
}

function gauge(row: SeatRow, room: number): Seg[] {
  return room < BAR_FROM ? percent(row) : meter(row, BAR)
}

/** One line whose text is read before its figures: the bar gives way to it, then the percentage. */
function textFirst(room: number, left: readonly Seg[], figures: readonly Seg[][]): Seg[] {
  const right = figures.find(one => size(left) + (size(one) > 0 ? 2 + size(one) : 0) <= room) ?? []

  return spread(room, left, right)
}

/** The buttons under a seat that needs the boss: the one that solves it and `Open`, as many as fit into one line. */
function solving(ctx: Ctx, row: SeatRow, room: number): Press[] {
  if (ctx.viewOnly) return []

  const solves = [...raise(ctx, row, `raise:${row.name}`), ...(atLimit(row) || row.action !== 'retry' ? [] : stateOf(ctx, row, `card-state:${row.name}`).map(one => ({ ...one, main: true })))]
  const all = [...solves, ...(row.kind === 'manager' ? [] : [opener(ctx, row, `card-open:${row.name}`)])]

  return pressesWidth(all, room) <= room ? all : all.slice(0, 1)
}

/** Why a seat needs the boss, in the room there is: a limit gives way to its figures alone. */
function reason(row: SeatRow, room: number): Seg {
  const said = why(row)

  return { text: atLimit(row) && widthOf(said) > room ? `${usd(row.monthUsd)} of ${usd(row.limitUsd)}` : said, color: 'warning' }
}

function needing(ctx: Ctx, row: SeatRow, frame: Frame, card: boolean): Entry {
  const { room, name } = frame

  if (!card) {
    // The module stays, since the row stands apart from it; the percentage goes first, then the start of the reason.
    const module: Seg[] = row.lead === '' ? [] : [{ text: `${plain(row.lead)}  `, dim: true }]
    const left = [...head(row, name), ...module]
    const said: Seg = frame.modules ? reason(row, room - size(left)) : { text: why(row), color: 'warning' }

    return { row, lines: [textFirst(room, [...left, said], [percent(row)])], buttons: [] }
  }

  return { row, lines: [spread(room, [...head(row, name), { text: plain(row.lead), dim: true }], gauge(row, room)), spread(room, [SIGNS['needs you'], { text: why(row), color: 'warning' }], [])], buttons: solving(ctx, row, room - SIGN) }
}

/** The sign of a seat's core: in the warning colour where the row says so, and never dim. */
function coreSign(row: SeatRow): Seg[] {
  return row.core === null || row.core.sign === '' ? [] : [{ text: row.core.sign, ...(row.core.warn ? { color: 'warning' as const } : {}) }]
}

/** Where a seat at work stands: its task, and before it the branch of its folder where that is not the one of the task; without a task, where that is not the one it rests on. */
function place(row: SeatRow): string {
  const task = plain(row.task)
  const branch = plain(branchShort(row.name, row.head))
  const own = row.head?.branch === (task === '' ? homeBranch(row.name) : `crew/${row.name}/${task.split(' ')[0] ?? ''}`)

  return [own ? '' : branch, task].filter(part => part !== '').join(' · ')
}

/** The second line of a seat at work, or none where there is nothing to say: where it stands, and flush right how that lies. The number gives way first, then the sign of the core. */
function standing(row: SeatRow, room: number): Seg[][] {
  const where = place(row)
  const left: Seg[] = [{ text: ' '.repeat(SIGN) }, { text: where, dim: true }]
  // Beside nothing `up to date` says nothing either.
  const number: Seg[] = [{ text: where === '' && row.behind?.count === 0 ? '' : plain(behindWord(row.behind)), dim: true }]
  const sign = coreSign(row)
  const least = Math.min(size(left), SIGN + PLACE_LEAST)
  const right = [joined([number, sign]), sign].find(one => size(one) > 0 && room - size(one) - 2 >= least) ?? []

  return size(left) === SIGN && size(right) === 0 ? [] : [spread(room, left, right)]
}

function working(row: SeatRow, frame: Frame, task: boolean): Entry {
  const { room, name } = frame
  const left = [...head(row, name), { text: doing(row) }]
  const first = row.phase === 'retrying' ? textFirst(room, left, [gauge(row, room), percent(row)]) : spread(room, left, gauge(row, room))

  return { row, lines: [first, ...(task ? standing(row, room) : [])], buttons: [] }
}

/**
 * A seat at rest in one line. What is as it should be is left out: the seat's parked branch, and a branch that is up to date.
 * Where the line is too narrow for all of it this gives way, in this order: the end of a long branch's name, the month's
 * spend, the word of the state, which the sign in front says too, the bar. Then the number of commits, the branch, and last
 * the sign of the core (`rowParts`).
 */
function resting(row: SeatRow, frame: Frame): Entry {
  const { room, name, figures } = frame
  const named = head(row, name)
  const pending: Seg[] = row.pending > 0 ? [{ text: `${row.pending} pending`, dim: true }] : []
  const state = joined([[{ text: row.phase, dim: true }], pending])
  // Without a percentage of its own the spend still stands under that of the other rows.
  const known = size(gauge(row, room)) > 0 || !figures ? gauge(row, room) : [{ text: ' '.repeat(room < BAR_FROM ? PERCENT : BAR + 5) }]
  const spent: Seg[] = [{ text: `${usd(row.monthUsd)}${size(known) > 0 ? '  ' : ''}`, dim: true }, ...known]
  const branch = row.head === null || row.head.branch === homeBranch(row.name) ? null : { ...row.head, branch: plain(row.head.branch) }
  const behind = row.behind === null || row.behind.count === 0 ? null : { ...row.behind, remote: plain(row.behind.remote) }
  const [short, number, sign] = [branchShort(row.name, branch), behindWord(behind), row.core?.sign ?? '']
  const way = (left: readonly Seg[], right: readonly Seg[]): { line: Seg[]; fits: boolean; sign: boolean; name: boolean; number: boolean } => {
    const free = room - size(named) - size(left) - (size(left) > 0 ? 3 : 0) - (size(right) > 0 ? size(right) + 2 : 0)
    const lies = free < BRANCH_LEAST ? { lead: '', sign: '', warn: false } : rowParts({ name: row.name, head: branch, behind, core: row.core }, free)

    return {
      line: spread(room, [...named, ...joined([[...left], [{ text: lies.lead, dim: true }, { text: lies.sign, ...(lies.warn ? { color: 'warning' as const } : {}) }]])], right),
      // With nothing behind it `left` needs no ` · `.
      fits: free >= -3,
      sign: lies.sign === sign,
      name: widthOf(lies.lead) >= Math.min(widthOf(short), BRANCH_KEPT),
      number: lies.lead.includes(number),
    }
  }
  const quiet = short === '' && number === '' && sign === ''
  const ways = [way(state, spent), way(state, known), ...(quiet && pending.length === 0 ? [] : [way(pending, known), way(pending, percent(row))])]
  const fitting = ways.filter(one => one.fits)
  const best = fitting.find(one => one.sign && one.name && one.number) ?? fitting.find(one => one.sign && one.name) ?? (sign === '' ? undefined : fitting.find(one => one.sign)) ?? fitting[0] ?? way(state, known)

  return { row, lines: [best.line], buttons: [] }
}

/** The seats at rest in columns, each its sign, its name and the percentage; undefined where not even two columns fit. `all`: every seat at rest, so that the columns of all modules stand under each other. */
function columns(rows: readonly SeatRow[], all: readonly SeatRow[], room: number): Group | undefined {
  const longest = Math.max(...all.map(row => widthOf(plain(row.name))))
  const width = (name: number): number => SIGN + name + 1 + PERCENT
  const across = (name: number): number => Math.floor((room + BETWEEN) / (width(name) + BETWEEN))
  const name = across(longest) < 2 ? Math.min(longest, COLUMN_NAME) : longest

  if (across(name) < 2) return undefined

  const down = Math.ceil(rows.length / across(name))
  const cell = (row: SeatRow): Entry => ({
    row,
    lines: [[SIGNS[row.phase] ?? SIGNS.idle, { text: padded(cutName(plain(row.name), name), name + 1), bold: true }, ...(row.contextPercent === null ? [{ text: ' '.repeat(PERCENT) }] : percent(row))]],
    buttons: [],
  })

  return { columns: Array.from({ length: Math.ceil(rows.length / down) }, (_, at) => rows.slice(at * down, (at + 1) * down).map(cell)), width: width(name) }
}

/** Groups that stand together, no empty line between them. */
type Block = Group[]

/** `~ billing   waits on payments ───────── ━────  20%`: a submanager's row heads its module, and its line parts it from the one above. */
function heading(row: SeatRow, frame: Frame): Entry {
  const left = head(row, frame.name)
  const right = gauge(row, frame.room)
  const says: Seg = row.phase === 'needs you' ? reason(row, frame.room - size(left) - size(right) - 2) : { text: doing(row) }

  return { row, lines: [headed(frame.room, [...left, says], right)], buttons: [] }
}

/** Those at work first; in both parts the order stays. */
function restingLast(rows: readonly SeatRow[]): SeatRow[] {
  const rests = (row: SeatRow): boolean => RESTING.includes(row.phase)

  return [...rows.filter(row => !rests(row)), ...rows.filter(rests)]
}

/** The blocks of the list as they stand at one level: who needs the boss, then the manager with those directly under it, then each submanager with its own. */
function blocksOf(ctx: Ctx, room: number, level: Level): Block[] {
  const { rows } = ctx.view
  const frame: Frame = {
    room,
    name: Math.min(Math.max(0, ...rows.map(row => widthOf(plain(row.name)))), Math.floor(room * NAME_SHARE)),
    figures: rows.some(row => row.contextPercent !== null),
    modules: hasModules(ctx),
  }
  const subs = rows.filter(row => row.kind === 'submanager')
  const needs = rows.filter(row => row.phase === 'needs you' && !subs.includes(row))
  const others = rows.filter(row => !needs.includes(row) && !subs.includes(row))
  const inColumns = others.filter(row => level.columns === 'all' || RESTING.includes(row.phase))
  const work = (some: readonly SeatRow[]): Group[] => {
    const all = some.filter(row => !inColumns.includes(row))

    return all.length === 0 ? [] : [{ entries: all.map(row => working(row, frame, level.task)) }]
  }
  const rest = (some: readonly SeatRow[]): Group[] => {
    const all = restingLast(some.filter(row => inColumns.includes(row)))

    if (all.length === 0) return []

    return [(level.columns === 'no' ? undefined : columns(all, inColumns, room)) ?? { entries: all.map(row => resting(row, frame)) }]
  }
  const first: Block[] = needs.length === 0 ? [] : [[{ entries: needs.map(row => needing(ctx, row, frame, level.card)) }]]

  // Without submanagers the three groups of a flat team.
  if (subs.length === 0) return [...first, ...work(others).map(one => [one]), ...rest(others).map(one => [one])]

  const own = others.filter(row => !subs.some(one => one.name === row.lead))
  const module = (lead: SeatRow): Block => {
    const team = others.filter(row => row.lead === lead.name)

    return [{ entries: [lead.phase === 'needs you' && level.card ? needing(ctx, lead, frame, true) : heading(lead, frame)] }, ...work(team), ...rest(team)]
  }

  return [
    ...first,
    // A submanager that needs the boss stands before the others with all of its module, so that every member stays under its own.
    ...subs.filter(row => row.phase === 'needs you').map(module),
    [...work(own), ...rest(own)],
    ...subs.filter(row => row.phase !== 'needs you').map(module),
  ].filter(block => block.length > 0)
}

/** The line of a change to Crew that waits: in two where one does not hold it, since whom it waits for is what `Now` is pressed for. */
function changeLines(ctx: Ctx, room: number): Seg[][] {
  const { change } = ctx.view

  if (change === undefined) return []

  const free = change.now && !ctx.viewOnly ? room - NOW_ROOM : room
  const until = plain(change.until).replace(/^[ ·]+/, '')

  if (until === '' || widthOf(plain(change.text)) <= free) return [[{ text: cutText(plain(change.text), free) }]]

  return [[{ text: cutText(plain(change.text.slice(0, change.text.length - change.until.length)), free) }], ...broken(until, free - SIGN, {}, CHANGE_LINES - 1).map(segs => [{ text: ' '.repeat(SIGN) }, ...segs])]
}

/** Whether an empty line stands before a block. The manager's own has no row that names it: after a module it always has one. */
function parted(block: Block | undefined, at: number, before: Block | undefined, gaps: boolean): boolean {
  const module = (one: Block | undefined): boolean => {
    const [group] = one ?? []

    return group !== undefined && 'entries' in group && group.entries[0]?.row.kind === 'submanager'
  }

  return at > 0 && (gaps || (module(before) && !module(block)))
}

/** Lines the list takes with these blocks, all that stands under them included. */
function height(ctx: Ctx, blocks: readonly Block[], room: number, gaps: boolean): number {
  const seats = blocks.map(block => block.reduce((all, group) => all + ('columns' in group ? (group.columns[0]?.length ?? 0) : group.entries.reduce((sum, one) => sum + one.lines.length + (one.buttons.length > 0 ? 1 : 0), 0)), 0))
  const below = (ctx.viewOnly ? 0 : 1) + changeLines(ctx, room).length

  return Math.max(1, seats.reduce((sum, one) => sum + one, 0) + blocks.filter((block, at) => parted(block, at, blocks[at - 1], gaps)).length) + (below > 0 ? 1 + below : 0)
}

/** The roomiest level that stands in `lines` lines, else the closest one. With modules that one, in which a row no longer says what a member does, only where the one before it cannot stand even with the least details. */
function levelFor(ctx: Ctx, room: number, lines: number, most: number): Level {
  const fits = (level: Level, within: number): boolean => height(ctx, blocksOf(ctx, room, level), room, level.gaps) <= within

  if (!hasModules(ctx)) return LEVELS.find(one => fits(one, lines)) ?? CLOSEST

  return MODULES.find(one => fits(one, lines)) ?? (fits(TIGHT, most) ? TIGHT : TIGHTEST)
}

function list(ctx: Ctx, room: number, lines: number, under?: RenderElement, most = lines): RenderElement {
  const { kit, view, ui, act, viewOnly } = ctx
  const { Box, Input } = kit.els
  const level = levelFor(ctx, room, lines, most)
  const blocks = blocksOf(ctx, room, level)
  const isOpen = (one: Entry): boolean => one.row.name === ui.seat
  const pressed = (one: Entry, width: number): RenderElement => kit.row(rowKey('seat', one.row.name, isOpen(one)), one.lines, width, isOpen(one), () => act.pick(one.row.name))
  const entry = (one: Entry): RenderElement[] => [
    pressed(one, room),
    ...(one.buttons.length === 0
      ? []
      : [
          <Box width={room} {...(isOpen(one) ? { backgroundColor: OPEN } : {})}>
            {kit.line([SIGNS['needs you']], SIGN)}
            {presses(kit, one.buttons, room - SIGN)}
          </Box>,
        ]),
    ...(isOpen(one) && under !== undefined ? [under] : []),
  ]
  const drawn = (group: Group): RenderElement[] =>
    'columns' in group
      ? [
          <Box columnGap={BETWEEN}>
            {group.columns.map(column => (
              <Box flexDirection="column" width={group.width}>
                {column.map(one => pressed(one, group.width))}
              </Box>
            ))}
          </Box>,
          // A column has no room under a row: the details stand under all of them.
          ...(under !== undefined && group.columns.flat().some(isOpen) ? [under] : []),
        ]
      : group.entries.flatMap(entry)
  const now = view.change?.now === true && !viewOnly
  const waits = changeLines(ctx, room)

  return (
    <Box flexDirection="column" width={room}>
      {blocks.length === 0 && kit.line([{ text: 'no seats', dim: true }], room)}
      {blocks.flatMap((block, at) => [...(parted(block, at, blocks[at - 1], level.gaps) ? [kit.gap()] : []), ...block.flatMap(drawn)])}
      {(!viewOnly || view.change !== undefined) && kit.gap()}
      {!viewOnly && (
        <Input
          key="hire"
          label="Hire"
          placeholder="folder"
          submitLabel="hire"
          onSubmit={text => {
            if (text.trim() !== '') act.hire(text.trim())
          }}
        />
      )}
      {kit.lines(waits.slice(0, -1), room)}
      {waits.slice(-1).map(line => (
        <Box columnGap={1}>
          {kit.line(line, size(line))}
          {now && kit.button('change:now', 'Now', act.changeNow)}
        </Box>
      ))}
    </Box>
  )
}

export function teamSheet(ctx: Ctx): Sheet {
  const open = ctx.view.rows.find(row => row.name === ctx.ui.seat)

  return {
    least: room => {
      const closest = hasModules(ctx) ? TIGHTEST : CLOSEST

      return height(ctx, blocksOf(ctx, room, closest), room, closest.gaps)
    },
    list: (room, lines, under, most) => list(ctx, room, lines, under, most),
    ...(open === undefined ? {} : { detail: (room: number) => memberDetails(ctx, open, room) }),
  }
}
