// The office's files and registry (PROTOCOL 2): every read and write of them, on a `Sys`. Writes are whole files and
// not atomic, so every reader here follows the reader rules: JSON is retried, crew.json and host.json have a second
// copy to fall back on, JSONL counts only complete lines, and a file of unknown content is shaped field by field
// before anyone uses it. No value read earlier stands in for a file: what is on disk is all there is.

import { parseCard, renderCard } from '../core/cards'
import { readModules } from '../core/circles'
import { lostRights, normalizeCrew, seatShaped, storedCrew, worktreeOf } from '../core/config'
import { copyDoc } from '../core/copies'
import { coreMarksOf, coreSyncOf } from '../core/coresync'
import { MAX_BEFORE, copyOf } from '../core/harness'
import type { Harness } from '../core/harness'
import { hookLines, withHookLine } from '../core/hooks'
import type { HookLine } from '../core/hooks'
import { newLedger } from '../core/ledger'
import { basename, isUnder, join, key, resolve, safeName } from '../core/paths'
import { MAX_REFUSED_ROWS, refusedLineOf } from '../core/refused'
import { clip, completeLines, parseJson, utcDay, uuid } from '../core/text'
import { MANAGER, OFFICE } from '../core/types'
import type { Below, Card, Category, CrewFile, Envelope, HostFile, Kind, Ledger, MailLine, Member, Modules, MonthSpend, OpenItem, Ready, RefusedRow, ReportStatus, ScopeStats, SeatRecord, SeatStats, SpendKind, SpendLine, Sys } from '../core/types'

// ---------------------------------------------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------------------------------------------

// A seat, work or day name is one path segment. Names are checked where they are made (`seatNameError`, `openWork`);
// this is the second lock: a name that arrives here in any other shape (a `work` typed by a model, say) is flattened,
// so no path built from a name ever leaves its folder.
function part(name: string): string {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) ? name : safeName(name)
}

/**
 * Where everything lives under an office folder (PROTOCOL 2). Paths keep the office's own separator. An order's and a
 * report's text is one file per envelope, written once: `<seat>-<id>.md`.
 */
export function officePaths(office: string): {
  crew: string
  crewBak: string
  modules: string
  modulesBak: string
  architecture: string
  hostFile: string
  hostBak: string
  ledger: string
  card: (seat: string) => string
  cardMd: (seat: string) => string
  workDir: (work: string) => string
  order: (work: string, seat: string, id: string) => string
  report: (work: string, seat: string, id: string) => string
  itemsDir: string
  itemWords: (work: string) => string
  itemOrder: (work: string, seat: string, id: string) => string
  itemReport: (work: string, seat: string, id: string) => string
  moduleText: (name: string) => string
  keptModule: (name: string) => string
  notes: (seat: string) => string
  desk: (seat: string) => string
  member: (seat: string) => string
  outboxDir: (owner: string) => string
  outboxFile: (owner: string, day: string) => string
  seq: (owner: string) => string
  spendDir: string
  spendFile: (month: string, nth: number) => string
  costless: (seat: string) => string
  windowDir: string
  windowFile: (seat: string) => string
  openDir: string
  harness: string
  harnessCopy: string
  hookLogDir: string
  hookLog: (seat: string) => string
  hookHome: string
  kitDir: string
  kit: (seat: string) => string
  kitSettings: (seat: string, start: 'run' | 'window') => string
  kitCopies: (seat: string) => string
  refusedDir: string
  refused: (seat: string) => string
  skills: (seat: string) => string
} {
  return {
    crew: join(office, 'crew.json'),
    crewBak: join(office, 'crew.bak.json'),
    // Who stands under which submanager (PROTOCOL 21). A file of its own: an older Crew leaves one alone that it does not know.
    modules: join(office, '.crew', 'modules.json'),
    modulesBak: join(office, '.crew', 'modules.bak.json'),
    architecture: join(office, 'ARCHITECTURE.md'),
    hostFile: join(office, '.crew', 'host.json'),
    hostBak: join(office, '.crew', 'host.bak.json'),
    ledger: join(office, '.crew', 'ledger.json'),
    card: seat => join(office, 'cards', `${part(seat)}.json`),
    cardMd: seat => join(office, 'cards', `${part(seat)}.md`),
    workDir: work => join(office, 'work', part(work)),
    order: (work, seat, id) => join(office, 'work', part(work), 'orders', `${part(seat)}-${part(id)}.md`),
    report: (work, seat, id) => join(office, 'work', part(work), 'reports', `${part(seat)}-${part(id)}.md`),
    // What the office knows of an open work item besides (PROTOCOL 21): what the boss typed for it, what goes along with
    // an order, whom a report went to. Not under `work`, where the manager's model writes: these words count as the
    // boss's. All in one folder, by the item's id and a dot: when the item is closed its files go.
    itemsDir: join(office, '.crew', 'items'),
    itemWords: work => join(office, '.crew', 'items', `${part(work)}.boss.json`),
    itemOrder: (work, seat, id) => join(office, '.crew', 'items', `${part(work)}.order.${part(seat)}-${part(id)}.json`),
    itemReport: (work, seat, id) => join(office, '.crew', 'items', `${part(work)}.report.${part(seat)}-${part(id)}.json`),
    // What a submanager wrote about its module: in its own folder, and where the office keeps it once that one is gone.
    moduleText: name => join(office, 'members', part(name), 'MODULE.md'),
    keptModule: name => join(office, 'work', 'modules', `${part(name)}.md`),
    // A seat's own notes (PROTOCOL 22), one file each. The lists of everybody lie beside these folders, under names no seat can have.
    notes: seat => join(office, '.crew', 'notes', part(seat)),
    desk: seat => join(office, 'desks', part(seat)),
    member: seat => join(office, 'members', part(seat)),
    outboxDir: owner => join(office, '.crew', 'outbox', part(owner)),
    outboxFile: (owner, day) => join(office, '.crew', 'outbox', part(owner), `${part(day)}.jsonl`),
    seq: owner => join(office, '.crew', 'outbox', part(owner), 'seq.json'),
    spendDir: join(office, '.crew', 'spend'),
    // A month's first file, and the ones it is continued in once one is full: `2026-11.jsonl`, `2026-11.2.jsonl`.
    spendFile: (month, nth) => join(office, '.crew', 'spend', `${part(month)}${nth > 1 ? `.${Math.floor(nth)}` : ''}.jsonl`),
    // Written by a member's own session, read by the office: when the engine last gave that session no cost to hold its limit by.
    costless: seat => join(office, '.crew', 'nocost', part(seat)),
    // The turns the boss had with a member in its own window, one file per seat, written by that session.
    windowDir: join(office, '.crew', 'window'),
    windowFile: seat => join(office, '.crew', 'window', `${part(seat)}.jsonl`),
    // The scripts that open a member's window.
    openDir: join(office, '.crew', 'open'),
    // The boss's own instructions and hooks for the seats (G7): his file, which the office alone reads, and the
    // office's checked copy of it, which every session reads.
    harness: join(office, 'harness.json'),
    harnessCopy: join(office, '.crew', 'harness.json'),
    // The lines the boss's hooks left in a member's runs (G8), one file per seat, written by that member's session.
    hookLogDir: join(office, '.crew', 'harness'),
    hookLog: seat => join(office, '.crew', 'harness', `${part(seat)}.jsonl`),
    // The folder every command of a hook is started in (G8): the office's own state folder. No model can write
    // there (the manager's by the office's own files, a member by the office zone), and it is there whenever a hook
    // is in force, because the copy the hooks are read from lies in it.
    hookHome: join(office, '.crew'),
    // What a member's session is started with (PROTOCOL 19), written before every start: the lists its own session holds
    // everything else back by, and the settings file of a run and of its window.
    kitDir: join(office, '.crew', 'kit'),
    kit: seat => join(office, '.crew', 'kit', `${part(seat)}.json`),
    kitSettings: (seat, start) => join(office, '.crew', 'kit', `${part(seat)}.${start}.json`),
    // The names of the copies of the boss's skills that the office itself laid below `skills`: it touches no other folder there.
    kitCopies: seat => join(office, '.crew', 'kit', `${part(seat)}.copies.json`),
    // What was refused to a member, one line each, written by that member's session and read by the office.
    refusedDir: join(office, '.crew', 'refused'),
    refused: seat => join(office, '.crew', 'refused', `${part(seat)}.jsonl`),
    // The copies of the boss's own skills that are assigned to a member: its session is given this folder.
    skills: seat => join(office, 'members', part(seat), '.claude', 'skills'),
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Reading values of unknown type
// ---------------------------------------------------------------------------------------------------------------

type Raw = Record<string, unknown>

function rec(value: unknown): Raw | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : undefined
}

/** A string with something in it. */
function str(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** A count or an amount: never negative, 0 when it is anything else. */
function amount(value: unknown): number {
  return Math.max(0, num(value) ?? 0)
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item !== '') : []
}

function rows<T>(value: unknown, each: (raw: unknown) => T | undefined): T[] {
  return Array.isArray(value) ? value.flatMap(raw => each(raw) ?? []) : []
}

// `fromEntries` defines every key as the object's own, so a key like `__proto__` in a file stays a key.
function table<T>(value: unknown, each: (raw: unknown) => T | undefined): Record<string, T> {
  return Object.fromEntries(Object.entries(rec(value) ?? {}).flatMap(([name, raw]): [string, T][] => {
    const kept = each(raw)

    return kept === undefined ? [] : [[name, kept]]
  }))
}

/** An outbox counter: a whole number from 1 up. */
function counter(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 ? value : undefined
}

// A table's own entry: a key such as `constructor` is no entry.
function own<T>(from: Record<string, T>, name: string): T | undefined {
  return Object.hasOwn(from, name) ? from[name] : undefined
}

const STATUSES: readonly ReportStatus[] = ['done', 'blocked', 'partial']
const CATEGORIES: readonly Category[] = ['architecture', 'contract', 'blocked', 'scope']
const OPEN_KINDS: readonly OpenItem['kind'][] = ['order', 'ask', 'escalate']
// The boss's direct line (`say`, and the `answer` the office wrote back) is gone (design E18). Books made before
// that may still hold both: what the office itself stored of them is dropped at load, so no queue keeps a message
// that no run will ever be started for. (An open `say` item goes the same way: its kind is not in `OPEN_KINDS`.)
const GONE_KINDS: readonly string[] = ['say', 'answer']

/**
 * An envelope with exactly the fields of the type, in one fixed order, or undefined when a needed one is missing. The
 * id must be letters (the tag) followed by `n` in decimal, so an id and a counter never disagree. A wrongly typed
 * optional field is left out; the kind is not judged here (validation rule 1 does that at ingest).
 *
 * `owner` is the outbox the line belongs to. PROTOCOL 5 step 1: `from` is the owner of the folder, whatever the line
 * says; only in the `office` folder may a line name another seat, and only with `auto`. `auto` and `urgent` are the
 * office's own marks (the ingest re-check measures no text of an `auto` envelope),
 * so on a line of any other outbox they are not read. `ride` and `quiet` are the office's too: mail that carries one is
 * outside every count, which no other seat may claim for its own. So are `below` and `passed`: what others reported, and
 * that somebody did not answer, is the office's to say. `said` stands on an order of any seat: a submanager's own session
 * writes down what the boss typed in its window.
 */
function envelopeOf(raw: unknown, owner?: string): Envelope | undefined {
  const r = rec(raw)

  if (r === undefined) return undefined

  const id = str(r.id)
  const n = counter(r.n)
  const ts = num(r.ts)
  const named = str(r.from)
  const from = owner === undefined ? named : owner === OFFICE && r.auto === true ? (named ?? owner) : owner
  const to = str(r.to)
  const kind = str(r.kind)

  if (id === undefined || n === undefined || ts === undefined || from === undefined || to === undefined || kind === undefined || typeof r.text !== 'string') return undefined
  if (!id.endsWith(String(n)) || !/^[A-Za-z]+$/.test(id.slice(0, id.length - String(n).length))) return undefined

  const work = str(r.work)
  const re = str(r.re)
  const status = STATUSES.find(known => known === r.status)
  const category = CATEGORIES.find(known => known === r.category)
  const attach = strings(r.attach)
  const cards = strings(r.with)
  const said = kind === 'order' ? str(r.said) : undefined
  // No owner: an envelope the office itself stored (host.json), kept as it was routed.
  const marks = owner === undefined || owner === OFFICE
  const below = marks && kind === 'report' ? rows(r.below, belowOf) : []
  const passed = marks && (kind === 'escalate' || kind === 'report') && typeof r.passed === 'string' && seatShaped(r.passed) ? r.passed : undefined

  return {
    id,
    n,
    ts,
    from,
    to,
    kind: kind as Kind,
    text: r.text,
    ...(work === undefined ? {} : { work }),
    ...(re === undefined ? {} : { re }),
    ...(status === undefined ? {} : { status }),
    ...(category === undefined ? {} : { category }),
    ...(r.force === true ? { force: true } : {}),
    ...(attach.length === 0 ? {} : { attach }),
    ...(cards.length === 0 ? {} : { with: cards }),
    ...(marks && r.auto === true ? { auto: true } : {}),
    ...(marks && r.urgent === true ? { urgent: true } : {}),
    ...(marks && r.ride === true ? { ride: true } : {}),
    ...(marks && r.quiet === true ? { quiet: true as const } : {}),
    ...(said === undefined ? {} : { said: clip(said, MAX_SAID).replace(HALF, '') }),
    ...(below.length === 0 ? {} : { below }),
    ...(passed === undefined ? {} : { passed }),
  }
}

/** How much of what the boss typed goes along with an order. */
const MAX_SAID = 4000
/** `clip` counts UTF-16 units: half of a two-unit character left at the cut. */
const HALF = /[\ud800-\udbff](?= …$)/

function belowOf(raw: unknown): Below | undefined {
  const r = rec(raw)
  const seat = str(r?.seat)
  const status = STATUSES.find(known => known === r?.status)
  const file = str(r?.file)

  return r === undefined || seat === undefined || !seatShaped(seat) || status === undefined || file === undefined ? undefined : { seat, status, first: typeof r.first === 'string' ? r.first : '', file }
}

function envelopesOf(raw: unknown): Envelope[] | undefined {
  return Array.isArray(raw) ? rows(raw, one => envelopeOf(one)).filter(env => !GONE_KINDS.includes(env.kind)) : undefined
}

function openItemOf(raw: unknown): OpenItem | undefined {
  const r = rec(raw)

  if (r === undefined) return undefined

  const id = str(r.id)
  const kind = OPEN_KINDS.find(known => known === r.kind)
  const from = str(r.from)
  const to = str(r.to)
  const scope = str(r.scope)

  if (id === undefined || kind === undefined || from === undefined || to === undefined || scope === undefined) return undefined

  const work = str(r.work)
  const deliveredAt = num(r.deliveredAt)
  const state = kind === 'order' && (r.state === 'blocked' || r.state === 'partial') ? r.state : undefined
  // When the report that set `state` was sent (src/core/ledger.ts `deliver` reads it): kept through a load so an
  // office that starts again treats the order as before.
  const stateAt = state === undefined ? undefined : num(r.stateAt)
  // The orders this order replaced (the send tool fills a report's `re` from it).
  const replaces = kind === 'order' ? strings(r.replaces) : []
  const handedAt = num(r.handedAt)
  const item: OpenItem = {
    id,
    kind,
    from,
    to,
    ...(work === undefined ? {} : { work }),
    scope,
    ts: amount(r.ts),
    first: typeof r.first === 'string' ? r.first : '',
    ...(deliveredAt === undefined ? {} : { deliveredAt }),
    reminded: r.reminded === true,
    ...(state === undefined ? {} : { state }),
    ...(stateAt === undefined ? {} : { stateAt }),
    ...(replaces.length === 0 ? {} : { replaces }),
    ...(handedAt === undefined ? {} : { handedAt }),
  }

  return item
}

function scopeOf(raw: unknown): ScopeStats | undefined {
  const r = rec(raw)

  if (r === undefined) return undefined

  return { total: amount(r.total), asks: table(r.asks, num), tells: table(r.tells, num), escalations: table(r.escalations, num), orders: table(r.orders, num), paused: r.paused === true }
}

/** How many ids of finished orders are kept (Ledger.doneOrders). */
const DONE_ORDERS = 200

function ledgerOf(raw: unknown): Ledger | undefined {
  const r = rec(raw)

  if (r === undefined || r.v !== 1) return undefined

  return { v: 1, at: amount(r.at), seq: table(r.seq, counter), open: rows(r.open, openItemOf), scopes: table(r.scopes, scopeOf), doneOrders: strings(r.doneOrders).slice(-DONE_ORDERS) }
}

/** How many names of changed files a record holds (src/core/copies.ts `parseStatus` gives no more). */
const RECORD_NAMES = 3

// What a seat last did (G6): every field with its own default, so a record of an older shape still reads.
function seatRecordOf(raw: unknown): SeatRecord | undefined {
  const r = rec(raw)

  if (r === undefined) return undefined

  return {
    at: amount(r.at),
    task: typeof r.task === 'string' ? r.task : '',
    last: typeof r.last === 'string' ? r.last : '',
    branch: typeof r.branch === 'string' ? r.branch : '',
    commit: typeof r.commit === 'string' ? r.commit : '',
    // Absent is not zero: null says that git was not asked or did not answer.
    files: typeof r.files === 'number' && Number.isSafeInteger(r.files) && r.files >= 0 ? r.files : null,
    names: strings(r.names).slice(0, RECORD_NAMES),
  }
}

// G7: one conversation and the digest of the boss's instructions it read; undefined when either is missing.
function seenOf(raw: unknown): { sessionId: string; digest: string } | undefined {
  const r = rec(raw)
  const sessionId = str(r?.sessionId)
  const digest = str(r?.digest)

  return sessionId === undefined || digest === undefined ? undefined : { sessionId, digest }
}

// What a conversation was given of the memory (PROTOCOL 22), and when: without one of the three it says nothing, and the
// seat is given all of it again.
function givenOf(raw: unknown): { sessionId: string; digest: string; at: number } | undefined {
  const seen = seenOf(raw)
  const at = num(rec(raw)?.at)

  return seen === undefined || at === undefined || at < 0 ? undefined : { ...seen, at }
}

// G9, G10: the conversation that is new, and the record the one before it left (none for a new hire). Without a
// conversation it says nothing.
function arrivalOf(raw: unknown): { sessionId: string; left?: SeatRecord } | undefined {
  const r = rec(raw)
  const sessionId = str(r?.sessionId)
  const left = seatRecordOf(r?.left)

  return sessionId === undefined ? undefined : { sessionId, ...(left === undefined ? {} : { left }) }
}

function refusedRowOf(raw: unknown): RefusedRow | undefined {
  const line = refusedLineOf(raw)
  const n = counter(rec(raw)?.n)

  return line === undefined || n === undefined || n < 1 ? undefined : { need: line.need, what: line.what, n, at: line.at }
}

// Every field of a seat's stats is named here: one that is not is lost at the next read of host.json.
function seatStatsOf(raw: unknown): SeatStats | undefined {
  const r = rec(raw)

  if (r === undefined) return undefined

  const record = seatRecordOf(r.record)
  // G7: a conversation and what it read. Without both it says nothing, and the seat is given its list again.
  const harnessSeen = seenOf(r.harnessSeen)
  const harnessBefore = (Array.isArray(r.harnessBefore) ? r.harnessBefore : []).flatMap(one => seenOf(one) ?? []).slice(-MAX_BEFORE)
  const notesSeen = givenOf(r.notesSeen)
  const notesBefore = rows(r.notesBefore, givenOf).slice(-MAX_BEFORE)
  const arrival = arrivalOf(r.arrival)
  // PROTOCOL 19: what was refused to the member, and how far its file of refusals is in the books.
  const refused = rows(r.refused, refusedRowOf).slice(0, MAX_REFUSED_ROWS)
  const refusedAt = num(r.refusedAt)

  const lastError = str(r.lastError)
  const hold = str(r.hold)
  const doneOrder = str(r.doneOrder)
  const compactedFor = str(r.compactedFor)
  const lastBatch = strings(r.lastBatch)
  const contextWindow = num(r.contextWindow)
  // Absent is not zero: a total the books never saw is not one they cover (src/core/books.ts `unseenOf`).
  const sessionUsd = num(r.sessionUsd)
  const sessionId = str(r.sessionId)
  // Step 7, part B: what the seat's core was checked against, and a sync of it that is open.
  const coreMarks = coreMarksOf(r.coreMarks)
  const coreSync = coreSyncOf(r.coreSync)
  // What the manager was told of its refusals (PROTOCOL 19).
  const refusedTold = table(r.refusedTold, counter)

  return {
    runs: amount(r.runs),
    costUsd: amount(r.costUsd),
    tokensIn: amount(r.tokensIn),
    tokensOut: amount(r.tokensOut),
    contextTokens: amount(r.contextTokens),
    baseline: amount(r.baseline),
    lastRunAt: amount(r.lastRunAt),
    attempts: amount(r.attempts),
    ...(lastError === undefined ? {} : { lastError }),
    ...(lastBatch.length === 0 ? {} : { lastBatch }),
    ...(hold === undefined ? {} : { hold }),
    directorySeen: amount(r.directorySeen),
    ...(r.fresh === true ? { fresh: true } : {}),
    ...(r.cleared === true ? { cleared: true } : {}),
    ...(doneOrder === undefined ? {} : { doneOrder }),
    ...(compactedFor === undefined ? {} : { compactedFor }),
    ...(contextWindow === undefined || contextWindow <= 0 ? {} : { contextWindow }),
    ...(sessionUsd === undefined || sessionUsd < 0 ? {} : { sessionUsd }),
    ...(sessionId === undefined ? {} : { sessionId }),
    ...(r.cut === 'limit' ? { cut: 'limit' as const } : {}),
    lastRequestAt: amount(r.lastRequestAt),
    model: typeof r.model === 'string' ? r.model : '',
    cacheShort: r.cacheShort === true,
    launchKey: typeof r.launchKey === 'string' ? r.launchKey : '',
    ...(typeof r.launchBase === 'string' && r.launchBase.length <= 512 ? { launchBase: r.launchBase } : {}),
    ...(Object.keys(refusedTold).length === 0 ? {} : { refusedTold }),
    ...(coreMarks === undefined ? {} : { coreMarks }),
    ...(coreSync === undefined ? {} : { coreSync }),
    ...(record === undefined ? {} : { record }),
    ...(harnessSeen === undefined ? {} : { harnessSeen }),
    ...(harnessBefore.length === 0 ? {} : { harnessBefore }),
    ...(notesSeen === undefined ? {} : { notesSeen }),
    ...(notesBefore.length === 0 ? {} : { notesBefore }),
    ...(arrival === undefined ? {} : { arrival }),
    ...(refused.length === 0 ? {} : { refused }),
    ...(refusedAt === undefined || refusedAt <= 0 ? {} : { refusedAt }),
  }
}

/** The month's record: a month only in the form the office writes it, an amount per seat. */
function monthSpendOf(raw: unknown): MonthSpend {
  const r = rec(raw)
  const month = str(r?.month)

  return { month: month !== undefined && /^\d{4}-\d{2}$/.test(month) ? month : '', seats: table(r?.seats, seat => (num(seat) === undefined ? undefined : amount(seat))) }
}

function mailLineOf(raw: unknown): MailLine | undefined {
  const r = rec(raw)
  const id = str(r?.id)
  const from = str(r?.from)
  const to = str(r?.to)
  const kind = str(r?.kind)

  if (r === undefined || id === undefined || from === undefined || to === undefined || kind === undefined || GONE_KINDS.includes(kind)) return undefined

  return { id, ts: amount(r.ts), from, to, kind: kind as Kind, work: typeof r.work === 'string' ? r.work : '', first: typeof r.first === 'string' ? r.first : '' }
}

/** How many lines of the mail list are kept (HostFile.mail). */
const MAIL = 40

function stoodOf(raw: unknown): { lead: string; was: string } | undefined {
  const r = rec(raw)
  const lead = str(r?.lead)
  const was = str(r?.was)

  return lead === undefined || was === undefined ? undefined : { lead, was }
}

// A host file is usable only with its ledger: the ledger holds the cursor of every outbox, and a host that started
// from an empty one would take all mail of all days in again. Every other field that is missing or wrongly typed takes
// its default.
function hostOf(raw: unknown): HostFile | undefined {
  const r = rec(raw)
  const ledger = ledgerOf(r?.ledger)

  if (r === undefined || r.v !== 1 || ledger === undefined) return undefined

  return {
    v: 1,
    ledger,
    // Absent is not empty: without the positions it acted on last the office finds no change by comparing (an older
    // Crew drops both fields when it writes this file).
    ...(rec(r.stood) === undefined ? {} : { stood: table(r.stood, stoodOf) }),
    ...(rec(r.talks) === undefined ? {} : { talks: table(r.talks, str) }),
    pending: table(r.pending, envelopesOf),
    outgoing: table(r.outgoing, envelopesOf),
    inflight: table(r.inflight, ids => (Array.isArray(ids) ? strings(ids) : undefined)),
    seats: table(r.seats, seatStatsOf),
    works: table(r.works, work => (rec(work) === undefined ? undefined : { costUsd: amount(rec(work)?.costUsd) })),
    spend: monthSpendOf(r.spend),
    onboardPending: strings(r.onboardPending),
    directory: amount(r.directory),
    archSynced: amount(r.archSynced),
    hiredSinceSync: r.hiredSinceSync === true,
    briefed: strings(r.briefed),
    mail: rows(r.mail, mailLineOf).slice(-MAIL),
    sizes: table(r.sizes, num),
    told: strings(r.told),
    windows: table(r.windows, counter),
    compacting: strings(r.compacting),
  }
}

// ---------------------------------------------------------------------------------------------------------------
// JSON files
// ---------------------------------------------------------------------------------------------------------------

/** Reader rule (PROTOCOL 2): a JSON file that fails to parse is read again up to 3 times, 50 ms apart. */
const RETRIES = 3
const RETRY_MS = 50

type Settled = { is: 'missing' } | { is: 'broken' } | { is: 'ok'; text: string; value: unknown }

// A missing file is not retried: nothing says it is being written, and waiting 150 ms for every file that was never
// made (no ledger yet, no card yet) would be paid on each of those reads. A file caught mid-write shows as text that
// does not parse (an empty one included), and that is what the retries are for. The wait is `sys.sleep`: the
// runtime's timer in a session, the test's clock in a test.
async function settled(sys: Sys, path: string): Promise<Settled> {
  for (let attempt = 0; ; attempt++) {
    const text = await sys.read(path)

    if (text === undefined) return { is: 'missing' }

    const value = parseJson<unknown>(text)

    if (value !== undefined) return { is: 'ok', text, value }
    if (attempt >= RETRIES) return { is: 'broken' }

    await sys.sleep(RETRY_MS)
  }
}

/** Reader rule: parse; on failure retry up to 3 times 50 ms apart; then undefined. A missing file is undefined at once. */
export async function readJson<T>(sys: Sys, path: string): Promise<T | undefined> {
  const got = await settled(sys, path)

  return got.is === 'ok' ? (got.value as T) : undefined
}

/** `instead`: the file is there and cannot be used, and its second copy stands in for it. */
type Loaded<T> = { state: 'ok'; value: T; instead?: string } | { state: 'none' } | { state: 'broken'; path: string }

/**
 * Reader rule for the two files that are written twice (PROTOCOL 2): the file, else its `.bak`. `none` only when
 * neither is there; `broken`, naming the first of the two that is there, when none of what is there can be used.
 * Then the office holds: the default would start a team with no roster, or take all mail of all days in again.
 *
 * `read` answers undefined for a file it cannot read as well as for one that is not there; `real` tells the two apart,
 * so a file that is there and unreadable is never taken for "no file yet".
 */
async function loadPair<T>(sys: Sys, file: string, bak: string, shape: (raw: unknown) => T | undefined): Promise<Loaded<T>> {
  let there: string | undefined

  for (const path of [file, bak]) {
    const got = await settled(sys, path)
    const value = got.is === 'ok' ? shape(got.value) : undefined

    if (value !== undefined) {
      if (path !== file) sys.log(`${file} is ${there === undefined ? 'missing' : 'not usable'}; read ${bak}`)

      return { state: 'ok', value, ...(there === undefined ? {} : { instead: there }) }
    }

    // A machine that does not say counts as a file that is there: "none" would stand for what nobody has looked at.
    if (got.is !== 'missing' || (await sys.real(path).then(real => real !== undefined, () => true))) there ??= path
  }

  return there === undefined ? { state: 'none' } : { state: 'broken', path: there }
}

function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2) + '\n'
}

/**
 * crew.json (else crew.bak.json) through `normalizeCrew`. `ok` with the crew; `none` when neither file exists;
 * `broken` with the file's path when one exists and neither is a crew. `lost`: the file is from before there was a
 * catalog of permissions, and this is what its members had by default and have no longer (`lostRights`); absent for a
 * file that knows the catalog.
 *
 * The positions (`.crew/modules.json`, else its `.bak`) come with it as `crew.modules`. `unplaced` names that file when it
 * is there and says nothing: everybody then stands under the manager, and whoever would act on a position must not.
 * `unused` names it when its `.bak` stands in for it: what a hand wrote there last does not count. `spare`: the same of
 * crew.json.
 */
export async function loadCrew(sys: Sys, office: string): Promise<{ state: 'ok'; crew: CrewFile; lost?: { name: string; words: string[] }[]; unplaced?: string; unused?: string; spare?: string } | { state: 'none' } | { state: 'broken'; path: string }> {
  const paths = officePaths(office)
  // With the office the file was read from: it is what a member's root is checked against (PROTOCOL 1 Roots).
  let lost: { name: string; words: string[] }[] | undefined
  const got = await loadPair(sys, paths.crew, paths.crewBak, raw => {
    lost = lostRights(raw)

    return normalizeCrew(raw, office)
  })

  if (got.state !== 'ok') return got

  const placed = await loadPair(sys, paths.modules, paths.modulesBak, raw => readModules(raw, got.value))
  const crew = placed.state === 'ok' ? { ...got.value, modules: placed.value } : got.value

  return { state: 'ok', crew, ...(lost === undefined ? {} : { lost }), ...(got.instead === undefined ? {} : { spare: got.instead }), ...(placed.state === 'broken' ? { unplaced: placed.path } : placed.state === 'ok' && placed.instead !== undefined ? { unused: placed.instead } : {}) }
}

/** Writes the positions, then their second copy. */
export async function saveModules(sys: Sys, office: string, modules: Modules): Promise<void> {
  const paths = officePaths(office)
  const text = pretty(modules)

  await sys.write(paths.modules, text)
  await sys.write(paths.modulesBak, text)
}

/** Brings the second copy of the positions in line with a file that a hand wrote: a later slip in that file would else bring older positions back, and work would change hands over it. */
export async function keepModules(sys: Sys, office: string, modules: Modules): Promise<void> {
  const { modulesBak } = officePaths(office)
  const text = pretty(modules)

  if ((await sys.read(modulesBak)) !== text) await sys.write(modulesBak, text)
}

/**
 * Writes crew.json, then crew.bak.json, one field per line: the boss reads and edits this file. A member that works in
 * a copy is written without the two paths that follow from the office (`storedCrew`).
 */
export async function saveCrew(sys: Sys, office: string, crew: CrewFile): Promise<void> {
  const paths = officePaths(office)
  const text = pretty(storedCrew(crew, office))

  await sys.write(paths.crew, text)
  await sys.write(paths.crewBak, text)
}

/** Brings the second copy of crew.json in line with a file that a hand wrote: a later slip in that file would else bring older settings back. */
export async function keepCrew(sys: Sys, office: string, crew: CrewFile): Promise<void> {
  const { crewBak } = officePaths(office)
  const text = pretty(storedCrew(crew, office))

  if ((await sys.read(crewBak)) !== text) await sys.write(crewBak, text)
}

// ---------------------------------------------------------------------------------------------------------------
// The harness (G7): the boss's `harness.json` and the office's copy of it
// ---------------------------------------------------------------------------------------------------------------

/**
 * The boss's `harness.json` as it parses, for the office alone to read (a session reads `loadHarness`). `none`: there
 * is no such file. `broken`: it is there and `why` it cannot be used: it does not parse after the retries of every
 * JSON file here (he may be saving it this moment), or it cannot be read at all.
 */
export async function readHarnessFile(sys: Sys, office: string): Promise<{ state: 'ok'; value: unknown } | { state: 'none' } | { state: 'broken'; why: string }> {
  const path = officePaths(office).harness
  const got = await settled(sys, path)

  if (got.is === 'ok') return { state: 'ok', value: got.value }
  if (got.is === 'broken') return { state: 'broken', why: 'not valid JSON' }

  // `read` answers undefined for a file it cannot read as well as for one that is not there; `real` tells the two apart.
  return (await sys.real(path)) === undefined ? { state: 'none' } : { state: 'broken', why: 'cannot be read' }
}

/** Writes the boss's `harness.json`, one field per line: he reads and edits this file. */
export async function saveHarnessFile(sys: Sys, office: string, file: Record<string, unknown>): Promise<void> {
  await sys.write(officePaths(office).harness, pretty(file))
}

/**
 * The office's copy of the harness, `.crew/harness.json`: what is in force, for every session to read (a member's own
 * session too). `none`: no copy was ever written, which is an office without a harness. `broken`: a file is there
 * and is no copy; what is in force is then not known, which is not the same as nothing.
 *
 * `ok` says that of the instructions. The hooks of the copy are read apart (G8): `hooksOf(harness)` in
 * src/core/harness.ts gives the list, or undefined when the copy's `hooks` cannot be read, which whoever runs hooks
 * treats as `broken`.
 */
export async function loadHarness(sys: Sys, office: string): Promise<{ state: 'ok'; harness: Harness } | { state: 'none' } | { state: 'broken' }> {
  const path = officePaths(office).harnessCopy
  const got = await settled(sys, path)
  const harness = got.is === 'ok' ? copyOf(got.value) : undefined

  if (harness !== undefined) return { state: 'ok', harness }

  return got.is === 'missing' && (await sys.real(path)) === undefined ? { state: 'none' } : { state: 'broken' }
}

/**
 * What the office's copy of the harness looks like on disk: its size and time; '' when the listing of `.crew` shows
 * none. One listing of a small folder: a session asks before every tool call (G8), so that a hook that was added,
 * changed or dropped holds from the next call on. It says only whether to read again, never what is in force: a
 * listing that fails reads as '' like a file that is not there, and `loadHarness` then tells the two apart.
 */
export async function harnessStamp(sys: Sys, office: string): Promise<string> {
  const entry = (await sys.list(join(office, '.crew'))).find(one => one.name === 'harness.json' && one.kind === 'file')

  return entry === undefined ? '' : `${entry.size}:${entry.mtimeMs}`
}

// Whether a seat's file of hook lines is Crew's to read and write: nothing is there yet, or a plain file at its real
// place. Through a link planted there the member's session would write into another file, and the office would read
// another file out to the boss. (The engine has no no-follow call: a link swapped in after this look is not caught.)
async function ownHookLog(sys: Sys, office: string, seat: string): Promise<boolean> {
  const real = await sys.real(officePaths(office).hookLog(seat))

  if (real === undefined) return true

  const home = (await sys.real(office))?.path ?? office

  return real.kind === 'file' && key(real.path) === key(officePaths(home).hookLog(seat))
}

/**
 * One more line a hook of the boss's left in a member's run (G8), written by that member's session. There is no
 * append: the file is read and written whole, and keeps its last 50 lines. A file that is there and cannot be read
 * is written anew: what it held is lost, and a hook that still fails says so again. Rejects, and writes nothing, when
 * what is there is not the seat's own file (a link, a folder).
 */
export function appendHookLine(sys: Sys, office: string, seat: string, line: HookLine): Promise<void> {
  const file = officePaths(office).hookLog(seat)

  return locked(`${file}|hooks`, async () => {
    if (!(await ownHookLog(sys, office, seat))) throw new Error(`${file} is not a plain file`)

    await sys.write(file, withHookLine(await sys.read(file), line))
  })
}

/** A seat's file of hook lines is not read above this size, in bytes: fifty lines of Crew's own are a tenth of it. */
const MAX_HOOK_LOG = 200_000

/**
 * The lines the hooks left in the runs of `seats`, for the office to tell the boss of: each seat whose file does not
 * look as it did in `seen` (size and time; a seat without a file is ''). One listing, and one read for each file
 * that changed. `seen` is answered as it is now. A file that is larger than fifty lines can be was not written by
 * Crew and is not read (the member's next line cuts it to its last fifty); neither is what is no plain file at its
 * real place.
 */
export async function readHookLines(sys: Sys, office: string, seats: string[], seen: Record<string, string>): Promise<{ lines: Record<string, HookLine[]>; seen: Record<string, string> }> {
  const paths = officePaths(office)
  const entries = await sys.list(paths.hookLogDir)
  const lines: Record<string, HookLine[]> = {}
  const now: Record<string, string> = {}

  for (const seat of seats) {
    const entry = entries.find(one => one.name === basename(paths.hookLog(seat)))
    const stamp = entry === undefined ? '' : `${entry.size}:${entry.mtimeMs}`

    now[seat] = stamp

    if (entry !== undefined && entry.kind === 'file' && entry.size <= MAX_HOOK_LOG && stamp !== seen[seat] && (await ownHookLog(sys, office, seat))) lines[seat] = hookLines(await sys.read(paths.hookLog(seat)))
  }

  return { lines, seen: now }
}

/** Writes the office's copy of the harness. Written by the office alone. */
export async function saveHarness(sys: Sys, office: string, harness: Harness): Promise<void> {
  await sys.write(officePaths(office).harnessCopy, JSON.stringify(harness) + '\n')
}

// ---------------------------------------------------------------------------------------------------------------
// A member's service document (G9)
// ---------------------------------------------------------------------------------------------------------------

/**
 * Where a member's service document lies when the office hands it over: `<office>/members/<name>/SERVICE.md`, beside
 * the member's copy. Undefined for a member that has no document there: a service that works in the boss's own
 * folder keeps its document inside his repository, and a custom member has a job file and no document.
 */
export function serviceDocPath(office: string, member: Member): string | undefined {
  return member.kind !== 'service' || member.worktree === undefined ? undefined : copyDoc(worktreeOf(office, member.name))
}

/**
 * The text of a member's service document, for the first prompt of its new conversation (G9). The member's model
 * writes this file, and nothing guards the program that reads it here: it is read only when it is a plain file at
 * its real place, so a link planted there cannot pull another file into a prompt (as for an attached file; the
 * engine has no no-follow read, so a link swapped in between the check and the read is not caught). Undefined when
 * the member has no document in the office, when nothing is there, and when what is there is not that file. For the
 * office and for the member's own session alike. Never rejects.
 */
export async function readServiceDoc(sys: Sys, office: string, member: Member): Promise<string | undefined> {
  try {
    const path = serviceDocPath(office, member)

    if (path === undefined) return undefined

    const home = (await sys.real(office))?.path ?? office
    const place = serviceDocPath(home, member)
    const real = await sys.real(path)

    if (place === undefined || real === undefined || real.kind !== 'file' || key(real.path) !== key(place)) return undefined

    return await sys.read(real.path)
  } catch {
    return undefined
  }
}

/** The office's state before anything happened: every field of HostFile, empty. A fresh value each time. */
export function newHost(): HostFile {
  return {
    v: 1,
    ledger: newLedger(),
    pending: {},
    outgoing: {},
    inflight: {},
    seats: {},
    works: {},
    spend: { month: '', seats: {} },
    onboardPending: [],
    directory: 0,
    archSynced: 0,
    hiredSinceSync: false,
    briefed: [],
    mail: [],
    sizes: {},
    told: [],
    windows: {},
    compacting: [],
  }
}

/**
 * host.json (else host.bak.json) with every field in shape. `ok` with the host; `none` when neither file exists (the
 * caller starts from `newHost()`); `broken` with the file's path when one exists and neither can be used.
 */
export async function loadHost(sys: Sys, office: string): Promise<{ state: 'ok'; host: HostFile } | { state: 'none' } | { state: 'broken'; path: string }> {
  const paths = officePaths(office)
  const got = await loadPair(sys, paths.hostFile, paths.hostBak, hostOf)

  return got.state === 'ok' ? { state: 'ok', host: got.value } : got
}

/**
 * Writes host.json, host.bak.json, then ledger.json (`host.ledger` with `at` = now, the same in all three). In that
 * order a writer that dies leaves a host.json or a .bak that is whole, and ledger.json never runs ahead of them.
 */
export async function saveHost(sys: Sys, office: string, host: HostFile): Promise<void> {
  const paths = officePaths(office)
  const ledger: Ledger = { ...host.ledger, at: await sys.now() }
  const text = JSON.stringify({ ...host, ledger }) + '\n'

  await sys.write(paths.hostFile, text)
  await sys.write(paths.hostBak, text)
  await sys.write(paths.ledger, JSON.stringify(ledger) + '\n')
}

/**
 * ledger.json, the part of the office's state a member validates a send against; `newLedger()` when it is missing.
 * A ledger.json that is there and cannot be used is read from host.json instead (the same ledger, written a moment
 * before it): an empty ledger would refuse every reply as answering nothing.
 */
export async function loadLedger(sys: Sys, office: string): Promise<Ledger> {
  const path = officePaths(office).ledger
  const got = await settled(sys, path)

  if (got.is === 'missing') return newLedger()

  const ledger = got.is === 'ok' ? ledgerOf(got.value) : undefined

  if (ledger !== undefined) return ledger

  const host = await loadHost(sys, office)

  sys.log(`${path} is not usable; ${host.state === 'ok' ? 'read the ledger of host.json' : 'nothing to fall back on'}`)

  return host.state === 'ok' ? host.host.ledger : newLedger()
}

// ---------------------------------------------------------------------------------------------------------------
// Outboxes
// ---------------------------------------------------------------------------------------------------------------

// One writer at a time per outbox in this process: a promise chain per office+owner. An append that fails does not
// break the chain for the next one.
const chains = new Map<string, Promise<unknown>>()

export function locked<T>(name: string, task: () => Promise<T>): Promise<T> {
  const run = (chains.get(name) ?? Promise.resolve()).then(task)
  const tail = run.catch(() => undefined)

  chains.set(name, tail)
  // An idle chain is forgotten, so the Map holds only outboxes with an append under way.
  void tail.then(() => {
    if (chains.get(name) === tail) chains.delete(name)
  })

  return run
}

/** The day files of an outbox folder, oldest first. */
async function dayFiles(sys: Sys, dir: string): Promise<{ day: string; size: number }[]> {
  const found: { day: string; size: number }[] = []

  for (const entry of await sys.list(dir)) {
    const day = /^(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(entry.name)?.[1]

    if (entry.kind === 'file' && day !== undefined) found.push({ day, size: entry.size })
  }

  return found.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
}

/** The highest `n` among a day file's complete lines; 0 when there is none. */
function highest(text: string | undefined): number {
  let top = 0

  for (const line of completeLines(text ?? '')) {
    const n = counter(rec(parseJson<unknown>(line))?.n)

    if (n !== undefined && n > top) top = n
  }

  return top
}

/**
 * PROTOCOL 2 Append, under a mutex per office+owner: `n = max(seq.n, highest n in the newest day file) + 1`, id = `tag`
 * + `n` in decimal, seq.json written first, then the day file as its complete lines plus the new line. Returns the
 * envelope as it was written. `owner` names the outbox. `from` defaults to the owner and follows the rule a reader
 * applies (PROTOCOL 5 step 1): it is the owner, except in the `office` outbox for an `auto` envelope, which the office
 * writes in a member's name.
 *
 * seq.json goes first so that a rejected append has sent nothing: a failure between the two writes costs one unused
 * number, never a line that is out while its sender was told it is not. A fragment a dead writer left at the end of
 * the day file is dropped, never appended to.
 *
 * Rejects, and writes nothing, when the draft is not an envelope (no to, kind or text; a tag that is not letters) or
 * when today's file is there but cannot be read: writing then would replace a day of mail with one line.
 */
export function appendOutbox(sys: Sys, office: string, owner: string, tag: string, draft: Ready): Promise<Envelope> {
  const paths = officePaths(office)

  return locked(`${key(office)}|${owner}`, async () => {
    const ts = await sys.now()
    const day = utcDay(ts)
    const file = paths.outboxFile(owner, day)
    const seq = counter(rec(parseJson<unknown>(await sys.read(paths.seq(owner))))?.n) ?? 0
    const text = await sys.read(file)
    const days = await dayFiles(sys, paths.outboxDir(owner))

    // `read` answers undefined for a file it cannot read as well as for one that is not there; the listing tells the
    // two apart.
    if (text === undefined && days.some(entry => entry.day === day && entry.size > 0)) throw new Error(`Could not read ${file}; nothing was sent. Try again.`)

    const inFile = highest(text)
    let last = Math.max(seq, inFile)

    // "The newest day file" is today's once it holds a number. Until then (the first line of a day), and for a file
    // of a day still to come (the clock went back), the newest other day file that holds one is asked too, so a
    // seq.json that is gone or fell behind never hands a number out twice. Numbers only grow, so the newest file that
    // holds one holds the highest.
    for (const entry of days.reverse()) {
      if (entry.day === day || entry.size === 0) continue
      if (entry.day < day && inFile > 0) break

      const top = highest(await sys.read(paths.outboxFile(owner, entry.day)))

      if (top > 0) {
        last = Math.max(last, top)
        break
      }
    }

    const n = last + 1
    const envelope = envelopeOf({ ...draft, id: tag + String(n), n, ts }, owner)

    if (envelope === undefined) throw new Error('Not an envelope: to, kind and text are needed, and a tag of letters.')

    // Only what ends in a line end is kept: a fragment is a line whose writer died, and a new line glued to it would
    // be lost with it.
    const whole = text ?? ''
    const head = whole.slice(0, whole.lastIndexOf('\n') + 1)

    await sys.write(paths.seq(owner), JSON.stringify({ n }) + '\n')
    await sys.write(file, head + JSON.stringify(envelope) + '\n')

    return envelope
  })
}

/**
 * The outbox of a name that is used again (a submanager made under the name of a module that is gone, PROTOCOL 21) goes on
 * above `last`, the highest number the books took from the seat that had the name before (`Ledger.seq`). Its folder
 * went with that seat, so the new one would count from 1, and `scanOutbox` passes every line over that the cursor has
 * behind it: its first messages would be lost while its model reads `sent`. Before the seat's first message.
 */
export function continueOutbox(sys: Sys, office: string, owner: string, last: number): Promise<void> {
  const path = officePaths(office).seq(owner)

  return locked(`${key(office)}|${owner}`, async () => {
    const seq = counter(rec(parseJson<unknown>(await sys.read(path)))?.n) ?? 0

    if (last > seq) await sys.write(path, JSON.stringify({ n: last }) + '\n')
  })
}

/**
 * The office's state for a name that is used again: nothing in it is of the seat that had the name before. Its figures and
 * its conversation go, the mail that waited for it, what the boss was told of it, and the sizes of its day files (a new
 * file of the same day and size would look like one that was read). The cursors of its outbox (`continueOutbox`) and of
 * its window's lines stay, since both only grow; and so does what the name spent this month: a limit holds for the month,
 * whoever has the seat.
 */
export function seatAgain(host: HostFile, seat: string): HostFile {
  const without = <T>(from: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(from).filter(([name]) => name !== seat))
  const others = (names: readonly string[]): string[] => names.filter(name => name !== seat)

  return {
    ...host,
    pending: without(host.pending),
    outgoing: without(host.outgoing),
    inflight: without(host.inflight),
    seats: without(host.seats),
    sizes: Object.fromEntries(Object.entries(host.sizes).filter(([name]) => !name.startsWith(`${seat}/`))),
    onboardPending: others(host.onboardPending),
    compacting: others(host.compacting),
    told: host.told.filter(mark => !mark.split(':').includes(seat)),
  }
}

/**
 * The owner's envelopes of the given days, oldest first: the complete lines of each day file in file order, the days
 * in calendar order. A day with no file gives nothing; lines that are not an envelope are left out. `from` is the
 * owner, as at ingest.
 */
export async function readOutbox(sys: Sys, office: string, owner: string, days: string[]): Promise<Envelope[]> {
  const paths = officePaths(office)
  const found: Envelope[] = []

  // ISO days sort as text.
  for (const day of [...new Set(days)].sort()) {
    const text = await sys.read(paths.outboxFile(owner, day))

    for (const line of completeLines(text ?? '')) {
      const envelope = envelopeOf(parseJson<unknown>(line), owner)

      if (envelope !== undefined) found.push(envelope)
    }
  }

  return found
}

// Lines already reported as unparsable, per `Sys` (a process has one; every test has its own): a line with no `n` is
// met again on every read of its file, and is logged the first time only.
const reported = new WeakMap<Sys, Set<string>>()

function logOnce(sys: Sys, mark: string, text: string): void {
  const seen = reported.get(sys) ?? new Set<string>()

  reported.set(sys, seen)

  if (seen.has(mark)) return

  seen.add(mark)
  sys.log(text)
}

/**
 * PROTOCOL 5: every day file of the owner whose size differs from the one in `sizes` (key `<owner>/<UTC-day>`; no
 * entry = changed), oldest day first; from each, in file order, the envelopes of its complete lines whose `n` is above
 * `cursor`. The cursor moves with every envelope taken, so one `n` is taken once. `from` is forced to the owner unless
 * the owner is `office` and the line has `auto` (step 1). A complete line that is not an envelope is skipped and
 * logged once.
 *
 * Returns the envelopes and the new sizes: `sizes` with the listed size of every file that was read. A file that
 * cannot be read keeps its old entry, so the next scan tries it again. Neither argument is changed.
 */
export async function scanOutbox(sys: Sys, office: string, owner: string, cursor: number, sizes: Record<string, number>): Promise<{ envelopes: Envelope[]; sizes: Record<string, number> }> {
  const paths = officePaths(office)
  const envelopes: Envelope[] = []
  const read: [string, number][] = []
  let top = cursor

  for (const { day, size } of await dayFiles(sys, paths.outboxDir(owner))) {
    const fileKey = `${owner}/${day}`

    if (own(sizes, fileKey) === size) continue

    const text = await sys.read(paths.outboxFile(owner, day))

    if (text === undefined) continue

    completeLines(text).forEach((line, index) => {
      const envelope = envelopeOf(parseJson<unknown>(line), owner)

      if (envelope === undefined) {
        logOnce(sys, `${key(office)}|${fileKey}|${index}`, `outbox ${fileKey} line ${index + 1} is not an envelope; skipped`)
      } else if (envelope.n > top) {
        envelopes.push(envelope)
        top = envelope.n
      }
    })

    read.push([fileKey, size])
  }

  return { envelopes, sizes: { ...sizes, ...Object.fromEntries(read) } }
}

// ---------------------------------------------------------------------------------------------------------------
// The spend log (`.crew/spend/<YYYY-MM>.jsonl`, written by the office alone)
// ---------------------------------------------------------------------------------------------------------------

const SPEND_KINDS: readonly SpendKind[] = ['run', 'compact', 'turn', 'window', 'unseen']

/**
 * A month's file is continued in the next one past this size (the listing's): a read or a write of more than 4 MiB is
 * refused by the engine, and a file that can no longer be read can no longer be added to.
 */
const SPEND_FILE_MAX = 3 * 1024 * 1024

/** A spend line with exactly the fields of the type, in one fixed order; undefined when it names no seat, kind or time. */
function spendLineOf(raw: unknown): SpendLine | undefined {
  const r = rec(raw)
  const ts = num(r?.ts)
  const seat = str(r?.seat)
  const kind = SPEND_KINDS.find(known => known === r?.kind)

  if (r === undefined || ts === undefined || seat === undefined || kind === undefined) return undefined

  return { ts, seat, kind, works: strings(r.works), model: typeof r.model === 'string' ? r.model : '', in: amount(r.in), out: amount(r.out), usd: amount(r.usd) }
}

/** The files of the spend log, a month's in the order they were filled; of one month, or of every month oldest first. */
async function spendFiles(sys: Sys, office: string, month?: string): Promise<{ month: string; nth: number; size: number }[]> {
  const found: { month: string; nth: number; size: number }[] = []

  for (const entry of await sys.list(officePaths(office).spendDir)) {
    // The first file of a month has no number; the ones it is continued in count from 2.
    const name = /^(\d{4}-\d{2})(?:\.([2-9]|[1-9]\d+))?\.jsonl$/.exec(entry.name)

    if (entry.kind !== 'file' || name === null || (month !== undefined && name[1] !== month)) continue

    found.push({ month: name[1] ?? '', nth: name[2] === undefined ? 1 : Number(name[2]), size: entry.size })
  }

  return found.sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : a.nth - b.nth))
}

// One reader or writer of the log at a time in this process: a read never meets a file half rewritten. A seat cannot
// be named like this (a name starts with a letter), so the chain is no outbox's.
const spendLock = (office: string): string => `${key(office)}|.spend`

/**
 * Adds lines to the log of `month` (`YYYY-MM`), under a mutex per office: the newest file of the month is written
 * again as its complete lines plus the new ones (there is no append), or the next file is begun when that one is full.
 * Rejects, and writes nothing, when the file is there but cannot be read (whatever the folder's listing says of it):
 * writing then would replace a month of records with one line.
 */
export function appendSpend(sys: Sys, office: string, month: string, lines: SpendLine[]): Promise<void> {
  const paths = officePaths(office)

  return locked(spendLock(office), async () => {
    const written = lines.flatMap(line => spendLineOf(line) ?? [])

    if (written.length === 0) return

    const last = (await spendFiles(sys, office, month)).pop()
    const full = last !== undefined && last.size > SPEND_FILE_MAX
    const file = paths.spendFile(month, last === undefined ? 1 : full ? last.nth + 1 : last.nth)
    const text = full ? '' : await sys.read(file)

    // `read` answers undefined for a file it cannot read as well as for one that is not there. The listing tells the
    // two apart, and where it shows no file `real` does: a listing that failed reads as an empty folder (src/io/sys.ts),
    // and the month would be taken for one that has no file yet.
    if (text === undefined && ((last !== undefined && last.size > 0) || (await sys.real(file)) !== undefined)) throw new Error(`Could not read ${file}; the spend was not recorded.`)

    // Only what ends in a line end is kept: a fragment is a line whose writer died.
    const whole = text ?? ''
    const head = whole.slice(0, whole.lastIndexOf('\n') + 1)

    await sys.write(file, head + written.map(line => JSON.stringify(line) + '\n').join(''))
  })
}

/**
 * The lines of the spend log, oldest first: of one month (all of its files), or of every month when none is named.
 * Lines that are no spend line are left out. `unreadable` names a file that is there and cannot be read (or the log's
 * folder, when a month's file is there and the folder's listing does not show it): its figures are not known, which
 * is not the same as "nothing was spent". Read under the writer's mutex.
 */
export function readSpend(sys: Sys, office: string, month?: string): Promise<{ lines: SpendLine[] } | { unreadable: string }> {
  const paths = officePaths(office)

  return locked(spendLock(office), async () => {
    const lines: SpendLine[] = []
    const files = await spendFiles(sys, office, month)

    // A month the listing shows no file of, whose first file is there: the folder could not be listed (that reads as
    // an empty folder, src/io/sys.ts), and which files the month has is not known.
    if (month !== undefined && files.length === 0 && (await sys.real(paths.spendFile(month, 1))) !== undefined) return { unreadable: paths.spendDir }

    for (const one of files) {
      const file = paths.spendFile(one.month, one.nth)
      const text = await sys.read(file)

      if (text === undefined && one.size > 0) return { unreadable: file }

      for (const line of completeLines(text ?? '')) {
        const spent = spendLineOf(parseJson<unknown>(line))

        if (spent !== undefined) lines.push(spent)
      }
    }

    return { lines }
  })
}

// ---------------------------------------------------------------------------------------------------------------
// Cards and attachments
// ---------------------------------------------------------------------------------------------------------------

/** The cards of `names` that exist and parse, by seat name. The file's place says whose card it is, whatever name it holds. */
export async function loadCards(sys: Sys, office: string, names: string[]): Promise<Record<string, Card>> {
  const paths = officePaths(office)
  const cards = await Promise.all(
    names.map(async (name): Promise<[string, Card][]> => {
      const got = await settled(sys, paths.card(name))
      const card = got.is === 'ok' ? parseCard(got.text) : undefined

      return card === undefined ? [] : [[name, { ...card, name }]]
    }),
  )

  return Object.fromEntries(cards.flat())
}

/** Writes `cards/<name>.json` and `cards/<name>.md` (the text of `renderCard`). */
export async function saveCard(sys: Sys, office: string, card: Card): Promise<void> {
  const paths = officePaths(office)

  await sys.write(paths.card(card.name), pretty(card))
  await sys.write(paths.cardMd(card.name), renderCard(card) + '\n')
}

/**
 * Text of an office-relative file, cut at `max` chars (a cut text ends in ` …`); undefined when missing or when the
 * path leaves the office (`../`, or an absolute path that is not under it).
 */
export async function readAttachment(sys: Sys, office: string, rel: string, max: number): Promise<string | undefined> {
  if (rel.trim() === '') return undefined

  const path = resolve(office, rel)

  if (!isUnder(office, path) || key(path) === key(office)) return undefined

  const text = await sys.read(path)

  if (text === undefined) return undefined
  // The cut mark ` …` needs two chars of its own; under a smaller cap (a crew file may set 0) the bare start is all.
  if (max < 2) return text.slice(0, Math.max(0, max))

  return clip(text, max).replace(HALF, '')
}

// ---------------------------------------------------------------------------------------------------------------
// The registry (src/io/registry.ts, one writer per key)
// ---------------------------------------------------------------------------------------------------------------

// A lookup that fails reads as "not registered": the session then stays inert, which is the safe side.
async function stored(sys: Sys, name: string): Promise<Raw | undefined> {
  try {
    return rec(await sys.storeGet(name))
  } catch (error) {
    sys.log(`registry read of ${name} failed: ${error instanceof Error ? error.message : String(error)}`)

    return undefined
  }
}

/**
 * Row `seat:<sessionId>` → `{ office, seat }`. `from`: written by a member's own window for the conversation a
 * `/clear` typed there started: the conversations the window held the seat under before it. crew.json names one of
 * those until the office has followed the clear. `moved`: written by a session a conversation was moved to, the id
 * that one had before (PROTOCOL 1 A conversation that moves).
 */
export function registerSeat(sys: Sys, sessionId: string, office: string, seat: string, from: string[] = [], moved?: string): Promise<void> {
  return sys.storeSet(`seat:${sessionId}`, { office, seat, ...(from.length === 0 ? {} : { from }), ...(moved === undefined ? {} : { moved }) })
}

export async function lookupSeat(sys: Sys, sessionId: string): Promise<{ office: string; seat: string; from?: string[]; moved?: string } | undefined> {
  const raw = await stored(sys, `seat:${sessionId}`)
  const office = str(raw?.office)
  const seat = str(raw?.seat)
  const from = strings(raw?.from)
  const moved = str(raw?.moved)

  return office === undefined || seat === undefined ? undefined : { office, seat, ...(from.length === 0 ? {} : { from }), ...(moved === undefined ? {} : { moved }) }
}

/** The conversation holds no seat any more: its row goes, its file too. */
export async function forgetSeat(sys: Sys, sessionId: string): Promise<void> {
  await sys.storeDrop(`seat:${sessionId}`)
}

/**
 * Row `crew:<product>` → `{ office }`, and the product's entry in the row `crews` (name → folder: what `/crew
 * open` lists). The list has no writer of its own, so it is read and written whole; when that fails the office is
 * registered all the same.
 */
export async function registerCrew(sys: Sys, product: string, office: string): Promise<void> {
  await sys.storeSet(`crew:${product}`, { office })

  try {
    await sys.storeEnsure('crews', { ...(await crewsRow(sys)), [product]: office })
  } catch (error) {
    sys.log(`registry write of crews failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** The row `crews` as it was stored: name → folder. Empty when there is none or it cannot be read. */
export async function storedCrews(sys: Sys): Promise<Record<string, string>> {
  const known = (await stored(sys, 'crews')) ?? {}

  return Object.fromEntries(Object.entries(known).flatMap(([name, office]) => (typeof office === 'string' && office !== '' ? [[name, office]] : [])))
}

/**
 * The folders the rows `crew:<product>` name: an office that was registered before the row `crews` was kept has only
 * that. Empty when the registry's keys cannot be listed.
 */
export async function registeredCrews(sys: Sys): Promise<string[]> {
  try {
    return Object.values(await crewRows(sys))
  } catch (error) {
    sys.log(`registry keys failed: ${error instanceof Error ? error.message : String(error)}`)

    return []
  }
}

/**
 * The folders the rows of the seats name, each once. A name leads to one folder alone (`crew:<product>`, `crews`), so of two
 * crews that bear one name only the one registered last is found by it; its seats still name the other. Never rejects.
 */
export async function seatedOffices(sys: Sys): Promise<string[]> {
  const found = new Map<string, string>()

  for (const name of await sys.storeKeys('seat:').catch(() => [])) {
    const row = await lookupSeat(sys, name.slice('seat:'.length))

    if (row !== undefined && !found.has(key(row.office))) found.set(key(row.office), row.office)
  }

  return [...found.values()]
}

/** An office that is gone is no crew any more: the rows that name it go. Two crews may bear one name, and then the rows can be another folder's: those stay. */
export async function forgetCrew(sys: Sys, office: string): Promise<void> {
  try {
    for (const [name, folder] of Object.entries(await crewRows(sys))) if (key(folder) === key(office)) await sys.storeDrop(`crew:${name}`)

    const crews = await storedCrews(sys)
    const left = Object.entries(crews).filter(([, folder]) => key(folder) !== key(office))

    if (left.length === 0) await sys.storeDrop('crews')
    else if (left.length < Object.keys(crews).length) await sys.storeSet('crews', Object.fromEntries(left))
  } catch (error) {
    sys.log(`${office} was not taken off the list of crews: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** Every conversation the registry gives a seat of an office to, with the ones it had before. */
export async function seatRows(sys: Sys, office: string): Promise<{ id: string; seat: string; from: string[] }[]> {
  const rows: { id: string; seat: string; from: string[] }[] = []

  for (const name of await sys.storeKeys('seat:').catch(() => [])) {
    const id = name.slice('seat:'.length)
    const row = await lookupSeat(sys, id)

    if (row !== undefined && key(row.office) === key(office)) rows.push({ id, seat: row.seat, from: [...(row.from ?? []), ...(row.moved === undefined ? [] : [row.moved])] })
  }

  return rows
}

/** Every row `crew:<product>` as name → folder. Rejects when the registry's keys cannot be listed. */
async function crewRows(sys: Sys): Promise<Record<string, string>> {
  const rows: Record<string, string> = {}

  for (const name of await sys.storeKeys('crew:')) {
    const product = name.slice('crew:'.length)
    const office = await lookupCrew(sys, product)

    if (office !== undefined) rows[product] = office
  }

  return rows
}

/**
 * The row `crews` as whoever adds a crew to it writes it back. One that is there and cannot be read (a computer that
 * went off in the middle of a write leaves half a file, and nothing else would ever mend it) is made again from the
 * rows `crew:<product>`: it is not written over with one crew alone. Rejects when those cannot be listed either.
 */
async function crewsRow(sys: Sys): Promise<Raw> {
  try {
    return rec(await sys.storeGet('crews')) ?? {}
  } catch (error) {
    sys.log(`registry read of crews failed, made again from the rows of each crew: ${error instanceof Error ? error.message : String(error)}`)

    return crewRows(sys)
  }
}

/**
 * The office that takes hold of its folder makes sure of the rows of everybody in its crew.json: `seat:<sessionId>`
 * for the manager and every member, `crew:<product>`, and the product's entry in `crews`. Rows that are right are not
 * written again. This repairs a computer an older Crew was used on: its rows are in the store of that one plugin id,
 * where a member's own window does not find them. A row that cannot be written is logged and passed. Never rejects.
 */
export async function registerTeam(sys: Sys, office: string, crew: CrewFile): Promise<void> {
  const sure = async (name: string, value: () => unknown): Promise<void> => {
    try {
      await sys.storeEnsure(name, await value())
    } catch (error) {
      sys.log(`registry write of ${name} failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  for (const { sessionId, seat } of [{ sessionId: crew.manager.sessionId, seat: MANAGER }, ...crew.members.map(one => ({ sessionId: one.sessionId, seat: one.name }))]) {
    if (sessionId !== '') await sure(`seat:${sessionId}`, () => ({ office, seat }))
  }

  if (crew.product === '') return

  await sure(`crew:${crew.product}`, () => ({ office }))
  await sure('crews', async () => ({ ...(await crewsRow(sys)), [crew.product]: office }))
}

export async function lookupCrew(sys: Sys, product: string): Promise<string | undefined> {
  return str((await stored(sys, `crew:${product}`))?.office)
}

/**
 * PROTOCOL 1 One office: another office's beat counts while it is younger than this. Three times the slowest tick: an
 * office with nothing to do looks at its files every 15 s.
 */
const BEAT_FRESH_MS = 45_000
/**
 * An office writes its own beat at most this often. The row is a file, a tick comes every 2 s while the team works,
 * and a terminal left open overnight should not write that file 40,000 times.
 */
const BEAT_EVERY_MS = 10_000

/**
 * How long this process has run its mods, in microseconds. Not the time of day: that can be set back while a session is
 * open, and the later of two loads would then look like the earlier one. This count only goes up, also over a hot
 * reload (measured with a real one). An engine that has no such count gives the time of day.
 */
function running(): number {
  const since = (globalThis as { performance?: { now?: () => number } }).performance?.now?.()

  return Math.round((since ?? Date.now()) * 1000)
}

/**
 * The mark one load of the mod's code has: a random id, with the moment it was made ahead of it (`running`), so that of
 * two loads of one process the later one can be told. Made once each time the code is loaded.
 */
export function newLoad(at: number = running()): string {
  return `${at}-${uuid()}`
}

/** When a load was made; undefined for an id that does not say. */
function madeAt(load: string): number | undefined {
  const at = /^(\d+)-/.exec(load)?.[1]

  return at === undefined ? undefined : Number(at)
}

/** How an office asks: `id` = its load, `state` = what it is to the folder (`Load`). */
export type Load = {
  id: string
  /** `new`: it has not looked at the folder yet. `view`: it looked, and another office held it. `holds`: it holds the folder. */
  state: 'new' | 'view' | 'holds'
}

/**
 * Whether the load a beat of this process's own nonce names has taken the place of `mine`. An office that has only
 * begun is the newest there is. After that the later of the two goes on: a beat of the old code that was on its way
 * while the new code began must not end the new one. Two ids that do not say when they were made: the one that held
 * the folder is the old one.
 */
function outlived(theirs: string | undefined, mine: Load | undefined): boolean {
  if (theirs === undefined || mine === undefined || theirs === mine.id || mine.state === 'new') return false

  const other = madeAt(theirs)
  const own = madeAt(mine.id)

  return other !== undefined && own !== undefined && other !== own ? other > own : mine.state === 'holds'
}

/**
 * The office heartbeat (PROTOCOL 1 One office per office folder), row `office:<office>` → `{ nonce, beat, load }`.
 * `mine` when there is no row, it is stale (its beat is 45 s old or more) or holds this nonce — and then `{ nonce,
 * beat: now, load }` is written, unless this nonce's own beat is younger than 10 s; `other` when another nonce holds
 * it with a fresh beat, and nothing is written.
 *
 * `load`: which load of the mod's code asks. A hot reload keeps the process and its nonce, and the loop of the old
 * code can go on beside the new one when a hook of it was still under way. The new office writes its load at once,
 * however young the beat is; the old one then reads a load that is not its own and gets `replaced`: nothing is
 * written, and it is to end. A row without a load (an older Crew wrote it) counts as the same one.
 *
 * The key is spelled with `key(office)`, so two spellings of one folder share it. A beat from the future counts as
 * stale once it is 45 s off, so a clock that was set back cannot keep a dead office alive. The registry has no
 * compare-and-set: of two sessions that start in the same moment both may answer `mine` once; the next beat of the
 * one that wrote first reads the other's nonce and answers `other`. A row that cannot be read or written is
 * logged and answers `mine`: the guard is against a second terminal, and failing it must not stop the only office.
 */
export async function beat(sys: Sys, office: string, nonce: string, now: number, load?: Load): Promise<'mine' | 'other' | 'replaced'> {
  const name = `office:${key(office)}`
  const held = await stored(sys, name)
  const holder = str(held?.nonce)
  const last = num(held?.beat)
  const theirs = str(held?.load)

  if (holder !== undefined && holder !== nonce && last !== undefined && Math.abs(now - last) < BEAT_FRESH_MS) return 'other'
  if (holder === nonce && outlived(theirs, load)) return 'replaced'

  // A load that is not named in the row yet names itself at once, but for one that goes on after an older Crew's row.
  const named = load === undefined || theirs === load.id || (theirs === undefined && load.state === 'holds')

  // Its own beat is young enough to hold the folder until the next tick: nothing to write.
  if (holder === nonce && named && last !== undefined && now >= last && now - last < BEAT_EVERY_MS) return 'mine'

  try {
    await sys.storeSet(name, { nonce, beat: now, ...(load === undefined ? {} : { load: load.id }) })
  } catch (error) {
    sys.log(`registry write of ${name} failed: ${error instanceof Error ? error.message : String(error)}`)
  }

  return 'mine'
}

/** Whether a newer load of the mod's code runs this process's office by now (`beat`). A look that writes nothing; a row that cannot be read answers false. */
export async function replaced(sys: Sys, office: string, nonce: string, load: Load): Promise<boolean> {
  const row = await stored(sys, `office:${key(office)}`)

  return str(row?.nonce) === nonce && outlived(str(row?.load), load)
}

/**
 * Whether an office runs this folder now, whichever process it is in: its beat is younger than 45 s. A member's own
 * window asks (it draws `office closed`, and takes no run for going on, when none does). One read of the registry; never rejects.
 */
export async function officeAlive(sys: Sys, office: string, now: number): Promise<boolean> {
  const last = num((await stored(sys, `office:${key(office)}`))?.beat)

  return last !== undefined && Math.abs(now - last) < BEAT_FRESH_MS
}

/**
 * Whether an office other than this process's own holds the folder right now: a look at the beat that writes nothing
 * (a session that only asks must not take the folder from anybody). A row that cannot be read answers false.
 */
export async function held(sys: Sys, office: string, nonce: string, now: number): Promise<boolean> {
  const found = await stored(sys, `office:${key(office)}`)
  const holder = str(found?.nonce)
  const last = num(found?.beat)

  return holder !== undefined && holder !== nonce && last !== undefined && Math.abs(now - last) < BEAT_FRESH_MS
}

/**
 * The office of this nonce stops by itself (its session ends): its beat is made stale, so the next office on the
 * folder need not wait 45 s. Another nonce's beat is left alone, and so is that of a newer load of the same process.
 * Never rejects.
 */
export async function unbeat(sys: Sys, office: string, nonce: string, load?: Load): Promise<void> {
  const name = `office:${key(office)}`

  try {
    const row = await stored(sys, name)

    if (str(row?.nonce) === nonce && !outlived(str(row?.load), load)) await sys.storeSet(name, { nonce, beat: 0, ...(load === undefined ? {} : { load: load.id }) })
  } catch (error) {
    sys.log(`registry write of ${name} failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}
