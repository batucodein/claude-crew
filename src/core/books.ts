// The books in figures (PROTOCOL 10 Spend): how full a conversation is, what a running total says was spent, and what
// the spend log says a month cost. Pure: figures in, figures and text out. The office keeps the books (src/host/host.ts)
// and the log (src/io/office.ts); nothing here reads a clock, a file or the machine's time zone.

import { limitOf } from './config'
import { usd } from './text'
import { MANAGER } from './types'
import type { CrewFile, HostFile, SpendLine } from './types'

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
