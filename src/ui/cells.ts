// Lines of the pane as runs of text in one look each, counted in cells: cutting them, setting them flush, breaking them.
// Pure, and no element is known here: `kitOf` (src/ui/kit.tsx) draws what comes out.

import type { Color } from 'claude-code'

import { safeText } from '../core/harness'
import { firstLine } from '../core/text'
import type { SeatRow } from '../core/types'

/** A run of text in one look; no colour = the surface's own. */
export type Seg = { text: string; color?: Color; dim?: boolean; bold?: boolean; underline?: boolean }

/** The colours of the words `warm` and `cold` and of the bar (G2): the theme's own colour for Claude, and a grey blue that no theme names. */
export const WARMTH: Record<'warm' | 'cold', Color> = { warm: 'claude', cold: '#5f87af' }

/** Cells the label of a line in the details takes: the longest label and a space (`Compact at `). */
export const LABEL = 11
/** The most of one text that is laid out for a single line: no pane is as wide. */
const LINE_MOST = 1000

/** The characters a terminal draws two cells wide: the scripts of East Asia and the pictures. */
const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\ua960-\ua97c\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}]|\p{Emoji_Presentation}/u
/** Those that take no cell of their own. The sign that turns the character before it into a picture takes one: with it that one is two cells wide. */
const NO_CELL = /(?!\ufe0f)[\p{Mn}\p{Me}\p{Cf}]/u

/** Nothing but characters of one cell: Latin letters, and the signs the pane itself draws with. Almost every text is one, and none of its characters has to be looked at by itself. */
const PLAIN = /^[ -~\u00a1-\u00ac\u00ae-\u02ff\u2013-\u2022\u2026\u2190-\u2211\u2500-\u25fc]*$/

function cellsOf(char: string): number {
  return char >= ' ' && char <= '~' ? 1 : NO_CELL.test(char) ? 0 : WIDE.test(char) ? 2 : 1
}

/** The cells `text` takes on a line. */
export function widthOf(text: string): number {
  if (PLAIN.test(text)) return text.length

  let sum = 0

  for (const char of text) sum += cellsOf(char)

  return sum
}

/** The first characters of `text` that fit into `max` cells. */
function startOf(text: string, max: number): string {
  if (PLAIN.test(text)) return text.slice(0, max)

  let left = max
  let out = ''

  for (const char of text) {
    left -= cellsOf(char)

    if (left < 0) break

    out += char
  }

  return out
}

/** A text of the view as it can be drawn, its lines kept: without what is no text, since a control character would move the cursor, and one that shows nothing can hide or reorder what stands beside it. */
export function whole(text: string): string {
  return safeText(text)
}

/** The same as one line: the first that holds anything. */
export function plain(text: string, max = LINE_MOST): string {
  return firstLine(whole(text), max)
}

export function size(segs: readonly Seg[]): number {
  return segs.reduce((sum, seg) => sum + widthOf(seg.text), 0)
}

/** `text` cut to `max` cells; what is cut ends in `…`. */
export function cutText(text: string, max: number): string {
  return widthOf(text) <= max ? text : max <= 0 ? '' : `${startOf(text, max - 1).trimEnd()}…`
}

/** `text` cut to its last `max` cells: the end of a path or of a branch says more than its start. */
export function cutStart(text: string, max: number): string {
  if (widthOf(text) <= max) return text
  if (max <= 0) return ''

  let left = max - 1
  let out = ''

  for (const char of [...text].reverse()) {
    left -= cellsOf(char)

    if (left < 0) break

    out = char + out
  }

  return `…${out.trimStart()}`
}

/** A name cut to `max` cells in its middle: the names of a team often begin alike (`payments-api`, `payments-web`), or end alike. */
export function cutName(name: string, max: number): string {
  if (widthOf(name) <= max || max < 3) return cutText(name, max)

  const end = Math.floor((max - 1) / 2)

  // `cutStart` puts the mark in front of the end.
  return startOf(name, max - 1 - end) + cutStart(name, end + 1)
}

/** `segs` cut to at most `max` cells in all, as `cutText` cuts one text. */
export function cut(segs: readonly Seg[], max: number): Seg[] {
  if (size(segs) <= max) return [...segs]

  const out: Seg[] = []
  let left = max - 1

  for (const seg of segs) {
    if (left <= 0) break

    out.push({ ...seg, text: startOf(seg.text, left) })
    left -= widthOf(seg.text)
  }

  const last = out[out.length - 1]

  if (last === undefined) return max <= 0 ? [] : [{ text: '…' }]

  return [...out.slice(0, -1), { ...last, text: `${last.text.trimEnd()}…` }]
}

/** `left ──────  right`: a row that heads those under it. Its line fills what is free, and is left out where that is nothing. */
export function headed(room: number, left: readonly Seg[], right: readonly Seg[] = []): Seg[] {
  const free = room - size(left) - (size(right) > 0 ? size(right) + 2 : 0) - 1

  return free > 0 ? [...left, { text: ' ' }, { text: '─'.repeat(free), dim: true }, ...(size(right) > 0 ? [{ text: '  ' }, ...right] : [])] : spread(room, left, right)
}

/** One line of exactly `width` cells: `left`, cut to what `right` leaves it, and `right` flush at the end, two cells behind it at least. `right` gives way as a whole where it would leave nothing. */
export function spread(width: number, left: readonly Seg[], right: readonly Seg[]): Seg[] {
  const taken = size(right)

  if (taken > 0 && width - taken - 2 < 1) return spread(width, left, [])

  const shown = cut(left, taken === 0 ? width : width - taken - 2)

  return [...shown, { text: ' '.repeat(Math.max(0, width - size(shown) - taken)) }, ...right]
}

/** The parts between which stands `between`: `edit · run · push`. */
export function joined(parts: readonly Seg[][], between: Seg = { text: ' · ', dim: true }): Seg[] {
  return parts.filter(part => size(part) > 0).flatMap((part, at) => (at === 0 ? part : [between, ...part]))
}

/**
 * `part · part · part` as lines of at most `room` cells, each set in by `column`: a part that does not fit starts the next
 * line. A part that is wider than a line by itself is cut. No parts, no line.
 */
export function fold(parts: readonly Seg[][], room: number, column = 0, between: Seg = { text: ' · ', dim: true }): Seg[][] {
  const lines: Seg[][] = []
  const inner = Math.max(1, room - column)
  let line: Seg[] = []
  let used = 0

  for (const one of parts.filter(part => size(part) > 0)) {
    const part = cut(one, inner)

    if (line.length > 0 && used + between.text.length + size(part) > inner) {
      lines.push(line)
      line = []
    }

    if (line.length === 0) {
      line = [...(column > 0 ? [{ text: ' '.repeat(column) }] : []), ...part]
      used = size(part)
    } else {
      line = [...line, between, ...part]
      used += between.text.length + size(part)
    }
  }

  return line.length > 0 ? [...lines, line] : lines
}

/** `text` as lines of at most `room` cells: its own lines kept, each broken between words, a word longer than a line broken inside. Nothing of the text is left out. */
export function wrap(text: string, room: number): string[] {
  const most = Math.max(1, room)
  const out: string[] = []

  for (const paragraph of text.split('\n')) {
    let line = ''

    for (const word of paragraph.split(' ').filter(part => part !== '')) {
      let rest = word

      if (line !== '' && widthOf(line) + 1 + widthOf(rest) <= most) {
        line = `${line} ${rest}`
        continue
      }

      if (line !== '') out.push(line)

      while (widthOf(rest) > most) {
        // A line of one cell still takes a character of two, or this would never end.
        const part = startOf(rest, most) || String.fromCodePoint(rest.codePointAt(0) ?? 32)

        out.push(part)
        rest = rest.slice(part.length)
      }

      line = rest
    }

    if (line !== '') out.push(line)
  }

  return out
}

/**
 * How full a conversation is: a bar of `cells` cells in the colour of `warm` or `cold`, and the percentage flush right in
 * five cells. At least one cell from 1%, never more than all. Nothing while no window is known.
 */
export function meter(row: Pick<SeatRow, 'contextPercent' | 'warmth'>, cells: number): Seg[] {
  if (row.contextPercent === null) return []

  const full = fullCells(row.contextPercent, cells)

  return [
    { text: '━'.repeat(full), ...(row.warmth === '' ? {} : { color: WARMTH[row.warmth] }) },
    { text: '─'.repeat(cells - full), dim: true },
    { text: `${row.contextPercent}%`.padStart(5) },
  ]
}

export function fullCells(percent: number, cells: number): number {
  return percent >= 1 ? Math.min(cells, Math.max(1, Math.round((percent * cells) / 100))) : 0
}

/** Neighbours of one look as one run; a run with no text is left out. */
export function runs(segs: readonly Seg[]): Seg[] {
  const same = (a: Seg, b: Seg): boolean => a.color === b.color && (a.dim === true) === (b.dim === true) && (a.bold === true) === (b.bold === true) && (a.underline === true) === (b.underline === true)

  return segs.reduce<Seg[]>((out, seg) => {
    const last = out[out.length - 1]

    if (seg.text === '') return out

    return last !== undefined && same(last, seg) ? [...out.slice(0, -1), { ...last, text: last.text + seg.text }] : [...out, seg]
  }, [])
}
