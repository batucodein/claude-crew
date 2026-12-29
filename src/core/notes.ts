// The memory of a crew (PROTOCOL 22): the notes a member keeps for its next conversation, the shared notes, and the
// decisions. A note is a file that is written once and never changed; what holds today is worked out here from the files
// and from two small lists of what was dropped and refused. So nothing that was replaced comes back by itself, and no
// second copy of the truth can go wrong. Who is given what and who keeps what is asked in src/core/circles.ts. Pure; the
// files are src/io/notes.ts.
//
// Every text here was written by a model and is read by another one: whatever stands in a prompt is one line, set in by
// two spaces, so that no note can pass for a line of the office.

import type { BookRow, LatestRow, NoteRow } from '../../types'
import { ALL, giverOf, hadBy, isGiven, isSub, keeperOf, leadOf, listFor, meant, membersOf, sharedFor, staysBehind, subsOf, workersOf } from './circles'
import type { Kept } from './circles'
import { cardLine } from './cards'
import { devOf, findMember, seatShaped } from './config'
import type { ToolSpec } from './frames'
import { safeLine, safeLines } from './harness'
import { andList, clip, clock, dayMonth, hash16, localDay, squash, stopped } from './text'
import { BOSS, MANAGER, OFFICE, ONBOARD } from './types'
import type { Card, CrewFile, Envelope, Kind, Ledger, OpenItem, Ready } from './types'

/** The most characters of each text. */
export const MAX_SAYS = 160
export const MAX_WHY = 400
export const MAX_WHERE = 200
export const MAX_SAID = 600

/** The most lines of one list in a prompt, and in one answer of `read`. */
export const LIST_LINES = 100
/** The most open work items in a sheet, and the most decisions of the boss an answer names. */
const SHEET_WORKS = 20
const HINTS = 5
/** The rows of the newest notes of all books. */
const LATEST = 8

type Crew = Pick<CrewFile, 'members' | 'modules'>
type Books = Pick<Ledger, 'open'>

// ---------------------------------------------------------------------------------------------------------------
// One note, as its file holds it
// ---------------------------------------------------------------------------------------------------------------

export type What = 'own' | 'shared' | 'decision'

/** Who wrote it, and out of what. `n`: of a shared note, the number of the member's own note it was made from. `by`: what started the turn; '' = not known. */
export type From = { seat: string; n?: number; work: string; at: number; commit: string; by: '' | 'mail' | 'boss' }

/** A note before it has a number. `for` of a shared one: its list, then the names besides. `said`: the boss's own words a decision rests on; with them it is theirs. */
export type NoteDraft = { says: string; why: string; where: string; for: readonly string[]; replaces?: number; said: string; had: readonly string[]; from: From }

/** `seat`: whose own note it is; '' for a shared one and a decision. */
export type Note = NoteDraft & { what: What; seat: string; n: number }

/** How a note is named everywhere: `orders 14`, `shared 6`, `decision 3`. */
export type Ref = string

const COLUMN = 10
const PART = ' · '
const NONE = '-'

/** The names two books have of their own. A member of such a name can be older than they are: its notes are called `member shared 6`. */
const TAKEN: readonly string[] = ['shared', 'decision', 'decisions']

export function refOf(note: { what: What; seat: string; n: number }): Ref {
  return note.what !== 'own' ? `${note.what} ${note.n}` : `${TAKEN.includes(note.seat) ? 'member ' : ''}${note.seat} ${note.n}`
}

/** What a name of a note means. `plain`: the book a number alone is read in. */
export function readRef(word: string, plain: { what: What; seat: string }): { what: What; seat: string; n: number } | undefined {
  const [, member, name, number = ''] = /^(?:(member) )?(?:([a-z][a-z0-9-]*) )?#?([1-9]\d{0,8})$/.exec(word.trim().toLowerCase().replace(/\s+/g, ' ')) ?? []
  const n = Number(number)

  if (number === '') return undefined
  if (name === undefined) return member === undefined ? { ...plain, n } : undefined
  if (member === undefined && name === 'shared') return { what: 'shared', seat: '', n }
  if (member === undefined && (name === 'decision' || name === 'decisions')) return { what: 'decision', seat: '', n }

  return seatShaped(name) ? { what: 'own', seat: name, n } : undefined
}

function dash(text: string): string {
  return text === '' ? NONE : text
}

/** `for` as its line says it: `billing · payments, invoices` for a shared note, `payments, invoices` for any other. */
function forText(what: What, names: readonly string[]): string {
  return what === 'shared' ? [names[0] ?? ALL, ...(names.length > 1 ? [names.slice(1).join(', ')] : [])].join(PART) : names.join(', ')
}

/** The text of a note's file. The line `from` is the last one: a file that was cut off while it was written has none, and counts for nothing. */
export function noteText(what: What, note: NoteDraft): string {
  const field = (text: string): string => safeLine(text).replace(/ · /g, ' ')
  const { seat, n, work, at, commit, by } = note.from
  const line = (word: string, value: string): string[] => (value === '' ? [] : [`${word.padEnd(COLUMN)}${value}`])

  return [
    safeLine(note.says),
    '',
    ...line('why', safeLine(note.why)),
    ...line('where', safeLine(note.where)),
    ...line('for', forText(what, note.for)),
    ...line('replaces', note.replaces === undefined ? '' : String(note.replaces)),
    ...line('said', safeLine(note.said)),
    ...line('had', note.had.join(', ')),
    ...line('from', [`${seat}${n === undefined ? '' : ` ${n}`}`, dash(field(work)), `${new Date(at).toISOString().slice(0, 16).replace('T', ' ')}Z`, dash(field(commit)), dash(by)].join(PART)),
    '',
  ].join('\n')
}

function fromOf(text: string): From | undefined {
  const [who = '', work = '', time = '', commit = '', by = '', ...more] = text.split(PART)
  const [, seat = '', n] = /^(\S+)(?: ([1-9]\d{0,8}))?$/.exec(who) ?? []
  const at = /^\d{4}-\d\d-\d\d \d\d:\d\dZ$/.test(time) ? Date.parse(time.replace(' ', 'T')) : Number.NaN

  if (seat === '' || more.length > 0 || Number.isNaN(at) || (by !== 'mail' && by !== 'boss' && by !== NONE)) return undefined

  return { seat, ...(n === undefined ? {} : { n: Number(n) }), work: work === NONE ? '' : work, at, commit: commit === NONE ? '' : commit, by: by === NONE ? '' : by }
}

function namesIn(text: string): string[] {
  return text.split(',').map(name => name.trim()).filter(name => name !== '')
}

/**
 * A note's file as it was written. Undefined when it is none, or not whole. A shared note or a decision that does not say
 * whom it is for is none either: whoever got it could not be told from whoever did not.
 */
export function readNote(at: { what: What; seat: string; n: number }, text: string | undefined): Note | undefined {
  const [says = '', gap, ...rest] = safeLines(text ?? '').trimEnd().split('\n')
  const values = new Map(rest.map(line => [line.slice(0, COLUMN).trim(), line.slice(COLUMN).trim()]))
  const from = rest.at(-1)?.startsWith('from '.padEnd(COLUMN)) === true ? fromOf(values.get('from') ?? '') : undefined
  const value = (word: string, max: number): string => clip(safeLine(values.get(word) ?? ''), max)

  if (says.trim() === '' || gap?.trim() !== '' || from === undefined) return undefined

  const [list = '', ...besides] = (values.get('for') ?? '').split(at.what === 'shared' ? PART : ',')
  const whom = [list, ...besides].flatMap(namesIn)
  const replaces = Number(values.get('replaces') ?? '')

  if (whom.length === 0 && at.what !== 'own') return undefined

  return {
    ...at,
    // The limits hold where a note is written; what a hand made longer is cut, so that a list keeps its size.
    says: clip(safeLine(says), 2 * MAX_SAYS),
    why: value('why', 2 * MAX_WHY),
    where: value('where', 2 * MAX_WHERE),
    for: whom,
    // Only an older one can be replaced, or two notes could take each other out.
    ...(Number.isSafeInteger(replaces) && replaces > 0 && replaces < at.n ? { replaces } : {}),
    said: value('said', 2 * MAX_SAID),
    had: namesIn(values.get('had') ?? ''),
    from,
  }
}

/** The path a note names, as git can be asked about it: below the member's folder, with `/`. '' when it names none. */
export function pathOf(where: string): string {
  const path = where.split(PART)[0]?.trim() ?? ''

  return path === '' || /^(?:[/\\~]|[A-Za-z]:)|:\/\/|(?:^|[\\/])\.\.(?:[\\/]|$)/.test(path) ? '' : path
}

/**
 * How a model may have written a file and the place in it (`src/a.ts · roundLine`, `src/a.ts:41`, `src/a.ts, roundLine()`),
 * the longest path first: which one is a file only the disk can say, since a name may hold any of these characters.
 */
export function placesIn(where: string): { path: string; within: string }[] {
  const cuts = [...where.matchAll(/ · |, | \(|::|:(?=\s|\w)|#| /g)].filter(cut => (cut.index ?? 0) > 1).reverse()

  return [{ path: where, within: '' }, ...cuts.map(cut => ({ path: where.slice(0, cut.index).trim(), within: where.slice((cut.index ?? 0) + cut[0].length).trim().replace(cut[0] === ' (' ? /\)$/ : /^$/, '') }))]
}

// ---------------------------------------------------------------------------------------------------------------
// The small files beside the notes
// ---------------------------------------------------------------------------------------------------------------

/** Why something no longer holds, or was not shared. `by`: `boss`, `manager`, or a seat. */
export type Gone = { at: number; by: string; why?: string }

/**
 * `state.json`: what the office did to notes that others wrote. `refused` and `asked` are by `Proposal.key`. `asked`: the
 * keepers that were told of a proposal.
 */
export type NotesState = { v: 1; gone: Record<Ref, Gone>; refused: Record<string, Gone>; asked: Record<string, string[]> }

/** `gone.json` of a seat: the numbers it dropped itself. */
export type Dropped = Record<string, { at: number }>

/**
 * `given.json` of a seat: what its own process gave a conversation after a compaction, without the office. `digest` '':
 * the conversation was compacted and could be given nothing, or it was rewound. `asked`: the proposals it was told of (`Delivered.asked`).
 */
export type Given = { sessionId: string; digest: string; at: number; asked?: string[] }

/**
 * `git.json`: the id each named file had when its note was new, and of each seat what the last look found. `of`: the notes
 * that look was about; `open`: a file it found is not committed yet; `stuck`: git did not answer. The file may be lost: git
 * is asked again.
 */
export type GitMarks = { v: 1; ids: Record<Ref, string>; seen: Record<string, { commit: string; of: string; old: Ref[]; open?: true; stuck?: true }> }

export function emptyState(): NotesState {
  return { v: 1, gone: {}, refused: {}, asked: {} }
}

export function emptyMarks(): GitMarks {
  return { v: 1, ids: {}, seen: {} }
}

type Raw = Record<string, unknown>

function rec(value: unknown): Raw | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : undefined
}

function time(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function own<T>(from: Readonly<Record<string, T>>, name: string): T | undefined {
  return Object.hasOwn(from, name) ? from[name] : undefined
}

// Every entry, or nothing at all: a table with one entry left out would bring a dropped note back.
function table<T>(value: unknown, each: (raw: unknown) => T | undefined): Record<string, T> | undefined {
  const raw = rec(value)
  const rows = Object.entries(raw ?? {}).map(([name, one]) => [name, each(one)] as const)

  return raw === undefined || rows.some(([, one]) => one === undefined) ? undefined : (Object.fromEntries(rows) as Record<string, T>)
}

function goneOf(value: unknown): Gone | undefined {
  const raw = rec(value)
  const at = time(raw?.at)

  if (raw === undefined || at === undefined || typeof raw.by !== 'string') return undefined

  return { at, by: raw.by, ...(typeof raw.why === 'string' && raw.why !== '' ? { why: clip(safeLine(raw.why), 2 * MAX_WHY) } : {}) }
}

/** `state.json` as it was read. Undefined: it is none, which is never the same as an empty one. */
export function readState(value: unknown): NotesState | undefined {
  const raw = rec(value)
  const gone = table(raw?.gone, goneOf)
  const refused = table(raw?.refused, goneOf)
  const asked = table(raw?.asked, one => (Array.isArray(one) && one.every(name => typeof name === 'string') ? (one as string[]) : undefined))

  return raw?.v !== 1 || gone === undefined || refused === undefined || asked === undefined ? undefined : { v: 1, gone, refused, asked }
}

/** `gone.json` as it was read; undefined: it is none. */
export function readDropped(value: unknown): Dropped | undefined {
  return table(value, one => {
    const at = time(rec(one)?.at)

    return at === undefined ? undefined : { at }
  })
}

export function readGiven(value: unknown): Given | undefined {
  const raw = rec(value)
  const at = time(raw?.at)

  if (raw === undefined || at === undefined || typeof raw.sessionId !== 'string' || typeof raw.digest !== 'string') return undefined

  const asked = Array.isArray(raw.asked) ? raw.asked.filter((one): one is string => typeof one === 'string') : []

  return { sessionId: raw.sessionId, digest: raw.digest, at, ...(asked.length === 0 ? {} : { asked }) }
}

export function readMarks(value: unknown): GitMarks | undefined {
  const raw = rec(value)
  const ids = table(raw?.ids, one => (typeof one === 'string' ? one : undefined))
  const seen = table(raw?.seen, one => {
    const look = rec(one)

    if (look === undefined || typeof look.commit !== 'string' || !Array.isArray(look.old)) return undefined

    return { commit: look.commit, of: typeof look.of === 'string' ? look.of : '', old: look.old.filter((ref): ref is string => typeof ref === 'string'), ...(look.open === true ? { open: true as const } : {}), ...(look.stuck === true ? { stuck: true as const } : {}) }
  })

  return raw?.v !== 1 || ids === undefined || seen === undefined ? undefined : { v: 1, ids, seen }
}

// ---------------------------------------------------------------------------------------------------------------
// What was read, and what follows from it
// ---------------------------------------------------------------------------------------------------------------

/**
 * All that was read. `own`: the notes of each seat on the team, `dropped`: what it dropped itself, `old`: the notes whose
 * file changed since. `broken`: the file or the folder that is there and cannot be read; then nothing is handed out and
 * nothing is written, since what was dropped would be back.
 */
export type Memory = { own: Record<string, Note[]>; dropped: Record<string, Dropped>; shared: Note[]; decisions: Note[]; state: NotesState; old: Ref[]; broken?: string }

export function emptyMemory(): Memory {
  return { own: {}, dropped: {}, shared: [], decisions: [], state: emptyState(), old: [] }
}

/**
 * Something a member would have others know. `share`: a note of its own for others. `replace`: its note took the place of
 * one that stands in a shared list (`of`). `drop`: it dropped the note behind that one. `for`: as the shared note would
 * say it. `judge`: who says yes or no. `key`: what a refusal and the telling are kept by; a note that was refused and is
 * dropped later is asked about anew.
 */
export type Proposal = { ref: Ref; key: string; what: 'share' | 'replace' | 'drop'; note: Note; of?: Note; for: string[]; judge: string }

function booked(memory: Memory, what: What, seat: string): readonly Note[] {
  return what === 'shared' ? memory.shared : what === 'decision' ? memory.decisions : (own(memory.own, seat) ?? [])
}

/** By number, the newest note that names it in `replaces`. That one may be gone by now: what was replaced stays replaced. */
function heirs(notes: readonly Note[]): Map<number, Note> {
  return new Map([...notes].sort((a, b) => a.n - b.n).flatMap(note => (note.replaces === undefined ? [] : [[note.replaces, note] as const])))
}

function droppedBy(memory: Memory, note: Pick<Note, 'what' | 'seat' | 'n'>): boolean {
  return note.what === 'own' && own(own(memory.dropped, note.seat) ?? {}, String(note.n)) !== undefined
}

/** The notes of one book that hold, newest first. */
function holding(memory: Memory, what: What, seat: string): Note[] {
  const notes = booked(memory, what, seat)
  const after = heirs(notes)

  return notes.filter(note => !after.has(note.n) && !droppedBy(memory, note) && own(memory.state.gone, refOf(note)) === undefined).sort((a, b) => b.n - a.n)
}

/** The member's own note a shared one was made from. */
function sourceOf(note: Note): Ref | undefined {
  return note.what !== 'shared' || note.from.n === undefined ? undefined : refOf({ what: 'own', seat: note.from.seat, n: note.from.n })
}

/** Everything that is worked out once from the crew and the files, for the functions below. */
type Standing = {
  crew: Crew
  memory: Memory
  own: Map<string, Note[]>
  shared: Note[]
  decisions: Note[]
  /** The shared notes that hold, by the member's note each was made from. */
  copies: Map<Ref, Note>
  /** The shared note each own note stands behind or would take the place of, refused or not. */
  places: Map<Ref, Note>
  proposals: Proposal[]
  /** The numbers of the shared notes with a proposal against them. */
  doubts: Set<number>
  old: Set<Ref>
}

/** The names somebody can still be given something by. */
function living(crew: Crew, names: readonly string[]): string[] {
  return names.filter(name => name === ALL || isSub(crew, name) || meant(crew, name).length > 0)
}

function sharedKept(names: readonly string[]): Kept {
  return { what: 'shared', for: names }
}

function keptOf(note: Note): Kept {
  return { what: note.what === 'decision' ? 'decision' : 'shared', for: note.for, had: note.had }
}

function standing(crew: Crew, memory: Memory): Standing {
  const seats = crew.members.map(member => member.name)
  const notes = new Map(seats.map(seat => [seat, holding(memory, 'own', seat)]))
  const shared = holding(memory, 'shared', '')
  const made = new Set(memory.shared.map(sourceOf))
  const copies = new Map([...shared].reverse().flatMap(note => (sourceOf(note) === undefined ? [] : [[sourceOf(note) ?? '', note] as const])))
  const places = new Map<Ref, Note>()
  const proposals: Proposal[] = []
  const propose = (one: Omit<Proposal, 'key' | 'ref' | 'judge'>): void => {
    const ref = refOf(one.note)
    const key = one.what === 'drop' ? `${ref} drop` : ref
    const keeper = keeperOf(crew, sharedKept(one.for))
    // A note that would leave one list for another concerns two keepers: the manager stands over both.
    const judge = one.of === undefined || keeperOf(crew, sharedKept(one.of.for)) === keeper ? keeper : MANAGER

    if (own(memory.state.refused, key) === undefined) proposals.push({ ...one, ref, key, judge })
  }

  // From each shared note forward to what became of the member's note it was made from.
  for (const of of shared) {
    const { seat, n } = of.from

    // A writer that left can say nothing more: what it shared stands.
    if (n === undefined || !seats.includes(seat)) continue

    const mine = booked(memory, 'own', seat)
    const after = heirs(mine)
    let last = n

    for (let next = after.get(last); next !== undefined; next = after.get(last)) last = next.n

    const note = mine.find(one => one.n === last)

    if (note === undefined || places.has(refOf(note))) continue

    places.set(refOf(note), of)

    if (droppedBy(memory, note)) propose({ what: 'drop', note, of, for: [...of.for] })
    else if (last !== n && !made.has(refOf(note)) && own(memory.state.gone, refOf(note)) === undefined) {
      const names = living(crew, note.for)

      propose({ what: 'replace', note, of, for: names.length === 0 ? [...of.for] : sharedFor(crew, names) })
    }
  }

  for (const note of [...notes.values()].flat()) {
    const names = living(crew, note.for)

    if (names.length > 0 && !made.has(refOf(note)) && !places.has(refOf(note))) propose({ what: 'share', note, for: sharedFor(crew, names) })
  }

  proposals.sort((a, b) => b.note.from.at - a.note.from.at || b.note.n - a.note.n)

  return {
    crew, memory, own: notes, shared, decisions: holding(memory, 'decision', ''), copies, places, proposals,
    doubts: new Set(proposals.flatMap(one => (one.of === undefined ? [] : [one.of.n]))), old: new Set(memory.old),
  }
}

/** The notes of a book that hold, newest first. `book`: a seat, `shared` or `decision`. */
export function inForce(memory: Memory, what: What, seat = ''): Note[] {
  return holding(memory, what, seat)
}

/** What waits for a yes, newest first; with `judge` only what waits for that seat. */
export function proposalsOf(crew: Crew, memory: Memory, judge?: string): Proposal[] {
  return standing(crew, memory).proposals.filter(one => judge === undefined || one.judge === judge)
}

/** What was written for a module that is gone and reaches nobody on the team any more: nobody stood in it at its end, or they have left since. */
export function unreadOf(crew: Crew, ledger: Books, memory: Memory, module: string): Ref[] {
  const nobody = (note: Note): boolean => note.for.includes(module) && !crew.members.some(member => isGiven(crew, ledger, member.name, keptOf(note)))

  return [...inForce(memory, 'shared'), ...inForce(memory, 'decision')].filter(nobody).map(refOf)
}

/** The highest number a book ever had, as far as anything still names it. The folder of a seat that left is cleared, and its name can be used again: a number that means its old note must not mean a new one. */
export function lastNumber(memory: Memory, what: What, seat: string): number {
  const refs = [...Object.keys(memory.state.gone), ...Object.keys(memory.state.refused), ...Object.keys(memory.state.asked)].map(key => key.replace(/ drop$/, ''))
  const named = refs.flatMap(word => {
    const ref = readRef(word, { what: 'own', seat: '' })

    return ref !== undefined && ref.what === what && ref.seat === seat ? [ref.n] : []
  })
  const sources = what !== 'own' ? [] : memory.shared.flatMap(note => (note.from.seat === seat && note.from.n !== undefined ? [note.from.n] : []))

  return Math.max(0, ...booked(memory, what, seat).map(note => note.n), ...named, ...sources)
}

/** The state once a keeper was told of these proposals. The same object when it had been told of all of them. */
export function withAsked(state: NotesState, keeper: string, keys: readonly string[]): NotesState {
  const news = keys.filter(key => own(state.asked, key)?.includes(keeper) !== true)

  return news.length === 0 ? state : { ...state, asked: { ...state.asked, ...Object.fromEntries(news.map(key => [key, [...(own(state.asked, key) ?? []), keeper]])) } }
}

/** What a seat is given of the shared notes and the decisions, newest first. The manager keeps the crew's memory: it is given what it keeps itself, and opens the rest. */
function givenTo(all: Standing, ledger: Books, seat: string): { shared: Note[]; decisions: Note[] } {
  const is = (note: Note): boolean => (seat === MANAGER ? keeperOf(all.crew, keptOf(note)) === MANAGER : isGiven(all.crew, ledger, seat, keptOf(note)))

  return { shared: all.shared.filter(is), decisions: all.decisions.filter(is) }
}

/** Whether a seat's list of its own notes leaves this one out: it stands in a shared list the seat reads as well, among the lines that are shown, and that one is not in doubt. */
function leftOut(all: Standing, ledger: Books, seat: string): (note: Note) => boolean {
  const given = new Set(partsOf(all, ledger, seat).flatMap(part => part.notes.slice(0, LIST_LINES)))

  return note => {
    const copy = all.copies.get(refOf(note))

    return copy !== undefined && !all.doubts.has(copy.n) && given.has(copy)
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The mark of a changed file
// ---------------------------------------------------------------------------------------------------------------

export type Marked = { ref: Ref; path: string }

/** The notes of a seat a mark is asked for: its own that hold, and those a shared one was made from, whatever became of them. */
function marked(memory: Memory, seat: string): Marked[] {
  const behind = new Set(holding(memory, 'shared', '').map(sourceOf))
  const holds = new Set(holding(memory, 'own', seat).map(refOf))

  return booked(memory, 'own', seat).flatMap(note => (pathOf(note.where) !== '' && (holds.has(refOf(note)) || behind.has(refOf(note))) ? [{ ref: refOf(note), path: pathOf(note.where) }] : []))
}

/**
 * What git has to be asked for a seat. `ids`: the notes whose file has no id yet, which it gets at the first look at which
 * its member is at rest: a note is often written before its file is, and committed after both. `head`: the notes to compare
 * with the last commit; empty when neither that nor the notes changed since the last look. `ended`: a run or a turn of the
 * seat ended since then, so a file that was not committed at that look may be by now, or be thrown away.
 */
export function marksDue(memory: Memory, marks: GitMarks, seat: string, at: { commit: string; rest: boolean; ended: boolean }): { ids: Marked[]; head: Marked[] } {
  if (memory.broken !== undefined || at.commit === '') return { ids: [], head: [] }

  const all = marked(memory, seat)
  const last = own(marks.seen, seat)
  const ids = at.rest ? all.filter(one => own(marks.ids, one.ref) === undefined) : []
  const known = all.filter(one => (own(marks.ids, one.ref) ?? '') !== '')
  const same = last !== undefined && last.commit === at.commit && last.of === asked(all)

  // A git that does not answer is not asked with every look, or each of them would start a process for nothing.
  if (same && last.stuck === true && !at.ended) return { ids: [], head: [] }

  return { ids, head: ids.length === 0 && same && last.stuck !== true && !(last.open === true && at.ended) ? [] : [...known, ...ids] }
}

function asked(notes: readonly Marked[]): string {
  return hash16(notes.map(one => one.ref).sort().join('\n'))
}

/** The marks with the ids of these files. '' for a file that is not there: it has no mark, and is not asked for again. */
export function withIds(marks: GitMarks, found: Readonly<Record<Ref, string>>): GitMarks {
  return { ...marks, ids: { ...found, ...marks.ids } }
}

/** The notes of a seat whose file is another one in the last commit: only for these the disk has to be asked. */
export function differing(marks: GitMarks, notes: readonly Marked[], head: ReadonlyMap<string, string>): Marked[] {
  return notes.filter(one => (own(marks.ids, one.ref) ?? '') !== '' && head.get(one.path) !== own(marks.ids, one.ref))
}

/**
 * The marks after a look. A note is old when its file is another one in the last commit and on the disk too: while the disk
 * still has the file the note was written about, it is the member's own work that is not committed yet.
 */
export function looked(memory: Memory, marks: GitMarks, seat: string, commit: string, head: ReadonlyMap<string, string>, disk: ReadonlyMap<string, string>): GitMarks {
  const all = marked(memory, seat)
  const known = all.filter(one => (own(marks.ids, one.ref) ?? '') !== '')
  const other = differing(marks, known, head)
  const old = other.filter(one => disk.get(one.path) !== own(marks.ids, one.ref)).map(one => one.ref)
  // An id nobody asks for any more goes: no note comes back into force.
  const mine = new Set(booked(memory, 'own', seat).map(refOf))
  const ids = Object.fromEntries(Object.entries(marks.ids).filter(([ref]) => !mine.has(ref) || all.some(one => one.ref === ref)))

  return { ...marks, ids, seen: { ...marks.seen, [seat]: { commit, of: asked(all), old, ...(other.length > old.length ? { open: true as const } : {}) } } }
}

/** The marks after a look that git did not answer: what was old stays old, and nothing is asked again before something changed or a run ended. */
export function unanswered(memory: Memory, marks: GitMarks, seat: string, commit: string): GitMarks {
  return { ...marks, seen: { ...marks.seen, [seat]: { commit, of: asked(marked(memory, seat)), old: own(marks.seen, seat)?.old ?? [], stuck: true } } }
}

/** Every note that is old, of all seats. One of a seat that left keeps the mark it had. */
export function oldOf(marks: GitMarks): Ref[] {
  return Object.values(marks.seen).flatMap(look => look.old)
}

function isOld(all: Standing, note: Note): boolean {
  return all.old.has(sourceOf(note) ?? refOf(note))
}

// ---------------------------------------------------------------------------------------------------------------
// The lists
// ---------------------------------------------------------------------------------------------------------------

const OFFICE_LINE = '[crew] '

/** A line of the office's own. A sentence somebody wrote never stands in one: it has a line of its own, set in. */
function office(text: string): string {
  return `${OFFICE_LINE}${text}`
}

function setIn(text: string): string {
  return `  ${text}`
}

function quoted(text: string): string {
  return `"${text}"`
}

function counted(n: number, one: string): string {
  return `${n} ${one}${n === 1 ? '' : 's'}`
}

function named(seat: string): string {
  return seat === MANAGER ? 'the manager' : seat === BOSS ? 'the boss' : seat
}

/** What a seat does about something that another one keeps: the manager is neither asked nor told (PROTOCOL 4), so what is for it goes up. */
function toKeeper(keeper: string, way: 'ask' | 'tell'): string {
  if (keeper === MANAGER) return way === 'ask' ? 'escalate it' : 'escalate what is wrong with it'

  return way === 'ask' ? 'ask it' : 'tell it what is wrong'
}

/** The same at the start of a sentence. A seat's name is written as it is. */
function atStart(seat: string): string {
  return named(seat).replace(/^the /, 'The ')
}

function isBoss(note: Note): boolean {
  return note.said !== ''
}

// The marks `noteLine` puts behind a sentence, in brackets.
const MARKS: readonly string[] = ['the boss', 'in doubt', 'its file changed since']

/**
 * A sentence as a list shows it. Where somebody wrote such a mark into it themselves, inside brackets or beside one, the
 * sentence has no brackets: it could else say of itself that the boss decided it. Whatever their kind, their spaces, how many
 * there are, and what else stands in them.
 */
function unmarked(says: string): string {
  const isMark = (part: string): boolean => MARKS.includes(part.normalize('NFKC').replace(/\p{Cf}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim())
  let depth = 0

  for (const [, words = '', end = ''] of says.matchAll(/([^\p{Ps}\p{Pe};,/|·]*)([\p{Ps}\p{Pe};,/|·]|$)/gu)) {
    const closes = /\p{Pe}/u.test(end)

    if ((depth > 0 || closes) && isMark(words)) return says.replace(/[\p{Ps}\p{Pe}]+/gu, ' ').replace(/\s+([.;,!?]|$)/g, '$1').replace(/\s+/g, ' ').trim()

    depth = Math.max(0, depth + (/\p{Ps}/u.test(end) ? 1 : closes ? -1 : 0))
  }

  return says
}

/**
 * A note as one line of a list. `marks`: with the mark of a changed file, which is no part of what a digest is made from.
 * `whom`: for whoever is given decisions that do not hold for it itself, a decision says whom it is for.
 */
function noteLine(all: Standing, note: Note, marks: boolean, whom: boolean): string {
  const about = [
    whom && note.what === 'decision' && !note.for.includes(ALL) ? `for ${namesText(note.for)}` : '',
    note.what === 'own' ? clip(note.where.split(PART)[0] ?? '', 80) : '',
    marks && isOld(all, note) ? 'its file changed since' : '',
    note.what === 'shared' && all.doubts.has(note.n) ? 'in doubt' : '',
    note.what === 'decision' && isBoss(note) ? 'the boss' : '',
  ].filter(text => text !== '')

  return setIn(`${note.what === 'own' ? note.n : refOf(note)} ${unmarked(note.says)}${about.length === 0 ? '' : ` (${about.join('; ')})`}`)
}

/** At most a hundred lines, the newest, and how the rest is read. */
function linesOf(all: Standing, notes: readonly Note[], word: string, marks: boolean, whom = false): string[] {
  const shown = notes.slice(0, LIST_LINES)
  const left = notes.length - shown.length

  return [...shown.map(note => noteLine(all, note, marks, whom)), ...(left === 0 ? [] : [setIn(`… ${left} older: note(read="${word} older than ${shown.at(-1)?.n ?? 0}")`)])]
}

type Part = { head: string; notes: Note[]; word: string; whom?: boolean }

/** The common lists of a seat, each under a head of its own. */
function partsOf(all: Standing, ledger: Books, seat: string): Part[] {
  const { crew } = all
  const { shared, decisions } = givenTo(all, ledger, seat)
  const mine = isSub(crew, seat) ? seat : leadOf(crew, seat)
  const lists = [...new Set(shared.map(note => note.for[0] ?? ALL))].filter(list => list !== ALL && list !== mine).sort()
  // A note that names a seat in the list of a module it has nothing to do with.
  const naming = new Set(seat === MANAGER ? [] : shared.filter(note => note.for[0] !== ALL && !isGiven(crew, ledger, seat, sharedKept(note.for.slice(0, 1)))))
  const of = (list: string): Note[] => shared.filter(note => note.for[0] === list && !naming.has(note))
  const head = (list: string): string => (isSub(crew, list) ? `Notes of ${list}, while you work for it.` : `Notes of ${list}, a module that is gone.`)

  return [
    ...(mine === MANAGER ? [] : [{ head: `Notes of ${mine}, your module.`, notes: of(mine), word: 'shared' }]),
    ...lists.map(list => ({ head: head(list), notes: of(list), word: 'shared' })),
    { head: 'Notes that name you.', notes: shared.filter(note => naming.has(note)), word: 'shared' },
    { head: 'Shared notes, for everybody.', notes: of(ALL), word: 'shared' },
    seat === MANAGER ? { head: 'Decisions for the team.', notes: decisions, word: 'decisions', whom: true } : isSub(crew, seat) ? { head: 'Decisions that hold in your module.', notes: decisions, word: 'decisions', whom: true } : { head: 'Decisions that hold for you.', notes: decisions, word: 'decisions' },
  ].filter(part => part.notes.length > 0)
}

function partText(all: Standing, part: Part, marks: boolean): string {
  return [office(part.head), ...linesOf(all, part.notes, part.word, marks, part.whom)].join('\n')
}

// ---------------------------------------------------------------------------------------------------------------
// Positions, as a conversation was told them
// ---------------------------------------------------------------------------------------------------------------

/** Whom a seat stands under, or who stands under it, as the digest remembers it. */
function standOf(crew: Crew, seat: string): string {
  if (seat === MANAGER) return subsOf(crew).map(sub => `${sub}:${membersOf(crew, sub).join(',')}`).join(';')

  return isSub(crew, seat) ? membersOf(crew, seat).join(',') : leadOf(crew, seat)
}

function ordersTo(ledger: Books, seat: string): OpenItem[] {
  return ledger.open.filter(item => item.kind === 'order' && item.to === seat && item.work !== undefined && item.work !== ONBOARD)
}

function standText(crew: Crew, ledger: Books, seat: string, isNew: boolean): string {
  const lead = leadOf(crew, seat)
  const others = [...new Set(ordersTo(ledger, seat).map(giverOf))].filter(giver => giver !== lead)
  const stays = others.map(giver => {
    const works = ordersTo(ledger, seat).filter(item => giverOf(item) === giver).map(item => safeLine(item.work ?? ''))

    return ` ${andList(works)} ${works.length === 1 ? 'stays' : 'stay'} with ${named(giver)}, who gave ${works.length === 1 ? 'it' : 'them'}.`
  })

  return office(`You stand under ${named(lead)}${isNew ? '' : ' now'}${lead === MANAGER ? '' : ', your submanager'}: new work comes from it${lead === MANAGER ? '' : ", and its orders count like the manager's"}.${stays.join('')}`)
}

/** A member as whoever leads it reads it: what it is there for, and its open work with who gave it. */
function memberLine(crew: Crew, ledger: Books, name: string, lead: string, cards: Readonly<Record<string, Card>>): string {
  const card = own(cards, name)
  const works = ordersTo(ledger, name).map(item => `${safeLine(item.work ?? '')}${item.state === undefined ? '' : ` ${item.state}`}${giverOf(item) === lead ? '' : `, given by ${named(giverOf(item))}`}`)

  return setIn([safeLine(cardLine(name, card)), ...works].join(PART))
}

function teamText(input: Delivery, all: Standing, before: string): string {
  const { crew, ledger, seat } = input
  const team = membersOf(crew, seat)
  // The other word that can stand there: while the file of positions was away, this seat was told that it stands under the manager.
  const was = before.split(',').filter(name => name !== '' && name !== MANAGER)
  const joined = team.filter(name => !was.includes(name))
  const left = was.filter(name => !team.includes(name))
  const gone = left.filter(name => findMember(input.crew, name) === undefined)
  const says = [
    joined.length === 0 ? '' : `${andList(joined)} joined.`,
    left.length === gone.length ? '' : `${andList(left.filter(name => !gone.includes(name)))} left.`,
    gone.length === 0 ? '' : `${andList(gone)} ${gone.length === 1 ? 'is' : 'are'} on the team no more.`,
  ].filter(text => text !== '')
  const behind = (name: string): string[] => {
    const module = own(input.was ?? {}, name) ?? MANAGER

    return all.decisions.filter(note => staysBehind(keptOf(note), name, module)).map(note => setIn(`${refOf(note)} ${quoted(note.says)} holds in ${module} and does not come along with ${name}.`))
  }

  return [office(`Your module: ${says.join(' ')}`), ...joined.flatMap(name => [memberLine(crew, ledger, name, seat, input.cards ?? {}), ...behind(name)])].join('\n')
}

const WHOM_TO_ORDER = 'One service: order that member. Two or more services of a module: order its submanager.'

function modulesText(crew: Crew): string {
  const subs = subsOf(crew)

  if (subs.length === 0) return office('There is no submanager any more: every member stands under you.')

  return `${office(`Modules: ${subs.map(sub => `${sub} (${membersOf(crew, sub).join(', ') || 'nobody'})`).join(PART)}.`)}\n${office(WHOM_TO_ORDER)}`
}

// ---------------------------------------------------------------------------------------------------------------
// The sheet
// ---------------------------------------------------------------------------------------------------------------

function proposalLine(one: Proposal): string {
  const { of } = one
  const about = one.what === 'share' ? `for ${sayWhom(one.for)}` : one.what === 'replace' ? `in the place of ${of === undefined ? '' : refOf(of)}` : `was dropped by ${one.note.seat} and still stands as ${of === undefined ? '' : refOf(of)}`

  return setIn(`${one.ref} ${quoted(one.note.says)} ${about}. note(accept="${one.ref}")${one.what === 'drop' ? ' takes it out' : ''}, or note(refuse="${one.ref}", why=…)`)
}

/** What waits for a seat, a list at most: whoever is told of these is told of the next ones with its next mail. */
function proposedTo(all: Standing, seat: string, is: (one: Proposal) => boolean = () => true): Proposal[] {
  return all.proposals.filter(one => one.judge === seat && is(one)).slice(0, LIST_LINES)
}

/** Whom a note is for, in words: `everybody`, `billing (payments, invoices)`. */
export function whomText(names: readonly string[]): string {
  const [list = '', ...besides] = names.map(name => (name === ALL ? 'everybody' : name))

  return besides.length === 0 ? list : `${list} (${besides.join(', ')})`
}

/** The same in a sentence: `everybody, naming payments`. */
export function sayWhom(names: readonly string[]): string {
  const [list = '', ...besides] = names.map(name => (name === ALL ? 'everybody' : name))

  return besides.length === 0 ? list : `${list}, naming ${besides.join(', ')}`
}

function namesText(names: readonly string[]): string {
  return names.map(name => (name === ALL ? 'everybody' : name)).join(', ')
}

type SheetInput = { crew: CrewFile; ledger: Books; memory: Memory; seat: string; cards?: Readonly<Record<string, Card>> }

function worksText(input: SheetInput): string[] {
  const { crew, ledger, seat } = input
  const orders = ledger.open.filter(item => item.kind === 'order' && item.work !== undefined && item.work !== ONBOARD)
  const word = (item: OpenItem): string => `${item.to}${item.state === undefined ? '' : ` ${item.state}`}`
  const lines = crew.works
    .filter(work => work.closedAt === null && (seat === MANAGER || orders.some(item => item.work === work.id && (item.to === seat || item.from === seat))))
    .sort((a, b) => b.openedAt - a.openedAt || Number(b.id.slice(2)) - Number(a.id.slice(2)))
    .map(work => {
      const here = orders.filter(item => item.work === work.id)
      const leads = here.filter(item => isSub(crew, item.to))
      const behind = (lead: OpenItem): string => {
        const team = here.filter(item => item.from === lead.to).map(word)

        return `${word(lead)}${team.length === 0 ? '' : ` (${team.join(', ')})`}`
      }
      const who = seat === MANAGER ? [...leads.map(behind), ...here.filter(item => !leads.includes(item) && !leads.some(lead => lead.to === item.from)).map(word)] : here.filter(item => item.from === seat).map(word)

      // An item a submanager has a part in and no member of its works on: the next step is its own.
      const none = seat === MANAGER ? 'nobody works on it' : 'waits for you'

      return setIn([safeLine(`${work.id} ${work.title}`), who.length === 0 ? none : who.join(', ')].join(PART))
    })

  return lines.length <= SHEET_WORKS ? lines : [...lines.slice(0, SHEET_WORKS), setIn(`… ${lines.length - SHEET_WORKS} older`)]
}

function waitsText(input: SheetInput): string[] {
  const { ledger, seat } = input
  const about = (item: OpenItem): string => (item.work === undefined ? '' : `${PART}${safeLine(item.work)}`)

  return [
    ...ledger.open.filter(item => item.kind !== 'order' && item.to === seat).map(item => setIn(`#${safeLine(item.id)} from ${safeLine(item.from)}${about(item)}: ${quoted(safeLine(item.first))}`)),
    ...ledger.open.filter(item => item.kind === 'order' && item.state === 'blocked' && giverOf(item) === seat).map(item => setIn(`${safeLine(item.to)} is blocked${about(item)}`)),
  ]
}

function sheetOf(all: Standing, input: SheetInput): string {
  const { crew, ledger, seat } = input
  const { shared, decisions } = givenTo(all, ledger, seat)
  const manager = seat === MANAGER
  const keeps = (sub: string, notes: readonly Note[]): number => notes.filter(note => keeperOf(crew, keptOf(note)) === sub).length
  const sections: [string, string[]][] = [
    ['Open work', worksText(input)],
    ['Waits for you', waitsText(input)],
    manager
      ? ['Modules', subsOf(crew).map(sub => setIn([sub, membersOf(crew, sub).join(', ') || 'nobody', counted(keeps(sub, all.shared), 'note'), counted(keeps(sub, all.decisions), 'decision')].join(PART)))]
      : ['Your module', membersOf(crew, seat).map(name => memberLine(crew, ledger, name, seat, input.cards ?? {}))],
    // A submanager's own are given as lists behind the sheet.
    ['Decisions', manager ? linesOf(all, decisions, 'decisions', true, true) : []],
    ['Shared notes', manager ? linesOf(all, shared, 'shared', true) : []],
    ['Proposed to you', proposedTo(all, seat).map(proposalLine)],
  ]
  const lines = sections.filter(([, rows]) => rows.length > 0).flatMap(([name, rows]) => [`${name}:`, ...rows])

  return lines.length === 0 ? '' : [office('Where things stand'), ...lines].join('\n')
}

/** What the manager or a submanager has to know at the start of a conversation: open work, what waits for it, its team, what it keeps. '' when there is nothing. */
export function sheetText(input: SheetInput): string {
  return input.memory.broken !== undefined ? broken(input.memory) : sheetOf(standing(input.crew, input.memory), input)
}

const NO_MODULE = 'MODULE.md is not written yet. Before you split any work: read the card, SERVICE.md and notes (note(read="<name>")) of each member, then write it: who does what, how the work runs through, what others get.'

/** A submanager's own document for its new conversation. A long one is cut at its end, with the way to the rest. */
function moduleText(name: string, text: string | undefined, max: number): string {
  const all = safeLines(text ?? '').replace(/^(?:[ \t]*\n)+/, '').trimEnd()
  const lines = all.split('\n')
  let shown = lines.length

  for (let size = all.length; size > max && shown > 1; ) {
    shown -= 1
    size -= (lines[shown]?.length ?? 0) + 1
  }

  if (all === '') return office(NO_MODULE)

  return [office('Your MODULE.md:'), ...lines.slice(0, shown).map(line => setIn(clip(line, Math.max(max, 1)))), ...(shown === lines.length ? [] : [`--- cut here. The rest: note(read="module ${name} from line ${shown + 1}")`])].join('\n')
}

// ---------------------------------------------------------------------------------------------------------------
// What a conversation is given
// ---------------------------------------------------------------------------------------------------------------

/**
 * `seen`: what the conversation was last given, undefined for a new one and after a compaction. `now`: taken before the
 * memory was read, or what is dropped in between would never be told. `was`: whom each member stood under before
 * (`HostFile.stood`). `module`: the text of a submanager's MODULE.md; absent or '' when there is none.
 */
export type Delivery = {
  crew: CrewFile
  ledger: Books
  memory: Memory
  seat: string
  seen: { digest: string; at: number } | undefined
  now: number
  cards?: Readonly<Record<string, Card>>
  module?: string
  was?: Readonly<Record<string, string>>
}

/** `digest` and `at` (`now`): what to remember of the conversation once the prompt was read. `asked`: the proposals the text tells of (`withAsked`). */
export type Delivered = { text: string; digest: string; at: number; asked: string[] }

// `<position>|<the common lists>`, and behind them the numbers of its own notes that the seat has through those lists
// alone, where there are any: the day a list stops saying one, the seat is told that its note still holds.
function digestOf(all: Standing, ledger: Books, seat: string): string {
  const left = (all.own.get(seat) ?? []).filter(leftOut(all, ledger, seat)).map(note => note.n)

  return `${standOf(all.crew, seat)}|${hash16(partsOf(all, ledger, seat).map(part => partText(all, part, false)).join('\n'))}${left.length === 0 ? '' : `|${left.join(',')}`}`
}

/** The lists of a digest that was made where there were none. */
const NO_LISTS = hash16('')

function readDigest(digest: string): { stand: string; lists: string; left: number[] } {
  const [stand = '', lists = '', left = ''] = digest.split('|')

  return { stand, lists, left: left.split(',').map(Number).filter(n => n > 0) }
}

/**
 * What a seat has read once it has read everything there is. For whoever changes a list by a call of its own: it knows what
 * it did, so what its conversation has seen moves along, where it had seen all there was before.
 */
export function notesDigest(crew: Crew, ledger: Books, memory: Memory, seat: string): string {
  return digestOf(standing(crew, memory), ledger, seat)
}

/** What was dropped or refused of a seat's own notes since its conversation was last given something, and which of them no list says any more: a text for each. */
function takenText(all: Standing, ledger: Books, seat: string, since: number, left: readonly number[]): string[] {
  const { state } = all.memory
  const notes = booked(all.memory, 'own', seat)
  const about = (key: string): Note | undefined => notes.find(note => refOf(note) === key.replace(/ drop$/, ''))
  const news = (from: Readonly<Record<string, Gone>>): { note: Note; gone: Gone; key: string }[] =>
    Object.entries(from)
      .flatMap(([key, gone]) => {
        const note = about(key)

        return note === undefined || gone.at <= since || gone.by === seat ? [] : [{ note, gone, key }]
      })
      .sort((a, b) => a.gone.at - b.gone.at)

  // A note of its own that it had as a shared one alone: that one is gone, or stands in a list it is given no more.
  const still = leftOut(all, ledger, seat)
  const alone = (all.own.get(seat) ?? []).flatMap(note => {
    const copy = all.memory.shared.filter(one => sourceOf(one) === refOf(note)).at(-1)

    if (copy === undefined || !left.includes(note.n) || still(note)) return []

    return [`${office(all.copies.has(refOf(note)) ? `You are given ${refOf(copy)} no more. Your note ${note.n} holds:` : `${refOf(copy)} holds no more. Your note ${note.n} does:`)}\n${setIn(note.says)}`]
  })

  return [
    ...news(state.gone).map(({ note, gone }) => `${office(`${atStart(gone.by)} dropped your note ${note.n}:`)}\n${setIn(note.says)}`),
    ...news(state.refused).map(({ note, gone, key }) => {
      const of = all.places.get(refOf(note))
      const what = of === undefined ? `did not share your note ${note.n}` : key.endsWith(' drop') ? `keeps ${refOf(of)}, though you dropped your note ${note.n}` : `did not put your note ${note.n} in the place of ${refOf(of)}`

      // The reason is the words of whoever refused it.
      return gone.why === undefined ? office(`${atStart(gone.by)} ${what}.`) : `${office(`${atStart(gone.by)} ${what}:`)}\n${setIn(gone.why)}`
    }),
    ...alone,
  ]
}

/**
 * What a seat's next prompt carries of the memory: its position, the sheet of a leader, its own notes, the common lists,
 * what was taken from it, and what was proposed to it. One function for the office and for a member's own process.
 * Undefined: nothing is new. `text` can be '' where a conversation is new and there is nothing to give: the digest is to
 * be remembered all the same, or it would be asked about with every prompt.
 */
export function notesDelivery(input: Delivery): Delivered | undefined {
  const { crew, ledger, memory, seat, seen } = input

  if (memory.broken !== undefined || (seat !== MANAGER && findMember(crew, seat) === undefined)) return undefined

  const all = standing(crew, memory)
  const digest = digestOf(all, ledger, seat)
  const before = seen === undefined ? undefined : readDigest(seen.digest)
  const stand = standOf(crew, seat)
  const sub = isSub(crew, seat)
  const leads = seat === MANAGER || sub
  const dev = devOf(crew)?.name === seat
  const parts: string[] = []
  let told: Proposal[] = []

  // A conversation that is new knows the plain crew: a member stands under the manager, and there is no module.
  if (seat === MANAGER) {
    if (stand !== (before?.stand ?? '')) parts.push(modulesText(crew))
  } else if (sub) {
    // The order the names stand in is no news.
    if (before !== undefined && [...before.stand.split(',')].sort().join() !== [...stand.split(',')].sort().join()) parts.push(teamText(input, all, before.stand))
  } else if (!dev && stand !== (before?.stand ?? MANAGER)) {
    parts.push(standText(crew, ledger, seat, before === undefined))
  }

  if (before === undefined) {
    const out = leftOut(all, ledger, seat)
    const mine = seat === MANAGER ? [] : (all.own.get(seat) ?? []).filter(note => !out(note))

    if (leads) {
      told = proposedTo(all, seat)
      parts.push(sheetOf(all, input))
    }
    if (sub) parts.push(moduleText(seat, input.module, crew.policy.maxAttachChars))
    if (mine.length > 0) parts.push([office(`Your notes, newest first. A whole one: note(read="${mine[0]?.n ?? 1}"). Where a note and the code disagree, the code is right; say so in your report.`), ...linesOf(all, mine, 'notes', true)].join('\n'))
  }

  const lists = partsOf(all, ledger, seat).map(part => partText(all, part, true))

  if (before === undefined) {
    // The manager's stand in its sheet.
    if (seat !== MANAGER) parts.push(...lists)
  } else if (before.lists !== readDigest(digest).lists) {
    // The first lists of a conversation take the place of nothing.
    const instead = before.lists === NO_LISTS ? [] : [office('This takes the place of the lists you read before.')]

    parts.push(...(lists.length === 0 ? [office('No shared note and no decision reaches you any more.')] : [...instead, ...lists]))
  }

  if (seen !== undefined) {
    parts.push(...takenText(all, ledger, seat, seen.at, before?.left ?? []))

    if (leads) {
      told = proposedTo(all, seat, one => own(memory.state.asked, one.key)?.includes(seat) !== true)

      if (told.length > 0) parts.push([office('Proposed to you:'), ...told.map(proposalLine)].join('\n'))
    }
  }

  const text = parts.filter(part => part !== '').join('\n\n')

  return seen !== undefined && text === '' && seen.digest === digest ? undefined : { text, digest, at: input.now, asked: told.map(one => one.key) }
}

// ---------------------------------------------------------------------------------------------------------------
// The calls: what a tool, a command or a button may do
// ---------------------------------------------------------------------------------------------------------------

/**
 * What the office is asked to write. A submanager hands it over as a line of its outbox; the manager's session and the
 * boss's commands ask directly. `of`: the number of the writer's own note a shared one is made from. `for`: none given
 * means the list of the note it replaces, else everybody it is about by itself. `work`, `turn`: out of what it was written.
 */
export type KeepRequest = Share | Decide | Answer

type Share = { do: 'share'; says: string; why: string; where: string; for: string[]; replaces?: number; of?: number; work?: string; turn?: 'mail' | 'boss' }
type Decide = { do: 'decide'; what: string; why: string; for: string[]; replaces?: number; said?: string; work?: string; turn?: 'mail' | 'boss' }
type Answer = { do: 'accept' | 'refuse' | 'drop'; ref: Ref; why?: string; said?: string }

/** What the office does then: one file to write, and what goes into the state. `answer`: with the number the file got; without one, what will come of it. */
export type KeepPlan = { write?: { what: 'shared' | 'decision'; draft: NoteDraft }; gone: Record<Ref, Gone>; refused: Record<string, Gone>; answer: (n?: number) => string }

/**
 * `seat`: whose call it is, `boss` for a command or a button. `typed`: what the boss typed that counts as a proof of their
 * words (the last three prompts of the window, in a turn that holds one of theirs; for a submanager also the words that
 * came with an open order); undefined: they were proved before. `docs`: the texts of MODULE.md that `moduleAsked` named.
 */
export type CallCtx = { crew: CrewFile; ledger: Books; memory: Memory; seat: string; now: number; typed?: readonly string[]; docs?: Readonly<Record<string, string | undefined>>; offsetMin?: (ts: number) => number }

/** What a call of `note` or `decide` comes to. `write`: a note of the caller's own, to be written with `from` by whoever knows it. */
export type NoteCall =
  | { do: 'refuse'; answer: string }
  | { do: 'read'; answer: string }
  | { do: 'write'; draft: Omit<NoteDraft, 'from'> }
  | { do: 'drop'; n: number; answer: string }
  | { do: 'keep'; request: KeepRequest; answer: string }

const UNREADABLE = 'The notes cannot be read right now; try again later.'

/** Why no call of this seat can be answered now. */
function closed({ crew, memory, seat }: CallCtx): string | undefined {
  // A member that was let go while it ran: its folder is cleared, and a note of it would make it anew.
  if (seat !== MANAGER && seat !== BOSS && findMember(crew, seat) === undefined) return 'This session is not on the team any more.'

  return memory.broken === undefined ? undefined : seat === BOSS ? broken(memory) : UNREADABLE
}

function broken(memory: Memory): string {
  return `The notes cannot be read: ${memory.broken ?? ''}`
}

// Tokens that are made to be secret, by the marks their makers give them, and what is written behind a word for one.
const KEYS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY/,
  // With two digits at least: `pk_orders_customerinvoices` is the name of a table's key.
  /\b(?:sk|pk|rk)[-_](?:[a-z0-9]+[-_])*(?=[A-Za-z_-]*\d[A-Za-z_-]*\d)[A-Za-z0-9_-]{16,}/,
  /\b(?:gh[pousr]_|npm_|hf_|dop_v1_)[A-Za-z0-9]{30,}/,
  /\b(?:github_pat_|glpat-|xox[abprs]-)[A-Za-z0-9_-]{16,}/,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  /:\/\/[^\s/:@]*:[^\s/@]+@/,
  /\bbearer ["']?(?=[^\s"']*\d[^\s"']*\d)[A-Za-z0-9._~+-]{16,}/i,
  /\b(?:password|passwd|pwd|passphrase|secret|token|api[-_ ]?key|access[-_ ]?key)\b["']?\s*[:=]\s*["']?(?=[^\s"']*\d)[^\s"']{6,}/i,
  // The same behind another word, as the names of settings are made: `DB_PASSWORD=`, `accessToken:`. A number alone is a size there (`MAX_TOKEN=128000`).
  /(?:password|passwd|pwd|passphrase|secret|token|(?:api|access|account|secret)[-_]?key)["']?\s*[:=]\s*["']?(?=[^\s"']*\d)(?=[^\s"']*[a-z])[^\s"']{6,}/i,
  // `the password is sha256-hashed` tells none.
  /\b(?:password|passwd|pwd|passphrase|secret|token|api[-_ ]?key|access[-_ ]?key)(?: (?:for|of|on|in|to)(?: [\w.-]+){1,4})? is ["']?(?!(?:sha-?\d+|md5|base-?\d+|aes-?\d+|hs\d+|rs\d+|bcrypt|argon2\w*)\b)(?=[^\s"']*\d)[^\s"']{8,}/i,
]

/** Whether a text holds what looks like a key or a password. A long word of mixed letters with several digits is one; the id of a commit is not. */
export function looksLikeKey(text: string): boolean {
  if (KEYS.some(key => key.test(text))) return true

  return (text.match(/[A-Za-z0-9_+/=]{32,}/g) ?? []).some(word => !/[/_]/.test(word) && /[a-z]/.test(word) && /[A-Z]/.test(word) && (word.match(/\d/g) ?? []).length >= 3)
}

/** How many words a text has. A script that sets no spaces counts by its characters. */
function wordsIn(text: string): number {
  return (text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]|[\p{L}\p{N}]+/gu) ?? []).length
}

// The place between two texts lies inside of a word: `un` and `safe`, `non-` and `paid`. Not in a script that sets no spaces.
function inWord(left: string, right: string): boolean {
  return /(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}])[\p{L}\p{N}\p{M}]-?$/u.test(left) && /^-?(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}])[\p{L}\p{N}\p{M}]/u.test(right)
}

/** Whether these words stand in a text as whole words: `safe to merge` does not stand in `unsafe to merge`. */
function stands(text: string, words: string): boolean {
  for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + 1)) if (!inWord(text.slice(0, at), words) && !inWord(words, text.slice(at + words.length))) return true

  return false
}

/** Whether these are words the boss typed: they stand in one of the texts as they are, white space folded, and are three at least or the whole of it. */
export function isSaid(said: string, typed: readonly string[]): boolean {
  const bare = (text: string): string => squash(text).replace(/^["“”„'‘’]+|["“”'‘’]+$/g, '')
  const words = bare(said)

  return words !== '' && typed.some(text => bare(text) === words || (wordsIn(words) >= 3 && stands(squash(text), words)))
}

function teamLine(crew: CrewFile): string {
  return `The team: ${[...subsOf(crew), ...workersOf(crew)].join(', ') || 'nobody yet'}.`
}

/** One text of a call. `error`: why it cannot be kept, with what to do instead. */
function textOf(raw: Readonly<Raw>, field: string, max: number, fold = false): { text: string } | { error: string } {
  const value = raw[field]

  if (value === undefined || value === null) return { text: '' }
  if (typeof value !== 'string') return { error: `${field}: a text of one line, at most ${max} characters.` }
  if (!fold && safeLines(value).trim().includes('\n')) return { error: `${field}: one line, at most ${max} characters. A second fact is a second note.` }

  const text = safeLine(value)

  if (text.length > max) return { error: `${field}: ${text.length} of ${max} characters.` }
  if (looksLikeKey(text)) return { error: 'That looks like a key. A note is read by others: leave it out.' }

  return { text }
}

function wordOf(value: unknown): string {
  return typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : ''
}

/** `for` of a call: names of the team, each once. The writer itself is not counted. */
function whomOf(value: unknown, crew: CrewFile, seat: string): { names: string[] } | { error: string } {
  const given = value === undefined || value === null ? [] : typeof value === 'string' ? value.split(/[,\s]+/) : Array.isArray(value) ? value : undefined

  if (given === undefined || given.some(one => typeof one !== 'string')) return { error: `for: names of members, or all. ${teamLine(crew)}` }

  const names = [...new Set((given as string[]).map(name => name.trim().toLowerCase()).filter(name => name !== ''))]
  const team = [ALL, ...subsOf(crew), ...workersOf(crew)]
  const stranger = names.find(name => !team.includes(name))

  if (stranger === undefined) return { names: names.filter(name => name !== seat || isSub(crew, seat)) }
  if (stranger === MANAGER || stranger === BOSS) return { error: `for: ${named(stranger)} opens every note. Name the members who must know it, or all.` }
  if (stranger === devOf(crew)?.name) return { error: `for: ${stranger} works on Crew and not on the product, so it is given no notes. Name others, or all.` }

  return { error: `for: no member named ${quoted(clip(safeLine(stranger), 40))}. ${teamLine(crew)}` }
}

/** Why a note does not hold, or that there is none of this number. */
function whyNot(memory: Memory, ref: { what: What; seat: string; n: number }): string {
  const notes = booked(memory, ref.what, ref.seat)
  const note = notes.find(one => one.n === ref.n)
  const name = refOf(ref)

  if (note === undefined) return `There is no ${ref.what === 'decision' ? '' : 'note '}${name}.${notes.length === 0 ? '' : ` The newest is ${Math.max(...notes.map(one => one.n))}.`}`

  const gone = own(memory.state.gone, name)
  const heir = heirs(notes).get(ref.n)

  if (heir !== undefined) return `${name} holds no more: ${refOf(heir)} took its place.`

  return `${name} holds no more: ${gone === undefined ? `${ref.seat} dropped it` : `${named(gone.by)} dropped it${gone.why === undefined ? '' : ` (${gone.why})`}`}.`
}

/** The same sentence, whatever its case, its spaces and its last stop. */
function saysOf(text: string): string {
  return squash(text).replace(/[.!]+$/, '')
}

function same(notes: readonly Note[], says: string, but: readonly (number | undefined)[] = []): Note | undefined {
  return notes.find(note => saysOf(note.says) === saysOf(says) && !but.includes(note.n))
}

function keeps(ctx: Pick<CallCtx, 'crew' | 'seat'>, item: Kept): boolean {
  return ctx.seat === MANAGER || ctx.seat === BOSS || keeperOf(ctx.crew, item) === ctx.seat
}

/** Why these are no words of the boss. `theirs`: a decision of the boss is changed, which nothing else allows. */
function proves(ctx: CallCtx, said: string, theirs: boolean): string | undefined {
  if (ctx.typed === undefined || isSaid(said, ctx.typed)) return undefined

  const instead = theirs ? 'ask them.' : 'leave said out: the decision is then yours.'

  // They may have typed them a moment ago: in a turn that mail began that proves nothing.
  if (ctx.typed.length === 0) return `said: no words of the boss came with this turn, so ${instead}`

  return `said: not found in what the boss typed last. Give three words or more as they stand in their prompt, or ${instead}`
}

const PLAN = { gone: {}, refused: {} }

function writes(what: 'shared' | 'decision', draft: NoteDraft, answer: (n?: number) => string, gone: Record<Ref, Gone> = {}): KeepPlan {
  return { ...PLAN, gone, write: { what, draft }, answer }
}

/** `, in the place of shared 6` */
function instead(note: Pick<Note, 'what' | 'seat' | 'n'> | undefined): string {
  return note === undefined ? '' : `, in the place of ${refOf(note)}`
}

function sharedPlan(all: Standing, ctx: CallCtx, draft: NoteDraft, of: Note | undefined): KeepPlan | { error: string } {
  // A no of the boss is theirs to take back, whoever writes the sentence again.
  const { from } = draft
  const no = ctx.seat === BOSS ? undefined : same(Object.values(all.memory.own).flat().filter(note => own(all.memory.state.refused, refOf(note))?.by === BOSS), draft.says)

  if (no !== undefined) return { error: `The boss did not share ${refOf(no)}, which says the same. Only on their word: /crew share ${from.n === undefined ? refOf(no) : refOf({ what: 'own', seat: from.seat, n: from.n })}.` }

  // A seat that may not open the other list is not told what stands in it.
  const twin = same(all.shared.filter(note => keeps(ctx, keptOf(note)) || (note.for[0] === ALL)), draft.says, [of?.n])

  if (twin !== undefined) return { error: `${refOf(twin)} says the same, for ${sayWhom(twin.for)}.${ctx.seat !== BOSS && keeps(ctx, keptOf(twin)) ? ` To give it to others too: note(says=…, for=…, replaces="${refOf(twin)}").` : ''}` }

  return writes('shared', draft, n => (n === undefined ? `It becomes a shared note for ${sayWhom(draft.for)}${instead(of)}.` : `shared ${n} is kept, for ${sayWhom(draft.for)}${instead(of)}.`))
}

/** The decisions of the boss that are about somebody this one is about too. */
function bossAbout(all: Standing, ctx: CallCtx, names: readonly string[], but: readonly (number | undefined)[]): Note[] {
  const whom = new Set(names.flatMap(name => meant(ctx.crew, name)))

  return all.decisions.filter(note => isBoss(note) && !but.includes(note.n) && keeps(ctx, keptOf(note)) && [...note.for.flatMap(name => meant(ctx.crew, name)), ...note.had].some(one => whom.has(one)))
}

function decidePlan(all: Standing, ctx: CallCtx, request: Decide, from: From): KeepPlan | { error: string } {
  const { crew, ledger, seat } = ctx
  const said = request.said ?? ''
  const old = request.replaces === undefined ? undefined : all.decisions.find(note => note.n === request.replaces)

  if (request.replaces !== undefined && old === undefined) return { error: whyNot(all.memory, { what: 'decision', seat: '', n: request.replaces }) }

  const inherited = request.for.length > 0 ? request.for : old === undefined ? [] : living(crew, old.for)
  const names = inherited.length > 0 ? inherited : [isSub(crew, seat) ? seat : ALL]
  const item: Kept = { what: 'decision', for: names }

  if (!keeps(ctx, item)) return { error: `A decision for ${namesText(names)} is ${keeperOf(crew, item) === MANAGER ? "the manager's: send kind=escalate" : `for ${keeperOf(crew, item)} to make: ask it`}.` }
  if (old !== undefined && !keeps(ctx, keptOf(old))) return { error: `${refOf(old)} is kept by ${named(keeperOf(crew, keptOf(old)))}: ${toKeeper(keeperOf(crew, keptOf(old)), 'ask')}.` }
  if (old !== undefined && isBoss(old) && said === '' && seat !== BOSS) return { error: `${refOf(old)} is a decision of the boss. It changes only with their own words: ask them, then call again with said.` }

  const wrong = said === '' ? undefined : proves(ctx, said, old !== undefined && isBoss(old))

  if (wrong !== undefined) return { error: wrong }

  // What a call that replaces one finds is its own decision of a moment ago, when the answer named one it changes.
  const twin = same(all.decisions.filter(note => keeps(ctx, keptOf(note))), request.what, [old?.n])

  if (twin !== undefined && (old === undefined || twin.from.seat !== seat || (isBoss(twin) && said === ''))) return { error: `${refOf(twin)} says the same, for ${namesText(twin.for)}. To change whom it is for: call again with replaces=${twin.n}.` }

  const had = said === '' ? [] : hadBy(crew, ledger, item, old === undefined ? undefined : keptOf(old))
  const theirs = bossAbout(all, ctx, names, [old?.n, twin?.n])
  const hint = theirs.length === 0 ? '' : ` ${stopped(`Decisions of the boss about the same members: ${theirs.slice(0, HINTS).map(note => `${refOf(note)} ${quoted(note.says)}`).join(', ')}${theirs.length > HINTS ? `, and ${theirs.length - HINTS} older` : ''}`)} If this changes one of them, call again with replaces and with their words as said.`
  const whom = namesText(names)

  return writes(
    'decision',
    { says: request.what, why: request.why, where: '', for: names, ...(old === undefined ? {} : { replaces: old.n }), said, had, from },
    n => `${n === undefined ? 'It holds' : `decision ${n} holds`} for ${whom}${instead(old)}${said === '' ? '' : ', as the boss said it'}.${hint}`,
    twin === undefined ? {} : { [refOf(twin)]: { at: ctx.now, by: seat } },
  )
}

function waiting(all: Standing, seat: string): string {
  // The boss answers for everybody.
  const mine = all.proposals.filter(one => seat === BOSS || one.judge === seat).map(one => one.ref)
  const to = seat === BOSS ? '' : ' to you'

  return mine.length === 0 ? `Nothing is proposed${to}.` : `Proposed${to}: ${mine.slice(0, 10).join(', ')}${mine.length > 10 ? ' …' : ''}.`
}

function answerPlan(all: Standing, ctx: CallCtx, request: Answer): KeepPlan | { error: string } {
  const { seat, now } = ctx
  const ref = readRef(request.ref, { what: 'own', seat: '' })

  if (ref === undefined || ref.what !== 'own' || ref.seat === '') return { error: `A proposal is named by its member and number, as payments 9. ${waiting(all, seat)}` }

  const name = refOf(ref)
  const open = all.proposals.find(one => one.ref === name)
  const over = seat === MANAGER || seat === BOSS
  const why = safeLine(request.why ?? '')

  if (open !== undefined && open.judge !== seat && !over) return { error: `${name} waits for ${named(open.judge)}. ${waiting(all, seat)}` }

  if (request.do === 'refuse') {
    if (open === undefined) return { error: `${name} is not proposed. ${waiting(all, seat)}` }
    if (why === '' && seat !== BOSS) return { error: `refuse: say why. ${open.note.seat} is told.` }

    return { ...PLAN, refused: { [open.key]: { at: now, by: seat, ...(why === '' ? {} : { why }) } }, answer: () => `${open.note.seat} is told with its next mail.` }
  }

  if (open?.what === 'drop' && open.of !== undefined) {
    const of = refOf(open.of)

    return { ...PLAN, gone: { [of]: { at: now, by: seat } }, answer: () => `${of} holds no more.` }
  }

  const copy = all.copies.get(name)
  const note = open?.note ?? (all.own.get(ref.seat) ?? []).find(one => one.n === ref.n)

  // The manager and the boss may share what nobody proposed, and what was refused before: but a no of the boss is theirs to
  // take back. The manager may have been told of the proposal long before that no, and of the no not at all.
  if (open === undefined && !over) return { error: `${name} is not proposed. ${waiting(all, seat)}` }
  if (open === undefined && seat !== BOSS && own(all.memory.state.refused, name)?.by === BOSS) return { error: `The boss did not share ${name}. Only on their word: /crew share ${name}.` }
  if (copy !== undefined) return { error: `${name} is shared already: ${refOf(copy)}.` }
  if (note === undefined) return { error: whyNot(all.memory, ref) }

  const of = open?.of ?? all.places.get(name)
  const names = living(ctx.crew, note.for)
  const whom = open?.for ?? (names.length > 0 ? sharedFor(ctx.crew, names) : of !== undefined ? [...of.for] : [ALL])
  const { replaces: _own, ...rest } = note

  return sharedPlan(all, ctx, { says: rest.says, why: rest.why, where: rest.where, for: whom, ...(of === undefined ? {} : { replaces: of.n }), said: '', had: [], from: { ...note.from, seat: note.seat, n: note.n } }, of)
}

function dropPlan(all: Standing, ctx: CallCtx, request: Answer): KeepPlan | { error: string } {
  const { crew, seat, now, memory } = ctx
  const ref = readRef(request.ref, { what: 'own', seat: '' })

  if (ref === undefined || (ref.what === 'own' && ref.seat === '')) return { error: 'drop: name it as shared 6 or decision 3.' }

  const name = refOf(ref)
  const note = holding(memory, ref.what, ref.seat).find(one => one.n === ref.n)
  const why = safeLine(request.why ?? '')

  if (ref.what === 'own' && seat !== BOSS) return { error: `${name} is a note of ${ref.seat}: tell it what is wrong. Only ${ref.seat} and the boss drop it.` }
  if (note === undefined) return { error: whyNot(memory, ref) }

  if (ref.what !== 'own') {
    if (!keeps(ctx, keptOf(note))) return { error: `${name} is kept by ${named(keeperOf(crew, keptOf(note)))}: ${toKeeper(keeperOf(crew, keptOf(note)), 'tell')}.` }

    if (isBoss(note) && seat !== BOSS) {
      const wrong = safeLine(request.said ?? '') === '' ? `${name} is a decision of the boss. It goes only with their own words: ask them, then call again with said.` : proves(ctx, request.said ?? '', true)

      if (wrong !== undefined) return { error: wrong }
    }
  }

  return { ...PLAN, gone: { [name]: { at: now, by: seat, ...(why === '' ? {} : { why }) } }, answer: () => `${name} holds no more.` }
}

/**
 * What the office does for a request, or why it does not. The same function judges a call where it is made and the request
 * where it is taken in: between the two a member can move, or somebody else can have said yes.
 */
export function checkKeep(request: KeepRequest, ctx: CallCtx): KeepPlan | { error: string } {
  const { crew, memory, seat } = ctx
  const shut = closed(ctx)

  if (shut !== undefined) return { error: shut }
  if (seat !== MANAGER && seat !== BOSS && !isSub(crew, seat)) return { error: `${seat} keeps no shared notes and no decisions.` }

  const all = standing(crew, memory)

  if (request.do !== 'share' && request.do !== 'decide') return request.do === 'drop' ? dropPlan(all, ctx, request) : answerPlan(all, ctx, request)

  const from: From = { seat, work: request.work ?? '', at: ctx.now, commit: '', by: request.turn ?? '' }

  if (request.do === 'decide') return decidePlan(all, ctx, request, from)

  const old = request.replaces === undefined ? undefined : all.shared.find(note => note.n === request.replaces)

  if (request.replaces !== undefined && old === undefined) return { error: whyNot(memory, { what: 'shared', seat: '', n: request.replaces }) }
  if (old !== undefined && !keeps(ctx, keptOf(old))) return { error: `${refOf(old)} is kept by ${named(keeperOf(crew, keptOf(old)))}: ${toKeeper(keeperOf(crew, keptOf(old)), 'tell')}.` }

  const whom = request.for.length > 0 ? sharedFor(crew, request.for) : old !== undefined ? [...old.for] : isSub(crew, seat) ? [seat] : [ALL]

  if (!keeps(ctx, sharedKept(whom))) return { error: `A note for ${whomText(whom)} is kept by ${named(keeperOf(crew, sharedKept(whom)))}: write it as a note of your own with the same for, and it is proposed.` }

  const mine = request.of === undefined ? undefined : (all.own.get(seat) ?? []).find(note => note.n === request.of)

  return sharedPlan(all, ctx, { says: request.says, why: request.why, where: request.where, for: whom, ...(old === undefined ? {} : { replaces: old.n }), said: '', had: [], from: mine === undefined ? from : { ...mine.from, seat, n: mine.n } }, old)
}

/** The state once a plan was carried out. The same object when it changes nothing there. */
export function withPlan(state: NotesState, plan: KeepPlan): NotesState {
  return Object.keys(plan.gone).length + Object.keys(plan.refused).length === 0 ? state : { ...state, gone: { ...state.gone, ...plan.gone }, refused: { ...state.refused, ...plan.refused } }
}

/** A request as another process wrote it into its outbox. Undefined for anything else; its texts are held to the limits again. */
export function readKeep(value: unknown): KeepRequest | undefined {
  const raw = rec(value)

  if (raw === undefined) return undefined

  const text = (field: string, max: number): string | undefined => {
    const got = textOf(raw, field, max)

    return 'error' in got ? undefined : got.text
  }
  const number = (one: unknown): number | undefined => (typeof one === 'number' && Number.isSafeInteger(one) && one > 0 ? one : undefined)
  const why = text('why', MAX_WHY)
  const said = text('said', MAX_SAID)
  const replaces = number(raw.replaces)
  const of = number(raw.of)

  if (why === undefined || said === undefined) return undefined
  if (raw.do === 'accept' || raw.do === 'refuse' || raw.do === 'drop') return typeof raw.ref !== 'string' ? undefined : { do: raw.do, ref: raw.ref, ...(why === '' ? {} : { why }), ...(said === '' ? {} : { said }) }
  if (!Array.isArray(raw.for) || !raw.for.every(name => typeof name === 'string' && (name === ALL || seatShaped(name)))) return undefined

  const rest: Omit<Share, 'do' | 'says' | 'where' | 'of'> = { why, for: raw.for as string[], ...(replaces === undefined ? {} : { replaces }), ...(typeof raw.work === 'string' ? { work: safeLine(raw.work) } : {}), ...(raw.turn === 'mail' || raw.turn === 'boss' ? { turn: raw.turn } : {}) }

  if (raw.do === 'share') {
    const says = text('says', MAX_SAYS)
    const where = text('where', MAX_WHERE)

    return says === undefined || says === '' || where === undefined ? undefined : { do: 'share', says, where, ...rest, ...(of === undefined ? {} : { of }) }
  }

  const what = text('what', MAX_SAYS)

  return raw.do !== 'decide' || what === undefined || what === '' ? undefined : { do: 'decide', what, ...rest, ...(said === '' ? {} : { said }) }
}

/** The kind of a line of an outbox that is a request to the office and no mail: an older office, which has no such kind, passes it over. */
const KEEP_KIND = 'keep'

/** Whether a line of an outbox is a request about the memory, and no mail. */
export function isKeep(env: Pick<Envelope, 'kind'>): boolean {
  return String(env.kind) === KEEP_KIND
}

/** A submanager's request as the line of its outbox (`readKeep` reads it back). */
export function keepLine(seat: string, request: KeepRequest): Ready {
  // The kinds of mail do not name it, so that nobody can take it for some.
  return { from: seat, to: OFFICE, kind: KEEP_KIND as Kind, text: JSON.stringify(request) }
}

/**
 * Whether what a request asks for is done already, by the same seat or by somebody who was faster. An office that ended
 * between the note and its books takes the line in a second time: whoever asked is not told then that it failed.
 */
export function isDone(memory: Memory, request: KeepRequest, by: string): boolean {
  if (request.do === 'share' || request.do === 'decide') {
    const notes = request.do === 'share' ? holding(memory, 'shared', '') : holding(memory, 'decision', '')

    return same(notes, request.do === 'share' ? request.says : request.what)?.from.seat === by
  }

  const ref = readRef(request.ref, { what: 'own', seat: '' })
  const name = ref === undefined ? '' : refOf(ref)

  if (request.do === 'drop') return own(memory.state.gone, name) !== undefined
  if (request.do === 'refuse') return own(memory.state.refused, name) !== undefined || own(memory.state.refused, `${name} drop`) !== undefined

  // A yes to a note its writer dropped takes the shared one out.
  const copies = memory.shared.filter(note => sourceOf(note) === name)

  return copies.length > 0 && (copies.some(note => own(memory.state.gone, refOf(note)) === undefined) || ref === undefined || own(own(memory.dropped, ref.seat) ?? {}, String(ref.n)) !== undefined)
}

/** What a request is about, as the line says it that tells its seat why it was not done: `"A sentence"`, `accept payments 9`. */
export function requestText(request: KeepRequest): string {
  return request.do === 'share' ? quoted(request.says) : request.do === 'decide' ? quoted(request.what) : `${request.do} ${safeLine(request.ref)}`
}

/**
 * The crew as a submanager is told of it: a member that has not learned its repository yet has nothing to say of itself, so
 * it joins when it has.
 */
export function learnedCrew(crew: CrewFile, seat: string, pending: readonly string[]): CrewFile {
  const list = isSub(crew, seat) ? crew.modules?.[seat] : undefined

  return list === undefined || !list.some(name => pending.includes(name)) ? crew : { ...crew, modules: { ...crew.modules, [seat]: list.filter(name => !pending.includes(name)) } }
}

const HANDED = 'Handed to the office. '

/** A request of a leader, checked here already: the model that made it can put it right now, and not when the office reads it. */
function kept(request: KeepRequest, ctx: CallCtx): NoteCall {
  const plan = checkKeep(request, ctx)

  return 'error' in plan ? { do: 'refuse', answer: plan.error } : { do: 'keep', request, answer: `${HANDED}${plan.answer()}` }
}

function refuse(answer: string): NoteCall {
  return { do: 'refuse', answer }
}

/** A call of the tool `note` by a member, a submanager or the manager. */
export function checkNote(raw: Readonly<Raw>, ctx: CallCtx): NoteCall {
  const { crew, memory, seat } = ctx
  const shut = closed(ctx)
  const manager = seat === MANAGER || seat === BOSS
  const sub = isSub(crew, seat)
  const words = ['says', 'read', 'drop', 'accept', 'refuse'].filter(word => raw[word] !== undefined && raw[word] !== null && wordOf(raw[word]) !== '')
  const [word] = words

  if (shut !== undefined) return refuse(shut)
  if (word === undefined) return refuse(`Nothing to do: give one of says, read, drop${manager || sub ? ', accept, refuse' : ''}.`)
  if (words.length > 1) return refuse(`One thing in a call: ${words.join(' or ')}.${words.includes('says') && words.includes('drop') ? ' To correct a note: says, with replaces.' : ''}`)
  if (word === 'read') return { do: 'read', answer: readText(wordOf(raw.read), ctx) }

  const why = textOf(raw, 'why', MAX_WHY)
  const said = textOf(raw, 'said', MAX_SAID, true)

  if ('error' in why) return refuse(why.error)
  if ('error' in said) return refuse(said.error)

  const all = standing(crew, memory)

  if (word === 'accept' || word === 'refuse') {
    const ref = wordOf(raw[word])
    const open = all.proposals.find(one => one.ref === ref.toLowerCase())

    if (!manager && !sub) return refuse(`Whoever keeps a list answers what is proposed for it${open === undefined ? '' : `: ${open.ref} waits for ${named(open.judge)}`}.`)

    return kept({ do: word, ref, ...(why.text === '' ? {} : { why: why.text }) }, ctx)
  }

  if (word === 'drop') {
    const ref = readRef(wordOf(raw.drop), { what: manager ? 'shared' : 'own', seat: manager ? '' : seat })

    if (ref === undefined) return refuse(`drop: ${manager ? 'name it as shared 6 or decision 3' : 'the number of your note'}.`)
    if (ref.what !== 'own' || ref.seat !== seat) {
      if (manager || sub) return kept({ do: 'drop', ref: refOf(ref), ...(why.text === '' ? {} : { why: why.text }), ...(said.text === '' ? {} : { said: said.text }) }, ctx)

      const note = booked(memory, ref.what, ref.seat).find(one => one.n === ref.n)
      const mine = note === undefined || sourceOf(note) === undefined || note.from.seat !== seat ? '' : ` It came from your note ${note.from.n ?? 0}: drop that one, and it is asked.`

      return refuse(ref.what === 'own' ? `${refOf(ref)} is a note of ${ref.seat}: tell it what is wrong.` : `${refOf(ref)} is kept by ${note === undefined ? 'the manager' : named(keeperOf(crew, keptOf(note)))}, not by you.${mine}`)
    }

    const note = (all.own.get(seat) ?? []).find(one => one.n === ref.n)

    if (note === undefined) return refuse(whyNot(memory, ref))

    const copy = all.copies.get(refOf(note)) ?? all.places.get(refOf(note))

    return { do: 'drop', n: ref.n, answer: `Note ${ref.n} is dropped.${copy === undefined ? '' : ` ${atStart(keeperOf(crew, keptOf(copy)))} is asked to take ${refOf(copy)} out as well.`}` }
  }

  const says = textOf(raw, 'says', MAX_SAYS)
  const where = textOf(raw, 'where', MAX_WHERE)
  const whom = whomOf(raw.for, crew, seat)

  if ('error' in says) return refuse(says.error)
  if ('error' in where) return refuse(where.error)
  if ('error' in whom) return refuse(whom.error)
  if (says.text === '') return refuse('says: the fact, in one sentence.')

  const given = wordOf(raw.replaces)
  const old = given === '' ? undefined : readRef(given, { what: manager ? 'shared' : 'own', seat: manager ? '' : seat })
  const texts = { says: says.text, why: why.text, where: where.text }

  if (given !== '' && old === undefined) return refuse(`replaces: ${manager ? 'the number of a shared note' : 'the number of your note'}.`)
  if (old?.what === 'decision') return refuse(`replaces: ${refOf(old)} is a decision${manager || sub ? ': use the tool decide' : `, and not yours to change: ${decisionWay(crew, memory, old.n)}`}.`)
  if (manager && old?.what === 'own') return refuse(`replaces: ${refOf(old)} is a note of ${old.seat}. note(accept="${refOf(old)}") shares it.`)

  const list = whom.names.length === 0 ? undefined : listFor(crew, whom.names)
  const shares = manager || (sub && (old?.what === 'shared' ? list === undefined || list === seat : list === seat))

  if (shares) {
    if (old?.what === 'own') return refuse(`A note for your module stands in its list: say which one of that list it takes the place of, as replaces="shared 6", or leave replaces out. Then drop ${old.n}.`)

    const twin = manager ? undefined : same(all.own.get(seat) ?? [], says.text)

    return kept({ do: 'share', ...texts, for: whom.names, ...(old === undefined ? {} : { replaces: old.n }), ...(twin === undefined ? {} : { of: twin.n }) }, ctx)
  }

  if (old?.what === 'shared') {
    const note = memory.shared.find(one => one.n === old.n)

    if (sub) return refuse(`replaces: ${refOf(old)} stays until the other list has the new note. Write it without replaces, and drop ${refOf(old)} once it is shared.`)

    return refuse(note !== undefined && sourceOf(note) !== undefined && note.from.seat === seat ? `replaces: ${refOf(old)} came from your note ${note.from.n ?? 0}. Call again with replaces=${note.from.n ?? 0}, and its keeper is asked.` : `replaces: ${refOf(old)} is not your note. ${note === undefined || keeperOf(crew, keptOf(note)) === MANAGER ? 'Escalate' : `Tell ${keeperOf(crew, keptOf(note))}`} what is wrong with it.`)
  }

  if (old !== undefined && old.seat !== seat) return refuse(`replaces: ${refOf(old)} is a note of ${old.seat}. Tell it what is wrong.`)

  const mine = all.own.get(seat) ?? []
  const before = old === undefined ? undefined : mine.find(note => note.n === old.n)
  const twin = same(mine, says.text, [old?.n])

  if (old !== undefined && before === undefined) return refuse(whyNot(memory, old))
  if (twin !== undefined) return refuse(`Note ${twin.n} says the same. To change its reason, its file or whom it is for: call again with replaces=${twin.n}.`)

  // A note that is corrected before anybody answered is still proposed: whoever mends a sentence does not take the offer back.
  const open = before === undefined ? undefined : all.proposals.find(one => one.what === 'share' && one.ref === refOf(before))

  return { do: 'write', draft: { ...texts, for: whom.names.length > 0 ? whom.names : [...(open?.note.for ?? [])], ...(old === undefined ? {} : { replaces: old.n }), said: '', had: [] } }
}

function decisionWay(crew: Crew, memory: Memory, n: number): string {
  const note = memory.decisions.find(one => one.n === n)

  return `escalate it${note === undefined || keeperOf(crew, keptOf(note)) === MANAGER ? '' : `, and ${keeperOf(crew, keptOf(note))} decides`}`
}

/** The answer to a note of a seat's own once it is written: `memory` holds it already. `lost`: what is wrong with its file. */
export function keptAnswer(crew: Crew, memory: Memory, note: Note, lost = ''): string {
  const open = standing(crew, memory).proposals.find(one => one.ref === refOf(note))
  const judge = open === undefined ? '' : named(open.judge)
  const way = open === undefined ? '' : open.judge === note.seat ? ` note(accept="${open.ref}") shares it.` : open.of === undefined ? ` It is proposed to ${judge}, for ${sayWhom(open.for)}.` : ` ${atStart(open.judge)} is asked to put it in the place of ${refOf(open.of)}.`

  return `Note ${note.n} is kept${note.replaces === undefined ? '' : `, in the place of ${note.replaces}`}.${way}${lost === '' ? '' : ` ${lost}`}`
}

/** A call of the tool `decide`. */
export function checkDecide(raw: Readonly<Raw>, ctx: CallCtx): NoteCall {
  const { crew, seat } = ctx
  const shut = closed(ctx)

  if (shut !== undefined) return refuse(shut)
  if (seat !== MANAGER && seat !== BOSS && !isSub(crew, seat)) return refuse(`Decisions are made by the manager${leadOf(crew, seat) === MANAGER ? '' : ` and, for your module, by ${leadOf(crew, seat)}`}: send kind=escalate.`)

  const what = textOf(raw, 'what', MAX_SAYS)
  const why = textOf(raw, 'why', MAX_WHY)
  const said = textOf(raw, 'said', MAX_SAID, true)
  const whom = whomOf(raw.for, crew, seat)

  if ('error' in what) return refuse(what.error)
  if ('error' in why) return refuse(why.error)
  if ('error' in said) return refuse(said.error)
  if ('error' in whom) return refuse(whom.error)
  if (what.text === '') return refuse('what: what holds from now on, in one sentence.')

  const given = wordOf(raw.replaces)
  const old = given === '' ? undefined : readRef(given, { what: 'decision', seat: '' })

  if (given !== '' && old?.what !== 'decision') return refuse('replaces: the number of a decision.')

  return kept({ do: 'decide', what: what.text, why: why.text, for: whom.names, ...(old === undefined ? {} : { replaces: old.n }), ...(said.text === '' ? {} : { said: said.text }) }, ctx)
}

// ---------------------------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------------------------

/** The module whose MODULE.md a `read` asks for: its text has to be handed in with `CallCtx.docs`. */
export function moduleAsked(read: unknown): string | undefined {
  return /^module ([a-z][a-z0-9-]{1,23})(?: from line \d+)?$/.exec(wordOf(read).toLowerCase().replace(/\s+/g, ' '))?.[1]
}

/** Whether it is a member of this submanager's module: it reads that one's notes as it reads its code and its `SERVICE.md`. */
function isLed(crew: Crew, by: string, seat: string): boolean {
  return isSub(crew, by) && seat !== by && crew.members.some(member => member.name === seat) && leadOf(crew, seat) === by
}

/** Whether a seat may open a note: what it is given, its own, a submanager its members', and what waits for its yes. The manager and the boss open every one. */
function opens(all: Standing, ctx: CallCtx, note: Note): boolean {
  if (ctx.seat === MANAGER || ctx.seat === BOSS) return true
  if (note.what === 'own') return note.seat === ctx.seat || isLed(ctx.crew, ctx.seat, note.seat) || all.proposals.some(one => one.ref === refOf(note) && one.judge === ctx.seat)

  return isGiven(ctx.crew, ctx.ledger, ctx.seat, keptOf(note)) || (note.what === 'shared' && note.from.seat === ctx.seat)
}

function wholeNote(all: Standing, ctx: CallCtx, note: Note): string {
  const holds = holding(all.memory, note.what, note.seat).some(one => one.n === note.n)
  const row = (word: string, value: string): string[] => (value === '' ? [] : [setIn(`${word.padEnd(COLUMN)}${value}`)])
  const at = ctx.offsetMin === undefined ? `${new Date(note.from.at).toISOString().slice(0, 16).replace('T', ' ')} UTC` : dayMonth(note.from.at, ctx.offsetMin(note.from.at))
  const whom = note.what === 'shared' ? whomText(note.for) : namesText(note.for)

  return [
    `${refOf(note)}: ${note.says}`,
    ...row('why', note.why),
    ...row('where', `${note.where}${isOld(all, note) ? ' (its file changed since)' : ''}`),
    ...row('for', whom),
    ...row('said', note.said === '' ? '' : `${quoted(note.said)} (the boss)`),
    ...row('from', [note.from.n === undefined ? note.from.seat : `${note.from.seat} ${note.from.n}`, note.from.work, at, note.from.commit].filter(text => text !== '').join(PART)),
    ...row('replaces', note.replaces === undefined ? '' : String(note.replaces)),
    ...(holds ? [] : [setIn(whyNot(all.memory, note))]),
    ...(holds && note.what === 'shared' && all.doubts.has(note.n) ? [setIn(`In doubt: ${note.from.seat} says something else by now.`)] : []),
  ].join('\n')
}

/** A page of a list, or the word for an empty one. */
function pageOf(all: Standing, notes: readonly Note[], word: string, before: number, none: string, whom = false): string {
  const rest = notes.filter(note => note.n < before)

  return rest.length === 0 ? (notes.length === 0 ? none : `Nothing older than ${before}.`) : linesOf(all, rest, word, true, whom).join('\n')
}

function modulePage(name: string, text: string | undefined, from: number): string {
  const lines = safeLines(text ?? '').trimEnd().split('\n')
  const shown = lines.slice(from - 1, from - 1 + LIST_LINES)
  const next = from + LIST_LINES

  if ((text ?? '').trim() === '') return `${name} has no MODULE.md yet.`
  if (shown.length === 0) return `MODULE.md of ${name} has ${lines.length} lines.`

  return [...shown.map(setIn), ...(next > lines.length ? [] : [`… ${lines.length - next + 1} more lines: note(read="module ${name} from line ${next}")`])].join('\n')
}

/** What `read` answers: one note whole, a list a hundred lines at a time, or a module's text. */
export function readText(read: string, ctx: CallCtx): string {
  const { crew, memory, seat, ledger } = ctx

  if (memory.broken !== undefined) return UNREADABLE

  const all = standing(crew, memory)
  const manager = seat === MANAGER || seat === BOSS
  const word = read.trim().toLowerCase().replace(/\s+/g, ' ')
  const [, name = word, limit] = /^(.+?) older than #?(\d{1,9})$/.exec(word) ?? []
  const before = limit === undefined ? Infinity : Number(limit)
  const module = moduleAsked(word)
  const given = manager ? { shared: all.shared, decisions: all.decisions } : givenTo(all, ledger, seat)

  if (module !== undefined) {
    if (!isSub(crew, module) && own(crew.modules ?? {}, module) === undefined) return `There is no module ${module}. ${subsOf(crew).length === 0 ? 'The team has none.' : `The modules: ${subsOf(crew).join(', ')}.`}`

    return modulePage(module, own(ctx.docs ?? {}, module), Math.max(1, Number(/ from line (\d+)$/.exec(word)?.[1] ?? '1')))
  }

  if (name === 'notes' && !manager) return pageOf(all, all.own.get(seat) ?? [], 'notes', before, 'You have no notes.')
  if (name === 'shared' || (name === 'notes' && manager)) return pageOf(all, given.shared, 'shared', before, manager ? 'There are no shared notes.' : 'No shared note reaches you.')
  if (name === 'decisions' || name === 'decision') return pageOf(all, given.decisions, 'decisions', before, manager ? 'There are no decisions.' : 'No decision reaches you.', manager)

  const ref = readRef(name, { what: manager ? 'shared' : 'own', seat: manager ? '' : seat })

  if (ref !== undefined && limit === undefined) {
    const note = booked(memory, ref.what, ref.seat).find(one => one.n === ref.n)

    if (ref.what === 'own' && ref.seat !== seat && !manager && !isLed(crew, seat, ref.seat) && (note === undefined || !opens(all, ctx, note))) return `${refOf(ref)} is a note of ${ref.seat} and not shared with you. Ask ${ref.seat}.`
    if (note === undefined) return whyNot(memory, ref)
    if (opens(all, ctx, note)) return wholeNote(all, ctx, note)

    const keeper = keeperOf(crew, keptOf(note))

    return `${refOf(ref)} is ${ref.what === 'shared' ? `in the list of ${note.for[0] ?? ALL}` : `about ${note.for.join(', ')}`}. ${keeper === MANAGER ? 'If you need it, escalate' : `Ask ${keeper}`}.`
  }

  // A list by its name: everybody's, a module's, or a member's own notes. Whoever is not given it opens nothing of it.
  const book = name.replace(/^member /, '')

  if (manager || book === seat || name === ALL || name === leadOf(crew, seat) || isLed(crew, seat, book)) {
    const lists = given.shared.filter(note => note.for[0] === book)

    if (name === ALL) return pageOf(all, lists, ALL, before, 'There are no shared notes for everybody.')
    if (book === name && (isSub(crew, book) || own(crew.modules ?? {}, book) !== undefined)) {
      const kept = given.decisions.filter(note => note.for.includes(book))
      const mine = manager || book === seat ? (all.own.get(book) ?? []) : []

      if (limit !== undefined) return pageOf(all, lists, book, before, 'no notes')

      return [...linesOf(all, lists, book, true), ...linesOf(all, kept, 'decisions', true), ...linesOf(all, mine, book === seat ? 'notes' : `member ${book}`, true)].join('\n') || `${book} has no notes and no decisions.`
    }
    if (findMember(crew, book) !== undefined) return pageOf(all, all.own.get(book) ?? [], book === seat ? 'notes' : name, before, `${book} has no notes.`)
  }

  return `read: a number, "shared 6", "decision 3", notes, shared, decisions, or "module <name>"${manager ? ', a member with its number ("orders 14"), or a name alone' : isSub(crew, seat) ? ', a member of yours with its number, or its name alone' : ''}.`
}

// ---------------------------------------------------------------------------------------------------------------
// The tools
// ---------------------------------------------------------------------------------------------------------------

const KEEP = 'Keep one fact that the code does not show and that your next conversation needs: a reason, a quirk of a service or a machine, what went wrong and why. Not what a search in the code finds, not what you did, no keys and no passwords. English.'
const AGAIN = 'A note whose file changed: look at the file, then write the note again with replaces, or drop it.'
const SIZES = `One thing in a call. Max chars: says ${MAX_SAYS}, why ${MAX_WHY}, where ${MAX_WHERE}.`

function names(description: string): Record<string, unknown> {
  return { type: 'array', items: { type: 'string' }, description }
}

function noteFields(): Record<string, unknown> {
  return {
    says: { type: 'string', description: 'The fact, in one sentence.' },
    why: { type: 'string', description: 'The reason, and how you know it.' },
    where: { type: 'string', description: 'The file, and the function in it: src/pricing.ts · roundLine' },
  }
}

/** The tool `note` of a member. It has to say by itself when to use it: a conversation that already runs never reads new rules. */
export const MEMBER_NOTE: ToolSpec = {
  name: 'note',
  description: `${KEEP} You are given these lines again when your context is new. ${AGAIN} ${SIZES}`,
  inputSchema: {
    type: 'object',
    properties: {
      ...noteFields(),
      for: names('Who must know it too: names of members or submanagers (a whole module), or all when it holds for every service. It is proposed to whoever keeps their list.'),
      replaces: { type: 'string', description: 'The number of your note that this one corrects.' },
      read: { type: 'string', description: '14, shared 6 or decision 3: the whole of it. notes, shared, decisions: that list. module <name>: what a module does.' },
      drop: { type: 'string', description: 'The number of your note that is no longer true.' },
    },
  },
}

/** The tool `note` of the manager and of a submanager. */
export const LEAD_NOTE: ToolSpec = {
  name: 'note',
  description: `${KEEP} The manager writes a shared note; a submanager a note of its own or, with for, one for its module. Answer what members propose: accept, or refuse with why. A note that others outside a module need is for all. ${AGAIN} ${SIZES}`,
  inputSchema: {
    type: 'object',
    properties: {
      ...noteFields(),
      for: names('Who must know it: names of members or submanagers (a whole module), or all.'),
      replaces: { type: 'string', description: 'The note this one takes the place of: shared 6, or the number of your own.' },
      read: { type: 'string', description: 'shared 6, decision 3, payments 9: the whole of it. notes, shared, decisions: that list. module <name>: what a module does.' },
      accept: { type: 'string', description: 'A proposal, by its member and number: payments 9.' },
      refuse: { type: 'string', description: 'The same; its member is told why.' },
      drop: { type: 'string', description: 'What no longer holds: shared 6, decision 3, or the number of your own note.' },
      said: { type: 'string', description: 'drop of a decision of the boss: their own words.' },
    },
  },
}

/** The tool `decide` of the manager and of a submanager. */
export const DECIDE: ToolSpec = {
  name: 'decide',
  description: `Keep one decision that must still hold after this conversation: what holds, why, and whom it concerns. When the boss decided it, give their own words as said, as they typed them. Not a plan, not a task, not something you only talked about. Max chars: what ${MAX_SAYS}, why ${MAX_WHY}, said ${MAX_SAID}.`,
  inputSchema: {
    type: 'object',
    properties: {
      what: { type: 'string', description: 'What holds from now on, in one sentence.' },
      why: { type: 'string' },
      for: names('Whom it concerns: members, submanagers (a whole module), or all.'),
      replaces: { type: 'string', description: 'The number of the decision it takes the place of.' },
      said: { type: 'string', description: 'The words of the boss it rests on, three at least. Leave it out when the decision is yours.' },
    },
    required: ['what'],
  },
}

// ---------------------------------------------------------------------------------------------------------------
// The pane
// ---------------------------------------------------------------------------------------------------------------

/** The two books that are no member's. */
export const SHARED_BOOK = '*shared'
export const DECISIONS_BOOK = '*decisions'

/** The clock and the calendar of the machine: `now`, and the minutes east of UTC at a moment. */
export type Clock = { now: number; offsetMin: (ts: number) => number }

/** `17:31` for a time of today, else `26 Dec`. */
export function whenText(at: number, { now, offsetMin }: Clock): string {
  const day = localDay(at, offsetMin(at))

  return day === '' ? '' : day === localDay(now, offsetMin(now)) ? clock(at, offsetMin(at)) : dayMonth(at, offsetMin(at)).replace(/ \d\d:\d\d$/, '')
}

function rowOf(all: Standing, note: Note, at: Clock, more: Partial<NoteRow>): NoteRow {
  const old = note.replaces === undefined ? undefined : booked(all.memory, note.what, note.seat).find(one => one.n === note.replaces)

  return {
    ref: String(note.n),
    says: note.says,
    why: note.why,
    said: note.said === '' ? '' : `“${note.said}”`,
    where: note.where,
    whom: note.what === 'shared' ? whomText(note.for) : namesText(note.for),
    from: note.from.seat,
    work: note.from.work,
    when: whenText(note.from.at, at),
    commit: note.from.commit,
    replaces: old === undefined ? '' : `${old.n} · ${old.says}`,
    old: isOld(all, note),
    state: '',
    ...more,
  }
}

function proposedRow(all: Standing, one: Proposal, at: Clock): NoteRow {
  const { note, of } = one
  const says = one.what === 'drop' && of !== undefined ? { says: `Take out ${of.n}: ${of.says}`, why: `${note.seat} dropped the note it was made from.`, where: of.where, old: false } : {}

  return rowOf(all, note, at, { ref: one.ref, whom: whomText(one.for), replaces: of === undefined || one.what === 'drop' ? '' : `${of.n} · ${of.says}`, state: 'proposed', ...says })
}

/** The rows of a list of shared notes, or of decisions, that one seat keeps. */
function keptRows(all: Standing, what: 'shared' | 'decision', keeper: string, at: Clock): NoteRow[] {
  const notes = (what === 'shared' ? all.shared : all.decisions).filter(note => keeperOf(all.crew, keptOf(note)) === keeper)

  if (what === 'shared') return [...all.proposals.filter(one => one.judge === keeper).map(one => proposedRow(all, one, at)), ...notes.map(note => rowOf(all, note, at, { state: all.doubts.has(note.n) ? 'doubt' : '' }))]

  return notes.map(note => rowOf(all, note, at, { state: isBoss(note) ? 'yours' : note.from.seat === MANAGER ? 'manager' : 'submanager', from: isBoss(note) || note.from.seat === MANAGER ? '' : note.from.seat }))
}

function memberRows(all: Standing, seat: string, at: Clock): NoteRow[] {
  return (all.own.get(seat) ?? []).map(note => {
    const ref = refOf(note)

    return rowOf(all, note, at, { state: all.proposals.some(one => one.ref === ref) ? 'proposed' : all.copies.has(ref) ? 'shared' : '' })
  })
}

function rowsOf(all: Standing, book: string, at: Clock): NoteRow[] {
  if (book === SHARED_BOOK) return keptRows(all, 'shared', MANAGER, at)
  if (book === DECISIONS_BOOK) return keptRows(all, 'decision', MANAGER, at)
  if (!isSub(all.crew, book)) return memberRows(all, book, at)

  // What a submanager wrote for itself has a row of numbers of its own: it is named whole beside those of its module.
  const mine = memberRows(all, book, at).filter(row => row.state !== 'shared').map(row => ({ ...row, ref: refOf({ what: 'own', seat: book, n: Number(row.ref) }) }))
  const notes = keptRows(all, 'shared', book, at)

  return [
    ...[...notes, ...mine.filter(row => !notes.some(one => one.ref === row.ref))].map(row => ({ ...row, part: 'Notes' as const })),
    ...keptRows(all, 'decision', book, at).map(row => ({ ...row, part: 'Decisions' as const })),
  ]
}

/** The notes of one book as the pane draws them: what waits for a yes first, then newest first. `book`: `*shared`, `*decisions`, or a seat. */
export function noteRows(crew: Crew, memory: Memory, book: string, at: Clock): NoteRow[] {
  return memory.broken !== undefined ? [] : rowsOf(standing(crew, memory), book, at)
}

/** The books in the order of the list. A proposal is counted once, in the book of whoever answers it. */
export function bookRows(crew: Crew, memory: Memory): BookRow[] {
  if (memory.broken !== undefined) return []

  const all = standing(crew, memory)
  const at: Clock = { now: 0, offsetMin: () => 0 }
  const people = crew.members.map(member => member.name).filter(name => !isSub(crew, name))

  return [SHARED_BOOK, DECISIONS_BOOK, ...subsOf(crew), ...people].map(book => {
    const rows = rowsOf(all, book, at)
    const mine = people.includes(book)
    const kept = mine ? rows : rows.filter(row => row.state !== 'proposed')
    const lead = mine ? leadOf(crew, book) : MANAGER

    return { book, lead: lead === MANAGER ? '' : lead, module: isSub(crew, book), count: kept.length, old: kept.filter(row => row.old).length, proposed: rows.length - kept.length }
  })
}

/** How a note is told from the others of its book, and named in the pane: a submanager's book holds two rows of numbers. */
export function noteId(row: Pick<NoteRow, 'part' | 'ref'>): string {
  return row.part === undefined ? row.ref : `${row.part === 'Notes' ? 's' : 'd'}${row.ref}`
}

/** What a row of a book means, as the office names it: `*shared` and `6` are `shared 6`, `billing` and `d3` are `decision 3`, `orders` and `14` are `orders 14`. */
export function refIn(book: string, id: string): Ref | undefined {
  // Only the book of a submanager puts a letter in front; in the common ones a member's name may begin with it.
  const [, part = '', name = ''] = (book.startsWith('*') ? /^()(.+)$/ : /^([sd]?)(.+)$/).exec(id) ?? []

  if (/^(?:member )?[a-z][a-z0-9-]* \d+$/.test(name)) return name
  if (!/^\d+$/.test(name)) return undefined
  if (book === SHARED_BOOK || part === 's') return `shared ${name}`
  if (book === DECISIONS_BOOK || part === 'd') return `decision ${name}`

  return refOf({ what: 'own', seat: book, n: Number(name) })
}

/** The newest of all books, newest first. A member's note that is shared stands there once, as the shared one; a proposal once, as its member's. */
export function latestRows(crew: Crew, memory: Memory, at: Clock): LatestRow[] {
  if (memory.broken !== undefined) return []

  const all = standing(crew, memory)
  const seats = crew.members.map(member => member.name)
  const placed = (note: Note): { book: string; note: Note } => {
    const keeper = keeperOf(crew, keptOf(note))

    return { book: keeper === MANAGER ? (note.what === 'shared' ? SHARED_BOOK : DECISIONS_BOOK) : keeper, note }
  }

  return [...all.decisions.map(placed), ...all.shared.map(placed), ...seats.flatMap(seat => (all.own.get(seat) ?? []).filter(note => !all.copies.has(refOf(note))).map(note => ({ book: seat, note })))]
    .sort((a, b) => b.note.from.at - a.note.from.at)
    .slice(0, LATEST)
    .map(({ book, note }) => ({
      book,
      ref: noteId({ ref: isSub(crew, book) && note.what === 'own' ? refOf(note) : String(note.n), ...(isSub(crew, book) ? { part: note.what === 'decision' ? ('Decisions' as const) : ('Notes' as const) } : {}) }),
      says: note.says,
      when: whenText(note.from.at, at),
      proposed: note.what === 'own' && all.proposals.some(one => one.ref === refOf(note)),
    }))
}

// ---------------------------------------------------------------------------------------------------------------
// The command
// ---------------------------------------------------------------------------------------------------------------

const STATES: Record<NoteRow['state'], string> = { '': '', proposed: 'proposed', shared: 'shared', doubt: 'in doubt', yours: 'yours', manager: 'manager', submanager: '' }

/** `/crew notes`: the books with how much each holds; with a name the notes of that book; with `shared` or `decisions` all there are, those of the modules too, with whom each is for. */
export function notesAnswer(crew: CrewFile, memory: Memory, what: string, at: Clock): string {
  if (memory.broken !== undefined) return broken(memory)

  const book = what === 'shared' ? SHARED_BOOK : what === 'decisions' || what === 'decision' ? DECISIONS_BOOK : what.replace(/^member /, '')

  if (what === '') return bookRows(crew, memory).map(row => [`${bookWord(row.book)}  ${row.count}`, row.proposed === 0 ? '' : `${row.proposed} proposed`, row.old === 0 ? '' : `${row.old} may be old`].filter(text => text !== '').join(PART)).join('\n')
  if (!book.startsWith('*') && findMember(crew, book) === undefined) return `no member named ${quoted(clip(safeLine(book), 40))}`

  const all = book.startsWith('*')
  const rows = all ? allRows(crew, memory, book === DECISIONS_BOOK ? 'Decisions' : 'Notes', at) : noteRows(crew, memory, book, at)

  if (rows.length === 0) return book === DECISIONS_BOOK ? 'no decisions' : book === SHARED_BOOK ? 'no shared notes' : 'no notes'

  return rows
    .map(row => [`${all || row.part === undefined || row.ref.includes(' ') ? row.ref : `${row.part === 'Notes' ? 'shared' : 'decision'} ${row.ref}`}  ${row.says}`, row.when, STATES[row.state], row.old ? 'may be old' : '', all && row.whom !== '' && row.whom !== 'everybody' ? `for ${row.whom}` : ''].filter(text => text !== '').join(PART))
    .join('\n')
}

// Those the manager keeps and those of each module, in one row of numbers: what waits for a yes first, then newest first.
// Whoever types `decisions` right after one was made for a module looks for it here. A submanager's own notes are no shared ones.
function allRows(crew: Crew, memory: Memory, part: 'Notes' | 'Decisions', at: Clock): NoteRow[] {
  const kept = [...noteRows(crew, memory, part === 'Notes' ? SHARED_BOOK : DECISIONS_BOOK, at), ...subsOf(crew).flatMap(sub => noteRows(crew, memory, sub, at).filter(row => row.part === part && (row.state === 'proposed' || !row.ref.includes(' '))))]
  const waits = kept.filter(row => row.state === 'proposed')

  return [...waits, ...kept.filter(row => row.state !== 'proposed').sort((a, b) => Number(b.ref) - Number(a.ref))]
}

function bookWord(book: string): string {
  return book === SHARED_BOOK ? 'shared' : book === DECISIONS_BOOK ? 'decisions' : book
}
