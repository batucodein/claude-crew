// The files of the crew's memory (PROTOCOL 22), all below `<office>/.crew/notes`: a folder for each seat, written by that
// seat's own process alone; the shared notes, the decisions and the state, written by the office alone. A note is a file
// that is created once and never written again. What follows from the files is src/core/notes.ts.
//
// Every read here tells "nothing is there" from "it cannot be read". Whoever took the second for the first would hand out
// what was dropped, or give a number a second time.

import { isSub, membersOf } from '../core/circles'
import { findMember, seatShaped } from '../core/config'
import { bookRows, checkDecide, checkKeep, checkNote, differing, emptyMarks, emptyMemory, emptyState, keptAnswer, lastNumber, latestRows, learnedCrew, looked, marksDue, moduleAsked, noteRows, notesDelivery, notesDigest, noteText, oldOf, placesIn, readDropped, readGiven, readMarks, readNote, readState, unanswered, whenText, withAsked, withIds, withPlan } from '../core/notes'
import type { CallCtx, Clock, Delivered, From, GitMarks, Given, KeepRequest, Memory, Note, NoteDraft, NotesState, What } from '../core/notes'
import { basename, dirname, isUnder, join, key, norm, resolve, safeName, sepOf } from '../core/paths'
import { localDay, uuid } from '../core/text'
import { MANAGER } from '../core/types'
import type { CrewFile, DirEntry, HostFile, Ledger, Member, OpenBook, Sys } from '../core/types'
import type { MemoryRows } from '../core/view'
import { idsInHead, idsOnDisk, spelled } from './git'
import { loadCards, locked, readJson, readServiceDoc, serviceDocPath } from './office'

/** A file is not read above this size, in bytes: a note at every limit is a tenth of it. */
const MAX_NOTE = 40_000
/** A file that is still being written is read again: how often, and how long after. */
const RETRIES = 3
const RETRY_MS = 50
/** How often a free number is looked for: each try but the last found that another process had taken it. */
const TRIES = 100

const NOTE_FILE = /^([1-9]\d{0,8})\.md$/
/** Everything a seat's process ever writes into its folder. */
const OWN_FILE = /^(?:[1-9]\d{0,8}\.md|(?:gone|given)\.json(?:\.[0-9a-f-]+\.tmp)?)$/

function reason(error: unknown): string {
  const path = pathIn(error)

  return path !== undefined ? `${path} cannot be read` : error instanceof Error ? error.message : String(error)
}

// A seat's name is one part of a path, whatever a file or a model says it is.
function part(name: string): string {
  return seatShaped(name) ? name : safeName(name)
}

/** Where everything lies. No seat's name begins with `_`. */
export function notesPaths(office: string): {
  dir: string
  book: (what: What, seat: string) => string
  dropped: (seat: string) => string
  given: (seat: string) => string
  state: string
  stateBak: string
  marks: string
} {
  const dir = join(office, '.crew', 'notes')

  return {
    dir,
    book: (what, seat) => join(dir, what === 'shared' ? '_shared' : what === 'decision' ? '_decisions' : part(seat)),
    dropped: seat => join(dir, part(seat), 'gone.json'),
    given: seat => join(dir, part(seat), 'given.json'),
    state: join(dir, 'state.json'),
    stateBak: join(dir, 'state.bak.json'),
    marks: join(dir, 'git.json'),
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------------------------

/**
 * What a look found. Handed back at the next one it saves the reading: a file that has the size and the time it had is not
 * read again. `given`: what each seat's own process gave its conversation.
 */
export type NotesLook = {
  memory: Memory
  marks: GitMarks
  given: Record<string, Given>
  notes: Record<string, { stamp: string; note?: Note }>
  small: Record<string, { stamp: string; value: unknown }>
}

/** What a read throws for something that is there and cannot be read: its path. */
type Unreadable = { unreadable: string }

function pathIn(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && typeof (error as Partial<Unreadable>).unreadable === 'string' ? (error as Unreadable).unreadable : undefined
}

function unreadable(path: string): never {
  throw { unreadable: path } satisfies Unreadable
}

function stampOf(entry: DirEntry): string {
  return `${entry.size}:${entry.mtimeMs}`
}

async function folderOf(sys: Sys, path: string): Promise<DirEntry[]> {
  const entries = await sys.look(path)

  return entries ?? unreadable(path)
}

/** The folder of all notes at its real place: through a link that was planted there, somebody else's files would come into a prompt. */
async function rootOf(sys: Sys, office: string): Promise<DirEntry[]> {
  const { dir } = notesPaths(office)
  const real = await sys.real(dir)

  if (real !== undefined) {
    const home = (await sys.real(office))?.path ?? office

    if (real.kind !== 'dir' || key(real.path) !== key(notesPaths(home).dir)) unreadable(dir)
  }

  return folderOf(sys, dir)
}

type Shape<T> = (value: unknown) => T | undefined

/** Reads the files of one look, and keeps what it read (`notes`, `small`) for the next one. */
function reading(sys: Sys, office: string, last: NotesLook | undefined) {
  const paths = notesPaths(office)
  const notes: NotesLook['notes'] = {}
  const small: NotesLook['small'] = {}

  /** A file that is no whole note is none: a process that ended while it wrote one has kept nothing. */
  async function noteIn(what: What, seat: string, entry: DirEntry): Promise<Note[]> {
    const path = join(paths.book(what, seat), entry.name)
    const known = last?.notes[path]
    const stamp = stampOf(entry)

    if (known !== undefined && known.stamp === stamp) {
      notes[path] = known

      return known.note === undefined ? [] : [known.note]
    }

    for (let attempt = 0; ; attempt++) {
      const text = await sys.read(path)
      const note = readNote({ what, seat, n: Number(NOTE_FILE.exec(entry.name)?.[1]) }, text)

      if (note !== undefined || attempt >= RETRIES) {
        // It may have gone while the folder was read: a seat that was let go.
        if (text === undefined && (await sys.there(path)) !== false) unreadable(path)

        notes[path] = { stamp, ...(note === undefined ? {} : { note }) }

        return note === undefined ? [] : [note]
      }

      await sys.sleep(RETRY_MS)
    }
  }

  return {
    notes,
    small,

    book: async (what: What, seat: string, entries: readonly DirEntry[]): Promise<Note[]> =>
      (await Promise.all(entries.filter(entry => NOTE_FILE.test(entry.name) && entry.kind === 'file' && entry.size <= MAX_NOTE).map(entry => noteIn(what, seat, entry)))).flat().sort((a, b) => a.n - b.n),

    /** One of the small files; undefined when it is not there. `shape` answers undefined for what it cannot be: that is unreadable, and never empty. */
    file: async <T>(path: string, entry: DirEntry | undefined, shape: Shape<T>): Promise<T | undefined> => {
      if (entry === undefined) return undefined
      if (entry.kind !== 'file') return unreadable(path)

      const stamp = stampOf(entry)
      const known = last?.small[path]
      const raw = known !== undefined && known.stamp === stamp ? known.value : await readJson<unknown>(sys, path)
      const value = shape(raw)

      if (value === undefined && (raw !== undefined || (await sys.there(path)) !== false)) unreadable(path)

      small[path] = { stamp, value: raw }

      return value
    },
  }
}

/** The first of these files that can be used. When one is there and none can, the first of them is unreadable. */
async function firstOf<T>(tries: readonly (() => Promise<T | undefined>)[]): Promise<T | undefined> {
  let wrong: { error: unknown } | undefined

  for (const one of tries) {
    try {
      const value = await one()

      if (value !== undefined) return value
    } catch (error) {
      wrong ??= { error }
    }
  }

  if (wrong !== undefined) throw wrong.error

  return undefined
}

/**
 * Everything, with one listing for each folder and one read for each file that is new or changed. `last`: the look before.
 * `unplaced`: the file of positions, when it is there and cannot be read: whom a note is for cannot be told then, and
 * nothing is handed out. Never rejects; `memory.broken` names what could not be read.
 */
export async function readNotes(sys: Sys, office: string, crew: CrewFile, last?: NotesLook, unplaced?: string): Promise<NotesLook> {
  const paths = notesPaths(office)
  const files = reading(sys, office, last)

  try {
    if (unplaced !== undefined) unreadable(unplaced)

    const top = await rootOf(sys, office)
    const inside = async (what: What, seat: string): Promise<DirEntry[]> => {
      const folder = paths.book(what, seat)
      const entry = top.find(one => one.name === basename(folder))

      if (entry !== undefined && entry.kind !== 'dir') unreadable(folder)

      return entry === undefined ? [] : folderOf(sys, folder)
    }
    const small = <T>(entries: readonly DirEntry[], path: string, shape: Shape<T>): Promise<T | undefined> => files.file(path, entries.find(one => one.name === basename(path)), shape)
    // Two that can be lost: git says the marks again, and a conversation is told twice at worst.
    const lost = (): undefined => undefined
    const own: Memory['own'] = {}
    const dropped: Memory['dropped'] = {}
    const given: NotesLook['given'] = {}

    for (const { name } of crew.members) {
      const entries = await inside('own', name)
      const got = await small(entries, paths.given(name), readGiven).catch(lost)

      own[name] = await files.book('own', name, entries)
      dropped[name] = (await small(entries, paths.dropped(name), readDropped)) ?? {}
      if (got !== undefined) given[name] = got
    }

    const shared = await files.book('shared', '', await inside('shared', ''))
    const decisions = await files.book('decision', '', await inside('decision', ''))
    const state = (await firstOf([() => small(top, paths.state, readState), () => small(top, paths.stateBak, readState)])) ?? emptyState()
    const marks = (await small(top, paths.marks, readMarks).catch(lost)) ?? emptyMarks()

    return { memory: { own, dropped, shared, decisions, state, old: oldOf(marks) }, marks, given, notes: files.notes, small: files.small }
  } catch (error) {
    // What was read of the notes stands for nothing now, but need not be read again.
    return { memory: { ...emptyMemory(), broken: pathIn(error) ?? `${paths.dir}: ${reason(error)}` }, marks: emptyMarks(), given: {}, notes: { ...last?.notes, ...files.notes }, small: {} }
  }
}

/** A look for whoever is about to write: the notes may be known, the small files are read whatever they look like. */
function anew(last: NotesLook | undefined): NotesLook | undefined {
  return last === undefined ? undefined : { ...last, small: {} }
}

// ---------------------------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------------------------

/** Writes a note under the next number of its book: the highest one there and one more, whatever became of that one. Where another process was faster, the next number is taken. `above`: no number up to this one. */
async function create(sys: Sys, office: string, what: What, seat: string, draft: NoteDraft, above: number): Promise<Note> {
  const folder = notesPaths(office).book(what, seat)
  // Whatever lies there under a number has it, a note that was dropped and a file that is none too.
  const taken = (await folderOf(sys, folder)).flatMap(entry => Number(/^(\d{1,9})\.md$/.exec(entry.name)?.[1] ?? '0'))
  const first = Math.max(above, ...taken) + 1

  for (let n = first; n < first + TRIES; n++) if (await sys.create(join(folder, `${n}.md`), noteText(what, draft))) return { ...draft, what, seat: what === 'own' ? seat : '', n }

  throw new Error(`no free number in ${folder}`)
}

function seatLock(office: string, seat: string): string {
  return `${key(notesPaths(office).book('own', seat))}|notes`
}

function officeLock(office: string): string {
  return `${key(notesPaths(office).dir)}|notes`
}

function pretty(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`
}

// In one step, so that a process that ends in between leaves the old file or the new one: this file has no second copy.
async function replace(sys: Sys, path: string, text: string): Promise<void> {
  const temp = `${path}.${uuid()}.tmp`

  try {
    await sys.write(temp, text)
  } catch (error) {
    // A disk that is full. Written in its place the file could be left empty, and what stands in it would be lost.
    await sys.remove(temp)
    throw error
  }

  for (let attempt = 0; ; attempt++) {
    try {
      return await sys.rename(temp, path)
    } catch {
      if (attempt >= RETRIES) break

      await sys.sleep(RETRY_MS)
    }
  }

  // not run: Windows may refuse to put a file in the place of one that another process reads.
  await sys.remove(temp)
  await sys.write(path, text)
}

async function drop(sys: Sys, office: string, seat: string, n: number, memory: Memory): Promise<void> {
  await replace(sys, notesPaths(office).dropped(seat), pretty({ ...memory.dropped[seat], [String(n)]: { at: await sys.now() } }))
}

/** What a seat's own process gave its conversation without the office: after a compaction in the middle of a run. Written by that process. */
export function saveGiven(sys: Sys, office: string, seat: string, given: Given): Promise<void> {
  return replace(sys, notesPaths(office).given(seat), pretty(given))
}

async function saveState(sys: Sys, office: string, state: NotesState): Promise<void> {
  const paths = notesPaths(office)

  await sys.write(paths.state, pretty(state))
  await sys.write(paths.stateBak, pretty(state))
}

/** That file alone, for the office where a run or a compaction of the seat has ended. Undefined: it is not there, or no whole one. */
export async function givenBy(sys: Sys, office: string, seat: string): Promise<Given | undefined> {
  return readGiven(await readJson<unknown>(sys, notesPaths(office).given(seat)))
}

/** The marks, by the office. It is asked again for whatever is lost, so there is one copy. */
export async function saveMarks(sys: Sys, office: string, marks: GitMarks): Promise<void> {
  await sys.write(notesPaths(office).marks, pretty(marks))
}

/** Remembers that a keeper was told of these proposals (`Delivered.asked`), once its prompt was read. By the office. */
export function askedNotes(sys: Sys, office: string, crew: CrewFile, keeper: string, keys: readonly string[], last?: NotesLook): Promise<void> {
  return locked(officeLock(office), async () => {
    if (keys.length === 0) return

    const { memory } = await readNotes(sys, office, crew, anew(last))
    const state = withAsked(memory.state, keeper, keys)

    if (memory.broken === undefined && state !== memory.state) await saveState(sys, office, state)
  })
}

// ---------------------------------------------------------------------------------------------------------------
// The calls
// ---------------------------------------------------------------------------------------------------------------

/**
 * How a request ended. `answer`: one line, for the model or the person that asked. `moved`: what the writer's conversation
 * has seen where it had seen everything (`from`, a `notesDigest`) and what it has seen now (`to`): it knows what it did, and
 * is not given its own change as news.
 */
export type KeepEnd = { ok: boolean; answer: string; moved?: { from: string; to: string } }

/**
 * Carries out what a leader or the boss asked for (`by`: `manager`, a submanager, `boss`), by the office alone. Read, judged
 * and written under one lock. The file is written before the state: an office that ends in between has kept the note, and
 * what it leaves is judged again at the next call. Never rejects.
 */
export function keepNotes(sys: Sys, office: string, input: { request: KeepRequest; by: string; crew: CrewFile; ledger: Ledger; typed?: readonly string[]; unplaced?: string }, last?: NotesLook): Promise<KeepEnd> {
  const { request, by, crew, ledger, typed, unplaced } = input

  return locked(officeLock(office), async () => {
    try {
      const look = await readNotes(sys, office, crew, anew(last), unplaced)
      const { memory } = look
      const plan = checkKeep(request, { crew, ledger, memory, seat: by, now: await sys.now(), ...(typed === undefined ? {} : { typed }) })

      if ('error' in plan) return { ok: false, answer: plan.error }

      const { write } = plan
      const note = write === undefined ? undefined : await create(sys, office, write.what, '', write.draft, lastNumber(memory, write.what, ''))
      const state = withPlan(memory.state, plan)

      if (state !== memory.state) await saveState(sys, office, state)

      const after: Memory = { ...memory, state, ...(note === undefined ? {} : note.what === 'shared' ? { shared: [...memory.shared, note] } : { decisions: [...memory.decisions, note] }) }

      return { ok: true, answer: plan.answer(note?.n), ...(by === MANAGER || isSub(crew, by) ? { moved: { from: notesDigest(crew, ledger, memory, by), to: notesDigest(crew, ledger, after, by) } } : {}) }
    } catch (error) {
      return { ok: false, answer: `Not kept: ${reason(error)}` }
    }
  })
}

/** Out of what a note is written: the work item, the short commit its writer stands on, what started the turn. '' for what is not known. */
export type Turn = Pick<From, 'work' | 'commit' | 'by'>

const AGENT = 'An agent reads notes and keeps a fact as a note of its seat. The rest is for whoever started it: hand it back in your answer.'
/** The same in the manager's session: that seat has no notes of its own. */
const MANAGERS_AGENT = 'An agent only reads notes. What is to be kept is for whoever started it: hand it back in your answer.'

/**
 * A call of the tool `note` or `decide`, in the process of the seat that made it. `folder`: where the seat's runs start, for
 * one that has a repository there. `typed`: `CallCtx.typed`.
 *
 * What a member keeps for itself is written here. `keep`: a submanager's request, for the caller to hand to the office as a
 * line of its outbox; the answer says so already. The manager's session is the office: its request is carried out at once
 * (`moved` as in `KeepEnd`). `agent`: a subagent made the call, which works from what its own task told it: it reads, and
 * it writes a note of its seat's own; what others are given, and what holds no more, is the main loop's. Never rejects.
 */
export function callNotes(
  sys: Sys,
  office: string,
  call: { tool: 'note' | 'decide'; input: Readonly<Record<string, unknown>>; crew: CrewFile; ledger: Ledger; seat: string; typed: readonly string[]; turn: Turn; agent?: boolean; folder?: string; unplaced?: string; offsetMin?: (ts: number) => number },
  last?: NotesLook,
): Promise<{ answer: string; keep?: KeepRequest; moved?: KeepEnd['moved'] }> {
  const { tool, input, crew, ledger, seat, typed, turn, folder, unplaced, offsetMin } = call

  return locked(seatLock(office, seat), async () => {
    try {
      const { memory } = await readNotes(sys, office, crew, anew(last), unplaced)
      const module = moduleAsked(input.read)
      const now = await sys.now()
      const ctx: CallCtx = { crew, ledger, memory, seat, now, typed, ...(module === undefined ? {} : { docs: { [module]: await readModule(sys, office, crew, module) } }), ...(offsetMin === undefined ? {} : { offsetMin }) }
      const got = tool === 'note' ? checkNote(input, ctx) : checkDecide(input, ctx)

      if (got.do === 'refuse' || got.do === 'read') return { answer: got.answer }
      if (call.agent === true && (got.do !== 'write' || got.draft.for.length > 0 || got.draft.replaces !== undefined)) return { answer: seat === MANAGER ? MANAGERS_AGENT : AGENT }

      if (got.do === 'drop') {
        await drop(sys, office, seat, got.n, memory)

        return { answer: got.answer }
      }

      if (got.do === 'keep') {
        const from = { ...(turn.work === '' ? {} : { work: turn.work }), ...(turn.by === '' ? {} : { turn: turn.by }) }
        const request: KeepRequest = got.request.do === 'share' || got.request.do === 'decide' ? { ...got.request, ...from } : got.request

        if (seat !== MANAGER) return { answer: got.answer, keep: request }

        const end = await keepNotes(sys, office, { request, by: seat, crew, ledger, typed, ...(unplaced === undefined ? {} : { unplaced }) }, last)

        return { answer: end.answer, ...(end.moved === undefined ? {} : { moved: end.moved }) }
      }

      const { where, lost } = folder === undefined ? { where: got.draft.where, lost: '' } : await placed(sys, folder, got.draft.where)
      const note = await create(sys, office, 'own', seat, { ...got.draft, where, from: { seat, at: now, ...turn } }, lastNumber(memory, 'own', seat))

      return { answer: keptAnswer(crew, { ...memory, own: { ...memory.own, [seat]: [...(memory.own[seat] ?? []), note] } }, note, lost) }
    } catch (error) {
      return { answer: `Not kept: ${reason(error)}` }
    }
  })
}

// ---------------------------------------------------------------------------------------------------------------
// The file a note names
// ---------------------------------------------------------------------------------------------------------------

/** `path` below one of these folders, written with `/`; undefined when it lies in none of them, or is the folder itself. */
function below(folders: readonly string[], path: string): string | undefined {
  for (const folder of folders) {
    const full = norm(resolve(folder, path))
    const base = norm(folder)

    if (!isUnder(base, full) || key(full) === key(base)) continue

    const rel = full.slice(base.endsWith(sepOf(base)) ? base.length : base.length + 1)

    return sepOf(base) === '\\' ? rel.replace(/\\/g, '/') : rel
  }

  return undefined
}

/**
 * `where` of a note with its path as git and the disk spell it: below the member's folder, with `/`, and behind ` · ` the
 * place in the file. `lost`: why no change of that file will be seen, as a sentence for whoever wrote the note; the note is
 * kept all the same.
 */
export async function placed(sys: Sys, folder: string, where: string): Promise<{ where: string; lost: string }> {
  if (where === '') return { where, lost: '' }

  const folders = [folder, (await sys.real(folder))?.path ?? folder]

  for (const { path, within } of placesIn(where)) {
    const rel = below(folders, path)

    if (rel !== undefined && (await sys.real(join(folder, rel)))?.kind === 'file') return { where: [await spelled(sys, folder, rel), within].filter(text => text !== '').join(' · '), lost: '' }
  }

  const [first = where] = where.split(' · ')
  const rel = below(folders, first)
  const why = rel === undefined ? 'is not in your folder' : (await sys.real(join(folder, rel)))?.kind === 'dir' ? 'is a folder' : 'is not in your copy'

  return { where, lost: `${first} ${why}, so Crew cannot tell when it changes.` }
}

/**
 * One look at the files a seat's notes name (`marksDue` says what is asked, and when nothing is). `folder`: where the seat's
 * runs start, in its repository; `commit`: the commit that folder stands on, '' = not known. The same object when nothing was
 * due. A question git did not answer leaves the marks as they were; it is asked again after the seat's next run.
 */
export async function markNotes(sys: Sys, folder: string, memory: Memory, marks: GitMarks, seat: string, at: { commit: string; rest: boolean; ended: boolean }): Promise<GitMarks> {
  const due = marksDue(memory, marks, seat, at)

  if (due.ids.length + due.head.length === 0) return marks

  const found = due.ids.length === 0 ? new Map<string, string>() : await idsOnDisk(sys, folder, due.ids.map(one => one.path))

  if (found === undefined) return unanswered(memory, marks, seat, at.commit)

  const known = withIds(marks, Object.fromEntries(due.ids.map(one => [one.ref, found.get(one.path) ?? ''])))
  const head = await idsInHead(sys, folder, due.head.map(one => one.path))

  if (head === undefined) return unanswered(memory, known, seat, at.commit)

  const other = differing(known, due.head, head).map(one => one.path)
  const disk = other.length === 0 ? new Map<string, string>() : await idsOnDisk(sys, folder, other)

  return disk === undefined ? unanswered(memory, known, seat, at.commit) : looked(memory, known, seat, at.commit, head, disk)
}

// ---------------------------------------------------------------------------------------------------------------
// A submanager's document, and a seat that is gone
// ---------------------------------------------------------------------------------------------------------------

/** Where the MODULE.md of a module lies: in its submanager's folder; of one that is gone, where the office put it. */
export function modulePath(office: string, crew: CrewFile, name: string): string {
  return isSub(crew, name) ? join(office, 'members', part(name), 'MODULE.md') : join(office, 'work', 'modules', `${part(name)}.md`)
}

/** The text of a module's MODULE.md. A submanager's model writes it: it is read only when it is a plain file at its real place. Undefined when it is not, or not there. Never rejects. */
export async function readModule(sys: Sys, office: string, crew: CrewFile, name: string): Promise<string | undefined> {
  try {
    const home = (await sys.real(office))?.path ?? office
    const real = await sys.real(modulePath(office, crew, name))

    return real === undefined || real.kind !== 'file' || key(real.path) !== key(modulePath(home, crew, name)) ? undefined : await sys.read(real.path)
  } catch {
    return undefined
  }
}

// ---------------------------------------------------------------------------------------------------------------
// For the office and for a member's own process alike
// ---------------------------------------------------------------------------------------------------------------

/**
 * What a seat's next prompt carries of the memory (`notesDelivery`), with what only a submanager is told read from the
 * disk: the cards of its members, and the text of its MODULE.md for a new conversation. `now`: taken before `look`.
 */
export async function deliveryOf(sys: Sys, office: string, input: { crew: CrewFile; ledger: Pick<Ledger, 'open'>; host: Pick<HostFile, 'onboardPending' | 'stood'>; look: NotesLook; seat: string; seen: { digest: string; at: number } | undefined; now: number }): Promise<Delivered | undefined> {
  const { host, look, seat, seen, now } = input
  // A question the seat has not read yet comes with its mail: the sheet names those it has read.
  const ledger = { open: input.ledger.open.filter(item => item.kind === 'order' || item.to !== seat || item.deliveredAt !== undefined) }
  const crew = learnedCrew(input.crew, seat, host.onboardPending)
  const plain = { crew, ledger, memory: look.memory, seat, seen, now }

  if (!isSub(crew, seat)) return notesDelivery(plain)

  const module = seen === undefined ? await readModule(sys, office, crew, seat) : undefined
  const was = Object.fromEntries(Object.entries(host.stood ?? {}).map(([name, one]) => [name, one.was]))

  return notesDelivery({ ...plain, cards: await loadCards(sys, office, membersOf(crew, seat)), was, ...(module === undefined ? {} : { module }) })
}

/** What of a look the rows of the pane are made from, as one text: they are made anew when it changes, and else are not (`memoryRows`). */
export function rowsMark(look: NotesLook, crew: CrewFile, unplaced: string | undefined, { now, offsetMin }: Clock): string {
  const stamps = (files: Record<string, { stamp: string }>): string => Object.entries(files).map(([path, one]) => `${path} ${one.stamp}`).join('\n')

  return JSON.stringify([look.memory.broken ?? '', look.memory.old, stamps(look.notes), stamps(look.small), unplaced ?? '', crew.members.map(one => [one.name, one.kind, one.dev]), crew.modules, localDay(now, offsetMin(now))])
}

/** The books, the newest notes, and why they cannot be trusted now, as a view draws them. */
export function memoryRows(look: NotesLook, crew: CrewFile, unplaced: string | undefined, clock: Clock): MemoryRows {
  const { broken } = look.memory

  return { books: bookRows(crew, look.memory), latest: latestRows(crew, look.memory, clock), ...(broken === undefined ? {} : { broken: `${unplaced === undefined ? 'notes' : 'positions'} unreadable: ${broken}` }) }
}

/** The document of a member that its book shows, and where it lies: MODULE.md of a submanager, JOB.md of any other custom member, SERVICE.md. */
function docOf(office: string, crew: CrewFile, member: Member): string {
  if (isSub(crew, member.name)) return modulePath(office, crew, member.name)

  return serviceDocPath(office, member) ?? (member.kind === 'custom' ? join(member.root, 'JOB.md') : join(member.root, ...crew.serviceDoc.split(/[\\/]/)))
}

async function textOf(sys: Sys, office: string, crew: CrewFile, member: Member, path: string): Promise<string | undefined> {
  if (isSub(crew, member.name)) return readModule(sys, office, crew, member.name)
  if (serviceDocPath(office, member) !== undefined) return readServiceDoc(sys, office, member)

  // A plain file, where it says it lies.
  const [folder, real] = [await sys.real(dirname(path)), await sys.real(path)]

  return folder === undefined || real?.kind !== 'file' || key(real.path) !== key(join(folder.path, basename(path))) ? undefined : sys.read(real.path)
}

/** One book whole, for the pane that has it open: its notes, and the document of the member it is. Never rejects. */
export async function openBook(sys: Sys, office: string, crew: CrewFile, memory: Memory, book: string, clock: Clock): Promise<OpenBook> {
  const all = noteRows(crew, memory, book, clock)
  const member = findMember(crew, book)

  if (member === undefined) return { book, all }

  try {
    const path = docOf(office, crew, member)
    const body = await textOf(sys, office, crew, member, path)
    const at = body === undefined ? undefined : (await sys.list(dirname(path))).find(one => one.name === basename(path))?.mtimeMs

    return { book, all, ...(body === undefined || body.trim() === '' ? {} : { text: { name: basename(path), when: at === undefined || at <= 0 ? '' : whenText(at, clock), body } }) }
  } catch {
    return { book, all }
  }
}
