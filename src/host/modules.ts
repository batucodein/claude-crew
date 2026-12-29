// Positions and submanagers in the office (PROTOCOL 21): what changes a position, what follows from it in the books and in
// the queues, and who is told. The rules are src/core/circles.ts; what stands here are the steps around them, and the
// order in which files are written.
//
// Three things hold for every step. The positions are written before what follows from them. Whatever a step leaves
// half done, because the office ended in it, is found again at the next look from the books alone (`parts`): work of a
// giver that is gone, a submanager without a part in an item its members work on. And a failed write is told and passed:
// nothing here may stop mail.
//
// Nobody is sent a message about where it stands: a seat reads that at the head of its next mail (PROTOCOL 22). What goes
// out from here is about work, as notices that wake nobody.

import { closeAgain, closeAsk, closesNow } from '../core/asks'
import type { Ask } from '../core/asks'
import { askInstead, ended, gaveOf, giverOf, isSub, leadName, leadOf, membersOf, needsPart, opened, passOn, put, stillWork, subsOf, superiorOf, workersOf } from '../core/circles'
import { deskHead, handRefusal, moveRefusal, readHand, readHire, readMove, readSubmanager, submanagerRefusal, underRefusal } from '../core/commands'
import { addSub, findMember, isOpenWork, openWork, raiseBudget } from '../core/config'
import { dropSeat, firstPart, orderOf } from '../core/ledger'
import { join } from '../core/paths'
import { canLead } from '../core/schedule'
import { andList, clip, firstLine, parseJson, utcDay, uuid } from '../core/text'
import { MANAGER, OFFICE, ONBOARD } from '../core/types'
import type { Below, CrewFile, Envelope, HostFile, Ledger, Member, Modules, OpenItem, PlanInput, Ready, ReportStatus, SeatStats, Sys } from '../core/types'
import type { MemoryRows } from '../core/view'
import { appendOutbox, continueOutbox, officePaths, readOutbox, seatAgain } from '../io/office'
import { waiting as inTrash } from './remove'

/** What it needs of the office it belongs to. Everything is called under the office's mutex. */
export type ModulesPort = {
  sys: Sys
  office: string
  /** What the scheduler is given: the team and the books as they are now. */
  input: () => PlanInput
  /** The team changed: kept in memory, written with the next `save`. */
  setCrew: (next: CrewFile) => void
  /** These fields of the office's state are others now: kept in memory, written with the next `save`. */
  change: (patch: Partial<HostFile>) => void
  /** Writes what changed: crew.json first, then the office's state. */
  save: () => Promise<void>
  /** Writes the file of positions and keeps them with the team. */
  place: (next: Modules) => Promise<void>
  /** The path of a file of positions that is there and cannot be read. */
  unplaced: () => string | undefined
  /** The office wrote mail of its own, or changed a queue: it looks once more. `mail`: it wrote some. */
  again: (mail: boolean) => void
  /** The figures of a seat that has never run. */
  zero: () => SeatStats
  /** What the memory holds for a module that is gone and gives to nobody any more. */
  unread: (module: string) => Promise<string[]>
  /** The registry row and the window script of a new seat. */
  settled: (member: Member) => Promise<void>
  trouble: (what: string, error: unknown) => void
}

/** More messages for a work item, for each submanager that gets its first part in it. */
const PART_BUDGET = 20
/** How much of the boss's words goes along with an order, and how many of their prompts are kept of one work item. */
const MAX_SAID = 4000
const MAX_WORDS = 20
/** How many notes a line names. */
const MAX_REFS = 12
/** `work` of an order a submanager gives out of a talk in its own window, before the office has opened an item for it. */
const TALK = /^talk-([a-z0-9]{1,40})$/

/** Whoever leads, at the start of a sentence: `The manager`, or a submanager's name as it is. */
const Lead = (lead: string): string => (lead === MANAGER ? 'The manager' : lead)

/** What the boss typed that a work item goes back to, as its file holds it (`officePaths.itemWords`). */
type Words = { at: number; text: string }

function wordsIn(raw: unknown): Words[] {
  return Array.isArray(raw) ? raw.flatMap(one => (typeof one === 'object' && one !== null && typeof (one as Words).text === 'string' && (one as Words).text.trim() !== '' ? [{ at: Number((one as Words).at) || 0, text: (one as Words).text }] : [])) : []
}

/** The newest of these prompts, as many whole ones as fit, oldest first. One that is longer than all the room is cut. */
export function saidOf(words: readonly Words[]): string {
  const kept: string[] = []
  let room = MAX_SAID

  for (const { text } of [...words].reverse()) {
    const one = text.trim()
    const cost = one.length + (kept.length === 0 ? 0 : 2)

    if (cost > room) {
      if (kept.length === 0) kept.push(clip(one, MAX_SAID))
      break
    }

    kept.unshift(one)
    room -= cost
  }

  return kept.join('\n\n')
}

/** A report to a submanager as it is kept beside its copy, for the lines under the submanager's own. */
type Filed = { to: string; status: ReportStatus; first: string; at: number }

function filedOf(raw: unknown): Filed | undefined {
  const { to, status, first, at } = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Record<keyof Filed, unknown>>

  return typeof to === 'string' && (status === 'done' || status === 'blocked' || status === 'partial') ? { to, status, first: typeof first === 'string' ? first : '', at: typeof at === 'number' ? at : 0 } : undefined
}

/** What goes along with an order: what is not in its text and is gone with the outbox of a giver that goes. */
type Beside = Pick<Envelope, 'attach' | 'with' | 'said'>

const strings = (raw: unknown): string[] => (Array.isArray(raw) ? raw.filter((one): one is string => typeof one === 'string' && one !== '') : [])

function besideOf(raw: unknown): Beside | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined

  const { attach, with: cards, said } = raw as Record<string, unknown>

  return { ...(strings(attach).length === 0 ? {} : { attach: strings(attach) }), ...(strings(cards).length === 0 ? {} : { with: strings(cards) }), ...(typeof said === 'string' && said !== '' ? { said } : {}) }
}

/**
 * `HostFile.stood` for this team: each member under a submanager, and each that was under one, with whom it stood under
 * before. The same object when nothing changed. A member that is off the team leaves it.
 */
export function stoodNow(crew: CrewFile, stood: HostFile['stood'] = {}): NonNullable<HostFile['stood']> {
  const next: NonNullable<HostFile['stood']> = {}

  for (const name of workersOf(crew)) {
    const lead = leadOf(crew, name)
    const had = Object.hasOwn(stood, name) ? stood[name] : undefined

    if (had?.lead === lead) next[name] = had
    else if (had !== undefined || lead !== MANAGER) next[name] = { lead, was: had?.lead ?? MANAGER }
  }

  const same = Object.keys(next).length === Object.keys(stood).length && Object.entries(next).every(([name, one]) => stood[name] === one)

  return same ? stood : next
}

/** The counts of the books without those that name this seat: a name that is used again begins with none. What every item was charged stays. */
export function countsAgain(ledger: Ledger, seat: string): Ledger {
  const without = (table: Record<string, number>, parts: (key: string) => string[]): Record<string, number> => Object.fromEntries(Object.entries(table).filter(([key]) => !parts(key).includes(seat)))
  const scopes = Object.fromEntries(
    Object.entries(ledger.scopes).map(([scope, stats]) => [
      scope,
      { ...stats, asks: without(stats.asks, key => key.split('|')), tells: without(stats.tells, key => key.split('>')), escalations: without(stats.escalations, key => [key]), orders: without(stats.orders, key => key.split('>')) },
    ]),
  )

  return { ...ledger, scopes }
}

export function createModules(port: ModulesPort) {
  const { sys, office } = port
  const paths = officePaths(office)
  // The positions as they were last read well, for the mail of a moment in which their file cannot be read.
  let known: Modules | undefined
  // When a work item that somebody still works on was last answered with their names. Memory of the process: a new office asks once more.
  const asked: Record<string, number> = {}
  // Parts that were given and are not in the books yet: once each, or a line that is not taken in would be written again at every look.
  const parted = new Set<string>()

  const crew = (): CrewFile => port.input().crew
  const host = (): HostFile => port.input().host
  const isHere = (name: string): boolean => name === MANAGER || findMember(crew(), name) !== undefined

  // -------------------------------------------------------------------------------------------------------------
  // Who is told
  // -------------------------------------------------------------------------------------------------------------

  /** One line of the office's own for a seat, with its next mail or the manager's next turn. `wake`: somebody has to act on it, and nothing else will wake that seat. `re`: the order it is about; it is not read any more once that order is closed (`live` in src/core/ledger.ts). Never throws. */
  async function tell(to: string, text: string, { work, re, wake = false }: { work?: string; re?: string; wake?: boolean } = {}): Promise<void> {
    if (!isHere(to)) return

    try {
      await appendOutbox(sys, office, OFFICE, 'o', { from: OFFICE, to, kind: 'notice', ...(work === undefined ? {} : { work }), ...(re === undefined ? {} : { re }), ...(wake ? { urgent: true } : { quiet: true as const }), text })
      port.again(true)
    } catch (error) {
      port.trouble(`${to} could not be told: ${firstLine(text, 80)}`, error)
    }
  }

  /** This seat wrote the order itself, whoever leads it by now: an id begins with the tag of its writer. */
  const wrote = (seat: string, item: OpenItem): boolean => item.id.replace(/\d+$/, '') === findMember(crew(), seat)?.tag
  const orderPath = (item: Pick<OpenItem, 'id' | 'to' | 'work'>): string => ['work', item.work ?? '', 'orders', `${item.to}-${item.id}.md`].join('/')

  /** The files of a work item's reports, by name; empty when there are none, or they cannot be listed. */
  async function reportsIn(work: string): Promise<string[]> {
    return (await sys.list(join(paths.workDir(work), 'reports'))).filter(entry => entry.kind === 'file').map(entry => entry.name)
  }

  /** What whoever leads a piece from now on has to know of it: that the member works on it, its order, and what it has reported. `own`: it gave that order itself, out of a talk in its window. */
  async function pieceLine(item: OpenItem, { already = false, own = false } = {}): Promise<string> {
    const mine = new RegExp(`^${item.to}-[a-z]+\\d+\\.md$`)
    const reports = (await reportsIn(item.work ?? '')).filter(name => mine.test(name)).map(name => ['work', item.work ?? '', 'reports', name].join('/'))

    return [
      own ? `You gave ${item.to} ${item.work ?? ''} (${orderPath(item)}): its report comes to you.` : `${item.to} works on ${item.work ?? ''}${already ? ' already' : ''} (${orderPath(item)}) and reports to you now.`,
      ...(reports.length === 0 ? [] : [`It has reported: ${reports.join(', ')}.`]),
      ...(item.state === undefined ? [] : [`Its last report says ${item.state}: it waits for you.`]),
    ].join(' ')
  }

  /** An order of the manager that the office writes: a submanager leads work in this item, and has to have a part in it. `wake`: as in `tell`. Rejects when it cannot be written. */
  async function part(to: string, work: string, text: string, wake = false): Promise<void> {
    await appendOutbox(sys, office, OFFICE, 'o', { from: MANAGER, to, kind: 'order', work, text, auto: true, ...(wake ? {} : { quiet: true as const }) })
    port.again(true)
  }

  // -------------------------------------------------------------------------------------------------------------
  // The queues
  // -------------------------------------------------------------------------------------------------------------

  /** Mail that has another reader goes to that one: what waits for the old one, and what its sender has yet to let go. */
  function reroute(from: string, reader: (env: Envelope) => string | undefined): Envelope[] {
    const { pending, outgoing } = host()
    const moved: Envelope[] = []
    const kept = (pending[from] ?? []).filter(env => {
      const to = reader(env)

      if (to === undefined || to === from) return true

      moved.push({ ...env, to })

      return false
    })
    const next = { ...pending, [from]: kept }

    for (const env of moved) next[env.to] = [...(next[env.to] ?? []).filter(one => one.id !== env.id), env]

    const away = Object.fromEntries(
      Object.entries(outgoing).map(([owner, queue]) => [
        owner,
        queue.map(env => {
          const to = env.to === from ? reader(env) : undefined

          if (to === undefined || to === from) return env

          const one = { ...env, to }

          moved.push(one)

          return one
        }),
      ]),
    )

    if (moved.length > 0) port.change({ pending: next, outgoing: away })

    return moved
  }

  /** A question as its asker wrote it: where it still waits, else from the asker's outbox; of one that is in neither its first line. */
  async function questionOf(item: OpenItem): Promise<Envelope> {
    const { pending, outgoing } = host()
    const waits = [...Object.values(pending), ...Object.values(outgoing)].flat().find(env => env.id === item.id)
    const written = waits ?? (await readOutbox(sys, office, item.from, [utcDay(item.ts)])).find(env => env.id === item.id && env.kind === item.kind)

    return written ?? { id: item.id, n: 0, ts: item.ts, from: item.from, to: item.to, kind: item.kind, text: item.first, ...(item.work === undefined ? {} : { work: item.work }) }
  }

  /** The questions that have another reader than before go into that one's queue, also those that were read already. */
  async function questionsFollow(before: readonly OpenItem[], passed?: string): Promise<void> {
    for (const item of host().ledger.open) {
      const was = item.kind === 'escalate' ? before.find(one => one.id === item.id) : undefined

      if (was === undefined || was.to === item.to) continue

      const moved = reroute(was.to, env => (env.id === item.id ? item.to : undefined))
      const env = moved[0] ?? { ...(await questionOf(item)), to: item.to }

      // One that its sender has yet to let go stays there: it leaves with the rest of that run.
      if (Object.values(host().outgoing).some(queue => queue.some(one => one.id === item.id))) continue

      const { pending } = host()

      port.change({ pending: { ...pending, [item.to]: [...(pending[item.to] ?? []).filter(one => one.id !== item.id), { ...env, ...(passed === undefined ? {} : { passed }) }] } })
    }
  }

  /** What stands beside the copy of a report that has another reader now. Never throws. */
  async function refiled(moved: readonly Envelope[]): Promise<void> {
    try {
      for (const env of moved) if (env.kind === 'report') await filed(env)
    } catch (error) {
      port.trouble('whom a report went to could not be noted', error)
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // Work that has another giver
  // -------------------------------------------------------------------------------------------------------------

  type Piece = { item: OpenItem; from: string; to: string; anew: boolean }

  /**
   * After the books changed: the reports and the questions about each piece go to whoever leads it now, and whoever led it,
   * leads it, or works on it is told (PROTOCOL 21). `already`: the manager gave the submanager its part a moment ago, and that
   * order wakes it. `first`: done when the books and the queues are right, before anybody is told.
   */
  async function changedHands(before: readonly OpenItem[], how: { already?: boolean; first?: () => Promise<void> } = {}): Promise<Piece[]> {
    const pieces: Piece[] = []

    for (const item of host().ledger.open) {
      const was = item.kind === 'order' && item.work !== undefined ? before.find(one => one.kind === 'order' && one.to === item.to && one.work === item.work) : undefined

      if (was !== undefined && giverOf(was) !== giverOf(item)) pieces.push({ item, from: giverOf(was), to: giverOf(item), anew: was.id !== item.id })
    }

    await questionsFollow(before)

    for (const { item, from, to } of pieces) await refiled(reroute(from, env => (env.kind === 'report' && env.from === item.to && env.work === item.work ? to : undefined)))

    const unread = new Set(pieces.filter(({ item, from }) => takenBack(from, item.work ?? '')).map(({ item, from }) => `${from} ${item.work ?? ''}`))

    await how.first?.()

    for (const { item, from, to, anew } of pieces) {
      const work = item.work ?? ''

      // Of what it never read there is nothing to say.
      if (!unread.has(`${from} ${work}`)) await tell(from, to === MANAGER ? `The manager took over ${work} of ${item.to}.` : `${to} leads ${work} of ${item.to} now.`, { work })
      // An order that takes a piece over says all of that itself.
      if (anew) continue
      // An order it has yet to read says itself whom it is from.
      if (item.deliveredAt !== undefined || (host().inflight[item.to] ?? []).includes(item.id)) await tell(item.to, `${work} is led by ${leadName(to)} now: your report goes there.`, { work, re: item.id })
      if (needsPart(crew(), host().ledger, to, work)) continue

      await tell(to, await pieceLine(item, { already: how.already === true }), { work, wake: how.already !== true && stuck(item, to) })
    }

    return pieces
  }

  /**
   * A submanager got its part in an item from the office, for pieces it was handed, and somebody else leads them again
   * before it has read of them: the part goes, and the lines about it. Nothing is left to do there, and nothing would wake
   * it: the item would wait for its report for good.
   */
  function takenBack(sub: string, work: string): boolean {
    const { ledger, pending, outgoing } = host()
    const own = orderOf(ledger, work, sub)
    const waits = pending[sub] ?? []
    const mail = waits.find(env => env.id === own?.id)
    const mine = [...waits, ...Object.values(outgoing).flat().filter(env => env.to === sub)].filter(env => env.work === work)

    if (own === undefined || own.deliveredAt !== undefined || mail?.auto !== true || mine.some(env => env.quiet !== true) || gaveOf(ledger, sub).some(item => item.work === work)) return false

    port.change({ ledger: { ...ledger, open: ledger.open.filter(item => item.id !== own.id) }, pending: { ...pending, [sub]: waits.filter(env => env.work !== work) } })

    return true
  }

  /** A member has said that it cannot go on, or not whole, and no report of it waits for whoever leads it now: whoever led it before has read that, and nothing else would wake the new one, the manager neither. */
  function stuck(item: OpenItem, lead: string): boolean {
    const { pending, outgoing } = host()

    return item.state !== undefined && ![...(pending[lead] ?? []), ...Object.values(outgoing).flat()].some(env => env.kind === 'report' && env.to === lead && env.from === item.to && env.work === item.work)
  }

  /**
   * Every submanager that leads work in an item has a part of its own there, given in the manager's name: a report would
   * else end at somebody nobody expects anything of, and the submanager could not report either. Worked out from the books
   * and never written with them: whichever of the two an office that ends in the middle got to, the other follows.
   */
  async function giveParts(): Promise<void> {
    const { ledger } = host()
    const open = subsOf(crew()).flatMap(sub => {
      const gave = gaveOf(ledger, sub)

      return [...new Set(gave.flatMap(item => (item.work === undefined ? [] : [item.work])))].filter(work => isOpenWork(crew(), work) && needsPart(crew(), ledger, sub, work)).map(work => ({ key: `${sub} ${work}`, sub, work, mine: gave.filter(item => item.work === work) }))
    })

    for (const key of parted) if (!open.some(one => one.key === key)) parted.delete(key)

    for (const { key, sub, work, mine } of open) {
      if (parted.has(key)) continue

      try {
        await part(sub, work, (await Promise.all(mine.map(item => pieceLine(item, { own: wrote(sub, item) })))).join('\n'), mine.some(item => stuck(item, sub)))
        parted.add(key)
      } catch (error) {
        port.trouble(`${sub} could not be given its part in ${work}`, error)
      }
    }
  }

  /**
   * What a change of position, the mail so far, a hand in a file, an older Crew or an office that ended left to be done.
   * Twice at every look: before any mail is read, since a report that is on its way closes a piece, and then nothing in
   * the books says any more who led it; and before the office reads its own mail, for an order out of a talk in a
   * submanager's window that was read a moment ago.
   */
  async function parts(): Promise<void> {
    if (port.unplaced() !== undefined) return

    await strays()
    await giveParts()
  }

  // -------------------------------------------------------------------------------------------------------------
  // The boss's words, and what the office keeps of orders and reports besides their copies
  // -------------------------------------------------------------------------------------------------------------

  /** What the boss typed goes to a work item's: once each, the newest twenty. Never throws. */
  async function addWords(work: string, texts: readonly string[], at: number): Promise<void> {
    if (texts.length === 0) return

    try {
      const have = wordsIn(parseJson(await sys.read(paths.itemWords(work))))
      const fresh = texts.map(text => text.trim()).filter((text, n, all) => text !== '' && all.indexOf(text) === n && !have.some(one => one.text === text))

      if (fresh.length > 0) await sys.write(paths.itemWords(work), `${JSON.stringify([...have, ...fresh.map(text => ({ at, text }))].slice(-MAX_WORDS), null, 2)}\n`)
    } catch (error) {
      port.trouble(`what the boss typed could not be noted in ${work}`, error)
    }
  }

  /** Of a report to a submanager: whom it went to, how it ended, its first line. */
  async function filed(env: Envelope): Promise<void> {
    if (env.work === undefined || env.work === ONBOARD || env.status === undefined || !isSub(crew(), env.to)) return

    const row: Filed = { to: env.to, status: env.status, first: firstLine(env.text, 160), at: env.ts }

    await sys.write(paths.itemReport(env.work, env.from, env.id), `${JSON.stringify(row)}\n`)
  }

  /** The names of the files the office keeps of a work item; of all of them, without one. */
  async function itemFiles(work?: string): Promise<string[]> {
    const names = (await sys.list(paths.itemsDir)).filter(entry => entry.kind === 'file').map(entry => entry.name)

    return work === undefined ? names : names.filter(name => name.startsWith(`${work}.`))
  }

  /** Nobody works on these items any more: what was kept of them goes. Never throws. */
  async function dropItems(works: readonly string[]): Promise<void> {
    try {
      for (const name of works.length === 0 ? [] : await itemFiles()) if (works.some(work => name.startsWith(`${work}.`))) await sys.remove(join(paths.itemsDir, name))
    } catch (error) {
      port.trouble('what was kept of a closed work item could not be deleted', error)
    }
  }

  /** What a submanager's members reported to it in an item: the newest of each. */
  async function belowOf(sub: string, work: string): Promise<Below[]> {
    const newest = new Map<string, { row: Below; at: number }>()

    for (const file of await itemFiles(work)) {
      const [, seat = '', id = ''] = /\.report\.([a-z][a-z0-9-]*)-([a-z]+\d+)\.json$/.exec(file) ?? []
      const one = seat === '' ? undefined : filedOf(parseJson(await sys.read(join(paths.itemsDir, file))))

      if (one === undefined || one.to !== sub || (newest.get(seat)?.at ?? -1) > one.at) continue

      newest.set(seat, { at: one.at, row: { seat, status: one.status, first: one.first, file: ['work', work, 'reports', `${seat}-${id}.md`].join('/') } })
    }

    return [...newest.values()].sort((a, b) => a.at - b.at).map(one => one.row)
  }

  // -------------------------------------------------------------------------------------------------------------
  // One envelope is taken in
  // -------------------------------------------------------------------------------------------------------------

  /** The team mail is judged by. While the file of positions cannot be read, by those that were known last: an order that was sent a moment before must not be lost over it. */
  function judges(): CrewFile {
    const now = crew()

    if (port.unplaced() === undefined) return now

    const last = known ?? Object.entries(host().stood ?? {}).reduce<Modules>((all, [name, { lead }]) => (lead === MANAGER ? all : { ...all, [lead]: [...(all[lead] ?? []), name] }), {})

    return Object.keys(last).length === 0 ? now : { ...now, modules: last }
  }

  /** What is to be done with one envelope as it was written: whom it is for and which work it is about by now, the team it is judged by, and what is kept once it was found good. `opens`: a work item is opened for it. */
  type Arriving = { env: Envelope; crew: CrewFile; good: () => void; opens?: true }

  function arriving(owner: string, line: Envelope): Arriving {
    const now = judges()
    const written = sentAfter(line, now) ? withoutWork(line) : line
    const mark = written.kind === 'order' && isSub(now, owner) ? TALK.exec(written.work ?? '')?.[1] : undefined

    if (mark !== undefined) return ofTalk(owner, mark, written, now)
    if (written.kind !== 'report' && written.kind !== 'escalate') return { env: written, crew: now, good: () => undefined }

    // Who reads a report or a question is looked up now, not when it was written: the piece may have another giver.
    return { env: { ...written, to: superiorOf(crew(), host().ledger, written.from, written.work) }, crew: now, good: () => undefined }
  }

  /**
   * A member wrote about an item in which its piece was closed meanwhile: its submanager is through, and that closes what the
   * member had left `partial` or `blocked`. The rules of mail would refuse the line, and its sender was told it is sent: it
   * goes on without the item, to whom the member stands under.
   */
  function sentAfter({ kind, from, work }: Envelope, team: CrewFile): boolean {
    if (work === undefined || (kind !== 'ask' && kind !== 'tell' && kind !== 'escalate') || subsOf(team).length === 0 || findMember(team, from) === undefined || !isOpenWork(team, work)) return false

    return !host().ledger.open.some(item => item.to === from && item.work === work && (item.kind === 'order' || item.kind === 'ask'))
  }

  function withoutWork({ work: _closed, ...rest }: Envelope): Envelope {
    return rest
  }

  /** An order out of a talk the boss had with a submanager in its own window: the office opens the work item, once for each talk. */
  function ofTalk(owner: string, mark: string, written: Envelope, now: CrewFile): Arriving {
    const key = `${owner}:${mark}`
    const had = host().talks?.[key]

    if (had !== undefined && isOpenWork(now, had)) return { env: { ...written, work: had }, crew: now, good: () => undefined }

    const title = clip(firstLine(written.said ?? written.text, 80), 80)
    // An office that ended after it wrote the team and before it wrote its books reads the line again: the item is there.
    const there = now.works.find(work => work.closedAt === null && work.openedAt === written.ts && work.title === title.replace(/\s+/g, ' ').trim())
    const made = there === undefined ? openWork(now, title, written.ts) : { crew: now, work: there }
    const { id } = made.work

    return {
      env: { ...written, work: id },
      crew: made.crew,
      opens: true,
      good: () => {
        if (there === undefined) port.setCrew({ ...crew(), works: made.crew.works, nextWork: made.crew.nextWork })
        port.change({ talks: { ...host().talks, [key]: id } })
      },
    }
  }

  /** Before it is counted: the first order of the manager to a submanager in an item gives that item more messages, or this order could be the one that uses them up. The team to count by. */
  function raised(env: Envelope, judge: CrewFile): CrewFile {
    if (env.work === undefined || !firstPart(host().ledger, env, judge) || orderOf(host().ledger, env.work, env.to) !== undefined) return judge

    const more = raiseBudget(crew(), env.work, PART_BUDGET)

    if ('error' in more) return judge

    port.setCrew(more)

    return { ...judge, works: more.works }
  }

  /** What goes along with an envelope that is in the books: the boss's words under an order, the members' reports under a submanager's. What has to outlive the outbox it came from is kept with the work item. Never throws. */
  async function carried(owner: string, env: Envelope, judge: CrewFile): Promise<Envelope> {
    if (env.work === undefined || env.work === ONBOARD) return env

    const { work } = env

    try {
      if (env.kind === 'order' && (isSub(judge, env.to) || isSub(judge, env.from))) {
        // Out of a submanager's own window: these are words of theirs about this item too.
        if (env.said !== undefined) await addWords(work, [env.said], env.ts)

        const said = env.said ?? saidOf(wordsIn(parseJson(await sys.read(paths.itemWords(work)))))
        const full: Envelope = said === '' ? env : { ...env, said }

        await sys.write(paths.itemOrder(work, env.to, env.id), `${JSON.stringify({ ...(full.attach === undefined ? {} : { attach: full.attach }), ...(full.with === undefined ? {} : { with: full.with }), ...(full.said === undefined ? {} : { said: full.said }) })}\n`)

        return full
      }

      if (env.kind === 'report') await filed(env)

      if (env.kind === 'report' && owner === env.from && isSub(judge, env.from)) {
        const below = await belowOf(env.from, work)

        return below.length === 0 ? env : { ...env, below }
      }
    } catch (error) {
      port.trouble(`what goes along with #${env.id} could not be written`, error)
    }

    return env
  }

  /** After an envelope was put into a queue: `before` is what was open before it was counted. Whoever has to know what it changed is told. */
  async function taken(owner: string, arrived: Arriving, env: Envelope, before: readonly OpenItem[]): Promise<void> {
    if (env.work === undefined) return

    // A submanager is through, and a member it asked again in the same moment has said nothing: that piece is the manager's now.
    if (env.kind === 'report') return void (await changedHands(before))
    if (env.kind !== 'order') return

    const { work } = env

    // The manager gave a submanager a part: what it had begun there with that submanager's members went along.
    const pieces = await changedHands(before, { already: isSub(crew(), env.to) })

    if (arrived.opens === true) await tell(MANAGER, `The boss gave ${env.from} work in its own window: ${work} "${firstLine(env.said ?? env.text, 80)}"`, { work })

    const lead = leadOf(crew(), env.to)

    // It stepped in for one service of a module.
    if (owner === MANAGER && lead !== MANAGER && !pieces.some(one => one.from === lead)) await tell(lead, `The manager gave ${env.to} work in ${work}: "${firstLine(env.text, 80)}"`, { work })
  }

  // -------------------------------------------------------------------------------------------------------------
  // Every look
  // -------------------------------------------------------------------------------------------------------------

  /** Work whose giver leads no module any more, and questions to such a one, go to whom the member stands under. Before the books forget a seat that is gone. */
  async function strays(): Promise<void> {
    if (port.unplaced() !== undefined) return

    const { ledger } = host()
    const leads = new Set([MANAGER, ...subsOf(crew())])
    const lost = ledger.open.filter(item => item.kind === 'order' && !leads.has(giverOf(item)) && findMember(crew(), item.to) !== undefined)
    let next = ledger

    for (const item of lost) next = passOn(next, [item.id], leadOf(crew(), item.to)).ledger
    for (const item of next.open) if (item.kind === 'escalate' && !leads.has(item.to) && findMember(crew(), item.from) !== undefined) next = askInstead(next, [item.id], superiorOf(crew(), next, item.from, item.work))

    if (next === ledger) return

    port.change({ ledger: next })
    await changedHands(ledger.open)
    port.again(false)
  }

  /** What the office keeps of the positions it acted on, brought in line once a look: a file that a hand changed is found the same way as a change of its own. */
  function look(): void {
    if (port.unplaced() !== undefined) return

    known = crew().modules

    const { stood, talks } = host()
    const now = stoodNow(crew(), stood)

    if (now !== stood && (stood !== undefined || Object.keys(now).length > 0)) port.change({ stood: now })

    // Of an item that is closed no further order of the same talk is expected.
    const open = Object.entries(talks ?? {}).filter(([, work]) => isOpenWork(crew(), work))

    if (talks !== undefined && open.length !== Object.keys(talks).length) port.change({ talks: Object.fromEntries(open) })
  }

  /** The action `pass`: what a submanager did not answer, or cannot, goes to the manager with its name. */
  async function pass(seat: string, ids: readonly string[]): Promise<void> {
    const { ledger } = host()

    port.change({ ledger: askInstead(ledger, ids, MANAGER) })
    await questionsFollow(ledger.open, seat)

    const moved = reroute(seat, env => (ids.includes(env.id) ? MANAGER : undefined))
    const { pending } = host()

    if (moved.length > 0) port.change({ pending: { ...pending, [MANAGER]: (pending[MANAGER] ?? []).map(env => (moved.some(one => one.id === env.id) ? { ...env, passed: seat } : env)) } })

    port.again(false)
  }

  // -------------------------------------------------------------------------------------------------------------
  // Changes of position
  // -------------------------------------------------------------------------------------------------------------

  const unread = (): string | undefined => {
    const path = port.unplaced()

    return path === undefined ? undefined : `positions unreadable: ${path}`
  }

  /** `W-3 stays with sales: /crew hand orders W-3.` for each open piece of these members that somebody else gave than whom they stand under. */
  function staying(names: readonly string[], team: CrewFile): string[] {
    return host().ledger.open.flatMap(item => {
      const { work } = item

      if (item.kind !== 'order' || work === undefined || work === ONBOARD || !names.includes(item.to) || giverOf(item) === leadOf(team, item.to)) return []

      return [`${work}${names.length === 1 ? '' : ` of ${item.to}`} stays with ${leadName(giverOf(item))}: /crew hand ${item.to} ${work}.`]
    })
  }

  /** Why this name has no room yet: files of whoever had it before are still there, and would be taken for the new one's, or deleted with the old one's. What a command that was cut off left of this one is not in the way. */
  async function inTheWay(name: string): Promise<string | undefined> {
    const files = async (folder: string, mine: RegExp): Promise<string[]> => (await sys.list(folder)).filter(entry => mine.test(entry.name)).map(entry => join(folder, entry.name))
    const there = [
      ...(await files(paths.member(name), /^(?!JOB\.md$|\.keep$)/)),
      ...(await files(paths.desk(name), /./)),
      ...(await files(paths.notes(name), /./)),
      ...(await files(paths.outboxDir(name), /\.jsonl$/)),
      ...((await sys.there(paths.card(name))) === true ? [paths.card(name)] : []),
    ]
    const old = crew().retired.some(one => one.name === name)

    if ((await inTrash(sys, office)).some(one => one.note?.name === name)) return `files of the ${name} before are still being deleted: /crew fire ${name} finishes it`

    return there[0] === undefined ? undefined : `${there[0]} is there already${old ? `, from the ${name} before: /crew fire ${name} deletes what is left of it` : ': move it away first'}`
  }

  /**
   * `/crew submanager <name> [member,…]`. What is left of a seat that had the name before goes first, while nobody has it;
   * then the module is opened, then the seat is there, then its members stand under it. Cut off anywhere, the same
   * command does the rest, or the submanager is there with nobody under it.
   */
  async function submanager(name: string, members: readonly string[]): Promise<string> {
    const team = crew()
    const refused = unread() ?? submanagerRefusal(team, name, members) ?? (await inTheWay(name))

    if (refused !== undefined) return refused

    const made = addSub(team, { name, office, sessionId: uuid(), now: await sys.now() })

    if ('error' in made) return made.error

    const { member } = made
    const before = seatAgain(host(), member.name)
    const { [member.name]: _stood, ...stood } = before.stood ?? {}

    await continueOutbox(sys, office, member.name, before.ledger.seq[member.name] ?? 0)
    port.change({ ...before, ...(before.stood === undefined ? {} : { stood }), ledger: countsAgain(before.ledger, member.name), seats: { ...before.seats, [member.name]: { ...port.zero(), sessionUsd: 0 } }, directory: before.directory + 1 })
    await port.save()
    // A folder is there once it holds a file: its sessions start in the one, and are given the other.
    await sys.write(join(member.root, 'JOB.md'), `${member.job ?? ''}\n`)
    await sys.write(join(office, 'work', '.keep'), '')
    await port.place(opened(team, member.name))
    port.setCrew(made.crew)
    await port.save()
    if (members.length > 0) await port.place(put(crew(), [...members], member.name))
    await port.settled(member)

    const names = membersOf(crew(), member.name)

    return [`${member.name} leads ${names.length === 0 ? `nobody yet: /crew move <member,…> ${member.name}` : andList(names)}.`, 'It costs nothing until its first work.', ...staying(names, crew())].join(' ')
  }

  /** `/crew move <member,…> <submanager|manager>`. One thing is written: the positions. */
  async function move(members: readonly string[], to: string): Promise<string> {
    const refused = unread() ?? moveRefusal(crew(), members, to)

    if (refused !== undefined) return refused

    await port.place(put(crew(), members.filter(name => leadOf(crew(), name) !== to), to))

    return [`${andList(members)} ${members.length === 1 ? 'stands' : 'stand'} under ${leadName(to)}.`, ...staying(members, crew())].join(' ')
  }

  /** `/crew hand <member> <W>`: the piece is led by whom the member stands under. */
  async function hand(member: string, work: string): Promise<string> {
    const refused = unread() ?? handRefusal(crew(), host().ledger, member, work)

    if (refused !== undefined) return refused

    const { ledger } = host()
    const to = leadOf(crew(), member)
    const ids = ledger.open.filter(item => item.kind === 'order' && item.to === member && item.work === work).map(item => item.id)

    port.change({ ledger: passOn(ledger, ids, to).ledger })
    await changedHands(ledger.open, { first: port.save })

    return `${Lead(to)} leads ${work} of ${member} now.`
  }

  /** A seat that is made with a hire, with its position: the positions are written first. A list of an earlier hire that was cut off does not count. */
  async function hired(made: CrewFile, name: string, under: string | undefined): Promise<CrewFile> {
    if (port.unplaced() !== undefined || (under === undefined && leadOf(made, name) === MANAGER)) return made

    const modules = put(made, [name], under ?? MANAGER)

    await port.place(modules)

    return { ...made, modules }
  }

  /**
   * A member that is off the team stands in no submanager's list any more: the file is one that a hand may read and change.
   * Nothing depends on it (whoever has no seat stands nowhere), so a write that fails stops nothing. The list of a module
   * that is gone keeps the name: it says whom the notes and decisions of that time mean.
   */
  async function unlisted(name: string): Promise<void> {
    const { modules } = crew()

    if (port.unplaced() !== undefined || modules === undefined || !subsOf(crew()).some(sub => modules[sub]?.includes(name) === true)) return

    try {
      await port.place(put(crew(), [name], MANAGER))
    } catch (error) {
      port.trouble(`${name} could not be taken out of the positions`, error)
    }
  }

  /** What `/crew hire … --under <name>` is refused with, before anything is made. */
  function underError(under: string | undefined): string | undefined {
    return under === undefined ? undefined : (unread() ?? underRefusal(crew(), under))
  }

  /**
   * A submanager is let go, and `to` takes over (PROTOCOL 21). The books first: what it gave, the reports and the questions
   * that wait for it, a part for `to` in every item it had one in. Then the positions. The roster is the caller's, after
   * this. Cut off in between it is on the team without work, and nothing of the work is lost. What is left to say once it
   * is gone is the answer: its own orders that nobody took over, and whom to tell what.
   */
  async function leaves(name: string, to: string): Promise<{ owed: OpenItem[]; tell: () => Promise<void> }> {
    const { ledger } = host()
    const team = membersOf(crew(), name)
    const gave = gaveOf(ledger, name)
    const parts = ledger.open.filter(item => item.kind === 'order' && item.to === name && item.work !== undefined && item.work !== ONBOARD)
    const works = [...new Set([...parts, ...gave].flatMap(item => (item.work === undefined ? [] : [item.work])))]
    let next = passOn(ledger, gave.map(item => item.id), to).ledger

    for (const item of next.open) if (item.kind === 'escalate' && item.to === name) next = askInstead(next, [item.id], item.from === to ? MANAGER : to)

    port.change({ ledger: next })
    await questionsFollow(ledger.open)

    await refiled(reroute(name, env => (env.kind === 'report' ? to : undefined)))

    const lines: string[] = []
    // A member waits for the manager, and nothing else would wake it.
    let waited = false
    // Said once the books are written: an office that ends before that has changed nothing for anybody.
    const said: (() => Promise<void>)[] = []

    for (const work of works) {
      const mine = gave.filter(item => item.work === work)
      const own = parts.find(item => item.work === work)
      const below = mine.length > 0 ? [] : (await belowOf(name, work)).map(row => row.file)
      const text = [
        ...(await Promise.all(mine.map(item => pieceLine(item)))),
        ...(own === undefined || mine.length > 0 ? [] : [`${name} had ${work} (${orderPath(own)}) and nobody works on it: it is yours now.${below.length === 0 ? '' : ` Its members reported: ${below.join(', ')}.`}`]),
      ].join('\n')
      // Somebody has to act: nobody works on it yet, or a member waits whose report was read before.
      const wake = mine.length === 0 || mine.some(item => stuck(item, to))
      const has = to !== MANAGER && orderOf(host().ledger, work, to) !== undefined

      // What its members were given says nothing of what else it was to do there.
      if (to !== MANAGER && own !== undefined && mine.length > 0) said.push(() => tell(to, `${name} led ${work} by this order: ${orderPath(own)}.`, { work }))
      if (to === MANAGER) {
        if (mine.length > 0) lines.push(text)
        if (mine.length > 0 && wake) waited = true
      } else if (has) said.push(() => tell(to, text, { work, wake }))
      // With somebody at work on it the part follows from the books (`parts`). Else nothing in them would say so.
      else if (mine.length === 0) await part(to, work, text, wake)
      for (const item of mine) said.push(() => tell(item.to, `${work} is led by ${leadName(to)} now: your report goes there.`, { work, re: item.id }))
    }

    const { [name]: _mail, ...rest } = host().pending

    port.change({ ledger: dropSeat(host().ledger, name), pending: rest })
    await port.save()
    for (const one of said) await one()
    await port.place(ended(crew(), name, to))

    const text = (await sys.there(paths.keptModule(name))) === true ? ` What was written about the module: work/modules/${name}.md.` : ''
    const alone = to === MANAGER ? parts.filter(item => !gave.some(one => one.work === item.work)) : []

    return {
      owed: [...ledger.open.filter(item => item.to === name && item.kind === 'ask'), ...alone],
      tell: async () => {
        // The manager keeps what a module leaves that nobody stood in, and nobody else ever reads it: it is said once.
        const refs = await port.unread(name)
        const few = refs.length > MAX_REFS ? [...refs.slice(0, MAX_REFS), `${refs.length - MAX_REFS} more (note(read="${name}"))`] : refs
        const nobody = refs.length === 0 ? [] : [`Nobody is given ${andList(few)} any more: drop ${refs.length === 1 ? 'it' : 'them'}, or write ${refs.length === 1 ? 'it' : 'them'} again for others.`]

        await tell(to, [`${name} was let go. ${team.length === 0 ? 'Nobody stood under it.' : `You lead ${andList(team)} now.`}${text}`, ...(to === MANAGER ? nobody : []), ...lines].join('\n'), { wake: waited })
        if (to !== MANAGER) await tell(MANAGER, [`${name} was let go. ${to} takes over${team.length === 0 ? '' : `: it leads ${andList(team)} now`}.`, ...nobody].join('\n'))
      },
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // What the rest of the office asks
  // -------------------------------------------------------------------------------------------------------------

  /** Whom the open orders of a seat that is gone, or cannot run, are told to: each giver with what it gave. */
  function owedBy(orders: readonly OpenItem[]): { giver: string; orders: OpenItem[] }[] {
    const by = new Map<string, OpenItem[]>()

    for (const item of orders) {
      const giver = giverOf(item) !== MANAGER && isSub(crew(), giverOf(item)) ? giverOf(item) : MANAGER

      by.set(giver, [...(by.get(giver) ?? []), item])
    }

    return [...by].map(([giver, items]) => ({ giver, orders: items }))
  }

  return {
    arriving,
    raised,
    carried,
    taken,
    strays,
    parts,
    look,
    pass,
    submanager,
    move,
    hand,
    hired,
    unlisted,
    underError,
    leaves,
    addWords,
    owedBy,
    unread,
    /** Whether this seat leads a module by the positions that were known last, for a moment in which they cannot be read. */
    led: (name: string): boolean => isSub(judges(), name),
    /** Whether a submanager can lead now: for one that cannot the manager steps in (`SendCtx.able`). */
    able: (seat: string): boolean => canLead(port.input(), seat),
    /** What goes along with an order; undefined for an order of an older Crew, or one no submanager has to do with. */
    beside: async (work: string, seat: string, id: string): Promise<Beside | undefined> => besideOf(parseJson(await sys.read(paths.itemOrder(work, seat, id)))),
    /** The files of a work item that was closed; with none named, of all that are closed: an office that ended in between left them. */
    closed: (work?: string): Promise<void> => dropItems(work === undefined ? crew().works.filter(one => one.closedAt !== null).map(one => one.id) : [work]),
    /** The members whose refusals the manager reads under this report: a submanager's own, since only the boss can lift them (PROTOCOL 19). */
    under: (env: Envelope): string[] => (isSub(crew(), env.from) ? [...new Set([...membersOf(crew(), env.from), ...(env.below ?? []).map(one => one.seat)])] : []),
    /** What the view says of the positions, with what the memory says of itself. */
    memoryWith: (rows?: MemoryRows): MemoryRows | undefined => {
      const line = unread()

      // The memory needs the positions too, and says the same line when they cannot be read.
      return line === undefined ? rows : { books: rows?.books ?? [], latest: rows?.latest ?? [], broken: rows?.broken === undefined || rows.broken === line ? line : `${line} · ${rows.broken}` }
    },
    /** What the first close of an item that members still work on is answered with; undefined when it closes. In a crew without submanagers it closes at once. */
    mayClose: async (work: string): Promise<string | undefined> => {
      const still = subsOf(crew()).length === 0 || !isOpenWork(crew(), work) ? [] : stillWork(host().ledger, work)
      const now = await sys.now()

      if (closesNow(still, asked[work], now)) {
        delete asked[work]

        return undefined
      }

      asked[work] = now

      return closeAgain(work, still)
    },
    /** The question before a work item is closed, typed or by its button; undefined where nobody works on it. */
    closeAsk: (work: string): Ask | undefined => {
      const still = subsOf(crew()).length === 0 || !isOpenWork(crew(), work) ? [] : stillWork(host().ledger, work)

      return still.length === 0 ? undefined : closeAsk(work, still)
    },
    /** What stands under the question before one of these commands when the manager's model runs it, or why it would do nothing. */
    facts: (sub: string, rest: readonly string[]): { error: string } | { lines: string[] } => {
      const team = crew()
      const lost = unread()
      const under = sub !== 'hire' ? undefined : rest[0] === '--custom' ? { under: deskHead(rest)[3] } : readHire(rest)

      if (under !== undefined) {
        const error = 'error' in under ? under.error : underError(under.under)

        return error === undefined ? { lines: [] } : { error }
      }
      if (sub !== 'submanager' && sub !== 'move' && sub !== 'hand') return { lines: [] }
      if (lost !== undefined) return { error: lost }

      if (sub === 'submanager') {
        const read = readSubmanager(rest)
        const refused = 'error' in read ? read.error : submanagerRefusal(team, read.name, read.members)

        return refused === undefined ? { lines: ['A session of its own, on opus. It costs nothing until its first work.'] } : { error: refused }
      }

      if (sub === 'move') {
        const read = readMove(rest)

        if ('error' in read) return read

        const refused = moveRefusal(team, read.members, read.to)

        return refused === undefined ? { lines: staying(read.members, { ...team, modules: put(team, read.members, read.to) }).map(line => line.replace(/: \/crew hand .*$/, '.')) } : { error: refused }
      }

      const read = readHand(rest)

      if ('error' in read) return read

      const refused = handRefusal(team, host().ledger, read.member, read.work)

      return refused === undefined ? { lines: [`${Lead(leadOf(team, read.member))} leads it then, and gets the report.`] } : { error: refused }
    },
  }
}
