// What the boss sees: the office's state as rows for the pane, the `status` tool and the status line (PROTOCOL 10).
// Pure: a state in, plain data and text out. Labels, actions, numbers; nothing explains itself.

import { atLimit, contextPercent, limitNote } from './books'
import { budgetOf, effective, findMember, limitOf } from './config'
import { live, openFrom, openTo, statsOf } from './ledger'
import { age, firstLine, usd } from './text'
import { MANAGER, ONBOARD } from './types'
import type { CrewFile, HostFile, OpenItem, Phase, PlanInput, SeatRow, View, WorkRow } from './types'

/** How many mail lines a view carries (types/index.d.ts). */
const MAIL_LINES = 40

/** The order phases are counted in on the status line: what moves first, what stands still last. */
const COUNTED: readonly Phase[] = ['working', 'needs you', 'retrying', 'queued', 'waiting', 'elsewhere', 'paused']

function asksOf(input: PlanInput, seat: string): OpenItem[] {
  return openFrom(input.host.ledger, seat).filter(item => item.kind === 'ask' || item.kind === 'escalate')
}

// `#or7 ask from orders · W-3`, and `+2` when more wait behind it.
function owedNote(items: OpenItem[]): string {
  const first = items[0]

  if (first === undefined) return ''

  return `#${first.id} ${first.kind} from ${first.from}${first.work === undefined ? '' : ` · ${first.work}`}${items.length > 1 ? ` +${items.length - 1}` : ''}`
}

function scopeName(scope: string): string {
  return scope.startsWith('day:') ? 'today' : scope
}

/**
 * A seat's phase and one short note. First match: `working` (note = its activity) · `elsewhere` (the boss has its own
 * window open or asked for it: `window open`, `window opening`, or what waits) · `needs you` (hold; an order
 * reported blocked; a scope it is in is paused) · `retrying` (the error and when it tries again) · `paused` ·
 * `elsewhere` (mail waits and its session is open in a terminal) · `queued` (mail that wakes it, not running) ·
 * `waiting` (an ask of its own is open: `on payments #or7`) · `idle`. The manager: `working` while its turn runs,
 * `needs you` while items addressed to it are open, else `idle`.
 */
export function phaseOf(input: PlanInput, seat: string): { phase: Phase; note: string } {
  const { now, crew, host, runtime } = input
  const ledger = host.ledger
  const owed = openTo(ledger, seat)

  if (seat === MANAGER) {
    if (runtime.managerBusy) return { phase: 'working', note: runtime.turnOrigin === 'office' ? 'team mail' : '' }
    if (atLimit(crew, host, MANAGER)) return { phase: 'needs you', note: limitNote(limitOf(crew, MANAGER) ?? 0) }

    return owed.length > 0 ? { phase: 'needs you', note: owedNote(owed) } : { phase: 'idle', note: '' }
  }

  const member = findMember(crew, seat)
  const running = runtime.running[seat]

  if (running !== undefined) return { phase: 'working', note: running.compact ? 'compacting' : running.activity }
  if (member === undefined) return { phase: 'idle', note: '' }
  // Before a hold: `run` is refused at the limit, so raising it is the boss's first move.
  if (atLimit(crew, host, seat)) return { phase: 'needs you', note: limitNote(limitOf(crew, seat) ?? 0) }

  const stats = host.seats[seat]
  const queue = (host.pending[seat] ?? []).filter(env => live(ledger, env))
  const waitingMail = queue.length > 0 ? `${queue.length} waiting` : ''
  const window = runtime.windows[seat]

  // The boss has its own window open (or asked for it): it is not run, whatever else holds for it.
  if (window !== undefined) return { phase: 'elsewhere', note: waitingMail !== '' ? waitingMail : window === 'open' ? 'window open' : 'window opening' }

  if (stats?.hold !== undefined) return { phase: 'needs you', note: firstLine(stats.hold) }

  // A hire that reported `partial` is not finished either: it has no complete card (PROTOCOL 6 Onboarding).
  const blocked = owed.find(item => item.kind === 'order' && (item.state === 'blocked' || (item.work === ONBOARD && item.state === 'partial')))

  if (blocked !== undefined) return { phase: 'needs you', note: `${blocked.work ?? ''} ${blocked.state ?? 'blocked'}` }

  // A scope it has something open in: mail it sends there is refused until the boss raises the budget.
  const paused = [...owed, ...openFrom(ledger, seat)].map(item => item.scope).find(scope => statsOf(ledger, scope).paused)

  if (paused !== undefined) return { phase: 'needs you', note: `${scopeName(paused)} budget used up` }

  const retryAt = runtime.retryAt[seat] ?? 0

  if ((stats?.attempts ?? 0) > 0 && retryAt > now) return { phase: 'retrying', note: `${firstLine(stats?.lastError ?? 'failed', 48)} · again in ${age(retryAt - now)}` }
  if (member.paused) return { phase: 'paused', note: waitingMail }
  if (queue.length > 0 && runtime.elsewhere?.includes(seat) === true) return { phase: 'elsewhere', note: waitingMail }

  // PROTOCOL 6 Member runs: tells and plain notices alone do not wake a seat without an open order (an onboarding
  // order that was reported on is the office's own and wakes nobody).
  const holdsOrder = owed.some(item => item.kind === 'order' && !(item.work === ONBOARD && item.state !== undefined))
  const wakes = queue.some(env => env.kind !== 'tell' && !(env.kind === 'notice' && env.urgent !== true)) || (queue.length > 0 && holdsOrder)

  // `elsewhere` undefined: the liveness check failed and nobody is started until it answers.
  if (wakes) return { phase: 'queued', note: runtime.elsewhere === undefined ? 'cannot check sessions' : waitingMail }

  const asks = asksOf(input, seat)
  const first = asks[0]

  if (first !== undefined) return { phase: 'waiting', note: `on ${first.to} #${first.id}${asks.length > 1 ? ` +${asks.length - 1}` : ''}` }

  return { phase: 'idle', note: '' }
}

function owesLine(item: OpenItem): string {
  return `#${item.id} ${item.kind} from ${item.from}${item.work === undefined ? '' : ` · ${item.work}`}${item.state === undefined ? '' : ` · ${item.state}`} — ${item.first}`
}

function waitsLine(item: OpenItem): string {
  return `#${item.id} ${item.kind} → ${item.to}${item.work === undefined ? '' : ` · ${item.work}`}${item.state === undefined ? '' : ` · ${item.state}`}`
}

/**
 * The second button of a member's open row (design E13): `retry` when the seat is held or waits out a retry; else
 * `resume` when it is paused; else none at its limit (the limit picker beside it is the way out); else `pause`.
 */
function actionOf(input: PlanInput, seat: string): SeatRow['action'] {
  const { now, crew, host, runtime } = input
  const member = findMember(crew, seat)
  const stats = host.seats[seat]

  if (member === undefined) return ''
  if (stats?.hold !== undefined || ((stats?.attempts ?? 0) > 0 && (runtime.retryAt[seat] ?? 0) > now)) return 'retry'
  if (member.paused) return 'resume'

  return atLimit(crew, host, seat) ? '' : 'pause'
}

function seatRow(input: PlanInput, seat: string, office: string): SeatRow {
  const { crew, host, runtime } = input
  const ledger = host.ledger
  const member = findMember(crew, seat)
  const settings = member === undefined ? undefined : effective(crew, member)
  const stats = host.seats[seat]
  const owed = openTo(ledger, seat)
  const works = [...new Set(owed.flatMap(item => (item.kind === 'order' && item.work !== undefined ? [item.work] : [])))]

  return {
    name: seat,
    kind: member === undefined ? 'manager' : member.kind,
    ...phaseOf(input, seat),
    // `default` = the flag is left out and the engine picks; the manager runs whatever the boss runs.
    model: settings === undefined ? '' : (settings.model ?? 'default'),
    effort: settings === undefined ? '' : (settings.effort ?? 'default'),
    // What waits for its next run: the batch it is reading now is not waiting any more.
    pending: (host.pending[seat] ?? []).filter(env => !(input.runtime.running[seat]?.batch ?? []).includes(env.id)).length,
    paused: member?.paused ?? false,
    costUsd: stats?.costUsd ?? 0,
    // The record is the current month's: the office turns it over before anything reads it.
    monthUsd: host.spend.seats[seat] ?? 0,
    limitUsd: limitOf(crew, seat),
    contextTokens: stats?.contextTokens ?? 0,
    // A member is compacted by the engine at its `autocompact` setting; the manager has none of its own.
    contextPercent: contextPercent(stats?.contextTokens ?? 0, stats?.contextWindow ?? 0, settings?.autocompact ?? null),
    work: works.join(', '),
    sessionId: member === undefined ? crew.manager.sessionId : member.sessionId,
    root: member === undefined ? office : member.root,
    owes: owed.map(owesLine),
    waits: openFrom(ledger, seat).map(waitsLine),
    action: actionOf(input, seat),
    // Not working (a run, one that is not settled yet, a compaction), not at its limit, and no window of its own.
    canOpen: member !== undefined && runtime.running[seat] === undefined && host.inflight[seat] === undefined && !host.compacting.includes(seat) && !atLimit(crew, host, seat) && runtime.windows[seat] === undefined,
    compactAt: member === undefined ? (crew.manager.compactAt ?? null) : (settings?.compactAt ?? null),
  }
}

function workRow(input: PlanInput, id: string, title: string, open: boolean): WorkRow {
  const { crew, host } = input
  const stats = statsOf(host.ledger, id)
  // Members that were ordered in this work, and their orders that are still open.
  const ordered = Object.keys(stats.orders).length
  const still = host.ledger.open.filter(item => item.kind === 'order' && item.work === id)

  return {
    id,
    title,
    open,
    orders: Math.max(ordered, still.length),
    // Reported: done (the order is closed), or open with a `blocked` or `partial` report on it.
    reported: Math.max(ordered, still.length) - still.filter(item => item.state === undefined).length,
    blocked: still.filter(item => item.state === 'blocked').length,
    messages: stats.total,
    budget: budgetOf(crew, id),
    paused: stats.paused,
    costUsd: host.works[id]?.costUsd ?? 0,
  }
}

/** The pane's view model: the manager's row first, then one per member in roster order; every work item, open or closed. */
export function buildView(given: PlanInput, office: string, script = ''): View {
  const input = given.runtime.halted === OFFICE_ELSEWHERE ? lookingOn(given) : given
  const { crew, host, runtime } = input

  return {
    product: crew.product,
    office,
    halted: runtime.halted ?? '',
    script,
    rows: [MANAGER, ...crew.members.map(member => member.name)].map(seat => seatRow(input, seat, office)),
    works: crew.works.map(work => workRow(input, work.id, work.title, work.closedAt === null)),
    mail: host.mail.slice(-MAIL_LINES),
  }
}

/** The first line of the pane in a member's own window when no office runs the team (its beat is 45 s old or gone). */
export const OFFICE_CLOSED = 'office closed'

/** Why an office is not working while another terminal holds its folder (PROTOCOL 1 One office): this one looks on, and its pane is drawn view only. */
export const OFFICE_ELSEWHERE = 'the office is running in another terminal'

/**
 * An office that looks on runs nobody itself (design E16): who works is what the books of the office that holds the
 * folder name, a run in flight or a compaction, with no activity note (that is in the other office's memory).
 */
function lookingOn(input: PlanInput): PlanInput {
  const { now, crew, host } = input
  const running: PlanInput['runtime']['running'] = {}

  for (const seat of [...Object.keys(host.inflight), ...host.compacting]) {
    if (findMember(crew, seat) !== undefined) running[seat] = { startedAt: now, activity: '', compact: host.compacting.includes(seat), batch: host.inflight[seat] ?? [] }
  }

  return { ...input, runtime: { ...input.runtime, running } }
}

/**
 * What a member's own window knows of the team: the books as they are on disk, whom the office is using by them (a
 * run, a compaction), whose own window is open (by its beat), whether an office is there at all, and the session's
 * own context as the engine reads it now.
 */
export type WindowInput = {
  now: number
  crew: CrewFile
  host: HostFile
  running: string[]
  compacting: string[]
  open: string[]
  closed: boolean
  own?: { seat: string; tokens: number; window: number }
}

/**
 * The team as a member's own window shows it (design E21): the same rows the manager's pane draws, built by a session
 * that runs no office. Who works is what the books name, with no activity note (that is in the office's memory); with
 * the office closed nobody is drawn as working, and the view says so where a halted office says why. The window's own
 * row takes its context from the live reading: the books hold the figures of the turn the office booked last.
 */
export function windowView(input: WindowInput, office: string): View {
  const { now, crew, host, own } = input
  const running: PlanInput['runtime']['running'] = {}

  if (!input.closed) {
    for (const seat of [...input.running, ...input.compacting]) {
      if (findMember(crew, seat) !== undefined) running[seat] = { startedAt: now, activity: '', compact: input.compacting.includes(seat), batch: host.inflight[seat] ?? [] }
    }
  }

  const windows: PlanInput['runtime']['windows'] = {}

  for (const seat of input.open) windows[seat] = 'open'

  const view = buildView({ now, crew, host, runtime: { running, elsewhere: [], managerBusy: false, turnOrigin: 'boss', submitting: [], retryAt: {}, windows, opening: {}, compactAsked: {}, ...(input.closed ? { halted: OFFICE_CLOSED } : {}) } }, office)

  if (own === undefined || own.tokens <= 0) return view

  const mine = findMember(crew, own.seat)
  const autocompact = mine === undefined ? null : effective(crew, mine).autocompact

  return { ...view, rows: view.rows.map(row => (row.name === own.seat ? { ...row, contextTokens: own.tokens, contextPercent: contextPercent(own.tokens, own.window, autocompact) } : row)) }
}

/** `2 waiting · close to deliver`: the status line of a member's own window while mail waits for its seat (the office delivers once the window is closed); undefined when none does. */
export function waitingLine(host: HostFile, seat: string): string | undefined {
  const waiting = (host.pending[seat] ?? []).filter(env => live(host.ledger, env)).length

  return waiting === 0 ? undefined : `${waiting} waiting · close to deliver`
}

function parts(list: string[]): string {
  return list.filter(part => part !== '').join(' · ')
}

/** The manager's `status` tool and `/crew status`: one line per seat and per open work, compact. */
export function statusText(view: View): string {
  const seats = view.rows.map(row =>
    parts([
      row.name,
      row.phase,
      firstLine(row.note, 60),
      row.work,
      [row.model, row.effort].filter(part => part !== '').join('·'),
      row.pending > 0 ? `${row.pending} pending` : '',
      // The month's figure, as the pane shows it and a limit counts it; the all-time one stays on the row.
      row.monthUsd > 0 ? usd(row.monthUsd) : '',
    ]),
  )
  const works = view.works
    .filter(work => work.open)
    .map(work =>
      parts([
        `${work.id} ${firstLine(work.title, 40)}`,
        `${work.reported}/${work.orders} reported`,
        work.blocked > 0 ? `${work.blocked} blocked` : '',
        `${work.messages}/${work.budget} msgs`,
        work.costUsd > 0 ? usd(work.costUsd) : '',
        work.paused ? 'paused' : '',
      ]),
    )

  return [...(view.halted === '' ? [] : [`stopped: ${firstLine(view.halted, 100)}`]), ...seats, ...works].join('\n')
}

/** `/crew status` in a member's own window: what its pane shows, as text. A closed office is its first line, as in the pane. */
export function windowText(view: View): string {
  return [...(view.halted === '' ? [] : [firstLine(view.halted, 100)]), statusText({ ...view, halted: '' })].join('\n')
}

/** `2 working · 1 needs you` (the surface puts the plugin's name before it); undefined when everyone is idle. */
export function statusLine(view: View): string | undefined {
  if (view.halted !== '') return firstLine(view.halted, 60)

  // The manager's own turn is the boss's conversation: he is looking at it. What waits on the manager counts.
  const phases = view.rows.filter(row => row.kind !== 'manager' || row.phase === 'needs you').map(row => row.phase)
  const counts = COUNTED.map(phase => ({ phase, n: phases.filter(one => one === phase).length })).filter(one => one.n > 0)

  return counts.length === 0 ? undefined : counts.map(one => `${one.n} ${one.phase}`).join(' · ')
}
