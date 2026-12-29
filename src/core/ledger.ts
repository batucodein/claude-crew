// The ledger: what the office knows about mail. Where each outbox was read to, how much every scope has used, and
// what still waits for an answer (PROTOCOL 3, 4 Totals, 5 step 2). Pure: a ledger in, a new ledger out.
//
// The office folds every envelope it reads. A member folds its own unread envelopes before it validates a send
// (`policy.ts`), so both sides count the same way with the same code.

import { giverOf, goesAlong, isSub, passOn, subsOf } from './circles'
import { budgetOf, devOf, findMember, isOpenWork, isSeat, teamOf, workOf } from './config'
import { isAbs, norm } from './paths'
import { firstLine, utcDay } from './text'
import { BOSS, MANAGER, OFFICE, ONBOARD } from './types'
import type { CrewFile, Envelope, Kind, Ledger, OpenItem, Policy, ScopeStats } from './types'

/** How many ids of finished orders are kept (Ledger.doneOrders). */
const DONE_ORDERS = 200

/** PROTOCOL 4 rule 3: the refusal for a `reply` or `bounce` that answers nothing. */
const NOTHING_OPEN = 'nothing open with that id — a tell or a reply is never answered.'

/** How many replaced orders one order remembers; the order budget of a work is far below it. */
const REPLACED = 8

// A table's own entry: a key such as `constructor` is no entry.
function own<T>(table: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined
}

export function newLedger(): Ledger {
  return { v: 1, at: 0, seq: {}, open: [], scopes: {}, doneOrders: [] }
}

/** PROTOCOL 3 Scope: the work, else `day:<UTC-day>`. Budgets are counted per scope. */
export function scopeOf(env: { work?: string; ts: number }): string {
  return env.work !== undefined && env.work !== '' ? env.work : `day:${utcDay(env.ts)}`
}

/** The key of two seats whatever the direction: the names sorted, joined by `|`. */
export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

function isDay(scope: string): boolean {
  return scope.startsWith('day:')
}

/**
 * A scope's stats; zeroes when it has none yet. PROTOCOL 4 Totals: a paused `day:` scope hands its pause to the next
 * day's scope, so a `day:` scope with no stats of its own is paused when the newest day scope before it is. (Not just
 * the calendar day before: a day on which nothing was sent must not end a pause that only the boss ends.)
 */
export function statsOf(ledger: Ledger, scope: string): ScopeStats {
  const stats = own(ledger.scopes, scope)

  if (stats !== undefined) return stats

  let before = ''

  // ISO days sort as text.
  if (isDay(scope)) for (const other of Object.keys(ledger.scopes)) if (isDay(other) && other < scope && other > before) before = other

  return { total: 0, asks: {}, tells: {}, escalations: {}, orders: {}, paused: before !== '' && own(ledger.scopes, before)?.paused === true }
}

// ---------------------------------------------------------------------------------------------------------------
// Rules 1–3 of PROTOCOL 4. Each reason is read by the model that sent the envelope: what is wrong, what to do instead.
// ---------------------------------------------------------------------------------------------------------------

type Role = 'manager' | 'sub' | 'member' | 'office'

function roleOf(crew: CrewFile, seat: string): Role | undefined {
  if (seat === MANAGER) return 'manager'
  if (seat === OFFICE) return 'office'

  if (findMember(crew, seat) === undefined) return undefined

  return isSub(crew, seat) ? 'sub' : 'member'
}

/** PROTOCOL 3, the table's "from" column. */
const SENDS: Record<Role, readonly Kind[]> = {
  manager: ['order', 'ask', 'reply', 'tell', 'bounce'],
  sub: ['order', 'ask', 'reply', 'tell', 'report', 'escalate', 'bounce'],
  member: ['ask', 'reply', 'tell', 'report', 'escalate'],
  office: ['order', 'nudge', 'notice'],
}

const WHO_SENDS: Record<Role, string> = {
  manager: 'the manager sends kind=order, ask, reply, tell or bounce.',
  sub: 'a submanager sends kind=order, ask, reply, tell, report, escalate or bounce.',
  member: 'a member sends kind=ask, reply, tell, report or escalate.',
  office: 'the office sends order, nudge or notice.',
}

function isMember(crew: CrewFile, seat: string): boolean {
  return findMember(crew, seat) !== undefined
}

// The members a sender can name, as the end of a refusal. The tools carry no roster (PROTOCOL 7), so this is where a
// model learns the names. The member that changes Crew itself is none of them.
function team(crew: CrewFile, from: string): string {
  const names = teamOf(crew).map(member => member.name).filter(name => name !== from)

  return names.length > 0 ? ` The team: ${names.join(', ')}.` : ''
}

function noSeat(crew: CrewFile, from: string, to: string): string {
  if (crew.retired.some(gone => gone.name === to)) return `${to} was let go; decide without it.`

  return `no seat named "${to}".${team(crew, from)}`
}

function article(kind: string): string {
  return /^[aeiou]/.test(kind) ? `an ${kind}` : `a ${kind}`
}

// The product's team and the member that changes Crew itself do not write to each other, in neither direction: a wish
// about Crew comes from the boss, and what it is worth to him is not a colleague's to say.
function acrossError(crew: CrewFile, from: string, to: string): string | undefined {
  const dev = devOf(crew)?.name

  if (dev === undefined || (from !== dev && to !== dev) || !isMember(crew, from) || !isMember(crew, to)) return undefined

  return from === dev ? `you work on Crew itself, not on the product: ${to} is not yours to write to. Escalate a question.` : `${dev} works on Crew itself, not on the product. A wish or a fault about Crew goes in your report.`
}

// Rule 1: the kind is one this sender may send to this recipient; the recipient exists and is not the sender.
function seatsError(ledger: Ledger, env: Envelope, crew: CrewFile): string | undefined {
  const { from, to, kind } = env
  const role = roleOf(crew, from)

  if (role === undefined) return crew.retired.some(gone => gone.name === from) ? `${from} is no longer on the team.` : `${from} is not on the team.`
  if (!SENDS[role].includes(kind)) return WHO_SENDS[role]

  // The recipient of an answer comes from the item it answers: without one, the id is what is wrong.
  if (to === '' && (kind === 'reply' || kind === 'bounce')) return answerError(ledger, env) ?? `name the recipient: to=<seat>.${team(crew, from)}`
  if (to === '') return `name the recipient: to=<seat>.${team(crew, from)}`
  if (to === from) return 'you cannot write to yourself.'

  const apart = acrossError(crew, from, to)

  if (apart !== undefined) return apart

  switch (kind) {
    case 'order':
    case 'bounce':
      if (isMember(crew, to)) return undefined

      return to === MANAGER || to === BOSS || to === OFFICE ? `${article(kind)} goes to a member.${team(crew, from)}` : noSeat(crew, from, to)

    case 'report':
    case 'escalate':
      if (to === MANAGER || isSub(crew, to)) return undefined

      return subsOf(crew).length === 0 ? `${article(kind)} goes to the manager: leave to out.` : `${article(kind)} goes to whoever gave you the work: leave to out.`

    case 'ask':
    case 'tell': {
      const below = role === 'member' || role === 'sub'

      if (to === BOSS) return below ? 'only the manager talks to the boss: send a report or an escalate.' : 'the boss reads your own answer: say it there, send is for the team.'

      if (below && to === MANAGER) {
        if (from === devOf(crew)?.name) return kind === 'ask' ? 'a question goes to the manager as kind=escalate with a category.' : 'put it in your report.'

        const who = role === 'sub' ? 'a submanager' : 'a member'

        return kind === 'ask'
          ? `${who} reaches the manager with report or escalate: use kind=escalate with a category, or ask the colleague who owns it.`
          : `${who} reaches the manager with report or escalate: put it in your report.`
      }

      return isSeat(crew, to) ? undefined : noSeat(crew, from, to)
    }

    default:
      return isSeat(crew, to) ? undefined : noSeat(crew, from, to)
  }
}

/** Rule 2 caps. Kinds only the office writes (`nudge`, `notice`) have none. The same table as `policy.capFor`. */
function capOf(kind: Kind, policy: Policy): number | undefined {
  switch (kind) {
    case 'ask':
    case 'tell':
    case 'escalate':
    case 'bounce':
      return policy.maxChars

    case 'reply':
    case 'report':
      return policy.maxReportChars

    case 'order':
      return policy.maxOrderChars

    default:
      return undefined
  }
}

// Rule 2: text not empty and within the cap. What the office writes itself (its own envelopes and `auto` ones) is not
// measured: a skipped onboarding order or auto reply would leave its item open for good.
function textError(env: Envelope, policy: Policy): string | undefined {
  const cap = capOf(env.kind, policy)

  if (cap === undefined || env.from === OFFICE || env.auto === true) return undefined

  const text = typeof env.text === 'string' ? env.text : ''

  if (text.trim() === '') return 'the text is empty: write what you have to say.'
  if (text.length <= cap) return undefined

  return env.kind === 'report'
    ? `shorten it and keep the detail in your repo: ${text.length} chars, a report takes ${cap}.`
    : `shorten it: ${text.length} chars, ${article(env.kind)} takes ${cap}.`
}

function filled(list: string[] | undefined): list is string[] {
  return Array.isArray(list) && list.length > 0
}

function openWorks(crew: CrewFile): string[] {
  return crew.works.filter(work => work.closedAt === null).map(work => work.id)
}

/** The works a member has a part in: an open order of its own, or an open ask addressed to it (PROTOCOL 3 Inference). */
function partOf(ledger: Ledger, seat: string): string[] {
  const works: string[] = []

  for (const item of ledger.open) {
    if (item.to !== seat || (item.kind !== 'order' && item.kind !== 'ask')) continue
    if (item.work !== undefined && item.work !== ONBOARD && !works.includes(item.work)) works.push(item.work)
  }

  return works
}

// `reply`, `bounce`: `re` names an open item addressed to the sender, of a kind this answer closes.
function answerError(ledger: Ledger, env: Envelope): string | undefined {
  const { kind, from } = env
  const re = env.re ?? ''

  if (re === '') {
    const waiting = ledger.open.filter(item => item.to === from && (item.kind === 'ask' || item.kind === 'escalate')).map(item => `#${item.id} from ${item.from}`)

    return waiting.length > 0
      ? `${article(kind)} needs re=<id of what it answers>. Open for you: ${waiting.join(', ')}.`
      : `${article(kind)} needs re=<id of what it answers>, and nothing is open for you — a tell or a reply is never answered.`
  }

  const item = ledger.open.find(one => one.id === re)

  if (item === undefined || item.to !== from) return NOTHING_OPEN

  if (item.kind === 'order') return `#${re} is an order: answer it with kind=report.`
  if (kind === 'bounce' && item.kind !== 'escalate') return `#${re} is an ask: answer it with kind=reply.`

  // An envelope as written names the item's sender; a draft that names nobody yet is completed from the item.
  return env.to === '' || env.to === item.from ? undefined : `#${re} came from ${item.from}: leave to out.`
}

// An attachment is read by the office and put into the recipient's prompt: only the files of that work, and a path
// that is one line (it becomes a line of the frame).
function attachOk(path: string, work: string): boolean {
  if (isAbs(path) || /^[A-Za-z]:/.test(path) || /[\u0000-\u001f]/.test(path)) return false

  const parts = norm(path).split(/[\\/]/)

  return parts.length >= 3 && parts[0] === 'work' && parts[1] === work
}

function workError(env: Envelope, crew: CrewFile, member: boolean): string | undefined {
  const { work, kind, from } = env

  if (work === undefined) return undefined

  // PROTOCOL 3 Work items: `onboard` is for the office's order and the report on it (and the office's own reminders).
  if (work === ONBOARD) return from === OFFICE || kind === 'report' ? undefined : `onboard is the office's own work item: ${member ? 'leave work out' : 'name an open work item'}.`
  if (isOpenWork(crew, work)) return undefined

  const what = workOf(crew, work) !== undefined ? `${work} is closed` : `no work item ${work}`

  if (member) return `${what}: leave work out.`

  const open = openWorks(crew)

  return open.length > 0 ? `${what}. Open: ${open.join(', ')}.` : `${what}, and none is open: open one with the work tool first.`
}

// Rule 3: what the kind needs (the table, Reports, Work items, Inference).
function needsError(ledger: Ledger, env: Envelope, crew: CrewFile): string | undefined {
  const { kind, from, work } = env
  const member = isMember(crew, from)

  if (kind !== 'order' && (filled(env.attach) || filled(env.with))) return 'attach and with go on an order only: put it in the text.'

  const badWork = workError(env, crew, member)

  if (badWork !== undefined) return badWork

  switch (kind) {
    case 'order': {
      if (work === undefined && member) {
        const mine = ledger.open.flatMap(item => (item.kind === 'order' && item.to === from && item.work !== undefined && item.work !== ONBOARD ? [item.work] : []))

        // Never filled in from the one it has: an order out of a talk with the boss belongs to none of its items.
        return mine.length > 0 ? `an order needs work=<id>. You have a part in ${mine.join(', ')}.` : 'an order needs work=<id>, and you have a part in no work item: escalate what has to be done.'
      }

      if (work === undefined) {
        const open = openWorks(crew)

        return open.length > 0 ? `an order needs work=<id>. Open: ${open.join(', ')}.` : 'an order needs a work item: open one with the work tool first, then send the order with work=<id>.'
      }

      const attach = env.attach ?? []
      const names = env.with ?? []
      const stray = attach.find(path => !attachOk(path, work))
      const stranger = names.find(name => !teamOf(crew).some(member => member.name === name))

      if (attach.length > 3) return 'at most 3 attach files: merge them or put the rest in the text.'
      if (stray !== undefined) {
        const own = member ? `modules/${from}` : 'contracts'

        return `attach "${firstLine(stray, 80)}" is not a file under work/${work}/: write it there and give its path from the office folder, like work/${work}/${own}/orders.md.`
      }
      if (names.length > 4) return 'at most 4 names in with.'
      if (stranger !== undefined) return `with: no member named "${stranger}".${team(crew, from)}`

      return undefined
    }

    case 'report':
      if (work === undefined) return 'a report needs work=<id>.'
      if (env.status !== 'done' && env.status !== 'blocked' && env.status !== 'partial') return 'a report needs status=done, blocked or partial.'

      return env.re === undefined || env.re === '' ? 'a report needs re=<id of the order it answers>.' : undefined

    case 'escalate':
      if (env.category !== 'architecture' && env.category !== 'contract' && env.category !== 'blocked' && env.category !== 'scope') {
        return 'an escalate needs category=architecture, contract, blocked or scope.'
      }

      break

    case 'reply':
    case 'bounce':
      return answerError(ledger, env)

    default:
      break
  }

  // PROTOCOL 3 Inference: a member names only a work it has a part in. (A report is filed whatever became of its order.)
  if (member && work !== undefined && (kind === 'ask' || kind === 'tell' || kind === 'escalate')) {
    const mine = partOf(ledger, from)

    if (!mine.includes(work)) return `you have no open order or ask in ${work}: leave work out${mine.length > 0 ? `, or name ${mine.join(' or ')}` : ''}.`
  }

  return undefined
}

/**
 * Ingest re-check, rules 1–3 of PROTOCOL 4 for an envelope as written (no budgets): undefined when admissible, else the
 * reason. `policy.validate` runs the same rules on a draft before it is written, so the reasons speak to the sender.
 */
export function admissible(ledger: Ledger, env: Envelope, crew: CrewFile): string | undefined {
  return seatsError(ledger, env, crew) ?? textError(env, crew.policy) ?? needsError(ledger, env, crew)
}

// ---------------------------------------------------------------------------------------------------------------
// Folding
// ---------------------------------------------------------------------------------------------------------------

function bump(table: Record<string, number> | undefined, key: string): Record<string, number> {
  const before = table ?? {}

  return { ...before, [key]: (own(before, key) ?? 0) + 1 }
}

/**
 * The key orders are counted under (`ScopeStats.orders`): the member, for those of the manager and the office; a
 * submanager's apart from them, `billing>orders`, so that a new giver does not find them used up by the one before.
 */
export function orderKey(from: string, to: string): string {
  return from === MANAGER || from === OFFICE ? to : `${from}>${to}`
}

/** Whether this envelope gives a submanager its first part in a work item: the item then gets more messages (PROTOCOL 21). Asked before the envelope is folded. */
export function firstPart(ledger: Ledger, env: Envelope, crew: CrewFile): boolean {
  return env.kind === 'order' && env.from === MANAGER && env.work !== undefined && isSub(crew, env.to) && own(statsOf(ledger, scopeOf(env)).orders, env.to) === undefined
}

// PROTOCOL 4 Totals: every envelope counts toward its scope (nudges, notices and auto envelopes too: the budget bounds
// wakes), and the scope pauses when the total reaches its budget.
function tally(stats: ScopeStats, env: Envelope, budget: number, pauses: boolean): ScopeStats {
  const total = stats.total + 1
  const next: ScopeStats = { ...stats, total, paused: stats.paused || (pauses && total >= budget) }

  if (env.kind === 'ask') return { ...next, asks: bump(stats.asks, pairKey(env.from, env.to)) }
  if (env.kind === 'tell') return { ...next, tells: bump(stats.tells, `${env.from}>${env.to}`) }
  if (env.kind === 'escalate') return { ...next, escalations: bump(stats.escalations, env.from) }
  if (env.kind === 'order') return { ...next, orders: bump(stats.orders, orderKey(env.from, env.to)) }

  return next
}

function itemOf(env: Envelope, kind: OpenItem['kind'], scope: string): OpenItem {
  return {
    id: env.id,
    kind,
    from: env.from,
    to: env.to,
    ...(env.work !== undefined && env.work !== '' ? { work: env.work } : {}),
    scope,
    ts: env.ts,
    first: firstLine(env.text, 80),
    reminded: false,
  }
}

/**
 * Folds one admissible envelope read from `owner`'s outbox (PROTOCOL 5 step 2): `seq[owner]`, the scope's total and
 * counters, the pause at the budget, and the open
 * items it opens, replaces, closes or marks. A `done` report that closes its order adds the order id to `doneOrders`.
 *
 * With submanagers (PROTOCOL 21): work that gets another giver by an order takes the open questions about it along; an
 * order of the manager to a submanager puts what the manager gave its members in that item under it; and its `done`
 * closes what its members left `partial` or `blocked` there.
 */
export function fold(ledger: Ledger, env: Envelope, crew: CrewFile, owner: string): Ledger {
  const scope = scopeOf(env)
  const seq = { ...ledger.seq, [owner]: Math.max(own(ledger.seq, owner) ?? 0, env.n) }
  // The office's note about work the boss did with a member himself (`ride`), and what wakes nobody (`quiet`), is
  // nobody's message: it bounds no wake.
  const counted = env.ride !== true && env.quiet !== true
  // `onboard` holds one order and one report per hire for the life of the crew, and no command raises its budget: it
  // is counted and never paused.
  const stats = statsOf(ledger, scope)
  // A part the office gave is no message either, but that there was one is kept: the item gets its messages once (`firstPart`).
  const parts = env.kind === 'order' && !counted && own(stats.orders, orderKey(env.from, env.to)) === undefined ? { ...ledger.scopes, [scope]: { ...stats, orders: { ...stats.orders, [orderKey(env.from, env.to)]: 0 } } } : ledger.scopes
  const scopes = counted ? { ...ledger.scopes, [scope]: tally(stats, env, budgetOf(crew, scope), scope !== ONBOARD) } : parts

  let open = ledger.open
  let doneOrders = ledger.doneOrders

  switch (env.kind) {
    case 'order': {
      // An older open order for the same work and member is replaced (PROTOCOL 3).
      const before: OpenItem | undefined = open.find(item => item.id !== env.id && item.kind === 'order' && item.to === env.to && item.work === env.work)

      // Another giver takes the piece over: the questions about it are that one's to answer now.
      if (before !== undefined) open = passOn(ledger, [before.id], giverOf(env)).ledger.open

      const old = before === undefined ? undefined : open.find(item => item.id === before.id)
      const made: OpenItem = itemOf(env, 'order', scope)

      // An order the member read ends what came before it; one it has not read yet may still be in a running batch.
      if (old !== undefined) made.replaces = (old.deliveredAt !== undefined ? [old.id] : [...(old.replaces ?? []), old.id]).slice(-REPLACED)

      open = [...open.filter(item => item.id !== env.id && item !== old), made]

      if (env.from === MANAGER && env.work !== undefined && isSub(crew, env.to)) open = passOn({ open }, goesAlong(crew, { open }, env.to, env.work), env.to).ledger.open

      break
    }

    case 'ask':
    case 'escalate':
      open = [...open.filter(item => item.id !== env.id), itemOf(env, env.kind, scope)]
      break

    case 'reply':
      open = open.filter(item => !(item.id === env.re && item.to === env.from && (item.kind === 'ask' || item.kind === 'escalate')))
      break

    case 'bounce':
      open = open.filter(item => !(item.id === env.re && item.to === env.from && item.kind === 'escalate'))
      break

    case 'report': {
      const order = env.work === undefined ? undefined : orderOf(ledger, env.work, env.from)

      // PROTOCOL 3 Reports: a report acts on the open order only when `re` is that order's id. Any other report is
      // about an order that was replaced or is already done: it is filed and the open order stays as it is.
      if (order === undefined || env.re !== order.id) break

      if (env.status === 'done') {
        open = open.filter(item => item !== order)
        const closed = [order.id]

        if (isSub(crew, env.from)) {
          const gave = open.filter(item => item.kind === 'order' && item.from === env.from && item.work === env.work)

          closed.push(...gave.filter(item => item.state !== undefined).map(item => item.id))
          open = open.filter(item => !closed.includes(item.id))
          // `done` is refused while a member has said nothing (`validate`). One that was asked again in the moment
          // between has nobody above it who still has a part here: its report goes to the manager.
          open = passOn({ open }, gave.filter(item => item.state === undefined).map(item => item.id), MANAGER).ledger.open
        }

        doneOrders = [...doneOrders.filter(id => !closed.includes(id)), ...closed].slice(-DONE_ORDERS)
      } else if (env.status === 'blocked' || env.status === 'partial') {
        const marked: OpenItem = { ...order, state: env.status, stateAt: env.ts }

        open = open.map(item => (item === order ? marked : item))
      }

      break
    }

    default:
      break
  }

  return { ...ledger, seq, scopes, open, doneOrders }
}

// ---------------------------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------------------------

/** What waits for an answer from `seat`. */
export function openTo(ledger: Ledger, seat: string): OpenItem[] {
  return ledger.open.filter(item => item.to === seat)
}

/** What `seat` waits on. */
export function openFrom(ledger: Ledger, seat: string): OpenItem[] {
  return ledger.open.filter(item => item.from === seat)
}

/** The open order of `seat` in `work`: there is at most one, a newer one replaces it. */
export function orderOf(ledger: Ledger, work: string, seat: string): OpenItem | undefined {
  return ledger.open.find(item => item.kind === 'order' && item.to === seat && item.work === work)
}

/**
 * Whether a report answered the order that is (or was) the live one: `re` is the open order's id or in `doneOrders`.
 * False = "about a replaced order" (PROTOCOL 3 Reports). The answer is the same before and after the report is folded.
 */
export function reportIsCurrent(ledger: Ledger, report: Envelope): boolean {
  if (report.re === undefined || report.re === '') return false
  if (ledger.doneOrders.includes(report.re)) return true

  return report.work !== undefined && orderOf(ledger, report.work, report.from)?.id === report.re
}

/**
 * Whether an envelope still matters to its recipient: false for an order/ask/escalate whose open item is gone
 * (answered, replaced, closed), and for the office's word about an order (`re` of a quiet notice: somebody else leads it
 * now) once that order is reported done: it waited for the next mail, and would ask for a second report. Everything else
 * is information and stays live.
 */
export function live(ledger: Ledger, env: Envelope): boolean {
  if (env.kind === 'notice' && env.quiet === true && env.re !== undefined) return ledger.open.some(item => item.id === env.re)
  if (env.kind !== 'order' && env.kind !== 'ask' && env.kind !== 'escalate') return true

  return ledger.open.some(item => item.id === env.id)
}

// ---------------------------------------------------------------------------------------------------------------
// Changes the office makes
// ---------------------------------------------------------------------------------------------------------------

// PROTOCOL 3 Reports: "a later envelope in that work" — later than the report that set the state. A run reads its
// whole batch before it reports, so mail sent before the report is not news; without this, a member that reports
// `blocked` after a colleague's reply would be asked to report again when that run's batch is marked delivered. The
// office's own reminder is no news either: it is what `reminded` records. Nor is what wakes nobody (`quiet`): that
// somebody else leads the work now asks for no second report on it.
function restarts(env: Envelope, order: OpenItem): boolean {
  if (env.work === undefined || env.work !== order.work || env.id === order.id || env.kind === 'nudge' || env.quiet === true) return false

  return order.state === undefined || order.stateAt === undefined || env.ts > order.stateAt
}

function cleared(order: OpenItem): OpenItem {
  if (order.state === undefined && !order.reminded) return order

  const { state: _state, stateAt: _stateAt, ...rest } = order

  return { ...rest, reminded: false }
}

/**
 * The batch was read by `to` at `now`: sets `deliveredAt` on the open items among it; for each envelope with a work,
 * clears `state` and `reminded` of the recipient's open order in that work unless the envelope is that order (then
 * obligation 2 applies to the order again). A `nudge` clears nothing, and neither does mail sent before the report
 * that set the state.
 *
 * `now` is when the recipient's model read the batch: for a member the start of the run that carried it (the batch is
 * the run's prompt), given once the run has succeeded. PROTOCOL 6 obligation 1 compares it with the time of the asks
 * the member sent itself.
 */
export function deliver(ledger: Ledger, batch: Envelope[], to: string, now: number): Ledger {
  const ids = new Set(batch.map(env => env.id))

  const open = ledger.open.map(item => {
    if (item.to !== to) return item

    // A run that failed may have read the item before this one did (`handed`): what the member sent then was sent after it.
    const read: OpenItem = ids.has(item.id) && item.deliveredAt === undefined ? { ...item, deliveredAt: Math.min(item.handedAt ?? now, now) } : item

    return read.kind === 'order' && batch.some(env => restarts(env, read)) ? cleared(read) : read
  })

  return { ...ledger, open }
}

/**
 * Notes that a run carried these items to `to` and failed: `at` is the start of that run. Only the first such time is
 * kept. The items stay undelivered (the batch goes again), but an ask the member sent during the failed run counts as
 * sent after it read them, so it is not nudged for waiting on its own question (PROTOCOL 6 Obligations 1).
 */
export function handed(ledger: Ledger, batch: Envelope[], to: string, at: number): Ledger {
  const ids = new Set(batch.map(env => env.id))

  return { ...ledger, open: ledger.open.map(item => (item.to === to && ids.has(item.id) && item.deliveredAt === undefined && item.handedAt === undefined ? { ...item, handedAt: at } : item)) }
}

/** Marks these open items as reminded: the next step for them is the office's own answer (PROTOCOL 6 Obligations). */
export function remind(ledger: Ledger, ids: string[]): Ledger {
  return { ...ledger, open: ledger.open.map(item => (ids.includes(item.id) && !item.reminded ? { ...item, reminded: true } : item)) }
}

/**
 * Closes what is open to a seat that left, and its own questions (PROTOCOL 6 Roster). The counts stay: they are history.
 * The orders a submanager gave stay open, for members work on them: the office gives them to whoever takes over
 * (`passOn`) before it calls this.
 */
export function dropSeat(ledger: Ledger, seat: string): Ledger {
  return { ...ledger, open: ledger.open.filter(item => item.to !== seat && (item.from !== seat || item.kind === 'order')) }
}

/** Drops the open items of a closed work item (PROTOCOL 3 Work items). */
export function dropWork(ledger: Ledger, work: string): Ledger {
  return { ...ledger, open: ledger.open.filter(item => item.work !== work) }
}

/**
 * Ends a scope's pause (the boss raised its budget). The scope gets stats of its own even when it had none, so a
 * `day:` scope stops taking the pause of the day before.
 */
export function unpause(ledger: Ledger, scope: string): Ledger {
  return { ...ledger, scopes: { ...ledger.scopes, [scope]: { ...statsOf(ledger, scope), paused: false } } }
}
