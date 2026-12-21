// What a member's new conversation is given (G9, G10): its service document, and what the conversation before it
// left. Pure. Both texts are written by the office from what it already holds (the document as a file, the seat's
// record in the books); no model is asked. They are part of a prompt (the head of a mail, or context beside the boss's
// prompt in the member's own window), never of a system prompt or a tool: the cached start of a seat's requests does
// not change by them.
//
// not run: no first mail of a new conversation was ever read by a real model. That a model takes the block and the
// section below for what they are (the office's words about its own seat, and its own document set in under an
// office line), and then does not read the file a second time by tool, was never tried in a real session.

import { docPart, indent } from './frames'
import { safeLine, safeLines } from './harness'
import { clip, localDay } from './text'
import type { SeatRecord } from './types'

/** How long one line of the block may be: a record of the books holds less (src/core/books.ts), a hand-edited one may not. */
const LINE_CHARS = 200

/** The column the texts of the block start in, counted from the label's first letter. */
const LABEL = 9

/**
 * The block a new conversation reads about the one before it (G10), from the seat's record as that one left it:
 *
 *   [crew] left by your last conversation (2026-11-25)
 *     task     W-3 Add discount codes to checkout
 *     last     Discount codes are validated in checkout.ts; tests pass
 *     changed  3 files · crew/orders/W-3 · bff67ce
 *
 * A line without content is left out (`changed` when git was not asked: a custom member, a turn that changed
 * nothing); with no line at all there is no block, and '' is the answer. The day is the one the record was written
 * on, by the boss's calendar (`offsetMin`: minutes east of UTC at that moment); a record without a time has none.
 * Every text is made safe (`safeLine`) and stands two spaces in: only the first line is the office's.
 */
export function leftText(record: SeatRecord | undefined, offsetMin: number): string {
  if (record === undefined) return ''

  const one = (text: string): string => clip(safeLine(text), LINE_CHARS)
  const changed = record.files === null ? [] : [`${record.files} ${record.files === 1 ? 'file' : 'files'}`, one(record.branch), one(record.commit)].filter(part => part !== '')
  const lines = [
    ['task', one(record.task)],
    ['last', one(record.last)],
    ['changed', changed.join(' · ')],
  ].flatMap(([label = '', text = '']) => (text === '' ? [] : [`  ${label.padEnd(LABEL)}${text}`]))
  const day = localDay(record.at, offsetMin)

  return lines.length === 0 ? '' : [`[crew] left by your last conversation${day === '' ? '' : ` (${day})`}`, ...lines].join('\n')
}

/** The office's line a member's service document stands under. */
export const DOC_LINE = '--- your service document'

/**
 * A member's service document as a section of a prompt (G9): the office's line, then the text, every line of it two
 * spaces in, so that a line of the document that begins with `[crew]` or `---` is the document's and not the
 * office's. Control and invisible characters are gone (`safeLines`).
 *
 * A text longer than `max` characters (the length an attached file may have, `policy.maxAttachChars`) is cut in the
 * middle: its first and its last half of `max` stay, and between them an office line says how much is left out and
 * where the whole text is (`path`). The middle and not the end, because a document grows at its end.
 *
 * `room`: the longest the section itself may be, the two spaces before every line counted (a member's own window,
 * where the engine reads an entry of context whole only up to a length; a mail has no such limit). Setting a line in
 * costs two characters, so a document of many short lines is longer as a section than as a file: it is cut further,
 * in the middle still, until the section fits.
 *
 * '' when there is nothing to hand over: no text, a text of white space alone, `max` of 0, or no room for any of it.
 */
export function docSection(text: string | undefined, max: number, path: string, room = Number.POSITIVE_INFINITY): string {
  const all = safeLines(text ?? '')
    .replace(/^(?:[ \t]*\n)+/, '')
    .trimEnd()

  if (all === '' || !(max > 0)) return ''

  let cut = Math.min(max, all.length)
  let section = sectionOf(all, cut, path)

  // Each round takes at least a tenth off, so the rounds are few whatever the lines are like.
  while (section.length > room && cut > 1) {
    cut = Math.max(1, Math.min(cut - 1, Math.floor((cut * room * 0.9) / section.length)))
    section = sectionOf(all, cut, path)
  }

  return section.length > room ? '' : section
}

// `all`: the document made safe, not ''. `max` >= 1.
function sectionOf(all: string, max: number, path: string): string {
  if (all.length <= max) return `${DOC_LINE}\n${indent(all)}`

  const half = Math.floor(max / 2)
  // A cut never leaves half of a two-unit character behind, on either side of it.
  const head = all
    .slice(0, max - half)
    .replace(/[\ud800-\udbff]$/, '')
    .trimEnd()
  const tail = all
    .slice(all.length - half)
    .replace(/^[\udc00-\udfff]/, '')
    .replace(/^\n+/, '')
  const out = all.length - head.length - tail.length

  return [DOC_LINE, indent(head), `--- cut here: ${out} ${out === 1 ? 'character is' : 'characters are'} left out. The whole document: ${safeLine(path)}`, ...(tail === '' ? [] : [indent(tail)])].join('\n')
}

/**
 * The longest service document a member's own window hands over, in characters, whatever length the crew's policy
 * gives an attached file. The engine reads an entry of context beside a prompt whole up to 100,000 characters; of a
 * longer one the model gets its start and a path. The window's block is the document and a few lines more, so the
 * document stays below that. A mail has no such limit.
 *
 * not run: the 100,000 is the figure the engine's own documentation gives; no entry of that length was ever put
 * beside a prompt in a real session.
 */
export const CONTEXT_DOC_CHARS = 90_000

/**
 * The longest the section of that document may be in a member's own window, the two spaces before every line
 * counted (`room` of `docSection`): what the engine reads whole of one entry, less 2,000 characters for the rest of
 * the block (what the conversation before left, four lines of at most some 420 characters each, and the head).
 */
export const CONTEXT_SECTION_CHARS = 98_000

/**
 * The one block of context a member's own window puts beside the first prompt of a new conversation (G9, G10): what
 * the conversation before left (`left`, from `leftText`), then the service document (`doc`, from `docSection`) under
 * the head a new conversation's mail gives it. '' when there is neither. The boss's instructions (G7) are a block
 * of their own and stand before this one.
 */
export function arrivalContext(left: string, doc: string): string {
  return [...(left === '' ? [] : [left]), ...(doc === '' ? [] : [docPart(doc)])].join('\n\n')
}
