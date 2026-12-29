// What the tabs share, so that they look alike: a list with the details under its open row, figures at the right end of a
// row, the title line of the details with its buttons, and the labelled lines under it.

import type { RenderElement } from 'claude-code'

import { LABEL, cut, cutText, fold, joined, plain, size, spread, whole, widthOf, wrap } from './cells'
import type { Seg } from './cells'
import type { Ctx, Kit } from './kit'

/** From this width on a label stands beside its value. In a narrower room it has a line of its own, and the value all of the next. */
const BESIDE = 24
/** The most lines a list of names takes: the tab `Permissions` has all of them. */
export const LIST_LINES = 3
/** Cells a button takes around its label: `[ label ]`. */
const BRACKETS = 4
/** What a row's own text (a title) keeps before a figure at the right end gives way: a share of the row, within these cells. */
const TEXT_SHARE = 0.25
const TEXT_LEAST = 8
const TEXT_MOST = 24

// ---------------------------------------------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------------------------------------------

/** Something at the right end of a row; where the row is too narrow, the lowest `keep` leaves first. */
export type Figure = { segs: Seg[]; keep: number }

/** One line of exactly `room` cells: `head`, then `text` cut to what is left, then the figures flush right. They give way before the text is cut below its share. */
export function flush(room: number, head: readonly Seg[], text: Seg, figures: readonly Figure[]): Seg[] {
  const share = Math.min(TEXT_MOST, Math.max(TEXT_LEAST, Math.floor(room * TEXT_SHARE)))
  const least = size(head) + Math.min(widthOf(text.text), share)
  const right = (kept: readonly Figure[]): Seg[] => joined(kept.map(one => one.segs))
  let kept = figures.filter(one => size(one.segs) > 0)

  while (kept.length > 0 && least + 2 + size(right(kept)) > room) {
    const lowest = Math.min(...kept.map(one => one.keep))

    kept = kept.filter(one => one.keep !== lowest)
  }

  return spread(room, [...head, text], right(kept))
}

/** `text` in a column of `width` cells. */
export function padded(text: string, width: number): string {
  return text + ' '.repeat(Math.max(0, width - widthOf(text)))
}

/** Rows one under the other, `under` right below the one that is open. */
export function stack(kit: Kit, room: number, rows: readonly { row: RenderElement; open: boolean }[], under: RenderElement | undefined): RenderElement {
  const { Box } = kit.els

  return (
    <Box flexDirection="column" width={room}>
      {rows.map(one => [one.row, one.open && under !== undefined && under])}
    </Box>
  )
}

/** What a list says that holds nothing. */
export function empty(kit: Kit, room: number, text: string): RenderElement {
  return kit.line([{ text, dim: true }], room)
}

// ---------------------------------------------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------------------------------------------

/**
 * A button before it is drawn. `labels`: the ways to write it, the longest first; the first that fits into the room is drawn.
 * `dim`: it does nothing now, but keeps its place. `main`: the one that solves it.
 */
export type Press = { key: string; labels: readonly string[]; press: () => void; dim?: boolean; main?: boolean }

function labelFor(one: Press, room: number): string {
  return one.labels.find(label => widthOf(label) + BRACKETS <= room) ?? one.labels[one.labels.length - 1] ?? ''
}

/** Cells buttons take side by side in a room, one cell between two of them. */
export function pressesWidth(all: readonly Press[], room: number): number {
  return all.reduce((sum, one) => sum + widthOf(labelFor(one, room)) + BRACKETS, 0) + Math.max(0, all.length - 1)
}

/** Buttons side by side. */
export function presses(kit: Kit, all: readonly Press[], room: number): RenderElement {
  const { Box } = kit.els

  return <Box columnGap={1}>{all.map(one => kit.button(one.key, labelFor(one, room), one.press, { ...(one.dim === true ? { dim: true } : {}), ...(one.main === true ? { main: true } : {}) }))}</Box>
}

/** Buttons as rows that fit into the room. The rows are made here and not by the surface, so that their number is known. */
export function pressRows(kit: Kit, all: readonly Press[], room: number): RenderElement[] {
  const rows: Press[][] = []

  for (const one of all) {
    const last = rows[rows.length - 1]

    if (last !== undefined && pressesWidth([...last, one], room) <= room) last.push(one)
    else rows.push([one])
  }

  return rows.map(row => presses(kit, row, room))
}

/** The first line of the details: the name, a button that closes them, and the buttons of the thing flush right, or under it where one line does not hold both. None of them in a session that only looks. */
export function title(ctx: Ctx, room: number, key: string, name: string, close: () => void, buttons: readonly Press[] = []): RenderElement[] {
  const { kit } = ctx
  const { Box } = kit.els
  const shown = [...cut([{ text: plain(name), bold: true }], room - 2), { text: ' ×', dim: true }]
  const named = (width: number): RenderElement => kit.row(key, [shown], width, false, close)
  const drawn = ctx.viewOnly ? [] : buttons

  if (drawn.length === 0) return [named(room)]
  if (size(shown) + 2 + pressesWidth(drawn, room) > room) return [named(room), ...pressRows(kit, drawn, room)]

  return [
    <Box width={room} justifyContent="space-between">
      {named(size(shown))}
      {presses(kit, drawn, room)}
    </Box>,
  ]
}

// ---------------------------------------------------------------------------------------------------------------
// Labelled lines
// ---------------------------------------------------------------------------------------------------------------

/** Cells a value has at this width, beside its label or under it. */
export function valueRoom(room: number): number {
  return room >= BESIDE ? room - LABEL : room
}

/** `Label      value`: a label and the lines of its value, which were laid out for `valueRoom`. No lines, no label; an empty label where the value goes on that of the line above. */
export function fact(label: string, lines: readonly (readonly Seg[])[], room: number): Seg[][] {
  if (lines.length === 0) return []
  if (label === '' && room < BESIDE) return lines.map(segs => [...segs])

  return room >= BESIDE ? lines.map((segs, at) => [{ text: (at === 0 ? label : '').padEnd(LABEL), dim: true }, ...segs]) : [[{ text: label, dim: true }], ...lines.map(segs => [...segs])]
}

/** `Label      part · part`: a part that does not fit starts the next line, so that no figure is lost. */
export function facts(label: string, parts: readonly Seg[][], room: number, between?: Seg): Seg[][] {
  return fact(label, fold(parts, valueRoom(room), 0, between), room)
}

/** A text as lines of `width` cells, broken between its words. `most`: the lines it may take; what is longer ends in `…`. */
export function broken(text: string, width: number, look: Omit<Seg, 'text'> = {}, most = Infinity): Seg[][] {
  const lines = wrap(whole(text), width)
  const shown = lines.length <= most ? lines : [...lines.slice(0, most - 1), cutText(lines.slice(most - 1).join(' '), width)]

  return shown.map(line => [{ text: line, ...look }])
}

/** `Label      text`, the whole of it. */
export function tells(label: string, text: string, room: number, look: Omit<Seg, 'text'> = {}): Seg[][] {
  return fact(label, broken(text, valueRoom(room), look), room)
}

/** `Label      house-style · docs-kit:glossary · +12`: names in at most `LIST_LINES` lines; of a longer list the last part is how many are left out. `comma`: they stand behind commas. */
export function names(label: string, all: readonly string[], room: number, look: Omit<Seg, 'text'> = {}, comma = false): Seg[][] {
  const inner = valueRoom(room)
  const at = (count: number): Seg[][] => {
    const shown = [...all.slice(0, count), ...(count < all.length ? [`+${all.length - count}`] : [])]
    const parts = shown.map((text, one): Seg[] => [{ text: comma && one < shown.length - 1 ? `${cutText(text, inner - 1)},` : cutText(text, inner), ...look }])

    return fold(parts, inner, 0, comma ? { text: ' ', ...look } : undefined)
  }
  // No more than this can fit: a name and what stands before the next one take two cells at least.
  let count = Math.min(all.length, Math.ceil((LIST_LINES * inner) / 2))

  while (count > 0 && at(count).length > LIST_LINES) count -= 1

  return fact(label, at(count), room)
}
