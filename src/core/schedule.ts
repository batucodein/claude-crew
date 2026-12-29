// The scheduler (PROTOCOL 6): everything the office should do now, as pure functions over its state. `plan` decides,
// the office applies. Nothing here waits, spawns or writes; the same input always gives the same actions.
//
// Obligations are conditions, not events: they are checked on every pass for every seat that is at rest, so one that
// was missed (the office stopped between a run's end and the nudge) is found again on the next pass.

import { atLimit, contextPercent } from './books'
import { giverOf, isSub, subsOf, superiorOf } from './circles'
import { devOf, effective, findMember, isOpenWork, teamOf } from './config'
import { coreNow } from './coresync'
import { DONE_CHARS, nudgeText } from './frames'
import { live, openFrom, openTo, orderOf } from './ledger'
import { andList } from './text'
import { BOSS, MANAGER, OFFICE, ONBOARD } from './types'
import type { Action, Envelope, Ledger, OpenItem, PlanInput, Policy, Ready } from './types'

/** PROTOCOL 6 Failures: the second wait after a failed run, and every wait after that. */
const SECOND_WAIT_MS = 300_000
const LATER_WAIT_MS = 1_800_000

/** What a colleague's card takes in a frame, for batching (cards are capped: a purpose line and five short lists). */
const CARD_CHARS = 600

/** Why a seat cannot be run now. `unchecked`: the liveness check failed, so nobody may be started. */
type Unable = 'gone' | 'paused' | 'limit' | 'hold' | 'elsewhere' | 'retry' | 'unchecked'

// ---------------------------------------------------------------------------------------------------------------
// Words the office writes. Short: each one costs a recipient tokens.
// ---------------------------------------------------------------------------------------------------------------

/** PROTOCOL 6 Undeliverable: "orders is paused / in error / open in another terminal". */
const REASON: Partial<Record<Unable, string>> = {
  paused: 'is paused',
  limit: 'is at its spend limit',
  hold: 'is in error',
  retry: 'is in error',
  elsewhere: 'is open in another terminal',
}

const DECIDE = 'decide without it and state the assumption'
const UNREPORTED = 'stopped without reporting'

function where(item: { id: string; work?: string }): string {
  return item.work === undefined ? `#${item.id}` : `#${item.id} (${item.work})`
}

// ---------------------------------------------------------------------------------------------------------------
// Seats
// ---------------------------------------------------------------------------------------------------------------

function unable(input: PlanInput, seat: string, pause = true): Unable | undefined {
  const member = findMember(input.crew, seat)
  const { runtime, host, now } = input

  // The boss has the member's own window open, or asked for it a moment ago: the conversation is his. Read before
  // anything else, and from the window's own beat: the liveness list knows nothing of it.
  if (runtime.windows[seat] !== undefined) return 'elsewhere'
  if (member === undefined) return 'gone'
  // `pause` false: for a compaction the boss asked for, which a pause does not stop (every other reason does).
  if (member.paused && pause) return 'paused'
  // Its month's spend has reached its limit: no run and no compaction until the boss raises it or the month turns.
  if (atLimit(input.crew, host, seat)) return 'limit'
  if (host.seats[seat]?.hold !== undefined) return 'hold'
  if (runtime.elsewhere?.includes(seat) === true) return 'elsewhere'
  if ((runtime.retryAt[seat] ?? 0) > now) return 'retry'

  // A failed or unreadable check means nobody may be started: two processes on one session id fork its history.
  return runtime.elsewhere === undefined ? 'unchecked' : undefined
}

/** Not paused, no hold, retry time passed, session not live elsewhere (`runtime.elsewhere` undefined = nobody is able). */
export function able(input: PlanInput, seat: string): boolean {
  return unable(input, seat) === undefined
}

/**
 * Whether a seat runs now or by itself in a moment, for whoever would go on without it: a submanager for the manager that
 * would step in (`SendCtx.able`), a member for the submanager that waits for its report. Not while it is paused, at its
 * limit, in an error hold, or open in a window. A failed check of the open sessions says nothing about it, and the short
 * waits after a first and a second failed run are over by themselves (an office that starts again finds every run it had
 * at work failed once): neither is a reason to pass it by.
 */
export function canLead(input: PlanInput, seat: string): boolean {
  const why = unable(input, seat)

  return why === undefined || why === 'unchecked' || (why === 'retry' && (input.host.seats[seat]?.attempts ?? 0) <= 2)
}

/** Backoff after `attempts` failed runs in a row: retryMs, then 5 min, then 30 min. */
export function retryDelay(attempts: number, policy: Policy): number {
  if (attempts <= 1) return policy.retryMs

  return attempts === 2 ? SECOND_WAIT_MS : LATER_WAIT_MS
}

/**
 * Since when a seat that cannot run has been out of reach: the end of its last run, or its last failure while it waits
 * out a retry. Mail that waited behind the seat's own run has not waited on a seat that cannot be reached, and the
 * short waits after a first and second failure (and after every office start, which fails the runs it finds in
 * flight) are shorter than anyone's patience.
 */
function outSince(input: PlanInput, seat: string, why: Unable): number {
  const stats = input.host.seats[seat]
  const ran = stats?.lastRunAt ?? 0

  if (why !== 'retry') return ran

  return Math.max(ran, (input.runtime.retryAt[seat] ?? 0) - retryDelay(stats?.attempts ?? 1, input.crew.policy))
}

// ---------------------------------------------------------------------------------------------------------------
// Mail
// ---------------------------------------------------------------------------------------------------------------

/** What the manager gets at once (PROTOCOL 6 Manager delivery): an escalation that passed triage, or that a submanager did not answer (its member has waited for that one already), a `blocked` report, an urgent notice. */
export function isUrgent(env: Envelope): boolean {
  if (env.kind === 'escalate') return env.force !== true || env.passed !== undefined
  if (env.kind === 'report') return env.status === 'blocked'

  return env.kind === 'notice' && env.urgent === true
}

/**
 * Chars an envelope will take in a frame, for batching: its text, its attachments, and 600 per card in `with`. The
 * attachments count with their real size when the office measured it at ingest (`sizes['att:<id>']`, each file cut to
 * `maxAttachChars`), else with the worst case, `maxAttachChars` each. With the worst case alone an order with two
 * contracts never shared a batch (measured: a reply and an order from one manager turn cost two wakes). Of a `done`
 * report its reader is given the start alone.
 */
export function frameSize(env: Envelope, policy: Policy, sizes?: Record<string, number>): number {
  const worst = (env.attach?.length ?? 0) * policy.maxAttachChars
  const measured = sizes === undefined ? undefined : Object.hasOwn(sizes, `att:${env.id}`) ? sizes[`att:${env.id}`] : undefined
  const attached = measured !== undefined && Number.isFinite(measured) && measured >= 0 ? Math.min(measured, worst) : worst

  const text = isDone(env) ? Math.min(env.text.length, DONE_CHARS) : env.text.length

  return text + (env.said?.length ?? 0) + attached + (env.with?.length ?? 0) * CARD_CHARS
}

/**
 * A queue's batch (PROTOCOL 6 Member runs): the head always, whatever its size, then more
 * in order while the batch stays within maxBatch and maxBatchChars. Envelopes that are no longer `live` are left out.
 * Empty only when nothing live is queued. Reports are outside maxBatch: only a submanager has any in its queue, and it
 * was made to wait until it has them all.
 */
export function batchFor(queue: Envelope[], ledger: Ledger, policy: Policy, sizes?: Record<string, number>): Envelope[] {
  const mail = queue.filter(env => live(ledger, env))
  const batch: Envelope[] = []
  let chars = 0
  let counted = 0

  for (const env of mail) {
    const size = frameSize(env, policy, sizes)
    const report = env.kind === 'report'

    if (batch.length > 0 && ((!report && counted >= policy.maxBatch) || chars + size > policy.maxBatchChars)) break

    batch.push(env)
    chars += size
    if (!report) counted += 1
  }

  return batch
}

/**
 * What the member that changes Crew itself is handed of its queue: the mail of one wish, so that a run works on one
 * and releases for it. The wish it was ordered first goes first, a later answer about it too: what was begun is ended
 * before the next begins. Mail that names no work goes along. `wish` is undefined when nothing names one.
 */
export function wishMail(queue: Envelope[], ledger: Ledger, dev: string): { wish?: string; mail: Envelope[] } {
  const mail = queue.filter(env => live(ledger, env))
  const named = mail.flatMap(env => (env.work === undefined ? [] : [env.work]))
  const wish = openTo(ledger, dev).find(item => item.kind === 'order' && item.work !== undefined && named.includes(item.work))?.work ?? named[0]

  return wish === undefined ? { mail } : { wish, mail: mail.filter(env => env.work === undefined || env.work === wish) }
}

/** Mail of the manager's queue that may ride on a boss prompt: done/partial reports, replies, the office's notes about work he did with a member himself, and what wakes nobody. */
export function rideAlong(queue: Envelope[]): Envelope[] {
  return queue.filter(env => env.kind === 'reply' || (env.kind === 'report' && (env.status === 'done' || env.status === 'partial')) || env.ride === true || env.quiet === true)
}

// A `tell` and a non-urgent `notice` expect nothing back: alone they wait for the member's next wake.
function waits(env: Envelope): boolean {
  return env.quiet === true || env.kind === 'tell' || (env.kind === 'notice' && env.urgent !== true)
}

function isDone(env: Envelope): boolean {
  return env.kind === 'report' && env.status === 'done'
}

// What a submanager waits to have together (PROTOCOL 21), as the manager does: one run for all, not one for each.
function gathers(env: Envelope): boolean {
  return env.kind === 'report' && (env.status === 'done' || env.status === 'partial')
}

// ---------------------------------------------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------------------------------------------

/**
 * Everything the office should do now. Each action's precondition is removed by applying it, so applying all of them
 * and planning again yields nothing new for an unchanged world. In this order: stale pending mail (`drop`, `pass`),
 * member runs, manager delivery, obligations 1–2, undeliverable mail, onboarding sync, compaction. `runtime.halted`
 * set → nothing.
 */
export function plan(input: PlanInput): Action[] {
  const { now, crew, host, runtime } = input

  if (runtime.halted !== undefined) return []

  const { policy } = crew
  const ledger = host.ledger
  const drops: Action[] = []
  const runs: Action[] = []
  const duties: Action[] = []
  const stuck: Action[] = []
  const sync: Action[] = []
  const compactions: Action[] = []

  const isMember = (seat: string): boolean => findMember(crew, seat) !== undefined
  const subs = new Set(subsOf(crew))
  const write = (list: Action[], draft: Ready): void => void list.push({ do: 'write', draft })

  // ---- Stale mail. What a model is reading right now is left alone: its run or turn settles it.
  const queues: Record<string, Envelope[]> = {}

  for (const seat of [MANAGER, ...crew.members.map(member => member.name), ...Object.keys(host.pending).filter(key => key !== MANAGER && !isMember(key)).sort()]) {
    const queue = host.pending[seat] ?? []

    if (queue.length === 0 || seat === BOSS || seat === OFFICE) continue

    if (seat !== MANAGER && !isMember(seat)) {
      // PROTOCOL 6 Undeliverable: mail to a removed seat is answered at once. Nobody will ever read this queue. (The
      // answer is a notice: the ledger admits no reply in the name of a seat that is gone.)
      for (const env of queue) {
        const item = ledger.open.find(one => one.id === env.id)

        if (item === undefined) continue

        if (env.kind === 'ask' && (env.from === MANAGER || isMember(env.from))) write(drops, { from: OFFICE, to: env.from, kind: 'notice', text: `${seat} was let go; decide without it` })
        // To whoever leads the piece now: it may have another giver than the one who wrote the order.
        if (env.kind === 'order' && item.from !== OFFICE) write(drops, { from: OFFICE, to: isMember(item.from) ? item.from : MANAGER, kind: 'notice', urgent: true, text: `${seat} was let go: order ${where(env)} reached nobody` })
      }

      // What a submanager that is gone was asked and told by its members is the manager's: the office gives it to
      // whoever takes over, and what is left here (it went on an older Crew, or by hand) is read all the same.
      const up = queue.filter(env => env.kind === 'report' || (env.kind === 'escalate' && live(ledger, env))).map(env => env.id)
      const rest = queue.filter(env => !up.includes(env.id)).map(env => env.id)

      if (up.length > 0) drops.push({ do: 'pass', seat, ids: up })
      if (rest.length > 0) drops.push({ do: 'drop', seat, ids: rest })

      continue
    }

    const reading = seat === MANAGER ? runtime.submitting : (runtime.running[seat]?.batch ?? [])
    const stale = queue.filter(env => !live(ledger, env) && !reading.includes(env.id))

    if (stale.length > 0) drops.push({ do: 'drop', seat, ids: stale.map(env => env.id) })

    queues[seat] = queue.filter(env => live(ledger, env))
  }

  const queueOf = (seat: string): Envelope[] => queues[seat] ?? []
  // An item the office can still act on: its sender is on the team and its work is open. Fire and close drop the
  // others; a crew.json edited by hand does not, and what the office wrote about them the ledger would refuse.
  const standing = (item: OpenItem): boolean =>
    (item.from === MANAGER || item.from === OFFICE || isMember(item.from)) && (item.work === undefined || isOpenWork(crew, item.work))
  // An onboarding order that was reported on is the office's own and nobody follows it up: it holds no seat awake.
  const hasOrder = (seat: string): boolean =>
    ledger.open.some(item => item.kind === 'order' && item.to === seat && standing(item) && !(item.work === ONBOARD && item.state !== undefined))
  // An order the seat has read: one that is only in the books (written, still on its way) keeps nobody at work yet.
  const readsOrder = (seat: string): boolean =>
    ledger.open.some(item => item.kind === 'order' && item.to === seat && item.deliveredAt !== undefined && standing(item) && !(item.work === ONBOARD && item.state !== undefined))
  // PROTOCOL 6 Member runs: mail that is more than tells and non-urgent notices — or those and an open order the
  // member has read. An order still in the queue wakes by itself; one still on its way would wake the seat for the
  // tell alone and again for the order seconds later (measured: two wakes where one would do).
  // A submanager's gathered reports (PROTOCOL 21) are apart from both: they wake it when nothing more is expected.
  const wakes = (seat: string): boolean => {
    const queue = queueOf(seat)
    const calling = subs.has(seat) ? queue.filter(env => !gathers(env)) : queue

    return calling.some(env => !waits(env)) || (calling.some(env => env.quiet !== true) && readsOrder(seat)) || together(seat)
  }
  // What a seat itself waits on. An ask to a seat that is gone is answered by nobody: it holds nothing up.
  const waitsOn = (seat: string): OpenItem[] =>
    openFrom(ledger, seat).filter(item => (item.kind === 'ask' || item.kind === 'escalate') && (item.to === MANAGER || isMember(item.to)) && standing(item))

  // Mail that is in the books but has not left yet: its sender is still at work (PROTOCOL 5) and it reaches the seat
  // when that run ends. Until then the books are ahead of the queues: an ask reads as answered while its reply is
  // still on its way.
  const arriving = (seat: string): boolean => Object.values(host.outgoing).some(queue => queue.some(env => env.to === seat))
  // Whether somebody has yet to speak on this item and can: its member is at work, or could be started now or in a moment.
  const speaks = (item: OpenItem): boolean => runtime.running[item.to] !== undefined || canLead(input, item.to)
  // Whether a seat still waits for a member's first word on work it gave: a piece with no report yet, whose member can
  // give one. A member that is paused, at its limit or in an error holds nobody up: its submanager has to say so.
  const worksFor = (seat: string, work: string | undefined): boolean => ledger.open.some(item => item.kind === 'order' && item.from === seat && item.work === work && item.state === undefined && speaks(item))
  // Why nobody will speak any more in these works, for a submanager that is asked for its report: its members there that
  // have said nothing yet and cannot.
  const silent = (seat: string, orders: readonly OpenItem[]): Record<string, string> =>
    Object.fromEntries(
      orders.flatMap(({ work }) => {
        const out = work === undefined ? [] : ledger.open.filter(item => item.kind === 'order' && item.from === seat && item.work === work && item.state === undefined)
        const why = out.map(item => `${item.to} ${REASON[unable(input, item.to) ?? 'gone'] ?? 'cannot run'}`)

        return work === undefined || why.length === 0 ? [] : [[work, andList(why)]]
      }),
    )
  // PROTOCOL 21: a submanager reads the reports of its members in one run, like the manager in one turn: when nothing
  // more is expected in the works they are about, or when one that is not `done` has waited long enough.
  const together = (seat: string): boolean => {
    const reports = subs.has(seat) ? queueOf(seat).filter(gathers) : []

    if (reports.length === 0) return false
    if (reports.some(env => !isDone(env) && now - env.ts >= policy.managerHoldMs)) return true

    return !arriving(seat) && !reports.some(env => worksFor(seat, env.work) || ledger.open.some(item => item.kind === 'ask' && item.from === seat && item.work === env.work && isMember(item.to) && speaks(item)))
  }
  // A work item is moving while a colleague with an order in it is at work, or mail of it is on its way or waits for
  // a colleague who can run. A member that went quiet in a moving work is most likely waiting for one of them (seen
  // with real sessions: "build once catalog reports it is live"), so it is not asked for a report yet.
  const moving = (work: string | undefined, but: string): boolean =>
    work !== undefined &&
    work !== ONBOARD &&
    (Object.values(host.outgoing).some(queue => queue.some(env => env.work === work)) ||
      crew.members.some(
        member =>
          member.name !== but &&
          ((runtime.running[member.name] !== undefined && ledger.open.some(item => item.kind === 'order' && item.to === member.name && item.work === work)) ||
            // Mail that will be read: a tell parked for a colleague with no open order moves nothing (it would
            // keep the work "moving" for good, and the quiet member would never be asked).
            (unable(input, member.name) === undefined && wakes(member.name) && queueOf(member.name).some(env => env.work === work))),
      ))

  // ---- Member runs: oldest pending first, up to maxParallel at a time (a compaction is a run too). The member that
  // changes Crew has one place of its own: the product's team does not wait for it, and it does not wait for them. When
  // all places are taken, one submanager may run beside them: those at work are mostly the ones who report to it.
  const dev = devOf(crew)?.name
  let slots = policy.maxParallel - Object.keys(runtime.running).filter(seat => seat !== dev).length
  const place = (seat: string): boolean => seat === dev || slots > 0 || (slots === 0 && subs.has(seat))
  const taken = (seat: string): void => {
    if (seat !== dev) slots -= 1
  }

  // A compaction the boss asked for (design E10) comes before anything else is run for the seat, and takes its place
  // before a colleague's run does. It needs a conversation: a member that never ran, lost its conversation or was
  // just cleared has nothing to compact, and is run as usual. None of the tests of the natural rule below apply.
  const asked = new Set(
    crew.members.filter(member => runtime.compactAsked[member.name] === true && member.started && host.seats[member.name]?.fresh !== true && host.seats[member.name]?.cleared !== true).map(member => member.name),
  )

  for (const seat of asked) {
    if (!place(seat) || runtime.running[seat] !== undefined || unable(input, seat, false) !== undefined) continue

    // The mark leaves with `compacted`: one that a cold start holds back keeps it, and is planned again.
    compactions.push({ do: 'compact', seat }, { do: 'compacted', seat })
    taken(seat)
  }

  // A sync of the member's core that the boss ordered for now (step 7, part B) starts a run as urgent mail would,
  // with no mail of its own: nothing stands in a queue for it, and no message of the day is used. This clause is the
  // only place where a sync starts a run; one that rides the next mail starts none.
  const syncs = (seat: string): boolean => coreNow(input, seat)
  const runnable = crew.members
    .filter(member => runtime.running[member.name] === undefined && !asked.has(member.name) && unable(input, member.name) === undefined && (wakes(member.name) || syncs(member.name)))
    .map(member => ({ member, oldest: Math.min(...queueOf(member.name).map(env => env.ts), syncs(member.name) ? (host.seats[member.name]?.coreSync?.at ?? now) : Infinity) }))
    .sort((a, b) => a.oldest - b.oldest)

  for (const { member } of runnable) {
    if (!place(member.name)) continue

    const batch = batchFor(member.name === dev ? wishMail(queueOf(dev), ledger, dev).mail : queueOf(member.name), ledger, policy, host.sizes)
    const stats = host.seats[member.name]

    // A run is never started with an empty batch, but for a sync that was ordered for now.
    if (batch.length === 0 && !syncs(member.name)) continue

    // `again`: its last run was cut off with part of this mail in it, so that mail goes a second time (new mail for a
    // seat whose cut-off run had nothing left to send again is not "sent again"). `fresh`: the conversation starts anew.
    const before = stats?.lastBatch ?? []

    runs.push({ do: 'run', seat: member.name, batch, again: (stats?.attempts ?? 0) > 0 && batch.some(env => before.includes(env.id)), fresh: !member.started || stats?.fresh === true })
    taken(member.name)
  }

  // ---- Obligations 1–2 and undeliverable mail, for every member that is not running.
  for (const member of crew.members) {
    const seat = member.name

    if (runtime.running[seat] !== undefined) continue

    const why = unable(input, seat)
    const owed = openTo(ledger, seat).filter(standing)
    const own = waitsOn(seat)

    if (why === undefined) {
      // It has mail that will wake it, or mail on its way to it: the mail comes first, the obligations after that run.
      if (wakes(seat) || arriving(seat)) continue

      // 1. Unanswered. Skipped while the member has an open ask or escalation of its own that it sent after that item
      // was delivered to it (it waits on someone to answer it). `deliveredAt` is the start of the run that read the
      // item, so an ask sent in that very run counts and one sent before the member had read the item does not: an
      // old escalation the manager never answers must not leave the asker waiting for good. An item is delivered
      // after it was sent, so of two seats that ask each other at most one is skipped and the chain always ends.
      const asks = owed.filter(item => {
        const read = item.deliveredAt

        return item.kind === 'ask' && read !== undefined && !own.some(mine => mine.ts > read)
      })
      // 2. Unreported: an order with no report yet, unless the member waits on an ask of its own (in any scope) or
      // the order's work is still moving around it, or somebody who can speak still works on it for this seat.
      const orders = own.length > 0 ? [] : owed.filter(item => item.kind === 'order' && item.deliveredAt !== undefined && item.state === undefined && !moving(item.work, seat) && !worksFor(seat, item.work))
      // PROTOCOL 21: a member's question to its submanager, read and not answered. The office has no answer to give in
      // its place: it goes to the manager. The manager's own are never followed up: the boss sees those.
      const questions = owed.filter(item => {
        const read = item.deliveredAt

        return item.kind === 'escalate' && read !== undefined && !own.some(mine => mine.ts > read)
      })
      const unanswered = questions.filter(item => item.reminded)

      if (unanswered.length > 0) duties.push({ do: 'pass', seat, ids: unanswered.map(item => item.id) })

      for (const item of asks) {
        if (item.reminded) write(duties, { from: seat, to: item.from, kind: 'reply', re: item.id, ...workOf(item), text: `no answer from ${seat}; ${DECIDE}`, auto: true })
      }

      for (const item of orders) {
        if (item.reminded && item.work !== undefined) {
          write(duties, { from: seat, to: superiorOf(crew, ledger, seat, item.work), kind: 'report', work: item.work, status: 'blocked', re: item.id, text: UNREPORTED, auto: true })
        }
      }

      const newAsks = [...asks, ...questions].filter(item => !item.reminded)
      const quiet = orders.filter(item => !item.reminded)
      // A run of the member that changes Crew works on one wish: it is reminded of one at a time, the oldest.
      const newOrders = seat === dev ? quiet.filter(item => item.work === quiet[0]?.work) : quiet
      const fresh = [...newAsks, ...newOrders]

      if (fresh.length > 0) {
        const works = [...new Set(fresh.map(item => item.work))]
        const work = works.length === 1 ? works[0] : undefined

        duties.push({ do: 'remind', ids: fresh.map(item => item.id) })
        // One nudge names them all. It counts in the work it is about: the budget bounds wakes.
        write(duties, { from: OFFICE, to: seat, kind: 'nudge', ...(work === undefined ? {} : { work }), text: nudgeText(newAsks, newOrders, silent(seat, newOrders)) })
      }

      continue
    }

    // Undeliverable (PROTOCOL 6): the seat cannot be reached, and those who wait on it are told so instead of waiting
    // for good. A failed liveness check names no reason and passes: nobody is told a seat is gone on one bad answer.
    const reason = REASON[why]

    if (reason === undefined) continue

    const since = outSince(input, seat, why)
    const queue = queueOf(seat)
    const patient = (at: number): boolean => now - Math.max(at, since) < policy.askPatienceMs
    // PROTOCOL 21: what a submanager would have to act on does not wait behind it: a member's question, read or not, and
    // a `blocked` report it has not read, as long as the piece still stands so. The manager may step in for it.
    const stands = (env: Envelope): boolean => {
      const order = env.work === undefined ? undefined : orderOf(ledger, env.work, env.from)

      return order !== undefined && order.id === env.re && order.state === 'blocked' && giverOf(order) === seat
    }
    const up = [
      ...owed.filter(item => {
        const at = item.deliveredAt ?? queue.find(env => env.id === item.id)?.ts

        return item.kind === 'escalate' && at !== undefined && !patient(at)
      }).map(item => item.id),
      ...queue.filter(env => env.kind === 'report' && env.status === 'blocked' && stands(env) && !patient(env.ts)).map(env => env.id),
    ]

    if (up.length > 0) stuck.push({ do: 'pass', seat, ids: up })

    for (const item of owed) {
      const sent = queue.find(env => env.id === item.id)

      if (item.kind === 'ask') {
        // Still pending, or read and never answered: a seat that cannot run answers neither, and a nudge cannot wake it.
        const at = item.deliveredAt ?? sent?.ts

        if (at === undefined || patient(at)) continue

        write(stuck, { from: seat, to: item.from, kind: 'reply', re: item.id, ...workOf(item), text: `${seat} ${reason}; ${DECIDE}`, auto: true })
      }

      if (item.kind === 'order' && item.deliveredAt === undefined && sent !== undefined) {
        const key = `stuck:${item.id}`

        if (patient(sent.ts) || host.told.includes(key)) continue

        // Whoever gave it is told. The manager is not part of hiring: an onboarding order that cannot start is the
        // boss's alone. So is one that waits behind a window the boss himself holds open: he alone is told what waits.
        if (item.work !== undefined && item.work !== ONBOARD && runtime.windows[seat] === undefined) {
          write(stuck, { from: OFFICE, to: superiorOf(crew, ledger, seat, item.work), kind: 'notice', work: item.work, urgent: true, text: `${seat} ${reason}: order ${where(item)} has not reached it` })
        }

        stuck.push({ do: 'tell', key, text: `${seat} ${reason}: order ${where(item)} waits` })
      }
    }
  }

  // ---- Manager delivery: only while its model is idle and nothing is on its way in.
  const inbox = queueOf(MANAGER)
  const works = new Set(inbox.flatMap(env => (env.work === undefined ? [] : [env.work])))
  // Nothing more is expected in the works the held mail touches: no open ask of the manager's there, and no order there
  // that has yet to report and whose member can run. What a submanager gave out is its own to wait for.
  const open = ledger.open.some(
    item =>
      item.work !== undefined &&
      works.has(item.work) &&
      ((item.kind === 'ask' && item.from === MANAGER && isMember(item.to)) || (item.kind === 'order' && giverOf(item) === MANAGER && item.state === undefined && able(input, item.to))),
  )
  // A report is in the books as soon as it is written, but it leaves for the manager only when its sender's run has
  // ended (PROTOCOL 5). Until then it is on its way: handing over now would cost the manager a second turn a moment
  // later (measured: the last of two done reports arrived one turn after the first).
  const onItsWay = Object.values(host.outgoing).some(queue => queue.some(env => env.to === MANAGER))
  const expected = open || onItsWay
  // A note that rides, and what wakes nobody, never makes a hand-over due: it goes with the next one, or with the
  // boss's next prompt.
  const calling = inbox.filter(env => env.ride !== true && env.quiet !== true)
  // The manager at its spend limit is handed nothing: a hand-over is a turn of its model. The mail waits in its queue.
  const due =
    !atLimit(crew, host, MANAGER) &&
    !runtime.managerBusy &&
    runtime.submitting.length === 0 &&
    calling.length > 0 &&
    (calling.some(isUrgent) || !expected || calling.some(env => !isDone(env) && now - env.ts >= policy.managerHoldMs))

  // ---- Onboarding sync: one notice when every hire has reported and the roster or a card changed. After a hire it may
  // start a manager turn of its own; after a mere card change it is written only when a delivery is due anyway.
  const hiring = host.onboardPending.some(isMember)

  if (!hiring && host.directory !== host.archSynced && (host.hiredSinceSync || due)) {
    const names = teamOf(crew).map(member => member.name)

    write(sync, { from: OFFICE, to: MANAGER, kind: 'notice', text: `the team's cards changed${names.length > 0 ? ` (${names.join(', ')})` : ''}: read them with the card tool and update ARCHITECTURE.md` })
    sync.push({ do: 'synced' })
  }

  // The whole queue goes as one prompt: what this pass writes for the manager joins it on the next pass.
  const forManager = [...drops, ...duties, ...stuck, ...sync].some(step => step.do === 'pass' || (step.do === 'write' && step.draft.to === MANAGER))
  const delivery: Action[] = due && !forManager ? [{ do: 'manager', batch: inbox }] : []

  // ---- Compaction (obligation 3): at most once per done order, for a member at rest with nothing open.
  const nudged = new Set(duties.flatMap(step => (step.do === 'write' ? [step.draft.to] : [])))

  for (const member of crew.members) {
    const seat = member.name
    const stats = host.seats[seat]

    if (!place(seat)) continue
    // The boss asked for this one: planned above, or it waits for what stops it.
    if (asked.has(seat)) continue
    if (stats === undefined || stats.doneOrder === undefined || stats.compactedFor === stats.doneOrder) continue
    if (runtime.running[seat] !== undefined || unable(input, seat) !== undefined || wakes(seat) || nudged.has(seat)) continue
    if (hasOrder(seat) || waitsOn(seat).length > 0) continue
    // Growth, not size: a full-profile member starts near the threshold.
    if (stats.contextTokens - stats.baseline <= policy.compactAboveTokens) continue

    // Its own `compact at` (design E11): not before the conversation is that full. The growth test above stays as the
    // floor, so a small value does not compact after every order; with no window known it stands alone.
    const settings = effective(crew, member)
    const percent = contextPercent(stats.contextTokens, stats.contextWindow ?? 0, settings.autocompact)

    if (settings.compactAt !== null && percent !== null && percent < settings.compactAt) continue

    // Noted when it starts, not when it ends: a compaction that fails is dropped, never tried again for that order.
    compactions.push({ do: 'compact', seat }, { do: 'compacted', seat })
    taken(seat)
  }

  return [...drops, ...runs, ...delivery, ...duties, ...stuck, ...sync, ...compactions]
}

function workOf(item: OpenItem): { work?: string } {
  return item.work === undefined ? {} : { work: item.work }
}

/**
 * The seats that would be started now if their sessions are not open elsewhere: a member with mail that wakes it (or
 * a compaction that is due), not paused, not in error hold, not waiting out a retry, and a free place to run in.
 * While there is none, nothing can start, so the office need not ask which sessions are live nor look at its files
 * every two seconds: a tell parked for a seat with no order, or mail for a paused seat, can wait for days.
 */
export function startable(input: PlanInput): string[] {
  const unchecked = plan({ ...input, runtime: { ...input.runtime, elsewhere: [] } })

  return [...new Set(unchecked.flatMap(action => (action.do === 'run' || action.do === 'compact' ? [action.seat] : [])))]
}
