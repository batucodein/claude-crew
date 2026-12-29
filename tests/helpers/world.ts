// A small pure test world for the scheduler: the office's state, and the way the office applies `plan`'s actions
// (docs/HOST.md "A cycle", "Settlement") with no files, no processes and no timers. A test says what each member
// "does" in a run (the drafts it sends, whether the run succeeds); the world writes them as envelopes, folds them with
// the ledger, holds them in `outgoing` until the run ends, delivers the batch, and steps until `plan` has nothing left.
//
// Every function takes a world and answers a new one. Time is the world's own: each envelope and each start and end of
// a run moves the clock one second, so no two things happen at the same instant; nothing else moves it but `advance`.

import { askInstead, superiorOf } from '../../src/core/circles'
import { DEFAULT_POLICY, findMember, limitOf, newCrew, tagFor, tagOf } from '../../src/core/config'
import { admissible, deliver, fold, handed, newLedger, remind } from '../../src/core/ledger'
import { complete } from '../../src/core/policy'
import { plan, retryDelay } from '../../src/core/schedule'
import { firstLine, localMonth } from '../../src/core/text'
import { MANAGER, OFFICE, ONBOARD } from '../../src/core/types'
import type { CrewFile, Draft, Envelope, HostFile, Member, Modules, PlanInput, Policy, Ready, Runtime, SeatStats } from '../../src/core/types'

/** One action of a plan (the `drop` action included). */
export type Step = ReturnType<typeof plan>[number]

/** 2026-11-10 12:00 UTC: far from midnight, so a scenario never crosses a day by accident. */
export const START = Date.UTC(2026, 10, 10, 12, 0, 0)
export const SECOND = 1000
export const MINUTE = 60_000

/** The key of `Script` for what a compaction run does. Not a seat name: those start with a letter. */
export const COMPACT = '/compact'

/** What a seat sends in a run: a draft without its sender. */
export type Send = Omit<Draft, 'from'>

/** What a member does in one run, or the manager's model in one turn started by team mail. */
export type Did = {
  /** False: the run fails. Nothing is delivered; what it sent before it failed still counts. Default true. */
  ok?: boolean
  error?: string
  sends?: Send[]
  /** Conversation size when the run ends (a compaction run: its size afterwards). Default: unchanged. */
  context?: number
  /** Conversation size at the run's first request: becomes the baseline when the seat has none. */
  firstContext?: number
  /** What the run cost: booked to its seat and to the month's record, a failed run's too. Default 0. */
  costUsd?: number
  /** The mod stopped the run at the seat's spend limit, between two steps: it ends well, with the office's words as its last. */
  cut?: boolean
  /** The run is still going: it does not end in this step. */
  stay?: boolean
}

export type Behaviour = (batch: Envelope[], world: World, seat: string) => Did

/** Behaviour by seat name; `manager` for its mail turns; `COMPACT` for compaction runs. A seat with none succeeds and sends nothing. */
export type Script = Record<string, Behaviour>

export type RunLog = { seat: string; batch: string[]; ok: boolean; compact: boolean; again: boolean; fresh: boolean }

export type World = {
  now: number
  crew: CrewFile
  host: HostFile
  runtime: Runtime
  /** Runs in progress: what each was started with. */
  launched: Record<string, { batch: Envelope[]; startedAt: number; compact: boolean; again: boolean; fresh: boolean }>
  /** The batch being handed to the manager's model. */
  handing: Envelope[]
  // ---- History, oldest first.
  /** Every action applied. */
  actions: Step[]
  /** Every run that ended. */
  runs: RunLog[]
  /** Every batch the manager's model got from the office: its envelope ids. */
  turns: string[][]
  /** Every envelope taken in. */
  sent: Envelope[]
  /** Sends the rules refused, with the reason the sender's tool would answer. */
  refused: { from: string; kind: string; reason: string }[]
  /** What the boss was told (toast + notification). */
  boss: string[]
}

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const inner of Object.values(value)) frozen(inner)
  }

  return value
}

function zeroStats(): SeatStats {
  return { runs: 0, costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: 0, baseline: 0, lastRunAt: 0, attempts: 0, directorySeen: 0, lastRequestAt: 0, model: '', cacheShort: false, launchKey: '' }
}

function memberOf(name: string, crew: CrewFile, now: number, more: Partial<Member> = {}): Member {
  return { name, kind: 'service', root: `/code/${name}`, sessionId: `s-${name}`, tag: tagFor(name, crew), hiredAt: now, started: true, paused: false, settings: {}, ...more }
}

/**
 * A crew at rest: the named members (already onboarded: `started`, no onboarding order), the named work items open,
 * nothing pending, nobody running, the liveness check answering "nobody is open elsewhere". `modules`: each submanager
 * with its members; those named there that are no member yet are added as custom ones.
 */
export function newWorld(init: { members?: (string | (Partial<Member> & { name: string }))[]; works?: string[]; policy?: Partial<Policy>; now?: number; modules?: Modules } = {}): World {
  const now = init.now ?? START
  let crew: CrewFile = { ...newCrew('shop', 's-manager', now), policy: { ...DEFAULT_POLICY, ...init.policy } }

  for (const one of init.members ?? ['orders', 'payments', 'inventory']) {
    const given = typeof one === 'string' ? { name: one } : one

    crew = { ...crew, members: [...crew.members, memberOf(given.name, crew, now, given)] }
  }

  if (init.modules !== undefined) {
    for (const name of Object.keys(init.modules)) if (findMember(crew, name) === undefined) crew = { ...crew, members: [...crew.members, memberOf(name, crew, now, { kind: 'custom' })] }

    crew = { ...crew, modules: init.modules }
  }

  const works = (init.works ?? ['W-1']).map(id => ({ id, title: `work ${id}`, openedAt: now, closedAt: null, extraBudget: 0 }))
  const seats: Record<string, SeatStats> = {}

  for (const member of crew.members) seats[member.name] = zeroStats()

  return {
    now,
    crew: { ...crew, works, nextWork: works.length + 1 },
    host: {
      v: 1,
      ledger: newLedger(),
      pending: {},
      outgoing: {},
      inflight: {},
      seats,
      works: {},
      // The record of the month the world starts in (its calendar is UTC's; no scenario here crosses a month). The
      // office never books into a record that has no month.
      spend: { month: localMonth(now, 0), seats: {} },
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
    },
    runtime: { running: {}, elsewhere: [], managerBusy: false, turnOrigin: 'boss', submitting: [], retryAt: {}, windows: {}, opening: {}, compactAsked: {} },
    launched: {},
    handing: [],
    actions: [],
    runs: [],
    turns: [],
    sent: [],
    refused: [],
    boss: [],
  }
}

/** What `plan` is given. */
export function inputOf(world: World): PlanInput {
  return { now: world.now, crew: world.crew, host: world.host, runtime: world.runtime }
}

// ---------------------------------------------------------------------------------------------------------------
// Inside: these change the world they are given (always a copy made by the function that was called).
// ---------------------------------------------------------------------------------------------------------------

function statsOf(w: World, seat: string): SeatStats {
  const have = w.host.seats[seat]

  if (have !== undefined) return have

  const made = zeroStats()

  w.host.seats[seat] = made

  return made
}

function queue(box: Record<string, Envelope[]>, key: string, env: Envelope): void {
  box[key] = [...(box[key] ?? []), env]
}

// Mail a seat sent while it was at work leaves when its run or turn has ended (PROTOCOL 5 step 4).
function flush(w: World, owner: string): void {
  for (const env of w.host.outgoing[owner] ?? []) queue(w.host.pending, env.to, env)

  delete w.host.outgoing[owner]
}

/**
 * One envelope written to `owner`'s outbox and taken in by the office at once (PROTOCOL 2 Append, 5): the next `n`, the
 * id from the owner's tag, the ingest re-check, the fold, the route. A seat's own draft is completed first, the way
 * its send tool does (recipient, work, `re`; a running member's tool knows its batch). The office's own envelopes must be admissible: a plan that writes what
 * the ledger refuses is a defect, and the world throws.
 */
function emit(w: World, owner: string, draft: Draft): Envelope | undefined {
  let ready: Ready

  if (owner === OFFICE) {
    if (draft.to === undefined) throw new Error(`the office wrote ${draft.kind} to nobody`)

    ready = { ...draft, to: draft.to }
  } else {
    // A member in a run the office started knows the batch it was started with (host.json `inflight`).
    const batch = w.runtime.running[owner] === undefined ? undefined : w.host.inflight[owner]
    const made = complete({ ...draft, from: owner }, { from: owner, crew: w.crew, ledger: w.host.ledger, recent: [], now: w.now, ...(batch === undefined ? {} : { batch }) })

    if ('error' in made) {
      w.refused.push({ from: owner, kind: draft.kind, reason: made.error })

      return undefined
    }

    ready = made.draft
  }

  const n = (w.host.ledger.seq[owner] ?? 0) + 1
  const written: Envelope = { ...ready, id: `${tagOf(w.crew, owner)}${n}`, n, ts: w.now }
  // PROTOCOL 21: who reads a report or a question is looked up when it is taken in.
  const env: Envelope = written.kind === 'report' || written.kind === 'escalate' ? { ...written, to: superiorOf(w.crew, w.host.ledger, written.from, written.work) } : written
  const reason = admissible(w.host.ledger, env, w.crew)

  w.now += SECOND

  if (reason !== undefined) {
    if (owner === OFFICE) throw new Error(`the office wrote what the ledger refuses (#${env.id} ${env.kind} from ${env.from} to ${env.to}): ${reason}`)

    w.refused.push({ from: owner, kind: env.kind, reason })
    w.host.ledger = { ...w.host.ledger, seq: { ...w.host.ledger.seq, [owner]: n } }

    return undefined
  }

  w.host.ledger = fold(w.host.ledger, env, w.crew, owner)
  w.sent.push(env)
  w.host.mail = [...w.host.mail, { id: env.id, ts: env.ts, from: env.from, to: env.to, kind: env.kind, work: env.work ?? '', first: firstLine(env.text, 80) }].slice(-40)

  if (env.kind === 'report' && env.status === 'done' && env.re !== undefined && w.host.ledger.doneOrders.includes(env.re)) statsOf(w, env.from).doneOrder = env.re

  // A report on `onboard` is consumed by the office: hiring starts no manager turn by itself.
  if (env.kind === 'report' && env.work === ONBOARD) {
    w.host.onboardPending = w.host.onboardPending.filter(name => name !== env.from)

    return env
  }

  const atWork = owner === MANAGER ? w.runtime.managerBusy : owner !== OFFICE && w.runtime.running[owner] !== undefined

  queue(atWork ? w.host.outgoing : w.host.pending, atWork ? owner : env.to, env)

  return env
}

function act(w: World, action: Step): void {
  w.actions.push(action)

  switch (action.do) {
    case 'drop':
      w.host.pending[action.seat] = (w.host.pending[action.seat] ?? []).filter(env => !action.ids.includes(env.id))
      break

    case 'pass': {
      // The envelope of one that was read is no longer in the queue: the office finds it where it was sent.
      const found = action.ids.flatMap(id => w.sent.filter(env => env.id === id))

      w.host.ledger = askInstead(w.host.ledger, action.ids, MANAGER)
      w.host.pending[action.seat] = (w.host.pending[action.seat] ?? []).filter(env => !action.ids.includes(env.id))
      for (const env of found) queue(w.host.pending, MANAGER, { ...env, to: MANAGER, passed: action.seat })
      break
    }

    case 'remind':
      w.host.ledger = remind(w.host.ledger, action.ids)
      break

    case 'tell':
      if (w.host.told.includes(action.key)) break

      w.host.told = [...w.host.told, action.key]
      w.boss.push(action.text)
      break

    case 'synced':
      w.host.archSynced = w.host.directory
      w.host.hiredSinceSync = false
      break

    case 'compacted': {
      const stats = statsOf(w, action.seat)

      if (stats.doneOrder !== undefined) stats.compactedFor = stats.doneOrder

      // The boss's own request leaves with it (design E10).
      delete w.runtime.compactAsked[action.seat]

      break
    }

    case 'write':
      emit(w, OFFICE, action.draft)
      break

    case 'manager':
      if (w.runtime.managerBusy || w.runtime.submitting.length > 0 || action.batch.length === 0) break

      w.runtime.submitting = action.batch.map(env => env.id)
      w.handing = action.batch
      break

    case 'run':
    case 'compact': {
      if (w.runtime.running[action.seat] !== undefined) break

      const batch = action.do === 'run' ? action.batch : []
      const ids = batch.map(env => env.id)

      w.runtime.running[action.seat] = { startedAt: w.now, activity: 'starting', compact: action.do === 'compact', batch: ids, ...(action.do === 'compact' && w.runtime.compactAsked[action.seat] === true ? { asked: true } : {}) }
      w.launched[action.seat] = { batch, startedAt: w.now, compact: action.do === 'compact', again: action.do === 'run' && action.again, fresh: action.do === 'run' && action.fresh }

      if (action.do === 'run') w.host.inflight[action.seat] = ids
      else w.host.compacting = [...w.host.compacting.filter(one => one !== action.seat), action.seat]

      // A child takes its time to start: whatever the run sends is later than the moment it was handed its batch.
      w.now += SECOND

      break
    }
  }
}

// One run ends (docs/HOST.md Settlement).
function settleRun(w: World, seat: string, did: Did): void {
  const run = w.launched[seat]

  if (run === undefined) return

  // What it sends, it sends while it runs: the mail waits in `outgoing`.
  for (const send of did.sends ?? []) emit(w, seat, { ...send, from: seat })

  w.now += SECOND

  const ok = did.ok !== false
  const stats = statsOf(w, seat)
  const ids = run.batch.map(env => env.id)

  delete w.runtime.running[seat]
  delete w.host.inflight[seat]
  w.host.compacting = w.host.compacting.filter(one => one !== seat)
  delete w.launched[seat]
  w.runs.push({ seat, batch: ids, ok, compact: run.compact, again: run.again, fresh: run.fresh })

  // PROTOCOL 10 Spend: what a run cost is booked whatever became of it, and counts in the month's record. A stand-in
  // for the office's own booking (`book` in src/host/host.ts, tested in tests/office-books.test.ts), so that a world
  // has figures for the view and the scheduler to read.
  if ((did.costUsd ?? 0) > 0) {
    stats.costUsd += did.costUsd ?? 0
    w.host.spend.seats[seat] = (w.host.spend.seats[seat] ?? 0) + (did.costUsd ?? 0)
  }

  if (run.compact) {
    // Success, as the office settles it (src/host/host.ts): what is left is the kept messages (`context`, none by
    // default) and what the conversation weighed at its first request, never more than before; and the baseline is
    // open until the next run's first request sets it. Failure: logged and dropped.
    if (ok) {
      stats.contextTokens = Math.min(stats.contextTokens, (did.context ?? 0) + stats.baseline)
      stats.baseline = 0
    }
  } else if (ok) {
    // A run that was cut at the limit of a seat that has one: its batch stays and goes again, and the seat is stopped
    // (the month's total is at least the limit), whatever the run itself cost.
    const limit = limitOf(w.crew, seat)
    const cut = did.cut === true && limit !== null

    if (cut) {
      w.host.ledger = handed(w.host.ledger, run.batch, seat, run.startedAt)
      stats.cut = 'limit'
      stats.lastBatch = ids

      if ((w.host.spend.seats[seat] ?? 0) < limit) w.host.spend.seats[seat] = limit
    } else {
      w.host.pending[seat] = (w.host.pending[seat] ?? []).filter(env => !ids.includes(env.id))
      // Read at the start of the run: the batch is the run's prompt (docs/HOST.md Settlement).
      w.host.ledger = deliver(w.host.ledger, run.batch, seat, run.startedAt)
      delete stats.cut
      delete stats.lastBatch
    }

    stats.runs += 1
    stats.lastRunAt = w.now
    stats.attempts = 0
    stats.fresh = false
    delete stats.cleared
    delete stats.lastError
    delete stats.hold
    delete w.runtime.retryAt[seat]

    if (did.context !== undefined) stats.contextTokens = did.context
    if (stats.baseline === 0 && did.firstContext !== undefined) stats.baseline = did.firstContext

    w.crew = { ...w.crew, members: w.crew.members.map(member => (member.name === seat ? { ...member, started: true } : member)) }
  } else {
    // A failed run delivers nothing: its batch stays pending and goes again after the backoff.
    stats.attempts += 1
    stats.lastBatch = ids
    stats.lastError = did.error ?? 'failed'
    w.runtime.retryAt[seat] = w.now + retryDelay(stats.attempts, w.crew.policy)
  }

  flush(w, seat)
}

// The hand-over to the manager's model resolves: the mail is delivered, its turn runs, what it sent leaves at its end.
function settleTurn(w: World, did: Did): void {
  const batch = w.handing
  const ids = batch.map(env => env.id)

  w.handing = []
  w.runtime.submitting = []

  // The prompt could not be handed over: the mail stays pending.
  if (did.ok === false) return

  w.host.pending[MANAGER] = (w.host.pending[MANAGER] ?? []).filter(env => !ids.includes(env.id))
  w.host.ledger = deliver(w.host.ledger, batch, MANAGER, w.now)
  w.turns.push(ids)
  w.runtime.managerBusy = true
  w.runtime.turnOrigin = 'office'

  for (const send of did.sends ?? []) emit(w, MANAGER, { ...send, from: MANAGER })

  w.now += SECOND
  w.runtime.managerBusy = false
  flush(w, MANAGER)
}

// ---------------------------------------------------------------------------------------------------------------
// The world's moves
// ---------------------------------------------------------------------------------------------------------------

/**
 * `owner` writes one envelope outside any run: the manager's model in a turn the boss started (it leaves at once here,
 * the turn being over), the office's own mail (a `Ready` with its `from`, as `plan` writes it).
 */
export function post(world: World, owner: string, draft: Send & { from?: string }): World {
  const w = copy(world)

  emit(w, owner, { ...draft, from: draft.from ?? owner })

  return w
}

/** The clock moves; nothing else does. */
export function advance(world: World, ms: number): World {
  return { ...copy(world), now: world.now + ms }
}

/** Applies actions the way the office does, in order. A run or a hand-over only starts: `finish` ends it. */
export function apply(world: World, actions: Step[]): World {
  const w = copy(world)

  for (const action of actions) act(w, action)

  return w
}

/** Ends what is in progress: each run does what `script` says for its seat, then the manager's turn. A behaviour that answers `stay` keeps its run going. */
export function finish(world: World, script: Script = {}): World {
  const w = copy(world)

  for (const seat of Object.keys(w.launched)) {
    const run = w.launched[seat]

    if (run === undefined) continue

    const did = script[run.compact ? COMPACT : seat]?.(run.batch, copy(w), seat) ?? {}

    if (did.stay !== true) settleRun(w, seat, did)
  }

  if (w.handing.length > 0) {
    const did = script[MANAGER]?.(w.handing, copy(w), MANAGER) ?? {}

    if (did.stay !== true) settleTurn(w, did)
  }

  return w
}

function same(a: Step, b: Step): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * One cycle of the office: plan, apply, end what was started. It also holds `plan` to its contract on every step of
 * every scenario and throws when it breaks: the input is not changed (it is frozen), planning twice gives the same
 * actions, and no applied action comes back when the world is planned again before anything else happened.
 */
export function step(world: World, script: Script = {}): { world: World; actions: Step[] } {
  const actions = plan(frozen(copy(inputOf(world))))
  const second = plan(frozen(copy(inputOf(world))))

  if (JSON.stringify(actions) !== JSON.stringify(second)) throw new Error('plan gave two answers for one input')

  const applied = apply(world, actions)
  const back = plan(inputOf(applied)).filter(action => actions.some(done => same(action, done)))

  if (back.length > 0) throw new Error(`applied actions came back: ${JSON.stringify(back)}`)

  return { world: finish(applied, script), actions }
}

/**
 * Steps until `plan` has nothing left and nothing ended in the last step. Runs a behaviour keeps going (`stay`) are
 * still in progress then. Throws when the world has not come to rest after `max` steps: something loops.
 */
export function settle(world: World, script: Script = {}, max = 60): World {
  let current = world

  for (let steps = 0; steps < max; steps++) {
    const next = step(current, script)
    const ended = next.world.runs.length + next.world.turns.length - current.runs.length - current.turns.length

    current = next.world

    if (next.actions.length === 0 && ended === 0) return current
  }

  throw new Error(`the world did not come to rest in ${max} steps: ${current.actions.slice(-8).map(action => action.do).join(', ')}`)
}

/** Exactly `count` steps, at rest or not: for looking at a world part of the way. */
export function steps(world: World, count: number, script: Script = {}): World {
  let current = world

  for (let done = 0; done < count; done++) current = step(current, script).world

  return current
}

/** A hire the way the office does it (docs/HOST.md `hire`): a seat that never ran, its onboarding order, the directory bumped. */
export function hire(world: World, name: string, more: Partial<Member> = {}): World {
  const w = copy(world)

  w.crew = { ...w.crew, members: [...w.crew.members, memberOf(name, w.crew, w.now, { started: false, ...more })] }
  w.host.seats[name] = zeroStats()
  w.host.onboardPending = [...w.host.onboardPending.filter(one => one !== name), name]
  w.host.directory += 1
  w.host.hiredSinceSync = true
  emit(w, OFFICE, { from: OFFICE, to: name, kind: 'order', work: ONBOARD, text: `read your repo, write your service document and your card, then report` })

  return w
}

/** A card file changed: the directory did. */
export function cardChanged(world: World): World {
  const w = copy(world)

  w.host.directory += 1

  return w
}

/** Changes a member (pause it, change a setting). */
export function setMember(world: World, name: string, patch: Partial<Member>): World {
  const w = copy(world)

  if (findMember(w.crew, name) === undefined) throw new Error(`no member ${name}`)

  w.crew = { ...w.crew, members: w.crew.members.map(member => (member.name === name ? { ...member, ...patch } : member)) }

  return w
}

// ---------------------------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------------------------

/** Ids of the mail pending for a seat, in queue order. */
export function pendingIds(world: World, seat: string): string[] {
  return (world.host.pending[seat] ?? []).map(env => env.id)
}

/** Ids of the open items, in the ledger's order. */
export function openIds(world: World): string[] {
  return world.host.ledger.open.map(item => item.id)
}

/** The newest envelope that matches. */
export function last(world: World, match: Partial<Envelope>): Envelope | undefined {
  const keys = Object.keys(match) as (keyof Envelope)[]

  return [...world.sent].reverse().find(env => keys.every(key => env[key] === match[key]))
}

/** How many runs of a seat ended (compaction runs not counted). */
export function runsOf(world: World, seat: string): number {
  return world.runs.filter(run => run.seat === seat && !run.compact).length
}

/** The drafts a list of actions writes. */
export function written(actions: Step[]): Ready[] {
  return actions.flatMap(action => (action.do === 'write' ? [action.draft] : []))
}
