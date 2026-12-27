// What the boss sees: the office's state as rows for the pane, the `status` tool and the status line (PROTOCOL 10).
// Pure: a state in, plain data and text out. Labels, actions, numbers; nothing explains itself.

import { atLimit, contextBase, contextPercent, limitNote, nextPromptUsd, warmthOf } from './books'
import { behindRow } from './behind'
import type { BehindFacts } from './behind'
import { budgetOf, defaultsOf, devOf, effective, findMember, launchKey, limitOf, rightsKind, rightsOf, teamOf } from './config'
import { coreBaseRow, coreCase, coreRow } from './coresync'
import { moreSaid, refusedSaid, rowRights } from './gear'
import { commandLine, hooksOf, secondsOf, whomText } from './harness'
import type { Harness } from './harness'
import { live, openFrom, openTo, statsOf } from './ledger'
import { modelNames } from './models'
import { PERMISSION_IDS } from './permissions'
import { age, firstLine, limitText, tokensText, usd } from './text'
import { MANAGER, ONBOARD } from './types'
import type { CrewFile, HookRow, HostFile, InstructionRow, Member, OpenItem, Phase, PlanInput, Price, RightsRow, SeatRow, SeatStats, View, WorkRow } from './types'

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
 * window open or asked for it: `window open`, `window opening`, with ` · 2 waiting` where mail waits) · `needs you`
 * (hold; an order reported blocked; a scope it is in is paused) · `retrying` (the error and when it tries again) ·
 * `paused` · `elsewhere` (mail waits and its session is open in a terminal: `session open · 2 waiting`) · `queued`
 * (mail that wakes it, not running) ·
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
  if (window !== undefined) return { phase: 'elsewhere', note: [window === 'open' ? 'window open' : 'window opening', waitingMail].filter(part => part !== '').join(' · ') }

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
  if (queue.length > 0 && runtime.elsewhere?.includes(seat) === true) return { phase: 'elsewhere', note: `session open · ${waitingMail}` }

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
 * The button of a member's details that goes by its state (design E13): `retry` when the seat is held or waits out a retry; else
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

/**
 * A seat's word about the provider's cache and what goes with it (G2, G4). `key`: `launchKey` of the settings it has
 * now (none for the manager); `base`: the base it has now (a member in a copy); `running`: a run or a turn of it is in progress; `own`: the boss's prices.
 *
 * The age is in whole minutes, and only a warm seat at rest has one: the view is stored whenever it changes, and a
 * figure that moved with every look would store it with every look.
 */
function cacheOf(
  stats: Pick<SeatStats, 'lastRequestAt' | 'cacheShort' | 'launchKey' | 'launchBase' | 'contextTokens' | 'model'> | undefined,
  now: number,
  seat: { key?: string; base?: string; running: boolean; own?: Readonly<Record<string, Price>> },
): Pick<SeatRow, 'warmth' | 'warmMin' | 'nextUsd'> {
  const warmth = warmthOf(stats, now, seat)

  return {
    warmth: warmth?.word ?? '',
    warmMin: warmth?.word === 'warm' && !seat.running ? Math.floor(warmth.ageMs / 60_000) : null,
    nextUsd: nextPromptUsd(stats, warmth, seat) ?? null,
  }
}

function headOf(head: { branch: string; commit: string } | undefined): SeatRow['head'] {
  return head === undefined ? null : { branch: head.branch, commit: head.commit }
}

function behindOf(facts: BehindFacts | undefined, now: number): SeatRow['behind'] {
  return facts === undefined ? null : behindRow(facts, now)
}

/** A setting's own value as its picker writes it: '' where the seat has none, `none` where it has the value none. */
function ownWord(value: string | null | undefined): string {
  return value === undefined ? '' : value === null || value.trim() === '' ? 'none' : value.trim()
}

/**
 * What the pickers of a seat show: its own values, and beside each what the default is now. The default of `compact
 * at` is the team's growth rule (`30k growth`: between two jobs, once the conversation has grown by that much) or the
 * percentage the team has; the manager's is Claude Code's own, and its limit has no default but none.
 */
function choicesOf(crew: CrewFile, member: Member | undefined): SeatRow['choices'] {
  if (member === undefined) {
    const at = crew.manager.compactAt ?? null
    const limit = crew.manager.limit ?? null

    return { model: { own: '', base: '' }, effort: { own: '', base: '' }, compactAt: { own: at === null ? '' : `${at}%`, base: '' }, limit: { own: limit === null ? '' : limitText(limit), base: 'none' } }
  }

  const base = defaultsOf(crew, member)
  const own = member.settings
  const growth = `${tokensText(crew.policy.compactAboveTokens)} growth`

  return {
    model: { own: ownWord(own.model), base: (base.model ?? '').trim() },
    effort: { own: ownWord(own.effort), base: base.effort ?? '' },
    compactAt: { own: own.compactAt === undefined ? '' : own.compactAt === null ? 'none' : `${own.compactAt}%`, base: base.compactAt === null ? growth : `${base.compactAt}%` },
    limit: { own: own.limit === undefined ? '' : limitText(own.limit), base: limitText(base.limit) },
  }
}

function seatRow(input: PlanInput, seat: string, office: string): SeatRow {
  const { crew, host, runtime } = input
  const ledger = host.ledger
  const member = findMember(crew, seat)
  const settings = member === undefined ? undefined : effective(crew, member)
  const stats = host.seats[seat]
  const owed = openTo(ledger, seat)
  const works = [...new Set(owed.flatMap(item => (item.kind === 'order' && item.work !== undefined ? [item.work] : [])))]
  // The manager's seat keeps no record: its work is the boss's own conversation.
  const record = member === undefined ? undefined : stats?.record
  // A compaction in progress is a run too. The manager has no settings here, so no key: only the clock makes it cold.
  const cache = cacheOf(stats, input.now, {
    ...(settings === undefined ? {} : { key: launchKey(settings) }),
    ...(member?.worktree === undefined ? {} : { base: member.base ?? '' }),
    running: member === undefined ? runtime.managerBusy : runtime.running[seat] !== undefined,
    ...(crew.prices === undefined ? {} : { own: crew.prices }),
  })
  // Its core (step 7, part B), from the books and from what the caller's last look knew.
  const core = member === undefined ? undefined : coreCase(input, member, cache.nextUsd)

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
    contextBase: contextBase(stats?.contextWindow ?? 0, settings?.autocompact ?? null) ?? null,
    ...cache,
    // The record stays through a clear: what the seat last did is still what its folder holds.
    task: record?.task ?? '',
    last: record?.last ?? '',
    files: record?.files ?? null,
    branch: record?.branch ?? '',
    commit: record?.commit ?? '',
    names: [...(record?.names ?? [])],
    // Where its folder stands now (G11), as the caller's last look read it: a copy, so the view shares nothing.
    head: headOf(runtime.heads?.[seat]),
    // How far that branch is behind (step 7), from what the caller's last look knew and the clock of this view.
    behind: behindOf(member === undefined ? undefined : runtime.behind?.[seat], input.now),
    core: core === undefined ? null : coreRow(core),
    coreBase: core === undefined ? null : coreBaseRow(core),
    work: works.join(', '),
    sessionId: member === undefined ? crew.manager.sessionId : member.sessionId,
    root: member === undefined ? office : member.root,
    owes: owed.map(owesLine),
    waits: openFrom(ledger, seat).map(waitsLine),
    action: actionOf(input, seat),
    // Not working (a run, one that is not settled yet, a compaction), not at its limit, and no window of its own.
    canOpen: member !== undefined && runtime.running[seat] === undefined && host.inflight[seat] === undefined && !host.compacting.includes(seat) && !atLimit(crew, host, seat) && runtime.windows[seat] === undefined,
    compactAt: member === undefined ? (crew.manager.compactAt ?? null) : (settings?.compactAt ?? null),
    choices: choicesOf(crew, member),
    ...(member === undefined ? { asks: crew.manager.ask !== false } : {}),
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

/** The pane's `permissions` tab (PROTOCOL 19): one row for each member in the order of the team, the one that changes Crew last. Plain copies: the view shares nothing with the books. */
export function rightsRows(input: PlanInput): RightsRow[] {
  const { crew, host, runtime } = input
  const dev = devOf(crew)

  return [...teamOf(crew), ...(dev === undefined ? [] : [dev])].map(member => {
    const { may, skills, servers, plugins } = rightsOf(crew, member)

    return {
      name: member.name,
      kind: rightsKind(member),
      may: PERMISSION_IDS.filter(id => may[id]),
      skills,
      servers,
      plugins,
      later: [...(runtime.later?.[member.name] ?? [])],
      host: runtime.hosts?.[member.name] ?? '',
      refused: (host.seats[member.name]?.refused ?? []).map(row => ({ ...row })),
    }
  })
}

/**
 * The pane's `harness` tab (G7): one row for each instruction of the office's copy, in its order. A name that is no
 * seat of `crew` is marked `(no such seat)`. No copy, no rows.
 */
export function instructionRows(crew: CrewFile, harness: Harness | undefined): InstructionRow[] {
  const seats = [MANAGER, ...crew.members.map(member => member.name)]

  return (harness?.instructions ?? []).map(one => ({ id: one.id, whom: whomText(one.for, seats), text: one.text }))
}

/**
 * The pane's `harness` tab (G8): one row for each hook of the office's copy, in its order, a name that is no seat
 * marked as in an instruction's row. No copy, no rows; none either for a copy whose hooks cannot be read.
 */
export function hookRows(crew: CrewFile, harness: Harness | undefined): HookRow[] {
  const seats = [MANAGER, ...crew.members.map(member => member.name)]

  return (harness === undefined ? [] : (hooksOf(harness) ?? [])).map(one => ({ id: one.id, whom: whomText(one.for, seats), kind: one.kind, when: one.when, tool: one.tool, match: one.match ?? '', run: commandLine(one.run), timeoutSec: secondsOf(one) }))
}

/**
 * The pane's view model: the manager's row first, then one per member in roster order, the member that changes Crew
 * itself last wherever crew.json has it; every work item, open or
 * closed; the instructions and the hooks of `harness`, the office's copy of the boss's harness (absent = none).
 */
export function buildView(given: PlanInput, office: string, script = '', harness?: Harness): View {
  const input = given.runtime.halted === OFFICE_ELSEWHERE ? lookingOn(given) : given
  const { crew, host, runtime } = input
  const dev = devOf(crew)

  return {
    product: crew.product,
    office,
    halted: runtime.halted ?? '',
    script,
    rows: [MANAGER, ...[...teamOf(crew), ...(dev === undefined ? [] : [dev])].map(member => member.name)].map(seat => seatRow(input, seat, office)),
    monthUsd: Object.values(host.spend.seats).reduce((sum, spent) => sum + spent, 0),
    models: modelNames(crew, host, runtime.models),
    works: crew.works.map(work => workRow(input, work.id, work.title, work.closedAt === null)),
    mail: host.mail.slice(-MAIL_LINES),
    rights: rightsRows(input),
    instructions: instructionRows(crew, harness),
    hooks: hookRows(crew, harness),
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
 * own figures as it has them now (`own`): its context as the engine reads it (`tokens` 0 = no reading), when its last
 * turn in this window ended and which model answered it (`turnAt` 0 = none yet), and whether a turn of it is in
 * progress (`busy`).
 */
export type WindowInput = {
  now: number
  crew: CrewFile
  host: HostFile
  running: string[]
  compacting: string[]
  open: string[]
  closed: boolean
  own?: { seat: string; tokens: number; window: number; turnAt?: number; model?: string; busy?: boolean }
  /** The office's copy of the boss's harness as the session read it; absent when there is none or it cannot be read. */
  harness?: Harness
  /** The branch each seat's folder stands on now, as the session read it itself (G11); a seat that is not named shows none. */
  heads?: Record<string, { branch: string; commit: string }>
  /** How far each seat is behind, as the session read it from what the office stored and from the seats' own files (step 7); a seat that is not named shows nothing of it. */
  behind?: Record<string, BehindFacts>
  /** What each open window has from its next start only: the session's own as it knows it, a colleague's as its beat says. */
  later?: Record<string, string[]>
}

/**
 * The window's own row from the session's own figures (G2: warm from the window's own last turn, not from the books).
 * The books hold what the office booked last, and no office may be there to book. The session's own turn is not held
 * against the seat's settings: it runs with what it was started with, and its own cache is its own.
 *
 * not run: how long the provider keeps what a turn typed in a member's own window wrote. The row takes the hour that
 * was measured for a member's run (`WARM_MS` in src/core/books.ts).
 */
function ownRow(row: SeatRow, input: WindowInput, own: NonNullable<WindowInput['own']>): SeatRow {
  const { now, crew, host } = input
  const mine = findMember(crew, own.seat)
  const autocompact = mine === undefined ? null : effective(crew, mine).autocompact
  const stats = host.seats[own.seat]
  const turnAt = own.turnAt ?? 0
  const busy = own.busy === true
  const model = own.model === undefined || own.model === '' ? (stats?.model ?? '') : own.model
  const sized: Partial<SeatRow> = own.tokens > 0 ? { contextTokens: own.tokens, contextPercent: contextPercent(own.tokens, own.window, autocompact), contextBase: contextBase(own.window, autocompact) ?? null } : {}
  // A turn the office has booked already is in the books, with the key it was booked under.
  const cache = busy || turnAt > (stats?.lastRequestAt ?? 0)
    ? cacheOf({ lastRequestAt: turnAt, cacheShort: stats?.cacheShort ?? false, launchKey: '', contextTokens: own.tokens > 0 ? own.tokens : (stats?.contextTokens ?? 0), model }, now, { running: busy, ...(crew.prices === undefined ? {} : { own: crew.prices }) })
    : {}

  return { ...row, ...sized, ...cache }
}

/**
 * The team as a member's own window shows it (design E21): the same rows the manager's pane draws, built by a session
 * that runs no office. Who works is what the books name, with no activity note (that is in the office's memory); with
 * the office closed nobody is drawn as working, and the view says so where a halted office says why. The window's own
 * row takes its context from the live reading and its warmth from its own last turn: the books hold the figures of
 * the turn the office booked last.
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

  const view = buildView({ now, crew, host, runtime: { running, elsewhere: [], managerBusy: false, turnOrigin: 'boss', submitting: [], retryAt: {}, windows, opening: {}, compactAsked: {}, ...(input.heads === undefined ? {} : { heads: input.heads }), ...(input.behind === undefined ? {} : { behind: input.behind }), ...(input.later === undefined ? {} : { later: input.later }), ...(input.closed ? { halted: OFFICE_CLOSED } : {}) } }, office, '', input.harness)

  if (own === undefined) return view

  return { ...view, rows: view.rows.map(row => (row.name === own.seat ? ownRow(row, input, own) : row)) }
}

/** `2 waiting · close to deliver`: the status line of a member's own window while mail waits for its seat (the office delivers once the window is closed); undefined when none does. */
export function waitingLine(host: HostFile, seat: string): string | undefined {
  const waiting = (host.pending[seat] ?? []).filter(env => live(host.ledger, env)).length

  return waiting === 0 ? undefined : `${waiting} waiting · close to deliver`
}

function parts(list: string[]): string {
  return list.filter(part => part !== '').join(' · ')
}

/**
 * The manager's `status` tool and `/crew status`: one line per seat and per open work, compact. A seat's line ends
 * with how full its conversation is and with `warm` or `cold` (G6), so the manager's model can answer for both, and
 * behind that, where there is something, with what it may do beyond the start of its kind and what it was refused. The
 * last line is the change to Crew that waits, while one does.
 */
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
      row.contextPercent === null ? '' : `${row.contextPercent}%`,
      row.warmth,
      ...view.rights.filter(one => one.name === row.name).flatMap(one => [moreSaid(rowRights(one), one.kind).more, refusedSaid(one.refused)]),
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

  return [...(view.halted === '' ? [] : [`stopped: ${firstLine(view.halted, 100)}`]), ...seats, ...works, ...(view.change === undefined ? [] : [view.change.text])].join('\n')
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
