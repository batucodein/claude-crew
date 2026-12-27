// The tab `Permissions` (PROTOCOL 19): what each member may do and has, one row for each; and the details of one, where
// every permission is a box and what the boss has can be given. What a press does is src/ui/rights.ts.

import type { RenderElement } from 'claude-code'

import { CATALOG, EVERY, itemLabel, itemOf, itemWord, listOf, mayUseServer, mayUseSkill, openThrough, pluginName, rightsLine } from '../core/permissions'
import type { Rights } from '../core/permissions'
import type { GearRow, KeptName, RefusedRow, RightsRow } from '../core/types'
import { cut, cutName, fold, joined, plain, size, spread, widthOf, wrap } from './cells'
import type { Seg } from './cells'
import { addKey, pageKey, rowKey, titleKey } from './keys'
import type { Ctx, Sheet } from './kit'
import { empty, facts, names as nameLines, padded, pressRows, stack, title } from './parts'
import { entryNames, gearFor, hasItem, lateNames, namesOf, rightsForList, rightsOfRow } from './rights'
import type { NameItem } from './rights'

/** What stands before a line of an open member that can be on or off, and before one that cannot. */
const ON = '[x] '
const OFF = '[ ] '
const NO_BOX = '    '
/** Cells a line is set in under the row or the button it belongs to. */
const INDENT = 2
/** The least room beside a member's name in which what it may do goes on in a column of its own; with less it goes on under the name. */
const MAY_LEAST = 24
/** The share of a row that a name takes at most, where what the member may do stands beside it. */
const NAME_SHARE = 0.4
/** The cells a name is cut to in the closest list, where that makes room for a second column. */
const NAME_CLOSE = 12
/** How many names of a list are drawn at once: a boss can have some hundred skills, and a pane shows about 30 lines. */
export const GEAR_PAGE = 20
/** The button that opens each list, in the order they stand in, the longest label that fits first. */
const ADD: readonly { kind: GearRow['kind']; labels: readonly string[] }[] = [
  { kind: 'skill', labels: ['Add a skill', 'Skill'] },
  { kind: 'mcp', labels: ['Add an MCP server', 'Add MCP', 'MCP'] },
  { kind: 'plugin', labels: ['Add a plugin', 'Plugin'] },
]

// ---------------------------------------------------------------------------------------------------------------
// The words of a member's rights
// ---------------------------------------------------------------------------------------------------------------

/** A name as it is shown: a plugin without the place it was installed from. */
function nameShown(item: NameItem): string {
  return item.name === EVERY ? itemLabel(item) : plain(item.kind === 'plugin' ? pluginName(item.name) : item.name)
}

/** A need or an item as a list names it: `merge`, `skill ux`, `mcp github`, `claude`. */
function needShown(need: string): string {
  const item = itemOf(need)

  return item === undefined || item.kind === 'may' ? plain(need) : `${item.kind} ${nameShown(item)}`
}

/** The ids of what a member may do, as `rightsLine` writes them; `nothing` for none. */
export function mayParts(rights: Rights): string[] {
  return rightsLine({ ...rights, skills: [], servers: [], plugins: [] }).split(' · ')
}

/**
 * What a member has beside its permissions, each only where there is something. `Next start`: what works from the start
 * of its next session on.
 *
 *   Skills     house-style · docs-kit:glossary
 *   MCP        github
 *   Plugins    design
 *   Next start push, mcp github
 */
export function assignedLines(row: RightsRow, room: number): Seg[][] {
  const named = (label: string, kind: NameItem['kind']): Seg[][] => nameLines(label, namesOf(row).filter(item => item.kind === kind).map(nameShown), room)

  return [...named('Skills', 'skill'), ...named('MCP', 'mcp'), ...named('Plugins', 'plugin'), ...nameLines('Next start', row.later.map(needShown), room, {}, true)]
}

/** `Refused    merge 2×, skill ux 1×`; no line where nothing was refused. */
export function refusedLines(rows: readonly RefusedRow[], room: number): Seg[][] {
  return nameLines('Refused', rows.map(row => `${needShown(row.need)} ${row.n}×`), room, { color: 'warning' }, true)
}

// ---------------------------------------------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------------------------------------------

/** Cells of the column of the names where what a member may do stands beside them, with the two between. */
function nameRoom(rows: readonly RightsRow[], room: number): number {
  return Math.min(Math.max(0, ...rows.map(row => widthOf(row.name))), Math.floor(room * NAME_SHARE)) + 2
}

function named(name: string, pad: number): Seg {
  return { text: padded(cutName(name, pad - 2), pad), bold: true }
}

/**
 * `orders  edit · run · push                GitHub`: a member, the permissions it has, and the server its repository
 * lies on; under it what is assigned and what was refused. A permission is never cut away: what does not fit goes on in
 * the next line, and the server gives way to it.
 */
function roomyLines(row: RightsRow, room: number, pad: number): Seg[][] {
  const parts = mayParts(rightsOfRow(row)).map((text): Seg[] => [{ text }])
  const text = joined(parts)
  const right: Seg[] = row.host === '' ? [] : [{ text: row.host, dim: true }]
  const under = [...assignedLines(row, room - INDENT), ...refusedLines(row.refused, room - INDENT)].map(segs => [{ text: ' '.repeat(INDENT) }, ...segs])
  const head = named(row.name, pad)
  const wide = room - pad >= MAY_LEAST

  if (pad + size(text) <= room && (wide || widthOf(row.name) + 2 <= pad)) return [spread(room, [head, ...text], pad + size(text) + 2 + size(right) <= room ? right : []), ...under]
  if (wide) return [...fold(parts, room, pad).map((segs, at) => (at === 0 ? [head, ...segs.slice(1)] : segs)), ...under]

  return [[{ text: row.name, bold: true }], ...fold(parts, room, INDENT), ...under]
}

/** `orders  edit · run · push · +3      refused`: one line, with how many permissions it leaves out. */
function oneLineOf(row: RightsRow, room: number, pad: number): Seg[] {
  const parts = mayParts(rightsOfRow(row))
  const right: Seg[] = row.refused.length === 0 ? [] : [{ text: 'refused', color: 'warning' }]
  const at = (count: number): Seg[] => joined([...parts.slice(0, count), ...(count < parts.length ? [`+${parts.length - count}`] : [])].map(text => [{ text }]))
  // The word leaves where the shortest way to say what the member may do would not fit beside it.
  const flushed = pad + size(at(0)) + 2 + size(right) <= room ? right : []
  const free = room - pad - (flushed.length === 0 ? 0 : 2 + size(flushed))
  let count = parts.length

  while (count > 0 && size(at(count)) > free) count -= 1

  return spread(room, [named(row.name, pad), ...at(count)], flushed)
}

/** The closest list: columns of a name and how many permissions it has, filled downwards. */
type Grid = { across: number; down: number; name: number; count: number }

function gridOf(rows: readonly RightsRow[], room: number): Grid {
  const longest = Math.max(0, ...rows.map(row => widthOf(row.name)))
  const count = Math.max(1, ...rows.map(row => String(row.may.length).length))
  const across = (name: number): number => Math.max(1, Math.floor((room + 2) / (name + 2 + count + 2)))
  const name = across(longest) === 1 && across(Math.min(longest, NAME_CLOSE)) > 1 ? NAME_CLOSE : Math.min(longest, Math.max(1, room - 2 - count))
  const most = across(name)

  return { across: most, down: Math.ceil(rows.length / most), name, count }
}

export function permissionsSheet(ctx: Ctx): Sheet {
  const { kit, view, ui, act } = ctx
  const { Box } = kit.els
  const rows = view.rights
  const picked = rows.find(row => row.name === ui.member)
  const button = (row: RightsRow, all: readonly (readonly Seg[])[], room: number): RenderElement => kit.row(rowKey('rights', row.name, row === picked), all.map(segs => spread(room, segs, [])), room, row === picked, () => act.pickRights(row.name))

  return {
    least: room => Math.max(1, gridOf(rows, room).down),
    list: (room, lines, under) => {
      if (rows.length === 0) return empty(kit, room, 'no members')

      const pad = nameRoom(rows, room)
      const roomy = rows.map(row => roomyLines(row, room, pad))
      const grid = gridOf(rows, room)

      if (roomy.reduce((sum, all) => sum + all.length, 0) <= lines) return stack(kit, room, rows.map((row, at) => ({ row: button(row, roomy[at] ?? [], room), open: row === picked })), under)
      if (rows.length <= lines || grid.across === 1) return stack(kit, room, rows.map(row => ({ row: button(row, [oneLineOf(row, room, pad)], room), open: row === picked })), under)

      // Drawn line by line, so that the details can stand right under the line of the open one.
      const cell = (row: RightsRow): RenderElement => {
        const count: Seg = { text: String(row.may.length).padStart(grid.count), ...(row.refused.length > 0 ? { color: 'warning' as const } : {}) }

        return button(row, [[named(row.name, grid.name + 2), count]], grid.name + 2 + grid.count)
      }
      const across = Array.from({ length: grid.down }, (_, line) => rows.filter((_row, at) => at % grid.down === line))

      return stack(kit, room, across.map(line => ({ row: <Box columnGap={2}>{line.map(cell)}</Box>, open: picked !== undefined && line.includes(picked) })), under)
    },
    ...(picked === undefined ? {} : { detail: (room: number) => detailOf(ctx, picked, room) }),
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The details of one member
// ---------------------------------------------------------------------------------------------------------------

/** A line of an open member that a press gives or takes: its word, whether it is on, and the lines it is drawn in. */
type RightLine = { word: string; on: boolean; lines: Seg[][] }

/** A label behind its box, as lines of at most `room` cells: what does not fit goes on in the next line under the label. */
function boxed(box: string, label: string, room: number): Seg[][] {
  return wrap(label, Math.max(1, room - box.length)).map((text, at) => [{ text: (at > 0 ? NO_BOX : box) + text }])
}

/**
 * `[ ] approve and merge pull requests · refused 2×`: the box, what it stands for, and what there is to say of it. What
 * does not fit goes on in the next line under the label, so that no word of it is lost: two labels may differ in their
 * last words alone.
 */
function saidLines(box: string, label: string, said: readonly Seg[], room: number): Seg[][] {
  const least = Math.max(1, room - box.length)
  const lines = boxed(box, label, room)

  for (const seg of said) {
    const last = lines[lines.length - 1]

    if (last !== undefined && size(last) + 3 + widthOf(seg.text) <= room) last.push({ text: ' · ' }, seg)
    else lines.push([{ text: NO_BOX }, ...cut([seg], least)])
  }

  return lines
}

/**
 * The lines of an open member: the whole catalog, then the names it has and those it was refused, by kind and name.
 * `late`: the names it was refused since the entry was opened, which stand at its end.
 */
function rightLines(row: RightsRow, rights: Rights, kept: readonly KeptName[], room: number): { may: RightLine[]; names: RightLine[]; late: RightLine[] } {
  const later = new Set(row.later)
  const refused = (word: string): Seg[] => row.refused.filter(one => one.need === word).map(one => ({ text: `refused ${one.n}×`, color: 'warning' as const }))
  const next = (word: string): Seg[] => (later.has(word) ? [{ text: 'from next start' }] : [])
  const lineOf = (word: string, on: boolean, label: string, said: readonly Seg[]): RightLine => ({ word, on, lines: saidLines(on ? ON : OFF, label, said, room) })
  const name = (item: NameItem): RightLine => {
    const word = itemWord(item)
    const on = hasItem(rights, item)

    return lineOf(word, on, item.name === EVERY ? nameShown(item) : itemLabel({ kind: item.kind, name: nameShown(item) }), [...(on ? [] : refused(word)), ...next(word)])
  }

  return {
    may: CATALOG.map(one => lineOf(one.id, rights.may[one.id], one.label, [...refused(one.id), ...(openThrough(rights, one.id) === undefined ? [] : [{ text: 'its programs still can' }]), ...next(one.id)])),
    names: entryNames(row, kept).map(name),
    late: lateNames(row, kept).map(name),
  }
}

/** What Claude Code's own check refused a member: no permission of Crew's opens it, so it has no box. */
function checkLines(row: RightsRow, room: number): Seg[][] {
  return row.refused.filter(one => one.need === 'claude').flatMap(one => saidLines(NO_BOX, "Claude Code's own check", [{ text: `refused ${one.n}×`, color: 'warning' }, ...(plain(one.what) === '' ? [] : [{ text: plain(one.what) }])], room))
}

/** What can be given to a member of one kind, and what was given to it from this list since it was opened. */
function gearOf(gear: readonly GearRow[], kind: GearRow['kind'], row: RightsRow, kept: readonly KeptName[]): GearRow[] {
  const rights = rightsForList(row, kept)

  return gearFor(gear, kind, row, name => (kind === 'skill' ? mayUseSkill(rights, name) : kind === 'mcp' ? mayUseServer(rights, name) : rights.plugins.includes(name)))
}

/** One of the three lists of an open member: at most `GEAR_PAGE` names, under a line for each place they come from. */
function gearList(ctx: Ctx, row: RightsRow, rights: Rights, kind: GearRow['kind'], room: number): RenderElement {
  const { kit, ui, act, gear } = ctx
  const { Box } = kit.els
  const all = gear === null ? [] : gearOf(gear, kind, row, ui.kept)
  // The list may have grown shorter since: it is read again when it is opened.
  const last = Math.max(0, Math.ceil(all.length / GEAR_PAGE) - 1)
  const page = Math.min(Math.max(0, ui.page), last)
  const from = page * GEAR_PAGE
  const shown = all.slice(from, from + GEAR_PAGE)
  const inner = room - INDENT
  // A box only where something was given or taken: every other name of the list is one that the member does not have.
  const box = (one: GearRow): string => (hasItem(rights, one) ? ON : ui.kept.some(name => name.at === 'list' && name.word === itemWord(one)) ? OFF : NO_BOX)
  const said = (text: string): RenderElement => kit.line([{ text, dim: true }], inner)

  return (
    <Box flexDirection="column" paddingLeft={INDENT}>
      {gear === null ? said('reading') : all.length === 0 && said('none')}
      {shown.map((one, at) => [
        one.from !== shown[at - 1]?.from && said(one.from),
        kit.row(`give:${row.name}:${itemWord(one)}`, boxed(box(one), plain(one.name), inner), inner, false, () => act.pressRight(row.name, itemWord(one), true)),
      ])}
      {last > 0 && (
        <Box columnGap={1} flexWrap="wrap">
          {page > 0 && kit.button(pageKey('back', row.name, page), 'Back', () => act.pageGear(-1, last))}
          {page < last && kit.button(pageKey('more', row.name, page), 'More', () => act.pageGear(1, last))}
          {said(`${from + 1}–${from + shown.length} of ${all.length}`)}
        </Box>
      )}
    </Box>
  )
}

/** A session that only looks draws the boxes as lines of text, and has nothing to add. */
function detailOf(ctx: Ctx, row: RightsRow, room: number): RenderElement {
  const { kit, ui, act, viewOnly } = ctx
  const { Box } = kit.els
  const rights = rightsOfRow(row)
  const { may, names, late } = rightLines(row, rights, ui.kept, room)
  const check = checkLines(row, room)
  // What is off is dim, and what has a colour in it never is.
  const drawn = (one: RightLine): RenderElement | RenderElement[] =>
    viewOnly
      ? one.lines.map(segs => kit.line(one.on ? segs : segs.map(seg => (seg.color === undefined ? { ...seg, dim: true } : seg)), room))
      : kit.row(`right:${row.name}:${one.word}`, one.lines, room, false, () => act.pressRight(row.name, one.word), !one.on)
  const adds = viewOnly ? [] : ADD.filter(one => !rights[listOf(one.kind)].includes(EVERY))

  return (
    <Box flexDirection="column" width={room}>
      {title(ctx, room, titleKey('rights', row.name), row.name, () => act.pickRights(row.name))}
      {kit.gap()}
      {row.host !== '' && [kit.lines(facts('Server', [[{ text: row.host }]], room), room), kit.gap()]}
      {may.map(drawn)}
      {names.length + check.length > 0 && kit.gap()}
      {names.map(drawn)}
      {kit.lines(check, room)}
      {adds.length > 0 && kit.gap()}
      {adds.map(one => [
        pressRows(kit, [{ key: addKey(row.name, one.kind, ui.list === one.kind), labels: one.labels, press: () => act.pickGear(one.kind) }], room),
        ui.list === one.kind && gearList(ctx, row, rights, one.kind, room),
      ])}
      {late.length > 0 && kit.gap()}
      {late.map(drawn)}
    </Box>
  )
}
