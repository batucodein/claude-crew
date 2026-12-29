import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer, TurnUsage } from 'claude-code'

import { ASK_ENDED, NO_AGAIN, NO_TERMINAL, askFailure, askLabels, clearAsk, commandAnswer, commandAsk, compactAsk, dismissed, dropAsk, ownAsk, syncLabels, syncPicked, unasked } from '../src/core/asks'
import type { Ask } from '../src/core/asks'
import { DUST, contextPercent } from '../src/core/books'
import { CHANGE_REFUSALS, COMMAND_REFUSALS, HELP, TYPED_BY_BOSS, after, asksFirst, bringFile, commandFailed, deskHead, modelsOwnCall, ranLine, readCommand, readFire, readHand, readHire, readMove, readNote, readNotes, readSubmanager, silentRun, typedByPerson } from '../src/core/commands'
import type { CommandRead, NotHis } from '../src/core/commands'
import { amountRefusal, limitOf, remoteEnv } from '../src/core/config'
import { CLOSING_WORD, COPY_SESSION, DEV_TOOLS, LIMIT_CUT, MANAGER_TOOLS, MEMBER_TOOLS, NESTED_SESSION, NOT_SENT, SUB_TOOLS, managerRules } from '../src/core/frames'
import type { ToolSpec } from '../src/core/frames'
import type { AllowAsked } from '../src/core/gear'
import { changesFiles, guardTool } from '../src/core/guard'
import { brokenLine, promptOf, wayOut, withMail, withOrdered, withTurn, withTyped, withoutTyped } from '../src/core/golive'
import { hookedLine, whomText } from '../src/core/harness'
import { HOOKS_CLOSED, ownTool, whenBroken } from '../src/core/hooks'
import { SHUT } from '../src/core/kit'
import type { KitFile } from '../src/core/kit'
import { isLiveFolder, rescueFile, shortId } from '../src/core/live'
import { ownLoop } from '../src/core/loop'
import type { OwnLoop } from '../src/core/loop'
import { basename, dirname, join as joinPath, key } from '../src/core/paths'
import { PERMISSION_IDS, startMay } from '../src/core/permissions'
import { FIRE, pasteLine } from '../src/core/remove'
import { clip, oneLine, uuid, words } from '../src/core/text'
import { JOIN_WINDOW_MS, SAME_MOMENT_MS, begunWith, holds, plain, seen } from '../src/core/typed'
import type { Seen } from '../src/core/typed'
import { MANAGER, PLUGIN } from '../src/core/types'
import type { GearRow, OpenBook, PaneUi, Reading, Sys, TurnNote, View } from '../src/core/types'
import { OFFICE_ELSEWHERE, statusLine, statusText, windowText } from '../src/core/view'
import { TERMINAL_MS, WINDOW_BEAT_MS, terminalStarted } from '../src/core/window'
import { push, startFailed } from '../src/host/change'
import type { ChangeDeps } from '../src/host/change'
import { createOffice } from '../src/host/host'
import type { SessionGear } from '../src/io/gear'
import type { Office } from '../src/host/host'
import type { NoteTurn } from '../src/host/notes'
import { callFor, changedSince, crewAsk, crewsText, deleteCrew, halfQuestion, isCrewName, lookAtCrew, resumeDelete } from '../src/host/remove'
import { defaultOffice, initOffice, knownCrews, officeLauncher, openOffice } from '../src/host/setup'
import { checksOf } from '../src/io/checks'
import type { Checks } from '../src/io/checks'
import { codeOf, deliveredAt } from '../src/io/code'
import { createHooks } from '../src/io/hooks'
import type { Hooks } from '../src/io/hooks'
import { isOwnKit, jobOf, seatOfJob } from '../src/io/job'
import type { Job } from '../src/io/job'
import { liveOf } from '../src/io/live'
import { appendHookLine, held, lookupSeat, newLoad, officePaths, registerSeat } from '../src/io/office'
import { realPaths } from '../src/io/real'
import { dropMemberEnv, giveMemberEnv, jobFolder, kitEnv, sysOf, takeSeatEnv } from '../src/io/sys'
import { platformOf, pluginFlag } from '../src/io/window'
import { heldServer, judgePlugin, listedSkills, takeKit } from '../src/member/kit'
import { createMember } from '../src/member/member'
import type { MemberSide } from '../src/member/member'
import { notesActs } from '../src/ui/books'
import { fieldKey, pickerKey, rowKey, titleKey } from '../src/ui/keys'
import type { RowKind } from '../src/ui/keys'
import { drawPane } from '../src/ui/pane'
import type { PaneActions } from '../src/ui/pane'
import { placeActs } from '../src/ui/places'
import type { PlacesPort } from '../src/ui/places'
import { keysIn, ringIn } from '../src/ui/ring'
import type { Ring } from '../src/ui/ring'
import { keptFirst, rightsActs } from '../src/ui/rights'
import type { Hand, RightsPort } from '../src/ui/rights'

// The wiring: engine events in, the office (manager session) or the member side (a member's session) called, the pane
// drawn. Rules are in docs/PROTOCOL.md; nothing here decides anything about mail.
//
// A session is one of three things, decided at `session.start` (PROTOCOL 1): the manager (its mod is the office), a
// member, or inert. An inert session costs a few environment reads and one look into the registry (one read of a file
// that is not there, and of the store an older Crew kept), and has one command.

const PANE = 'crew'
/** The longest that a press in the pane waits for the drawing of the one before it. */
const HAND_MS = 500
/** How long the pane stays as it is before the keyboard is put back on its button. Three times, since nothing tells when a drawing is up: at once, a moment later, and for a busy computer. Too early does nothing. */
const SETTLE_MS = [10, 50, 250] as const
const TOOL = `mcp__${PLUGIN}__`

// What the pane draws. The office replaces `view` whenever something changes; `pane` is where the boss is in it.
const viewAtom = atom({ plugin: 'crew', key: 'view' } as const, null as View | null, { shape: 'view-17' })
const paneAtom = atom({ plugin: 'crew', key: 'pane' } as const, { tab: 'team', seat: '', typing: '', amount: '', turn: 0, work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [], book: '', note: '', picking: null, naming: false, older: 0, leaf: 0 } as PaneUi, { shape: 'pane-9' })
// What the boss can give a member, as the office last read it for the pane; null until they open a list of it.
const gearAtom = atom({ plugin: 'crew', key: 'gear' } as const, null as GearRow[] | null, { shape: 'gear-1' })
// The book that stands open in the tab `notes`, with its name in it; null while none does, or while it is read (`readBook`).
const notesAtom = atom({ plugin: 'crew', key: 'notes' } as const, null as OpenBook | null, { shape: 'notes-1' })
// What tells this process's office from any other on the same folder (PROTOCOL 1 One office). Kept in the session's
// state: a hot reload finds it again, another process that opened the same conversation has its own. A `/clear`
// empties that state: `afterClear` puts it back.
const nonceAtom = atom({ plugin: 'crew', key: 'nonce' } as const, '', { shape: 'nonce-1' })
// This session has had a terminal: a load of the code that begins when nobody sees the session any more finds it here
// (`hidden`). A `/clear` empties it, as it does the nonce.
const terminalAtom = atom({ plugin: 'crew', key: 'terminal' } as const, false, { shape: 'terminal-1' })

// What he typed last in this conversation, and whether the turn that runs holds a prompt of his: a load of the mod's
// code in the middle of a turn finds here what the load before it knew (docs/PROTOCOL.md 18). Another conversation
// begins with nothing: the engine empties the session's state at a `/clear`, and `forget` does at any other change.
const NOTHING_TYPED: TurnNote = { typed: [] }
const turnAtom = atom({ plugin: 'crew', key: 'turn' } as const, NOTHING_TYPED, { shape: 'turn-1' })

type Role = 'inert' | 'manager' | 'member'

// The arguments a crew tool call may carry: everything else on the event is the engine's.
const TOOL_KEYS = ['kind', 'text', 'to', 're', 'work', 'status', 'category', 'force', 'attach', 'with', 'colleague', 'of', 'purpose', 'stack', 'owns', 'provides', 'consumes', 'ask_me', 'action', 'title', 'period', 'command', 'change', 'note', 'says', 'why', 'where', 'for', 'replaces', 'read', 'drop', 'accept', 'refuse', 'what', 'said'] as const

function crewInput(e: object): Record<string, unknown> {
  const from = e as Record<string, unknown>
  const input: Record<string, unknown> = {}

  for (const key of TOOL_KEYS) if (from[key] !== undefined) input[key] = from[key]

  return input
}

/** A tool call's own arguments: the event without what the engine put beside them. */
function argsOf(e: object): Record<string, unknown> {
  const { tool: _tool, tool_use_id: _id, agentId: _agent, requestMeta: _meta, consent: _consent, ...args } = e as Record<string, unknown>

  return args
}

/**
 * The origins a row can have that holds a prompt of the boss's own: typed at the terminal, sent from his phone, or
 * written to the stdin of the session he runs with `-p` (stamped `sdk` where prompts enter, and `unclassified` on the
 * row: measured). A peer, a task's notification, a plugin, a schedule and a channel are not him. `unclassified` is
 * also what the engine stamps on anything it cannot place, so a row alone proves nothing (see `join`).
 */
const BOSS_ROWS: ReadonlySet<string> = new Set(['composer', 'bridge', 'sdk', 'unclassified'])

/** The text of a stored row. */
function textOf(content: readonly { type: string; text?: unknown }[]): string {
  return content.flatMap(block => (block.type === 'text' && typeof block.text === 'string' ? [block.text] : [])).join('\n')
}

/** What a member reads in place of the engine's notification about a background task its last run left behind. */
const ENDED_TASK = '(A background task of your last turn ended with that turn.)'

function specOf(tools: readonly ToolSpec[], name: string): { description: string; inputSchema: Record<string, unknown> } {
  const spec = tools.find(one => one.name === name)

  return { description: spec?.description ?? name, inputSchema: spec?.inputSchema ?? { type: 'object', properties: {} } }
}

const CLOSED = 'The crew guard could not check this call; nothing was run.'

/** What one loaded module holds about its session. A reload starts over with a new one. */
/**
 * The keyboard in the pane (src/ui/ring.ts). `on`: the button it belongs on, and the place where the engine has it; undefined
 * while the pane does not have it, or has it on nothing of ours. `keys`: the buttons of the last drawing, in the order Tab
 * goes through them. `lost`: this code was loaded anew under a pane that may have it on any button. `settling`: a drawing moved
 * its button, and it is not put back for certain yet. `moving`: it is on its way, by a key the boss pressed or handed on by
 * a press, and nobody else moves it. `drawing` counts the drawings that moved its button, `kept` is the last one after which
 * it was put back, and `wake` calls whoever does that.
 */
type Keyboard = { on?: Ring; keys: string[]; lost: boolean; settling: boolean; moving: number; drawing: number; kept: number; wake: () => void }

type State = {
  role: Role
  sys: Sys | undefined
  /** Where work goes on that Esc in the prompt must not end: it began with the session. */
  loop: OwnLoop
  office: Office | undefined
  member: MemberSide | undefined
  /** The boss's hooks for the seat this session holds (G8); undefined in a session that holds none: there no hook runs. */
  hooks: Hooks | undefined
  /** A member run the office started (not a member session the boss opened by hand). */
  hosted: boolean
  cwd: string
  /** Prompts the office handed to the manager's model and whose turn has not started: such a turn is a mail turn. */
  mail: string[]
  drawing: boolean
  drawAgain: boolean
  /** What was last pushed to the pane and the status line: an unchanged view is not pushed again. */
  drawn: string
  status: string | undefined
  /** This load of the mod's code: a reload is another one, in the same process (PROTOCOL 1 One office). */
  load: string
  /** The manager: this process's nonce, as `nonceAtom` holds it (a `/clear` takes it away there). */
  nonce: string
  /** The conversation the role was decided for. Another id without a `/clear` before it means the boss switched conversations in this process (`/resume`). */
  decidedFor: string
  cleared: boolean
  /** A hosted member: the model's last step asked for exactly one tool call, so it has read the result of every other call it made. */
  alone: boolean
  /** A hosted member: this process has run a tool. A background task's notification that comes before that is about a task of an earlier run. */
  worked: boolean
  /** The manager: prompts of the boss's own that entered where prompts enter, with an origin the engine attests, and that no turn of their own has carried. */
  typed: Seen[]
  /** The manager: what the boss typed that is in the running turn of the main loop: an order that is sent in it keeps these words with its work item (PROTOCOL 21). */
  carried: string[]
  /** The manager: prompts the engine stored in a running turn (`queued_command` rows of an origin that can be the boss's). */
  stored: Seen[]
  /** The manager: prompts of such an origin the engine stored since the last turn began: those the next one begins with. */
  ahead: Seen[]
  /**
   * The seat's spend limit, as the turn in progress is held to it: what the session had cost when the main loop's
   * turn began (`base`) and what the seat had left of its limit then (`left`). It judges every step, a subagent's
   * too, until the next turn of the main loop begins: an agent can go on after the turn that started it has ended.
   * Undefined: the seat has no limit, or there is nothing to judge by.
   */
  meter: { base: number; left: number } | undefined
  /** The manager: a step of the main loop's turn in progress was answered with the cut. */
  cut: boolean
  /** The engine named no cost where a limit needed one: that is said once per process. */
  costless: boolean
  /** The terminal draws in the fullscreen layout, as the last command that ran here was told (fixed per session). Absent until one ran. */
  fullscreen?: boolean
  /** A person sits at the prompt (not a `-p` run), as the session's start said. */
  interactive: boolean
  /** A member's own window: the boss opened the member's session himself and sits at it (design E20, E21). Undefined in every other session. */
  window: Window | undefined
  /** What leaving a role still has under way (a member's own window: its beat that says closed, a line being written; the manager: the office's beat that gives the folder up): the session's end waits for it. */
  closing: Promise<void> | undefined
  /** The manager: the engine is compacting this conversation because the mod asked it to. One at a time. */
  compacting?: boolean
  /** The manager: the crew's lists were put back into the conversation in its last compaction. */
  putBack: boolean
  /** How many compactions the engine has under way that it told of (`session.compact`), a subagent's too. */
  compacts: number
  /** The manager: the last prompts the boss typed, whole: `turnAtom` keeps the start of each, and their words are looked for in all of it. */
  whole: string[]
  /** The pane: which reading of the open book is the newest, and what the view said of the books when it was made. */
  shelf: { turn: number; seen: string }
  /**
   * This session has no seat and does no work: every step is answered here with this line, and `/crew` makes nothing.
   * It was started from inside a member's run (it carries the run's mark), or it is a background session with a
   * member's kit (`COPY_SESSION`). Kept for the process.
   */
  idle?: string
  /** This session is a background session of the engine's, of the conversation `id`; `from`: where that one was moved from (src/io/job.ts). Read once, at the start: the engine's note of it is gone after the first turn. */
  job?: Job & { id: string }
  /** This session has had a terminal; and since when it draws on no surface at all (`hidden`). */
  terminal: boolean
  hiddenAt: number | undefined
  /** The manager: the text of a prompt that was dropped at its spend limit and taken out of the prompt box (`shelve`). */
  shelved?: string
  /**
   * The manager: a prompt of the boss's own is in the main loop's running turn. Only positive evidence sets it: at the
   * turn's start, a prompt he typed that the turn's text holds (and the turn is not the office's hand-over); or his
   * typed prompt folded into the turn (`join`). False at every start of a turn before that is looked at, and at its
   * end. The office's `turnOrigin` says `boss` for every turn it did not start itself, a schedule's and a background
   * task's too: the tool `command` runs nothing without this.
   */
  his: boolean
  /** The manager: how many turns of the main loop have started. A question answered under another count belongs to a turn that has ended. */
  turns: number
  /** The manager: the boss said no to a question of the tool `command` (or it was rejected) since his last prompt: no other is put. */
  saidNo: boolean
  /** The manager: when that no was said (the machine's clock); a prompt typed before it does not lift it. */
  saidNoAt: number
  /** The manager: the questions of the tool `command` in the running turn, one after the other, and what ends their wait when the turn ends. */
  chain: Chain | undefined
  /** The manager: what the boss's last press in the pane's tab `permissions` gave, for a second press on the same line to take back. */
  rights: RightsPort['memo']
  /** The manager: the last box of a submanager's members that was pressed, for a second press on it to take back. */
  places: PlacesPort['memo']
  /** The pane: the last press that hands the keyboard on. It is over once the button it asks for is drawn and has it. */
  handing?: Promise<void>
  /** The questions of the pane that stand open, by their text (`asked`). */
  questions: Set<string>
  keyboard: Keyboard
  /** What Crew has under way in this session that a load of new code would cut off: commands, tool calls, questions, prompts on their way in. */
  open: number
  /** A prompt of his has entered and its turn has not begun: called when it has. */
  landed: (() => void) | undefined
  /** This load of the code began in the middle of a turn of the main loop: its end may have gone by unseen. */
  midTurn: boolean
  /** One pair of checks for the whole session (src/io/checks.ts). */
  checks: Checks | undefined
  /** Where the delivered Crew lies, and whether this code is it, in a session that was loaded from a live folder. */
  origin: { source?: string; delivered: boolean } | undefined
  /** The version this load of the code is, where it came from a live folder. Read once, first of all: hooks.json may name another one a moment later. */
  mine: string | undefined
  /** The start of this load, while it is under way (`started`), and when it began. */
  starting: Promise<void> | undefined
  startedAt: number
  /** What was assigned to the member this session is, for what is held back while it loads (`kitOf`); undefined in it: no member's session. Asked once for each load of the code. */
  kit: Promise<KitFile | undefined> | undefined
  /** The seat's variables as `begin` takes them out of the environment: whoever looks for them after that finds them here. */
  taken: ReturnType<typeof takeSeatEnv> | undefined
  /** Which calls of a tool came to run, for the boss's hooks after it (`beneathStopped`); and the shell line of each call that waits for its end, as the boss's guards judged it. */
  calls: { told: boolean; ran: Set<string>; stopped: Set<string>; judged: Map<string, string> }
  /** Why the start of the manager's session failed: what `/crew` answers when there is no office. */
  broken: string | undefined
}

/** The questions of one turn: `tail` settles when the last one in line is answered, `ended` when the turn ends. */
type Chain = { turn: number; tail: Promise<void>; ended: Promise<void>; end: () => void }

/**
 * What a member's own window keeps going while the session holds the seat: its beat in the registry, the team in its
 * pane, the line of each turn. A run the office started has none of it.
 */
type Window = {
  side: MemberSide
  /** The beat, every 30 s; and the look at the team every 3 s, which runs only while the pane is placed. */
  beat: Timer | undefined
  watch: Timer | undefined
  looking: boolean
  /** The team as it was last read: what the pane draws and `/crew status` prints. */
  view: View | undefined
  /** What the session had cost when the main loop's turn in progress began (null: the engine named none); undefined between turns. */
  base: number | null | undefined
  /** A tool call since the last line may have changed files. */
  changed: boolean
  /** The session's total as the last line that was written names it: the books and the lines cover its cost up to there. */
  covered: number | undefined
  /** The lines being written, one after the other. */
  writing: Promise<void>
  /** The seat is left: the timers end, the status line goes, the beat says closed. Resolves when that and the last line are written; never rejects. */
  stop: () => Promise<void>
}

/** A call as one text, whatever order its arguments stand in: the boss's guards judged this one, or another. */
function callText(tool: string, input: Record<string, unknown>): string {
  return JSON.stringify([tool, Object.entries(input).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))])
}

/** The tools that hand a line to a shell. A line of a skill that runs as the skill is started is announced by `tool.check` alone. */
const SHELLS: ReadonlySet<string> = new Set(['Bash', 'PowerShell', 'Monitor'])

/** How often a member's own window reads the team again while its pane is placed (design E21). */
const WATCH_MS = 3000

/**
 * What the engine says this session has cost and holds: the manager's own figures for the books (its context on its
 * row, its spend in the month's record). `turn`: what the turn that just ended counted, where one did. Never rejects:
 * the hooks that ask have no catch of their own. Where the engine names no cost, or cannot be asked, `usd` is null:
 * the office books nothing then, and says so once.
 */
async function readingOf($: EngineInterface, turn?: TurnUsage): Promise<Reading> {
  const figure = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0)
  const reading: Reading = { sessionId: '', usd: null, contextTokens: 0, contextWindow: 0, model: '' }

  try {
    if (typeof turn?.model === 'string') reading.model = turn.model

    if (turn !== undefined && turn !== null) {
      reading.tokensIn = figure(turn.input_tokens) + figure(turn.cache_creation_input_tokens) + figure(turn.cache_read_input_tokens)
      reading.tokensOut = figure(turn.output_tokens)
    }

    reading.sessionId = await $.session.id()

    const { context, cost } = await $.session.usage()
    const usd = cost?.usd

    reading.contextTokens = figure(context.tokens)
    reading.contextWindow = figure(context.window)
    reading.usd = typeof usd === 'number' && Number.isFinite(usd) && usd >= 0 ? usd : null
  } catch {
    // What was read until then is handed over; the cost stays null.
  }

  return reading
}

/** What the session has cost so far; null when the engine names no cost or cannot be asked. Never rejects. */
async function costOf($: EngineInterface): Promise<number | null> {
  try {
    const usd = (await $.session.usage()).cost?.usd

    return typeof usd === 'number' && Number.isFinite(usd) && usd >= 0 ? usd : null
  } catch {
    return null
  }
}

/** The engine's own list of the session's MCP servers. */
const SERVERS = { plugin: 'engine', key: 'servers' } as const

/**
 * What only this session knows of what can be assigned to a member (PROTOCOL 19): the skills that are built into Claude
 * Code, and the connectors of claude.ai as `/mcp` names them. The breakdown is asked for as `summary`, which counts here
 * and sends no request. Undefined where the engine does not list the skills. Never rejects.
 */
async function sessionGear($: EngineInterface): Promise<SessionGear | undefined> {
  try {
    const { breakdown } = (await $.session.usage({ breakdown: 'summary' })).context

    if (breakdown === undefined) return undefined

    // A connector that is not in the list yet can be assigned all the same: its name says what it is.
    const servers = await $.state.get(SERVERS).then(
      ({ value }) => value ?? [],
      () => [],
    )

    return {
      skills: (breakdown.skills?.skillFrontmatter ?? []).filter(skill => skill.source === 'built-in').map(skill => skill.name),
      connectors: servers.filter(server => server.scope === 'claudeai' || server.name.startsWith('claude.ai ')).map(server => server.name),
    }
  } catch {
    return undefined
  }
}

/** How often a compaction of the manager's conversation is tried while the engine still refuses it, and how long between two tries. */
const COMPACT_TRIES = 3
const COMPACT_WAIT_MS = 1000
/** How long after a command has answered the compaction it asked for is made: the command's own hook has returned by then. */
const COMPACT_SOON_MS = 50

/**
 * The manager's own conversation is compacted (design E10): only this session's engine can do that, so it is the
 * wiring's to ask, where a member's compaction is a run the office starts. Refused while a turn runs. The reading
 * taken afterwards goes to the office: what the compaction cost is booked as `compact`, and the row shows the size
 * the engine reports (the live window has no figure of its own until the conversation answers again). `refused`:
 * the engine rejected the call, which it does while a turn is still running. `under`: a compaction the mod asked
 * for is under way, and its outcome is the answer to this one too. `limit`: the manager is at its spend limit (a
 * compaction is a request to the model like a turn: `text` is the line a prompt is dropped with). Never rejects.
 */
async function compactManager($: EngineInterface, st: State): Promise<{ text: string; refused?: true; under?: true; limit?: true }> {
  if (st.office === undefined) return { text: 'not ready' }
  if (st.office.input().runtime.managerBusy) return { text: 'manager is working' }
  if (st.compacting === true) return { text: 'manager: compacting', under: true }

  st.compacting = true

  try {
    const stopped = await st.office.limitDrop()

    if (stopped !== undefined) return { text: stopped, limit: true }

    st.putBack = false

    const done = await $.session.compact()

    if (done.skip !== undefined) return { text: `manager: not compacted: ${oneLine(done.skip, 120)}` }

    const reading = await readingOf($)
    const after = typeof done.tokensAfter === 'number' && Number.isFinite(done.tokensAfter) && done.tokensAfter > 0 ? done.tokensAfter : 0

    if (after > 0) reading.contextTokens = after

    st.office.reading(reading, st.putBack)

    const percent = after > 0 ? contextPercent(after, reading.contextWindow, null) : null

    return { text: `manager: compacted${percent === null ? '' : `, ${percent}%`}` }
  } catch (error) {
    return { text: `manager: not compacted: ${oneLine(error instanceof Error ? error.message : String(error), 120)}`, refused: true }
  } finally {
    st.compacting = false
  }
}

/**
 * The manager's conversation is compacted outside the hook that asked for it, and the boss is told how it ended: a
 * toast and a transcript line. The engine refuses a compaction while a turn runs, and the hook that asked may still
 * hold one for a moment: a refusal is tried again a few times, a moment apart. `quiet`: given up without a word when
 * the next turn has begun (that turn's own end asks again). Nobody waits for it. Never rejects.
 */
async function compactSoon($: EngineInterface, st: State, waitMs: number, quiet = false): Promise<void> {
  try {
    if (waitMs > 0) await st.sys?.sleep(waitMs)

    for (let tries = 1; ; tries++) {
      if (st.office === undefined || (quiet && st.office.input().runtime.managerBusy)) return

      const done = await compactManager($, st)

      // The one under way tells how it ended. At its limit a turn's own compaction is left out without a word: the
      // boss was told that the seat is stopped.
      if (done.under === true || (quiet && done.limit === true)) return

      if (done.refused !== true || tries >= COMPACT_TRIES) {
        $.ui.toast(done.text, { timeoutMs: 8000 })
        $.ui.log(done.text)

        return
      }

      await st.sys?.sleep(COMPACT_WAIT_MS)
    }
  } catch {
    // A wait the engine cancelled (a hot reload), a screen that is gone: nothing is left to say it on.
  }
}

/**
 * `/crew compact manager` and the pane's `compact` on the manager's row: what is answered at once. The engine refuses
 * a compaction from inside a command's own hook and from inside a press (it would compact under the turn the hook
 * holds): it is made when the caller has answered, and how it ended is a line of its own. Never rejects.
 */
async function compactAsked($: EngineInterface, st: State): Promise<string> {
  if (st.office === undefined) return 'not ready'
  if (st.office.input().runtime.managerBusy) return 'manager is working'

  // At its spend limit the manager's session makes no request, and a compaction is one.
  const stopped = await st.office.limitDrop()

  if (stopped !== undefined) return stopped

  void compactSoon($, st, COMPACT_SOON_MS)

  return 'manager: compacting'
}

/**
 * A question of the pane, put to the boss in the engine's dialog with `labels` as its answers (two to four): what he
 * answered, a label or a text of his own, or undefined for a dialog he closed. A question that could not be put to
 * him is said in a toast (`undone`: what was not done, as `orders: not compacted`) and is undefined too. Never rejects.
 * One that stands open is not put again: of two quick presses the second would ask behind the first, and by then nobody
 * knows any more where the keyboard was.
 */
async function asked($: EngineInterface, st: State, question: string, labels: string[], undone: string): Promise<string | undefined> {
  const stood = st.keyboard.on

  if (st.questions.has(question)) return undefined

  st.questions.add(question)

  try {
    return await whole(st, () => $.ui.ask(question, labels))
  } catch (error) {
    try {
      if (!dismissed(error)) $.ui.toast(`${undone}: ${askFailure(error)}`)
    } catch {
      // A screen that is gone: nothing is left to say it on.
    }

    return undefined
  } finally {
    st.questions.delete(question)
    if (stood !== undefined) await Promise.race([backInPane($, st, stood), $.clock.sleep(HAND_MS)]).catch(() => undefined)
  }
}

/**
 * The engine gives the keyboard to the prompt when a question is closed. Whoever pressed a button of the pane with it gets it
 * back on that button, or on the one that stands for it by now. The answer can be there before the question is off the screen, and
 * until then the engine refuses it; so it does where something was typed meanwhile.
 */
async function backInPane($: EngineInterface, st: State, stood: Ring): Promise<void> {
  for (const ms of SETTLE_MS) {
    await $.clock.sleep(ms)
    await $.ui.open({ id: PANE, title: st.office === undefined ? 'Crew' : `Crew · ${st.office.view().product}`, focus: true })

    const to = ringIn(stood, st.keyboard.keys)

    if (to === undefined || (await toButton($, st, to.key))) return
  }
}

/**
 * The pane asks before it compacts or clears a seat (design E10, E12): true only for the positive label. `Cancel`,
 * any other answer and a dialog he closed are a cancel; a question that could not be put to him is said in a toast
 * (`undone`). Never rejects.
 */
async function confirmed($: EngineInterface, st: State, ask: Ask, undone: string): Promise<boolean> {
  return (await asked($, st, ask.question, askLabels(ask), undone)) === ask.yes
}

/**
 * A typed command that deletes something asks first (PROTOCOL 10). Undefined for the positive label; else what the boss reads:
 * `no`, with the reason where he could not be asked. Never rejects.
 */
async function sure($: EngineInterface, st: State, ask: Ask, no: string): Promise<string | undefined> {
  try {
    return (await whole(st, () => $.ui.ask(ask.question, askLabels(ask)))) === ask.yes ? undefined : no
  } catch (error) {
    return dismissed(error) ? no : `${no}: ${askFailure(error)}`
  }
}

/** How long a command waits for work that may take minutes. The engine gives a command ten seconds of its own. */
const SOON_MS = 6000

/** The answer of such work when it is there soon; else `later`, and the answer as lines of its own when it comes. `work` never rejects. */
async function soon($: EngineInterface, work: Promise<string>, later: string): Promise<string> {
  const first = await Promise.race([work, $.clock.sleep(SOON_MS).then(() => undefined, () => undefined)])

  if (first !== undefined) return first

  void work.then(text => text.split('\n').forEach(line => $.ui.log(line))).catch(() => undefined)

  return later
}

/** `/crew fire <name>` once he said yes. What is not over in time may still be refused, so nothing is said to be done. `model`: the manager's, which reads this answer and not the line that comes later. */
function firing($: EngineInterface, st: State, name: string, go: () => Promise<string>, model = false): Promise<string> {
  return soon($, whole(st, go), `${name}: not done yet · ${model ? 'the boss will see a line that says how it ended; you will not, so ask for the status before you count on it' : 'a line says how it ended'}`)
}

/**
 * `/crew delete [<crew>]` (PROTOCOL 20), typed in a session that stands outside that crew: a program cannot delete the folder it
 * stands in, and Claude Code would write on in the conversation that is being deleted.
 */
async function deleteTyped($: EngineInterface, st: State, sys: Sys, typed: string): Promise<string> {
  const here = st.office?.view()
  const word = typed.trim().replace(/^(["'])(.*)\1$/, '$2')
  // In the manager's own terminal its name means this crew, whatever other crew bears it too.
  const target = here !== undefined && (word === '' || word === here.product) ? here.office : word

  if (target === '') return `usage: /crew delete <crew>${await crewsText(sys)}`

  if (here?.rows.some(row => row.name === target) === true && !(await isCrewName(sys, target))) return `${target} is a member: /crew fire ${target}`

  const code = codeOf(sys)
  // The manager's own terminal holds the office, wherever its conversation was begun.
  const asker = { cwd: st.cwd, places: [st.cwd, $.plugin.root, ...(here === undefined ? [] : [here.office])], ...(code === undefined ? {} : { code }) }
  const before = await lookAtCrew(sys, target, asker)

  if ('error' in before) return before.error

  if ('here' in before) {
    const call = await callFor(sys, before.here, here?.product ?? word)

    return `${here?.product ?? word} cannot be deleted from inside its own folder. Close this terminal, open a new one and run:\n${pasteLine(call, pluginFlag(sys, { pluginRoot: $.plugin.root, ...st.origin }).plugin)}`
  }

  const later = (product: string): string => `${product}: not done yet · a line says how it ended`

  if ('half' in before) {
    const { half } = before
    const ask = halfQuestion(half)
    const no = ask === undefined ? undefined : await sure($, st, ask, `${half.product} is not deleted`)

    return no ?? soon($, whole(st, () => st.loop(() => resumeDelete(sys, half, uuid()))), later(half.product))
  }

  const { product, office } = before.doomed
  const no = await sure($, st, crewAsk(before.doomed), `${product} is not deleted`)

  if (no !== undefined) return no

  // The question may have stood for an hour.
  const now = await lookAtCrew(sys, office, asker)

  if ('error' in now) return now.error
  if (!('doomed' in now) || changedSince(before.doomed, now.doomed)) return `${product} changed since you were asked · type this again`

  return soon($, whole(st, () => st.loop(() => deleteCrew(sys, now.doomed, uuid()))), later(product))
}

/** What the boss reads of an instruction, or of a hook, before it is dropped; undefined for an id there is none of. */
async function dropQuestion(office: Office, what: 'instruction' | 'hook', word: string): Promise<Ask | undefined> {
  // His file is read for it: an entry he wrote there a moment ago is one too.
  await office.instructions()

  const harness = office.harness()
  const id = /^\d{1,9}$/.test(word.trim()) ? Number(word) : undefined

  if (what === 'hook') {
    const hook = harness.hooks?.find(one => one.id === id)

    return hook === undefined ? undefined : dropAsk('hook', hook.id, hookedLine(hook).replace(/^hook \d+ · /, ''))
  }

  const instruction = harness.instructions.find(one => one.id === id)

  return instruction === undefined ? undefined : dropAsk('instruction', instruction.id, `${whomText(instruction.for)} · ${clip(oneLine(instruction.text), 200)}`)
}

/**
 * The question of a command that deletes something of a member's or of the boss's, the same whether he types it or the
 * manager runs it for him. Undefined: this session knows nothing of that name. (Typed, the command's own answer says so.
 * The tool then puts the general question: what another terminal wrote a moment ago is not known here yet.)
 */
async function deleteAsk(office: Office, sub: string, name: string): Promise<Ask | undefined> {
  if (sub === 'uninstruct') return dropQuestion(office, 'instruction', name)

  return sub === 'clear' && name !== MANAGER && office.view().rows.some(row => row.name === name) ? clearAsk(name) : undefined
}

/**
 * `crew.manager.compactAt` (design E11): a turn of the manager that ends at or above it is followed by a compaction,
 * as the pane's button asks for one, without a question. Never rejects.
 */
async function compactAfter($: EngineInterface, st: State, taken: Promise<Reading>): Promise<void> {
  try {
    const at = st.office?.input().crew.manager.compactAt

    if (at === undefined) return

    const reading = await taken
    const percent = contextPercent(reading.contextTokens, reading.contextWindow, null)

    if (percent !== null && percent >= at) await compactSoon($, st, 0, true)
  } catch {
    // The reading never came: the next turn's end asks again.
  }
}

/**
 * A limit that cannot be held is said once (design E9): the cost is missing, so nothing is cut. A member's side
 * leaves the office a mark and, where the boss sits at the session, says it there. The manager's office says it
 * itself, from the readings of its turns.
 */
function noCost($: EngineInterface, st: State): void {
  if (st.costless || st.member === undefined) return

  st.costless = true

  const hosted = st.hosted

  void st.member
    .costless()
    .then(line => (hosted ? undefined : $.ui.toast(line, { timeoutMs: 8000 })))
    .catch(() => undefined)
}

/**
 * What the seat has left of its limit now, the session's cost being `usd`; undefined without a limit. The manager's
 * office knows how much of the session's total its books hold. A member's books are the office's files, and they do
 * not hold the turn in progress (a run is booked when it has ended): what it has spent since `base` comes off.
 */
async function leftNow(st: State, usd: number, base: number): Promise<number | undefined> {
  if (st.office !== undefined) return st.office.left(usd)

  const left = await st.member?.left()

  // In a member's own window the lines it wrote are counted by `left` already: only what the session has cost since
  // its last line is still nobody's (the turn in progress, or an agent that went on after its turn's line). A total
  // above the cost of now is not this conversation's (the engine counts each conversation from zero): the turn's
  // own start is the mark then.
  const covered = st.window?.covered

  return left === undefined ? undefined : left - (usd - (covered !== undefined && covered <= usd ? covered : base))
}

/**
 * A turn of the main loop begins: the session's cost and what the seat has left of its limit are kept for the steps
 * that follow (`spentOut`). A seat with no limit keeps nothing, and no step of it asks the engine anything. `began`: the
 * turn began before this load of the code, and the session had cost that much then. Never rejects: `turn.start` has no
 * catch of its own.
 */
async function meter($: EngineInterface, st: State, reading?: Promise<Reading>, known?: number | null, began?: number): Promise<void> {
  st.meter = undefined
  st.cut = false

  try {
    if (st.office !== undefined) {
      // A manager with no limit waits for nothing here: its turn starts as it did before there were limits.
      if (limitOf(st.office.input().crew, MANAGER) === null) return

      const usd = reading === undefined ? await costOf($) : (await reading).usd
      // A reading with no cost is the same one the office books from: it says so itself.
      const left = usd === null ? undefined : await st.office.left(usd)

      if (usd !== null && left !== undefined) st.meter = { base: usd, left }

      return
    }

    // A member's limit is looked up first: a seat that has none costs no reading of the session.
    const left = await st.member?.left()

    if (left === undefined) return

    // A member's own window has read the cost already, for its line.
    const usd = known === undefined ? await costOf($) : known

    if (usd === null) return noCost($, st)

    const base = began !== undefined && began <= usd ? began : usd

    st.meter = { base, left }
    // The books hold nothing of a turn in progress: a later load of the code has to know where it began.
    await noteTurn($, was => ({ ...was, cost: base }))
  } catch {
    // Nothing to judge by: nothing is cut.
  }
}

/**
 * The same for a load of the code in the middle of a turn: no `turn.start` comes any more, and without this the seat
 * would have no limit until the turn ends. Counted from the turn's own start, which its note kept. Never rejects.
 */
async function meterOn($: EngineInterface, st: State): Promise<void> {
  if ((await inTurn($)) === true) await meter($, st, undefined, undefined, (await read($, turnAtom).catch(() => NOTHING_TYPED)).cost)
}

// -----------------------------------------------------------------------------------------------------------------
// A member's own window (design E20, E21)
// -----------------------------------------------------------------------------------------------------------------

/**
 * Reads the team again for a member's own window and pushes what changed: the view to the pane, and the status line
 * (`2 waiting · close to deliver` while mail waits for its seat). Calls that arrive while one runs are dropped: the
 * next look is seconds away. Never rejects.
 */
async function look($: EngineInterface, st: State, win: Window): Promise<void> {
  if (win.looking) return

  win.looking = true

  try {
    const figure = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0)
    // Its own row shows the conversation as it is now, and is warm while a turn of it runs (`base` is set for as
    // long as one does); the books hold what the office booked last.
    const size = await $.session.usage().then(
      ({ context }) => ({ tokens: figure(context.tokens), window: figure(context.window) }),
      () => ({ tokens: 0, window: 0 }),
    )
    const seen = await win.side.view({ ...size, busy: win.base !== undefined })

    if (seen === undefined || st.window !== win) return

    const drawn = JSON.stringify(seen.view)

    win.view = seen.view

    if (drawn !== st.drawn) {
      st.drawn = drawn
      await update($, viewAtom, () => seen.view)
      await followBook($, st, seen.view)
    }

    if (seen.waiting !== st.status) {
      st.status = seen.waiting
      $.ui.status(seen.waiting)
    }
  } catch {
    // A surface that is gone has nothing to draw on.
  } finally {
    win.looking = false
  }
}

/** Whether a surface draws the crew's pane now. Never rejects. */
function placed($: EngineInterface): Promise<boolean> {
  return $.ui
    .panes()
    .then(panes => panes.some(pane => pane.id === PANE && pane.isPlaced))
    .catch(() => false)
}

/**
 * While the pane is placed, the team is read again every 3 s. A pane nobody sees is not read for: the timer ends at
 * the first tick that finds the pane not placed. It starts when the pane is opened and placed, and at a beat that
 * finds it placed (the boss widened the terminal, or opened it by its tab).
 */
function watch($: EngineInterface, st: State, win: Window): void {
  if (win.watch !== undefined || st.window !== win) return

  win.watch = $.clock.every(WATCH_MS, () => {
    void placed($)
      .then(shown => {
        if (shown) return look($, st, win)

        win.watch?.cancel()
        win.watch = undefined
      })
      .catch(() => undefined)
  })
}

/** How long a session has to draw nowhere, by two looks, before nobody sees it: a moment without a screen is none. */
const HIDDEN_MS = 2500

/**
 * Nobody can see this session any more (PROTOCOL 1 A conversation that moves): it had a terminal, and it draws on no
 * surface at two looks in a row that lie some seconds apart. The engine raises no event for it. False for a session
 * that never had a terminal (`-p`, an app, an editor), and where the engine cannot say. One question inside this
 * process. Never rejects.
 */
async function hidden($: EngineInterface, st: State): Promise<boolean> {
  try {
    const surfaces = await $.session.surfaces()

    if (surfaces.length > 0) {
      st.hiddenAt = undefined

      if (!st.terminal && surfaces.includes('terminal')) {
        st.terminal = true
        await update($, terminalAtom, () => true)
      }

      return false
    }

    if (!st.terminal) return false

    const now = await $.clock.now()

    st.hiddenAt ??= now

    return now - st.hiddenAt >= HIDDEN_MS
  } catch {
    return false
  }
}

/** Whether a load of the code before this one saw the session in a terminal. Never rejects. */
async function hadTerminal($: EngineInterface, st: State): Promise<void> {
  st.terminal ||= await read($, terminalAtom).catch(() => false)
}

/**
 * The session takes a member's seat with the boss at its prompt: the beat is written and kept, and the team's pane
 * opens by itself, view only (an unasked pane is placed from 144 columns; `/crew` opens it at any width). Never rejects.
 */
async function openWindow($: EngineInterface, st: State, side: MemberSide): Promise<void> {
  const win: Window = {
    side,
    beat: undefined,
    watch: undefined,
    looking: false,
    view: undefined,
    base: undefined,
    changed: false,
    covered: undefined,
    writing: Promise.resolve(),
    stop: () => {
      try {
        win.beat?.cancel()
        win.watch?.cancel()
        win.watch = undefined

        if (st.status !== undefined) {
          st.status = undefined
          $.ui.status(undefined)
        }
      } catch {
        // The surface is gone with the session.
      }

      return Promise.all([side.beat(false), win.writing]).then(
        () => undefined,
        () => undefined,
      )
    },
  }

  st.window = win
  st.drawn = ''

  try {
    await hadTerminal($, st)
    await hidden($, st)

    win.beat = $.clock.every(WINDOW_BEAT_MS, () => {
      void hidden($, st)
        .then(async () => {
          // It draws nowhere: its conversation may have gone on in another session, which is the member's window now.
          // One look is enough here. A beat left out for a moment without a screen is made up for by the next.
          if (st.hiddenAt !== undefined) return

          // A `/clear` typed here started another conversation: the seat is kept under it, and the beat carries its id.
          await ensureRole($, st)

          // Not the session's window any more, however that came about: its timers end here at the latest.
          if (st.window !== win) {
            win.beat?.cancel()
            win.watch?.cancel()

            return
          }

          await side.beat(true)
          // The team is read with every beat, pane or not: the status line says what waits for the seat.
          await look($, st, win)

          if (win.watch === undefined && (await placed($))) watch($, st, win)
        })
        .catch(() => undefined)
    })
    await side.beat(true)
    await look($, st, win)

    if (st.window !== win) return

    const opened = await $.ui.open({ id: PANE, title: win.view === undefined ? 'Crew' : `Crew · ${win.view.product}` })

    if (opened.isPlaced) watch($, st, win)
  } catch {
    // The window works without its pane: the beat and the lines are what the office needs.
  }
}

/**
 * A turn of the main loop ended in a member's own window: one line for the office to book (design E21). The figures
 * are asked for at once, since the next turn may begin before the line is on disk; the lines are written one after
 * the other. Never throws: `turn.complete` has no catch of its own.
 */
function turnLine($: EngineInterface, win: Window, answer: string, usage: TurnUsage | undefined): void {
  const base = win.base
  const changed = win.changed
  const reading = readingOf($, usage)

  win.base = undefined
  win.changed = false
  win.writing = win.writing
    .then(async () => {
      const read = await reading

      await win.side.turn({
        // The turn's own cost: what the session cost at its end less what it cost at its start.
        usd: read.usd === null || base === null || base === undefined ? 0 : Math.max(0, read.usd - base),
        total: read.usd ?? 0,
        in: read.tokensIn ?? 0,
        out: read.tokensOut ?? 0,
        model: read.model,
        context: read.contextTokens,
        window: read.contextWindow,
        changed,
        // An interrupted turn may end with no answer: its line is written all the same.
        text: typeof answer === 'string' ? answer : '',
      })

      if (read.usd !== null) win.covered = read.usd
    })
    .catch(() => undefined)
}

/**
 * Before a step, the main loop's or a subagent's (the session's cost is one figure): has the turn spent what the seat
 * had left? When the figures say so, the books are read once more, so a limit the boss raised and a new month count
 * at once; only if they still leave nothing is the step to be cut. A reading that is missing cuts nothing. Never rejects.
 */
async function spentOut($: EngineInterface, st: State): Promise<boolean> {
  const kept = st.meter

  if (kept === undefined) return false

  try {
    const usd = await costOf($)

    if (usd === null) {
      noCost($, st)

      return false
    }

    // Figures that differ by less than the arithmetic's own error are the same figure (`DUST`).
    if (usd - kept.base < kept.left - DUST) return false

    const left = await leftNow(st, usd, kept.base)

    // No limit any more, or room again: the turn goes on, held to what the books say now.
    if (left === undefined) st.meter = undefined
    else if (left > DUST) st.meter = { base: kept.base, left: left + (usd - kept.base) }

    return left !== undefined && left <= DUST
  } catch {
    return false
  }
}

/** Reads the book that stands open for the pane (`crew/notes`). Of two readings the newer one counts. Never rejects. */
async function readBook($: EngineInterface, st: State): Promise<void> {
  const turn = ++st.shelf.turn

  try {
    const { book } = await read($, paneAtom)
    const found = book === '' ? undefined : await (st.office?.book(book) ?? st.window?.side.book(book))

    if (st.shelf.turn === turn) await update($, notesAtom, () => found ?? null)
  } catch {
    // The next change of the books reads it again.
  }
}

/** The view was drawn anew: when anything of the books changed in it, the one that stands open is read again. Never rejects. */
async function followBook($: EngineInterface, st: State, view: View): Promise<void> {
  const seen = JSON.stringify([view.books, view.latest, view.broken])

  if (st.shelf.seen === seen) return

  st.shelf.seen = seen

  const { book } = await read($, paneAtom)

  if (book !== '') void readBook($, st)
}

// Pushes the office's view to the pane and the status line; calls that arrive while one runs fold into one more.
async function redraw($: EngineInterface, st: State): Promise<void> {
  if (st.office === undefined) return

  if (st.drawing) {
    st.drawAgain = true

    return
  }

  st.drawing = true

  try {
    do {
      st.drawAgain = false

      const view = st.office.view()
      const drawn = JSON.stringify(view)
      const status = statusLine(view)

      if (drawn !== st.drawn) {
        st.drawn = drawn
        await update($, viewAtom, () => view)
        await followBook($, st, view)
      }

      if (status !== st.status) {
        st.status = status
        $.ui.status(status)
      }
    } while (st.drawAgain)
  } catch {
    // A surface that is gone (the session is closing) has nothing to draw on.
  } finally {
    st.drawing = false
  }
}

// -----------------------------------------------------------------------------------------------------------------
// A changed Crew goes live in an open session (docs/PROTOCOL.md 18, src/host/change.ts)
// -----------------------------------------------------------------------------------------------------------------

/** Something of Crew's that a load of new code would cut off: the switch waits for it (`ChangeDeps.idle`). */
async function whole<T>(st: State, does: () => Promise<T>): Promise<T> {
  st.open += 1

  try {
    return await does()
  } finally {
    st.open -= 1

    if (st.open === 0 && st.office?.changing() === true) st.office.kick()
  }
}

/**
 * What was assigned to the member whose session this is (PROTOCOL 19). The engine asks about plugins and MCP servers
 * before it raises `session.start`, so this waits for no role: it reads the two variables itself. Undefined in every
 * session that is no member's. Never rejects.
 */
function kitOf($: EngineInterface, st: State): Promise<KitFile | undefined> {
  st.kit ??= (async () => {
    const env = await kitEnv($)
    // The start may just have taken the seat out of the environment.
    const seat = env.seat ?? (await st.taken)?.seat
    const sys = st.sys ?? (await sysOf($))

    const kept = seat === undefined ? await jobKit($, sys, env.kit) : undefined

    // Its programs would reach the remote side with the boss's own login: it takes no seat and does no work.
    if (kept?.bare === true) st.idle = COPY_SESSION
    if (kept !== undefined) return kept.kit

    return takeKit({ ...env, ...(seat === undefined ? {} : { seat }) }, path => sys.read(path))
  })()

  return st.kit
}

/**
 * The kit of a background session, whose environment is that of whatever terminal the engine was first asked from
 * (src/io/job.ts). A member's window that was moved here has its own, from the file the office laid ready for it, and
 * with it what its programs read of the remote side; one that cannot be read opens nothing. Any other session has none,
 * and a member's variables are taken out of its process. Undefined: this is no background session, or what stands in
 * its environment is to count: the kit of the member in whose folder it stands, though it has no seat. `bare`: what its
 * programs read of the remote side could not be written into its process. Never rejects.
 */
async function jobKit($: EngineInterface, sys: Sys, found: string | undefined): Promise<{ kit: KitFile | undefined; bare?: boolean } | undefined> {
  try {
    const id = await $.session.id()
    const job = await jobOf(sys, await jobFolder($), id)

    if (job === undefined) return undefined

    const row = await seatOfJob(sys, job, id)

    if (row !== undefined && row.seat !== MANAGER) {
      const path = officePaths(row.office).kit(row.seat)

      // Also when it finds its own kit there: the rest can be of a window it had when it was allowed more.
      if (found !== undefined) await dropMemberEnv($)

      const kit = (await takeKit({ seat: row.seat, kit: path }, one => sys.read(one))) ?? SHUT
      const may = startMay('custom')

      for (const one of PERMISSION_IDS) may[one] = kit.may.includes(one)

      return { kit, bare: !(await giveMemberEnv($, path, remoteEnv({ may }, row.office, true))) }
    }

    if (found === undefined) return undefined
    if (row === undefined && (await isOwnKit(sys, found, await $.session.cwd()))) return undefined

    await dropMemberEnv($)

    return { kit: undefined }
  } catch {
    return undefined
  }
}

/**
 * A call that answered with an error did not run at all: it was refused beneath (a rule, Claude Code's own check, a hook
 * of the repository's) or its arguments were wrong. The engine answers such a call like a tool that failed. It raises
 * `tool.run` for a call that runs and for no other: a call without one did not run, once this engine is known to
 * tell of any; until then only a verdict that this session heard itself says so.
 */
function beneathStopped(st: State, id: string | undefined, failed: boolean): boolean {
  if (id === undefined) return false

  const ran = st.calls.ran.delete(id)
  const stopped = st.calls.stopped.delete(id)

  return failed && !ran && (st.calls.told || stopped)
}

/** The start of a load of this code: whose session it is, and its office or its member's side. */
async function begin($: EngineInterface, st: State): Promise<void> {
  // An office was open in this session before this code was loaded: its pane may have the keyboard (`follow`).
  if (st.sys === undefined) void read($, nonceAtom).then(nonce => void (nonce !== '' && (st.keyboard.lost = true))).catch(() => undefined)

  st.sys = await sysOf($)
  st.loop = ownLoop()
  void keepKeyboard($, st).catch(() => undefined)

  // A run the office started names its seat in the environment; the variables are taken so no child inherits them.
  // Before anything that a slow disk can hold up: a call of such a run is never let go unjudged (`tooEarly`).
  const env = await (st.taken = takeSeatEnv($))

  st.hosted ||= env.seat !== undefined && env.office !== undefined
  st.mine ??= isLiveFolder($.plugin.root) ? await liveOf(st.sys, dirname(dirname($.plugin.root))).on() : undefined
  await $.command.register({ name: 'crew', description: 'Your team of Claude sessions', argumentHint: '[init|open|hire|set|status …]' })

  if (env.seat !== undefined && env.office !== undefined) {
    st.decidedFor = await $.session.id()
    await becomeMember($, st, env.office, env.seat, { isHosted: true, ...(env.change === undefined ? {} : { change: env.change }) })
    if (strayOf(st, env.run)) st.idle = NESTED_SESSION

    return
  }

  // `/clear` starts a new conversation in the same session: the office goes on and follows the new id at its next turn.
  // A member's session the boss opened keeps its seat the same way (`ensureRole`).
  if (st.office !== undefined || st.member !== undefined) return

  // Whatever fails from here on leaves `/crew`, which is registered, and a session that works. The engine would only
  // write a line to its log.
  try {
    // Before the role: what this reads is gone as soon as a turn has ended, and one can be under way already.
    const id = await $.session.id()
    const job = await jobOf(st.sys, await jobFolder($), id)

    if (job !== undefined) {
      st.job = { ...job, id }
      // And before anything is started from here: another session's variables are out of this process then.
      await kitOf($, st)
    }

    if (st.idle === undefined) await decide($, st)
    if (strayOf(st, env.run)) st.idle = NESTED_SESSION
    else if (st.role === 'inert' && st.job !== undefined && (await kitOf($, st)) !== undefined) st.idle = COPY_SESSION
  } catch (error) {
    // Whose copy it is was not found out: with a member's kit in it, it does no work.
    if (st.role === 'inert' && st.job !== undefined && (await kitOf($, st)) !== undefined) st.idle = COPY_SESSION

    void startBroke($, st, error)
  }
}

/** The longest that anything waits for the start of the session to end. */
const START_MS = 5000
/** The longest that calls are refused for a start that is not over: one that hangs (a folder on a network that does not answer) must not hold a session he sits in front of for good. */
const START_MOST_MS = 60_000

/**
 * The start of this load of the code is over: from then on it is known whose session this is. A load that comes in the
 * middle of a turn is called at once: the engine raises `session.start` and hands on the model's next tool call without
 * waiting for it (25 ms and 90 ms were measured). Without this the manager's tools would answer that it is no manager,
 * and a member's calls would pass its guard unjudged. False when the wait is over and the start is not, and it is not
 * known yet whose session this is.
 */
async function started($: EngineInterface, st: State, caller = 'engine'): Promise<boolean> {
  // A call the mod makes itself may be part of that very start.
  if (st.starting === undefined || caller !== 'engine') return true

  await Promise.race([st.starting, $.clock.sleep(START_MS).catch(() => undefined)])

  return st.starting === undefined || st.role !== 'inert'
}

/** What a call reads that came before the session knew its seat, Crew's own tools among them: they would answer that this session is no crew's. */
const STARTING = 'Crew is still starting in this session. Make the same call again.'
/** The start of a run the office started broke off: nothing guards what its model does. */
const NOT_STARTED = 'Crew did not start in this session, so no tool runs in it. End your turn.'

/**
 * The refusal of a call that came too early; undefined when it goes on. A slow disk or a virus scanner can hold a start
 * for longer than the wait: a member's call that went on then would have met no guard, and its report no office. A run
 * the office started is a member's for sure: it is refused as long as the start lasts, and its time limit ends it; and
 * for good where the start ended without its seat.
 */
async function tooEarly($: EngineInterface, st: State, caller: string): Promise<{ deny: string } | undefined> {
  const known = await started($, st, caller)

  if (st.hosted && st.role === 'inert' && caller !== PLUGIN) return { deny: st.starting === undefined ? NOT_STARTED : STARTING }

  return known || (await $.clock.now()) - st.startedAt >= START_MOST_MS ? undefined : { deny: STARTING }
}

/** How long a prompt of his that entered is waited for as a turn. A turn that runs may take it in instead: no turn of its own begins then. */
const LANDING_MS = 3000
/** A prompt he sent this long ago at most may still get its turn in the load of the code that follows. */
const LANDED_MS = 60_000

/** A prompt has entered, his or the office's own: until its turn begins it is still on its way (`turn.start` calls `landed`). */
function landing(st: State): void {
  if (st.sys === undefined || st.landed !== undefined || st.office?.input().runtime.managerBusy === true) return

  const done = (): void => {
    if (st.landed !== done) return

    st.landed = undefined
    st.open -= 1
  }

  st.open += 1
  st.landed = done
  void st.sys.sleep(LANDING_MS).then(done, done)
}

/** Writes what a later load of the code must know of the turn. Never rejects. */
async function noteTurn($: EngineInterface, change: (was: TurnNote) => TurnNote): Promise<void> {
  try {
    await update($, turnAtom, change)
  } catch {
    // The session is closing: nobody reads it any more.
  }
}

/** Whether the session is in the middle of a turn, by the engine's own word; undefined where it cannot say. */
async function inTurn($: EngineInterface): Promise<boolean | undefined> {
  try {
    const { state } = await $.session.info()

    return state === undefined ? undefined : state.status !== 'idle'
  } catch {
    return undefined
  }
}

/** How often a load that began in the middle of a turn asks whether that turn is over. */
const TURN_LOOK_MS = 2000

/** The turn this load began in is over, seen or not: the office takes up its work. */
function turnOver($: EngineInterface, st: State): void {
  if (!st.midTurn) return

  st.midTurn = false
  st.his = false
  void noteTurn($, was => withTurn(was, undefined))
  st.office?.turnEnd(readingOf($))
}

/** Asks until that turn has ended: the engine raises `turn.complete` once, and the load before this one may have had it. */
async function watchTurn($: EngineInterface, st: State): Promise<void> {
  try {
    while (st.midTurn) {
      await st.sys?.sleep(TURN_LOOK_MS)
      // An engine that cannot say ends it too: nothing may stay busy for good.
      if (st.midTurn && (await inTurn($)) !== true) turnOver($, st)
    }
  } catch {
    // The engine cancelled the wait: a newer load asks.
  }
}

/** Where the delivered Crew lies, for the launchers this session writes. Asked only in a session of a live folder: any other is the delivered Crew itself. */
async function learnOrigin($: EngineInterface, st: State): Promise<void> {
  if (st.sys === undefined || !isLiveFolder($.plugin.root)) return

  const source = (await deliveredAt(st.sys))?.source
  const upstream = await codeOf(st.sys)?.upstream()

  st.origin = { ...(source === undefined ? {} : { source }), delivered: upstream !== undefined && st.mine === shortId(upstream) }
}

/** What the office needs to change Crew itself; undefined where the environment names no home folder. */
async function changeDeps($: EngineInterface, st: State, sys: Sys, officeDir: string): Promise<ChangeDeps | undefined> {
  const code = codeOf(sys)

  if (code === undefined) return undefined

  const live = liveOf(sys, officeDir)
  const root = $.plugin.root
  const at = async (path: string): Promise<string> => key((await sys.real(path))?.path ?? path)
  const fromLive = isLiveFolder(root) && (await at(root)) === (await at(live.folder))

  await learnOrigin($, st)

  return {
    code,
    live,
    checks: claude => (st.checks ??= checksOf(sys, claude)),
    interactive: st.interactive,
    fromLive,
    ...(fromLive && st.mine !== undefined ? { mine: st.mine } : {}),
    idle: () => st.open === 0 && st.compacting !== true,
    nudge: () => $.tool.call({ tool: 'mcp__crew__status' }),
    reload: () => $.command.run({ command: 'reload-plugins' }),
    learned: () => learnOrigin($, st),
    ordered: (texts, wish) => noteTurn($, was => withOrdered(was, texts, wish)),
  }
}

/**
 * The start of a session failed. `/crew` answers from here on with the reason and the way out. Where the code that
 * failed is a version of Crew that is being tried, and this is the terminal of its office's manager, the version before
 * is switched on again and the engine is asked to load it. Never rejects.
 */
async function startBroke($: EngineInterface, st: State, error: unknown): Promise<void> {
  st.broken = oneLine(error instanceof Error ? error.message : String(error), 160)

  try {
    const sys = st.sys

    sys?.log(`the session's start failed: ${st.broken}`)

    // The live folder is `<office>/.crew/live`, and the manager's terminal starts in `<office>/manager`.
    const officeDir = dirname(dirname($.plugin.root))

    if (sys === undefined || !st.interactive || !isLiveFolder($.plugin.root)) return
    if (key((await sys.real(st.cwd))?.path ?? st.cwd) !== key((await sys.real(joinPath(officeDir, 'manager')))?.path ?? joinPath(officeDir, 'manager'))) return

    const now = await sys.now()
    const nonce = st.nonce === '' ? await read($, nonceAtom).catch(() => '') : st.nonce

    if (!(await startFailed(liveOf(sys, officeDir), error, now, () => held(sys, officeDir, nonce, now)))) return

    leave(st)
    // The call the engine loads the plugin for: the start may have failed before the tool was there.
    await $.tool.register({ name: 'status', ...specOf(MANAGER_TOOLS, 'status'), isDeferred: false })
    await push({ nudge: () => $.tool.call({ tool: 'mcp__crew__status' }), reload: () => $.command.run({ command: 'reload-plugins' }) }, { sleep: sys.sleep, log: sys.log, turn: () => false, over: () => false })
  } catch (failure) {
    st.sys?.log(`the way back failed: ${String(failure)}`)
  }
}

/** The rescue script, for a command that failed in an office with a live folder; '' where there is none. Never rejects. */
async function wayOutOf($: EngineInterface, st: State): Promise<string> {
  try {
    const sys = st.sys

    if (sys === undefined) return ''

    const live = st.office === undefined ? $.plugin.root : liveOf(sys, st.office.view().office).folder

    return isLiveFolder(live) && (await liveOf(sys, dirname(dirname(live))).on()) !== undefined ? wayOut(rescueFile((await platformOf(sys)) ?? 'linux')) : ''
  } catch {
    return ''
  }
}

async function becomeManager($: EngineInterface, st: State, officeDir: string, moved?: string): Promise<void> {
  if (st.sys === undefined) return

  // One per process, not per conversation: the same conversation opened in two terminals must not run two offices.
  let nonce = await read($, nonceAtom)

  if (nonce === '') {
    nonce = uuid()
    await update($, nonceAtom, () => nonce)
  }

  st.nonce = nonce
  await hadTerminal($, st)
  // The office before it in this process gives its folder up first: on the same folder its last word must not land
  // behind this one's first.
  await givenUp(st, st.office)

  const change = st.interactive ? await changeDeps($, st, st.sys, officeDir) : undefined
  // A load of the code in the middle of a turn: the load before knew who started it, and what mail was on its way into
  // the next one. Taken for the boss's, a turn that mail started would lose its limits (`mailTurn` of the guard). Only a
  // value that belongs to a running turn counts; whether one runs is the engine's to say, and the note's where the
  // engine cannot. The prompts themselves are kept for this conversation.
  const note = await read($, turnAtom).catch(() => NOTHING_TYPED)
  const at = await st.sys.now()

  st.mail = [...(note.mail ?? [])]
  st.midTurn = (await inTurn($)) ?? note.turn !== undefined
  st.his = st.midTurn && note.his === true
  st.carried = st.his ? note.typed.slice(-1).map(one => one.text) : []
  if (!st.midTurn && note.turn !== undefined) await noteTurn($, was => withTurn(was, undefined))
  // The prompt he sent in the moment of the load: its turn has yet to begin here.
  if (!st.his && note.at !== undefined && at - note.at < LANDED_MS) st.typed = note.typed.slice(-1).map(one => ({ text: one.text, at }))

  st.office = createOffice({
    sys: st.sys,
    office: officeDir,
    pluginRoot: $.plugin.root,
    nonce,
    load: st.load,
    loop: st.loop,
    // The manager rules are a section of the system prompt (`prompt.compose` below). The engine sends a changed
    // system prompt only to a conversation that has not made a request yet (measured); to one that has, the office
    // gives the rules once as context of its next prompt.
    briefed: (await $.session.turns()) === 0,
    fullscreen: () => st.fullscreen === true,
    gear: () => sessionGear($),
    source: () => st.origin?.source,
    delivered: () => st.origin?.delivered ?? !isLiveFolder($.plugin.root),
    ...(change === undefined ? {} : { change }),
    ...(st.midTurn ? { busy: note.turn ?? 'office' } : {}),
    sessionId: () => $.session.id(),
    hidden: () => hidden($, st),
    ...(moved === undefined ? {} : { movedFrom: moved }),
    submit: async text => {
      const sent = text.trim()

      // On record before it is handed over: the engine answers this call once the prompt entered "and its turn
      // started", so `turn.start` may be here first, and a turn that is not on record would count as the boss's.
      st.mail = [...st.mail, sent].slice(-8)
      await noteTurn($, was => withMail(was, st.mail))

      try {
        const entered = await $.prompt.submit({ text })

        if ('drop' in entered && entered.drop !== undefined) throw new Error(`prompt dropped: ${entered.drop}`)

        landing(st)
      } catch (error) {
        // It did not enter: no turn will start with it.
        const at = st.mail.lastIndexOf(sent)

        if (at >= 0) st.mail = [...st.mail.slice(0, at), ...st.mail.slice(at + 1)]
        await noteTurn($, was => withMail(was, st.mail))

        throw error
      }
    },
    ui: {
      changed: () => void redraw($, st),
      toast: text => $.ui.toast(text, { timeoutMs: 8000 }),
      notify: text => void $.ui.notify(text, { title: 'Crew' }).catch(() => undefined),
      line: text => $.ui.log(text),
    },
  })
  st.office = putsBack($, st, st.office)
  st.member = undefined
  st.hosted = false
  st.role = 'manager'
  // The boss's hooks for the manager's seat (G8). His own terminal: a line is a transcript line, and a copy of the
  // harness that cannot be read leaves the last list in force.
  st.hooks = createHooks({ sys: st.sys, office: officeDir, seat: MANAGER, closed: false, line: line => $.ui.log(line.line) })

  // Literal names, so `claude plugin validate` can see that the hooks below answer this plugin's own tools.
  await $.tool.register({ name: 'send', ...specOf(MANAGER_TOOLS, 'send'), isDeferred: false })
  await $.tool.register({ name: 'card', ...specOf(MANAGER_TOOLS, 'card'), isDeferred: false })
  await $.tool.register({ name: 'work', ...specOf(MANAGER_TOOLS, 'work'), isDeferred: false })
  await $.tool.register({ name: 'status', ...specOf(MANAGER_TOOLS, 'status'), isDeferred: false })
  await $.tool.register({ name: 'spend', ...specOf(MANAGER_TOOLS, 'spend'), isDeferred: false })
  await $.tool.register({ name: 'command', ...specOf(MANAGER_TOOLS, 'command'), isDeferred: false })
  await $.tool.register({ name: 'change', ...specOf(MANAGER_TOOLS, 'change'), isDeferred: false })
  await $.tool.register({ name: 'note', ...specOf(MANAGER_TOOLS, 'note'), isDeferred: false })
  await $.tool.register({ name: 'decide', ...specOf(MANAGER_TOOLS, 'decide'), isDeferred: false })

  if (st.midTurn) void watchTurn($, st)

  await st.office.start()
  await meterOn($, st)
  await redraw($, st)

  // The pane opens by itself where a person sits at the session (design E28), for a terminal that only looks on too.
  // Nobody asked for it, so it takes no focus and the engine places it only where there is room; nobody waits for it,
  // and the office runs without it.
  if (st.interactive) {
    try {
      const product = st.office.view().product

      void $.ui.open({ id: PANE, title: product === '' ? 'Crew' : `Crew · ${product}` }).catch(() => undefined)
    } catch {
      // No surface to open it on.
    }
  }
}

/** How a session takes a member's seat. `from`: the conversations it held the seat under before; `moved`: the one of them its own was moved from. */
type Seating = { isHosted: boolean; from?: string[]; moved?: string; change?: string }

async function becomeMember($: EngineInterface, st: State, officeDir: string, seat: string, { isHosted, from = [], moved, change }: Seating): Promise<void> {
  if (st.sys === undefined) return

  const kit = await kitOf($, st)
  const side = createMember({ sys: st.sys, office: officeDir, seat, cwd: st.cwd, pluginRoot: $.plugin.root, sessionId: await $.session.id(), from, ...(moved === undefined ? {} : { moved }), hosted: isHosted, ...(kit === undefined ? {} : { kit }), ...(change === undefined ? {} : { change }) })

  // The seat has to be this session's in crew.json: an environment variable or a registry row alone proves nothing.
  if (!(await side.start())) return

  const sys = st.sys

  st.member = side
  st.hosted = isHosted
  st.role = 'member'
  // The boss's hooks for this seat (G8). A run the office started has no screen: its lines go to the seat's file,
  // which the office reads. A session a person sits at (the member's own window) gets a transcript line.
  st.hooks = createHooks({ sys, office: officeDir, seat, closed: true, apart: side.isDev(), line: line => (isHosted ? appendHookLine(sys, officeDir, seat, line) : $.ui.log(line.line)) })

  await $.tool.register({ name: 'send', ...specOf(side.isSub() ? SUB_TOOLS : MEMBER_TOOLS, 'send'), isDeferred: false })

  if (side.isDev()) await $.tool.register({ name: 'release', ...specOf(DEV_TOOLS, 'release'), isDeferred: false })
  else await $.tool.register({ name: 'card', ...specOf(MEMBER_TOOLS, 'card'), isDeferred: false })

  await $.tool.register({ name: 'note', ...specOf(side.isSub() ? SUB_TOOLS : MEMBER_TOOLS, 'note'), isDeferred: false })
  // A submanager decides about its module, too (PROTOCOL 21).
  if (side.isSub()) await $.tool.register({ name: 'decide', ...specOf(SUB_TOOLS, 'decide'), isDeferred: false })

  await meterOn($, st)

  // The boss opened this session himself and sits at it: it is the member's own window.
  if (!isHosted && st.interactive) await openWindow($, st, side)
}

/**
 * Finds this conversation's seat in the registry and takes the role (PROTOCOL 1 Role of a session, rules 2 and 3).
 * A conversation the registry does not know takes the manager's seat by its folder (design E22), when a person sits
 * at it and it started in a folder named `manager`: the name is looked at before anything is asked of the machine,
 * so a session that starts anywhere else costs what it always did.
 *
 * A background session (`State.job`) is nobody's seat by its folder: the engine keeps a spare one ready in the same
 * folder, which nobody ever sees. It takes the seat of the conversation its own was moved from, and only one that was
 * moved can have it by the folder too (a second terminal that looked on had it so).
 */
async function decide($: EngineInterface, st: State): Promise<void> {
  if (st.sys === undefined) return

  const id = await $.session.id()
  const own = await lookupSeat(st.sys, id)
  const job = st.job?.id === id ? st.job : undefined
  const moved = own === undefined ? job?.from : own.moved
  const seat = own ?? (moved === undefined ? undefined : await lookupSeat(st.sys, moved))
  const from = [...(seat?.from ?? []), ...(own === undefined && moved !== undefined ? [moved] : [])]

  st.decidedFor = id

  if (seat?.seat === MANAGER) await becomeManager($, st, seat.office, moved)
  else if (seat !== undefined) await becomeMember($, st, seat.office, seat.seat, { isHosted: false, from, ...(moved === undefined ? {} : { moved }) })
  else if (st.interactive === true && basename(st.cwd).toLowerCase() === 'manager' && (job === undefined || moved !== undefined)) await seatByFolder($, st, id, moved)

  // The engine's own note of where it came from is gone after the first turn: a load of new code finds it here.
  if (own === undefined && seat !== undefined && moved !== undefined && st.role !== 'inert') await registerSeat(st.sys, id, seat.office, seat.seat, seat.seat === MANAGER ? [] : from, moved)
}

/**
 * The manager's terminal starts in `<office>/manager`: a session that starts there, beside a `crew.json`, is the
 * manager's. While another office beats for the folder it is what a second terminal is: its office looks on (guard
 * on, view only) and takes over when that beat is gone; the seat in crew.json stays with the session that holds it
 * until this one's first turn after that. Never throws: `session.start` has no catch of its own.
 */
async function seatByFolder($: EngineInterface, st: State, id: string, moved?: string): Promise<void> {
  const sys = st.sys

  if (sys === undefined || id === '') return

  try {
    const parent = dirname(st.cwd)

    if ((await sys.real(officePaths(parent).crew))?.kind !== 'file') return

    const office = (await sys.real(parent))?.path ?? parent

    if (await held(sys, office, await read($, nonceAtom), await sys.now())) return await becomeManager($, st, office, moved)

    const opened = await openOffice(sys, { target: office, sessionId: id, cwd: st.cwd })

    if ('error' in opened) return sys.log(`the manager's folder of ${office}: ${opened.error}`)
    if (opened.seated !== false) await becomeManager($, st, opened.office)
  } catch (error) {
    sys.log(`the manager's folder: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * `/crew init` and `/crew open` typed outside the manager's folder: the office's launcher, started in a new terminal.
 * The start is waited for by nobody; one that could not be made is said in a line of its own, with the file to start
 * by hand. `made` is how the answer names the office (`office made at`, or `office at` for one that was there).
 */
async function launch($: EngineInterface, st: State, sys: Sys, product: string, office: string, made: string): Promise<string> {
  const way = await officeLauncher(sys, { office, pluginRoot: $.plugin.root, ...st.origin })

  if ('error' in way) return `${product}: ${made} ${office} · no launcher: ${way.error}`

  const { argv, path } = way

  if (argv !== undefined) {
    const before = await sys.now()

    void sys
      .exec(argv, { cwd: office, timeoutMs: TERMINAL_MS })
      .then(async ran => {
        const at = await sys.now()

        // A start the time limit ended is a terminal that did not come back by itself (on Windows `start` holds the
        // call for as long as the new window lives), not one that did not start: nothing is said, the answer names
        // the file. Nor is anything said when the office beats by then.
        if (!terminalStarted(ran.code, at - before, TERMINAL_MS) && !(await held(sys, office, '', at))) $.ui.log(`${product}: no terminal could be started. Start it by hand: ${path}`)
      })
      .catch(() => undefined)
  }

  return `${product}: ${made} ${office} · its terminal: ${path}`
}

/** How long the engine is given to put a dropped prompt back into the prompt box, and a command to have answered. */
const BOX_WAIT_MS = 150

/**
 * A prompt dropped at the manager's spend limit. The engine puts the dropped text back into the prompt box, and what
 * the boss types next (`/crew limit manager 20`) is added to it: the command never runs (seen in a real terminal).
 * Once the box holds exactly that text again it is emptied, and the text is kept for when the limit no longer stops
 * the manager (`unshelve`). A box that reads otherwise, or does not take the write, is left alone. Never rejects.
 */
function shelve($: EngineInterface, st: State, text: string): void {
  const sys = st.sys

  if (sys === undefined || text.trim() === '') return

  void sys
    .sleep(BOX_WAIT_MS)
    .then(async () => {
      if ((await $.prompt.read()).text.trim() !== text.trim()) return
      if ((await $.prompt.fill({ text: '' })).isFilled) st.shelved = text
    })
    .catch(() => undefined)
}

/**
 * After a limit was set (`putsBack`): when the manager is no longer at its limit (raised, lifted, a new month), the kept
 * text goes back into the prompt box if the box is empty, and is forgotten either way. Looked at once the command
 * has answered: what a write made from inside a command's own hook does to the box was not measured. Never rejects.
 */
function unshelve($: EngineInterface, st: State): void {
  const sys = st.sys

  if (sys === undefined || st.shelved === undefined) return

  void sys
    .sleep(BOX_WAIT_MS)
    .then(async () => {
      const text = st.shelved

      if (text === undefined || st.office === undefined || (await st.office.limitDrop()) !== undefined) return

      st.shelved = undefined
      if ((await $.prompt.read()).text === '') await $.prompt.fill({ text })
    })
    .catch(() => undefined)
}

/**
 * The office as the wiring holds it: whoever sets a limit through it (the `/crew limit` command, the pane's limit
 * picker), the text kept at the manager's limit is looked at afterwards. One place, so no caller can leave it out.
 */
function putsBack($: EngineInterface, st: State, office: Office): Office {
  return {
    ...office,
    limit: async (who, word) => {
      const answer = await office.limit(who, word)

      unshelve($, st)

      return answer
    },
  }
}

/**
 * How long an office is waited for to give its folder up. The engine gives all hooks of a session's end 1.5 s
 * together; what is not on disk by then is lost, and the next office waits for the beat to go stale (45 s).
 */
const GIVE_UP_MS = 1000

/** The office stops, and its beat is taken away before this resolves, or the wait is over. Never rejects. */
async function givenUp(st: State, office: Office | undefined): Promise<void> {
  if (office === undefined) return

  const stopped = office.stop().catch(() => undefined)

  await (st.sys === undefined ? stopped : Promise.race([stopped, st.sys.sleep(GIVE_UP_MS).catch(() => undefined)]))
}

/** The role is left: nothing of the crew acts in this conversation until it is decided again. */
function leave(st: State): void {
  // A member's own window: its timers end and its beat says the window is closed. The manager: the office gives its
  // folder up, so that a crew that is closed and opened again at once finds nobody in it.
  st.closing = Promise.all([st.window?.stop(), givenUp(st, st.office)]).then(() => undefined)
  st.window = undefined
  st.office = undefined
  st.member = undefined
  st.hooks = undefined
  st.hosted = false
  st.role = 'inert'
  st.mail = []
  st.typed = []
  st.stored = []
  st.ahead = []
  st.drawn = ''
  st.shelf.seen = ''
  st.whole = []
  st.shelved = undefined
  st.his = false
  st.saidNo = false
  st.midTurn = false
  endChain(st)
}

/**
 * The boss's own prompt has been folded into the running turn (PROTOCOL 6 Manager delivery). Two things say so
 * together, and neither alone:
 * - a prompt entered where prompts enter with an origin the engine attests as his (typed at the terminal, sent from
 *   his phone, written by the SDK host he runs the session with);
 * - the engine stored a `queued_command` row that holds that prompt: it writes one right before the request that
 *   carries a prompt into a turn, after the tools of the step before have run (measured in the terminal and with
 *   `-p`).
 * A prompt he typed and took back leaves no row (measured), so it lifts nothing. A row with no such prompt behind it
 * (its origin is `unclassified` for anything the engine cannot place, his `-p` stdin and a same-user socket alike)
 * lifts nothing either. Either can come first; the pair is taken off both lists. A turn that is running holds a prompt
 * of his from here on, whatever started it (the tool `command` is open in it, and a no he said to one of its
 * questions is behind him); when the office started it, it is the boss's turn from here on.
 */
function join($: EngineInterface, st: State, now: number): void {
  const typed = st.typed.filter(one => now - one.at < JOIN_WINDOW_MS)
  const stored = st.stored.filter(one => now - one.at < JOIN_WINDOW_MS)
  // The engine stores the row when it carries the prompt into the turn, after the prompt entered, or in the same
  // moment (with `-p`): a row stored well before the note was some other delivery.
  const pair = typed.flatMap(one => stored.filter(row => row.at >= one.at - SAME_MOMENT_MS && holds(row.text, one.text)).map(row => ({ one, row })))[0]

  st.typed = pair === undefined ? typed : typed.filter(one => one !== pair.one && !holds(pair.row.text, one.text))
  st.stored = pair === undefined ? stored : stored.filter(row => row !== pair.row)

  if (pair === undefined || st.office === undefined) return

  const runtime = st.office.input().runtime

  if (runtime.managerBusy) {
    st.his = true
    st.carried = [...st.carried, pair.one.text]
    void noteTurn($, was => withTurn(was, { by: 'boss', his: true }))
    // A prompt he sent before he said no is no answer to the question: only one typed after it lifts the no.
    // (A prompt sent before the question came up is earlier than his answer by the time he took to read it.)
    if (pair.one.at >= st.saidNoAt) st.saidNo = false
  }

  if (runtime.managerBusy && runtime.turnOrigin === 'office') {
    st.sys?.log('turn: boss, joined')
    st.office.turnStart('boss')
  }
}

/**
 * The boss can switch conversations inside one process (`/resume`): the engine ends the session's conversation and
 * raises no `session.start` for the next. A role decided for another conversation is not this one's: the guard would
 * judge his own repo as a member's, and the office would write this conversation into crew.json as the manager.
 * Asked before anything acts on the role. After a `/clear` the new id is the same seat's (PROTOCOL 1 Lifecycle).
 * The start of a load is waited for: it decides the role itself. Beside it the role would be decided twice, and what he
 * typed before the load would be taken for another conversation's and forgotten. A session that does no work
 * (`State.idle`) takes no seat with another conversation either.
 */
async function ensureRole($: EngineInterface, st: State): Promise<void> {
  if (!(await started($, st))) return
  if (st.sys === undefined || st.idle !== undefined || (st.role === 'member' && st.hosted)) return

  const id = await $.session.id()

  if (id === st.decidedFor || id === '') return

  if (st.cleared && st.role !== 'inert') {
    st.cleared = false
    st.decidedFor = id
    // A member's session the boss sits at: the seat is its own under the new conversation too, and its beat says so
    // at once (the office follows the id it carries).
    st.member?.adopt(id)

    if (st.window !== undefined) {
      // The total the last line named was the conversation's before: this one's cost is counted on its own.
      st.window.covered = undefined
      void st.member?.beat(true)
    }

    return
  }

  st.cleared = false
  leave(st)
  await noteTurn($, () => NOTHING_TYPED)
  await st.closing
  await decide($, st)
}

/**
 * A `/clear` has started another conversation (`id`) in this process, and no `session.start` is raised for it. Measured
 * with a real session: the engine has emptied the session's state by now, the nonce and the pane's view with it.
 *
 * The manager's session: the nonce goes back, or the mod loaded anew would take itself for another process and wait
 * 45 s for its own beat to go stale; and the view is pushed again although it did not change. The role itself is
 * looked at where it always was, at the next thing that needs it (`ensureRole`).
 *
 * A member's own window: the registry learns the new conversation at once, so that the mod loaded anew finds its seat.
 */
async function afterClear($: EngineInterface, st: State, id: string): Promise<void> {
  if (st.role === 'manager') {
    // Its system prompt has the manager rules already (`Office.began`).
    st.office?.began(id)
    if (st.nonce !== '') await update($, nonceAtom, () => st.nonce)
    if (st.terminal) await update($, terminalAtom, () => true)

    st.drawn = ''
    await redraw($, st)
  } else if (st.role === 'member' && !st.hosted) {
    await st.member?.cleared(id)
    if (st.terminal) await update($, terminalAtom, () => true)
    st.drawn = ''
    if (st.window !== undefined) await look($, st, st.window)
  }
}

/** The conversation goes on under its id without all it was given (`/rewind`): the next prompt brings the lists, the rules and the boss's instructions again. */
async function giveAgain(st: State, id: string): Promise<void> {
  st.office?.rewound(id)
  await st.member?.rewound()
}

/**
 * A session with no seat that carries the mark of a member's run: everything a run starts inherits `CREW_RUN`, so a
 * member's model started this one. It would be nobody's seat: no guard, no limit, its spend in nobody's books. A run
 * of the office that did not get its seat carries its own conversation as the mark and is no such session.
 */
function strayOf(st: State, run: string | undefined): boolean {
  return run !== undefined && st.role === 'inert' && run !== st.decidedFor
}

/** The questions of the tool `command` in line are let go: their turn has ended, or another one has begun. */
function endChain(st: State): void {
  st.chain?.end()
  st.chain = undefined
}

/** The turn that asked is still the main loop's running turn, and it still holds a prompt of the boss's. */
function stillAsking(st: State, turn: number): boolean {
  return st.turns === turn && st.his && st.office?.input().runtime.managerBusy === true
}

/**
 * One `/crew` command in an office (PROTOCOL 10), as the boss typed it or as the manager's tool `command` runs it for
 * him: one function of the text after `/crew`, so both split it the same way (`words`, and `after` for the
 * commands that keep the rest of the line as typed), call the same office function and answer the same text. Undefined:
 * the pane was opened and nothing is printed. `init` and `open` are the typed hook's alone. `model`: the tool runs it,
 * and has put every question before (`commandCall`), so none is put here; its model reads the answer, and what a member's
 * model wrote as the name of a thing it was refused is not in it.
 */
async function crewCommand($: EngineInterface, st: State, office: Office, args: string, model = false): Promise<string | undefined> {
  const [sub = '', ...rest] = words(args)
  const name = rest[0] ?? ''

  switch (sub) {
    case '': {
      const opened = await $.ui.open({ id: PANE, title: `Crew · ${office.view().product}`, focus: true })

      return opened.isPlaced ? undefined : statusText(office.view())
    }

    case 'status':
      return model ? office.status() : statusText(office.view())

    case 'hire': {
      // The job is the rest of the line after `hire --custom <name>`, and after `--under <submanager>` there, as typed.
      if (rest[0] === '--custom') {
        const [, name, , under] = deskHead(rest)

        return office.hire({ custom: true, ...(name === undefined ? {} : { name }), ...(under === undefined ? {} : { under }), job: after(args, 1 + deskHead(rest).length), cwd: st.cwd })
      }

      const read = readHire(rest)

      if ('error' in read) return read.error

      const [path, as] = read.words

      return office.hire({ ...(path === undefined ? {} : { path }), ...(as === undefined ? {} : { name: as }), ...(read.under === undefined ? {} : { under: read.under }), cwd: st.cwd })
    }

    // Positions (PROTOCOL 21). Typing it is the yes: nothing is lost by any of them.
    case 'submanager': {
      const read = readSubmanager(rest)

      return 'error' in read ? read.error : office.submanager(read.name, read.members)
    }

    case 'move': {
      const read = readMove(rest)

      return 'error' in read ? read.error : office.move(read.members, read.to)
    }

    case 'hand': {
      const read = readHand(rest)

      return 'error' in read ? read.error : office.hand(read.member, read.work)
    }

    // The tool has asked by now, and runs it itself (`commandCall`): this is the typed way alone.
    case 'fire': {
      const read = readFire(rest)

      if ('error' in read) return read.error

      const asked = await office.fire(name, read.to)

      if ('said' in asked) return asked.said

      // Of one that is off the team already only the files are left: "not fired" would sound as if it were still there.
      const no = asked.ask === undefined ? undefined : await sure($, st, asked.ask, asked.ask.yes === FIRE ? `${name} is not fired` : `nothing of ${name} was deleted`)

      return no ?? (await firing($, st, name, asked.go))
    }

    case 'bring':
      // The file is the rest of the line as typed: a path may hold spaces. Quotes around it are dropped.
      return office.bring(name, bringFile(args))

    case 'set':
      return office.set(name, rest.slice(1))

    // What a member may do (PROTOCOL 19). The words behind it are the office's to read, each name in quotes whole.
    case 'permissions':
      return office.permissions(name, model)

    case 'catalog':
      return office.catalog(name)

    case 'allow':
      return office.allow(rest)

    case 'deny':
      return office.deny(rest)

    // Step 7: a round of fetches now, or the switch of the office's own fetches.
    case 'fetch':
      return office.fetch(name)

    // Step 7, part B: a sync of a member's core. `/crew sync <name>` orders one now, `later` with the member's next
    // mail, `off` takes an order back, `done` marks the core as checked on his word. Typing it is the yes: nothing
    // is asked, as the pane's button asks. Every other form answers the usage line, which is the office's to say.
    case 'sync':
      return office.coreSync(name, rest.slice(1))

    case 'pause':
      return office.pause(name, true)

    case 'resume':
      return office.pause(name, false)

    case 'run':
      return office.run(name)

    case 'stop':
      return office.halt(name)

    case 'talk':
      return office.open(name)

    // Typing the name is the confirmation: nothing is deleted, the history becomes a summary.
    case 'compact':
      return name === MANAGER ? compactAsked($, st) : office.compact(name)

    // What deletes something asks, as the pane's button does. A name that is no member's is the office's to answer.
    case 'clear': {
      const ask = model ? undefined : await deleteAsk(office, sub, name)
      const no = ask === undefined ? undefined : await sure($, st, ask, `${name}: not cleared`)

      return no ?? (await office.clear(name))
    }

    case 'budget':
      return office.budget(name, Number((rest[1] ?? '').replace('+', '')))

    // The tool's second call closes over those who still work on it; whoever types it is asked.
    case 'close': {
      const ask = model ? undefined : office.closeAsk(name)
      const no = ask === undefined ? undefined : await sure($, st, ask, `${name} is not closed`)

      return no ?? (await office.close(name, !model))
    }

    case 'limit':
      return office.limit(name, rest[1] ?? '')

    case 'spend':
      return office.spend(rest[0])

    // G7. Whom is the first word after `instruct`, whatever it reads: a seat may be named like a word of another
    // command, so nothing after `instruct` is a command of its own. The text is the rest of the line as typed.
    case 'instruct':
      return office.instruct(name, after(args, 2))

    case 'instructions':
      return office.instructions()

    case 'uninstruct': {
      const ask = model ? undefined : await deleteAsk(office, sub, name)
      const no = ask === undefined ? undefined : await sure($, st, ask, `instruction ${name} is not dropped`)

      return no ?? (await office.uninstruct(name))
    }

    // The memory (PROTOCOL 22).
    case 'notes': {
      const read = readNotes(rest)

      return 'error' in read ? read.error : office.notes(read.book)
    }

    case 'sheet':
      return office.sheet()

    case 'share':
    case 'refuse': {
      const read = readNote(sub, rest)

      if ('error' in read) return read.error

      const seat = 'seat' in read.book ? read.book.seat : read.book.list

      return sub === 'share' ? office.shareNote(seat, read.n) : office.refuseNote(seat, read.n)
    }

    // As `fire`: the tool has asked by now, and runs it itself (`commandCall`).
    case 'drop': {
      const asked = await dropOf(office, rest)

      if ('said' in asked) return asked.said

      return (await sure($, st, asked.ask, 'nothing was dropped')) ?? (await asked.go())
    }

    // G8. Everything after `hook` is the office's to read, as typed: the command keeps its quotes and its spaces.
    case 'hook':
      return office.hook(after(args, 1))

    case 'hooks':
      return office.hooks()

    case 'unhook': {
      const ask = await dropQuestion(office, 'hook', name)
      const no = ask === undefined ? undefined : await sure($, st, ask, `hook ${name} is not dropped`)

      return no ?? (await office.unhook(name))
    }

    // A change to Crew itself (PROTOCOL 18). Typing it is the yes, as everywhere.
    case 'changes':
      return office.changes()

    case 'back':
      return office.back()

    case 'now':
      return office.changeNow()

    default:
      return HELP
  }
}

/** `/crew drop …`: the question before a note goes, or why there is none. */
async function dropOf(office: Office, rest: string[]): ReturnType<Office['dropNote']> {
  const read = readNote('drop', rest)

  return 'error' in read ? { said: read.error } : office.dropNote(read.book, read.n)
}

/**
 * A command the tool lets through runs: its answer is the tool's result, and the boss reads one line of Crew's in the
 * transcript (none for the lists that change nothing: `silentRun`). `question`: he said yes to one before it, and
 * `asked` is what an `allow` named there.
 */
async function ranForBoss($: EngineInterface, st: State, office: Office, read: Extract<CommandRead, { kind: 'command' }>, question: boolean, asked?: AllowAsked): Promise<string> {
  // `allow` gives what stood in the question, not what the same words would stand for by now.
  const answer = asked === undefined ? ((await crewCommand($, st, office, read.args, true)) ?? '') : await office.allowAsked(asked)

  if (!silentRun(read.sub)) $.ui.log(ranLine(read.shown, answer, !question))

  return answer
}

/**
 * The proof that a call of a tool is on the boss's word: the manager's seat, a call the engine raised for the main
 * loop's own model, while a turn of it runs that team mail did not start and that holds a prompt of his (`his`).
 * `not`: the first of these that is missing. The tools `command` and `change` ask here and nowhere else, and so does an answer to the member that changes Crew.
 */
function hisTurn(st: State, agentId: string | undefined, raisedBy: string): { office: Office } | { not: NotHis } {
  const office = st.office

  if (office === undefined || st.role !== 'manager') return { not: 'seat' }
  // A subagent's call, and a call another plugin raised in the model's name, are not the model of his turn.
  if (!modelsOwnCall(agentId, raisedBy)) return { not: 'caller' }

  const runtime = office.input().runtime

  if (!runtime.managerBusy) return { not: 'turn' }
  if (runtime.turnOrigin === 'office') return { not: 'mail' }

  return st.his ? { office } : { not: 'prompt' }
}

/** The last prompts the boss typed in the manager's conversation, whole where this load of the code saw them (`State.whole`). */
async function typedNow($: EngineInterface, st: State): Promise<string[]> {
  const { typed } = await read($, turnAtom).catch(() => NOTHING_TYPED)

  return typed.map(one => st.whole.findLast(text => promptOf(text) === one.text) ?? one.text)
}

/** A call of the tool `note` or `decide`. The boss's words count only in a turn that holds a prompt of theirs. */
async function noteCall($: EngineInterface, st: State, tool: 'note' | 'decide', e: object & { agentId?: string | undefined }, raisedBy: string): Promise<string> {
  const input = crewInput(e)
  const agent = !modelsOwnCall(e.agentId, raisedBy)
  const { office, member } = st

  if (office !== undefined) {
    const his = 'office' in hisTurn(st, e.agentId, raisedBy)
    const { managerBusy, turnOrigin } = office.input().runtime
    const by: NoteTurn = { typed: his ? await typedNow($, st) : [], turn: his ? 'boss' : managerBusy && turnOrigin === 'office' ? 'mail' : '', agent }

    return whole(st, () => office[tool](input, by))
  }

  return member === undefined ? 'This session is not on a crew.' : member[tool](input, { typed: agent ? [] : member.words(), agent })
}

/**
 * The manager's tool `command` (PROTOCOL 10 Commands through the manager): one `/crew` command for the boss. Open
 * only on his word (`hisTurn`). Then the command is read (src/core/commands.ts):
 * the forms that change nothing that matters run at once; every other one is put to him first, `Run /crew <command>?`,
 * one question at a time, and none after a no until his next prompt. Where he turned the questions off, only what
 * deletes or gives something is (`asksFirst`). What deletes something has the question it has when it is typed. A
 * command that waited in line, for its question or behind another one, runs only while the turn that called it is still
 * running.
 */
async function commandCall($: EngineInterface, st: State, e: object & { agentId?: string | undefined }, raisedBy: string): Promise<string> {
  const proof = hisTurn(st, e.agentId, raisedBy)

  if ('not' in proof) return COMMAND_REFUSALS[proof.not]

  const { office } = proof
  const read = readCommand(crewInput(e).command)

  if (read.kind !== 'command') return read.text
  if (read.group === 'now') return ranForBoss($, st, office, read, false)
  if (st.saidNo) return NO_AGAIN

  // In line behind the questions of this turn that are still open: the boss answers one at a time.
  const turn = st.turns
  let chain = st.chain

  if (chain === undefined || chain.turn !== turn) {
    let end = (): void => undefined
    const ended = new Promise<void>(resolve => (end = resolve))

    chain = { turn, tail: Promise.resolve(), ended, end }
    st.chain = chain
  }

  const before = chain.tail
  let answered = (): void => undefined

  chain.tail = new Promise<void>(resolve => (answered = resolve))

  try {
    await Promise.race([before, chain.ended])

    if (!stillAsking(st, turn)) return ASK_ENDED
    if (st.saidNo) return NO_AGAIN
    // Looked up here, behind the commands before it: one of them may have turned the questions on or off.
    if (!asksFirst(read.group, office.input().crew.manager.ask)) return await ranForBoss($, st, office, read, false)
    // A `-p` run has nobody to ask (measured: the question rejects at once there); it is known from the session's start.
    if (!st.interactive) return unasked(NO_TERMINAL, read.shown)

    // What `allow` would open stands under the question. One that would change nothing, or that names what is not
    // there, is answered as the command would answer it, and nothing is asked.
    // Of a change of position it says what stays as it is. Under `set` it says the same of a setting that opens something. What deletes has a question of its own, the one it has typed.
    const [, name = '', ...rest] = words(read.args)
    const leaving = read.sub === 'fire' ? await office.fire(name, rest[0]) : read.sub === 'drop' ? await dropOf(office, [name, ...rest]) : undefined

    if (leaving !== undefined && 'said' in leaving) return leaving.said

    // He said yes to it before, and something was in use then: it is only finished.
    if (leaving !== undefined && leaving.ask === undefined) {
      const answer = await firing($, st, name, leaving.go, true)

      $.ui.log(ranLine(read.shown, answer, true))

      return answer
    }

    const own = leaving?.ask ?? (await deleteAsk(office, read.sub, name))
    const placed = read.sub === 'submanager' || read.sub === 'move' || read.sub === 'hand' || read.sub === 'hire'
    const facts: { error: string } | { lines: string[]; asked?: AllowAsked } = read.sub === 'allow' ? await office.allowFacts(words(read.args).slice(1)) : placed ? await office.placeFacts(read.sub, words(read.args).slice(1)) : { lines: read.sub === 'set' ? await office.setFacts(name, rest) : await office.changeFacts(read.sub) }

    if ('error' in facts) return facts.error
    // Looking a name up may take seconds.
    if (!stillAsking(st, turn)) return ASK_ENDED

    const { question, labels } = own === undefined ? commandAsk(read.shown, facts.lines) : { question: own.question, labels: askLabels(own) }
    let picked: { picked: string } | { error: unknown }

    try {
      picked = { picked: await $.ui.ask(question, labels) }
    } catch (error) {
      picked = { error }
    }

    const verdict = commandAnswer(picked, read.shown, own?.yes)

    if (!verdict.run) {
      // A no of a turn that has ended is not carried into the next one.
      if (verdict.no && st.turns === turn) {
        st.saidNo = true
        st.saidNoAt = st.sys === undefined ? 0 : await st.sys.now()
      }

      return verdict.text
    }

    if (!stillAsking(st, turn)) return ASK_ENDED

    if (leaving !== undefined) {
      const answer = await firing($, st, name, leaving.go, true)

      $.ui.log(ranLine(read.shown, answer))

      return answer
    }

    return await ranForBoss($, st, office, read, true, facts.asked)
  } finally {
    answered()
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The keyboard in the pane (src/ui/ring.ts)
// ---------------------------------------------------------------------------------------------------------------

/** The engine has the keyboard where it belongs, as far as it told; so it is where nothing is known of it. */
function inPlace({ on, keys }: Keyboard): boolean {
  return on === undefined || keys.indexOf(on.key) === on.at
}

/** Calls whoever puts the keyboard back, where it is not in its place. */
function settle(keyboard: Keyboard): void {
  if (inPlace(keyboard)) return

  keyboard.settling = true
  keyboard.drawing += 1
  keyboard.wake()
}

/** The keyboard is on this button now; undefined: on one of the engine's own. */
function standOn(st: State, key: string | undefined): void {
  const { keyboard } = st

  keyboard.lost = false
  // A button that the drawing under way has no more is one of the old drawing: the keyboard then belongs on its heir.
  keyboard.on = key === undefined ? undefined : ringIn({ key, at: keyboard.keys.indexOf(key) }, keyboard.keys)
  settle(keyboard)
}

/**
 * A press or a pick that met another button than the one the keyboard belongs on, while a drawing has just moved the
 * buttons: what the boss saw there was the one before. For a third of a second nothing but that button counts, for a click
 * neither, since its button has only just come to stand under the pointer. It could raise the limit of another seat.
 */
function slipped({ keyboard }: State, element: string): boolean {
  return keyboard.on !== undefined && keyboard.on.key !== element && (keyboard.settling || !inPlace(keyboard))
}

/** Moves the keyboard to a button of the pane: whether it is there now. A refusal means that the pane does not have it, as after a click: it is not taken from where it is. */
async function toButton($: EngineInterface, st: State, key: string): Promise<boolean> {
  st.keyboard.moving += 1

  try {
    const done = await $.ui.focus({ requestId: PANE, key })

    if (done.deny === undefined) standOn(st, key)

    return done.deny === undefined
  } finally {
    st.keyboard.moving -= 1
    giveUp(st.keyboard)
  }
}

/** The engine would not have the keyboard where it belongs, and nobody tries any more: nothing is known of it then, and every press counts again. */
function giveUp(keyboard: Keyboard): void {
  if (!keyboard.settling && keyboard.moving === 0 && !inPlace(keyboard)) keyboard.on = undefined
}

/** The pane is about to be drawn with these buttons: where the one the keyboard belongs on has another place now, it has to be put back. `has`: the pane has the keyboard. */
function follow(st: State, keys: string[], has: boolean): void {
  const { keyboard } = st

  keyboard.keys = keys

  // A pane that gets the keyboard back starts anew: the engine has forgotten where it was.
  if (!has) {
    keyboard.lost = false
    keyboard.settling = false
    keyboard.on = undefined

    return
  }

  // On nobody knows which button: it goes to the first one, the tab `Team`, which does nothing by itself.
  if (keyboard.lost && keyboard.on === undefined && keys[0] !== undefined) keyboard.on = { key: keys[0], at: -1 }

  keyboard.lost = false
  keyboard.on = keyboard.on === undefined ? undefined : ringIn(keyboard.on, keys)
  settle(keyboard)
}

/**
 * Puts the keyboard back on its button after a drawing that moved it, once no other drawing follows at once. This runs from
 * the session's start on and only waits meanwhile: what a drawing starts itself is ended by the next drawing. It ends with
 * the session, whose clock then answers no more.
 */
async function keepKeyboard($: EngineInterface, st: State): Promise<void> {
  const { keyboard } = st

  for (;;) {
    while (keyboard.kept === keyboard.drawing) {
      await new Promise<void>(resolve => {
        keyboard.wake = resolve
      })
    }

    for (const ms of SETTLE_MS) {
      do {
        keyboard.kept = keyboard.drawing
        await $.clock.sleep(ms)
      } while (keyboard.kept !== keyboard.drawing)

      if (keyboard.on !== undefined && keyboard.moving === 0) await toButton($, st, keyboard.on.key).catch(() => undefined)
    }

    if (keyboard.kept !== keyboard.drawing) continue

    keyboard.settling = false
    giveUp(keyboard)
  }
}

export const register: Register = on => {
  const st: State = { role: 'inert', keyboard: { keys: [], lost: false, settling: false, moving: 0, drawing: 0, kept: 0, wake: () => undefined }, sys: undefined, loop: work => work(), office: undefined, member: undefined, hooks: undefined, hosted: false, cwd: '', mail: [], drawing: false, drawAgain: false, drawn: '', status: undefined, load: newLoad(), nonce: '', decidedFor: '', cleared: false, alone: false, worked: false, typed: [], carried: [], stored: [], ahead: [], questions: new Set(), terminal: false, hiddenAt: undefined, meter: undefined, cut: false, putBack: false, compacts: 0, whole: [], shelf: { turn: 0, seen: '' }, costless: false, interactive: false, window: undefined, closing: undefined, his: false, turns: 0, saidNo: false, saidNoAt: 0, chain: undefined, rights: {}, places: {}, open: 0, landed: undefined, midTurn: false, checks: undefined, origin: undefined, mine: undefined, starting: undefined, startedAt: 0, kit: undefined, taken: undefined, calls: { told: false, ran: new Set(), stopped: new Set(), judged: new Map() }, broken: undefined }

  on('session.start', async ($, e, next) => {
    let over = (): void => undefined

    st.starting = new Promise((resolve) => {
      over = resolve
    })

    try {
      st.startedAt = await $.clock.now()

      const answer = await next(e)

      st.cwd = e.cwd
      st.interactive = e.isInteractive === true
      await begin($, st)

      return answer
    } finally {
      st.starting = undefined
      over()
    }
  })

  on('session.end', async ($, e, next) => {
    // `/clear` ends the conversation, not the session: the office goes on (PROTOCOL 1 Lifecycle). Any other end
    // leaves the role: the process may go on with another conversation (`/resume`), which is asked anew.
    if (e.reason === 'clear') st.cleared = true
    else if (!(st.role === 'member' && st.hosted)) {
      if (st.role === 'manager') await noteTurn($, () => NOTHING_TYPED)
      leave(st)
    }

    // `/resume` may lead back to the conversation the role was decided for (the one that is open, or one he left for a
    // moment and did nothing in the other): it is looked at anew all the same, or the crew would stay away from it.
    if (e.reason === 'resume') st.decidedFor = ''

    // The process may end with the session, so what leaving wrote is on disk before it does: a member's own window's
    // beat that says closed and the line of its last turn, the office's beat that gives its folder up. (None of
    // it rejects.)
    await st.closing

    return next(e)
  })

  // The one event that tells of the conversation a `/clear` started: `session.start` is not raised for it. The
  // engine's own answer is handed back as it is, whatever happens here.
  on('classic.SessionStart', async ($, e, next) => {
    const answer = await next(e)

    if (e.source === 'clear') await afterClear($, st, e.session_id).catch(error => st.sys?.log(`after the clear: ${String(error)}`))

    // `/rewind` can also sum up the prompts behind the one he picked, or those before it. The engine raises no
    // `session.compact` for that, only this start, as it does inside of every compaction.
    if (e.source === 'compact' && st.compacts === 0) await giveAgain(st, e.session_id).catch(error => st.sys?.log(`after the summary: ${String(error)}`))

    return answer
  }).catch(($, e, next) => next(e))

  // -------------------------------------------------------------------------------------------------------------
  // The crew tools
  // -------------------------------------------------------------------------------------------------------------

  // The outer hook of them all. A call of any other tool waits for the start in the guard, below.
  on('tool.call', { tool: /^mcp__crew__/ }, async ($, e, next) => (await tooEarly($, st, next.origin.plugin)) ?? next(e))

  on('tool.call', { tool: `${TOOL}send` }, async ($, e, next) => {
    const input = crewInput(e)

    const { office } = st

    if (office !== undefined) {
      const his = 'office' in hisTurn(st, e.agentId, next.origin.plugin)

      return { result: await whole(st, () => office.send(input, his, his ? st.carried : [])) }
    }

    if (st.member !== undefined) {
      const result = await st.member.send(input, !modelsOwnCall(e.agentId, next.origin.plugin))

      // A subagent of the member sent it. The main loop has yet to read what that agent hands back: its turn is not
      // ended over a call it did not make (found by the review).
      if (e.agentId !== undefined) st.member.ending()

      return { result }
    }

    return { result: 'NOT SENT: this session is not on a crew.' }
  })

  on('tool.call', { tool: `${TOOL}card` }, async ($, e) => {
    const input = crewInput(e)

    const { office } = st

    if (office !== undefined) return { result: await whole(st, () => office.card(input)) }
    if (st.member !== undefined) return { result: await st.member.card(input) }

    return { result: 'This session is not on a crew.' }
  })

  // A wish about Crew itself: only on the boss's word, like the tool `command`. Nobody is asked: the order changes
  // nothing yet, and what comes of it is checked before it is put on.
  on('tool.call', { tool: `${TOOL}change` }, async ($, e, next) => {
    const proof = hisTurn(st, e.agentId, next.origin.plugin)

    if ('not' in proof) return { result: CHANGE_REFUSALS[proof.not] }

    return { result: await whole(st, async () => proof.office.change(crewInput(e), (await read($, turnAtom)).typed)) }
  })

  // The memory (PROTOCOL 22). A subagent works from what its own task told it, and another plugin from who knows what: both
  // may read, and keep a note of the seat's own.
  on('tool.call', { tool: `${TOOL}note` }, async ($, e, next) => ({ result: await noteCall($, st, 'note', e, next.origin.plugin) }))

  on('tool.call', { tool: `${TOOL}decide` }, async ($, e, next) => ({ result: await noteCall($, st, 'decide', e, next.origin.plugin) }))

  on('tool.call', { tool: `${TOOL}release` }, async ($, e) => ({ result: st.member === undefined ? 'NOT RELEASED: only the member that changes Crew releases.' : await st.member.release(crewInput(e), e.agentId !== undefined) }))
    // The engine ended the call, or its code broke: nothing beneath knows this tool, and the model must not take it for done.
    .catch(() => ({ result: 'NOT RELEASED: the call was ended before the checks were through. Call release again; when that happens twice, report blocked.' }))

  on('tool.call', { tool: `${TOOL}work` }, async ($, e, next) => {
    const { office } = st
    const typed = 'office' in hisTurn(st, e.agentId, next.origin.plugin) ? st.carried : []

    return { result: office === undefined ? 'Only the manager has work items.' : await whole(st, () => office.work(crewInput(e), typed)) }
  })

  on('tool.call', { tool: `${TOOL}status` }, () => ({ result: st.office === undefined ? 'Only the manager sees the team.' : st.office.status() }))

  on('tool.call', { tool: `${TOOL}spend` }, async ($, e) => {
    const { period } = crewInput(e)
    const { office } = st

    return { result: office === undefined ? 'Only the manager sees the spend.' : await whole(st, () => office.spend(typeof period === 'string' ? period : undefined)) }
  })

  // Never throws: what fails before or after the command ran is the model's to read, on one line.
  // -------------------------------------------------------------------------------------------------------------
  // Guards (PROTOCOL 9): they only ever tighten
  // -------------------------------------------------------------------------------------------------------------

  // The order (G8): Crew's own guard, then the boss's hooks by id (the first refusal ends it), then the engine and
  // whatever hooks the repository itself carries for Claude Code (they sit beneath every plugin's `tool.call` hook).
  // A subagent's tool calls pass here too (`e.agentId`), so the boss's hooks hold for them as the guard does.
  // not run: no real subagent's call was ever seen to pass a hook of the boss's.
  on('tool.call', async ($, e, next) => {
    const tool = String(e.tool)

    // A question the mod puts to the boss itself (the pane's `compact` and `clear`, the tool `command`'s) is no call of
    // a model: there is nothing to judge, and a turn that team mail started must not swallow it.
    if (ownAsk(tool, next.origin)) return next(e)

    const early = tool.startsWith(TOOL) ? undefined : await tooEarly($, st, next.origin.plugin)

    if (early !== undefined) return early

    // Its steps are answered in the model's place (`turn.step`); one that began before that was known ends here.
    if (st.idle !== undefined) return { deny: st.idle }

    st.worked = true

    // A session without a seat is not guarded and runs no hook; Crew's own tools are never hooked. Crew's own are
    // the tools it registers, by their whole names: a tool of another server that is also called `crew` passes
    // Crew's guard as it always did, and the boss's hooks hold for it.
    if (st.role === 'inert' || ownTool(tool)) return next(e)

    const input = argsOf(e)
    const hooks = st.hooks
    let deny: string | undefined
    let at: string | undefined

    // Before anything is judged, the session knows which tools the boss has a guard on as his list is now (one
    // listing of a small folder, and a read only when the office's copy changed).
    await hooks?.look()

    try {
      at = await $.session.cwd()

      // A tool that is named like Crew's own and is none of them: for the manager Crew's guard has no rule, and never
      // had; a member may use the server only when it was assigned (`MemberSide.guard`).
      const named = tool.startsWith(TOOL)

      if (named && st.member === undefined) {
        deny = undefined
      } else if (st.member !== undefined) {
        deny = await st.member.guard(tool, input, at)

        // A member's own window: what the turn did decides whether its line says `changed`, an agent's calls too.
        if (deny === undefined && st.window !== undefined && !st.window.changed) st.window.changed = changesFiles(tool, input)
      } else if (st.office !== undefined && st.sys !== undefined) {
        const ctx = st.office.guardCtx(at)

        // The manager's terminal is the boss's own: a path that cannot be resolved is judged as written. An agent
        // the boss started earlier keeps his authority while a mail turn runs beside it: a mail turn cannot start
        // one itself (its tools are the crew's and the file tools).
        deny = guardTool(e.agentId === undefined ? ctx : { ...ctx, mailTurn: false }, tool, input, (await realPaths(st.sys, tool, input, at)).real)
      }
    } catch (error) {
      // A member runs unattended and fails closed; the manager's session is the boss's own and fails open. But
      // whether a call is refused when its guard breaks is decided by the kind of a hook, never by the seat (G8): a
      // tool the boss has put a guard on is refused in the manager's terminal too.
      if (st.role === 'member' || hooks?.guarded(tool) === true) deny = CLOSED
      else st.sys?.log(`guard failed open on ${tool}: ${String(error)}`)
    }

    if (deny !== undefined) return { deny }

    if (hooks === undefined) return next(e)

    // The working folder is the session's as it is now; where the engine could not name it, the one it started in.
    const call = { tool, input, cwd: at ?? st.cwd }
    const asked = await hooks.before(call, true)

    if (asked.deny !== undefined) return { deny: asked.deny }

    // Claude Code's own check of this very line, which comes next, does not ask the boss's guards a second time.
    if (e.tool_use_id !== undefined) st.calls.judged.set(e.tool_use_id, callText(tool, input))

    let ran: Awaited<ReturnType<typeof next>>

    try {
      ran = await next(e)
    } finally {
      if (e.tool_use_id !== undefined) st.calls.judged.delete(e.tool_use_id)
    }

    // A call that was refused beneath (a permission, a hook of the repository's) did not run: nothing comes after it.
    if (beneathStopped(st, e.tool_use_id, ran.isError === true) || ran.deny !== undefined) return ran

    const notes = [...asked.notes, ...(await hooks.after(call, ran.isError === true))]

    // With no note the engine gets back the very object it gave. A helper never changes or withholds a result: its
    // note is context after it, which the model reads and the person does not see.
    // not run: no real model ever read such a note.
    return notes.length === 0 ? ran : { ...ran, context: [...(ran.context ?? []), ...notes] }
    // What escapes all of the above: after the tool ran its result stands; before it, a member is refused, and so is
    // any seat for a tool the boss has put a guard on (by the list the session last read, which asks nothing of the
    // machine).
  }).catch(($, e, next) => {
    const what = whenBroken(next.called, st.role === 'member', st.hooks?.guarded(String(e.tool)) === true)

    return what === 'on' ? next(e) : { deny: what === 'guard' ? CLOSED : HOOKS_CLOSED }
  })

  // Raised for a call that is about to run, and for no other (`beneathStopped`).
  on('tool.run', ($, e, next) => {
    if (st.hooks !== undefined && e.tool_use_id !== undefined) {
      st.calls.told = true
      st.calls.ran.add(e.tool_use_id)
    }

    return next(e)
  })

  // Claude Code's own check of a call (PROTOCOL 19). Two things happen here.
  //
  // A shell line is judged that no `tool.call` told of. A line !`command` in a skill's text runs as the skill is
  // started, and the engine announces it here alone (measured); and a line that something beneath the first guard
  // rewrote is judged as it will run. In a member's session by Crew's guard, and wherever the boss has a guard of their
  // own before that tool by it too (PROTOCOL 16), once for each line.
  //
  // What the boss gave a member is not asked about once more. Nobody sits at a run, so a question is a refusal there.
  // The engine is heard first: only a question of its own, with no rule, hook, option, plugin or organization
  // behind it, is answered with yes, and a refusal stays one.
  on('tool.check', async ($, e, next) => {
    const tool = String(e.tool)
    const shell = SHELLS.has(tool)

    if (shell) {
      const early = await tooEarly($, st, next.origin.plugin)

      if (early !== undefined) return { decision: 'deny', reason: early.deny }
      if (st.idle !== undefined) return { decision: 'deny', reason: st.idle }
    }

    const side = st.member
    const input = typeof e.input === 'object' && e.input !== null ? (e.input as Record<string, unknown>) : {}
    const judged = e.tool_use_id !== undefined && st.calls.judged.get(e.tool_use_id) === callText(tool, input)
    const hooks = shell && !judged ? st.hooks : undefined

    // As before a call: which tools the boss has a guard on is known before anything can break.
    await hooks?.look()

    const at = side === undefined && hooks === undefined ? '' : await $.session.cwd()

    if (side !== undefined && shell) {
      const deny = await side.guard(tool, input, at)

      if (deny !== undefined) return { decision: 'deny', reason: deny }
    }

    if (hooks !== undefined) {
      const { deny } = await hooks.before({ tool, input, cwd: at }, true)

      if (deny !== undefined) return { decision: 'deny', reason: deny }
    }

    const was = await next(e)

    if (was.decision === 'deny' && st.hooks !== undefined && e.tool_use_id !== undefined) st.calls.stopped.add(e.tool_use_id)
    if (side === undefined || was.decision !== 'ask' || [was.rule, was.hook, was.setting, was.plugin, was.ceiling].some(one => one !== undefined)) return was

    return (await side.granted(tool, input, at)) ? { decision: 'allow' } : was
    // What broke judged nothing: a shell line of a member's is refused, and one the boss has a guard on anywhere;
    // everything else is the engine's to decide.
  }).catch(($, e, next) => (SHELLS.has(String(e.tool)) && (st.member !== undefined || st.hosted || st.hooks?.guarded(String(e.tool)) === true) ? { decision: 'deny', reason: CLOSED } : next(e)))

  // -------------------------------------------------------------------------------------------------------------
  // What a member's session holds back while it loads (PROTOCOL 19). A session that is no member's holds nothing back.
  // -------------------------------------------------------------------------------------------------------------

  // The engine starts a server although a hook answered no, when the answer has another shape than this one, and when
  // the hook throws (measured): hence the `.catch` that says no too.
  on('mcp.connect', async ($, e, next) => {
    const kit = await kitOf($, st)
    const message = kit === undefined ? undefined : heldServer(kit, e.server, e.provider, PLUGIN)

    return message === undefined ? next(e) : { value: { isConnected: false, reason: 'policy', message } }
  }).catch(async ($, e, next) => (next.called || (await kitOf($, st)) === undefined ? next(e) : { value: { isConnected: false, reason: 'policy', message: CLOSED } }))

  // A plugin runs from the moment it is loaded (its hooks, its servers), whatever the model does.
  on('plugin.register', async ($, e, next) => {
    const kit = await kitOf($, st)
    const verdict = kit === undefined ? undefined : judgePlugin(kit, e, $.plugin.root)

    if (verdict === undefined) return next(e)

    return 'refuse' in verdict ? verdict : next({ ...e, provides: verdict.provides })
    // Also where the engine did not take the shorter list: what cannot be narrowed is not loaded.
  }).catch(async ($, e, next) => ((await kitOf($, st)) === undefined ? next(e) : { refuse: CLOSED }))

  on('prompt.attachment', { type: 'skill_listing' }, async ($, e, next) => {
    const kit = await kitOf($, st)
    const text = kit === undefined ? e.text : listedSkills(kit, e.text)

    return text === null ? { text } : next(text === e.text ? e : { ...e, text })
  }).catch(async ($, e, next) => ((await kitOf($, st)) === undefined ? next(e) : { text: null }))

  // The manager's tool `command`, registered after the guard so that the guard is the outer hook: Crew's guard and
  // then the boss's hooks judge the call first, and pass it on to this one (PROTOCOL 16). The five tools above are
  // answered before the guard sees them, as no hook applies to them.
  on('tool.call', { tool: `${TOOL}command` }, async ($, e, next) => {
    try {
      return { result: await whole(st, () => commandCall($, st, e, next.origin.plugin)) }
    } catch (error) {
      return { result: commandFailed(error, await wayOutOf($, st)) }
    }
  })

  // Members take mail from the office only: a native peer message is not read, in a run the office started and in
  // the member's own window alike.
  on('session.receive', ($, e, next) => (st.role === 'member' && e.origin.kind === 'peer' ? { consumed: 'crew members take mail from the office' } : next(e))).catch(($, e, next) => next(e))

  // -------------------------------------------------------------------------------------------------------------
  // What the model is told
  // -------------------------------------------------------------------------------------------------------------

  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)

    await started($, st)

    if (st.member !== undefined) {
      const { rules, identity } = st.member.sections()

      // The rules are the same bytes for every member (shared with the whole team where the engine's own text allows); who this one is comes last.
      return { sections: [...composed.sections, { id: 'crew:rules', text: rules, scope: 'session' as const }, ...(identity === '' ? [] : [{ id: 'crew:you', text: identity, scope: 'session' as const }])] }
    }

    if (st.office !== undefined) {
      const { crew } = st.office.input()

      if (crew.product === '') return composed

      return { sections: [...composed.sections, { id: 'crew:manager', text: managerRules(crew, st.office.view().office), scope: 'session' as const }] }
    }

    return composed
  }).catch(($, e, next) => next(e))

  // The engine tells every session to keep a memory folder under `<home>/.claude`, which a member's guard refuses:
  // 540 tokens in every request of a run that can only earn a refusal by following them. A member's memory is its
  // service document. Left out in the member's own window too: the guard refuses the folder there as well, and a
  // run and a window of one conversation then send the same system prompt. And for the manager: what the crew has to
  // remember stands in its notes and decisions (PROTOCOL 22), where the boss sees it.
  on('prompt.section', { name: 'memory' }, async ($, e, next) => {
    await started($, st)

    return st.role === 'inert' ? next(e) : { text: null }
  }).catch(($, e, next) => next(e))

  // The other half of it: what that memory holds of the repository comes with the first message, beside the CLAUDE.md
  // files (measured with a stand-in for the model: each of the two hooks alone leaves the other half in).
  on('prompt.context', async ($, e, next) => {
    await started($, st)

    const files = e.instructionFiles?.filter(file => file.kind !== 'memory')

    return st.role === 'inert' || files === undefined || files.length === e.instructionFiles?.length ? next(e) : next({ ...e, instructionFiles: files })
  }).catch(($, e, next) => next(e))

  // Every compaction of a crew conversation (PROTOCOL 22), whoever asked for it: a summary keeps what it likes of the
  // crew's lists. The engine makes one by itself (`auto`) in the middle of work, and the rest of that turn would go on
  // without them: they are put back at once, as one message behind the summary; in a run whatever the trigger. That message
  // stands on the screen like a prompt somebody typed. So where a person sits, one that was typed or asked for by a button,
  // while nothing runs, leaves them to the next prompt, beside which nobody sees them.
  // `precompute` changes nothing yet, and an agent's conversation is not the seat's.
  on('session.compact', async ($, e, next) => {
    st.compacts += 1

    const done = await next(e).finally(() => {
      st.compacts -= 1
    })

    if (e.trigger === 'precompute' || e.agentId !== undefined || done.skip !== undefined) return done

    try {
      await ensureRole($, st)

      const later = e.trigger !== 'auto' && !st.hosted
      const text = await (st.office?.compacted(later) ?? st.member?.compacted(later))

      if (st.office !== undefined) st.putBack = text !== undefined

      return text === undefined || text === '' ? done : { ...done, messages: [...done.messages, { role: 'user' as const, text, toolUses: [] }] }
    } catch (error) {
      // Without them now the lists come with the next prompt.
      st.sys?.log(`after the compaction: ${String(error)}`)

      return done
    }
  })

  // `/rewind` takes rows off the end of the conversation and leaves its id, by which the books keep what it was given.
  // Before the rows go: should they stay after all, it reads the lists twice.
  on('session.load', async ($, e, next) => {
    if (e.messages !== undefined) await giveAgain(st, e.id ?? (await $.session.id()))

    return next(e)
  }).catch(($, e, next) => next(e))

  // A prompt of his, from the first moment it is on its way (the outer hook of the two): it is on record for a load of
  // new code that comes in between, and the office asks for no such load before the prompt's turn has begun.
  on('prompt.submit', { origin: { kind: /^(composer|sdk|bridge)$/ } }, async ($, e, next) => {
    // After a `/resume` the office comes with his first prompt (`ensureRole`): asked beneath this hook alone, that
    // prompt would be on no record, and a wish in it would reach the member that changes Crew with no word of his.
    if (e.command === undefined) await ensureRole($, st)

    const { office, sys } = st

    if (office === undefined || sys === undefined || e.command !== undefined) return next(e)

    return whole(st, async () => {
      const { typed } = await read($, turnAtom).catch(() => NOTHING_TYPED)
      const at = await sys.now()

      await noteTurn($, was => withTyped(was, e.text, at))
      st.whole = [...st.whole, e.text.trim()].slice(-8)

      const entered = await next(e)

      if ('drop' in entered && entered.drop !== undefined) await noteTurn($, was => withoutTyped(was, typed, e.text))
      else landing(st)

      return entered
    })
  }).catch(($, e, next) => next(e))

  on('prompt.submit', async ($, e, next) => {
    const kind = e.origin.kind
    const typed = kind === 'composer' || kind === 'sdk' || kind === 'bridge'

    // The office's own hand-over: it carries the manager rules when this conversation has not read them.
    if (e.origin.kind === 'plugin' && e.origin.name === PLUGIN && st.office !== undefined) {
      const rules = await st.office.mailContext((await $.session.turns()) === 0)

      if (rules.blocks.length === 0) return next(e)

      const entered = await next({ ...e, context: [...(e.context ?? []), ...rules.blocks] })

      if (!('drop' in entered && entered.drop !== undefined)) rules.entered()

      return entered
    }

    if (!typed || e.command !== undefined) return next(e)

    await ensureRole($, st)

    // A member's session the boss opened by hand must not run beside a run the office started (one writer per session).
    if (st.member !== undefined && !st.hosted && (await st.member.busyElsewhere())) return { drop: 'This seat is running in the office; wait until it is idle.' }

    // G7. A member's own window: no office stands between the boss and his prompt, so the session itself puts his
    // instructions for the seat beside it, when this conversation has not read them as they are now. Never in a run
    // the office started (the office heads the mail with them), and only where the turn's line can say so.
    //
    // G9, G10. The same carrier for what a new conversation is given when its first prompt is typed here and no mail
    // came first: the seat's service document and what the conversation before it left, as one block behind the
    // instructions' own. A prompt that carries neither passes as typed.
    //
    // Watched in a real window with a stand-in for the model: each arrives once. How a real model takes them there was not.
    if (st.office === undefined && st.window !== undefined && !st.hosted) {
      // A submanager's own window (PROTOCOL 21, 22): on record before it enters, since its turn may have begun by then.
      const { side } = st.window
      const unsaid = side.spoken(e.text, (await st.sys?.now()) ?? 0)
      const enter = async (as: typeof e): ReturnType<typeof next> => {
        let passed = false

        try {
          const entered = await next(as)

          passed = !('drop' in entered && entered.drop !== undefined)

          return entered
        } finally {
          if (!passed) unsaid()
        }
      }
      const due = await st.window.side.instructed()
      const first = await st.window.side.arriving()
      // The member that changes Crew: its clone is made ready before it reads the first prompt he types here.
      const clone = await st.window.side.typed()
      // PROTOCOL 22. And what of the memory is new to this conversation, as entries of their own.
      const noted = await st.window.side.noted()

      const blocks = [...(due === undefined ? [] : [due.text]), ...(first === undefined || first.text === '' ? [] : [first.text]), ...(noted?.texts ?? []), ...(clone === undefined ? [] : [clone])]
      const entered = await enter(blocks.length === 0 ? e : { ...e, context: [...(e.context ?? []), ...blocks] })

      if (!('drop' in entered && entered.drop !== undefined)) {
        due?.entered()
        first?.entered()
        noted?.entered()
      }

      return entered
    }

    if (st.office === undefined) return next(e)

    // The manager at its spend limit takes no prompt. Dropped here, before any team mail is attached to it: mail that
    // rode a dropped prompt would be spoken for and read by nobody. The engine puts his text back in the prompt box.
    const stopped = await st.office.limitDrop()

    if (stopped !== undefined) {
      shelve($, st, e.text)

      return { drop: stopped }
    }

    // A prompt of his gets through: he is past the stop, and a text kept from before it is not brought up again.
    st.shelved = undefined

    // Mail the office holds for the manager rides the boss's own prompt, so it costs no turn of its own.
    const riding = await st.office.bossContext((await $.session.turns()) === 0)
    const sys = st.sys
    // His prompt is on its way in (see `join`): when a turn is running, the engine folds it into that turn. Noted
    // before it enters: a prompt that starts a turn of its own has started it by the time `next` resolves, and that
    // turn's start takes the note away again.
    const mine: Seen = { text: e.text.trim(), at: sys === undefined ? 0 : await sys.now() }

    // One note for each text: a prompt he took back and sent again unchanged is one prompt, and a second note of it
    // would stay behind after the first was carried into a turn.
    st.typed = [...st.typed.filter(one => mine.at - one.at < JOIN_WINDOW_MS && plain(one.text) !== plain(mine.text)), mine].slice(-8)

    const entry = async (entered: { drop?: string | undefined }): Promise<void> => {
      if (entered.drop !== undefined || sys === undefined) st.typed = st.typed.filter(one => one !== mine)
      else join($, st, await sys.now())
    }

    if (riding.blocks.length === 0) {
      let passed = false

      try {
        const entered = await next(e)

        passed = true
        // There can be something to remember where there was nothing to say.
        if ('drop' in entered && entered.drop !== undefined) riding.dropped()
        else riding.entered()

        await entry(entered)

        return entered
      } finally {
        if (!passed) st.typed = st.typed.filter(one => one !== mine)
      }
    }

    let settled = false

    try {
      const entered = await next({ ...e, context: [...(e.context ?? []), ...riding.blocks] })

      settled = true

      if ('drop' in entered && entered.drop !== undefined) riding.dropped()
      else riding.entered()

      await entry(entered)

      return entered
    } finally {
      // Whatever happened below, the mail is not left "spoken for": the office would never hand it over again.
      if (!settled) {
        riding.dropped()
        st.typed = st.typed.filter(one => one !== mine)
      }
    }
  }).catch(($, e, next) => next(e))

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) await ensureRole($, st).catch(() => undefined)

    if (e.agentId === undefined && st.office !== undefined) {
      // A prompt the mod submitted reaches the model framed ("The crew plugin sent a message: … This is how Claude
      // Code surfaces …"): the frame the office handed over is inside the turn's text, not all of it.
      const text = e.text.trim()
      const at = st.mail.findIndex(sent => sent === text || (sent.length > 40 && text.includes(sent.slice(0, 200))))

      if (at >= 0) st.mail = st.mail.slice(at + 1)

      // A turn of its own: what the tool `command` knew of the turn before is over. The turn holds a prompt of the
      // boss's when its text is a prompt he typed in the last minutes, as he typed it (the engine starts a turn with the
      // user's text), or when the engine stored such a prompt for it: several that waited for the turn before to end enter
      // together, and the turn is named after the last. A note he typed long ago proves nothing, and neither does a
      // text that only holds his words among others: a schedule's stored prompt could list the short answers he gives
      // ("ok") one on each line.
      const now = st.sys === undefined ? 0 : await st.sys.now()
      const held = begunWith(st.typed, text, now, st.ahead)

      st.ahead = []
      st.turns += 1
      st.saidNo = false
      endChain(st)
      st.his = held.length > 0
      st.carried = held.map(one => one.text)

      // A prompt that starts a turn of its own is carried by that turn: it is not waiting to be folded into another.
      st.typed = st.typed.filter(one => !held.includes(one) && !plain(text).includes(plain(one.text)))
      st.midTurn = false
      st.landed?.()

      const by = at >= 0 && !st.his ? 'office' : 'boss'

      await noteTurn($, was => withTurn(withMail(was, st.mail), { by, his: st.his }))
      st.sys?.log(`turn: ${by}`)
      // With what the session has cost so far: the office books what was spent since it last looked. It is told of
      // the turn at once and waits for the engine's figures itself.
      const reading = readingOf($)

      st.office.turnStart(by, reading)
      await meter($, st, reading)
    } else if (e.agentId === undefined && st.member !== undefined) {
      const win = st.window

      // The boss's turn in the member's own window: what the session has cost so far is kept for the turn's line.
      st.member.begins(e.text, (await st.sys?.now()) ?? 0)
      if (win !== undefined) win.base = await costOf($)

      await meter($, st, undefined, win?.base)
    }

    return next(e)
  })

  // A member's run ends with its report. The engine would call the model once more over the whole conversation so it
  // can say so (measured: one request in five, 400 chars of closing text nobody reads). When the report just sent
  // left the member nothing to work on, the mod writes the closing line and no request is made.
  //
  // Only when that report was the step's one tool call. A model may ask for several calls in one step, and it reads
  // none of their results before the next request: ended here, a card that was refused beside the report would never
  // be heard of (measured: two of three hires reported "card saved" with no card saved).
  //
  // The same hook holds every crew session to its seat's spend limit (design E9): the manager, a run the office
  // started, a member's session the boss opened. When the turn has spent what the seat had left, the step is not made:
  // the mod answers it with the office's words, and the turn ends there, between two steps, never in the middle of
  // one. A subagent's step is judged like the main loop's (the engine asks a cut step of an agent again: it is cut
  // each time). The closing step comes first: a turn that is ending anyway is not cut.
  on('turn.step', async function* ($, e, next) {
    // A session a member's model started does no work, nor does a copy of a member's window without its seat: every
    // step of it, an agent's too, is answered here.
    if (st.idle !== undefined) {
      yield { kind: 'text', index: 0, text: st.idle }
      yield { kind: 'stop', stopReason: 'end_turn', usage: null }

      return { turnId: e.turnId, index: e.index, answer: st.idle, toolUses: [], stopReason: 'end_turn', usage: null }
    }

    const closing = e.agentId === undefined && st.hosted && st.member !== undefined

    if (closing && st.member?.ending() === true && st.alone) {
      yield { kind: 'text', index: 0, text: CLOSING_WORD }
      yield { kind: 'stop', stopReason: 'end_turn', usage: null }

      return { turnId: e.turnId, index: e.index, answer: CLOSING_WORD, toolUses: [], stopReason: 'end_turn', usage: null }
    }

    if (await spentOut($, st)) {
      // The office is told of the manager's own turn that was cut (`turn.complete`), not of an agent's step.
      if (e.agentId === undefined) st.cut = true

      yield { kind: 'text', index: 0, text: LIMIT_CUT }
      yield { kind: 'stop', stopReason: 'end_turn', usage: null }

      return { turnId: e.turnId, index: e.index, answer: LIMIT_CUT, toolUses: [], stopReason: 'end_turn', usage: null }
    }

    const step = yield* next(e)

    if (closing) st.alone = step.toolUses.length === 1

    return step
  })

  // The manager's own turns are booked from what the session cost when each began and ended: the main loop's alone.
  // A subagent's turn is part of the session's one figure and shows in the turn that started it, or in the next one.
  on('turn.complete', ($, e, next) => {
    if (e.agentId === undefined && st.office !== undefined) {
      const reading = readingOf($, e.usage)

      st.office.turnEnd(reading, st.cut)
      st.cut = false
      st.midTurn = false
      void noteTurn($, was => withTurn(was, undefined))
      // The tool `command` is closed until the next turn holds a prompt of his; a question still waiting in line ends its wait.
      st.his = false
      st.carried = []
      endChain(st)
      void compactAfter($, st, reading)
    }

    // A member's own window writes a line for each turn of its main loop: the office books it from there.
    if (e.agentId === undefined && st.window !== undefined) {
      turnLine($, st.window, e.answer, e.usage)
      st.window.side.ends()
    }

    return next(e)
  })

  // For a load of the code that began in the middle of a turn: the engine tells such a load that the session is busy,
  // and then that it is not any more (`watchTurn` asks as well).
  on('session.state', ($, e, next) => {
    if (e.status === 'idle') turnOver($, st)

    return next(e)
  }).catch(($, e, next) => next(e))

  // `/crew` rows are the boss's own business with his team: the manager's model does not read them (PROTOCOL 10).
  // A run the office started is one process per wake. When a member left a background task behind (a server for a
  // colleague's check), the engine opens its next wake with a row of its own, ahead of the mail: the task "didn't
  // finish before the previous session ended". There is nothing to do about it, and a model that answers it ("No
  // response requested.") leaves its mail unread (measured). A task's notification that is stored before this
  // process has run a single tool can only be of that kind: its text is replaced by one plain line. (It does not
  // pass `prompt.submit`: the engine stores it without a turn. And a prompt row cannot be stored empty.)
  on('session.append', { door: 'prompt' }, ($, e, next) =>
    st.role === 'member' && st.hosted && e.origin.kind === 'task-notification' && !st.worked ? next({ ...e, message: { ...e.message, content: [{ type: 'text', text: ENDED_TASK }] } }) : next(e),
  ).catch(($, e, next) => next(e))

  // The prompts a turn begins with, one row each, stored before it begins (`begunWith`).
  on('session.append', { door: 'prompt' }, async ($, e, next) => {
    if (st.sys !== undefined && e.agentId === undefined && BOSS_ROWS.has(e.origin.kind)) {
      const now = await st.sys.now()
      const text = textOf(e.message.content)

      if (st.office !== undefined) st.ahead = seen(st.ahead, text, now)
      st.window?.side.stored(text, now)
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  // A prompt the boss types while the manager reads team mail does not wait for that turn to end: the engine folds
  // it into the turn and stores it as a row of its own (door `delivery`, an attachment named `queued_command`).
  // That row is half of the evidence that his words are in the turn; the prompt he typed is the other (see `join`).
  on('session.append', { door: 'delivery' }, async ($, e, next) => {
    if (st.office !== undefined && st.sys !== undefined && e.agentId === undefined && e.message.name === 'queued_command' && BOSS_ROWS.has(e.origin.kind)) {
      const now = await st.sys.now()
      const text = textOf(e.message.content)

      st.stored = seen(st.stored, text, now)
      join($, st, now)
    }

    // The same evidence in a member's own window: what is typed there proves what a submanager does with it (PROTOCOL 21, 22).
    if (st.window !== undefined && st.sys !== undefined && e.agentId === undefined && e.message.name === 'queued_command' && BOSS_ROWS.has(e.origin.kind)) {
      st.window.side.joined(textOf(e.message.content), await st.sys.now())
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  on('session.append', { door: 'command' }, ($, e, next) => {
    // In a member's session too: what `/crew` printed in its own window is the boss's business, not its model's.
    if (st.office === undefined && st.member === undefined) return next(e)

    const text = JSON.stringify(e.message.content)

    return text.includes('<command-name>/crew</command-name>') || text.includes('<local-command-stdout>crew: ') ? next({ ...e, message: { ...e.message, content: [] } }) : next(e)
  }).catch(($, e, next) => next(e))

  // -------------------------------------------------------------------------------------------------------------
  // The boss's commands (PROTOCOL 10)
  // -------------------------------------------------------------------------------------------------------------

  // Every `/crew` command, around the hook below: no load of new code is asked for while one is at work.
  on('command.run', ($, e, next) => (e.command === 'crew' ? whole(st, () => next(e)) : next(e))).catch(($, e, next) => next(e))

  on('command.run', { command: 'crew' }, async ($, e) => {
    // A command the boss did not type runs nothing: a schedule, a task's notification, another session or another
    // plugin could otherwise run a line stored for it with no question (PROTOCOL 10 Commands through the manager).
    // Only a person's origin runs; an engine that names no origin is an older one, and runs as before.
    if (!typedByPerson(e.origin?.kind)) {
      $.ui.log(TYPED_BY_BOSS)

      return { text: TYPED_BY_BOSS }
    }

    const [sub = '', ...rest] = words(e.args)

    // The engine looks at the plugin's files when a command is typed: after the script beside the launcher has put a
    // version back, the load comes with this very command, and it gets here before the start is over (0.7 ms behind it
    // in a real session: the answer was "no crew here").
    await started($, st)
    if (st.sys === undefined) return { text: 'not ready' }

    // Started from inside a member's run, or a member's window without its seat: no office is made, opened or changed there.
    if (st.idle !== undefined) {
      $.ui.log(st.idle)

      return { text: st.idle }
    }

    // A member's window is started in the layout the boss works in himself (`/crew talk`).
    if (typeof e.presentation?.isFullscreen === 'boolean') st.fullscreen = e.presentation.isFullscreen

    // Whose session this is could not be found out: the line below says so, with the way out.
    const unsure = await ensureRole($, st).then(
      () => undefined,
      (error: unknown) => ({ error }),
    )

    // An answer is shown as transcript lines the model never reads. The command's own output row is emptied for the
    // model (`session.append` above), and an emptied row draws nothing on the terminal: without these lines the
    // boss would see no answer at all (seen in a real terminal).
    // In a session without a seat that row is left as it is, and draws: there the lines would say everything twice.
    const say = (text: string): { text: string } => {
      if (st.office !== undefined || st.member !== undefined) for (const line of text.split('\n')) $.ui.log(line)

      return { text }
    }

    if (unsure !== undefined) return say(st.broken === undefined ? commandFailed(unsure.error, await wayOutOf($, st)) : brokenLine(st.broken, await wayOutOf($, st)))

    // From anywhere: a seat's own session gets the line to run elsewhere.
    if (sub === 'delete') return say(await deleteTyped($, st, st.sys, after(e.args, 1)))

    // A member's session shows the team and changes nothing of it (design E21): its own window prints what its pane
    // draws, and opens that pane when the boss asks for it.
    if (st.member !== undefined) {
      const win = st.window

      if (win !== undefined && (sub === '' || sub === 'status')) {
        await look($, st, win)

        if (sub === '' && (await $.ui.open({ id: PANE, title: win.view === undefined ? 'Crew' : `Crew · ${win.view.product}`, focus: true })).isPlaced) {
          watch($, st, win)

          return {}
        }

        if (win.view !== undefined) return say(windowText(win.view))
      }

      return say("the team is run from the manager's terminal")
    }

    if (sub === 'init' || sub === 'open') {
      const sessionId = await $.session.id()
      const target = rest[0]

      if (target === undefined && sub === 'open') {
        const crews = await knownCrews(st.sys)

        return say(crews.length === 0 ? 'no crews yet: /crew init <name>' : `crews: ${crews.map(one => `${one.name} (${one.office})`).join(' · ')}`)
      }

      if (target === undefined) return say('usage: /crew init <product> [folder]')
      if (st.role === 'member') return say('this session is a crew member')

      if (sub === 'init') {
        // A path with a space, typed without quotes, is the rest of the line: cut at the space it would name another folder, and the office would be made there.
        const folder = (rest.length > 2 ? after(e.args, 2) : rest[1]) ?? defaultOffice(st.sys, target)

        if (folder === undefined) return say('give a folder: /crew init <product> <folder>')

        const made = await initOffice(st.sys, { product: target, office: folder, sessionId, pluginRoot: $.plugin.root, cwd: st.cwd })

        if ('error' in made) return say(made.error)
        // Typed outside the manager's folder: this session stays what it is, and the office gets its own terminal.
        if (made.seated === false) return say(await launch($, st, st.sys, target, made.office, 'office made at'))

        await becomeManager($, st, made.office)
        st.decidedFor = sessionId

        return say(`${target}: office at ${made.office}`)
      }

      const opened = await openOffice(st.sys, { target, sessionId, cwd: st.cwd })

      if ('error' in opened) return say(opened.error)

      // Opening the office this session already runs would restart it and cut every run in progress.
      if (st.office !== undefined && key(st.office.view().office) === key(opened.office)) return say(`${opened.product}: already open`)

      // Its manager's terminal is another one (design E22). While that runs, a second start would put two writers on one conversation.
      if (opened.seated === false) return say((await held(st.sys, opened.office, '', await st.sys.now())) ? `${opened.product}: already open` : await launch($, st, st.sys, opened.product, opened.office, 'office at'))

      await becomeManager($, st, opened.office)
      st.decidedFor = sessionId

      return say(`${opened.product}: this is the manager's terminal`)
    }

    if (st.office === undefined && st.broken !== undefined) return say(brokenLine(st.broken, await wayOutOf($, st)))
    if (st.office === undefined) return say(`no crew here — ${HELP}`)

    const said = await crewCommand($, st, st.office, e.args).catch(async error => commandFailed(error, await wayOutOf($, st)))

    return said === undefined ? {} : say(said)
  })

  // -------------------------------------------------------------------------------------------------------------
  // The pane
  // -------------------------------------------------------------------------------------------------------------

  // Where the boss, or the engine for them, puts the keyboard.
  on('ui.focus', { requestId: PANE }, async (_, e, next) => {
    st.keyboard.moving += 1

    try {
      const done = await next(e)

      if (done.deny === undefined) standOn(st, e.element)

      return done
    } finally {
      st.keyboard.moving -= 1
    }
  })

  // A press or a pick that met another button than the one that was seen (`slipped`) does nothing.
  on('ui.press', { requestId: PANE }, (_, e, next) => (slipped(st, e.element) ? { element: e.element } : next(e)))
  on('ui.select', { requestId: PANE }, (_, e, next) => (slipped(st, e.element) ? { element: e.element, value: e.value } : next(e)))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const view = await read($, viewAtom)
    const ui = await read($, paneAtom)
    // Read only where a list of it is drawn: it can be a few hundred names.
    const gear = ui.tab === 'permissions' && ui.list !== '' ? await read($, gearAtom) : null
    const notes = ui.tab === 'notes' && ui.book !== '' ? await read($, notesAtom) : null
    const tell = (line: Promise<string>): void => void line.then(text => $.ui.toast(text)).catch(() => undefined)
    // `drop` asks what the typed command asks.
    const droppable = async (what: 'instruction' | 'hook', id: number): Promise<boolean> => {
      const ask = st.office === undefined ? undefined : await dropQuestion(st.office, what, String(id)).catch(() => undefined)

      return ask !== undefined && (await confirmed($, st, ask, `${what} ${id} is not dropped`))
    }
    // An answer about a sync or a permission: a toast, and a transcript line too where it names a command the boss can
    // type (a refusal with its step, as `… · /crew sync payments later rides its next mail`): a toast clips and leaves.
    const answered = (line: Promise<string>): void =>
      void line
        .then(text => {
          $.ui.toast(text)

          if (text.includes('/crew ')) $.ui.log(text)
        })
        .catch(() => undefined)
    // Stores where the boss is, then hands the keyboard to a button of the drawing that comes of it (src/ui/keys.ts). A
    // refusal means that the pane does not have the keyboard, as after a click: it is not taken from where it is.
    //
    // Such a press waits for the one before it. Two quick ones can come to one drawing on a busy computer: the button
    // that the first one asks for is then never drawn, and no button has the keyboard any more (seen with real keys).
    const moved = (change: (was: PaneUi) => PaneUi, hand?: (now: PaneUi) => Hand | undefined): void => {
      const go = async (): Promise<void> => {
        const now = await update($, paneAtom, change)
        const to = hand?.(now)

        if (to === undefined) return

        await toButton($, st, to.key)

        // The keyboard brings its button into view by itself; a pane without it (a click) does not. The engine keeps a button that
        // is not drawn yet in mind, and no press waits for that.
        if (to.show !== undefined) void $.ui.scroll({ in: PANE, to: { key: to.key }, block: to.show }).catch(() => undefined)
      }

      if (hand === undefined) return void go().catch(() => undefined)

      const before = st.handing === undefined ? Promise.resolve() : Promise.race([st.handing, $.clock.sleep(HAND_MS).catch(() => undefined)])

      st.handing = before.then(go).catch(() => undefined)
    }
    // From a row that opens the keyboard goes to the name at the top of its details, and from there back to the row.
    const opened = (kind: RowKind, id: string | number, open: boolean): Hand => (open ? { key: titleKey(kind, id), show: 'center' } : { key: rowKey(kind, id, false) })
    const act: PaneActions = {
      tab: tab => moved(was => ({ ...was, tab, typing: '', naming: false, picking: null, kept: keptFirst((st.office?.view() ?? view)?.rights.find(one => one.name === was.member)) })),
      pick: seat => moved(was => ({ ...was, typing: '', naming: false, picking: null, seat: was.seat === seat ? '' : seat }), now => opened('seat', seat, now.seat === seat)),
      pickWork: work => moved(was => ({ ...was, work: was.work === work ? '' : work }), now => opened('work', work, now.work === work)),
      pickInstruction: id => moved(was => ({ ...was, instruction: was.instruction === id ? 0 : id }), now => opened('instruction', id, now.instruction === id)),
      // What `/crew uninstruct <id>` does (G7).
      drop: id => void droppable('instruction', id).then(yes => yes && st.office !== undefined && tell(st.office.uninstruct(String(id)))),
      pickHook: id => moved(was => ({ ...was, hook: was.hook === id ? 0 : id }), now => opened('hook', id, now.hook === id)),
      // What `/crew unhook <id>` does (G8).
      dropHook: id => void droppable('hook', id).then(yes => yes && st.office !== undefined && tell(st.office.unhook(String(id)))),
      set: (seat, key, value) => st.office !== undefined && tell(st.office.set(seat, [`${key}=${value}`])),
      // The field stands in the place of the picker. From `Cancel` the keyboard goes back to the picker, whose menu the engine
      // opens then: the list `other…` was picked from.
      typing: what =>
        moved(
          // One field at a time: both take what is typed from the same place.
          was => ({ ...was, typing: what, naming: false, amount: '', turn: was.turn + (what === '' ? 0 : 1) }),
          now => (now.seat === '' ? undefined : what !== '' ? { key: fieldKey(now.seat, what) } : ui.typing === '' ? undefined : { key: pickerKey(now.seat, ui.typing, now.turn) }),
        ),
      // An amount the setting cannot have leaves the field open: what was typed is still there to be corrected.
      typed: (seat, what, text) => {
        const word = text.trim()
        const no = word === '' ? undefined : amountRefusal(what, word)

        if (no !== undefined) {
          // The engine empties the field at Enter and fills it only with another text than the one it was drawn with.
          moved(was => ({ ...was, amount: was.amount === word ? `${word} ` : word }))

          return void $.ui.toast(no)
        }

        if (word === '') return act.typing('')

        // The picker comes back where the field was, and the engine would open its menu there, on `default`: one more Enter
        // would take the amount back. So the keyboard goes to the seat's name, the heir of a field that is gone.
        moved(was => ({ ...was, typing: '' }))

        if (st.office === undefined) return

        tell(what === 'limit' ? st.office.limit(seat, word) : st.office.set(seat, [`compactat=${word}`]))
      },
      run: seat => st.office !== undefined && tell(st.office.run(seat)),
      pause: (seat, held) => st.office !== undefined && tell(st.office.pause(seat, held)),
      halt: seat => st.office !== undefined && tell(st.office.halt(seat)),
      limit: (seat, value) => st.office !== undefined && tell(st.office.limit(seat, value)),
      // Where no terminal can be started from here the answer is the script's path (design E19): a toast clips, so
      // that one is a transcript line too.
      open: seat =>
        st.office !== undefined &&
        void st.office
          .open(seat)
          .then(text => {
            $.ui.toast(text)

            if (!text.startsWith(seat)) $.ui.log(text)
          })
          .catch(() => undefined),
      // Both ask first (design E10, E12). The manager's conversation is this session's own: the wiring compacts it.
      compact: seat =>
        st.office !== undefined &&
        void confirmed($, st, compactAsk(seat), `${seat}: not compacted`).then(yes => {
          if (yes && st.office !== undefined) tell(seat === MANAGER ? compactAsked($, st) : st.office.compact(seat))
        }),
      clear: seat =>
        st.office !== undefined &&
        void confirmed($, st, clearAsk(seat), `${seat}: not cleared`).then(yes => {
          if (yes && st.office !== undefined) tell(st.office.clear(seat))
        }),
      // The button `sync` asks once (PROTOCOL 10 A sync of a member's core): the question and its answers are those of
      // the row he pressed in, as the pane drew it. `now` starts a run of the seat and is offered only where one can
      // start; `with its next mail` starts nothing; `no`, a text of his own and a closed dialog order nothing. What
      // the office answers is decided when it is called, by the state of that moment.
      sync: seat => {
        const ask = view?.rows.find(row => row.name === seat)?.core?.ask ?? null

        if (st.office === undefined || ask === null) return

        void asked($, st, ask.question, syncLabels(ask), `${seat}: not synced`).then(answer => {
          const how = answer === undefined ? undefined : syncPicked(ask, answer)

          if (how !== undefined && st.office !== undefined) answered(st.office.coreSync(seat, how === 'now' ? [] : ['later']))
        })
      },
      // What `/crew sync <name> off` does. It asks nothing.
      noSync: seat => st.office !== undefined && answered(st.office.coreSync(seat, ['off'])),
      hire: path => st.office !== undefined && tell(st.office.hire({ path, cwd: st.cwd })),
      budget: (work, extra) => st.office !== undefined && tell(st.office.budget(work, extra)),
      // Asks when somebody still works on it (PROTOCOL 21).
      close: work => {
        const ask = st.office?.closeAsk(work)

        void (ask === undefined ? Promise.resolve(true) : confirmed($, st, ask, `${work} is not closed`)).then(yes => yes && st.office !== undefined && tell(st.office.close(work, true)))
      },
      changeNow: () => st.office !== undefined && tell(st.office.changeNow()),
      // Positions (PROTOCOL 21): what `/crew move`, `submanager`, `hand` and `fire` do.
      ...placeActs({
        office: () => st.office,
        view: () => st.office?.view() ?? view ?? undefined,
        moved,
        told: answered,
        asked: (question, labels, undone) => asked($, st, question, labels, undone),
        confirmed: (ask, undone) => confirmed($, st, ask, undone),
        running: (name, go) => firing($, st, name, go),
        memo: st.places,
      }),
      // The tab `notes` (PROTOCOL 22): what `/crew share`, `/crew refuse` and `/crew drop` do. Only the last asks.
      ...notesActs({
        office: () => st.office,
        moved,
        show: key => void $.ui.scroll({ in: PANE, to: { key }, block: 'nearest' }).catch(() => undefined),
        read: () => void readBook($, st),
        told: line => $.ui.toast(line),
        sure: (ask, undone) => confirmed($, st, ask, undone),
      }),
      // The tab `permissions`: a press gives or takes at once, what `/crew allow` and `/crew deny` do. It asks nothing.
      ...rightsActs({
        office: () => st.office,
        view: () => st.office?.view() ?? view,
        ui,
        moved,
        keep: rows => void update($, gearAtom, () => rows),
        told: answered,
        memo: st.rights,
      }),
    }

    // Only the session that runs the office can change the team: any other draws it view only (design E16), a
    // member's own window and a second terminal whose office looks on while another one holds the folder.
    const drawn = drawPane($.ui.resolve(e), view ?? undefined, ui, act, e.props.bodyColumns, e.props.scroll.bodyRows, st.office === undefined || view?.halted === OFFICE_ELSEWHERE, gear, notes)

    follow(st, keysIn(drawn), e.props.isFocused)

    return drawn
  })
}
