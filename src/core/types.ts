// Crew — shared shapes. Behaviour is specified in docs/PROTOCOL.md (v2); module APIs in docs/MODULES.md. Everything here
// is plain JSON data or a function type; nothing imports the engine, so every module that only imports this file is pure
// and testable without Claude Code.

// What the pane draws is stored in `$.state`, whose contract (types/index.d.ts) must be self-contained: those shapes
// live there and are passed on here.
import type { Kind, MailLine } from '../../types'

export type { Kind, MailLine, PaneUi, Phase, SeatRow, View, WorkRow } from '../../types'

// ---------------------------------------------------------------------------------------------------------------
// Seats and settings
// ---------------------------------------------------------------------------------------------------------------

/** Pseudo-seats that are never members: the manager's model, the human, and the mod itself. */
export const MANAGER = 'manager'
export const BOSS = 'boss'
export const OFFICE = 'office'

/** The pseudo work id of the onboarding order. */
export const ONBOARD = 'onboard'

/** The plugin's name: tools are `mcp__crew__<name>`, state keys live under it. */
export const PLUGIN = 'crew'

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/** How a member's run is launched (PROTOCOL 8). `null` means "leave the flag out". */
export type MemberSettings = {
  model: string | null
  effort: Effort | null
  permissionMode: string
  /** Comma list for `--tools`; null = the engine's default tool set (then the messaging/scheduling tools are disallowed). */
  tools: string | null
  /** Load user-scope settings and plugins. Off adds `--setting-sources project,local`. */
  userSettings: boolean
  /** Load MCP servers. Off adds `--strict-mcp-config`. */
  mcp: boolean
  /** Value for `--autocompact`, e.g. "200k". */
  autocompact: string | null
  /** May push and open pull requests. Off puts the no-push variables in the run's environment. */
  push: boolean
  /** What the seat may spend in one calendar month of the boss's own clock, in US dollars; null = no limit. */
  limit: number | null
  /** How full its conversation may get before the office compacts it between two jobs: a whole percentage (10 to 95) of where the engine would compact it; null = the team's growth rule alone. */
  compactAt: number | null
}

export type Member = {
  name: string
  kind: 'service' | 'custom'
  /**
   * Absolute: where its runs start. A custom member's desk folder inside the office (`<office>/members/<name>`: worked
   * out from the office at every load and never stored; a desk below `desks/` is as the file says). A service hired
   * into a copy (`source`): `worktree` joined with `owns`, worked out from the office at every load and never stored.
   * A service of an office made before copies: the boss's own repo, links resolved, as the file says.
   */
  root: string
  sessionId: string
  /** 2-4 letters, unique in the crew for good; prefixes this member's message ids. */
  tag: string
  hiredAt: number
  /** False until the first run produced a result: the first run uses `--session-id`, later ones `--resume`. */
  started: boolean
  /** The boss put the seat on hold: mail queues, nothing runs. */
  paused: boolean
  /** A custom member's job, in the boss's words. */
  job?: string
  /** Overrides of the kind's defaults. */
  settings: Partial<MemberSettings>
  /**
   * A service hired into a copy: the boss's repo (its main working tree) that the copy is a git worktree of. Absent
   * for a custom member and for a service of an office made before copies, which works in the folder `root` names.
   */
  source?: string
  /** With `source`: the path inside the repo this member was hired for, written with `/`; `''` = the whole repo. */
  owns?: string
  /** With `source`: the branch the hired folder had checked out, which work branches are cut from; `''` = none (detached). */
  base?: string
  /** With `source`: files git does not track that the boss had copied into the copy, relative to `owns`; copied again when the copy is made anew. */
  bring?: string[]
  /** With `source`: the copy, `<office>/members/<name>/repo`. Worked out from the office at every load, never stored. */
  worktree?: string
  /**
   * With `source`: the working tree of the boss's own that the hire was typed in, when that is one of his linked
   * worktrees and not `source` itself. What the hire named as not in the copy lies there, so files are listed and
   * brought from there for as long as that folder exists.
   */
  tree?: string
}

export type Work = { id: string; title: string; openedAt: number; closedAt: number | null; extraBudget: number }

export type Policy = {
  maxChars: number
  maxReportChars: number
  maxOrderChars: number
  askBudgetPerPair: number
  maxOpenAsksPerPair: number
  tellBudgetPerPair: number
  escalateBudget: number
  orderBudget: number
  workMessageBudget: number
  managerHoldMs: number
  askPatienceMs: number
  maxParallel: number
  maxBatch: number
  maxBatchChars: number
  maxAttachChars: number
  triage: boolean
  compactAboveTokens: number
  retryMs: number
  runTimeoutMs: number
}

/** `<office>/crew.json`. Written only by the office. */
export type CrewFile = {
  v: 1
  product: string
  createdAt: number
  /**
   * `limit`: what the manager's own session may spend in one calendar month, in US dollars; absent = no limit.
   * `compactAt`: a whole percentage (10 to 95) of its window; a turn that ends at or above it is followed by a
   * compaction. Absent = the engine's own autocompact decides.
   */
  manager: { sessionId: string; readRepos: boolean; limit?: number; compactAt?: number }
  defaults: { service: MemberSettings; custom: MemberSettings }
  policy: Policy
  /** Path of a service's own document, relative to its root. */
  serviceDoc: string
  /** Explicit path of the `claude` executable; null = find it. */
  claudePath: string | null
  /** How a terminal is started for a member's own window: an argument list with `{script}`, `{dir}` and `{name}`. Absent or null = the platform's own way. */
  terminal?: string[] | null
  members: Member[]
  /** Names and tags of fired members: never given out again. */
  retired: { name: string; tag: string }[]
  works: Work[]
  nextWork: number
  /** Added to the budget of every `day:` scope (`/crew budget today +n`); absent = 0. */
  dayExtra?: number
}

// ---------------------------------------------------------------------------------------------------------------
// Mail
// ---------------------------------------------------------------------------------------------------------------

export type ReportStatus = 'done' | 'blocked' | 'partial'
export type Category = 'architecture' | 'contract' | 'blocked' | 'scope'

/** One line of an outbox file (PROTOCOL 3). */
export type Envelope = {
  /** The owner's tag followed by `n` in decimal: `or12`. */
  id: string
  /** The owner's own counter; grows by one per line the owner writes. */
  n: number
  ts: number
  from: string
  to: string
  kind: Kind
  text: string
  work?: string
  /** The id this answers: reply, bounce, report (the order). */
  re?: string
  status?: ReportStatus
  category?: Category
  force?: boolean
  /** order: office-relative files whose text is put into the recipient's prompt. */
  attach?: string[]
  /** order: colleagues whose cards are put into the recipient's prompt. */
  with?: string[]
  /** Written by the office in the name of `from`. */
  auto?: boolean
  /** notice: goes to the manager at once. */
  urgent?: boolean
  /**
   * The office's note about work the boss did with a member in its own window. Written by the office alone. Such mail
   * never makes a hand-over due and is outside every count: it rides on the boss's next prompt or the next hand-over.
   */
  ride?: boolean
}

/** What a tool call or the office hands in before the id, counter, time and inferred fields exist. */
export type Draft = Omit<Envelope, 'id' | 'n' | 'ts' | 'to'> & { to?: string; colleague?: string }

/** A draft that passed inference: the recipient is known. */
export type Ready = Draft & { to: string }

export type Verdict = { ok: true; draft: Ready } | { ok: false; reason: string }

// ---------------------------------------------------------------------------------------------------------------
// Ledger: what the office knows about mail (PROTOCOL 4, 5)
// ---------------------------------------------------------------------------------------------------------------

/** Something that waits for an answer. */
export type OpenItem = {
  id: string
  kind: 'order' | 'ask' | 'escalate'
  from: string
  to: string
  work?: string
  scope: string
  ts: number
  /** First line of the text, at most 80 chars. */
  first: string
  /** When the recipient's model read it (it was in a batch whose run or turn succeeded); absent until then. */
  deliveredAt?: number
  reminded: boolean
  /** order only: the latest report on it said so and it stays open. */
  state?: 'blocked' | 'partial'
  /** order only: when the report that set `state` was written. Mail sent before it does not clear the state. */
  stateAt?: number
  /** order only: ids of the open orders this one replaced, oldest first, back to the newest one the member had read. */
  replaces?: string[]
  /** Start of the first run that carried it, even one that failed: `deliveredAt` is never later than this. */
  handedAt?: number
}

export type ScopeStats = {
  /** Envelopes in the scope. */
  total: number
  /** Asks between two seats, both directions; key `a|b` with the names sorted. */
  asks: Record<string, number>
  /** Tells one way; key `from>to`. */
  tells: Record<string, number>
  escalations: Record<string, number>
  /** Orders per member. */
  orders: Record<string, number>
  /** The message budget ran out; only reports and replies pass until the boss raises it. */
  paused: boolean
}

/** `<office>/.crew/ledger.json`. Written only by the office; members read it to validate a send. */
export type Ledger = {
  v: 1
  at: number
  /** Highest `n` taken from each outbox; key = the outbox's owner. */
  seq: Record<string, number>
  open: OpenItem[]
  scopes: Record<string, ScopeStats>
  /** Ids of orders that were closed by a `done` report, newest last, at most 200 (a late report is matched against them). */
  doneOrders: string[]
}

// ---------------------------------------------------------------------------------------------------------------
// The office's own state
// ---------------------------------------------------------------------------------------------------------------

export type SeatStats = {
  runs: number
  costUsd: number
  tokensIn: number
  tokensOut: number
  /** Size of the conversation at the end of the last run, in tokens. */
  contextTokens: number
  /** The context window of the model its last run ran on, in tokens; absent until a run reported one. */
  contextWindow?: number
  /** Conversation size right after the first request, or after the last compaction: what compaction is measured from. */
  baseline: number
  lastRunAt: number
  /** Failed runs in a row. */
  attempts: number
  /** The last failure, while `attempts` > 0. */
  lastError?: string
  /** Ids of the batch its last failed run carried: a batch that holds one of them goes "again". */
  lastBatch?: string[]
  /** Error hold: one line the pane shows. Cleared by the boss pressing run. */
  hold?: string
  /** Value of `HostFile.directory` when this seat last got the directory in a frame. */
  directorySeen: number
  /** The transcript was lost: the next run starts the conversation again under the same id. */
  fresh?: boolean
  /** The boss cleared the seat: its conversation is a new one that has not been told its open orders yet. It leaves where a run succeeded. */
  cleared?: boolean
  /** Id of the newest order this seat reported `done`. */
  doneOrder?: string
  /** Value of `doneOrder` when it was last compacted. */
  compactedFor?: string
  /**
   * The running total of the seat's conversation that the books cover (a session's cost is one growing figure): what
   * a later total holds beyond it was spent where the office did not see it. Absent: the books have not seen this
   * conversation's total yet, and what it cost before is not theirs to book.
   */
  sessionUsd?: number
  /** The manager's seat: the conversation `sessionUsd` is of. It changes without the office (`/clear`); a member's is the office's own to change. */
  sessionId?: string
  /** Its last run (the manager: its last turn) was stopped at the spend limit, between two steps. It leaves at the next run that is not, or at the manager's next turn. */
  cut?: 'limit'
}

/** What one seat spent in one calendar month of the machine's own clock, in US dollars. */
export type MonthSpend = {
  /** `YYYY-MM`; '' before the office has looked at the calendar once. */
  month: string
  seats: Record<string, number>
}

/**
 * How spend came about. `run`: a mail run. `compact`: a compaction. `turn`: a turn of the manager. `window`: a turn the
 * boss had with a member in its own window. `unseen`: found in a conversation's running total, spent where the office
 * did not see it (a run that ended without a result, a compaction typed by hand, an agent that ended after its turn).
 */
export type SpendKind = 'run' | 'compact' | 'turn' | 'window' | 'unseen'

/** One line of the spend log, `<office>/.crew/spend/<YYYY-MM>.jsonl`. Written only by the office. */
export type SpendLine = {
  ts: number
  seat: string
  kind: SpendKind
  /** The distinct works of the run's batch; empty for every other kind. */
  works: string[]
  /** The model's id as the engine names it; '' when it is not known. */
  model: string
  /** Input, cache creation and cache read together. */
  in: number
  out: number
  /** At full precision: figures are rounded where they are shown. */
  usd: number
}

/**
 * What the engine says the manager's session has cost and holds at one moment (the wiring reads `$.session.usage()`).
 * `usd` is the session's running total, null when the engine names none; the context figures are 0 when it has none.
 * `tokensIn` and `tokensOut` are what the turn that just ended counted, when one did.
 */
export type Reading = { sessionId: string; usd: number | null; contextTokens: number; contextWindow: number; model: string; tokensIn?: number; tokensOut?: number }

/** `<office>/.crew/host.json`. Written only by the office. */
export type HostFile = {
  v: 1
  ledger: Ledger
  /** Mail routed and not yet read by the recipient; key = recipient seat (`manager` included). */
  pending: Record<string, Envelope[]>
  /** Mail a seat sent during a run or turn that has not ended; key = the sender. Moves to `pending` when it ends. */
  outgoing: Record<string, Envelope[]>
  /** Ids of the batch a member is running with; an entry found at office start is a run that was cut off. */
  inflight: Record<string, string[]>
  seats: Record<string, SeatStats>
  /** Spend per work id. */
  works: Record<string, { costUsd: number }>
  /** What each seat spent in the current calendar month: what a spend limit is judged by. The log under `.crew/spend/` is the record. */
  spend: MonthSpend
  /** Members hired whose onboarding report has not arrived. */
  onboardPending: string[]
  /** Goes up whenever the roster or a card changes. */
  directory: number
  /** `directory` when the manager was last told to update ARCHITECTURE.md. */
  archSynced: number
  /** A hire happened since the last sync: the next sync notice may start a manager turn of its own. */
  hiredSinceSync: boolean
  /** Manager session ids that got the manager rules as prompt context (only where the rules are not part of the system prompt; the wiring puts them there). */
  briefed: string[]
  /** The latest envelopes taken in, newest last, at most 40 (the pane's Mail tab). */
  mail: MailLine[]
  /** Size of each outbox file when last read; key `<owner>/<UTC-day>`. */
  sizes: Record<string, number>
  /** Things the boss was already told once (`pause:W-3`, `fail:orders`, `elsewhere:orders`, `stuck:or12`). */
  told: string[]
  /** The highest `n` of a member's window lines (`.crew/window/<seat>.jsonl`) that the books hold; key = the seat. */
  windows: Record<string, number>
  /** Seats a compaction is running for: set when it starts, cleared when it is settled. With `inflight` it tells a member's own window that the office is using the seat. */
  compacting: string[]
}

/** What lives only in memory. */
export type Runtime = {
  /** Seats with a run in progress. */
  running: Record<string, { startedAt: number; activity: string; compact: boolean; batch: string[]; asked?: boolean }>
  /** Seats whose session id is live in another process; undefined = the check failed (nobody is able). */
  elsewhere: string[] | undefined
  /** A main-loop turn of the manager is running. */
  managerBusy: boolean
  /** Who started the manager's current (or last) turn. */
  turnOrigin: 'boss' | 'office'
  /** Ids handed to the manager's model and not yet confirmed as entered. */
  submitting: string[]
  /** Earliest time a failed seat may run again. */
  retryAt: Record<string, number>
  /** Why the office is not working (unreadable file, another office holds the folder, `claude` not found); undefined = working. */
  halted?: string
  /** Members whose own window is open (a fresh beat of their session) or was just asked for and has yet to report. Such a seat is not run. */
  windows: Record<string, 'opening' | 'open'>
  /** When the boss asked for a member's window that has not reported back yet; key = the seat. */
  opening: Record<string, number>
  /** Seats the boss asked to compact now: compacted before anything else is run for them. Memory only: a restart forgets it. */
  compactAsked: Record<string, true>
}

// ---------------------------------------------------------------------------------------------------------------
// A member's own window (direct talk)
// ---------------------------------------------------------------------------------------------------------------

/** Store key `window:<key(office)>:<seat>`: the beat a member's own session keeps while the boss has it open. */
export type WindowBeat = { sessionId: string; at: number; open: boolean }

/**
 * One line of `<office>/.crew/window/<seat>.jsonl`: a turn the boss had with a member in its own window. Written only
 * by that session; the office books it. `n` only grows. `usd` is the turn's cost, `total` the session's running one.
 */
export type WindowLine = {
  n: number
  ts: number
  sessionId: string
  usd: number
  total: number
  /** Input, cache creation and cache read together. */
  in: number
  out: number
  model: string
  /** The conversation's size after the turn, and the model's window; 0 when unknown. */
  context: number
  window: number
  /** The turn changed files (it edited one, or ran a command that is not a reading one). */
  changed: boolean
  /** The start of the member's answer. */
  text: string
  /** Git's words, asked only for a turn that changed something; '' when git was not asked or has none. */
  branch: string
  commit: string
  /** The count of `git status --porcelain`; null when git was not asked or did not answer. */
  files: number | null
}

/** Where a member's window script runs. `wsl`: Linux under Windows, where no terminal can be started. */
export type Platform = 'windows' | 'mac' | 'linux' | 'wsl'

// ---------------------------------------------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------------------------------------------

/** `<office>/cards/<seat>.json`: all that colleagues know about a seat. */
export type Card = {
  name: string
  kind: 'service' | 'custom'
  purpose: string
  stack: string
  owns: string[]
  provides: string[]
  consumes: string[]
  askMe: string[]
  updatedAt: number
}

// ---------------------------------------------------------------------------------------------------------------
// Scheduler
// ---------------------------------------------------------------------------------------------------------------

export type PlanInput = { now: number; crew: CrewFile; host: HostFile; runtime: Runtime }

export type Action =
  /** Wake a member with a batch. `again`: sent a second time after a cut-off run. `fresh`: start the conversation anew. */
  | { do: 'run'; seat: string; batch: Envelope[]; again: boolean; fresh: boolean }
  | { do: 'compact'; seat: string }
  /** Hand these envelopes of the manager's queue to its model. */
  | { do: 'manager'; batch: Envelope[] }
  /** The office writes an envelope to its own outbox (nudge, notice, auto reply, auto report). */
  | { do: 'write'; draft: Ready }
  /** Set `reminded` on these open items. */
  | { do: 'remind'; ids: string[] }
  /** Take these envelopes out of a seat's queue unread (their recipient is gone, or they were answered by the office). */
  | { do: 'drop'; seat: string; ids: string[] }
  /** Tell the boss once (toast + notification); `key` goes into `HostFile.told`. */
  | { do: 'tell'; key: string; text: string }
  /** Mark the roster/cards as synced with the manager. */
  | { do: 'synced' }
  /** Note that this seat was compacted for its newest done order. */
  | { do: 'compacted'; seat: string }

/** How a run ended. */
export type RunOutcome = {
  ok: boolean
  /** The run's final text. */
  text: string
  /** Why it failed: the result's error text, stderr tail, or a word of our own (`timeout`, `stopped`, `no mod`, `cannot start`). */
  error?: string
  costUsd: number
  tokensIn: number
  tokensOut: number
  contextTokens: number
  denials: string[]
  /** `system/init` listed this plugin and its send tool. */
  modLoaded: boolean
  /** The conversation's running total as the result reports it (`total_cost_usd`): every wake so far, not this one alone. 0 without a result. */
  sessionUsd: number
  /** The model `system/init` names; '' when no init was seen. */
  model: string
  /** That model's context window in tokens, as the result reports it; 0 when unknown. */
  contextWindow: number
}

/** What to do about a failed run (PROTOCOL 6, Failures). */
export type FailureMove = 'fresh' | 'resume' | 'retry' | 'hold'

// ---------------------------------------------------------------------------------------------------------------
// The port to the machine. `src/io/sys.ts` builds it from the engine's `$`; tests build one in memory.
// ---------------------------------------------------------------------------------------------------------------

export type DirEntry = { name: string; kind: 'file' | 'dir' | 'other'; size: number; mtimeMs: number }

export type Chunk = { stream: 'stdout' | 'stderr'; text: string }

/** A started child. `chunks` ends when the child does; `stop()` ends the child. */
export type Child = { chunks: AsyncIterable<Chunk>; exit: Promise<{ code: number | null }>; stop: () => void }

export type Sys = {
  now: () => Promise<number>
  /** Text of a file with BOM stripped and line endings as `\n`; undefined when it is missing or cannot be read. */
  read: (path: string) => Promise<string | undefined>
  /** Writes the whole file, making parent folders. */
  write: (path: string, text: string) => Promise<void>
  /** Entries of a folder; empty when it is missing. */
  list: (path: string) => Promise<DirEntry[]>
  /** What a path is, with links resolved: its real path and kind; undefined when nothing is there. */
  real: (path: string) => Promise<{ path: string; kind: 'file' | 'dir' | 'other' } | undefined>
  /** Runs a command to its end. Never rejects: a command that cannot start answers code -1 and the reason in `stderr`. */
  exec: (argv: string[], opts?: { cwd?: string; timeoutMs?: number }) => Promise<{ code: number; stdout: string; stderr: string }>
  spawn: (req: { argv: string[]; cwd: string; env: Record<string, string>; input: string }) => Child
  storeGet: (key: string) => Promise<unknown>
  storeSet: (key: string, value: unknown) => Promise<void>
  /** Every key the store holds. */
  storeKeys: () => Promise<string[]>
  /** One small-model classification; undefined when it could not be made. */
  classify: (text: string, labels: string[]) => Promise<string | undefined>
  /** A line for the debug log. */
  log: (text: string) => void
  /** Resolves after `ms` (the runtime's own timer). */
  sleep: (ms: number) => Promise<void>
  /** The user's home folder, when the environment names one. */
  home: string | undefined
}
