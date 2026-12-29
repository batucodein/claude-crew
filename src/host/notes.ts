// The office's side of the crew's memory (docs/PROTOCOL.md 22): it reads the notes once a cycle and keeps the last look,
// says what a run or a prompt of the manager's carries of them, keeps in the books what each conversation has read, and
// carries out what the manager, a submanager or the boss asks for. The rules are src/core/notes.ts, the files are
// src/io/notes.ts; this file holds only what the office knows besides.
//
// Nothing here may stop mail. Whatever a function of this file cannot do (a folder that cannot be read, a disk that is
// full, a git that does not answer) is logged, or is the answer of whoever asked, and the office goes on without it: a
// delivery that could not be made is made with the next prompt, since the books say that nothing was read.
//
// Nobody is woken for a note: every text of this file waits for a prompt that is written for another reason.

import { noteDropAsk } from '../core/asks'
import type { Ask } from '../core/asks'
import { findMember } from '../core/config'
import { OFFICE_LINE } from '../core/frames'
import type { NoteBook } from '../core/commands'
import { MAX_BEFORE } from '../core/harness'
import { checkKeep, inForce, isDone, marksDue, notesAnswer, readKeep, refOf, requestText, sayWhom, sheetText, unreadOf } from '../core/notes'
import type { Clock, Delivered, Given, Ref } from '../core/notes'
import { parseJson } from '../core/text'
import { BOSS, MANAGER } from '../core/types'
import type { CrewFile, Envelope, HostFile, Member, OpenBook, Runtime, SeatStats, Sys, WindowLine } from '../core/types'
import type { MemoryRows } from '../core/view'
import { askedNotes, callNotes, deliveryOf, givenBy, keepNotes, markNotes, memoryRows, openBook, readNotes, rowsMark, saveMarks } from '../io/notes'
import type { KeepEnd, NotesLook } from '../io/notes'

/** What a prompt carried of the memory, and for which conversation it was written: kept in the books once that prompt was read. */
export type Noted = Delivered & { sessionId: string }

/** How a call of the manager's own tools came about. `typed`: what counts as a proof of the boss's words. `turn`: what started the turn. `agent`: a subagent made it. */
export type NoteTurn = { typed: readonly string[]; turn: '' | 'mail' | 'boss'; agent: boolean }

/** What dropping a note comes to: a question and the work after a yes, or why there is nothing to drop. */
export type NoteDrop = { ask: Ask; go: () => Promise<string> } | { said: string }

/** What it needs of the office it belongs to. */
export type NotesDesk = {
  sys: Sys
  office: string
  team: () => CrewFile | undefined
  /** The file of positions, while it is there and cannot be read (`loadCrew`): nothing is handed out then. */
  unplaced: () => string | undefined
  host: () => HostFile
  /** The figures of a seat, made where there are none. */
  stats: (seat: string) => SeatStats
  runtime: () => Pick<Runtime, 'running' | 'windows' | 'behind'>
  /** The manager's conversation as it is now. */
  sessionId: () => Promise<string>
  offsetMin: (ts: number) => number
  /** The books were changed: they are written with the next save. */
  touched: () => void
  /** This office holds the folder: the books and the state of the notes are its to write. */
  holds: () => boolean
  /** Under the office's mutex, and the books are saved behind it. */
  book: (fn: () => Promise<void>) => Promise<void>
  /** An action or a tool call, as the rest of the office does one. */
  act: (fn: (team: CrewFile) => Promise<string>) => Promise<string>
  /** Work beside the cycle: the office is not at rest before it is over. Never rejects. */
  beside: (work: () => Promise<void>) => Promise<void>
  /** One line for a member with its next mail. */
  tell: (seat: string, text: string) => Promise<void>
  changed: () => void
}

/** How a run or a compaction ended, as far as the memory goes. `since`: when it began. `read`: its model answered. */
export type NotedEnd = { seat: string; sessionId: string; since: number; ok: boolean; read: boolean; compacted: boolean; noted?: Noted }

export type OfficeNotes = {
  /** Reads the memory, once a cycle. Never rejects. */
  look: (team: CrewFile) => Promise<void>
  /** What the pane draws of it, as of the last look. */
  rows: () => MemoryRows | undefined
  /** What the next mail of a member carries. Undefined: nothing is new. Never rejects. */
  forRun: (member: Member) => Promise<Noted | undefined>
  /** The same for the next prompt of the manager's conversation `id`. */
  forManager: (id: string) => Promise<Noted | undefined>
  /** The prompt with that text was read by the manager's conversation. The caller holds the mutex and saves. Never rejects. */
  entered: (noted: Noted) => Promise<void>
  /** A run or a compaction of a member's has ended: what its conversation holds of the memory now. Never rejects. */
  ended: (end: NotedEnd) => Promise<void>
  /** The turns the boss had in a member's window: what the conversation `sessionId`, the seat's own now, was given there. Never rejects. */
  windowed: (seat: string, sessionId: string, lines: readonly WindowLine[]) => Promise<void>
  /** The seat's conversation is a new one, or gone; with an id, that conversation alone holds nothing any more. */
  forget: (seat: string, sessionId?: string) => void
  /** A conversation goes on under another id. */
  moved: (seat: string, from: string, to: string) => void
  /** The manager's conversation was compacted: the text that is put back into it, with the books of it. '' or undefined: nothing is. `later`: the next prompt brings it. Never rejects. */
  compacted: (later?: boolean) => Promise<string | undefined>
  /** Rows were taken off the end of the manager's conversation `id`, and which lists went with them is not known: its next prompt carries all of it. */
  rewound: (id: string) => void
  /** A line of a submanager's outbox that asks for something (`isKeep`). Never rejects. */
  keep: (from: string, env: Envelope, team: CrewFile) => Promise<void>
  /** Looks beside the cycle whether files changed that notes name, where that is due. */
  marks: (team: CrewFile) => void
  note: (input: Record<string, unknown>, by: NoteTurn) => Promise<string>
  decide: (input: Record<string, unknown>, by: NoteTurn) => Promise<string>
  text: (book?: NoteBook) => Promise<string>
  sheet: () => Promise<string>
  share: (name: string, n: number) => Promise<string>
  refuse: (name: string, n: number) => Promise<string>
  drop: (book: NoteBook, n: number) => Promise<NoteDrop>
  /** The shared notes and decisions of a module that is gone which nobody is given any more. Never rejects. */
  unread: (module: string) => Promise<string[]>
  /** One book whole; undefined where there is no crew. Never rejects. */
  book: (name: string) => Promise<OpenBook | undefined>
}

type Seen = { sessionId: string; digest: string; at: number }

/** From a line that was taken on, a note of the turn before it cannot be of a turn that still runs: a note's time has no seconds. */
const MINUTE = 60_000

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function refFor(book: NoteBook, n: number): Ref {
  return refOf({ what: 'seat' in book ? 'own' : book.list, seat: 'seat' in book ? book.seat : '', n })
}

export function createNotes(desk: NotesDesk): OfficeNotes {
  const { sys, office } = desk
  let last: NotesLook | undefined
  let rows: { mark: string; value: MemoryRows } | undefined
  let said: string | undefined
  // What a submanager's own requests changed of its lists, by seat and in order: a run in progress was given the lists of
  // before, and what it asked for itself is no news to it (`KeepEnd.moved`).
  const steps = new Map<string, { from: string; to: string; at: number }[]>()
  // Seats whose run or window turn has ended since git was last asked about their notes' files.
  const over = new Set<string>()
  let asking = false
  // Conversations of the manager's that were compacted or rewound, and what the books say they have read holds no more. The
  // books alone cannot say it: they may still be another office's then, whose beat is not old yet.
  const bare = new Set<string>()

  const clock = async (): Promise<Clock> => ({ now: await sys.now(), offsetMin: desk.offsetMin })
  const statsOf = (seat: string): SeatStats | undefined => desk.host().seats[seat]

  /** The memory as it is on the disk now. A look that failed is no reason to forget what was read of the notes before. */
  async function fresh(team: CrewFile): Promise<NotesLook> {
    const look = await readNotes(sys, office, team, last, desk.unplaced())

    last = look

    if (look.memory.broken !== said) {
      said = look.memory.broken
      if (said !== undefined) sys.log(`the notes cannot be used: ${said}`)
    }

    return look
  }

  async function look(team: CrewFile): Promise<void> {
    try {
      const found = await fresh(team)
      const at = await clock()
      const mark = rowsMark(found, team, desk.unplaced(), at)

      if (rows?.mark !== mark) rows = { mark, value: memoryRows(found, team, desk.unplaced(), at) }
    } catch (error) {
      sys.log(`the notes could not be looked at: ${reason(error)}`)
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // What a conversation has read, in the books (`SeatStats.notesSeen`)
  // -------------------------------------------------------------------------------------------------------------

  function seenBy(stats: SeatStats | undefined, sessionId: string): Seen | undefined {
    return [stats?.notesSeen, ...(stats?.notesBefore ?? [])].find(one => one?.sessionId === sessionId)
  }

  /** `former`: the seat's conversations may come back (the manager's), so the one this takes the place of stays known. */
  function remember(seat: string, seen: Seen, former = false): void {
    const stats = desk.stats(seat)
    const left = former && stats.notesSeen !== undefined ? [stats.notesSeen] : []
    const before = [...(stats.notesBefore ?? []), ...left].filter(one => one.sessionId !== seen.sessionId).slice(-MAX_BEFORE)

    stats.notesSeen = { sessionId: seen.sessionId, digest: seen.digest, at: seen.at }

    if (before.length > 0) stats.notesBefore = before
    else delete stats.notesBefore

    desk.touched()
  }

  function forget(seat: string, sessionId?: string): void {
    const stats = statsOf(seat)
    const before = (stats?.notesBefore ?? []).filter(one => sessionId !== undefined && one.sessionId !== sessionId)

    if (stats === undefined || (stats.notesSeen === undefined && stats.notesBefore === undefined)) return
    if (sessionId === undefined || stats.notesSeen?.sessionId === sessionId) delete stats.notesSeen
    if (before.length > 0) stats.notesBefore = before
    else delete stats.notesBefore

    desk.touched()
  }

  function moved(seat: string, from: string, to: string): void {
    const seen = statsOf(seat)?.notesSeen
    const stats = statsOf(seat)

    if (stats === undefined || seen?.sessionId !== from) return

    stats.notesSeen = { ...seen, sessionId: to }
    desk.touched()
  }

  /** A leader asked for a change itself: where its conversation had seen all there was before, it has seen all there is now. */
  function stepped(seat: string, sessionId: string, step: KeepEnd['moved']): void {
    const stats = statsOf(seat)

    if (step === undefined || stats?.notesSeen?.sessionId !== sessionId || stats.notesSeen.digest !== step.from) return

    stats.notesSeen = { ...stats.notesSeen, digest: step.to }
    desk.touched()
  }

  /** The keeper was told of these proposals. */
  async function told(seat: string, keys: readonly string[]): Promise<void> {
    const team = desk.team()

    if (team === undefined || keys.length === 0 || !desk.holds()) return

    try {
      await askedNotes(sys, office, team, seat, keys, last)
    } catch (error) {
      // It is told of them once more.
      sys.log(`that ${seat} was told of ${keys.join(', ')} could not be noted: ${reason(error)}`)
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // What a prompt carries
  // -------------------------------------------------------------------------------------------------------------

  async function delivery(seat: string, sessionId: string, seen: (look: NotesLook) => Seen | undefined): Promise<Noted | undefined> {
    const team = desk.team()

    if (team === undefined || sessionId === '') return undefined

    try {
      // Before the files are read: what is dropped while they are is told of with the next prompt.
      const now = await sys.now()
      const found = await fresh(team)
      const due = await deliveryOf(sys, office, { crew: team, ledger: desk.host().ledger, host: desk.host(), look: found, seat, seen: seen(found), now })

      return due === undefined ? undefined : { ...due, sessionId }
    } catch (error) {
      sys.log(`what ${seat} is given of the memory could not be made: ${reason(error)}`)

      return undefined
    }
  }

  /** What the member's own process put back after a compaction the books do not hold yet counts from then on. */
  function newer(kept: Seen | undefined, given: Given | undefined, sessionId: string): Seen | undefined {
    if (kept === undefined || given === undefined || given.sessionId !== sessionId || given.at <= kept.at) return kept

    return given.digest === '' ? undefined : { sessionId, digest: given.digest, at: given.at }
  }

  function forRun(member: Member): Promise<Noted | undefined> {
    return delivery(member.name, member.sessionId, found => newer(seenBy(statsOf(member.name), member.sessionId), found.given[member.name], member.sessionId))
  }

  function forManager(id: string): Promise<Noted | undefined> {
    return delivery(MANAGER, id, () => (bare.has(id) ? undefined : seenBy(statsOf(MANAGER), id)))
  }

  async function entered(noted: Noted): Promise<void> {
    bare.delete(noted.sessionId)
    remember(MANAGER, noted, true)
    await told(MANAGER, noted.asked)
  }

  async function ended({ seat, sessionId, since, ok, read, compacted, noted }: NotedEnd): Promise<void> {
    const after = steps.get(seat) ?? []

    steps.delete(seat)
    over.add(seat)

    // What the seat asked for while the run went on is no news to it.
    const followed = (seen: Seen): Seen => ({ ...seen, digest: after.reduce((digest, step) => (step.at >= seen.at && step.from === digest ? step.to : digest), seen.digest) })

    try {
      const given = await givenBy(sys, office, seat)

      // The conversation was compacted since the run began, and its own process says what it put back.
      if (given !== undefined && given.sessionId === sessionId && given.at >= since) {
        if (given.digest === '') return forget(seat)

        remember(seat, followed(given))

        return await told(seat, given.asked ?? [])
      }

      // What a summary kept of the lists is not known.
      if (compacted) return forget(seat)
      if (noted === undefined) return

      if (ok) {
        remember(seat, followed(noted))
        await told(seat, noted.asked)
      } else if (read) {
        // Its model may have read them and may not: all of it comes again with the mail that does.
        forget(seat)
      }
    } catch (error) {
      forget(seat)
      sys.log(`what ${seat} has read of the memory could not be noted: ${reason(error)}`)
    }
  }

  async function windowed(seat: string, sessionId: string, lines: readonly WindowLine[]): Promise<void> {
    over.add(seat)

    for (const line of lines) {
      if (line.sessionId !== sessionId || line.notes === undefined) continue

      remember(seat, { sessionId, digest: line.notes, at: line.notesAt ?? line.ts })
      await told(seat, line.asked ?? [])
    }
  }

  function rewound(id: string): void {
    bare.add(id)
    if (desk.holds()) forget(MANAGER, id)
  }

  async function compactedNow(later = false): Promise<string | undefined> {
    try {
      const id = await desk.sessionId()

      if (later) {
        rewound(id)

        return undefined
      }

      if (!desk.holds()) {
        bare.add(id)

        return undefined
      }

      const due = await delivery(MANAGER, id, () => undefined)

      await desk.book(async () => {
        if (due === undefined) forget(MANAGER, id)
        else await entered(due)
      })

      return due?.text
    } catch (error) {
      sys.log(`the lists were not put back after the compaction: ${reason(error)}`)

      return undefined
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // What is asked for
  // -------------------------------------------------------------------------------------------------------------

  async function keep(from: string, env: Envelope, team: CrewFile): Promise<void> {
    try {
      const request = readKeep(parseJson<unknown>(env.text))

      if (request === undefined) return sys.log(`#${env.id} from ${from} asks for nothing the notes know`)

      const unplaced = desk.unplaced()
      const at = await sys.now()
      const end = await keepNotes(sys, office, { request, by: from, crew: team, ledger: desk.host().ledger, ...(unplaced === undefined ? {} : { unplaced }) }, last)
      const member = findMember(team, from)

      if (end.ok) {
        if (end.moved !== undefined && member !== undefined) {
          stepped(from, member.sessionId, end.moved)
          if (desk.runtime().running[from] !== undefined) steps.set(from, [...(steps.get(from) ?? []), { ...end.moved, at }])
        }

        return
      }

      const { memory } = await fresh(team)

      sys.log(`#${env.id} from ${from} was not kept: ${end.answer}`)

      // Its model reads that the office has it: it is told when that came to nothing.
      if (member !== undefined && (memory.broken !== undefined || !isDone(memory, request, from))) await desk.tell(from, `Not done: ${requestText(request)}. ${end.answer}`)
    } catch (error) {
      sys.log(`#${env.id} from ${from} could not be carried out: ${reason(error)}`)
    }
  }

  function called(tool: 'note' | 'decide', input: Record<string, unknown>, { typed, turn, agent }: NoteTurn): Promise<string> {
    return desk.act(async team => {
      const unplaced = desk.unplaced()
      const id = await desk.sessionId()
      const end = await callNotes(sys, office, { tool, input, crew: team, ledger: desk.host().ledger, seat: MANAGER, typed, turn: { work: '', commit: '', by: turn }, agent, offsetMin: desk.offsetMin, ...(unplaced === undefined ? {} : { unplaced }) }, last)

      stepped(MANAGER, id, end.moved)

      return end.answer
    })
  }

  /** What the boss does with a note: what every command and every button about one comes to. */
  function done(does: 'accept' | 'refuse' | 'drop', ref: Ref): Promise<string> {
    return desk.act(async team => {
      const unplaced = desk.unplaced()

      return (await keepNotes(sys, office, { request: { do: does, ref }, by: BOSS, crew: team, ledger: desk.host().ledger, ...(unplaced === undefined ? {} : { unplaced }) }, last)).answer
    })
  }

  async function drop(book: NoteBook, n: number): Promise<NoteDrop> {
    const ref = refFor(book, n)
    let ask: Ask | undefined

    const why = await desk.act(async team => {
      const { memory } = await fresh(team)
      const plan = checkKeep({ do: 'drop', ref }, { crew: team, ledger: desk.host().ledger, memory, seat: BOSS, now: await sys.now() })

      if ('error' in plan) return plan.error

      const note = 'seat' in book ? inForce(memory, 'own', book.seat).find(one => one.n === n) : inForce(memory, book.list).find(one => one.n === n)

      ask = noteDropAsk('seat' in book ? { of: book.seat } : { list: book.list, whom: sayWhom(note?.for ?? []) }, n, note?.says ?? '')

      return ''
    })

    return ask === undefined ? { said: why } : { ask, go: () => done('drop', ref) }
  }

  async function text(book?: NoteBook): Promise<string> {
    const team = desk.team()

    if (team === undefined) return 'no crew'

    const { memory } = await fresh(team)

    return notesAnswer(team, memory, book === undefined ? '' : 'seat' in book ? `member ${book.seat}` : book.list === 'shared' ? 'shared' : 'decisions', await clock())
  }

  async function sheet(): Promise<string> {
    const team = desk.team()

    if (team === undefined) return 'no crew'

    const { memory } = await fresh(team)

    // The mark of the office is for models.
    return sheetText({ crew: team, ledger: desk.host().ledger, memory, seat: MANAGER }).replace(OFFICE_LINE, '') || 'no open work, no decisions and no shared notes'
  }

  async function unread(module: string): Promise<string[]> {
    const team = desk.team()

    if (team === undefined) return []

    const { memory } = await fresh(team)

    return memory.broken === undefined ? unreadOf(team, desk.host().ledger, memory, module) : []
  }

  async function book(name: string): Promise<OpenBook | undefined> {
    const team = desk.team()

    return team === undefined ? undefined : openBook(sys, office, team, (await fresh(team)).memory, name, await clock())
  }

  // -------------------------------------------------------------------------------------------------------------
  // The mark of a changed file
  // -------------------------------------------------------------------------------------------------------------

  /** What git is asked about a seat's notes now, if anything. A note gets the id of its file while its member rests: in a window that stands open, once the line of the turn it was written in is taken. */
  function at(member: Member, found: NotesLook): { commit: string; rest: boolean; ended: boolean } {
    const { name } = member
    const { running, windows, behind } = desk.runtime()
    const host = desk.host()
    const newest = Math.max(0, ...(found.memory.own[name] ?? []).map(note => note.from.at))
    const works = running[name] !== undefined || host.inflight[name] !== undefined || host.compacting.includes(name)

    return { commit: behind?.[name]?.commits?.folder ?? host.seats[name]?.record?.commit ?? '', rest: !works && (windows[name] !== 'open' || newest + MINUTE <= (host.windows[name] ?? 0)), ended: over.has(name) }
  }

  function marks(team: CrewFile): void {
    const found = last

    if (asking || found === undefined || found.memory.broken !== undefined || !desk.holds()) return

    const due = team.members.flatMap(member => {
      const asked = at(member, found)

      if (member.kind !== 'service' || asked.commit === '') return []

      const { ids, head } = marksDue(found.memory, found.marks, member.name, asked)

      if (ids.length + head.length > 0) return [{ member, asked }]
      // Nothing of it hangs on that run any more.
      if (asked.rest) over.delete(member.name)

      return []
    })

    if (due.length === 0) return

    asking = true
    void desk
      .beside(async () => {
        let next = found.marks

        for (const { member, asked } of due) {
          next = await markNotes(sys, member.root, found.memory, next, member.name, asked)
          if (asked.rest) over.delete(member.name)
        }

        if (next === found.marks || !desk.holds()) return

        await saveMarks(sys, office, next)

        const crew = desk.team()

        if (crew !== undefined) await look(crew)

        desk.changed()
      })
      .finally(() => {
        asking = false
      })
  }

  return {
    look,
    rows: () => rows?.value,
    forRun,
    forManager,
    entered,
    ended,
    windowed,
    forget,
    moved,
    compacted: compactedNow,
    rewound,
    keep,
    marks,
    note: (input, by) => called('note', input, by),
    decide: (input, by) => called('decide', input, by),
    text,
    sheet,
    share: (name, n) => done('accept', refFor({ seat: name }, n)),
    refuse: (name, n) => done('refuse', refFor({ seat: name }, n)),
    drop,
    unread,
    book,
  }
}
