// The crew's memory in a member's own session (docs/PROTOCOL.md 22), for a member, for a submanager and for the member
// that changes Crew alike: the tools `note` and `decide`, what a prompt typed in the member's own window carries of the
// notes, and what is put back into a conversation that was compacted. The rules are src/core/notes.ts, the files are
// src/io/notes.ts. In a run the office heads the mail with the same text (src/host/notes.ts).
//
// This process writes the folder of its own seat alone. What others are given is the office's to write: a submanager's
// request goes there as a line of its outbox.

import { isSub } from '../core/circles'
import { openTo } from '../core/ledger'
import { keepLine } from '../core/notes'
import type { Clock, Delivered } from '../core/notes'
import { parseJson } from '../core/text'
import { ONBOARD } from '../core/types'
import type { CrewFile, HostFile, Ledger, Member, OpenBook, OpenItem, Sys, WindowLine } from '../core/types'
import type { MemoryRows } from '../core/view'
import { shortHead } from '../io/git'
import { callNotes, deliveryOf, givenBy, memoryRows, openBook, readNotes, rowsMark, saveGiven } from '../io/notes'
import type { NotesLook, Turn } from '../io/notes'
import { appendOutbox, loadHost, loadLedger, newHost, officeAlive, officePaths } from '../io/office'
import { readWindow } from '../io/window'

/** The most characters of one entry of context: the engine hands a longer one on as its start and a path. */
const ENTRY_CHARS = 98_000

/** What it needs of the member's session. */
export type NotesSeat = {
  sys: Sys
  office: string
  seat: string
  /** A run the office started, not the member's own window. */
  hosted: boolean
  /** The team as it is on the disk now, this seat in it, and the file of positions when that cannot be read. Undefined: the team cannot be read, or the seat is not on it any more. */
  load: () => Promise<{ crew: CrewFile; me: Member; unplaced: string | undefined } | undefined>
  /** The conversation the session holds now, and whether an id is one of its. */
  sessionId: () => string
  isHeld: (id: string | undefined) => boolean
  /** The ids of the mail this run was started with; undefined in a window. */
  batch: () => Promise<string[] | undefined>
  /** The wish this run works on, of the member that changes Crew. */
  change: string | undefined
  offsetMin: (ts: number) => number
}

/** `typed`: what the boss typed in the turn of the member's own window that runs now. `agent`: a subagent made the call. */
export type NoteBy = { typed: readonly string[]; agent: boolean }

export type MemberNotes = {
  /** The tools. Neither rejects. */
  note: (input: Record<string, unknown>, by: NoteBy) => Promise<string>
  decide: (input: Record<string, unknown>, by: NoteBy) => Promise<string>
  /**
   * What the next prompt typed in the member's own window carries, as entries of context; none where the conversation is
   * new and there is nothing to give, and `entered` is to be called all the same. Undefined: nothing is new, or it cannot
   * be told now, and the next prompt asks again. Always undefined in a run. Never rejects.
   */
  due: () => Promise<{ texts: string[]; entered: () => void } | undefined>
  /** The conversation was compacted: the text that is put back into it. '' or undefined: nothing is. Never rejects. */
  compacted: () => Promise<string | undefined>
  /** Rows were taken off the end of the conversation (`/rewind`), and which lists went with them is not known: the next prompt brings all of it, and the office is told so. Never rejects. */
  rewound: () => Promise<void>
  /** What the line of the turn that ends now says of it, and what to call when that line is on the disk. */
  line: (sessionId: string) => { fields: Pick<WindowLine, 'notes' | 'notesAt' | 'asked'>; written: () => void } | undefined
  /** For the pane of the member's own window: the books and the newest notes, and one book whole. Neither rejects. */
  rows: (crew: CrewFile, unplaced: string | undefined) => Promise<MemoryRows | undefined>
  book: (name: string) => Promise<OpenBook | undefined>
}

type Read = { sessionId: string; digest: string; at: number; asked: string[] }

/** A text as entries of context: whole parts of it, or at least whole lines, as many together as one entry holds. */
export function entriesOf(text: string, most = ENTRY_CHARS): string[] {
  const entries: string[] = []

  const add = (piece: string, gap: string): void => {
    const last = entries.at(-1)

    if (last !== undefined && last.length + gap.length + piece.length <= most) entries[entries.length - 1] = `${last}${gap}${piece}`
    else entries.push(piece)
  }

  for (const part of text === '' ? [] : text.split('\n\n')) {
    if (part.length <= most) add(part, '\n\n')
    // One part alone is more than an entry holds: it goes on in the next one, at a line's end.
    else for (const [nth, line] of part.split('\n').entries()) add(line, nth === 0 ? '\n\n' : '\n')
  }

  return entries
}

/** What is said of a request while nobody is there to do it: it waits in the seat's outbox. */
const NO_OFFICE = 'No office is running: that is done when the crew is open again.'

export function createMemberNotes(at: NotesSeat): MemberNotes {
  const { sys, office, seat, hosted } = at
  let last: NotesLook | undefined
  let rows: { mark: string; value: MemoryRows } | undefined
  // What a prompt of this window, or a compaction, gave a conversation, until a line carries it.
  let told: Read | undefined
  // Conversations that were compacted and could be given nothing: they get all of it with the next prompt.
  const bare = new Set<string>()

  const clock = async (): Promise<Clock> => ({ now: await sys.now(), offsetMin: at.offsetMin })

  async function fresh(crew: CrewFile, unplaced: string | undefined): Promise<NotesLook> {
    last = await readNotes(sys, office, crew, last, unplaced)

    return last
  }

  /** The books of the office; undefined when they cannot be read. */
  async function hostNow(): Promise<HostFile | undefined> {
    const got = await loadHost(sys, office)

    return got.state === 'broken' ? undefined : got.state === 'ok' ? got.host : newHost()
  }

  // -------------------------------------------------------------------------------------------------------------
  // The tools
  // -------------------------------------------------------------------------------------------------------------

  function openOrders(ledger: Ledger): OpenItem[] {
    return openTo(ledger, seat).filter(item => item.kind === 'order' && item.work !== undefined && item.work !== ONBOARD)
  }

  /** The work item a note comes out of: that of the one order this run carries, else of the only open order, else none. */
  async function workNow(orders: readonly OpenItem[]): Promise<string> {
    if (at.change !== undefined) return at.change

    const ids = (await at.batch()) ?? []
    const [first, ...more] = orders.filter(item => ids.includes(item.id))
    const [only, ...others] = orders

    if (first !== undefined && more.length === 0) return first.work ?? ''

    return only !== undefined && others.length === 0 ? (only.work ?? '') : ''
  }

  /** The words of the boss that came with the open orders, as the office keeps them where no model writes. */
  async function saidWith(orders: readonly OpenItem[]): Promise<string[]> {
    const texts = await Promise.all(
      orders.map(async item => {
        const beside = parseJson<{ said?: unknown }>(await sys.read(officePaths(office).itemOrder(item.work ?? '', seat, item.id)))

        return typeof beside?.said === 'string' ? [beside.said] : []
      }),
    )

    return texts.flat()
  }

  async function called(tool: 'note' | 'decide', input: Record<string, unknown>, { typed, agent }: NoteBy): Promise<string> {
    try {
      const team = await at.load()

      if (team === undefined) return 'Not kept: this session is not on the team, or the team file cannot be read right now.'

      const { crew, me, unplaced } = team
      const ledger = await loadLedger(sys, office)
      const orders = openOrders(ledger)
      const service = me.kind === 'service'
      const turn: Turn = { work: await workNow(orders), commit: service && input.says !== undefined ? await shortHead(sys, me.root) : '', by: hosted ? 'mail' : 'boss' }
      // Only a leader's call has words of theirs to prove.
      const words = isSub(crew, seat) ? [...typed, ...(await saidWith(orders))] : []
      const end = await callNotes(sys, office, { tool, input, crew, ledger, seat, typed: words, turn, agent, offsetMin: at.offsetMin, ...(service ? { folder: me.root } : {}), ...(unplaced === undefined ? {} : { unplaced }) }, last)

      if (end.keep === undefined) return end.answer

      await appendOutbox(sys, office, seat, me.tag, keepLine(seat, end.keep))

      return hosted || (await officeAlive(sys, office, await sys.now())) ? end.answer : `${end.answer} ${NO_OFFICE}`
    } catch (error) {
      return `Not kept: ${error instanceof Error ? error.message : String(error)}`
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // What a conversation is given
  // -------------------------------------------------------------------------------------------------------------

  /** What the conversation held now has read, by whoever knows it last: this session, a line the office has not taken, the books, the file of the last compaction. Undefined: nothing. */
  function seenNow(host: HostFile, lines: readonly WindowLine[], given: { sessionId: string; digest: string; at: number } | undefined): { digest: string; at: number } | undefined {
    const now = at.sessionId()

    if (bare.has(now)) return undefined
    if (told !== undefined && told.sessionId === now) return told

    const cursor = host.windows[seat] ?? 0
    const kept = host.seats[seat]?.notesSeen
    const read = [
      ...(kept !== undefined && at.isHeld(kept.sessionId) ? [kept] : []),
      ...lines.flatMap(line => (line.n > cursor && line.notes !== undefined && at.isHeld(line.sessionId) ? [{ digest: line.notes, at: line.notesAt ?? line.ts }] : [])),
    ].sort((a, b) => b.at - a.at)[0]

    // The file says something new only to what is known already: the office takes an entry away when a summary was made
    // that nobody put anything back into.
    return read !== undefined && given !== undefined && at.isHeld(given.sessionId) && given.at > read.at ? (given.digest === '' ? undefined : given) : read
  }

  async function delivery(seen: (host: HostFile) => Promise<{ seen: { digest: string; at: number } | undefined } | undefined>): Promise<Delivered | undefined> {
    // Before anything is read: what is dropped meanwhile is told of with the next prompt.
    const now = await sys.now()
    const team = await at.load()
    const host = await hostNow()
    const known = host === undefined ? undefined : await seen(host)

    if (team === undefined || host === undefined || known === undefined) return undefined

    return deliveryOf(sys, office, { crew: team.crew, ledger: await loadLedger(sys, office), host, look: await fresh(team.crew, team.unplaced), seat, seen: known.seen, now })
  }

  async function due(): Promise<{ texts: string[]; entered: () => void } | undefined> {
    if (hosted) return undefined

    try {
      const sessionId = at.sessionId()
      const found = await delivery(async host => {
        const lines = await readWindow(sys, office, seat)

        // Not known what it has read: nothing is said, and the next prompt asks again.
        return lines === undefined ? undefined : { seen: seenNow(host, lines, await givenBy(sys, office, seat)) }
      })

      if (found === undefined) return undefined

      return {
        texts: entriesOf(found.text),
        entered: () => {
          told = { sessionId, digest: found.digest, at: found.at, asked: found.asked }
          bare.delete(sessionId)
        },
      }
    } catch {
      return undefined
    }
  }

  function compacted(): Promise<string | undefined> {
    return blurred(() => delivery(async () => ({ seen: undefined })))
  }

  async function rewound(): Promise<void> {
    await blurred(async () => undefined)
  }

  /** What the conversation still holds of the lists is not known: `gives` says what is put into it now, and it is written down for the office. */
  async function blurred(gives: () => Promise<Delivered | undefined>): Promise<string | undefined> {
    const sessionId = at.sessionId()
    const found = await gives().catch(() => undefined)

    if (found === undefined) {
      // Nothing was put back: the office and the next prompt are told so.
      told = undefined
      bare.add(sessionId)
    } else {
      told = { sessionId, digest: found.digest, at: found.at, asked: found.asked }
      bare.delete(sessionId)
    }

    try {
      // A member that was let go meanwhile: its folder is cleared, and nothing makes it anew.
      if (found === undefined && (await at.load()) === undefined) return undefined

      await saveGiven(sys, office, seat, { sessionId, digest: found?.digest ?? '', at: found?.at ?? (await sys.now()), ...(found === undefined || found.asked.length === 0 ? {} : { asked: found.asked }) })
    } catch (error) {
      sys.log(`what ${seat} holds of the notes was not written down: ${error instanceof Error ? error.message : String(error)}`)
    }

    return found?.text
  }

  // -------------------------------------------------------------------------------------------------------------
  // The pane of the member's own window
  // -------------------------------------------------------------------------------------------------------------

  async function rowsNow(crew: CrewFile, unplaced: string | undefined): Promise<MemoryRows | undefined> {
    try {
      const found = await fresh(crew, unplaced)
      const time = await clock()
      const mark = rowsMark(found, crew, unplaced, time)

      if (rows?.mark !== mark) rows = { mark, value: memoryRows(found, crew, unplaced, time) }

      return rows.value
    } catch {
      return undefined
    }
  }

  async function book(name: string): Promise<OpenBook | undefined> {
    const team = await at.load().catch(() => undefined)

    return team === undefined ? undefined : openBook(sys, office, team.crew, (await fresh(team.crew, team.unplaced)).memory, name, await clock())
  }

  return {
    note: (input, by) => called('note', input, by),
    decide: (input, by) => called('decide', input, by),
    due,
    compacted,
    rewound,
    line: sessionId => {
      const mine = told

      if (hosted || mine === undefined || mine.sessionId !== sessionId) return undefined

      return {
        fields: { notes: mine.digest, notesAt: mine.at, ...(mine.asked.length === 0 ? {} : { asked: mine.asked }) },
        written: () => {
          if (told === mine) told = undefined
        },
      }
    },
    rows: rowsNow,
    book,
  }
}
