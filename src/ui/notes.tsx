// The tab `Notes`: what the team knows. A row for each book, the shared one, the decisions and one for each member; and
// the notes of the book that is open, newest first, each in its own sentence until it is opened. A member's own text
// (SERVICE.md) stands above its notes. While no book is open the newest notes of all of them stand there.

import type { RenderElement } from 'claude-code'

import { safeLines } from '../core/harness'
import { DECISIONS_BOOK, SHARED_BOOK, noteId } from '../core/notes'
import type { BookRow, LatestRow, NoteRow, OpenBook } from '../core/types'
import { cutName, cutStart, fold, headed, joined, plain, size, spread, widthOf, wrap } from './cells'
import type { Seg } from './cells'
import { rowKey, titleKey } from './keys'
import type { Ctx, Sheet } from './kit'
import { broken, empty, fact, padded, pressRows, pressesWidth, stack, tells, title, valueRoom } from './parts'
import type { Press } from './parts'

/** The share of a row that a name may take, and what a name is cut to in the closest list where that gives a second column. */
const NAME_SHARE = 0.4
const NAME_CLOSE = 12
/** Cells between two columns. */
const BETWEEN = 2
/** The most lines a sentence takes in a row, and the least room it keeps beside a word at its end, in cells. */
const SAID_LINES = 2
const TEXT_LEAST = 20
/** The cells a sentence is set in among the newest notes: the widest time (`26 Dec`) and a space. */
const LATEST_IN = 7
/** Lines of a member's text that are drawn at once, and the lines a page of notes leaves free for the one that opens. */
const LEAF = 20
const LEAF_REST = 6
const OPEN_ROOM = 13

export function bookName(book: string): string {
  return book === SHARED_BOOK ? 'Shared' : book === DECISIONS_BOOK ? 'Decisions' : plain(book)
}

const isOwn = (book: string): boolean => book !== SHARED_BOOK && book !== DECISIONS_BOOK

// ---------------------------------------------------------------------------------------------------------------
// The books
// ---------------------------------------------------------------------------------------------------------------

/** `1 proposed`, then `2 may be old`: how many wait for a yes, and how many name a file that changed since. */
export function bookParts(row: BookRow): Seg[][] {
  return [row.proposed === 0 ? [] : [{ text: `${row.proposed} proposed` }], row.old === 0 ? [] : [{ text: `${row.old} may be old`, dim: true }]]
}

type Frame = { room: number; name: number; count: number }

function countOf(row: BookRow, pad: number): Seg {
  return { text: String(row.count).padStart(pad), ...(row.count === 0 ? { dim: true } : {}) }
}

function bookLine(row: BookRow, frame: Frame): Seg[] {
  return spread(frame.room, [{ text: padded(cutName(bookName(row.book), frame.name), frame.name + 2), bold: true }, countOf(row, frame.count), { text: '  ' }, ...joined(bookParts(row))], [])
}

/** A submanager's row heads its module: `billing    5  1 proposed ──────────────`. */
function headingLine(row: BookRow, frame: Frame): Seg[] {
  const parts = joined(bookParts(row))

  return headed(frame.room, [{ text: padded(cutName(bookName(row.book), frame.name), frame.name + 2), bold: true }, countOf(row, frame.count), ...(size(parts) > 0 ? [{ text: '  ' }, ...parts] : [])])
}

type Grid = { across: number; down: number; name: number; count: number }

/** The members in columns: a name and how many notes it has, filled downwards. */
function gridOf(rows: readonly BookRow[], room: number): Grid {
  const longest = Math.max(0, ...rows.map(row => widthOf(bookName(row.book))))
  const count = Math.max(1, ...rows.map(row => String(row.count).length))
  const across = (name: number): number => Math.max(1, Math.floor((room + BETWEEN) / (name + 2 + count + BETWEEN)))
  const name = across(longest) === 1 && across(Math.min(longest, NAME_CLOSE)) > 1 ? NAME_CLOSE : Math.min(longest, Math.max(1, room - 2 - count))

  return { across: across(name), down: Math.ceil(rows.length / across(name)), name, count }
}

// ---------------------------------------------------------------------------------------------------------------
// One note
// ---------------------------------------------------------------------------------------------------------------

/** What a note's row says at its end. That it may be old comes first: it is the one thing that can make it wrong. */
const MARKS: Record<NoteRow['state'], Seg[]> = {
  '': [],
  proposed: [{ text: 'proposed' }],
  shared: [{ text: 'shared', dim: true }],
  doubt: [{ text: 'in doubt' }],
  yours: [{ text: 'yours', dim: true }],
  manager: [{ text: 'manager', dim: true }],
  submanager: [],
}

function markOf(note: NoteRow): Seg[] {
  return note.old ? [{ text: 'may be old', dim: true }] : MARKS[note.state]
}

/** The member and the number of a note that was proposed: in the shared book its `ref` names both, in the member's own the number alone. */
function sourceOf(book: string, note: NoteRow): [string, string] {
  if (isOwn(book) && note.part === undefined) return [book, note.ref]

  // A member that is called like a list has a word before its name: `member shared 3`.
  const [id = '', member = ''] = note.ref.split(' ').reverse()

  return [member, id]
}

/** A note in the keys of its row and its buttons: they hold no second colon and no space (src/ui/ring.ts). */
function keyed(book: string, id: string): string {
  return `${book}-${id.replaceAll(' ', '-')}`
}

/** None while Crew cannot read what was dropped and refused: it writes nothing then. */
function pressesOf(ctx: Ctx, book: string, note: NoteRow): Press[] {
  const { act, view, viewOnly } = ctx

  if (viewOnly || view.broken !== undefined) return []

  const at = keyed(book, noteId(note))
  const [member, id] = sourceOf(book, note)
  const drop: Press = { key: `dropnote:${at}`, labels: ['Drop'], press: () => act.dropNote(book, noteId(note)) }

  if (note.state === 'proposed') return [{ key: `sharenote:${at}`, labels: ['Accept'], press: () => act.shareNote(member, id), main: true }, { key: `refusenote:${at}`, labels: ['Refuse'], press: () => act.refuseNote(member, id) }]

  return [...(isOwn(book) && note.part === undefined && note.state === '' ? [{ key: `sharenote:${at}`, labels: ['Share'], press: () => act.shareNote(member, id) }] : []), drop]
}

/** The file and the function of a note. The end of a path says more than its start, so that is what stays. */
function placeOf(note: NoteRow, inner: number): Seg[][] {
  const [path = '', ...within] = plain(note.where, Infinity).split(' · ')

  return path === '' ? [] : fold([[{ text: cutStart(path, inner) }], ...within.map((text): Seg[] => [{ text }]), note.old ? [{ text: 'changed since' }] : []], inner)
}

/** The lines under an open note: why, where, for whom, from whom, and what it took the place of. */
function noteFacts(book: string, note: NoteRow, room: number): Seg[][] {
  const inner = valueRoom(room)
  const parts = (texts: readonly string[]): Seg[][] => fold(texts.map(text => plain(text)).filter(text => text !== '').map((text): Seg[] => [{ text }]), inner)
  const own = isOwn(book) && note.part === undefined
  const how = own ? MARKS[note.state].map(seg => seg.text).join('') : ''

  return [
    ...tells('Why', note.why, room),
    ...tells('You said', note.said, room),
    ...fact('Where', placeOf(note, inner), room),
    ...fact('For', note.whom === '' ? [] : parts([note.whom, how]), room),
    ...fact('From', parts([own || note.ref.includes(' ') ? '' : note.from, note.work, note.when, note.commit]), room),
    ...tells('Replaces', note.replaces, room),
  ]
}

/** The lines of a note's row. A proposal among the shared notes has no number there: whose it is stands above its sentence. */
function rowLines(note: NoteRow, pad: number, room: number, open: boolean): Seg[][] {
  const mark = markOf(note)
  const inner = room - pad
  const most = open ? Infinity : SAID_LINES
  const set = (segs: readonly Seg[]): Seg[] => [{ text: ' '.repeat(pad) }, ...segs]

  if (note.ref.includes(' ')) return [spread(room, [{ text: note.ref, bold: true }], mark), ...broken(note.says, inner, {}, most).map(segs => spread(room, set(segs), []))]

  const free = inner - size(mark) - 2
  const beside = size(mark) > 0 && free >= TEXT_LEAST
  const said = broken(note.says, beside ? free : inner, {}, most)
  // Whatever a file holds, its row has a line that can be pressed.
  const lines = (said.length === 0 ? [[]] : said).map((segs, at): Seg[] => spread(room, at === 0 ? [{ text: `${note.ref.padStart(pad - 2)}  `, bold: true }, ...segs] : set(segs), at === 0 && beside ? mark : []))

  // In a narrow pane the word stands under the sentence: it is never lost.
  return beside || size(mark) === 0 ? lines : [...lines, spread(room, set(mark), [])]
}

function noteRows(ctx: Ctx, book: string, note: NoteRow, pad: number, page: number, room: number): RenderElement[] {
  const { kit, ui, act } = ctx
  const { Box } = kit.els
  const open = ui.note === noteId(note)
  const buttons = pressesOf(ctx, book, note)
  const row = kit.row(rowKey('note', keyed(book, noteId(note)), open), rowLines(note, pad, room, open), room, open, () => act.pickNote(noteId(note), page, open ? undefined : buttons.at(-1)?.key))

  if (!open) return [row]

  // In the narrowest pane a button does not fit beside the column of the numbers.
  const set = buttons.every(one => pressesWidth([one], room - pad) <= room - pad) ? pad : 0

  return [
    row,
    <Box flexDirection="column" paddingLeft={pad}>
      {kit.lines(noteFacts(book, note, room - pad), room - pad)}
    </Box>,
    ...pressRows(kit, buttons, room - set).map(line => <Box paddingLeft={set}>{line}</Box>),
    kit.gap(),
  ]
}

// ---------------------------------------------------------------------------------------------------------------
// The open book
// ---------------------------------------------------------------------------------------------------------------

/** `[ Back ] [ More ] 21–40 of 57` under a page; nothing where one page holds all. */
function pager(ctx: Ctx, what: 'older' | 'leaf', at: { page: number; last: number; from: number; to: number; of: number }, room: number): RenderElement[] {
  const { kit, act } = ctx
  const { Box } = kit.els

  if (at.last === 0) return []

  return [
    <Box columnGap={1} flexWrap="wrap">
      {at.page > 0 && kit.button(`back${what}:${at.page}`, 'Back', () => act.turnNotes(what, at.page - 1))}
      {at.page < at.last && kit.button(`more${what}:${at.page}`, 'More', () => act.turnNotes(what, at.page + 1))}
      {kit.line([{ text: `${at.from + 1}–${at.to} of ${at.of}`, dim: true }], room)}
    </Box>,
  ]
}

/** A document as lines of at most `room` cells. What is set in stays set in; a line that parts its columns with spaces is left as it is, and cut. */
function linesOf(body: string, room: number): string[] {
  return safeLines(body).replace(/\t/g, '  ').trimEnd().split('\n').flatMap(line => {
    const text = line.trim()
    const indent = Math.min(line.length - line.trimStart().length, Math.floor(room / 2))

    return text === '' ? [''] : text.includes('  ') ? [line.trimEnd()] : wrap(text, room - indent).map(part => ' '.repeat(indent) + part)
  })
}

/** A document of the book, SERVICE.md or MODULE.md: one row, and opened its lines, a page of them at a time. */
function textRows(ctx: Ctx, text: NonNullable<OpenBook['text']>, older: number, room: number): RenderElement[] {
  const { kit, ui, act } = ctx
  const { Box } = kit.els
  const open = ui.note === text.name
  const row = kit.row(rowKey('note', text.name, open), [spread(room, [{ text: text.name, bold: true }], [{ text: text.when, dim: true }])], room, open, () => act.pickNote(text.name, older))

  if (!open) return [row, kit.gap()]

  const inner = room - BETWEEN
  const lines = linesOf(text.body, inner)
  // A last page of a few lines is no page of its own.
  const last = Math.max(0, Math.ceil((lines.length - LEAF_REST) / LEAF) - 1)
  const page = Math.min(ui.leaf, last)
  const shown = lines.slice(page * LEAF, page === last ? lines.length : (page + 1) * LEAF)

  return [
    row,
    <Box flexDirection="column" paddingLeft={BETWEEN}>
      {kit.lines(shown.map((line): Seg[] => [{ text: line === '' ? ' ' : line, ...(line.startsWith('#') ? { bold: true } : {}) }]), inner)}
      {pager(ctx, 'leaf', { page, last, from: page * LEAF, to: page * LEAF + shown.length, of: lines.length }, inner)}
    </Box>,
    kit.gap(),
  ]
}

/** The notes in pages of whole notes that fit into `lines` lines, or all of them in one where the details scroll by themselves. */
function pagesOf(all: readonly NoteRow[], pad: number, room: number, lines: number): NoteRow[][] {
  const pages: NoteRow[][] = [[]]
  let used = 0

  for (const note of all) {
    const high = rowLines(note, pad, room, false).length

    if (used > 0 && used + high > lines) {
      pages.push([])
      used = 0
    }

    pages[pages.length - 1]?.push(note)
    used += high
  }

  return pages
}

function bookDetail(ctx: Ctx, row: BookRow, room: number, lines = Infinity): RenderElement {
  const { kit, ui, act, notes } = ctx
  const { Box } = kit.els
  const read = notes === null || notes.book !== row.book ? undefined : notes
  const all = read?.all ?? []
  const pad = Math.max(1, ...all.filter(note => !note.ref.includes(' ')).map(note => note.ref.length)) + 2
  const pages = pagesOf(all, pad, room, Math.max(OPEN_ROOM, lines - OPEN_ROOM - 5))
  // One that is opened from elsewhere, among the newest of all, need not lie on the first page.
  const holds = ui.note === '' ? -1 : pages.findIndex(some => some.some(note => noteId(note) === ui.note))
  const page = holds < 0 ? Math.min(ui.older, pages.length - 1) : holds
  const from = pages.slice(0, page).reduce((sum, one) => sum + one.length, 0)
  const shown = pages[page] ?? []

  return (
    <Box flexDirection="column" width={room}>
      {title(ctx, room, titleKey('book', row.book), bookName(row.book), () => act.pickBook(row.book))}
      {kit.gap()}
      {read?.text !== undefined && textRows(ctx, read.text, page, room)}
      {read === undefined ? empty(kit, room, 'reading') : all.length === 0 && empty(kit, room, row.book === DECISIONS_BOOK ? 'no decisions' : 'no notes')}
      {shown.flatMap((note, at) => [
        note.part !== undefined && note.part !== shown[at - 1]?.part && [at > 0 && kit.gap(), kit.line([{ text: note.part, dim: true }], room)],
        noteRows(ctx, row.book, note, pad, page, room),
      ])}
      {pages.length > 1 && kit.gap()}
      {pager(ctx, 'older', { page, last: pages.length - 1, from, to: from + shown.length, of: all.length }, room)}
    </Box>
  )
}

// ---------------------------------------------------------------------------------------------------------------
// The newest of all
// ---------------------------------------------------------------------------------------------------------------

function latestRow(ctx: Ctx, one: LatestRow, room: number): RenderElement {
  const head: Seg[] = [{ text: one.when.padEnd(LATEST_IN), dim: true }, { text: bookName(one.book), bold: true }, ...(one.proposed ? [{ text: '  proposed', dim: true }] : [])]
  const text = broken(plain(one.says), room - LATEST_IN, {}, SAID_LINES).map((segs): Seg[] => [{ text: ' '.repeat(LATEST_IN) }, ...segs])

  return ctx.kit.row(rowKey('latest', keyed(one.book, one.ref), false), [head, ...text], room, false, () => ctx.act.openNote(one.book, one.ref))
}

function latest(ctx: Ctx, room: number): RenderElement {
  const { kit, view } = ctx
  const { Box } = kit.els

  return (
    <Box flexDirection="column" width={room}>
      {kit.line([{ text: 'Latest', bold: true }], room)}
      {kit.gap()}
      {view.latest.length === 0 && view.broken === undefined && empty(kit, room, 'no notes')}
      {view.latest.map(one => latestRow(ctx, one, room))}
    </Box>
  )
}

/** The rows of the list that stand together: the common books, those directly under the manager, then a submanager and its members. */
function blocksOf(rows: readonly BookRow[]): { head: BookRow[]; members: BookRow[] }[] {
  const modules = rows.filter(row => row.module)
  const members = rows.filter(row => isOwn(row.book) && !row.module)

  return [
    { head: rows.filter(row => !isOwn(row.book)), members: [] },
    { head: [], members: members.filter(row => !modules.some(one => one.book === row.lead)) },
    ...modules.map(one => ({ head: [one], members: members.filter(row => row.lead === one.book) })),
  ].filter(block => block.head.length + block.members.length > 0)
}

export function notesSheet(ctx: Ctx): Sheet {
  const { kit, view, ui, act } = ctx
  const { Box } = kit.els
  const blocks = blocksOf(view.books)
  const every = view.books.filter(row => isOwn(row.book) && !row.module)
  const heads = view.books.length - every.length
  const modules = view.books.some(row => row.module)
  const picked = view.books.find(row => row.book === ui.book)
  const isOpen = (row: BookRow): boolean => row === picked
  const press = (row: BookRow) => () => act.pickBook(row.book)
  /** Lines with every member in a line of its own, or in columns; with an empty line between two blocks, or none. */
  const high = (room: number, columns: boolean, gaps: boolean): number => heads + (gaps ? blocks.length - 1 : 0) + (columns ? blocks.reduce((sum, block) => sum + Math.ceil(block.members.length / gridOf(every, room).across), 0) : every.length)

  return {
    least: room => Math.max(1, high(room, true, !modules)),
    list: (room, lines, under) => {
      const frame: Frame = {
        room,
        name: Math.min(Math.max(0, ...view.books.map(row => widthOf(bookName(row.book)))), Math.floor(room * NAME_SHARE)),
        count: Math.max(1, ...view.books.map(row => String(row.count).length)),
      }
      const grid = gridOf(every, room)
      const columns = high(room, false, true) > lines && grid.across > 1
      const gaps = !modules || high(room, columns, true) <= lines
      const line = (row: BookRow): { row: RenderElement; open: boolean } => ({ row: kit.row(rowKey('book', row.book, isOpen(row)), [row.module ? headingLine(row, frame) : bookLine(row, frame)], room, isOpen(row), press(row)), open: isOpen(row) })
      const cell = (row: BookRow): RenderElement =>
        kit.row(rowKey('book', row.book, isOpen(row)), [[{ text: padded(cutName(bookName(row.book), grid.name), grid.name + 2), bold: true }, countOf(row, grid.count)]], grid.name + 2 + grid.count, isOpen(row), press(row))
      const across = (some: readonly BookRow[]): { row: RenderElement; open: boolean }[] => {
        const down = Math.ceil(some.length / grid.across)

        return Array.from({ length: down }, (_, at) => some.filter((_row, one) => one % down === at)).map(all => ({ row: <Box columnGap={BETWEEN}>{all.map(cell)}</Box>, open: all.some(isOpen) }))
      }

      return (
        <Box flexDirection="column" width={room}>
          {blocks.flatMap((block, at) => [at > 0 && gaps && kit.gap(), stack(kit, room, [...block.head.map(line), ...(columns ? across(block.members) : block.members.map(line))], under)])}
        </Box>
      )
    },
    detail: (room, lines) => (picked === undefined ? latest(ctx, room) : bookDetail(ctx, picked, room, lines)),
  }
}

/** `Notes      7 · 2 may be old` in the details of a member; `Notes      5 decisions · 4 shared · 1 proposed` in those of the manager. */
export function noteParts(books: readonly BookRow[], seat: string, manager: boolean): Seg[][] {
  const own = books.find(row => row.book === (manager ? DECISIONS_BOOK : seat))
  const shared = books.find(row => row.book === SHARED_BOOK)

  if (own === undefined) return []

  const parts = manager
    ? [`${own.count} ${own.count === 1 ? 'decision' : 'decisions'}`, ...(shared === undefined ? [] : [`${shared.count} shared`, shared.proposed === 0 ? '' : `${shared.proposed} proposed`])]
    : [String(own.count), own.proposed === 0 ? '' : `${own.proposed} proposed`, own.old === 0 ? '' : `${own.old} may be old`]

  return parts.filter(text => text !== '').map(text => [{ text }])
}
