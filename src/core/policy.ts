// What may be sent (PROTOCOL 3 Inference, 4). One pure function for both sides: the manager's send runs it in the office,
// a member's send runs it in the member's own process against the ledger file the office wrote. A refusal is the send
// tool's answer and is read by a model that then decides what to do: each one says what is wrong and what to do instead.

import { isSub, orderError, superiorOf, unsaid } from './circles'
import { budgetOf, devOf, findMember, teamOf } from './config'
import { admissible, fold, orderKey, orderOf, pairKey, scopeOf, statsOf } from './ledger'
import { norm } from './paths'
import { andList, clean, dayBefore, squash, utcDay } from './text'
import { MANAGER, OFFICE, ONBOARD } from './types'
import type { CrewFile, Draft, Envelope, Kind, Ledger, OpenItem, Policy, Ready, Verdict } from './types'

export type SendCtx = {
  from: string
  crew: CrewFile
  ledger: Ledger
  /** The sender's own envelopes of today and yesterday, oldest first (those with `n` above `ledger.seq[from]` are not ingested yet and are folded in first). */
  recent: Envelope[]
  now: number
  /** Manager only: the running turn was started by the boss (needed to open work items). */
  bossTurn?: boolean
  /**
   * A member's run the office started: the ids of the batch it was started with (host.json `inflight`). With it the tool
   * knows which order the run read, and fills a report's `re` with that one. Absent when it is not known (a session
   * opened by hand, the manager's side): `re` is then the open order.
   */
  batch?: string[]
  /** Whether a submanager can lead its module now (`canLead` in src/core/schedule.ts): for one that cannot, the manager steps in. Absent: every one can. */
  able?: (seat: string) => boolean
}

/** How many times as many escalations a submanager has in a scope as a member: it also passes up what its members ask it. */
const SUB_ESCALATIONS = 2

/**
 * PROTOCOL 4 rule 2: the most chars a text of this kind may have. The kinds only the office writes (`nudge`, `notice`)
 * have no cap. The same table as the ledger's ingest re-check.
 */
export function capFor(kind: Kind, policy: Policy): number {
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
      return Infinity
  }
}

/** A field as typed by a model: trimmed, and nothing when it is empty or not text. */
function word(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

function distinct(list: readonly string[]): string[] {
  return list.filter((one, at) => list.indexOf(one) === at)
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? distinct(value.filter((one): one is string => typeof one === 'string' && one.trim() !== '').map(one => one.trim())) : []
}

function envelopeOf(ready: Ready, now: number): Envelope {
  return { ...ready, id: '', n: 0, ts: now }
}

/**
 * The ledger with the sender's own unread envelopes folded in (PROTOCOL 4): the office folds on its own clock, so two
 * asks sent in one run must already count as two when the second is judged. An envelope the office would skip is
 * skipped here too.
 */
function caughtUp(ctx: SendCtx): Ledger {
  const owner = ctx.from
  let ledger = ctx.ledger

  for (const written of [...ctx.recent].sort((a, b) => a.n - b.n)) {
    if (written.n <= (ledger.seq[owner] ?? 0)) continue

    // PROTOCOL 5 step 1: `from` is the owner of the outbox, whatever the line says; only the office writes for others.
    const env = owner === OFFICE && written.auto === true ? written : { ...written, from: owner }

    ledger = admissible(ledger, env, ctx.crew) === undefined ? fold(ledger, env, ctx.crew, owner) : { ...ledger, seq: { ...ledger.seq, [owner]: written.n } }
  }

  return ledger
}

/**
 * PROTOCOL 3 Reports: `re` is "the id of the order for that work last delivered to the sender". `order` is the open
 * order of that work. The member read it when an earlier run delivered it or when it is in the batch of the run in
 * progress; otherwise it took the place of an order while the member worked, and the report is about the newest of
 * those the member did read (the ledger's `replaces` note on the item). Undefined: no order of that work has reached
 * the member yet.
 *
 * An id the model typed stands only when it names an order the member read (the open one, or one it replaced). Any
 * other id would file the report as "about a replaced order" and leave the open order waiting without a word to
 * anyone; the id of an open order the member has not read would close it unread.
 */
function orderRead(order: OpenItem, batch: string[] | undefined, typed: string | undefined): string | undefined {
  const before = Array.isArray(order.replaces) ? order.replaces : []
  // The member has read the open order: an earlier run delivered it, or it is in the batch of the run in progress.
  const read = batch === undefined || order.deliveredAt !== undefined || batch.includes(order.id)

  // A typed id that names the open order stands only when the member read that order: typing the id of an order
  // that arrived mid-run (the refusal names it) must not close it unread.
  if (typed !== undefined && ((typed === order.id && read) || before.includes(typed))) return typed
  if (read) return order.id

  return [...before].reverse().find(id => batch.includes(id)) ?? before[0]
}

// PROTOCOL 3 Inference, on a ledger that is caught up. What cannot be inferred is left empty (`to` as ''), so the rules
// name it in their own order; the two errors here are the ones inference itself defines.
function prepare(draft: Draft, ctx: SendCtx, ledger: Ledger): { draft: Ready } | { error: string } {
  const { crew } = ctx
  const office = ctx.from === OFFICE
  // Only the office writes in another seat's name, and only `auto` envelopes.
  const from = office && draft.auto === true ? (word(draft.from) ?? ctx.from) : ctx.from
  const kind = draft.kind
  const member = findMember(crew, from) !== undefined
  const answers = kind === 'reply' || kind === 'bounce' || kind === 'report'

  let to = word(draft.to)
  let work = word(draft.work)
  let re = answers ? word(draft.re)?.replace(/^#/, '') : undefined
  let text = typeof draft.text === 'string' ? clean(draft.text).trim() : ''

  if (kind === 'reply' || kind === 'bounce') {
    const item = re === undefined ? undefined : ledger.open.find(one => one.id === re && one.to === from)

    // `to` and `work` come from the item it answers. An id that names no such item is left for rule 3 to refuse.
    if (item !== undefined && (item.kind === 'escalate' || (kind === 'reply' && item.kind === 'ask'))) {
      to = item.from
      work = item.work
    }

    const colleague = word(draft.colleague)

    if (kind === 'bounce' && text === '' && colleague !== undefined) {
      const colleagues = teamOf(crew).map(one => one.name).filter(name => name !== to && name !== from)

      if (!colleagues.includes(colleague)) {

        return { error: `colleague: no member named "${colleague}".${colleagues.length > 0 ? ` The team: ${colleagues.join(', ')}.` : ''}` }
      }

      text = `Take this to ${colleague} directly.`
    }
  }

  if (member && work === undefined && (kind === 'ask' || kind === 'tell' || kind === 'escalate' || kind === 'report')) {
    // The onboarding order is the office's own: only the report on it is in that work.
    const orders = ledger.open.filter(item => item.kind === 'order' && item.to === from && (kind === 'report' || item.work !== ONBOARD))
    const works = distinct(orders.flatMap(item => (item.work === undefined ? [] : [item.work])))

    if (works.length > 1) return { error: `name the work: ${works.map(one => `work=${one}`).join(' or ')}.` }

    work = works[0]
  }

  // PROTOCOL 21: whoever gave the piece reads the report on it and answers the questions about it. The office looks this
  // up again when it takes the envelope in (`superiorOf`), since the piece may have another giver by then.
  if (kind === 'report' || kind === 'escalate') to = superiorOf(crew, ledger, from, work)

  if (member && kind === 'report') {
    const order = work === undefined ? undefined : orderOf(ledger, work, from)

    // A report answers an order. Without one there is nothing it could close, and reports have no budget of their own.
    if (order === undefined) return { error: work === undefined ? 'you have no open order: there is nothing to report.' : `you have no open order in ${work}: there is nothing to report.` }

    if (office) {
      // The office writes a report for a member about one order, and names it.
      re ??= order.id
    } else {
      // PROTOCOL 3 Reports: the tool fills `re`.
      re = orderRead(order, ctx.batch, re)

      if (re === undefined) return { error: `#${order.id}, a new order in ${order.work ?? ''}, has not reached you yet: end your turn, it wakes you.` }
    }
  }

  const ready: Ready = { from, to: to ?? '', kind, text }
  const attach = distinct(strings(draft.attach).map(path => norm(path)))
  const cards = strings(draft.with).filter(name => name !== to)

  if (work !== undefined) ready.work = work
  if (re !== undefined) ready.re = re
  if (kind === 'report' && draft.status !== undefined) ready.status = draft.status
  if (kind === 'escalate' && draft.category !== undefined) ready.category = draft.category
  if (kind === 'escalate' && draft.force === true) ready.force = true
  if (attach.length > 0) ready.attach = attach
  if (cards.length > 0) ready.with = cards
  // Never a model's own field (`draftOf` takes none of that name): the caller found these words where the boss typed them.
  if (kind === 'order' && word(draft.said) !== undefined) ready.said = clean(draft.said ?? '').trim()
  if (office && draft.auto === true) ready.auto = true
  if (office && draft.urgent === true) ready.urgent = true

  return { draft: ready }
}

/** PROTOCOL 3 Inference; also turns a `bounce` with `colleague` and no text into "Take this to <colleague> directly." */
export function complete(draft: Draft, ctx: SendCtx): { draft: Ready } | { error: string } {
  const ledger = caughtUp(ctx)
  const made = prepare(draft, ctx, ledger)

  if ('error' in made || made.draft.to !== '') return made

  // No recipient could be inferred: rule 1 says why (the kind, the id it answers, or simply a missing name).
  return { error: admissible(ledger, envelopeOf(made.draft, ctx.now), ctx.crew) ?? 'name the recipient: to=<seat>.' }
}

/** `in W-3`, or the words for the scope of mail that names no work. */
function where(scope: string): string {
  return scope.startsWith('day:') ? 'today outside a work item' : `in ${scope}`
}

// Rule 4: in a paused scope only `report` and `reply` pass. The office always passes.
function pausedError(ledger: Ledger, ready: Ready, scope: string, ctx: SendCtx): string | undefined {
  const { kind, from } = ready

  if (!statsOf(ledger, scope).paused) return undefined
  if (ctx.from === OFFICE || from === OFFICE) return undefined
  if (kind === 'report' || kind === 'reply') return undefined

  const day = scope.startsWith('day:')
  const what = day ? "today's mail outside a work item" : scope

  if (kind === 'order' && from !== MANAGER) return `${what} is paused: its message budget is used up and only report and reply go out. Report partial and say what is left to do.`

  return from === MANAGER
    ? `${what} is paused: its message budget (${budgetOf(ctx.crew, scope)}) is used up and only a reply goes out. Tell the boss: /crew budget ${day ? 'today' : scope} +20 raises it.`
    : `${what} is paused: its message budget is used up and only report and reply go out. Decide with what you have and say so in your report.`
}

// Rule 5: the budgets of the scope.
function budgetError(ledger: Ledger, ready: Ready, scope: string, crew: CrewFile): string | undefined {
  const { policy } = crew
  const { kind, from, to } = ready
  const stats = statsOf(ledger, scope)
  const manager = from === MANAGER
  const at = where(scope)

  if (kind === 'ask') {
    const used = stats.asks[pairKey(from, to)] ?? 0
    const open = ledger.open.filter(item => item.kind === 'ask' && item.from === from && item.to === to && item.scope === scope).length

    if (used >= policy.askBudgetPerPair) {
      return manager
        ? `no more asks between you and ${to} ${at} (${used} of ${policy.askBudgetPerPair}): decide with what you have, or tell the boss what is stuck.`
        : `no more asks between you and ${to} ${at} (${used} of ${policy.askBudgetPerPair}): decide with what you have and state the assumption in your report, or escalate.`
    }

    if (open >= policy.maxOpenAsksPerPair) {
      const owed = `${to} still owes you ${open} ${open === 1 ? 'answer' : 'answers'} ${at}`

      return manager
        ? `${owed}: wait for them, or decide with what you have.`
        : `${owed}: end your turn and wait, or decide with what you have and state the assumption in your report, or escalate.`
    }
  }

  if (kind === 'tell') {
    const used = stats.tells[`${from}>${to}`] ?? 0

    if (used >= policy.tellBudgetPerPair) {
      return manager
        ? `no more tells to ${to} ${at} (${used} of ${policy.tellBudgetPerPair}): put what matters in an order, or tell the boss what is stuck.`
        : `no more tells to ${to} ${at} (${used} of ${policy.tellBudgetPerPair}): put what matters in your report.`
    }
  }

  if (kind === 'escalate') {
    const used = stats.escalations[from] ?? 0
    const most = isSub(crew, from) ? policy.escalateBudget * SUB_ESCALATIONS : policy.escalateBudget

    if (used >= most) {
      return `no more escalations ${at} (${used} of ${most}): decide with what you have and state the assumption in your report, or report blocked.`
    }
  }

  if (kind === 'order') {
    const used = stats.orders[orderKey(from, to)] ?? 0

    if (used >= policy.orderBudget) return `no more orders to ${to} ${at} (${used} of ${policy.orderBudget}): ${manager ? 'tell the boss what is stuck' : 'say what is stuck in your report'}.`
  }

  return undefined
}

// Rule 6: the same thing said twice. Only for the kinds nothing else limits to one: a `reply`, `bounce` or `report` is
// tied to its open item by rule 3. "Same scope" is the same work; mail that names none is compared across today and
// yesterday, or midnight would let every duplicate through once.
function duplicateError(ledger: Ledger, ready: Ready, ctx: SendCtx): string | undefined {
  const { kind, from, to } = ready

  if (kind !== 'ask' && kind !== 'tell' && kind !== 'escalate') return undefined

  const today = utcDay(ctx.now)
  const days = [today, dayBefore(today)]
  const text = squash(ready.text)
  const same = ctx.recent.find(
    sent =>
      sent.kind === kind &&
      sent.to === to &&
      sent.work === ready.work &&
      (ctx.from === OFFICE ? sent.from : ctx.from) === from &&
      days.includes(utcDay(sent.ts)) &&
      squash(sent.text) === text,
  )

  if (same === undefined) return undefined

  if (kind === 'tell') return `already sent as #${same.id}.`

  // An ask or escalation that is no longer open was answered: asking again would only buy the same answer.
  return ledger.open.some(item => item.id === same.id)
    ? `already sent as #${same.id}: the answer wakes you, end your turn.`
    : `already sent as #${same.id} and answered: work with that answer.`
}

// PROTOCOL 21: who may order whom goes by the positions and by who leads the piece now. Judged here alone and not when
// the office takes the envelope in (`admissible`): a move between the two must not swallow an order its sender was told
// is sent.
function givesError(ledger: Ledger, ready: Ready, ctx: SendCtx): string | undefined {
  const { from, to, work } = ready

  if (ready.kind !== 'order' || work === undefined || ctx.from === OFFICE) return undefined

  return orderError(ctx.crew, ledger, from, to, work, ctx.able ?? (() => true))
}

// PROTOCOL 21: a submanager is done when each of its members in this item has said something; `partial` and `blocked`
// always pass, or a member that is stuck would silence the one above it.
function doneError(ledger: Ledger, ready: Ready, crew: CrewFile): string | undefined {
  if (ready.kind !== 'report' || ready.status !== 'done' || ready.work === undefined || !isSub(crew, ready.from)) return undefined

  const names = unsaid(ledger, ready.from, ready.work)

  if (names.length === 0) return undefined

  // The way out for a member that is paused or at its limit: nobody would be woken by its report.
  const otherwise = 'If one cannot go on, report partial.'

  return names.length === 1
    ? `${andList(names)} has not reported on ${ready.work} yet. End your turn: its report wakes you. ${otherwise}`
    : `${andList(names)} have not reported on ${ready.work} yet. End your turn: their reports wake you. ${otherwise}`
}

/** `complete`, then rules 1–6. The first failing rule wins. */
export function validate(draft: Draft, ctx: SendCtx): Verdict {
  const ledger = caughtUp(ctx)
  const made = prepare(draft, ctx, ledger)

  if ('error' in made) return { ok: false, reason: made.error }

  const ready = made.draft
  const env = envelopeOf(ready, ctx.now)
  const scope = scopeOf(env)
  const reason =
    admissible(ledger, env, ctx.crew) ??
    givesError(ledger, ready, ctx) ??
    doneError(ledger, ready, ctx.crew) ??
    pausedError(ledger, ready, scope, ctx) ??
    budgetError(ledger, ready, scope, ctx.crew) ??
    duplicateError(ledger, ready, ctx)

  return reason === undefined ? { ok: true, draft: ready } : { ok: false, reason }
}

/** What the classifier chooses between (PROTOCOL 4 rule 7): the first lets the escalation through, the second refuses it. */
export const TRIAGE_LABELS: readonly [decision: string, detail: string] = ['manager decision', 'implementation detail']

export const TRIAGE_REFUSAL =
  'this reads as an implementation question; ask the colleague who owns it. If it needs a decision from whoever gave you the work, send it again with force=true and one sentence why.'

/** PROTOCOL 4 rule 8 (member side): an onboarding `done` report from a member that has no card yet. */
export const NO_CARD_REFUSAL = 'your card is not saved yet. Save it with the card tool (a refusal there says what to shorten), then send this report again.'

/**
 * A member's `escalate` without `force` while `policy.triage` is on. The member that changes Crew has no colleague to ask
 * instead, and what a submanager asks is mostly what its members asked it: their questions pass.
 */
export function needsTriage(draft: Ready, crew: CrewFile): boolean {
  return draft.from !== devOf(crew)?.name && !isSub(crew, draft.from) && draft.kind === 'escalate' && draft.force !== true && crew.policy.triage && findMember(crew, draft.from) !== undefined
}
