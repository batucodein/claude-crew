// The books in figures (PROTOCOL 10 Spend): how full a conversation is, what a running total says was spent, and what
// the spend log says a month cost. Pure: figures in, figures and text out. The office keeps the books (src/host/host.ts)
// and the log (src/io/office.ts); nothing here reads a clock, a file or the machine's time zone.

import { limitOf } from './config'
import { ownWords } from './frames'
import { priceOf } from './prices'
import { firstLine, usd } from './text'
import { MANAGER, ONBOARD } from './types'
import type { CrewFile, Envelope, HostFile, Price, SeatRecord, SeatStats, SpendLine, WindowLine } from './types'

/**
 * Below this many dollars a difference of two cost figures is the arithmetic's, not money: totals are sums of
 * fractions that do not add up to the last digit. A millionth of a dollar is a hundredth of the cheapest request.
 */
export const DUST = 1e-6

// ---------------------------------------------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------------------------------------------

/** A token count as the `autocompact` setting writes one (`200k`, `1M`, `150000`, `0.5m`); undefined for `auto`, for none and for anything else. */
export function tokenCount(setting: string | null): number | undefined {
  const found = /^(\d+(?:\.\d+)?)([kKmM]?)$/.exec((setting ?? '').trim())

  if (found === null) return undefined

  const unit = (found[2] ?? '').toLowerCase()
  const tokens = Math.round(Number(found[1]) * (unit === 'm' ? 1_000_000 : unit === 'k' ? 1000 : 1))

  return tokens > 0 ? tokens : undefined
}

/**
 * What a conversation's size is measured against: the smaller of the model's window and the member's `autocompact`
 * setting when that is a token count. The engine itself compacts a member there, so 100% is where it would cut in the
 * middle of a run. Undefined when no window is known. The manager has no such setting: its base is its window.
 */
export function contextBase(window: number, autocompact: string | null): number | undefined {
  if (!(window > 0)) return undefined

  const cut = tokenCount(autocompact)

  return cut === undefined ? window : Math.min(window, cut)
}

/** How full a conversation is, as a whole percentage of its base; null when no window is known. */
export function contextPercent(tokens: number, window: number, autocompact: string | null): number | null {
  const base = contextBase(window, autocompact)

  return base === undefined ? null : Math.round((Math.max(0, tokens) / base) * 100)
}

// ---------------------------------------------------------------------------------------------------------------
// Warm or cold (G2), and what a cold seat's next prompt costs (G4)
// ---------------------------------------------------------------------------------------------------------------

/**
 * How long after a request the provider's cache is taken to hold what that request wrote and read. An entry lives one
 * hour and every read renews it; five minutes are left as a margin. The office holds the whole team's shared start
 * to the same figure (its cold start, src/host/host.ts).
 *
 * not run: warm and cold were never checked against a real cache. The hour was measured for a member's run on a
 * subscription; the manager's terminal, a member's own window, a conversation that was just compacted and an update
 * of Claude Code between two runs were not.
 */
export const WARM_MS = 55 * 60_000

/**
 * The same for a seat whose last run wrote entries that live five minutes (`SeatStats.cacheShort`): four minutes.
 *
 * not run: an account whose conversations get five-minute entries (an API key, usage credits) was never run here.
 */
export const WARM_SHORT_MS = 4 * 60_000

/** `warm` or `cold`, and how long ago the seat's model last answered, in milliseconds. */
export type Warmth = { word: 'warm' | 'cold'; ageMs: number }

/**
 * Whether a seat's next request reads its conversation from the provider's cache (`warm`) or writes it again
 * (`cold`), as far as the books know (G2). Undefined: the seat has made no request in its present conversation, and
 * there is no word for it.
 *
 * - `running`: a run of the seat is in progress (the manager: a turn). It is warm, and its age is 0.
 * - Warm while its last request is younger than 55 minutes; younger than 4 minutes when its last run wrote
 *   five-minute entries. Cold from then on.
 * - `key`: `launchKey` of the settings the seat has now; leave it out for the manager, which has none here. A seat
 *   whose last run was started with another key is cold whatever the clock says: the boss changed its model, its
 *   effort or its tools, and the next request cannot read what the old ones cached.
 * - `base`: the member's base now. A seat whose last run was started with another base (`launchBase`) is cold too:
 *   the base stands in what a member's session is told about itself.
 *
 * What the office does not see keeps a seat warm without the books knowing: a subagent that goes on after its turn,
 * a compaction typed by hand, the small requests the engine makes between turns.
 */
export function warmthOf(stats: Pick<SeatStats, 'lastRequestAt' | 'cacheShort' | 'launchKey' | 'launchBase'> | undefined, now: number, seat: { key?: string; base?: string; running?: boolean } = {}): Warmth | undefined {
  if (seat.running === true) return { word: 'warm', ageMs: 0 }
  if (stats === undefined || !(stats.lastRequestAt > 0)) return undefined

  // A clock that was set back makes no request one of the future.
  const ageMs = Math.max(0, now - stats.lastRequestAt)
  // The base is held against the one of the last run only where the books name that one: a seat that last ran under
  // a build which did not keep it is not made cold by that alone.
  const changed = (seat.key !== undefined && stats.launchKey !== seat.key) || (seat.base !== undefined && stats.launchBase !== undefined && stats.launchBase !== seat.base)

  return { word: !changed && ageMs < (stats.cacheShort ? WARM_SHORT_MS : WARM_MS) ? 'warm' : 'cold', ageMs }
}

/**
 * What the next prompt of a cold seat costs, in US dollars (G4): its conversation as the books last weighed it, at
 * the price of writing it to the cache for the model that last ran. An estimate, not a figure of the books: a member
 * reads part of its start from the team's shared cache, and the prompt adds its own text.
 *
 * Undefined, and then no price is shown:
 * - the seat is not cold (`warmth` is what `warmthOf` answered for it);
 * - its model has no price (`own`: the boss's `prices` of crew.json, which win over the table of src/core/prices.ts);
 * - its settings changed since its last run (`key`, as for `warmthOf`): the id of the model that will answer is not
 *   known before it ran;
 * - its last run wrote five-minute entries: the rate of such an entry is not in the table;
 * - the books hold no size of its conversation.
 *
 * not run: a price for a conversation above 200,000 tokens, and for one that Claude Code summarized by itself after
 * an idle hour (the prompt then pays for a summary, not for the whole conversation).
 */
export function nextPromptUsd(stats: Pick<SeatStats, 'contextTokens' | 'model' | 'cacheShort' | 'launchKey'> | undefined, warmth: Warmth | undefined, seat: { key?: string; own?: Readonly<Record<string, Price>> } = {}): number | undefined {
  if (stats === undefined || warmth?.word !== 'cold' || stats.cacheShort || !(stats.contextTokens > 0)) return undefined
  if (seat.key !== undefined && stats.launchKey !== seat.key) return undefined

  const price = priceOf(stats.model, seat.own)

  return price === undefined ? undefined : (stats.contextTokens * price.cacheWrite) / 1_000_000
}

// ---------------------------------------------------------------------------------------------------------------
// What a seat last did (G6)
// ---------------------------------------------------------------------------------------------------------------

/** How much of an order's first line and of a seat's last words its record keeps. */
const TASK_CHARS = 80
const LAST_CHARS = 120

/** What an order to the member that changes Crew is about: the title of its work item. Its text begins with a heading and what the boss typed. Undefined for any other seat. */
export function wishOf(crew: Pick<CrewFile, 'members' | 'works'> | undefined, seat: string, order: Pick<Envelope, 'work'> | undefined): string | undefined {
  return order?.work !== undefined && crew?.members.find(one => one.name === seat)?.dev === true ? crew.works.find(one => one.id === order.work)?.title : undefined
}

/**
 * The `task` of a seat's record: the work id and the first line of the order (`W-3 Add discount codes to checkout`), or `title` where the order has a better one.
 * The onboarding order is the office's own text, so its task is the work id alone. '' without an order.
 */
export function taskOf(order: Pick<Envelope, 'work' | 'text'> | undefined, title?: string): string {
  if (order === undefined) return ''
  if (order.work === ONBOARD) return ONBOARD

  return [order.work ?? '', firstLine(title ?? order.text, TASK_CHARS)].filter(part => part !== '').join(' ')
}

/**
 * The `last` of a seat's record: the first line of the last report the run sent (`report`); when it sent none, of the
 * run's final text (`final`), unless that is one of the mod's own (`done`, the line of a turn cut at the limit, the
 * line of a nested session): a run's final text is the mod's far more often than the model's. '' when neither says
 * anything.
 */
export function lastOf(report: string | undefined, final: string): string {
  const said = firstLine(report ?? '', LAST_CHARS)

  return said !== '' ? said : ownWords(final) ? '' : firstLine(final, LAST_CHARS)
}

/**
 * G6 for a turn in a member's own window: its line feeds the fields a run's record has. The task is none (the boss
 * talked to it himself), `last` is the start of the member's answer. Git was asked by the window only for a turn
 * that changed something, and for the count alone: such a line gives the branch, the commit and the count, and no
 * names; a turn that changed nothing leaves git's words as the record had them.
 */
export function turnRecord(before: SeatRecord | undefined, line: Pick<WindowLine, 'ts' | 'text' | 'changed' | 'branch' | 'commit' | 'files'>): SeatRecord {
  const git = line.changed ? { branch: line.branch, commit: line.commit, files: line.files, names: [] } : { branch: before?.branch ?? '', commit: before?.commit ?? '', files: before?.files ?? null, names: before?.names ?? [] }

  return { at: line.ts, task: '', last: lastOf(undefined, line.text), ...git }
}

// ---------------------------------------------------------------------------------------------------------------
// Running totals
// ---------------------------------------------------------------------------------------------------------------

/**
 * What a conversation's running total holds beyond what is booked with it (`own`) and what the books already cover
 * (`kept`): spend the office did not see happen. A session's cost only grows, across every process that resumes it, so
 * nothing is lost between two totals. Nothing while the books have never seen this conversation's total (`kept`
 * undefined): what it cost before the office looked is not theirs to book.
 */
export function unseenOf(total: number, kept: number | undefined, own: number): number {
  if (kept === undefined) return 0

  const rest = total - kept - own

  return rest > DUST ? rest : 0
}

// ---------------------------------------------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------------------------------------------

/**
 * Reached: nothing is left of the limit, or less than the arithmetic's own error. A month's total is a sum of
 * differences of running totals ($1.90 - $0.90 is a hair under $1), and the hook that cuts a turn stops at this same
 * figure: judged by a bare `>=`, a seat it has cut would not read as stopped, and every turn of it would be cut at
 * its first step with no word on its row.
 */
export function reached(limit: number, spent: number): boolean {
  return limit - spent <= DUST
}

/**
 * A seat is at its limit when a limit is set and the month's total has reached it. Judged by the record as it
 * stands: the office turns it over at the top of every cycle, so inside the office it is this month's.
 */
export function atLimit(crew: CrewFile, host: HostFile, seat: string): boolean {
  const limit = limitOf(crew, seat)

  return limit !== null && reached(limit, host.spend.seats[seat] ?? 0)
}

/**
 * What a seat has left in `month` (`YYYY-MM`, the judge's own calendar): its limit, less the month's total in the
 * books, less `unbooked`, what the judge knows was spent and the books do not hold yet. Undefined without a limit.
 * This is for whoever judges outside the office (a session's own hook): the record may still be last month's there,
 * and a record of another month counts as nothing.
 */
export function leftOf(crew: CrewFile, host: HostFile, seat: string, month: string, unbooked = 0): number | undefined {
  const limit = limitOf(crew, seat)

  return limit === null ? undefined : limit - (host.spend.month === month ? (host.spend.seats[seat] ?? 0) : 0) - unbooked
}

/** `limit reached ($5.00)`: the note on the row of a seat at its limit, and the start of what the boss is told. */
export function limitNote(limit: number): string {
  return `limit reached (${usd(limit)})`
}

/** The answer to `/crew limit`: the limit in force and where the seat stands against it. */
export function limitLine(crew: CrewFile, host: HostFile, seat: string): string {
  const limit = limitOf(crew, seat)
  const spent = host.spend.seats[seat] ?? 0

  return limit === null ? `${seat}: no limit` : `${seat}: limit ${usd(limit)} a month · ${usd(spent)} spent${reached(limit, spent) ? ', still stopped' : ''}`
}

// ---------------------------------------------------------------------------------------------------------------
// The spend log
// ---------------------------------------------------------------------------------------------------------------

/** What each seat's lines add up to: the month's record in the books is this sum over the month's log. */
export function monthTotals(lines: readonly SpendLine[]): Record<string, number> {
  const totals = new Map<string, number>()

  for (const line of lines) totals.set(line.seat, (totals.get(line.seat) ?? 0) + line.usd)

  // `fromEntries` defines every key as the object's own, so a seat named like a property of every object stays a key.
  return Object.fromEntries(totals)
}

/** The calendar month before `month` (`YYYY-MM`). */
function monthBefore(month: string): string {
  const year = Number(month.slice(0, 4))
  const at = Number(month.slice(5, 7))

  return at <= 1 ? `${String(year - 1).padStart(4, '0')}-12` : `${String(year).padStart(4, '0')}-${String(at - 1).padStart(2, '0')}`
}

const SPEND_USAGE = 'usage: /crew spend [month|last|YYYY-MM|all]'

/**
 * The period a spend question names. Nothing or `month`: the current one (`month`, as the caller's calendar has it);
 * `last`: the one before it; `YYYY-MM`: that month; `all`: every month on record (`month` undefined).
 */
export function periodOf(word: string, month: string): { label: string; month: string | undefined } | { error: string } {
  const asked = word.trim().toLowerCase()

  if (asked === '' || asked === 'month') return { label: month, month }
  if (asked === 'last') return { label: monthBefore(month), month: monthBefore(month) }
  if (asked === 'all') return { label: 'all', month: undefined }
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(asked)) return { label: asked, month: asked }

  return { error: SPEND_USAGE }
}

const some = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`

/**
 * `/crew spend` and the manager's `spend` tool: the period's total, one line per seat that has a line in it (highest
 * first), and one line of works. A seat's figure counts every line of it; its runs are its `run` lines (the manager's
 * turns its `turn` lines), so spend that was found unseen or made in a window is in the figure and in no run. A run's
 * cost is split evenly over its works, as on the Work tab. `limits`: each seat's limit as it is set now; a seat that
 * has one reads `· limit $5.00`.
 */
export function spendText(label: string, lines: readonly SpendLine[], limits: Record<string, number | null> = {}): string {
  if (lines.length === 0) return `spend ${label} · nothing recorded`

  const seats = new Map<string, { usd: number; runs: number }>()
  const works = new Map<string, number>()
  let total = 0

  for (const line of lines) {
    const seat = seats.get(line.seat) ?? { usd: 0, runs: 0 }

    seats.set(line.seat, { usd: seat.usd + line.usd, runs: seat.runs + (line.kind === (line.seat === MANAGER ? 'turn' : 'run') ? 1 : 0) })
    total += line.usd

    for (const work of line.works) works.set(work, (works.get(work) ?? 0) + line.usd / line.works.length)
  }

  // `hasOwn`: a seat named like a property of every object has no limit by that name.
  const limitPart = (name: string): string => (Object.hasOwn(limits, name) && typeof limits[name] === 'number' ? ` · limit ${usd(limits[name] ?? 0)}` : '')
  // A stable sort: seats that spent the same stay in the order they first spent.
  const rows = [...seats].sort((a, b) => b[1].usd - a[1].usd).map(([name, seat]) => `${name} ${usd(seat.usd)} · ${some(seat.runs, name === MANAGER ? 'turn' : 'run')}${limitPart(name)}`)

  return [`spend ${label} · ${usd(total)}`, ...rows, ...(works.size === 0 ? [] : [[...works].map(([id, spent]) => `${id} ${usd(spent)}`).join(' · ')])].join('\n')
}
