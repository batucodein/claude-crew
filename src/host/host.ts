// The office: the part of the mod that runs in the manager's session and routes mail, wakes members and keeps the books.
// It spends no model tokens. Behaviour: docs/PROTOCOL.md 5-6. How it is put together: docs/HOST.md.
//
// One rule holds the state together: everything that reads-then-writes `crew`, `host` or `runtime` runs under one mutex
// (`serial`). A member run is outside it; when it ends it leaves a settlement on a queue and the next cycle applies it.

import { DUST, atLimit, contextPercent, leftOf, limitLine, limitNote, monthTotals, periodOf, spendText, unseenOf } from '../core/books'
import { directoryText, renderCard } from '../core/cards'
import { draftOf } from '../core/draft'
import { addBring, addMember, budgetOf, closeWork, effective, findMember, isOpenWork, launchArgv, limitOf, newCrew, openWork, parseSet, raiseBudget, relPath, removeMember, setCompactAt, setLimit, setMember, windowArgv, worktreeOf } from '../core/config'
import { COPY_GONE, REPO_GONE, lacksText, sortUntracked } from '../core/copies'
import type { Tree } from '../core/copies'
import { COMPACT_PROMPT, LIMIT_CUT, NOT_SENT, bossContext as bossBlocks, managerRules, onboardText, receipt, renderBatch, stdinLine, syncText } from '../core/frames'
import type { FrameCtx } from '../core/frames'
import type { GuardCtx } from '../core/guard'
import { admissible, deliver, dropSeat, dropWork, fold, handed, openTo, remind, scopeOf, statsOf, unpause } from '../core/ledger'
import { basename, expandHome, isUnder, join, key, resolve } from '../core/paths'
import { validate } from '../core/policy'
import { plan, retryDelay, rideAlong, startable } from '../core/schedule'
import { failureMove } from '../core/stream'
import { clip, dayBefore, firstLine, localMonth, oneLine, usd, utcDay, uuid } from '../core/text'
import { MANAGER, OFFICE, ONBOARD, PLUGIN } from '../core/types'
import type { CrewFile, Envelope, HostFile, Member, OpenItem, PlanInput, Platform, Reading, Runtime, SeatStats, SpendKind, SpendLine, Sys, View, WindowBeat, WindowLine } from '../core/types'
import { OFFICE_ELSEWHERE, buildView, statusText } from '../core/view'
import { isOpen, noteOf, noteText, scriptFile, scriptText, TERMINAL_MS, terminalArgv, terminalStarted } from '../core/window'
import { liveSessions, resolveClaude } from '../io/claude'
import { branchOf, copyFile, copyListed, dropCopy, isTracked, lacking, locate, makeCopy, relink, spelled, treesOf, uncommitted, untrackedIn } from '../io/git'
import { endLeftovers } from '../io/procs'
import { appendOutbox, appendSpend, beat, forgetSeat, loadCards, loadCrew, loadHost, newHost, officePaths, readOutbox, readSpend, registerSeat, saveCrew, saveHost, scanOutbox, unbeat } from '../io/office'
import { localOffset } from '../io/sys'
import { realOf } from '../io/real'
import { platformOf, readBeat, readWindow, syncLauncher, writeScript } from '../io/window'
import { startRun } from './runner'
import type { RunEnd, RunHandle } from './runner'

export type HostDeps = {
  sys: Sys
  office: string
  pluginRoot: string
  /** One random id per process (the wiring keeps it in the session's state): the same across a hot reload, different in another terminal. */
  nonce: string
  sessionId: () => Promise<string>
  /** Hands a prompt to the manager's model; resolves when it entered or was queued; rejects when it could not. */
  submit: (text: string) => Promise<void>
  ui: { changed: () => void; toast: (text: string) => void; notify: (text: string) => void; line: (text: string) => void }
  /** The manager's conversation had made no request when the office started: its system prompt carries the manager rules. */
  briefed?: boolean
  /** False in tests: no timer; the test calls `kick()` and awaits `settled()`. */
  autoTick?: boolean
  /** Minutes east of UTC at a moment: the zone the calendar month of the spend record is counted in. Left out, the machine's own; a test names one. */
  offsetMin?: (ts: number) => number
  /** The manager's own session draws in the fullscreen layout, as far as the wiring has seen: a member's window is then started in it too. */
  fullscreen?: () => boolean
}

/** A reading of the manager's session as the wiring hands it over: taken, or still on its way from the engine. */
export type Taken = Reading | Promise<Reading>

export type Office = {
  start: () => Promise<void>
  stop: () => void
  kick: () => void
  settled: () => Promise<void>
  input: () => PlanInput
  view: () => View
  guardCtx: (cwd: string) => GuardCtx
  send: (input: Record<string, unknown>) => Promise<string>
  card: (input: Record<string, unknown>) => Promise<string>
  work: (input: Record<string, unknown>) => Promise<string>
  status: () => string
  /**
   * A main-loop turn of the manager begins and ends. With a reading of its session (the wiring takes one where a turn
   * starts and where it ends) the manager's own spend and context are booked: what the session cost since the books
   * last looked, as `unseen` at the start and as the `turn` at the end.
   */
  turnStart: (origin: 'boss' | 'office', reading?: Taken) => void
  /** `cut`: the mod ended the turn itself, between two steps, because the manager's spend limit was reached. */
  turnEnd: (reading?: Taken, cut?: boolean) => void
  /** A reading taken after a compaction of the manager's conversation: what that cost is booked as `compact`. */
  reading: (reading: Taken) => void
  /** `/crew spend` and the manager's `spend` tool: what each seat and work cost in a period (`month`, `last`, `YYYY-MM`, `all`). */
  spend: (period?: string) => Promise<string>
  /** `/crew limit <name|manager|all> <usd|none|default>`: sets a spend limit and answers where the seat stands against it. */
  limit: (who: string, word: string) => Promise<string>
  /**
   * What a prompt the boss types is dropped with while the manager is at its spend limit; undefined while it is not.
   * Asked before anything is attached to the prompt. It waits for the readings that are not booked yet, so a turn
   * that has just ended counts. Never rejects.
   */
  limitDrop: () => Promise<string | undefined>
  /**
   * What the manager's seat has left this month while its session's running total is `usd`: its limit, less the
   * month's record, less what the session holds beyond the total the books cover (the turn in progress, a turn that
   * is not booked yet). Undefined without a limit, and before this office has read the books. Never rejects.
   */
  left: (usd: number | null) => Promise<number | undefined>
  /**
   * What rides a prompt the boss typed: held mail, what waits on the manager, and the manager rules when this
   * conversation has not read them. `fresh`: the conversation has made no request yet, so its system prompt will
   * carry the rules (a section added later does not reach a conversation that has already sent one).
   */
  bossContext: (fresh?: boolean) => Promise<{ blocks: string[]; entered: () => void; dropped: () => void }>
  /** The same for a prompt the office hands over itself: the rules, when this conversation has not read them. */
  mailContext: (fresh?: boolean) => Promise<{ blocks: string[]; entered: () => void }>
  hire: (input: { path?: string; name?: string; custom?: boolean; job?: string; cwd: string }) => Promise<string>
  fire: (name: string) => Promise<string>
  /** `file` empty: lists what is not in the member's copy. Else copies that one file into it, for good. */
  bring: (name: string, file: string) => Promise<string>
  set: (name: string, words: string[]) => Promise<string>
  pause: (name: string, on: boolean) => Promise<string>
  run: (name: string) => Promise<string>
  /**
   * `/crew compact <name>` and the pane's `compact`: the member's conversation is compacted before anything else is
   * run for it, as soon as it is not at work. The answer says which; the outcome is told when the compaction ends.
   */
  compact: (name: string) => Promise<string>
  /** `/crew clear <name>` and the pane's `clear`: the member goes on in a new conversation; its notes, its card and its open orders stay. */
  clear: (name: string) => Promise<string>
  /** `/crew talk <name>` and the pane's `open`: a terminal with the member's own session, for the boss to talk in. */
  open: (name: string) => Promise<string>
  halt: (name: string) => Promise<string>
  budget: (scope: string, extra: number) => Promise<string>
  close: (work: string) => Promise<string>
}

/**
 * `directory`: the value of `HostFile.directory` the frame's directory was written from; undefined when it had none.
 * `booked`: its spend is in the books. A settlement that throws is applied again, and must not book a second time.
 * `asked`: a compaction the boss asked for himself: he is told how it ended.
 */
type Settlement = { seat: string; batch: Envelope[]; end: RunEnd; compact: boolean; directory: number | undefined; elsewhere: boolean; booked?: boolean; asked?: boolean }

/** What is booked for a seat in one go (`book`). */
type Spent = {
  /** When it was spent: the month it counts in. */
  at: number
  usd: number
  /** The conversation's running total after it, when one is known: what it holds beyond the books is booked as `unseen`, and it is the total the books cover from here on. */
  total?: number
  /** The works a run's cost is split over. */
  works?: string[]
  model?: string
  tokensIn?: number
  tokensOut?: number
  /** The line is written at $0 too: it counts a run or a turn. */
  count?: boolean
}

type Launch = { seat: string; batch: Envelope[]; again: boolean; compact: boolean; asked?: boolean }

/** Failed runs in a row after which a seat is held for the boss. */
const MAX_ATTEMPTS = 6
/** A conversation id as the engine makes them (a UUID). */
const SESSION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
/** Passes one kick may make in a row before it leaves the rest to the timer. */
const MAX_PASSES = 16
/** How long after a run the provider's cache is taken to hold the team's shared prefix (it lives one hour). */
const WARM_MS = 55 * 60_000
/** The longest a cold start holds the other runs back for the first one's answer. */
const STAGGER_MS = 10_000
/** The longest the books wait for the engine to answer one reading of the manager's session. */
const READING_MS = 10_000
/** The most spend lines kept for a log that cannot be written; past it the oldest go (their amounts stand in the books). */
const MAX_UNLOGGED = 1000
/** A terminal start that has not come back by then counts as "could not start"; the office never waits for it. */
/** A window that was asked for and has not reported back after this long: the boss is told once how to start it by hand. */
const OPENING_TOLD_MS = 60_000
/** After this long a window that never reported is no longer waited for (the first start of a member's folder asks the boss whether he trusts it). */
const OPENING_MAX_MS = 10 * 60_000

function zeroStats(): SeatStats {
  return { runs: 0, costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: 0, baseline: 0, lastRunAt: 0, attempts: 0, directorySeen: 0 }
}

function failedEnd(error: string): RunEnd {
  return { ok: false, text: '', error, costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: 0, denials: [], modLoaded: false, sessionUsd: 0, model: '', contextWindow: 0, firstContext: 0 }
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

export function createOffice(deps: HostDeps): Office {
  const { sys, office, pluginRoot } = deps
  const paths = officePaths(office)
  // An installed mod (it lives under `<home>/.claude`) loads by itself; one started with `--plugin-dir` has to be
  // named again, or the manager's own terminal opens without it.
  const installed = sys.home !== undefined && isUnder(join(sys.home, '.claude'), pluginRoot)

  let crew: CrewFile | undefined
  let host: HostFile = newHost()
  const runtime: Runtime = { running: {}, elsewhere: [], managerBusy: false, turnOrigin: 'boss', submitting: [], retryAt: {}, windows: {}, opening: {}, compactAsked: {} }
  let now = 0
  let hostLoaded = false
  // `host` is what host.json said when this office last read it, or its own books: also true for an office that only
  // watches (another one holds the folder). A limit is judged by such books too.
  let hostRead = false
  let claude: string[] | undefined
  let claudeTried = false
  let stopped = false
  let dirty = false
  let crewDirty = false
  // What crew.json looked like on disk when the office last read or wrote it (size:mtime).
  let crewStamp = ''
  let liveAt = -1
  // The counter of the manager's newest envelope, and the newest one written in a turn that has ended.
  let lastN = 0
  let freeN = 0
  // Session checks that failed in a row, and hand-overs the engine refused in a row (with the time of the next try).
  let liveFails = 0
  let handFails = 0
  let handAt = 0
  // When something last moved (a run, mail on its way, a seat that could start): the timer slows down after a while.
  let movedAt = 0
  // crew.json was read (again) in this cycle: the books are checked against the roster it holds.
  let reloaded = false
  let toolKick = false
  /** A look is set for the moment a cold start's hold runs out (`wakeAtCap`). */
  let capWake = false
  let chain: Promise<unknown> = Promise.resolve()
  /** How many callers wait for the mutex (`serial`): a tool call, a command of the boss, the next round of cycles. */
  let queued = 0
  let cycling = false
  let again = false
  /** The pass in progress wrote mail of the office's own, which the next pass reads. */
  let wrote = false
  const children = new Map<string, RunHandle>()
  /** Seats whose run in progress has begun to answer its first request (see `cold`). */
  const answered = new Set<string>()
  const settlements: Settlement[] = []
  const waiters: Array<() => void> = []
  // Runs in a row that ended with "start it the other way" (fresh / resume), by seat: three and it is an ordinary failure.
  const flips: Record<string, number> = {}
  // Reasons of failures already said on screen (see `trouble`).
  const troubles = new Set<string>()
  // Seats seen live elsewhere on the last check: the boss is told on the second sighting, not on a process still exiting.
  let sighted: string[] = []
  // The boss's own time zone at a moment: the spend record's month is his calendar's.
  const zone = deps.offsetMin ?? localOffset
  // The readings of the manager's session, booked one at a time in the order the wiring took them: the books count
  // by differences of a running total, so a reading booked out of turn would be booked wrong.
  let readings: Promise<void> = Promise.resolve()
  /** How many of them have yet to be booked. */
  let unbooked = 0
  /** A hand-over to the manager was held back for one of them: the look it waits for comes when all are booked. */
  let handWaits = false
  // Spend lines that are in the books and not in the log, oldest first, each with the month whose file it goes to.
  // A booking leaves its lines here; they are written where the books were just saved (`logSpend`). Written before
  // that, an office that died in between would leave a line the books on disk do not cover, and the conversation's
  // next total would book the same money a second time, as unseen. A line that could not be written stays here: it
  // is tried again, and it counts when its month is entered (`turnMonth`).
  let unlogged: { month: string; line: SpendLine }[] = []
  // The members' copies have not been looked at since this office took the folder, and whether the look is under
  // way (`checkCopies`). Until it is back no member that works in a copy is started: its folder may be gone.
  let copiesDue = false
  let copiesAsked = false
  // Names whose copy git is making right now (a hire, `/crew run` on a copy that is gone). A second try for the same
  // name would fail at the folder the first one is filling, and its clean-up would take the first one's copy away;
  // and no run of that member is started into a folder git is still filling.
  const making = new Set<string>()
  // Names whose copy was made again while the look at the copies was out: what that look saw of them is old.
  const remade = new Set<string>()
  // When the boss last set a limit that holds for a seat, by seat: a run that was cut by the limit before it is not
  // stopped at the one he has just set.
  const limitSetAt: Record<string, number> = {}
  // Which kind of machine this is, once it was asked (one `uname`, at the first script that is written).
  let platform: Platform | undefined
  /** The members' window scripts are looked at again: at the office's start and when crew.json was read again. */
  let scriptsDue = false
  // The layout the scripts were last written for. The wiring learns it at the session's first command, after the office's start.
  let scriptLayout = false
  // Each member's window file as it was when its lines were last taken (size:mtime): an unchanged file is not read again.
  let windowSeen: Record<string, string> = {}

  // -------------------------------------------------------------------------------------------------------------
  // The mutex and the cycle's pacing
  // -------------------------------------------------------------------------------------------------------------

  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const start = (): Promise<T> => {
      queued -= 1

      return fn()
    }
    const run = chain.then(start, start)

    queued += 1
    chain = run.catch(() => undefined)

    return run
  }

  function quiet(): boolean {
    return !cycling && settlements.length === 0 && runtime.submitting.length === 0 && Object.keys(runtime.running).length === 0 && unbooked === 0
  }

  function release(): void {
    if (!quiet()) return

    for (const waiter of waiters.splice(0)) waiter()
  }

  function kick(): void {
    if (stopped) return

    if (cycling) {
      again = true

      return
    }

    cycling = true
    void serial(async () => {
      let more = false

      try {
        let passes = 0
        let writing = 0

        do {
          again = false
          wrote = false
          await cycle()
          passes += 1
          // Passes in a row that each wrote mail of the office's own. A pass that a run's event or a tool call asked
          // for is not one of them: a busy crew kicks often, and that ends when the work does.
          writing = wrote ? writing + 1 : 0
        } while (again && !stopped && writing < MAX_PASSES && passes < MAX_PASSES && queued === 0)

        if (again && !stopped) {
          if (writing >= MAX_PASSES) {
            // A cycle that keeps writing mail on every pass would never end. The timer goes on at its own pace, and
            // the boss is told once.
            sys.log(`${writing} passes in one go that each wrote mail: the rest is left to the timer`)
            tell('loop', 'the office keeps writing mail in a loop; see the debug log')
          } else {
            // A busy crew: every pass was asked for by something that happened. The office goes on, but behind
            // whoever waits for the mutex: a command of the boss (stop!) is not kept waiting through a long exchange.
            more = true
          }
        }
      } catch (error) {
        trouble('the office could not finish a look at its files', error)
      } finally {
        cycling = false
        deps.ui.changed()
        release()

        if (more) kick()
      }
    })
  }

  /**
   * A boss action or a tool call: under the mutex, then one more cycle. Never rejects. While the office does not hold
   * the books (they are not read yet, or another office holds the folder: PROTOCOL 1, view only) nothing is done and
   * the answer says so. `refused` goes before an answer that is not the action's own (the send tool's `NOT SENT: `).
   */
  function act(fn: (team: CrewFile) => Promise<string>, refused = ''): Promise<string> {
    return serial(async () => {
      // Most actions write crew.json. One that started from the copy of the last cycle would undo what the boss
      // edited by hand since then, so the file is looked at first (PROTOCOL 2). An office that was stopped has given
      // the folder up: an action that comes back to it late (git worked for minutes outside the mutex) changes nothing,
      // or it would write its old books over those of the office that holds the folder now.
      const read = !stopped && (await readCrew())

      if (!read || crew === undefined || !hostLoaded) return `${refused}the office is not ready${runtime.halted === undefined ? '' : `: ${runtime.halted}`}`

      return fn(crew)
    })
      .catch(error => `${refused}failed: ${error instanceof Error ? error.message : String(error)}`)
      .then(answer => {
        kick()

        return answer
      })
  }

  // -------------------------------------------------------------------------------------------------------------
  // Small helpers on the state
  // -------------------------------------------------------------------------------------------------------------

  function seat(name: string): SeatStats {
    const have = host.seats[name]

    if (have !== undefined) return have

    const made = zeroStats()

    host.seats[name] = made

    return made
  }

  function push(box: Record<string, Envelope[]>, key: string, env: Envelope): void {
    box[key] = [...(box[key] ?? []), env]
  }

  function tell(key: string, line: string): void {
    if (host.told.includes(key)) return

    host.told = [...host.told, key]
    dirty = true
    deps.ui.toast(line)
    deps.ui.notify(line)
    deps.ui.line(line)
  }

  /**
   * Something failed that the office goes on without (a file that could not be written). Logged every time; said on
   * the boss's screen once per distinct reason, because the next look most likely fails the same way.
   */
  function trouble(what: string, error: unknown): void {
    const reason = oneLine(error instanceof Error ? error.message : String(error), 160)

    sys.log(`${what}: ${reason}`)

    if (troubles.has(reason)) return

    troubles.add(reason)
    deps.ui.toast(`${what}: ${reason}`)
    deps.ui.line(`crew: ${what}: ${reason}`)
  }

  function untell(prefix: string): void {
    const kept = host.told.filter(key => key !== prefix && !key.startsWith(`${prefix}:`))

    if (kept.length !== host.told.length) {
      host.told = kept
      dirty = true
    }
  }

  /**
   * How something the boss asked for himself ended (a compaction, a clear he typed in a member's window): a toast and
   * a transcript line, each time. Never throws: a settlement that throws is applied again.
   */
  function say(line: string): void {
    try {
      deps.ui.toast(line)
      deps.ui.line(line)
    } catch (error) {
      sys.log(`could not say "${line}": ${String(error)}`)
    }
  }

  /** How full a member's conversation is by the books, as its row shows it; null when no window is known. */
  function percentOf(team: CrewFile, name: string): number | null {
    const member = findMember(team, name)
    const stats = host.seats[name]

    return member === undefined ? null : contextPercent(stats?.contextTokens ?? 0, stats?.contextWindow ?? 0, effective(team, member).autocompact)
  }

  function block(reason: string): void {
    if (runtime.halted !== reason) sys.log(`halted: ${reason}`)

    runtime.halted = reason
  }

  // -------------------------------------------------------------------------------------------------------------
  // Spend (PROTOCOL 10): the month's record in the books, the log under `.crew/spend/`
  // -------------------------------------------------------------------------------------------------------------

  /** `trouble` for the places that must not throw (a settlement that throws is applied again): a screen that is gone has nothing to say it on. */
  function warn(what: string, error: unknown): void {
    try {
      trouble(what, error)
    } catch {
      // Logged by `trouble` before it reached for the screen.
    }
  }

  /**
   * The month's record follows the boss's calendar. It is turned over at the top of every cycle and before a booking
   * made outside one, never only when something is booked: a seat that is stopped at its limit books nothing, and
   * would stay stopped into the next month. The record of the month that is entered is summed from that month's log
   * (empty when it has none), so a clock that steps back into a month finds what was spent in it; lines of that month
   * that have yet to reach the log count with it (what was booked while the month could not be entered is not lost
   * to it). A log that is there and cannot be read keeps the record as it is, and the next cycle tries again: its
   * figures are not known, which is not the same as nothing spent. Never throws.
   */
  async function turnMonth(at: number): Promise<void> {
    const month = localMonth(at, zone(at))

    if (month === '' || host.spend.month === month) return

    try {
      const log = await readSpend(sys, office, month)

      if ('unreadable' in log) throw new Error(`${log.unreadable} cannot be read`)

      host.spend = { month, seats: monthTotals([...log.lines, ...unlogged.filter(one => one.month === month).map(one => one.line)]) }
      dirty = true
    } catch (error) {
      warn('the spend of this month could not be read', error)
    }
  }

  /**
   * Writes the lines that wait for the log, a month at a time. Called where the books were just saved (`save`): the
   * books first, the line second, on disk too. A line that cannot be written is said once and stays for the next
   * try; the totals stand either way (they are what a limit is judged by, the log is the record). Never throws.
   */
  async function logSpend(): Promise<void> {
    for (const month of [...new Set(unlogged.map(one => one.month))]) {
      const waiting = unlogged.filter(one => one.month === month)

      try {
        await appendSpend(sys, office, month, waiting.map(one => one.line))
        unlogged = unlogged.filter(one => !waiting.includes(one))
      } catch (error) {
        warn('a spend line could not be written', error)
      }
    }
  }

  /**
   * Books what a seat spent, as a line of any kind: its all-time figures, the month's record and (a run) its works'
   * shares in the books, and its line on the list for the log (`logSpend` writes it once the books are saved). With
   * the conversation's running total, what that holds beyond this spend and beyond what the books cover is booked
   * with it as `unseen` (a run that ended without a result, a compaction typed by hand, an agent that ended after
   * its turn), and the total is the one the books cover from here on, also when it is lower than the one before
   * (another count of the conversation: nothing of it is booked). Spend of another month than the record's goes to
   * that month's log alone. Never throws.
   */
  function book(name: string, kind: SpendKind, spent: Spent): void {
    const month = localMonth(spent.at, zone(spent.at))
    const lines: SpendLine[] = []

    try {
      const stats = seat(name)
      const kept = stats.sessionUsd
      const own = Number.isFinite(spent.usd) && spent.usd > 0 ? spent.usd : 0
      const unseen = spent.total === undefined ? 0 : unseenOf(spent.total, kept, own)
      const works = spent.works ?? []

      stats.costUsd += own + unseen
      stats.tokensIn += spent.tokensIn ?? 0
      stats.tokensOut += spent.tokensOut ?? 0

      if (spent.total !== undefined) stats.sessionUsd = spent.total

      for (const work of works) host.works = { ...host.works, [work]: { costUsd: (host.works[work]?.costUsd ?? 0) + own / works.length } }

      if (own + unseen > 0 && host.spend.month === month) host.spend = { month, seats: { ...host.spend.seats, [name]: (host.spend.seats[name] ?? 0) + own + unseen } }

      // A reading that found nothing new changes nothing: the books are not written for it.
      if (own + unseen > 0 || (spent.tokensIn ?? 0) + (spent.tokensOut ?? 0) > 0 || stats.sessionUsd !== kept) dirty = true

      if (own > 0 || spent.count === true) lines.push({ ts: spent.at, seat: name, kind, works, model: spent.model ?? '', in: spent.tokensIn ?? 0, out: spent.tokensOut ?? 0, usd: own })
      if (unseen > 0) lines.push({ ts: spent.at, seat: name, kind: 'unseen', works: [], model: '', in: 0, out: 0, usd: unseen })
    } catch (error) {
      warn(`the spend of ${name} could not be booked`, error)
    }

    // The list has a bound: a log that cannot be written for weeks must not grow the office without end.
    if (month !== '') unlogged = [...unlogged, ...lines.map(line => ({ month, line }))].slice(-MAX_UNLOGGED)
  }

  /**
   * A seat at its limit is told of once, and the notice is forgotten when it is no longer at it. By state, at the top
   * of every cycle, not by event: a raise, a hand edit of crew.json, a new month and a fire all end up here, and a
   * seat that reaches its limit a second time is told of again.
   */
  function tellLimits(team: CrewFile): void {
    const seats = [MANAGER, ...team.members.map(one => one.name)]

    for (const name of seats) {
      const limit = limitOf(team, name)

      if (limit !== null && atLimit(team, host, name)) tell(`limit:${name}`, `${name}: limit reached (${usd(limit)} this month), stopped. Raise it: /crew limit ${name} <usd>`)
      else untell(`limit:${name}`)
    }

    for (const key of host.told) if (key.startsWith('limit:') && !seats.includes(key.slice('limit:'.length))) untell(key)
  }

  /**
   * A member's side of the mod leaves a mark when the engine gave it no cost to hold the seat's limit by
   * (src/member/member.ts `costless`). Looked at where a run of a seat with a limit is settled: a mark made during
   * that run is told once, and the notice is forgotten after a run that made none. Never throws.
   */
  async function costless(team: CrewFile, name: string, since: number): Promise<void> {
    try {
      const at = limitOf(team, name) === null ? Number.NaN : Number(await sys.read(paths.costless(name)))

      if (at >= since) tell(`nocost:${name}`, `${name}: the engine reports no cost, its limit cannot be held`)
      else untell(`nocost:${name}`)
    } catch (error) {
      warn(`the cost mark of ${name} could not be read`, error)
    }
  }

  async function stampOfCrew(): Promise<string> {
    const entry = (await sys.list(office)).find(one => one.name === 'crew.json')

    return entry === undefined ? '' : `${entry.size}:${entry.mtimeMs}`
  }

  /**
   * crew.json as it is on disk: read at start, and again when it changed there since the office last read or wrote it
   * (the boss may edit it by hand, PROTOCOL 2). Not while the office holds a change of its own it has yet to save.
   * False, with the reason as the halt, when there is no crew file that can be read.
   */
  async function readCrew(): Promise<boolean> {
    if (crew !== undefined && (crewDirty || (await stampOfCrew()) === crewStamp)) return true

    const got = await loadCrew(sys, office)

    if (got.state !== 'ok') {
      block(got.state === 'broken' ? `${got.path} cannot be read` : `no crew.json in ${office}`)

      return false
    }

    const before = crew

    crew = got.crew
    crewStamp = await stampOfCrew()
    // The file may name another `claude`, and the books are checked against the roster it holds (the next cycle).
    claudeTried = false
    reloaded = true
    scriptsDue = true

    if (before !== undefined && hostLoaded) keep(before, got.crew)

    return true
  }

  /**
   * A hand edit changes settings, never who is on the team or which work is open. A member or work item that the
   * office knows and the file no longer holds (a save from an older copy in an editor, a typo that makes an entry
   * unusable) is kept and the boss is told how to let it go: closing its run and its open items on a guess would
   * lose work without a word (found by the correctness review).
   */
  function keep(before: CrewFile, read: CrewFile): void {
    const members = before.members.filter(one => findMember(read, one.name) === undefined)
    const works = before.works.filter(one => !read.works.some(other => other.id === one.id))

    for (const one of read.members) untell(`kept:${one.name}`)
    for (const one of read.works) untell(`kept:${one.id}`)

    if (members.length === 0 && works.length === 0) return

    setCrew({ ...read, members: [...read.members, ...members], works: [...read.works, ...works], nextWork: Math.max(read.nextWork, before.nextWork) })

    for (const one of members) tell(`kept:${one.name}`, `${one.name} is missing from crew.json, or its entry there is not valid: kept. /crew fire ${one.name} lets it go.`)
    for (const one of works) tell(`kept:${one.id}`, `${one.id} is missing from crew.json: kept. /crew close ${one.id} closes it.`)
  }

  async function save(): Promise<void> {
    if (crewDirty && crew !== undefined) {
      await saveCrew(sys, office, crew)
      crewStamp = await stampOfCrew()
      crewDirty = false
    }

    if (dirty) {
      await saveHost(sys, office, host)
      dirty = false
    }

    // The books are on disk: what they booked can go to the log.
    if (unlogged.length > 0) await logSpend()
  }

  function setCrew(next: CrewFile): void {
    crew = next
    crewDirty = true
  }

  // -------------------------------------------------------------------------------------------------------------
  // The cycle (PROTOCOL 5-6, docs/HOST.md)
  // -------------------------------------------------------------------------------------------------------------

  async function cycle(): Promise<void> {
    now = await sys.now()

    // Files. crew.json is re-read when it changed on disk under us: the boss may edit it by hand.
    if (!(await readCrew())) return

    const team = crew

    if (team === undefined) return

    // host.json is read at start, and again by every cycle of an office that does not hold the folder (below).
    if (!hostLoaded) {
      const got = await loadHost(sys, office)

      if (got.state === 'broken') return block(`${got.path} cannot be read`)

      host = got.state === 'ok' ? got.host : newHost()
      hostRead = true
    }

    // One office per folder (PROTOCOL 1). While another office holds it this one is a view: it starts nothing, its
    // tools and actions answer "not ready" (`act`), and the books it shows are the other office's to write, so they
    // are read again each cycle. The cycle that takes over then starts from the files as they are, like a start:
    // with the copy read when this office first looked, everything taken in since would be routed a second time.
    if ((await beat(sys, office, deps.nonce, now)) === 'other') {
      for (const child of children.values()) child.stop('stopped')

      // The runs it ended are the other office's to settle (it finds them in `inflight`), not this one's.
      settlements.length = 0
      // Nor is the log this one's to write: its lines go with the books it gives up. What they were of and the other
      // office's books lack, that office finds in the conversations' totals.
      unlogged = []
      for (const name of Object.keys(runtime.running)) if (!children.has(name)) delete runtime.running[name]
      // Which windows are open is the other office's to know: this one shows the books, and looks at its slow pace.
      runtime.windows = {}

      hostLoaded = false

      return block(OFFICE_ELSEWHERE)
    }

    // The office holds the folder: at its start, and when it takes over from one that went away.
    if (!hostLoaded) {
      hostLoaded = true
      dirty = true
      // A wait that was set before another office held the folder is not in the books: it does not hold a seat back.
      runtime.retryAt = {}
      // Nor is a compaction he asked this office for before another one held the folder: that office ran the seat since.
      runtime.compactAsked = {}
      copiesDue = team.members.some(one => one.worktree !== undefined)
      copiesAsked = false
      // The window lines are taken against the books as they were just read, and the scripts are this office's to write.
      windowSeen = {}
      scriptsDue = true

      // A run that was in flight when the office last stopped was cut off with it.
      for (const [name, ids] of Object.entries(host.inflight)) failed(name, 'the office stopped during its run', ids)

      host.inflight = {}
      // So was a compaction: nothing failed, and it is not tried again.
      host.compacting = []

      if (deps.briefed === true) {
        const id = await deps.sessionId()

        if (!host.briefed.includes(id)) host.briefed = [...host.briefed, id]
      }
    }

    // Before a run is settled into it and before anything is judged by it, the spend record is this month's.
    await turnMonth(now)

    if (reloaded) {
      reloaded = false
      await reconcile(team)
    }

    if (!claudeTried) {
      claude = await resolveClaude(sys, team)
      claudeTried = true
    }

    runtime.halted = claude === undefined ? 'claude not found — set claudePath in crew.json' : undefined

    // The layout of the manager's session became known or changed: a window the boss starts by double click opens in it too.
    if ((deps.fullscreen?.() === true) !== scriptLayout) scriptsDue = true

    if (scriptsDue && claude !== undefined) {
      scriptsDue = false
      scriptLayout = deps.fullscreen?.() === true
      await syncScripts()
      await launcher(team)
    }

    // One at a time, and off the list only once it was applied: a settlement that throws must not take the others
    // with it (their seats would read "working" for good).
    while (settlements.length > 0) {
      const done = settlements[0]

      if (done !== undefined) await settle(done)

      settlements.shift()
    }

    // The members' own windows: which are open (nobody is run in one the boss holds), and what the boss did in them.
    // After the settlements: a run ended before the window's turns, and a conversation's total is booked in order.
    await windowsLook()
    // Before anything is planned: who is at its limit now, by books that hold every run that has ended.
    tellLimits(team)

    // Ingest.
    for (const owner of [...team.members.map(one => one.name), MANAGER, OFFICE]) {
      const scan = await scanOutbox(sys, office, owner, host.ledger.seq[owner] ?? 0, host.sizes)

      for (const [key, size] of Object.entries(scan.sizes)) {
        if (host.sizes[key] !== size) {
          host.sizes = { ...host.sizes, [key]: size }
          dirty = true
        }
      }

      for (const env of scan.envelopes) await take(owner, env, team)
    }

    // Cards: a card file that changed means the directory did.
    for (const entry of await sys.list(join(office, 'cards'))) {
      if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue

      const key = `card:${entry.name}`
      const stamp = entry.size + entry.mtimeMs

      if (host.sizes[key] !== stamp) {
        host.sizes = { ...host.sizes, [key]: stamp }
        host.directory += 1
        dirty = true
      }
    }

    // Mail a seat sent while it was at work leaves when its run or turn has ended. The manager's turns can follow one
    // another without a pause (a prompt the boss queued): what the turn that ended wrote leaves all the same (`freeN`).
    for (const owner of Object.keys(host.outgoing)) {
      const queue = host.outgoing[owner] ?? []
      const busy = owner === MANAGER ? runtime.managerBusy : runtime.running[owner] !== undefined
      const leaving = !busy ? queue : owner === MANAGER ? queue.filter(env => env.n <= freeN) : []

      if (leaving.length === 0) continue

      for (const env of leaving) push(host.pending, env.to, env)

      const staying = queue.filter(env => !leaving.includes(env))
      const rest = { ...host.outgoing }

      if (staying.length === 0) delete rest[owner]
      else rest[owner] = staying

      host.outgoing = rest
      dirty = true
    }

    // A run past its time limit is ended; it settles as a failed run.
    for (const [name, running] of Object.entries(runtime.running)) {
      if (now - running.startedAt > team.policy.runTimeoutMs) children.get(name)?.stop('timeout')
    }

    // Which sessions are open elsewhere matters only while some seat could be started (a tell parked for a seat with
    // no order, or mail for a paused seat, can wait for days: no `claude` process is started every few seconds for it).
    if (claude !== undefined && runtime.halted === undefined && now - liveAt >= 5000 && startable({ now, crew: team, host, runtime }).length > 0) await look(team, claude)

    const launches: Launch[] = []

    try {
      await apply(team, launches)
    } catch (error) {
      // Nothing was started: the seats this cycle marked as running are not. Without this they would read "working"
      // for good, with no process to end and no time limit to hit.
      if (launches.length > 0) {
        const inflight = { ...host.inflight }

        for (const one of launches) {
          delete runtime.running[one.seat]
          delete inflight[one.seat]
          // A compaction the boss asked for has not started either: his request stands for the next look.
          if (one.asked === true) runtime.compactAsked[one.seat] = true
        }

        host.inflight = inflight
        host.compacting = host.compacting.filter(name => !launches.some(one => one.seat === name))
        dirty = true
      }

      throw error
    }

    for (const one of launches) void launch(one)

    if (copiesDue && !copiesAsked) {
      copiesAsked = true
      void checkCopies()
    }
  }

  /** The scheduler's steps applied, and the books saved. What it decided to start is added to `launches`. */
  async function apply(team: CrewFile, launches: Launch[]): Promise<void> {
    // Seats whose run or compaction a cold start holds back in this pass.
    const heldBack = new Set<string>()

    if (runtime.halted === undefined) {
      const steps = plan({ now, crew: team, host, runtime })

      for (const [at, action] of steps.entries()) {
        switch (action.do) {
          case 'drop': {
            const ids = new Set(action.ids)

            host.pending = { ...host.pending, [action.seat]: (host.pending[action.seat] ?? []).filter(env => !ids.has(env.id)) }
            dirty = true
            break
          }

          case 'remind':
            host.ledger = remind(host.ledger, action.ids)
            dirty = true
            break

          case 'tell':
            tell(action.key, action.text)
            break

          case 'synced':
            host.archSynced = host.directory
            host.hiredSinceSync = false
            dirty = true
            break

          case 'compacted':
            // Noted when the compaction starts (PROTOCOL 6 Obligations 3). One that a cold start held back has not
            // started: noted now, it would never run.
            if (heldBack.has(action.seat)) break

            // The boss's own request (design E10) leaves here too: held back, it stays and is planned again.
            delete runtime.compactAsked[action.seat]
            seat(action.seat).compactedFor = seat(action.seat).doneOrder
            dirty = true
            break

          case 'write':
            // The notice that goes with `synced` carries the changed cards themselves (the scheduler has no files).
            await appendOutbox(sys, office, OFFICE, 'o', steps[at + 1]?.do === 'synced' ? { ...action.draft, text: await syncNotice(team) } : action.draft)
            again = wrote = true
            break

          case 'manager':
            // A hand-over the engine refused is tried again after a wait that grows, not on every look.
            if (runtime.managerBusy || runtime.submitting.length > 0 || action.batch.length === 0 || now < handAt) break

            // The books lack what the manager's last turn cost until its reading is booked, and whether mail is
            // handed over is judged by the books: the look that follows the booking hands over (`booked`).
            if (unbooked > 0) {
              handWaits = true
              break
            }

            runtime.submitting = action.batch.map(env => env.id)
            void handOver(action.batch)
            break

          case 'run':
          case 'compact': {
            if (runtime.running[action.seat] !== undefined) break
            // Its copy has not been looked at yet (an office's start), or git is making it again right now: it runs
            // when the look is back, or the copy made. Held back like a cold start's, so a compaction that waits is
            // not noted as done.
            if ((copiesDue || making.has(action.seat)) && findMember(team, action.seat)?.worktree !== undefined) {
              heldBack.add(action.seat)
              break
            }

            // A cold start: the first run goes alone for a moment, the others read what it wrote (see `cold`). A
            // compaction is nobody's first run: it reads no mail and its stream shows no answer to wait for.
            if (cold(team) && (launches.some(one => !one.compact) || Object.values(runtime.running).some(run => !run.compact))) {
              heldBack.add(action.seat)
              wakeAtCap()
              break
            }

            const batch = action.do === 'run' ? action.batch : []
            // The boss asked for this compaction (the mark is still there: `compacted` comes after `compact`).
            const asked = action.do === 'compact' && runtime.compactAsked[action.seat] === true

            runtime.running[action.seat] = { startedAt: now, activity: 'starting', compact: action.do === 'compact', batch: batch.map(env => env.id), ...(asked ? { asked } : {}) }
            answered.delete(action.seat)

            if (action.do === 'run') host.inflight = { ...host.inflight, [action.seat]: batch.map(env => env.id) }
            // In the books like a run's batch: a member's own window reads there that the office is using the seat.
            else host.compacting = [...host.compacting.filter(one => one !== action.seat), action.seat]

            dirty = true
            launches.push({ seat: action.seat, batch, again: action.do === 'run' && action.again, compact: action.do === 'compact', ...(asked ? { asked } : {}) })
            break
          }
        }
      }
    }

    // The state is on disk before anything is spawned: a run that is cut off is known to have been in flight.
    await save()
  }

  /**
   * The books against a roster that was just read from disk. While the office runs, a member or work item that goes
   * missing from the file is kept (`keep`); what is left for here is the office's start (the file was changed while
   * no office ran) and a work item the boss closed in the file. What was open to or from a seat that is not on the
   * team, or in a work item that is closed, is closed as `fire` and `close` do, with the same notices.
   */
  async function reconcile(team: CrewFile): Promise<void> {
    const seats = new Set([...team.members.map(one => one.name), MANAGER, OFFICE])
    const gone = [...new Set(host.ledger.open.flatMap(item => [item.from, item.to]).filter(name => !seats.has(name)))]
    const shut = [...new Set(host.ledger.open.flatMap(item => (item.work === undefined || item.work === ONBOARD || isOpenWork(team, item.work) ? [] : [item.work])))]
    const waiting = host.onboardPending.filter(name => seats.has(name))

    for (const [name, child] of children) if (!seats.has(name)) child.stop('stopped')

    for (const name of gone) {
      // As when a member is fired: whoever waits on it is told, so nobody waits on a seat that is gone.
      try {
        await letGo(name, openTo(host.ledger, name), seats)
      } catch (error) {
        trouble(`the notices about ${name} could not be written`, error)
      }

      const pending = { ...host.pending }

      delete pending[name]
      host.pending = pending
      host.ledger = dropSeat(host.ledger, name)
    }

    for (const id of shut) {
      host.ledger = dropWork(host.ledger, id)
      host.pending = Object.fromEntries(Object.entries(host.pending).map(([key, queue]) => [key, queue.filter(env => env.work !== id)]))
      host.outgoing = Object.fromEntries(Object.entries(host.outgoing).map(([key, queue]) => [key, queue.filter(env => env.work !== id)]))
    }

    if (gone.length === 0 && shut.length === 0 && waiting.length === host.onboardPending.length) return

    sys.log(`crew.json changed: closed what was open for ${[...gone, ...shut].join(', ') || 'nobody'}`)
    host.onboardPending = waiting
    if (gone.length > 0) host.directory += 1
    dirty = true
  }

  /**
   * The text of the notice that tells the manager to bring ARCHITECTURE.md up to date: the cards that changed since
   * it was last told, in full, so it needs no tool call to read them. Which ones changed is kept beside the outbox
   * sizes (`synced:<file>` holds the card's stamp at the last notice).
   */
  async function syncNotice(team: CrewFile): Promise<string> {
    const names = team.members.map(one => one.name).filter(name => host.sizes[`card:${name}.json`] !== host.sizes[`synced:${name}.json`])
    const cards = await loadCards(sys, office, names)
    const sizes = { ...host.sizes }

    for (const name of names) {
      const stamp = host.sizes[`card:${name}.json`]

      if (stamp !== undefined) sizes[`synced:${name}.json`] = stamp
    }

    host.sizes = sizes
    dirty = true

    return syncText(names, cards, office, (await sys.real(join(office, 'ARCHITECTURE.md'))) !== undefined)
  }

  /** One envelope read from an outbox (PROTOCOL 5). */
  async function take(owner: string, env: Envelope, team: CrewFile): Promise<void> {
    const refused = admissible(host.ledger, env, team)

    dirty = true

    if (refused !== undefined) {
      sys.log(`skipped #${env.id} from ${owner}: ${refused}`)
      host.ledger = { ...host.ledger, seq: { ...host.ledger.seq, [owner]: Math.max(host.ledger.seq[owner] ?? 0, env.n) } }

      return
    }

    const scope = scopeOf(env)
    const wasPaused = statsOf(host.ledger, scope).paused

    host.ledger = fold(host.ledger, env, team, owner)
    host.mail = [...host.mail, { id: env.id, ts: env.ts, from: env.from, to: env.to, kind: env.kind, work: env.work ?? '', first: firstLine(env.text, 80) }].slice(-40)

    if (env.kind === 'report' && env.status === 'done' && env.re !== undefined && host.ledger.doneOrders.includes(env.re)) seat(env.from).doneOrder = env.re

    // What follows touches other files (the copy of an order or a report, an attachment's size). The envelope is
    // already in the books, so none of it may stop it from being queued below: a failed write is told and passed.
    try {
      if (env.kind === 'order' && (env.attach?.length ?? 0) > 0) {
        let chars = 0

        for (const rel of env.attach ?? []) chars += (await attachment(rel, env.work, team.policy.maxAttachChars))?.length ?? 0

        // What the frame will really hold: with the worst case an order with two contracts never shares a batch.
        host.sizes = { ...host.sizes, [`att:${env.id}`]: chars }
      }

      if (env.kind === 'order' && env.work !== undefined) await sys.write(paths.order(env.work, env.to, env.id), env.text)
      if (env.kind === 'report' && env.work !== undefined) await sys.write(paths.report(env.work, env.from, env.id), env.text)
    } catch (error) {
      trouble(`the copy of #${env.id} could not be written`, error)
    }

    if (!wasPaused && statsOf(host.ledger, scope).paused) {
      const name = scope.startsWith('day:') ? 'today' : scope

      tell(`pause:${scope}`, `${name}: message budget used up (${budgetOf(team, scope)}) — /crew budget ${name} +20`)
    }

    // Onboarding reports are the office's own business: hiring starts no manager turn by itself.
    if (env.kind === 'report' && env.work === ONBOARD) {
      host.onboardPending = host.onboardPending.filter(name => name !== env.from)

      if (env.status !== 'done') {
        deps.ui.line(`${env.from}: onboarding ${env.status ?? 'ended'} — ${firstLine(env.text, 120)}`)
      }

      return
    }

    // One note about a member's window waits per seat (`takeWindow`). An office that died after it wrote one and before
    // it saved the books writes it again with every turn since: the newer one takes the place of the one before it.
    const about = owner === OFFICE && env.ride === true ? noteOf(env.text)?.seat : undefined

    if (about !== undefined) host.pending = { ...host.pending, [MANAGER]: (host.pending[MANAGER] ?? []).filter(one => one.ride !== true || runtime.submitting.includes(one.id) || noteOf(one.text)?.seat !== about) }

    const atWork = owner === MANAGER ? runtime.managerBusy : owner !== OFFICE && runtime.running[owner] !== undefined
    // A run's last sends are often taken in by the cycle that settles the run: the sender is no longer at work then,
    // but its earlier mail still waits in `outgoing` for the flush further down. What is taken in now goes behind it,
    // or the recipient would read a run's last message first.
    const held = atWork || (host.outgoing[owner]?.length ?? 0) > 0

    push(held ? host.outgoing : host.pending, held ? owner : env.to, env)
  }

  /** Which members' sessions are open in another process (PROTOCOL 6 Member runs). */
  async function look(team: CrewFile, exe: string[]): Promise<void> {
    const live = await liveSessions(sys, exe)

    liveAt = now

    if (live === undefined) {
      runtime.elsewhere = undefined
      liveFails += 1

      // Nobody is started while the check fails (two processes on one session fork its history): say so once.
      if (liveFails === 3) tell('live', 'cannot check which sessions are open (`claude agents` fails): no member is started')

      return
    }

    liveFails = 0
    untell('live')

    const elsewhere = team.members.filter(one => live.includes(one.sessionId) && runtime.running[one.name] === undefined).map(one => one.name)

    for (const name of elsewhere) {
      const waiting = host.pending[name]?.length ?? 0

      if (waiting > 0 && sighted.includes(name)) tell(`elsewhere:${name}`, `${name} is open in a terminal: ${waiting} waiting`)
    }

    for (const key of host.told.filter(one => one.startsWith('elsewhere:'))) {
      if (!elsewhere.includes(key.slice('elsewhere:'.length))) untell(key)
    }

    sighted = elsewhere
    runtime.elsewhere = elsewhere
  }

  // -------------------------------------------------------------------------------------------------------------
  // A member's own window (direct talk): its beat, its lines, its script
  // -------------------------------------------------------------------------------------------------------------

  /** A window that was asked for is no longer waited for: it reported, the boss pressed run, or ten minutes passed. */
  function endOpening(name: string): void {
    delete runtime.opening[name]
    untell(`window:${name}`)
  }

  /**
   * Reads each member's beat into `runtime.windows` (with the windows that were asked for and have yet to report),
   * and takes the lines their windows wrote since the last look. One store read per member and one folder listing; no
   * process. The liveness list (`look`) is another matter and neither touches the other. Never throws.
   */
  async function windowsLook(): Promise<void> {
    try {
      const team = crew

      if (team === undefined) return

      const windows: Runtime['windows'] = {}
      const beats: Record<string, WindowBeat | undefined> = {}

      for (const name of Object.keys(runtime.opening)) if (findMember(team, name) === undefined) endOpening(name)

      for (const { name } of team.members) {
        const asked = runtime.opening[name]

        const beat = await readBeat(sys, office, name)

        beats[name] = beat

        // A fresh beat is an open window whatever conversation it names: one the boss cleared there is his window still.
        if (isOpen(beat, now)) {
          windows[name] = 'open'
          if (asked !== undefined) endOpening(name)
          if (beat !== undefined && beat.sessionId !== '') await follow(name, beat.sessionId)
        } else if (asked !== undefined && now - asked >= OPENING_MAX_MS) {
          endOpening(name)
        } else if (asked !== undefined) {
          windows[name] = 'opening'
          if (now - asked >= OPENING_TOLD_MS && platform !== undefined) tell(`window:${name}`, `${name}: no window reported back. Start it by hand: ${join(paths.openDir, scriptFile(name, platform))}`)
        }
      }

      runtime.windows = windows

      const files = await sys.list(paths.windowDir)

      for (const { name } of team.members) {
        const entry = files.find(one => one.kind === 'file' && one.name === basename(paths.windowFile(name)))
        const stamp = entry === undefined ? '' : `${entry.size}:${entry.mtimeMs}`

        if (entry === undefined || windowSeen[name] === stamp) continue

        const lines = await readWindow(sys, office, name)

        // There and not readable: not an empty file. The next look reads it again.
        if (lines === undefined) continue

        windowSeen[name] = stamp
        await takeWindow(name, lines.filter(line => line.n > (host.windows[name] ?? 0)), windows[name] === undefined ? beats[name] : undefined)
      }
    } catch (error) {
      warn('the members’ windows could not be looked at', error)
    }
  }

  /**
   * The boss typed `/clear` in a member's own window (design E20): that session keeps the member's role under a new
   * conversation id, and its beat carries it. The seat takes that id as `clear` gives one. Not while a run of the
   * seat is still to be settled into the old conversation's figures, and never an id another seat holds. What the
   * new conversation has cost so far is not known here (a turn may have ended there already), so the books keep no
   * total of it: its first line's total is the one they go on from. Never throws.
   */
  async function follow(name: string, sessionId: string): Promise<void> {
    try {
      const team = crew
      const member = team === undefined ? undefined : findMember(team, name)

      if (team === undefined || member === undefined || member.sessionId === sessionId) return
      // Only an id of the shape the engine gives a conversation: the seat is started under it, and the roster keeps it.
      if (!SESSION_ID.test(sessionId)) return
      if (sessionId === team.manager.sessionId || team.members.some(one => one.sessionId === sessionId)) return
      if (runtime.running[name] !== undefined || host.inflight[name] !== undefined || settlements.some(one => one.seat === name)) return

      await reseat(team, member, sessionId, true)
      say(`${name}: cleared in its window`)
    } catch (error) {
      warn(`the clear in ${name}’s window could not be followed`, error)
    }
  }

  /**
   * The turns the boss had with a member in its own window, in order: the cursor moves, the spend is booked (a line of
   * another month goes to that month's log alone), the conversation's figures are kept, and the conversation is known
   * to exist. Turns that changed files make one note for the manager, which waits for its next turn (`ride`).
   *
   * `closed`: the beat of a window that is not open now (it said that it left, or its beat grew old). A `/clear`
   * typed there while no office looked (the manager's terminal was closed, or the window was closed again inside one
   * look) is followed here: when the window's last line is of a conversation that is not the member's and the beat
   * it left names that same conversation, the seat takes it, with that line's figures. Else the member's next run
   * would resume the conversation he cleared, which holds nothing of what he did afterwards. Both have to say so: a
   * line alone may be one of a conversation the seat has left since (`clear` takes the window's lines first, so that
   * none is found later), a beat alone says nothing of a turn.
   */
  async function takeWindow(name: string, lines: WindowLine[], closed?: WindowBeat): Promise<void> {
    const member = crew === undefined ? undefined : findMember(crew, name)

    if (member === undefined || lines.length === 0) return

    let stats = seat(name)
    let turns = 0
    let last: WindowLine | undefined
    let talked = false

    for (const line of lines) {
      // A conversation the boss started in the window with `/clear` is another one: its total is not this seat's
      // kept one, and only what the turn itself cost is booked.
      const own = line.sessionId === member.sessionId

      host.windows = { ...host.windows, [name]: line.n }
      book(name, 'window', { at: line.ts, usd: line.usd, ...(own && line.total > 0 ? { total: line.total } : {}), model: line.model, tokensIn: line.in, tokensOut: line.out, count: true })

      // The figures of the seat's own conversation only: a line of the one before a `/clear` typed there says
      // nothing of the one the row shows.
      if (own && line.context > 0) stats.contextTokens = line.context
      if (own && line.window > 0) stats.contextWindow = line.window
      if (own) talked = true

      if (line.changed) {
        turns += 1
        last = line
      }
    }

    dirty = true

    const newest = lines[lines.length - 1]

    if (newest !== undefined && closed !== undefined && newest.sessionId !== member.sessionId && closed.sessionId === newest.sessionId) {
      await follow(name, newest.sessionId)

      // Followed (not an id of another seat's, no run to settle): the books go on from that line's own figures.
      if (crew !== undefined && findMember(crew, name)?.sessionId === newest.sessionId) {
        stats = seat(name)
        if (newest.context > 0) stats.contextTokens = newest.context
        if (newest.window > 0) stats.contextWindow = newest.window
        if (newest.total > 0) stats.sessionUsd = newest.total
        setCrew({ ...crew, members: crew.members.map(one => (one.name === name ? { ...one, started: true } : one)) })
        dirty = true
      }
    } else if (talked && !member.started && crew !== undefined) {
      // A turn ended there, so the conversation exists: its next run resumes it.
      setCrew({ ...crew, members: crew.members.map(one => (one.name === name ? { ...one, started: true } : one)) })
    }

    if (last === undefined) return

    try {
      // One note per seat waits: a newer one takes the place of one that has not been handed over, with its turns.
      const waiting = (host.pending[MANAGER] ?? []).filter(env => env.ride === true && !runtime.submitting.includes(env.id) && noteOf(env.text)?.seat === name)
      const before = waiting.reduce((sum, env) => sum + (noteOf(env.text)?.turns ?? 0), 0)

      await appendOutbox(sys, office, OFFICE, 'o', { from: OFFICE, to: MANAGER, kind: 'notice', ride: true, text: noteText(name, before + turns, last) })

      if (waiting.length > 0) host.pending = { ...host.pending, [MANAGER]: (host.pending[MANAGER] ?? []).filter(env => !waiting.includes(env)) }
    } catch (error) {
      warn(`the note about ${name}’s window could not be written`, error)
    }
  }

  /**
   * A member's window script as it should be now: where it lives and its text. `error` when there can be none (the
   * machine cannot be told, `claude` is not found, or a value cannot be written into a `.cmd` file).
   */
  async function scriptOf(team: CrewFile, member: Member): Promise<{ path: string; text: string; platform: Platform } | { error: string }> {
    platform ??= await platformOf(sys)

    if (platform === undefined) return { error: 'cannot tell which kind of machine this is (`uname` fails)' }
    if (claude === undefined) return { error: 'claude not found — set claudePath in crew.json' }

    const fullscreen = deps.fullscreen?.() === true
    const { argv, env } = windowArgv({ claude, crew: team, member, pluginRoot, office, ...(fullscreen ? { settings: paths.openSettings } : {}) })
    const made = scriptText(platform, { root: member.root, argv, env, sessionId: member.sessionId })

    return 'error' in made ? made : { path: join(paths.openDir, scriptFile(member.name, platform)), text: made.text, platform }
  }

  /**
   * Writes a member's window script when its text is not the one on disk (and the settings file a fullscreen window
   * is started with). The boss can start the script by double click at any time, so it is kept right: written at
   * hire, at a changed setting, at the office's start, and before the office starts it itself.
   */
  async function syncScript(team: CrewFile, member: Member): Promise<{ path: string; platform: Platform } | { error: string }> {
    const script = await scriptOf(team, member)

    if ('error' in script) return script

    const settings = '{"tui":"fullscreen"}\n'

    if (deps.fullscreen?.() === true && (await sys.read(paths.openSettings)) !== settings) await sys.write(paths.openSettings, settings)

    await writeScript(sys, script.path, script.text, script.platform)

    return { path: script.path, platform: script.platform }
  }

  /**
   * The office's launcher (design E23), kept right like the members' scripts: at the office's start, when crew.json
   * was read again, and when the manager's conversation changed. An office without a `manager` folder has none: it
   * costs one look at the disk, and the kind of machine is not asked for it. Never throws.
   */
  async function launcher(team: CrewFile): Promise<void> {
    try {
      if (claude === undefined || (await sys.real(join(office, 'manager')))?.kind !== 'dir') return

      platform ??= await platformOf(sys)

      if (platform === undefined) return sys.log('no launcher: cannot tell which kind of machine this is (`uname` fails)')

      const done = await syncLauncher(sys, { office, product: team.product, sessionId: team.manager.sessionId, claude, platform, ...(installed ? {} : { plugin: pluginRoot }) })

      if (done !== undefined && 'error' in done) sys.log(`no launcher: ${done.error}`)
    } catch (error) {
      warn('the launcher could not be written', error)
    }
  }

  /** Every member's script, or the one named. Never throws: a script that cannot be written is said and passed. */
  async function syncScripts(only?: string): Promise<void> {
    for (const member of crew?.members ?? []) {
      if (crew === undefined || (only !== undefined && member.name !== only)) continue

      try {
        const done = await syncScript(crew, member)

        if ('error' in done) sys.log(`no window script for ${member.name}: ${done.error}`)
      } catch (error) {
        warn(`the window script of ${member.name} could not be written`, error)
      }
    }
  }

  /**
   * Starts the terminal with a member's window. Outside the mutex and waited for by nobody: the answer comes from the
   * window itself (its beat). The time limit only tells a start that could not be made.
   */
  async function startTerminal(name: string, argv: string[], script: string): Promise<void> {
    let started = false

    try {
      const before = await sys.now()
      const ran = await sys.exec(argv, { cwd: paths.openDir, timeoutMs: TERMINAL_MS })

      // A call the time limit ended is a terminal that did not come back by itself (Windows: `start` hands the
      // call's pipes on to the window), not one that did not start: the window's beat says whether it came, and the
      // line after 60 s says when it did not.
      started = terminalStarted(ran.code, (await sys.now()) - before, TERMINAL_MS)

      if (!started) sys.log(`no terminal for ${name} (${argv[0] ?? ''}): ${oneLine(ran.stderr, 200) || `exit ${ran.code}`}`)
    } catch (error) {
      sys.log(`no terminal for ${name}: ${String(error)}`)
    }

    if (started) return

    await serial(async () => {
      // The window reported all the same (a terminal program that does not come back by itself), or the wait ended.
      if (runtime.opening[name] === undefined) return

      endOpening(name)

      if (runtime.windows[name] === 'opening') delete runtime.windows[name]

      // A transcript line: a toast and the pane clip, and the path has to be whole.
      deps.ui.line(`${name}: no terminal could be started. Start it by hand: ${script}`)
    }).catch(() => undefined)
    deps.ui.changed()
  }

  /** `/crew talk <name>` and the pane's `open`. */
  function open(name: string): Promise<string> {
    let start: { argv: string[]; script: string } | undefined

    return act(async team => {
      const member = findMember(team, name)

      if (member === undefined) return `no member ${name}`
      // A run, or one that ended and is not in the books yet: two writers on one conversation fork its history.
      if (runtime.running[name] !== undefined || host.inflight[name] !== undefined || settlements.some(one => one.seat === name)) return `${name} is working: wait, or stop it`

      // At its spend limit a turn in its window would be cut at its first step: raising the limit is the first move.
      if (atLimit(team, host, name)) return limitRefusal(team, name)

      const at = await sys.now()

      if (isOpen(await readBeat(sys, office, name), at)) return `${name}: its window is open`
      if (runtime.opening[name] !== undefined && at - runtime.opening[name] < OPENING_MAX_MS) return `${name}: its window is opening`

      const script = await syncScript(team, member)

      if ('error' in script) return `${name}: no window script: ${script.error}`

      const argv = terminalArgv({ platform: script.platform, name, dir: paths.openDir, script: script.path, custom: team.terminal ?? null })

      // No terminal can be started from here (Linux under Windows): the script's path is the answer.
      if (argv === undefined) return script.path

      untell(`window:${name}`)
      runtime.opening[name] = at
      runtime.windows = { ...runtime.windows, [name]: 'opening' }
      start = { argv, script: script.path }

      return `${name}: opening its window`
    }).then(answer => {
      if (start !== undefined) void startTerminal(name, start.argv, start.script)

      return answer
    })
  }

  // -------------------------------------------------------------------------------------------------------------
  // Frames
  // -------------------------------------------------------------------------------------------------------------

  /**
   * An attached file's text. Validation already keeps `attach` under `work/<W>/` as written; here the file's real place
   * is checked too and the text is read from that real path, so a link planted in a work folder cannot pull a file from
   * elsewhere into a member's prompt. (The engine has no no-follow read: a link swapped into the real path itself
   * between the check and the read is not caught. It takes write access to the office, which members do not have.)
   */
  async function attachment(rel: string, work: string | undefined, max: number): Promise<string | undefined> {
    if (work === undefined || max <= 0) return undefined

    const home = (await sys.real(office))?.path ?? office
    const real = await sys.real(join(office, rel))

    if (real === undefined || real.kind !== 'file' || !isUnder(join(home, 'work', work), real.path)) return undefined

    const body = await sys.read(real.path)

    return body === undefined ? undefined : clip(body, max)
  }

  async function frameCtx(name: string, batch: Envelope[], team: CrewFile, flags: { again: boolean; cut?: boolean; lost?: { orders: Envelope[] } }): Promise<FrameCtx> {
    const all = [...batch, ...(flags.lost?.orders ?? [])]
    // PROTOCOL 6 Failures: a conversation that starts again has lost the directory with everything else.
    // A new hire reading its own repo has no use for a list of colleagues who have no cards yet: the directory comes
    // with its first real mail.
    const onboarding = batch.length > 0 && batch.every(env => env.kind === 'order' && env.work === ONBOARD)
    const directory = name !== MANAGER && !onboarding && (flags.lost !== undefined || seat(name).directorySeen !== host.directory)
    const wanted = directory || name === MANAGER ? team.members.map(one => one.name) : [...new Set(all.flatMap(env => env.with ?? []))]
    const cards = await loadCards(sys, office, wanted)
    const files: Record<string, string | undefined> = {}

    for (const env of all) {
      for (const rel of env.attach ?? []) files[rel] ??= await attachment(rel, env.work, team.policy.maxAttachChars)
    }

    return { seat: name, crew: team, ledger: host.ledger, cards, files, directory, again: flags.again, ...(flags.cut === true ? { cut: true } : {}), ...(flags.lost === undefined ? {} : { lost: flags.lost }) }
  }

  /**
   * The member's open orders as envelopes (a conversation was lost, PROTOCOL 6 Failures; or the boss cleared it,
   * design E12): their texts read back from the office's copies, their attachments and cards from the order as the
   * manager wrote it (its outbox of that day). Behind them the asks the seat had read and not answered, each as its
   * asker wrote it: the new conversation has never seen the text of an id it would be nudged about.
   */
  async function openOrders(name: string): Promise<Envelope[]> {
    const orders: Envelope[] = []
    const asks: Envelope[] = []

    for (const item of openTo(host.ledger, name)) {
      if (item.kind !== 'order' || item.work === undefined || item.work === ONBOARD) continue

      const body = await sys.read(paths.order(item.work, name, item.id))
      const written = (await readOutbox(sys, office, MANAGER, [utcDay(item.ts)])).find(env => env.id === item.id && env.kind === 'order')

      orders.push({
        id: item.id,
        n: written?.n ?? 0,
        ts: item.ts,
        from: item.from,
        to: name,
        kind: 'order',
        work: item.work,
        text: body ?? written?.text ?? item.first,
        ...(written?.attach === undefined ? {} : { attach: written.attach }),
        ...(written?.with === undefined ? {} : { with: written.with }),
      })
    }

    for (const item of openTo(host.ledger, name)) {
      if (item.kind !== 'ask' || item.deliveredAt === undefined) continue

      const written = (await readOutbox(sys, office, item.from, [utcDay(item.ts)])).find(env => env.id === item.id && env.kind === 'ask')

      asks.push({ id: item.id, n: written?.n ?? 0, ts: item.ts, from: item.from, to: name, kind: 'ask', ...(item.work === undefined ? {} : { work: item.work }), text: written?.text ?? item.first })
    }

    return [...orders, ...asks]
  }

  // -------------------------------------------------------------------------------------------------------------
  // Runs
  // -------------------------------------------------------------------------------------------------------------

  async function launch(one: Launch): Promise<void> {
    let end: RunEnd
    let directory: number | undefined
    let elsewhere = false

    try {
      const team = crew
      const member = team === undefined ? undefined : findMember(team, one.seat)

      if (team === undefined || member === undefined || claude === undefined) throw new Error('cannot start: the seat or claude is gone')

      // Right before the spawn: two processes on one session id fork its history.
      const live = await liveSessions(sys, claude)

      if (live === undefined || live.includes(member.sessionId)) {
        elsewhere = true
        throw new Error('open elsewhere')
      }

      const stats = seat(one.seat)
      const fresh = !member.started || stats.fresh === true
      let input = stdinLine(COMPACT_PROMPT)

      if (!one.compact) {
        // A conversation that starts again after its transcript was lost, or the first run after the boss cleared the
        // seat: neither has been told what is open to it.
        const lost = (member.started && stats.fresh === true) || stats.cleared === true ? { orders: await openOrders(one.seat) } : undefined
        // The roster and the cards as this frame shows them. A card that changes while the member runs is news to it
        // afterwards: what it has seen is the directory of now, not the one of the moment its run is settled.
        const shown = host.directory
        // Its last run was stopped at the spend limit with this mail in it (the rule `again` follows for a failed run).
        const cut = stats.cut === 'limit' && one.batch.some(env => (stats.lastBatch ?? []).includes(env.id))
        const ctx = await frameCtx(one.seat, one.batch, team, { again: one.again, ...(cut ? { cut } : {}), ...(lost === undefined ? {} : { lost }) })

        directory = ctx.directory ? shown : undefined
        input = stdinLine(renderBatch(one.batch, ctx))
      }

      const { argv, env } = launchArgv({ claude, crew: team, member, pluginRoot, office, fresh })

      // Another office took the folder while this run was being prepared (PROTOCOL 1): the run is that office's to start.
      if (!hostLoaded) throw new Error('stopped')

      sys.log(`run ${one.seat} ${argv.join(' ')}`)

      const handle = startRun(sys, {
        argv,
        env,
        cwd: member.root,
        input,
        pluginName: PLUGIN,
        onActivity: line => {
          const running = runtime.running[one.seat]

          if (running !== undefined) {
            running.activity = line
            deps.ui.changed()
          }
        },
        onAnswer: () => {
          // What this run's first request wrote can be read now: the runs a cold start held back may go (see `cold`).
          answered.add(one.seat)
          kick()
        },
        onToolResult: () => {
          // A tool result may be a send: look at the outboxes, at most once a second.
          if (toolKick) return

          toolKick = true
          // A wait the engine cancels (a hot reload) ends here: this office is being replaced.
          void sys.sleep(1000).then(
            () => {
              toolKick = false
              kick()
            },
            () => undefined,
          )
        },
      })

      children.set(one.seat, handle)
      end = await handle.done
    } catch (error) {
      end = failedEnd(error instanceof Error ? error.message : String(error))
    }

    children.delete(one.seat)
    settlements.push({ seat: one.seat, batch: one.batch, end, compact: one.compact, directory, elsewhere, ...(one.asked === true ? { asked: true } : {}) })
    kick()
  }

  /**
   * Nothing a member's first request could be read from is in the provider's cache: no run of the team ended within
   * the last 55 minutes (the cache lives an hour), and no run in progress has got an answer yet. Members started in
   * the same instant each write the same 5,900 tokens (measured: three members, 80 to 260 ms apart, none read a byte
   * of the others'); when one goes first, the rest read them at a twentieth of the price. The wait is the time to its
   * first answer, about two seconds, and never more than ten.
   */
  function cold(team: CrewFile): boolean {
    const warm = team.members.some(one => {
      const at = host.seats[one.name]?.lastRunAt ?? 0

      return at > 0 && now - at < WARM_MS
    })

    return !warm && Object.entries(runtime.running).every(([name, run]) => run.compact || (!answered.has(name) && now - run.startedAt < STAGGER_MS))
  }

  /**
   * One look at the moment the hold of a cold start runs out. The timer alone may be in the middle of a 15 s sleep
   * (the office was idle), and a first run that gets no answer raises no event: without this the others started at
   * the timer's next look, up to 15 s later.
   */
  function wakeAtCap(): void {
    if (capWake) return

    const first = Math.min(...Object.values(runtime.running).filter(run => !run.compact).map(run => run.startedAt), now)

    capWake = true
    // A wait the engine cancels (a hot reload) ends here: this office is being replaced.
    // Rung a moment early, the next pass holds again and sets it anew for what is left.
    void sys.sleep(Math.max(0, first + STAGGER_MS - now)).then(
      () => {
        capWake = false
        kick()
      },
      () => {
        capWake = false
      },
    )
  }

  /**
   * Ends what these seats' runs left running (a server started for a colleague's check). A seat with a run in
   * progress is the caller's to leave out. Never rejects.
   */
  async function sweep(sessionIds: string[]): Promise<void> {
    try {
      const ended = await endLeftovers(sys, sessionIds)

      if (ended > 0) sys.log(`ended ${ended} process(es) members left running`)
    } catch (error) {
      sys.log(`could not end leftover processes: ${String(error)}`)
    }
  }

  function failed(name: string, error: string, batch: string[]): void {
    const stats = seat(name)

    stats.attempts += 1
    stats.lastError = error
    // What that run carried goes again; mail that comes later is not "sent again".
    stats.lastBatch = batch
    runtime.retryAt[name] = now + retryDelay(stats.attempts, (crew as CrewFile).policy)
    dirty = true

    if (stats.attempts === 3) tell(`fail:${name}`, `${name} failed 3 times: ${error}`)

    // A run that fails after the model has worked costs tokens each time. Six in a row (about an hour and a half)
    // and the seat waits for the boss instead of trying every 30 minutes for as long as the terminal is open.
    if (stats.attempts >= MAX_ATTEMPTS && stats.hold === undefined) {
      stats.hold = error
      tell(`hold:${name}`, `${name} cannot run: ${error}`)
    }
  }

  /** What a run that ended changes (docs/HOST.md Settlement). */
  async function settle(done: Settlement): Promise<void> {
    const team = crew

    if (team === undefined) return

    const stats = seat(done.seat)
    const end = done.end
    const inflight = { ...host.inflight }
    // The batch was the run's prompt: the member's model read it when the run started (PROTOCOL 6 Obligations 1 asks
    // whether an ask of its own was sent after an item was delivered).
    const readAt = runtime.running[done.seat]?.startedAt ?? now

    // Asked for while it ran: noted on the settlement, which outlives the running entry when it is applied again.
    if (runtime.running[done.seat]?.asked === true) done.asked = true

    delete runtime.running[done.seat]
    delete inflight[done.seat]
    host.inflight = inflight
    host.compacting = host.compacting.filter(name => name !== done.seat)
    dirty = true

    if (done.elsewhere) {
      runtime.elsewhere = runtime.elsewhere === undefined ? undefined : [...new Set([...runtime.elsewhere, done.seat])]
      liveAt = now

      if (done.asked === true) say(`${done.seat}: not compacted: ${oneLine(end.error ?? 'open elsewhere', 120)}`)

      return
    }

    // PROTOCOL 10 Spend. What the run spent is booked whatever became of it: a failed run that reported a cost was
    // paid for too. A compaction is a run with a price of its own (one summarising call per finished order); it has
    // no batch, so its seat alone is charged. A mail run's cost is split evenly over the works of its batch. Booked
    // once: a settlement that throws further down is applied again, and must not add its cost a second time.
    if (done.booked !== true) {
      done.booked = true

      // A conversation this run started anew (its transcript was lost) counts from nothing. Only here, where the
      // run shows that it did start: by its result, or by the init of a run that was cut off later (the CLI took
      // `--session-id`, so the new conversation is there, and what the run spent in it is found by the next total).
      // A start that is refused prints nothing: a transcript that could not be read for a moment is the old
      // conversation still, and its whole history would be booked as unseen.
      if (stats.fresh === true && (end.sessionUsd > 0 || end.model !== '')) stats.sessionUsd = 0

      book(done.seat, done.compact ? 'compact' : 'run', {
        at: now,
        usd: end.costUsd,
        ...(end.sessionUsd > 0 ? { total: end.sessionUsd } : {}),
        works: done.compact ? [] : [...new Set(done.batch.map(env => env.work).filter((work): work is string => work !== undefined))],
        model: end.model,
        tokensIn: end.tokensIn,
        tokensOut: end.tokensOut,
        count: end.ok,
      })
    }

    // The window is the model's, whatever became of the run. A result that names none leaves the one that is known.
    if (end.contextWindow > 0) stats.contextWindow = end.contextWindow

    if (!done.compact) await costless(team, done.seat, readAt)

    if (done.compact) {
      if (end.ok) {
        // The engine's count of what a compaction kept (`post_tokens`) is of the messages alone: the system prompt and
        // the tools are not in it (measured, five compactions of members: 1,568 to 6,821 counted where the next
        // request weighed 11,982 to 21,592). What the conversation weighed at its first request is added, so the row
        // does not read 1% for a conversation that is at 5%; never more than it weighed before the compaction. A
        // seat the books have no first request of (cleared, or compacted, and not run since) keeps the engine's count.
        const kept = end.compacted === undefined ? undefined : end.compacted.post + stats.baseline

        if (kept !== undefined && end.compacted !== undefined) stats.contextTokens = end.compacted.pre > 0 ? Math.min(end.compacted.pre, kept) : kept
        else if (end.contextTokens > 0) stats.contextTokens = end.contextTokens
        // The engine's own count of what it kept leaves out what it puts back afterwards (the files last read): the
        // next run's first request says what the conversation really weighs, and growth is measured from there.
        stats.baseline = 0
      } else {
        sys.log(`compaction of ${done.seat} failed: ${end.error ?? 'no result'}`)
      }

      // The boss asked for this one himself: he is told how it ended (design E10). Last, and nothing above throws
      // after it: a settlement that is applied again does not say it twice.
      if (done.asked === true) {
        const percent = percentOf(team, done.seat)

        say(end.ok ? `${done.seat}: compacted${percent === null ? '' : `, ${percent}%`}` : `${done.seat}: not compacted: ${oneLine(end.error ?? 'no result', 120)}`)
      }

      return
    }

    if (end.ok) {
      const ids = new Set(done.batch.map(env => env.id))
      const member = findMember(team, done.seat)
      // The mod ended this run between two steps: the seat's spend limit was reached, and its last words are the
      // office's. Only for a seat that has a limit: a model that repeats the line it finds in its own conversation
      // has finished a run like any other.
      const limit = limitOf(team, done.seat)
      const cut = limit !== null && end.text.trim() === LIMIT_CUT

      if (cut) {
        // The work is not finished: the batch stays and goes again, read once already (as after a failed run).
        host.ledger = handed(host.ledger, done.batch, done.seat, readAt)
        stats.cut = 'limit'
        stats.lastBatch = [...ids]

        // Cut means stopped, whatever the arithmetic says (and whoever wrote the text): a seat the books still
        // found below its limit would be started again at once, and cut again. Not when the boss set the limit
        // after this run began: the cut was by the one before it.
        if ((limitSetAt[done.seat] ?? -1) <= readAt && (host.spend.seats[done.seat] ?? 0) < limit) host.spend = { ...host.spend, seats: { ...host.spend.seats, [done.seat]: limit } }
      } else {
        host.pending = { ...host.pending, [done.seat]: (host.pending[done.seat] ?? []).filter(env => !ids.has(env.id)) }
        host.ledger = deliver(host.ledger, done.batch, done.seat, readAt)
        delete stats.cut
        delete stats.lastBatch
      }

      stats.runs += 1
      stats.lastRunAt = now
      stats.attempts = 0
      stats.fresh = false
      // The new conversation has read what is open to it: only here, where the run that told it succeeded.
      delete stats.cleared
      delete stats.lastError
      delete stats.hold
      delete runtime.retryAt[done.seat]
      flips[done.seat] = 0

      if (end.contextTokens > 0) stats.contextTokens = end.contextTokens
      if (stats.baseline === 0 && end.firstContext > 0) stats.baseline = end.firstContext
      if (done.directory !== undefined) stats.directorySeen = done.directory
      if (member !== undefined && !member.started) setCrew({ ...team, members: team.members.map(one => (one.name === done.seat ? { ...one, started: true } : one)) })

      if (end.denials.length > 0) deps.ui.line(`${done.seat}: denied — ${end.denials.join(', ')}`)

      untell(`hold:${done.seat}`)
      untell(`fail:${done.seat}`)

      return
    }

    // The batch goes again, but the member may have read it and written mail before the run failed.
    host.ledger = handed(host.ledger, done.batch, done.seat, readAt)

    // The boss ended it himself (halt): the seat is already paused and nothing failed.
    if (end.error === 'stopped') return

    // One line: the tail of a child's stderr can span several.
    const error = oneLine(end.error ?? 'failed', 200)
    const move = failureMove(end)
    const flipped = (flips[done.seat] ?? 0) + 1

    if ((move === 'fresh' || move === 'resume') && flipped <= 3) {
      flips[done.seat] = flipped

      if (move === 'fresh') {
        stats.fresh = true

        // A compaction the boss asked for while this run was on its way has nothing left to compact.
        if (runtime.compactAsked[done.seat] === true) {
          delete runtime.compactAsked[done.seat]
          say(`${done.seat}: not compacted: ${oneLine(error, 120)}`)
        }
      } else {
        // "already in use": the conversation is there. A seat still marked for a new start (its conversation was
        // lost, and the run that started it again was cut off) would otherwise be started with --session-id for good.
        stats.fresh = false
        setCrew({ ...team, members: team.members.map(one => (one.name === done.seat ? { ...one, started: true } : one)) })
      }

      return
    }

    if (move === 'hold') {
      const waiting = openTo(host.ledger, done.seat).map(item => `#${item.id} ${item.kind} from ${item.from}`)

      stats.hold = error
      tell(`hold:${done.seat}`, `${done.seat} cannot run: ${error}`)

      try {
        await appendOutbox(sys, office, OFFICE, 'o', {
          from: OFFICE,
          to: MANAGER,
          kind: 'notice',
          urgent: true,
          text: `${done.seat} cannot run: ${error}.${waiting.length === 0 ? '' : ` Waiting on it: ${waiting.join(', ')}.`}`,
        })
        again = wrote = true
      } catch (failure) {
        trouble(`the notice about ${done.seat} could not be written`, failure)
      }

      return
    }

    failed(done.seat, error, done.batch.map(env => env.id))
  }

  /** Hands the manager's batch to its model. Outside the cycle; its result is applied under the mutex. */
  async function handOver(batch: Envelope[]): Promise<void> {
    let entered = true

    try {
      const team = crew

      if (team === undefined) throw new Error('no crew')

      await deps.submit(renderBatch(batch, await frameCtx(MANAGER, batch, team, { again: false })))
      handFails = 0
      handAt = 0
      untell('handover')
    } catch (error) {
      entered = false
      handFails += 1
      // The whole queue of the manager is behind one prompt: 30 s, 5 min, then every 30 min, and the boss is told.
      handAt = (await sys.now()) + retryDelay(handFails, (crew as CrewFile).policy)
      sys.log(`manager delivery failed: ${String(error)}`)

      if (handFails === 3) tell('handover', `mail for the manager cannot be handed over: ${oneLine(error instanceof Error ? error.message : String(error), 120)}`)
    }

    await serial(async () => {
      runtime.submitting = []

      // Another office took the folder while the prompt was on its way: the books are not this one's to write.
      if (!entered || !hostLoaded) return

      const ids = new Set(batch.map(env => env.id))

      host.pending = { ...host.pending, [MANAGER]: (host.pending[MANAGER] ?? []).filter(env => !ids.has(env.id)) }
      host.ledger = deliver(host.ledger, batch, MANAGER, await sys.now())
      dirty = true
      await save()
    })
    deps.ui.changed()
    release()

    // A failed hand-over is tried again by the timer, not at once.
    if (entered) kick()
  }

  // -------------------------------------------------------------------------------------------------------------
  // The manager model's tools
  // -------------------------------------------------------------------------------------------------------------

  function send(input: Record<string, unknown>): Promise<string> {
    return act(async team => {
      const at = await sys.now()
      const today = utcDay(at)
      const recent = await readOutbox(sys, office, MANAGER, [dayBefore(today), today])
      const verdict = validate(draftOf(MANAGER, input), { from: MANAGER, crew: team, ledger: host.ledger, recent, now: at, bossTurn: runtime.turnOrigin === 'boss' })

      if (!verdict.ok) return NOT_SENT + verdict.reason

      try {
        const sent = await appendOutbox(sys, office, MANAGER, 'm', verdict.draft)

        lastN = Math.max(lastN, sent.n)

        return receipt(sent)
      } catch (error) {
        return NOT_SENT + (error instanceof Error ? error.message : String(error))
      }
    }, NOT_SENT)
  }

  function card(input: Record<string, unknown>): Promise<string> {
    return act(async team => {
      const of = text(input.of)
      const names = team.members.map(one => one.name)

      if (of === undefined) return directoryText(team, await loadCards(sys, office, names))
      if (!names.includes(of)) return `no member ${of}`

      const found = (await loadCards(sys, office, [of]))[of]

      return found === undefined ? `${of} has no card yet` : renderCard(found)
    })
  }

  async function shut(team: CrewFile, id: string): Promise<string> {
    const closed = closeWork(team, id, await sys.now())

    if ('error' in closed) return closed.error

    setCrew(closed)
    host.ledger = dropWork(host.ledger, id)
    host.pending = Object.fromEntries(Object.entries(host.pending).map(([key, queue]) => [key, queue.filter(env => env.work !== id)]))
    host.outgoing = Object.fromEntries(Object.entries(host.outgoing).map(([key, queue]) => [key, queue.filter(env => env.work !== id)]))
    dirty = true
    await save()

    // A member may keep something running for a colleague's check while the work goes on. When the work is closed,
    // whatever a seat with no order left and no run in progress still has running is ended.
    const idle = closed.members.filter(one => runtime.running[one.name] === undefined && !openTo(host.ledger, one.name).some(item => item.kind === 'order' && item.work !== ONBOARD))

    void sweep(idle.map(one => one.sessionId))

    return `${id} closed`
  }

  function work(input: Record<string, unknown>): Promise<string> {
    return act(async team => {
      const action = text(input.action) ?? 'list'

      if (action === 'open') {
        const title = text(input.title)

        // A work item is how the boss's wish becomes orders: mail must not be able to start one (PROTOCOL 3).
        if (runtime.turnOrigin !== 'boss') return 'Work items are opened only in a turn the boss started. Tell him what you would open.'
        if (title === undefined) return 'Give the work item a title.'

        const opened = openWork(team, clip(title, 80), await sys.now())

        setCrew(opened.crew)
        await save()

        return `${opened.work.id} opened. Write PLAN.md and contracts/<provider>.md in ${paths.workDir(opened.work.id)}, then send kind=order to each member (attach the contract files; name counterparties in with).`
      }

      if (action === 'close') {
        const id = text(input.work)

        return id === undefined ? 'Name the work item to close.' : shut(team, id)
      }

      const rows = buildView({ now, crew: team, host, runtime }, office).works.filter(row => row.open)

      return rows.length === 0 ? 'No open work.' : rows.map(row => `${row.id} ${row.title} — ${row.reported}/${row.orders} reported, ${row.messages}/${row.budget} messages`).join('\n')
    })
  }

  // -------------------------------------------------------------------------------------------------------------
  // The boss's actions
  // -------------------------------------------------------------------------------------------------------------

  /**
   * An action of the boss whose slow part runs outside the mutex (git, a copy). Like `act` it never rejects: what
   * went wrong is the answer.
   */
  function unlocked(fn: () => Promise<string>): Promise<string> {
    return fn().catch(error => `failed: ${error instanceof Error ? error.message : String(error)}`)
  }

  /** What no member can own: the crew tool itself and Claude's own folder; and a repo lies inside the home folder, never around it. */
  function keptOut(): { protect: string[]; home?: string } {
    return { protect: [pluginRoot, ...(sys.home === undefined ? [] : [join(sys.home, '.claude')])], ...(sys.home === undefined ? {} : { home: sys.home }) }
  }

  /** The books of a hire, under the mutex: the roster, the registry, the seat, and the order that onboards it. */
  async function seated(made: { crew: CrewFile; member: Member }, tail = ''): Promise<string> {
    const name = made.member.name
    const settings = effective(made.crew, made.member)

    setCrew(made.crew)
    await registerSeat(sys, made.member.sessionId, office, name)
    // Its conversation does not exist yet: whatever its total says later was spent by this seat's own runs, also
    // by one that ends without a result.
    host.seats = { ...host.seats, [name]: { ...zeroStats(), sessionUsd: 0 } }
    host.onboardPending = [...host.onboardPending.filter(one => one !== name), name]
    host.directory += 1
    host.hiredSinceSync = true
    dirty = true
    await appendOutbox(sys, office, OFFICE, 'o', { from: OFFICE, to: name, kind: 'order', work: ONBOARD, text: onboardText(made.member, made.crew) })
    await save()
    // Its window script, so that the boss can open the member's own window from its first moment (design E19).
    await syncScripts(name)

    return `hired ${name} · ${settings.model ?? 'default'}·${settings.effort ?? 'default'}${tail}`
  }

  /**
   * A service is hired into a copy of the boss's repo: a git worktree under `<office>/members/<name>/repo`, so that
   * his own folder is never touched and the member's commits are in his repo at once. Git is asked outside the mutex
   * (a checkout takes minutes, and the office's beat is written inside a cycle); the roster is checked before
   * anything is made and again when it is changed, and a copy the roster then refuses is taken away again.
   */
  async function hireService(input: { path?: string; name?: string; cwd: string }): Promise<string> {
    const typed = (input.path ?? '').trim()

    if (typed === '') return 'usage: /crew hire <path> [name]'

    const full = resolve(input.cwd, expandHome(typed, sys.home))
    const real = await sys.real(full)

    if (real === undefined || real.kind !== 'dir') return `no such folder: ${full}`

    const folder = real.path
    const at = await locate(sys, folder)

    if ('error' in at) return at.error

    const sessionId = uuid()
    const asked = (team: CrewFile, name: string | undefined, base: string, now: number): ReturnType<typeof addMember> =>
      addMember(team, { ...(name === undefined ? {} : { name }), kind: 'service', root: folder, office, ...keptOut(), sessionId, now, source: at.source, owns: at.owns, base, tree: at.top })
    let name = ''
    // Nothing is made for a hire the roster would refuse: the folder, its repo, the name, what others own.
    const refused = await act(async team => {
      const tried = asked(team, input.name === undefined || input.name.trim() === '' ? undefined : input.name.trim(), '', 0)

      if ('error' in tried) return tried.error
      if (making.has(tried.member.name)) return `${tried.member.name} is being hired`

      name = tried.member.name
      making.add(name)

      return ''
    })

    if (refused !== '') return refused

    try {
      const missing = await uncommitted(sys, at.top, at.owns)

      if (typeof missing === 'object') return missing.error
      if (missing === 'none') return `${at.top} has no commit yet: commit once, then hire.`
      if (missing === 'path') return `${folder} is not committed yet: a worktree holds committed files only.`

      const base = await branchOf(sys, at.top)
      const path = worktreeOf(office, name)
      const copy = await makeCopy(sys, { top: at.top, name, path, root: join(path, at.owns) })

      if (copy === 'exists') return `${path} exists already: remove it, then hire`
      if (copy !== undefined) return copy.error

      const lacks = await lacking(sys, folder, at.top, name)
      let hired = false
      const answer = await act(async team => {
        const made = asked(team, name, base, await sys.now())

        if ('error' in made) return made.error

        hired = true

        return seated(made, lacksText(name, lacks))
      })

      // The name or the path was taken while git worked, or the office gave the folder up: the copy is nobody's.
      if (!hired) await dropCopy(sys, at.top, name, path)

      return answer
    } finally {
      making.delete(name)
    }
  }

  function hire(input: { path?: string; name?: string; custom?: boolean; job?: string; cwd: string }): Promise<string> {
    if (input.custom !== true) return unlocked(() => hireService(input))

    return act(async team => {
      const name = (input.name ?? '').trim()
      const job = (input.job ?? '').trim()

      if (name === '' || job === '') return 'usage: /crew hire --custom <name> <job>'

      const made = addMember(team, { name, kind: 'custom', root: paths.member(name), office, ...keptOut(), job, sessionId: uuid(), now: await sys.now() })

      if ('error' in made) return made.error

      await sys.write(join(made.member.root, 'JOB.md'), `${job}\n`)

      return seated(made)
    })
  }

  /**
   * The folder of the boss's that a member's untracked files are listed in and brought from: the one the hire was
   * typed in while it is on disk (what the hire named as not in the copy lies there), else the same path of his
   * repo's main folder.
   */
  async function fromOf(member: Member): Promise<string> {
    const hired = member.tree === undefined ? undefined : join(member.tree, member.owns ?? '')

    return hired !== undefined && (await sys.real(hired))?.kind === 'dir' ? hired : join(member.source ?? member.root, member.owns ?? '')
  }

  /**
   * One file git does not track, copied from the boss's folder `from` into a member's copy; `rel` is a path below what
   * the member owns. Answers why it was not copied, in a word, or nothing when the file is there.
   */
  async function carry(member: Member, from: string, rel: string): Promise<'missing' | 'folder' | 'unknown' | 'tracked' | 'outside' | 'failed' | undefined> {
    const source = join(from, rel)
    const target = join(member.root, rel)
    const there = await sys.real(source)

    if (there === undefined || there.kind === 'other') return 'missing'
    if (there.kind === 'dir') return 'folder'

    const tracked = await isTracked(sys, from, rel)

    if (tracked === undefined) return 'unknown'
    if (tracked) return 'tracked'

    // Where the file would really land. A link the repo tracks may lead out of the copy (`config -> ../shared`), and
    // so may a link that lies at the file's own place: the copy is written through it.
    const top = await realOf(sys, member.worktree ?? member.root)
    const into = await realOf(sys, target)

    if (top === undefined || into === undefined || !isUnder(top, into)) return 'outside'

    return (await copyFile(sys, source, target)) ? undefined : 'failed'
  }

  /**
   * `/crew bring <member>` lists what is not in the member's copy; `/crew bring <member> <file>` copies one file git
   * does not track from the boss's folder into the copy, byte for byte, and keeps its name for every later copy.
   * `file` is relative to what the member owns. The roster is read and written under the mutex; git and the copy run
   * outside it.
   */
  async function bring(name: string, typed: string): Promise<string> {
    if (name.trim() === '') return 'usage: /crew bring <member> [file]'

    let found: Member | undefined
    const refused = await act(async team => {
      found = findMember(team, name)

      return found === undefined ? `no member ${name}` : found.worktree === undefined ? `${name} has no copy` : ''
    })
    const member = found

    if (refused !== '' || member?.source === undefined || member.worktree === undefined) return refused

    const from = await fromOf(member)
    const file = typed.trim()

    if (file === '') {
      const untracked = await untrackedIn(sys, from)

      if (untracked === undefined) return `${name}: ${REPO_GONE}${member.source}`

      const names = sortUntracked(untracked.filter(one => !(member.bring ?? []).includes(one)))

      return `${name} · not in its copy: ${names.length === 0 ? 'nothing' : names.join(', ')}`
    }

    const typedRel = relPath(file)

    if (typedRel === undefined) return `${file} is outside what ${name} owns`
    // A copy that is gone is made again by `/crew run`: a file put where it was would stand in its way.
    if ((await sys.real(member.worktree))?.kind !== 'dir') return `${name}: ${COPY_GONE}${member.worktree}`

    // The name as the disk spells it: git is asked by it, the copy is written under it, and it is the one kept. A
    // disk that does not tell letter case apart finds `config/app.json` where the tracked `Config/App.json` lies,
    // and git would call the typed name untracked: his working file would be written over the copy's tracked one.
    const rel = await spelled(sys, from, typedRel)

    const not = await carry(member, from, rel)

    if (not !== undefined) {
      const source = join(from, rel)
      const why = { missing: `no such file: ${source}`, folder: `${source} is a folder`, unknown: `${name}: ${REPO_GONE}${member.source}`, tracked: 'the copy has it already', outside: `${rel} would land outside the copy`, failed: `${rel} could not be copied` }

      return why[not]
    }

    return act(async team => {
      const kept = addBring(team, name, rel)

      if ('error' in kept) return kept.error

      setCrew(kept)
      await save()

      return `${name}: brought ${rel}`
    })
  }

  /**
   * What a repo knows of its working trees, for the question whether `worktree` is a copy among them (`copyListed`).
   * A copy that is on disk and not among them may only have been moved with the office: git is then told where it
   * lies now (`relink`) and asked again.
   */
  async function known(source: string, worktree: string, trees: Tree[] | { unrun: string } | undefined): Promise<Tree[] | { unrun: string } | undefined> {
    return Array.isArray(trees) && !(await copyListed(sys, trees, worktree)) && (await relink(sys, source, worktree, trees)) ? treesOf(sys, source) : trees
  }

  /**
   * The check at an office's start: each repo is asked once which copies it knows. A member whose copy is not among
   * them or not on disk, or whose repo cannot be asked, is held for the boss (`/crew run` makes the copy again); one
   * that was held for it and has its copy back is let go. A copy that was moved with the office is made known to its
   * repo again. Outside the mutex: git takes its time.
   */
  async function checkCopies(): Promise<void> {
    const holds: Record<string, string | undefined> = {}

    remade.clear()

    try {
      const lists = new Map<string, Tree[] | { unrun: string } | undefined>()

      for (const one of crew?.members ?? []) {
        if (one.source === undefined || one.worktree === undefined) continue

        const repo = key(one.source)

        if (!lists.has(repo)) lists.set(repo, await treesOf(sys, one.source))

        const listed = await known(one.source, one.worktree, lists.get(repo))

        lists.set(repo, listed)

        // Git itself did not run (it is slow, or not on this session's PATH): nothing is known, and nobody is held
        // for a repo that is most likely where it was.
        if (listed !== undefined && !Array.isArray(listed)) {
          sys.log(`the copy of ${one.name} could not be checked: ${listed.unrun}`)
          continue
        }

        holds[one.name] = listed === undefined ? `${REPO_GONE}${one.source}` : (await copyListed(sys, listed, one.worktree)) ? undefined : `${COPY_GONE}${one.worktree}`
      }
    } catch (error) {
      sys.log(`the copies could not be checked: ${String(error)}`)
    }

    await serial(async () => {
      copiesDue = false

      // Another office took the folder meanwhile, or this one was stopped: the books are not this one's to write, and
      // the look is the next office's to make.
      if (stopped || !hostLoaded || crew === undefined) return

      for (const [name, hold] of Object.entries(holds)) {
        // Fired meanwhile. Or its copy is being made, or was made again, since the look began: the look saw the
        // folder as it was before.
        if (findMember(crew, name) === undefined || making.has(name) || remade.has(name)) continue

        const stats = seat(name)
        const was = stats.hold ?? ''

        if (hold !== undefined && was !== hold) {
          stats.hold = hold
          dirty = true
          untell(`hold:${name}`)
          tell(`hold:${name}`, `${name} cannot run: ${hold}`)
        } else if (hold === undefined && (was.startsWith(COPY_GONE) || was.startsWith(REPO_GONE))) {
          delete stats.hold
          dirty = true
          untell(`hold:${name}`)
        }
      }

      await save()
    }).catch(error => trouble('the copies could not be checked', error))
    kick()
  }

  /**
   * `/crew run` on a member whose copy is gone: when its repo answers, the copy is made again where it was, on the
   * member's own branch, with every file the boss had brought into it. A copy that is there and was only moved with
   * the office is made known to its repo again instead. `refused`: why not; the hold stays. `tail`: what ends the
   * answer of the run. Outside the mutex, like a hire.
   */
  async function recopy(name: string): Promise<{ refused?: string; tail: string }> {
    const member = crew === undefined ? undefined : findMember(crew, name)

    if (stopped || !hostLoaded || member?.source === undefined || member.worktree === undefined) return { tail: '' }
    // Asked before git is: what git lists of a copy it is still making must not be taken for a copy.
    if (making.has(name)) return { refused: `${name}: its copy is being made`, tail: '' }

    const hold = host.seats[name]?.hold ?? ''
    const there = (await sys.real(member.worktree))?.kind === 'dir'

    if (there && !hold.startsWith(COPY_GONE) && !hold.startsWith(REPO_GONE)) return { tail: '' }

    const listed = await known(member.source, member.worktree, await treesOf(sys, member.source))

    if (listed === undefined) return { refused: `${name}: ${REPO_GONE}${member.source}`, tail: '' }
    if (!Array.isArray(listed)) return { refused: listed.unrun, tail: '' }
    // It is there after all: he repaired it himself, or it was only moved.
    if (await copyListed(sys, listed, member.worktree)) return { tail: '' }
    // Asked again: the first press may have begun while git answered this one.
    if (making.has(name)) return { refused: `${name}: its copy is being made`, tail: '' }

    making.add(name)

    try {
      const made = await makeCopy(sys, { top: member.source, name, path: member.worktree, root: member.root, again: true, trees: listed })

      if (made === 'exists') return { refused: `${member.worktree} exists already: remove it, then /crew run ${name}`, tail: '' }
      if (made !== undefined) return { refused: made.error, tail: '' }

      remade.add(name)

      const from = await fromOf(member)
      const missed: string[] = []

      // Each by the rules of a bring: a file git tracks by now, or one that would land outside the new copy, is left.
      for (const file of member.bring ?? []) {
        if ((await carry(member, from, file)) !== undefined) missed.push(file)
      }

      return { tail: missed.length === 0 ? '' : ` · not brought: ${missed.join(', ')}` }
    } finally {
      making.delete(name)
    }
  }

  /**
   * Tells whoever waits on a seat that is gone (PROTOCOL 6 Roster): each asker that is still on the team gets a
   * notice, and the manager an urgent one that names the seat's open orders.
   */
  async function letGo(name: string, owed: OpenItem[], seats: Set<string>): Promise<void> {
    const askers = [...new Set(owed.filter(item => item.kind === 'ask').map(item => item.from))].filter(one => one !== OFFICE && one !== name && seats.has(one))
    const orders = owed.filter(item => item.kind === 'order' && item.work !== ONBOARD)

    for (const asker of askers) await appendOutbox(sys, office, OFFICE, 'o', { from: OFFICE, to: asker, kind: 'notice', text: `${name} was let go; decide without it.` })

    if (orders.length > 0) {
      await appendOutbox(sys, office, OFFICE, 'o', {
        from: OFFICE,
        to: MANAGER,
        kind: 'notice',
        urgent: true,
        text: `${name} was let go. Its open orders: ${orders.map(item => `${item.work ?? ''} #${item.id}`).join(', ')}.`,
      })
    }

    if (askers.length > 0 || orders.length > 0) again = wrote = true
  }

  function fire(name: string): Promise<string> {
    return act(async team => {
      const member = findMember(team, name)

      if (member === undefined) return `no member ${name}`

      children.get(name)?.stop('stopped')

      const owed = openTo(host.ledger, name)
      const removed = removeMember(team, name)

      if ('error' in removed) return removed.error

      await letGo(name, owed, new Set([...removed.members.map(one => one.name), MANAGER]))

      const pending = { ...host.pending }
      const inflight = { ...host.inflight }

      // The mail waiting for it is dropped. The mail it already sent is not: a colleague waits for that answer and
      // the manager for that report; it leaves with the flush once the stopped run has settled.
      delete pending[name]
      delete inflight[name]
      delete runtime.compactAsked[name]
      host.pending = pending
      host.inflight = inflight
      host.compacting = host.compacting.filter(one => one !== name)
      host.ledger = dropSeat(host.ledger, name)
      host.onboardPending = host.onboardPending.filter(one => one !== name)
      host.directory += 1
      dirty = true
      setCrew(removed)
      await forgetSeat(sys, member.sessionId)
      await save()
      void sweep([member.sessionId])

      // Nothing on disk is removed: the copy may hold work that is not committed, and its branches are in his repo.
      // The line is for his own shell, whichever it is: a space or a backslash is safe in double quotes in all of them.
      const quoted = (path: string): string => (/[\s\\]/.test(path) ? `"${path}"` : path)

      return member.source === undefined || member.worktree === undefined ? `${name} was let go` : `${name} was let go · its copy stays: git -C ${quoted(member.source)} worktree remove ${quoted(member.worktree)}`
    })
  }

  function set(name: string, words: string[]): Promise<string> {
    return act(async team => {
      const parsed = parseSet(words)

      if ('error' in parsed) return parsed.error

      const { compactAt, ...rest } = parsed.patch
      const others = Object.keys(rest).length > 0
      // The manager's seat has one setting here: when its own conversation is compacted (design E11).
      const changed = name === MANAGER && compactAt !== undefined && !others ? setCompactAt(team, MANAGER, compactAt === null ? 'none' : String(compactAt)) : setMember(team, name, parsed.patch)

      if ('error' in changed) return changed.error

      setCrew(changed)
      await save()

      if (name === MANAGER) return `${name}: compact at ${changed.manager.compactAt === undefined ? 'default' : `${changed.manager.compactAt}%`}`

      // Its window starts with the same flags as its runs.
      await syncScripts(name)

      const member = findMember(changed, name)
      const settings = member === undefined ? undefined : effective(changed, member)
      const at = settings?.compactAt ?? null
      const percent = percentOf(changed, name)

      // A conversation that is already that full is not left waiting for its next finished order: asked for once,
      // as the button asks. Where the button would be refused (its window, its limit, a hold) nothing is asked.
      if (compactAt !== undefined && at !== null && percent !== null && percent >= at) askCompact(changed, name)

      return `${name}: ${[...(others || compactAt === undefined ? [`${settings?.model ?? 'default'}·${settings?.effort ?? 'default'} from its next wake`] : []), ...(compactAt === undefined ? [] : [`compact at ${at === null ? 'default' : `${at}%`}`])].join(' · ')}`
    })
  }

  /**
   * The boss asks for a member's conversation to be compacted now (design E10): the mark is set, and the scheduler
   * compacts the seat before anything else is run for it. The answer says where that stands; an answer that names a
   * reason sets no mark. A pause does not stand in the way, and a wait after a failed run only delays it.
   */
  function askCompact(team: CrewFile, name: string): string {
    const member = findMember(team, name)
    const stats = host.seats[name]

    if (member === undefined) return `no member ${name}`
    // The conversation is the boss's while he has it open: a second writer would fork its history.
    if (runtime.windows[name] !== undefined) return `${name} is open in a window: type /compact there`
    // Never ran, lost its conversation, or was just cleared.
    if (!member.started || stats?.fresh === true || stats?.cleared === true) return `${name} has nothing to compact`
    if (atLimit(team, host, name)) return limitRefusal(team, name)
    if (stats?.hold !== undefined) return `${name} cannot run: ${firstLine(stats.hold)}`
    if (runtime.elsewhere?.includes(name) === true) return `${name} is open in a terminal`
    // Asked while a compaction of the seat runs (a second press, or one the office began by its own rule): that one
    // is the one he asked for, not one more behind it, and he is told how it ends.
    const under = runtime.running[name]

    if (under?.compact === true) {
      under.asked = true

      return `${name}: compacting`
    }

    runtime.compactAsked[name] = true

    // A run, or one that ended and is not in the books yet.
    return runtime.running[name] !== undefined || host.inflight[name] !== undefined || settlements.some(one => one.seat === name) ? `${name}: compacts when its run ends` : `${name}: compacting`
  }

  function compact(name: string): Promise<string> {
    return act(async team => askCompact(team, name))
  }

  /**
   * A seat goes on in another conversation (design E12): a new session id that has not run (`--session-id` refuses an
   * id that exists, so a new start under the old one cannot work), the registry row of the new id and none for the
   * old, a new window script, and the seat's figures as those of a conversation that is empty and has not been told
   * what is open to it (`cleared`: its first frame is headed like a lost conversation's). What held the seat back
   * goes with the old conversation, and so does what the compaction rules remember of it. A pause stays. Under the
   * mutex; it saves. `typed`: the conversation was started in the member's own window, and may have cost something
   * already: the books keep no total of it. The old id's registry row goes only when the roster that names the new
   * one is on disk: an office that starts from a file that still names the old id finds its row.
   */
  async function reseat(team: CrewFile, member: Member, sessionId: string, typed = false): Promise<void> {
    const name = member.name
    const stats = seat(name)

    setCrew({ ...team, members: team.members.map(one => (one.name === name ? { ...one, sessionId, started: false } : one)) })
    await registerSeat(sys, sessionId, office, name)

    stats.contextTokens = 0
    stats.baseline = 0
    stats.directorySeen = 0
    if (typed) delete stats.sessionUsd
    else stats.sessionUsd = 0
    stats.fresh = false
    stats.cleared = true
    stats.attempts = 0
    delete stats.lastError
    delete stats.hold
    delete stats.doneOrder
    delete stats.compactedFor
    delete runtime.retryAt[name]
    delete runtime.compactAsked[name]
    flips[name] = 0
    untell(`hold:${name}`)
    untell(`fail:${name}`)
    dirty = true
    await save()
    await forgetSeat(sys, member.sessionId)
    await syncScripts(name)
    // What the old conversation's runs left running. No run of the seat is in progress (the callers see to that).
    void sweep([member.sessionId])
  }

  /** `/crew clear <name>` and the pane's `clear`. */
  async function clear(name: string): Promise<string> {
    // Asked once, outside the mutex (a `claude` process): a session somebody opened by hand, without the mod, keeps
    // no beat, and would go on talking to a conversation the seat has left. A check that fails stops nothing.
    const before = crew === undefined ? undefined : findMember(crew, name)
    const live = before === undefined || claude === undefined ? undefined : await liveSessions(sys, claude)

    return act(async team => {
      const member = findMember(team, name)

      if (member === undefined) return `no member ${name}`
      // A run, a compaction, or one that ended and is not in the books yet: its figures are the old conversation's.
      if (runtime.running[name] !== undefined || host.inflight[name] !== undefined || settlements.some(one => one.seat === name)) return `${name} is working`

      const at = await sys.now()

      // From the window's own beat: one that reported a moment ago is not in the office's last look yet.
      if (runtime.windows[name] === 'open' || isOpen(await readBeat(sys, office, name), at)) return `${name}: its window is open`
      if (runtime.windows[name] === 'opening') return `${name}: its window is opening`
      if (live?.includes(member.sessionId) === true) return `${name} is open in a terminal`

      // What the window left and no look has taken yet is booked first, as the turns of the conversation it was: a
      // line found after the seat has left its conversation would read as one of a `/clear` typed in the window.
      const left = await readWindow(sys, office, name)

      if (left !== undefined) await takeWindow(name, left.filter(line => line.n > (host.windows[name] ?? 0)))

      await reseat(team, member, uuid())

      return `${name}: cleared`
    })
  }

  function pause(name: string, on: boolean): Promise<string> {
    return act(async team => {
      const names = name === 'all' ? team.members.map(one => one.name) : [name]
      let next: CrewFile = team

      if (!on && name !== 'all' && atLimit(team, host, name)) return limitRefusal(team, name)

      for (const one of names) {
        const changed = setMember(next, one, { paused: on })

        if ('error' in changed) return changed.error

        next = changed
      }

      setCrew(next)
      await save()

      return `${name}: ${on ? 'paused' : 'resumed'}`
    })
  }

  /** What `run` and `resume` answer for a seat at its limit: neither can start it, and nothing is changed. */
  function limitRefusal(team: CrewFile, name: string): string {
    return `${name}: ${limitNote(limitOf(team, name) ?? 0)}. Raise it: /crew limit ${name} <usd>`
  }

  async function run(name: string): Promise<string> {
    // A seat at its limit is not started, so nothing is made for it either: a copy made here (minutes of git) would
    // be answered with the limit alone, its hold left standing and the files that could not be brought never named.
    if (hostLoaded && !stopped && crew !== undefined && findMember(crew, name) !== undefined && atLimit(crew, host, name)) return limitRefusal(crew, name)

    // A copy that is gone is made again first (design E24); when that cannot be done the seat stays held.
    const copy = await recopy(name)

    if (copy.refused !== undefined) return copy.refused

    return act(async team => {
      if (findMember(team, name) === undefined) return `no member ${name}`
      if (atLimit(team, host, name)) return limitRefusal(team, name)

      const stats = seat(name)
      const changed = setMember(team, name, { paused: false })

      stats.attempts = 0
      delete stats.hold
      delete stats.lastError
      delete runtime.retryAt[name]
      flips[name] = 0
      untell(`hold:${name}`)
      untell(`fail:${name}`)
      dirty = true

      // A window that was asked for and never came is not waited for any longer: the boss wants the seat run.
      if (runtime.opening[name] !== undefined) {
        endOpening(name)

        if (runtime.windows[name] === 'opening') delete runtime.windows[name]
      }

      if (!('error' in changed)) setCrew(changed)

      await save()

      return `${name}: ${(host.pending[name]?.length ?? 0) > 0 ? 'running' : 'nothing waiting'}${copy.tail}`
    })
  }

  function halt(name: string): Promise<string> {
    return act(async team => {
      const changed = setMember(team, name, { paused: true })

      if ('error' in changed) return changed.error

      setCrew(changed)
      children.get(name)?.stop('stopped')
      // A compaction he asked for and that has not started is not started after this.
      delete runtime.compactAsked[name]
      await save()

      // Stopped means stopped: what its runs left running goes too.
      const member = findMember(changed, name)

      if (member !== undefined) void sweep([member.sessionId])

      // A window is the boss's own to close: its runs are stopped, the seat is paused, the window is still there.
      return runtime.windows[name] === 'open' ? `${name}: paused; its window stays open` : `${name}: stopped and paused`
    })
  }

  function budget(scope: string, extra: number): Promise<string> {
    return act(async team => {
      if (!Number.isFinite(extra) || extra <= 0) return 'usage: /crew budget <work|today> +<n>'

      // `today` is the scope of mail that names no work: `day:<UTC-day>` (PROTOCOL 3 Scope). Its extra is the crew's
      // `dayExtra` (config `budgetOf`), so the count stays what was sent and the pane shows the budget that holds.
      const key = scope === 'today' ? `day:${utcDay(await sys.now())}` : scope
      const raised = raiseBudget(team, key, extra)

      if ('error' in raised) return raised.error

      setCrew(raised)
      host.ledger = unpause(host.ledger, key)
      untell(`pause:${key}`)
      dirty = true
      await save()

      return `${scope}: budget ${budgetOf(raised, key)}`
    })
  }

  function limit(who: string, word: string): Promise<string> {
    return act(async team => {
      const set = setLimit(team, who, word)

      if ('error' in set) return set.error

      const at = await sys.now()

      // The answer is by this month's record, and so is who it frees or stops.
      await turnMonth(at)
      setCrew(set.crew)

      for (const name of who === 'all' ? set.crew.members.map(one => one.name) : [who]) limitSetAt[name] = at

      await save()

      if (who === 'all') {
        const value = set.crew.defaults.service.limit

        return [`all: ${value === null ? 'no limit' : `limit ${usd(value)} a month`}`, ...set.kept.map(name => `${name} keeps ${limitOf(set.crew, name) === null ? 'no limit' : usd(limitOf(set.crew, name) ?? 0)}`)].join(' · ')
      }

      // A manager whose last turn was cut does not go on by itself once it may: the mail it had read is in its conversation.
      return `${limitLine(set.crew, host, who)}${who === MANAGER && host.seats[MANAGER]?.cut === 'limit' && !atLimit(set.crew, host, MANAGER) ? ' · its last turn was cut: tell it to go on' : ''}`
    })
  }

  // -------------------------------------------------------------------------------------------------------------
  // The manager's turns and the boss's prompts
  // -------------------------------------------------------------------------------------------------------------

  /**
   * The manager's own spend and context, from a reading of its session. The session's cost is a running total, so
   * the books keep the last one they booked for this conversation and book what a reading holds beyond it: nothing is
   * lost between two readings, whatever the session spent in between (a compaction typed by hand, an agent that
   * ended after its turn). A conversation the books have no total of (a new one after `/clear`, one the seat moved
   * to, the first reading ever) starts the count at its reading: what it cost before the office looked is not this
   * month's. Under the mutex; it saves what it changed.
   */
  async function bookReading(kind: 'unseen' | 'turn' | 'compact', reading: Reading, cut = false): Promise<void> {
    // An office that only watches (another one holds the folder) writes nothing: the books are not its own. Nor
    // does one that was stopped: it gave the folder up, and what its last turn cost is found in the session's total
    // by whoever holds the books next.
    if (!hostLoaded || stopped) return

    const at = await sys.now()

    // A booking outside a cycle: the record is this month's first.
    await turnMonth(at)

    const stats = seat(MANAGER)
    const before = JSON.stringify(stats)
    const known = reading.sessionId !== ''

    // The manager's row counts its turns.
    if (kind === 'turn') stats.runs += 1
    // The mod ended the turn at the limit: kept until its next turn begins, so that a raise can say the manager has
    // to be told to go on. Both in the order the readings were taken: a turn's start is booked behind the end of the
    // turn before it.
    if (cut) stats.cut = 'limit'
    else if (kind === 'unseen') delete stats.cut
    if (reading.contextWindow > 0) stats.contextWindow = reading.contextWindow

    if (known && stats.sessionId !== reading.sessionId) {
      // Another conversation than the one the kept figures are of: it starts empty, and the books have no total of it.
      stats.sessionId = reading.sessionId
      stats.contextTokens = reading.contextTokens
      delete stats.sessionUsd
    } else if (reading.contextTokens > 0) {
      // The engine has no figure for a conversation that was just compacted until it answers again: the last one stays.
      stats.contextTokens = reading.contextTokens
    }

    if (reading.usd === null || !known) {
      tell(`nocost:${MANAGER}`, `${MANAGER}: the engine reports no cost, its limit cannot be held`)
    } else {
      // The engine names a cost (again): should it stop doing so, that is said anew.
      untell(`nocost:${MANAGER}`)

      const kept = stats.sessionUsd

      if (kept === undefined) {
        stats.sessionUsd = reading.usd
      } else {
        // A total below the kept one is another count of the same conversation: a second terminal that opened it
        // earlier and took the office over, a total the engine brought back from an earlier exit, a process that
        // counts from its own start. Which of them is not known, so nothing of it is booked and the count goes on
        // from it, as a member's does: taken as a count from zero, the first two would book the whole conversation
        // a second time.
        const spent = reading.usd - kept

        book(MANAGER, kind, {
          at,
          usd: spent > DUST ? spent : 0,
          total: reading.usd,
          model: reading.model,
          tokensIn: reading.tokensIn ?? 0,
          tokensOut: reading.tokensOut ?? 0,
          // A turn and a compaction happened whatever they cost; nothing unseen is nothing.
          count: kind !== 'unseen',
        })
      }
    }

    if (JSON.stringify(stats) !== before) dirty = true

    await save()
    deps.ui.changed()
  }

  /**
   * A reading as the engine answers it, waited for from the moment the wiring handed it over and for ten seconds at
   * most. Every later reading is booked behind this one and a hand-over waits for the books, so an answer that never
   * comes must not hold them: it is passed like one that failed, and the next reading books what this one would have.
   */
  function inTime(reading: Taken): Promise<Reading> {
    if (!('then' in reading)) return Promise.resolve(reading)

    const late = (): never => {
      throw new Error('the engine did not answer what the session cost')
    }
    // A wait the engine cancels (a hot reload) ends the same way: this office is being replaced.
    const answer = Promise.race([reading, sys.sleep(READING_MS).then(late, late)])

    // Its turn to be booked may come after its answer has failed: that is not left unhandled meanwhile.
    void answer.catch(() => undefined)

    return answer
  }

  /** Books a reading behind the ones taken before it. The engine is waited for outside the mutex. Never rejects. */
  function booked(kind: 'unseen' | 'turn' | 'compact', reading: Taken, cut = false): Promise<void> {
    const answer = inTime(reading)
    // Whatever becomes of this one, the next reading is booked after it.
    const done = (): void => {
      unbooked -= 1
      release()

      // A hand-over that waited for the books (`apply`) has them now.
      if (unbooked === 0 && handWaits) {
        handWaits = false
        kick()
      }
    }

    unbooked += 1
    readings = readings
      .then(async () => {
        const taken = await answer

        await serial(() => bookReading(kind, taken, cut))
      })
      .catch(error => sys.log(`the manager's spend: ${String(error)}`))
      .then(done, done)

    return readings
  }

  function turnStart(origin: 'boss' | 'office', reading?: Taken): void {
    // Two flags the guard reads at once; the rest waits its turn under the mutex.
    runtime.managerBusy = true
    runtime.turnOrigin = origin
    void serial(async () => {
      const id = await deps.sessionId()
      // This writes crew.json too: from the file as it is (see `act`).
      const team = (await readCrew()) ? crew : undefined

      // After /clear the conversation has a new id: the seat follows it (PROTOCOL 1 Lifecycle).
      if (team === undefined || !hostLoaded || id === '' || id === team.manager.sessionId) return

      setCrew({ ...team, manager: { ...team.manager, sessionId: id } })
      await registerSeat(sys, id, office, MANAGER)
      await save()
      // The launcher names the conversation: the next look writes it again.
      scriptsDue = true
    }).catch(error => sys.log(`turn start: ${String(error)}`))

    // What the session spent since the books last looked was spent outside every turn the office saw.
    if (reading !== undefined) void booked('unseen', reading)
  }

  function turnEnd(reading?: Taken, cut = false): void {
    runtime.managerBusy = false
    // Everything the manager has written so far was written in a turn that has ended.
    freeN = lastN

    // The turn is in the books before the cycle that follows judges anything by them. A look that comes in between
    // (the timer's, a member's tool result) hands the manager nothing (`apply`).
    if (reading === undefined) kick()
    else void booked('turn', reading, cut).then(kick)
  }

  /** The month's record as a judge outside a cycle may read it: this month's, or nothing when the office has yet to turn it over. */
  async function thisMonth(): Promise<string> {
    const at = await sys.now()

    return localMonth(at, zone(at))
  }

  async function limitDrop(): Promise<string | undefined> {
    try {
      // A manager with no limit keeps no prompt waiting.
      if (crew === undefined || limitOf(crew, MANAGER) === null) return undefined

      // What the manager's last turn cost is in the books first (every reading that was handed over is booked, or passed).
      await readings

      const team = crew
      const limit = team === undefined ? null : limitOf(team, MANAGER)

      // An office that only watches judges by the books it last read: a second terminal on the manager's
      // conversation spends the same seat's money.
      if (team === undefined || limit === null || !hostRead) return undefined

      return (leftOf(team, host, MANAGER, await thisMonth()) ?? 1) > DUST ? undefined : `${MANAGER}: limit reached (${usd(limit)} this month). Raise it: /crew limit ${MANAGER} <usd>`
    } catch {
      return undefined
    }
  }

  async function left(total: number | null): Promise<number | undefined> {
    try {
      // Every reading that was handed over is in the books first (or was passed), the one of the turn that is
      // starting too: the total they keep is then this conversation's. Judged before that, a conversation he has
      // just resumed in this terminal would be measured against the total of the one before it, and its whole past
      // would count as spent this month.
      await readings

      const month = await thisMonth()
      const team = crew
      // The books count this conversation by its running total: what the session holds beyond the total they cover
      // is not in the month's record yet. A total they have not seen, or one below theirs, says nothing of that.
      const kept = host.seats[MANAGER]?.sessionUsd
      const unbooked = total !== null && kept !== undefined && total > kept ? total - kept : 0

      // An office that only watches judges by the books it last read (see `limitDrop`).
      return team === undefined || !hostRead ? undefined : leftOf(team, host, MANAGER, month, unbooked)
    } catch {
      return undefined
    }
  }

  /** This conversation's system prompt carries the manager rules: they need not ride with a prompt. */
  function inPrompt(id: string): void {
    if (id === '' || host.briefed.includes(id)) return

    host.briefed = [...host.briefed, id].slice(-50)
    dirty = true
  }

  async function mailContext(fresh?: boolean): Promise<{ blocks: string[]; entered: () => void }> {
    const team = crew

    if (team === undefined || !hostLoaded) return { blocks: [], entered: () => undefined }

    const id = await deps.sessionId()

    if (fresh === true) inPrompt(id)
    if (host.briefed.includes(id)) return { blocks: [], entered: () => undefined }

    return { blocks: [managerRules(team, office)], entered: () => void serial(async () => inPrompt(id)).catch(() => undefined) }
  }

  async function bossContext(fresh?: boolean): Promise<{ blocks: string[]; entered: () => void; dropped: () => void }> {
    const none = { blocks: [], entered: () => undefined, dropped: () => undefined }
    const team = crew

    if (team === undefined || !hostLoaded) return none

    const id = await deps.sessionId()

    if (fresh === true) inPrompt(id)

    // A conversation that had sent a request before it became the manager's never gets the rules in its system
    // prompt (measured: a section added mid-conversation does not reach the model): they ride its next prompt, once.
    const brief = !host.briefed.includes(id)
    // Nothing rides for a manager at its spend limit: the wiring drops the prompt, and no mail is spent on one.
    const riding = runtime.submitting.length > 0 || atLimit(team, host, MANAGER) ? [] : rideAlong(host.pending[MANAGER] ?? [])
    // Until the prompt has entered (or was dropped) the mail that rides is spoken for: the scheduler must not hand it
    // over too. Marked before anything is awaited, so no cycle starts a hand-over of it in between. A prompt nothing
    // rides on marks nothing and clears nothing: a hand-over of the office may be under way, and its mark has to
    // stay, or the next cycle hands the same mail over a second time.
    const spoken = riding.length > 0

    if (spoken) runtime.submitting = riding.map(env => env.id)

    const owed = openTo(host.ledger, MANAGER).filter(item => item.deliveredAt !== undefined)
    const blocks = brief ? [managerRules(team, office)] : []

    try {
      if (riding.length > 0 || owed.length > 0) blocks.push(...bossBlocks(riding, owed, await frameCtx(MANAGER, riding, team, { again: false })))
    } catch (error) {
      if (spoken) runtime.submitting = []

      throw error
    }

    if (blocks.length === 0) return none

    return {
      blocks,
      entered: () =>
        void serial(async () => {
          const ids = new Set(riding.map(env => env.id))

          if (spoken) runtime.submitting = []
          // Another office took the folder since the prompt was put together: the books are not this one's to write.
          if (!hostLoaded) return

          host.pending = { ...host.pending, [MANAGER]: (host.pending[MANAGER] ?? []).filter(env => !ids.has(env.id)) }
          host.ledger = deliver(host.ledger, riding, MANAGER, await sys.now())

          if (brief && !host.briefed.includes(id)) host.briefed = [...host.briefed, id]

          dirty = true
          await save()
        }).then(release),
      dropped: () => {
        if (spoken) runtime.submitting = []

        release()
      },
    }
  }

  function spend(period?: string): Promise<string> {
    return act(async team => {
      const at = await sys.now()
      const asked = periodOf(period ?? '', localMonth(at, zone(at)))

      if ('error' in asked) return asked.error

      const log = await readSpend(sys, office, asked.month)

      // A limit is a month's: it stands beside a month's figure, not beside the sum of every month.
      const limits = asked.month === undefined ? {} : Object.fromEntries([MANAGER, ...team.members.map(one => one.name)].map(name => [name, limitOf(team, name)]))

      return 'unreadable' in log ? `${log.unreadable} cannot be read` : spendText(asked.label, log.lines, limits)
    })
  }

  function guardCtx(cwd: string): GuardCtx {
    const team = crew
    // The boss's own folders: every repo a copy is made of, and the working tree a hire was typed in when that is
    // another one of his.
    const sources = [...new Set((team?.members ?? []).flatMap(one => (one.source === undefined ? [] : [one.source, ...(one.tree === undefined ? [] : [one.tree])])))]
    // What a session started in the office would load as its instructions, settings and servers.
    const loaded = [office, join(office, 'manager'), join(office, 'members')].flatMap(folder => [join(folder, 'CLAUDE.md'), join(folder, 'CLAUDE.local.md'), join(folder, '.claude')])
    const launchers = team === undefined || team.product === '' ? [] : ['cmd', 'command', 'sh'].map(ext => join(office, `open-${team.product}.${ext}`))

    return {
      role: 'manager',
      seat: MANAGER,
      cwd,
      office,
      ...(sys.home === undefined ? {} : { home: sys.home }),
      pluginRoot,
      // A member that works in a copy: its whole folder in the office, the document beside the copy included.
      roots: (team?.members ?? []).filter(one => one.kind === 'service').map(one => ({ name: one.name, root: one.worktree === undefined ? one.root : paths.member(one.name) })),
      ...(sources.length === 0 ? {} : { sources }),
      sealed: [...launchers, join(office, 'manager', '.mcp.json'), ...loaded],
      readRepos: team?.manager.readRepos ?? false,
      mailTurn: runtime.managerBusy && runtime.turnOrigin === 'office',
      sessionNames: (team?.members ?? []).map(one => `${team?.product ?? ''}-${one.name}`),
    }
  }

  function input(): PlanInput {
    return { now, crew: crew ?? newCrew('', '', 0), host, runtime }
  }

  function view(): View {
    // Where a member's window script lies (the pane fills in the name), once the kind of machine is known.
    const script = platform === undefined ? '' : join(paths.openDir, scriptFile('{name}', platform))

    if (crew === undefined) return { product: '', office, halted: runtime.halted ?? 'starting', script, rows: [], works: [], mail: [] }

    return buildView({ now, crew, host, runtime }, office, script)
  }

  /**
   * How long until the next look when nothing announces itself. Everything that can be an event is one (a tool call,
   * a turn or run ending, a command each kick a cycle at once); the timer is for what nobody announces: a member's
   * session the boss opened by hand, a hand edit of crew.json, a wait that ran out. 2 s while something moves or
   * could start, 5 s at rest, 15 s once nothing has moved for two minutes.
   */
  function nextLook(): number {
    const moving =
      Object.keys(runtime.running).length > 0 ||
      runtime.submitting.length > 0 ||
      Object.values(host.outgoing).some(queue => queue.length > 0) ||
      (crew !== undefined && hostLoaded && runtime.halted === undefined && startable({ now, crew, host, runtime }).length > 0)

    if (moving) {
      movedAt = now

      return 2000
    }

    // A window that is open or was asked for is watched at this pace however long nothing else moves: its beat goes
    // stale in 90 s, and what the boss does in it is booked while he does it.
    if (Object.keys(runtime.windows).length > 0) return 5000

    return now - movedAt > 120_000 ? 15_000 : 5000
  }

  async function ticking(): Promise<void> {
    while (!stopped) {
      await sys.sleep(nextLook())

      if (!stopped) kick()
    }
  }

  return {
    start: async () => {
      stopped = false
      kick()
      // The first cycle is queued ahead of this: when it resolves, the files are loaded.
      await serial(async () => undefined)

      // The timer ends when `stop()` is called, or when the engine cancels its wait (a hot reload).
      if (deps.autoTick !== false) void ticking().catch(() => undefined)
    },
    stop: () => {
      stopped = true

      for (const child of children.values()) child.stop('stopped')

      // An office that only watched (another one holds the folder) has nothing to give up and nothing to end: the
      // members' runs are the other office's, and they carry the same marks.
      if (!hostLoaded) return

      // The folder is given up at once (the next office need not wait for the beat to go stale), and nothing a
      // member started outlives the team: "close the terminal and the team stops".
      void unbeat(sys, office, deps.nonce)

      if (crew !== undefined) void sweep(crew.members.map(one => one.sessionId))
    },
    kick,
    settled: () => (quiet() ? Promise.resolve() : new Promise<void>(done => waiters.push(done))),
    input,
    view,
    guardCtx,
    send,
    card,
    work,
    status: () => statusText(view()),
    turnStart,
    turnEnd,
    reading: taken => void booked('compact', taken),
    spend,
    limit,
    limitDrop,
    left,
    bossContext,
    mailContext,
    hire,
    fire,
    bring: (name, file) => unlocked(() => bring(name, file)),
    set,
    pause,
    run: name => unlocked(() => run(name)),
    compact,
    clear: name => unlocked(() => clear(name)),
    open,
    halt,
    budget,
    close: id => act(team => shut(team, id)),
  }
}
