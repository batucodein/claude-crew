// `.crew/sync.json`: what the office that holds the folder knows about fetching and about how far each seat is behind,
// written down so that a session which only looks (a member's own window, a second office) can draw it with no
// process. Pure: the file's text in, its content out, and back. Reading and writing the file is src/io/refs.ts.
//
// The file is the office's alone to write. No build of Crew before this one writes it, so none can drop a field of it.
// It is still read as a stranger's text: every field is taken only when it has the shape it must have, and one that
// has not is left out (a seat's number is then not shown, which is the safe reading). What a later build keeps here
// beside these fields (`rest`) is carried through a read and a write unread, so that this build does not drop it.

import { coreAnswersOf, coreMarksOf } from './coresync'
import type { CoreAnswers, CoreMarks } from './coresync'
import { FETCH_ENDS } from './fetch'
import type { FetchEnd, Follows } from './fetch'
import { safeLine } from './harness'
import { isAbs } from './paths'
import { isCommit, refName, sourceFrom } from './refs'
import type { RefSource } from './refs'
import { parseJson } from './text'

/** How the last fetch of a base ended: the reason, when, and the line the owner read (none for `ok` and `raced`). */
export type SyncLast = { end: FetchEnd['end']; at: number; line?: string }

/** One base of one repository: what it follows (as last asked), when the office last fetched it with success, how its last fetch ended. */
export type SyncBase = { source: string; base: string; follows?: Follows; fetchedAt?: number; last?: SyncLast }

/**
 * One seat. `target`: what it is compared with (the ref, its name for the screen, whether that is the local base) and
 * the commit that ref stood on. `commit`: the commit of the seat's folder the number was counted for. `behind`: the
 * number. `from`: what each of the two commits was read from. `shallow`: the repository is a shallow clone. A number
 * is there only together with both commits and both sources.
 *
 * For a sync of the seat's core (src/core/coresync.ts): `marks` is a copy of what the books hold of the seat's marks
 * (a build that does not know them drops them from the books and carries this file's fields along, so a seat with
 * none in the books takes these). `core`: what the last look at the seat's core found, with the commits it was asked
 * for; a session that only looks draws it only while it reads those same commits.
 */
export type SyncSeat = {
  target?: { ref: string; short: string; local: boolean; commit: string }
  commit?: string
  behind?: number
  from?: { folder: RefSource; target: RefSource }
  shallow?: boolean
  marks?: CoreMarks
  core?: CoreAnswers
  /** Fields this build does not know, as they were read. */
  rest?: Record<string, unknown>
}

/** The whole file. `fetch`: the switch of `/crew fetch off` and `/crew fetch on`; a file without it means on. */
export type SyncFile = { v: 1; fetch: boolean; bases: SyncBase[]; seats: Record<string, SyncSeat>; rest?: Record<string, unknown> }

/** The file as it is before anything was written: fetching on, nothing known. */
export function emptySync(): SyncFile {
  return { v: 1, fetch: true, bases: [], seats: {} }
}

/** The most bases and seats that are read: far more than a team has. */
const MAX_ROWS = 200
const PATH_CHARS = 1024
const NAME_CHARS = 512
const LINE_CHARS = 400
/** The most unknown fields of one object that are carried, and the longest one as JSON text. */
const REST_FIELDS = 16
const REST_CHARS = 4096

type Raw = Record<string, unknown>

function raw(value: unknown): Raw | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : undefined
}

function line(value: unknown, max: number): string | undefined {
  return typeof value === 'string' && value !== '' && value.length <= max && safeLine(value) === value ? value : undefined
}

function time(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

// The fields of `from` that `known` does not name, within the bounds. `__proto__` is never carried.
function restOf(from: Raw, known: readonly string[]): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {}
  let count = 0

  for (const [name, value] of Object.entries(from)) {
    if (known.includes(name) || name === '__proto__' || name.length > NAME_CHARS || value === undefined) continue
    if (count >= REST_FIELDS || (JSON.stringify(value) ?? '').length > REST_CHARS) continue

    out[name] = value
    count++
  }

  return count === 0 ? undefined : out
}

function followsFrom(value: unknown): Follows | undefined {
  const from = raw(value)

  if (from === undefined) return undefined

  const upstream = typeof from.upstream === 'string' ? refName(from.upstream) : undefined
  const short = line(from.short, NAME_CHARS)
  const remote = line(from.remote, NAME_CHARS)
  const remoteRef = typeof from.remoteRef === 'string' ? refName(from.remoteRef) : undefined
  const word = (text: string): boolean => !/\s/.test(text) && !text.startsWith('-')

  if (from.kind === 'none' || from.kind === 'missing') return { kind: from.kind }
  if (from.kind === 'local' && upstream !== undefined && upstream.startsWith('refs/heads/') && short !== undefined) return { kind: 'local', upstream, short }

  if (from.kind === 'remote' && upstream !== undefined && upstream.startsWith('refs/remotes/') && short !== undefined && remote !== undefined && word(remote) && remote !== '.' && remoteRef !== undefined) {
    return { kind: 'remote', upstream, remote, remoteRef, short }
  }

  return undefined
}

function lastFrom(value: unknown): SyncLast | undefined {
  const from = raw(value)
  const end = from === undefined ? undefined : FETCH_ENDS.find(one => one === from.end)
  const at = time(from?.at)
  const text = line(from?.line, LINE_CHARS)

  return end === undefined || at === undefined ? undefined : { end, at, ...(text === undefined ? {} : { line: text }) }
}

function baseFrom(value: unknown): SyncBase | undefined {
  const from = raw(value)
  const source = line(from?.source, PATH_CHARS)
  const base = line(from?.base, NAME_CHARS)

  if (from === undefined || source === undefined || !isAbs(source) || base === undefined) return undefined

  const follows = followsFrom(from.follows)
  const fetchedAt = time(from.fetchedAt)
  const last = lastFrom(from.last)

  return { source, base, ...(follows === undefined ? {} : { follows }), ...(fetchedAt === undefined ? {} : { fetchedAt }), ...(last === undefined ? {} : { last }) }
}

const SEAT_FIELDS = ['target', 'commit', 'behind', 'from', 'shallow', 'marks', 'core'] as const

function seatFrom(value: unknown): SyncSeat | undefined {
  const from = raw(value)

  if (from === undefined) return undefined

  const seat: SyncSeat = {}
  const target = raw(from.target)
  const ref = typeof target?.ref === 'string' ? refName(target.ref) : undefined
  const short = line(target?.short, NAME_CHARS)
  const sources = raw(from.from)
  const folder = sourceFrom(sources?.folder)
  const aim = sourceFrom(sources?.target)
  const rest = restOf(from, SEAT_FIELDS)

  if (ref !== undefined && short !== undefined && typeof target?.local === 'boolean' && typeof target.commit === 'string' && isCommit(target.commit)) {
    seat.target = { ref, short, local: target.local, commit: target.commit }
  }

  if (typeof from.commit === 'string' && isCommit(from.commit)) seat.commit = from.commit
  if (folder !== undefined && aim !== undefined) seat.from = { folder, target: aim }
  // A number without the two commits and what they were read from says nothing a reader could check.
  if (typeof from.behind === 'number' && Number.isInteger(from.behind) && from.behind >= 0 && seat.target !== undefined && seat.commit !== undefined && seat.from !== undefined) seat.behind = from.behind
  if (from.shallow === true) seat.shallow = true

  const marks = coreMarksOf(from.marks)
  const core = coreAnswersOf(from.core)

  if (marks !== undefined) seat.marks = marks
  if (core !== undefined) seat.core = core
  if (rest !== undefined) seat.rest = rest

  return seat
}

const FILE_FIELDS = ['v', 'fetch', 'bases', 'seats'] as const

/**
 * The file's content out of its text. Undefined when the text is no JSON object at all (a file caught half-written, a
 * file that somebody broke): the caller then knows nothing, the switch included. Inside an object, whatever has not
 * its shape is left out; fetching counts as on unless the file says `"fetch": false`.
 */
export function parseSync(text: string | undefined): SyncFile | undefined {
  const from = raw(parseJson<unknown>(text))

  if (from === undefined) return undefined

  const file = emptySync()
  const seats = raw(from.seats) ?? {}
  const rest = restOf(from, FILE_FIELDS)
  const seen = new Set<string>()

  file.fetch = from.fetch !== false

  for (const one of Array.isArray(from.bases) ? from.bases.slice(0, MAX_ROWS) : []) {
    const base = baseFrom(one)
    const id = base === undefined ? '' : `${base.source}\n${base.base}`

    if (base === undefined || seen.has(id)) continue

    seen.add(id)
    file.bases.push(base)
  }

  for (const [name, value] of Object.entries(seats).slice(0, MAX_ROWS)) {
    const seat = name === '__proto__' || line(name, NAME_CHARS) === undefined ? undefined : seatFrom(value)

    if (seat !== undefined) file.seats[name] = seat
  }

  if (rest !== undefined) file.rest = rest

  return file
}

function order(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/**
 * The file's text: one JSON object and a line feed, the same text for the same content (bases by repository and
 * name, seats by name, every field in one fixed order), so that "did it change" is a comparison of two texts.
 */
export function syncText(file: SyncFile): string {
  const bases = [...file.bases]
    .sort((a, b) => order(a.source, b.source) || order(a.base, b.base))
    .map(base => ({ source: base.source, base: base.base, ...(base.follows === undefined ? {} : { follows: followsOut(base.follows) }), ...(base.fetchedAt === undefined ? {} : { fetchedAt: base.fetchedAt }), ...(base.last === undefined ? {} : { last: { end: base.last.end, at: base.last.at, ...(base.last.line === undefined ? {} : { line: base.last.line }) } }) }))
  const seats: Record<string, unknown> = {}

  for (const name of Object.keys(file.seats).sort(order)) {
    const seat = file.seats[name]

    if (seat === undefined) continue

    seats[name] = {
      ...(seat.rest ?? {}),
      ...(seat.target === undefined ? {} : { target: { ref: seat.target.ref, short: seat.target.short, local: seat.target.local, commit: seat.target.commit } }),
      ...(seat.commit === undefined ? {} : { commit: seat.commit }),
      ...(seat.behind === undefined ? {} : { behind: seat.behind }),
      ...(seat.from === undefined ? {} : { from: { folder: sourceOut(seat.from.folder), target: sourceOut(seat.from.target) } }),
      ...(seat.shallow === true ? { shallow: true } : {}),
      ...(seat.marks === undefined ? {} : { marks: marksOut(seat.marks) }),
      ...(seat.core === undefined ? {} : { core: answersOut(seat.core) }),
    }
  }

  return JSON.stringify({ ...(file.rest ?? {}), v: 1, fetch: file.fetch, bases, seats }) + '\n'
}

/** The marks in one fixed order of fields. */
export function marksOut(marks: CoreMarks): CoreMarks {
  const unnamed = Object.fromEntries(Object.entries(marks.unnamed ?? {}).sort(([a], [b]) => order(a, b)))

  return {
    ...(marks.synced === undefined ? {} : { synced: marks.synced }),
    seen: [...marks.seen],
    ...(Object.keys(unnamed).length === 0 ? {} : { unnamed }),
    ...(marks.cut === undefined ? {} : { cut: { branch: marks.cut.branch, base: marks.cut.base } }),
    ...(marks.hired === true ? { hired: true as const } : {}),
  }
}

function answersOut(core: CoreAnswers): CoreAnswers {
  return {
    target: core.target,
    folder: core.folder,
    ...(core.base === undefined ? {} : { base: core.base }),
    marks: core.marks,
    ...(core.busy === true ? { busy: true } : {}),
    at: core.at,
    ...(core.count === undefined ? {} : { count: core.count }),
    ...(core.none === true ? { none: true } : {}),
    ...(core.file === undefined ? {} : { file: core.file }),
    ...(core.pair === undefined ? {} : { pair: [core.pair[0], core.pair[1]] }),
    ...(core.failed === undefined ? {} : { failed: core.failed }),
    ...(core.unnamed === true ? { unnamed: true } : {}),
  }
}

function followsOut(follows: Follows): Follows {
  if (follows.kind === 'remote') return { kind: 'remote', upstream: follows.upstream, remote: follows.remote, remoteRef: follows.remoteRef, short: follows.short }
  if (follows.kind === 'local') return { kind: 'local', upstream: follows.upstream, short: follows.short }

  return { kind: follows.kind }
}

function sourceOut(source: RefSource): RefSource {
  if (source.from === 'head') return { from: 'head', text: source.text }
  if (source.from === 'file') return { from: 'file', ref: source.ref, text: source.text }
  if (source.from === 'packed') return { from: 'packed', ref: source.ref, size: source.size, mtimeMs: source.mtimeMs }

  return { from: 'tables', text: source.text }
}

/** The base's row of a file, by the repository's folder and the base's name as they are written. */
export function syncBase(file: SyncFile, source: string, base: string): SyncBase | undefined {
  return file.bases.find(one => one.source === source && one.base === base)
}
