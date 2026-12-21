import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer, TurnUsage } from 'claude-code'

import { askFailure, clearAsk, compactAsk, dismissed, ownAsk, syncLabels, syncPicked } from '../src/core/asks'
import type { Ask } from '../src/core/asks'
import { DUST, contextPercent } from '../src/core/books'
import { limitOf } from '../src/core/config'
import { CLOSING_WORD, LIMIT_CUT, MANAGER_TOOLS, MEMBER_TOOLS, NESTED_SESSION, managerRules } from '../src/core/frames'
import type { ToolSpec } from '../src/core/frames'
import { changesFiles, guardTool } from '../src/core/guard'
import { HOOKS_CLOSED, ownTool, whenBroken } from '../src/core/hooks'
import { basename, dirname, key } from '../src/core/paths'
import { oneLine, uuid, words } from '../src/core/text'
import { MANAGER, PLUGIN } from '../src/core/types'
import type { PaneUi, Reading, Sys, View } from '../src/core/types'
import { OFFICE_ELSEWHERE, statusLine, statusText, windowText } from '../src/core/view'
import { TERMINAL_MS, WINDOW_BEAT_MS, terminalStarted } from '../src/core/window'
import { createOffice } from '../src/host/host'
import type { Office } from '../src/host/host'
import { defaultOffice, initOffice, knownCrews, officeLauncher, openOffice } from '../src/host/setup'
import { createHooks } from '../src/io/hooks'
import type { Hooks } from '../src/io/hooks'
import { appendHookLine, held, lookupSeat, officePaths } from '../src/io/office'
import { realPaths } from '../src/io/real'
import { sysOf, takeSeatEnv } from '../src/io/sys'
import { createMember } from '../src/member/member'
import type { MemberSide } from '../src/member/member'
import { drawPane } from '../src/ui/pane'
import type { PaneActions } from '../src/ui/pane'

// The wiring: engine events in, the office (manager session) or the member side (a member's session) called, the pane
// drawn. Rules are in docs/PROTOCOL.md; nothing here decides anything about mail.
//
// A session is one of three things, decided at `session.start` (PROTOCOL 1): the manager (its mod is the office), a
// member, or inert. An inert session costs one environment read and one store read, and has one command.

const PANE = 'crew'
const TOOL = `mcp__${PLUGIN}__`

// What the pane draws. The office replaces `view` whenever something changes; `pane` is where the boss is in it.
const viewAtom = atom({ plugin: 'crew', key: 'view' } as const, null as View | null, { shape: 'view-12' })
const paneAtom = atom({ plugin: 'crew', key: 'pane' } as const, { tab: 'team', seat: '', work: '', instruction: 0, hook: 0 } as PaneUi, { shape: 'pane-5' })
// What tells this process's office from any other on the same folder (PROTOCOL 1 One office). Kept in the session's
// state: a hot reload finds it again, another process that opened the same conversation has its own.
const nonceAtom = atom({ plugin: 'crew', key: 'nonce' } as const, '', { shape: 'nonce-1' })

type Role = 'inert' | 'manager' | 'member'

// The arguments a crew tool call may carry: everything else on the event is the engine's.
const TOOL_KEYS = ['kind', 'text', 'to', 're', 'work', 'status', 'category', 'force', 'attach', 'with', 'colleague', 'of', 'purpose', 'stack', 'owns', 'provides', 'consumes', 'ask_me', 'action', 'title', 'period'] as const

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

/** What a member reads in place of the engine's notification about a background task its last run left behind. */
const ENDED_TASK = '(A background task of your last turn ended with that turn.)'

/**
 * What follows the first `count` words of a command's arguments, as the boss typed it. A custom member's job is his
 * own words: put together again from the split words (`words`) it would lose its quotes, its apostrophes and its
 * line breaks.
 */
function after(args: string, count: number): string {
  let left = args.trimStart()

  for (let n = 0; n < count; n++) left = left.replace(/^\S+\s*/, '')

  return left.trim()
}

function specOf(tools: readonly ToolSpec[], name: string): { description: string; inputSchema: Record<string, unknown> } {
  const spec = tools.find(one => one.name === name)

  return { description: spec?.description ?? name, inputSchema: spec?.inputSchema ?? { type: 'object', properties: {} } }
}

const HELP = 'init <product> [folder] · open <product|folder> · hire <path> [name] · hire --custom <name> <job> · fire · bring · set · fetch [on|off] · sync <name> [later|done|off] · pause · resume · run · stop · talk · compact · clear · budget · close · limit · spend · instruct · instructions · uninstruct · hook · hooks · unhook · status'

const CLOSED = 'The crew guard could not check this call; nothing was run.'

/** What one loaded module holds about its session. A reload starts over with a new one. */
type State = {
  role: Role
  sys: Sys | undefined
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
  /** The conversation the role was decided for. Another id without a `/clear` before it means the boss switched conversations in this process (`/resume`). */
  decidedFor: string
  cleared: boolean
  /** A hosted member: the model's last step asked for exactly one tool call, so it has read the result of every other call it made. */
  alone: boolean
  /** A hosted member: this process has run a tool. A background task's notification that comes before that is about a task of an earlier run. */
  worked: boolean
  /** The manager: prompts of the boss's own that entered where prompts enter, with an origin the engine attests, and that no turn of their own has carried. */
  typed: Seen[]
  /** The manager: prompts the engine stored in a running turn (`queued_command` rows of an origin that can be the boss's). */
  stored: Seen[]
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
  /** What leaving a member's own window still has under way (its beat that says closed, a line being written): the session's end waits for it. */
  closing: Promise<void> | undefined
  /** The manager: the engine is compacting this conversation because the mod asked it to. One at a time. */
  compacting?: boolean
  /**
   * This process was started from inside a member's run (it carries the run's mark) and has no seat: a member's model
   * started it. It does no work: every step is answered here, and `/crew` makes nothing. Kept for the process.
   */
  nested?: boolean
  /** The manager: the text of a prompt that was dropped at its spend limit and taken out of the prompt box (`shelve`). */
  shelved?: string
}

/**
 * What a member's own window keeps going while the session holds the seat: its beat in the store, the team in its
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

/** How often a member's own window reads the team again while its pane is placed (design E21). */
const WATCH_MS = 3000

/** A text and when it was seen. */
type Seen = { text: string; at: number }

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

    const done = await $.session.compact()

    if (done.skip !== undefined) return { text: `manager: not compacted: ${oneLine(done.skip, 120)}` }

    const reading = await readingOf($)
    const after = typeof done.tokensAfter === 'number' && Number.isFinite(done.tokensAfter) && done.tokensAfter > 0 ? done.tokensAfter : 0

    if (after > 0) reading.contextTokens = after

    st.office.reading(reading)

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
 */
async function asked($: EngineInterface, question: string, labels: string[], undone: string): Promise<string | undefined> {
  try {
    return await $.ui.ask(question, labels)
  } catch (error) {
    try {
      if (!dismissed(error)) $.ui.toast(`${undone}: ${askFailure(error)}`)
    } catch {
      // A screen that is gone: nothing is left to say it on.
    }

    return undefined
  }
}

/**
 * The pane asks before it compacts or clears a seat (design E10, E12): true only for the positive label. `Cancel`,
 * any other answer and a dialog he closed are a cancel; a question that could not be put to him is said in a toast
 * (`undone`). Never rejects.
 */
async function confirmed($: EngineInterface, ask: Ask, undone: string): Promise<boolean> {
  return (await asked($, ask.question, [ask.yes, ask.no], undone)) === ask.yes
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
 * that follow (`spentOut`). A seat with no limit keeps nothing, and no step of it asks the engine anything. Never
 * rejects: `turn.start` has no catch of its own.
 */
async function meter($: EngineInterface, st: State, reading?: Promise<Reading>, known?: number | null): Promise<void> {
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

    if (usd === null) noCost($, st)
    else st.meter = { base: usd, left }
  } catch {
    // Nothing to judge by: nothing is cut.
  }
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
    win.beat = $.clock.every(WINDOW_BEAT_MS, () => {
      // A `/clear` typed here started another conversation: the seat is kept under it, and the beat carries its id.
      void ensureRole($, st)
        .then(async () => {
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

async function becomeManager($: EngineInterface, st: State, officeDir: string): Promise<void> {
  if (st.sys === undefined) return

  // One per process, not per conversation: the same conversation opened in two terminals must not run two offices.
  let nonce = await read($, nonceAtom)

  if (nonce === '') {
    nonce = uuid()
    await update($, nonceAtom, () => nonce)
  }

  st.office?.stop()
  st.mail = []
  st.office = createOffice({
    sys: st.sys,
    office: officeDir,
    pluginRoot: $.plugin.root,
    nonce,
    // The manager rules are a section of the system prompt (`prompt.compose` below). The engine sends a changed
    // system prompt only to a conversation that has not made a request yet (measured); to one that has, the office
    // gives the rules once as context of its next prompt.
    briefed: (await $.session.turns()) === 0,
    fullscreen: () => st.fullscreen === true,
    sessionId: () => $.session.id(),
    submit: async text => {
      const sent = text.trim()

      // On record before it is handed over: the engine answers this call once the prompt entered "and its turn
      // started", so `turn.start` may be here first, and a turn that is not on record would count as the boss's.
      st.mail = [...st.mail, sent].slice(-8)

      try {
        const entered = await $.prompt.submit({ text })

        if ('drop' in entered && entered.drop !== undefined) throw new Error(`prompt dropped: ${entered.drop}`)
      } catch (error) {
        // It did not enter: no turn will start with it.
        const at = st.mail.lastIndexOf(sent)

        if (at >= 0) st.mail = [...st.mail.slice(0, at), ...st.mail.slice(at + 1)]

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

  await st.office.start()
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

async function becomeMember($: EngineInterface, st: State, officeDir: string, seat: string, isHosted: boolean): Promise<void> {
  if (st.sys === undefined) return

  const side = createMember({ sys: st.sys, office: officeDir, seat, cwd: st.cwd, pluginRoot: $.plugin.root, sessionId: await $.session.id(), hosted: isHosted })

  // The seat has to be this session's in crew.json: an environment variable or a store row alone proves nothing.
  if (!(await side.start())) return

  const sys = st.sys

  st.member = side
  st.hosted = isHosted
  st.role = 'member'
  // The boss's hooks for this seat (G8). A run the office started has no screen: its lines go to the seat's file,
  // which the office reads. A session a person sits at (the member's own window) gets a transcript line.
  st.hooks = createHooks({ sys, office: officeDir, seat, closed: true, line: line => (isHosted ? appendHookLine(sys, officeDir, seat, line) : $.ui.log(line.line)) })

  await $.tool.register({ name: 'send', ...specOf(MEMBER_TOOLS, 'send'), isDeferred: false })
  await $.tool.register({ name: 'card', ...specOf(MEMBER_TOOLS, 'card'), isDeferred: false })

  // The boss opened this session himself and sits at it: it is the member's own window.
  if (!isHosted && st.interactive) await openWindow($, st, side)
}

/**
 * Finds this conversation's seat in the registry and takes the role (PROTOCOL 1 Role of a session, rules 2 and 3).
 * A conversation the registry does not know takes the manager's seat by its folder (design E22), when a person sits
 * at it and it started in a folder named `manager`: the name is looked at before anything is asked of the machine,
 * so a session that starts anywhere else costs what it always did.
 */
async function decide($: EngineInterface, st: State): Promise<void> {
  if (st.sys === undefined) return

  const id = await $.session.id()
  const seat = await lookupSeat(st.sys, id)

  st.decidedFor = id

  if (seat?.seat === MANAGER) await becomeManager($, st, seat.office)
  else if (seat !== undefined) await becomeMember($, st, seat.office, seat.seat, false)
  else if (st.interactive === true && basename(st.cwd).toLowerCase() === 'manager') await seatByFolder($, st, id)
}

/**
 * The manager's terminal starts in `<office>/manager`: a session that starts there, beside a `crew.json`, is the
 * manager's. While another office beats for the folder it is what a second terminal is: its office looks on (guard
 * on, view only) and takes over when that beat is gone; the seat in crew.json stays with the session that holds it
 * until this one's first turn after that. Never throws: `session.start` has no catch of its own.
 */
async function seatByFolder($: EngineInterface, st: State, id: string): Promise<void> {
  const sys = st.sys

  if (sys === undefined || id === '') return

  try {
    const parent = dirname(st.cwd)

    if ((await sys.real(officePaths(parent).crew))?.kind !== 'file') return

    const office = (await sys.real(parent))?.path ?? parent

    if (await held(sys, office, await read($, nonceAtom), await sys.now())) return await becomeManager($, st, office)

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
async function launch($: EngineInterface, sys: Sys, product: string, office: string, made: string): Promise<string> {
  const way = await officeLauncher(sys, { office, pluginRoot: $.plugin.root })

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

/** The role is left: nothing of the crew acts in this conversation until it is decided again. */
function leave(st: State): void {
  // A member's own window: its timers end and its beat says the window is closed.
  st.closing = st.window?.stop()
  st.window = undefined
  st.office?.stop()
  st.office = undefined
  st.member = undefined
  st.hooks = undefined
  st.hosted = false
  st.role = 'inert'
  st.mail = []
  st.typed = []
  st.stored = []
  st.drawn = ''
  st.shelved = undefined
}

/** How long a typed prompt and a stored row are looked for in each other: the engine folds a prompt in at the turn's next tool round, seconds after Enter. */
const JOIN_WINDOW_MS = 5 * 60_000

const plain = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** The last eight seen within the window, with one more. */
function seen(list: Seen[], text: string, now: number): Seen[] {
  return [...list.filter(one => now - one.at < JOIN_WINDOW_MS), { text, at: now }].slice(-8)
}

/** The row holds the prompt: its first line stands on a line of its own (as the engine writes a prompt it folds in), and all of it is there. */
function holds(row: string, text: string): boolean {
  const first = text.split('\n')[0]?.trim() ?? ''

  return first !== '' && row.split('\n').some(line => line.trim() === first) && plain(row).includes(plain(text))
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
 * lifts nothing either. Either can come first; the pair is taken off both lists. When a turn the office started is
 * running, it is the boss's from here on.
 */
function join(st: State, now: number): void {
  const typed = st.typed.filter(one => now - one.at < JOIN_WINDOW_MS)
  const stored = st.stored.filter(one => now - one.at < JOIN_WINDOW_MS)
  const pair = typed.flatMap(one => stored.filter(row => holds(row.text, one.text)).map(row => ({ one, row })))[0]

  st.typed = pair === undefined ? typed : typed.filter(one => one !== pair.one)
  st.stored = pair === undefined ? stored : stored.filter(row => row !== pair.row)

  if (pair === undefined || st.office === undefined) return

  const runtime = st.office.input().runtime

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
 */
async function ensureRole($: EngineInterface, st: State): Promise<void> {
  if (st.sys === undefined || (st.role === 'member' && st.hosted)) return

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
  await decide($, st)
}

/**
 * A session with no seat that carries the mark of a member's run: everything a run starts inherits `CREW_RUN`, so a
 * member's model started this one. It would be nobody's seat: no guard, no limit, its spend in nobody's books. A run
 * of the office that did not get its seat carries its own conversation as the mark and is no such session.
 */
function strayOf(st: State, run: string | undefined): boolean {
  return run !== undefined && st.role === 'inert' && run !== st.decidedFor
}

export const register: Register = on => {
  const st: State = { role: 'inert', sys: undefined, office: undefined, member: undefined, hooks: undefined, hosted: false, cwd: '', mail: [], drawing: false, drawAgain: false, drawn: '', status: undefined, decidedFor: '', cleared: false, alone: false, worked: false, typed: [], stored: [], meter: undefined, cut: false, costless: false, interactive: false, window: undefined, closing: undefined }

  on('session.start', async ($, e, next) => {
    const started = await next(e)

    st.cwd = e.cwd
    st.interactive = e.isInteractive === true
    st.sys = await sysOf($)
    await $.command.register({ name: 'crew', description: 'Your team of Claude sessions', argumentHint: '[init|open|hire|set|status …]' })

    // A run the office started names its seat in the environment; the variables are taken so no child inherits them.
    const env = await takeSeatEnv($)

    if (env.seat !== undefined && env.office !== undefined) {
      st.decidedFor = await $.session.id()
      await becomeMember($, st, env.office, env.seat, true)
      if (strayOf(st, env.run)) st.nested = true

      return started
    }

    // `/clear` starts a new conversation in the same session: the office goes on and follows the new id at its next turn.
    // A member's session the boss opened keeps its seat the same way (`ensureRole`).
    if (st.office !== undefined || st.member !== undefined) return started

    await decide($, st)
    if (strayOf(st, env.run)) st.nested = true

    return started
  })

  on('session.end', async ($, e, next) => {
    // `/clear` ends the conversation, not the session: the office goes on (PROTOCOL 1 Lifecycle). Any other end
    // leaves the role: the process may go on with another conversation (`/resume`), which is asked anew.
    if (e.reason === 'clear') st.cleared = true
    else if (!(st.role === 'member' && st.hosted)) leave(st)

    // A member's own window: the process may end with the session, so the beat that says closed and the line of the
    // last turn are on their way to disk before it does. (`stop` never rejects.)
    await st.closing

    return next(e)
  })

  // -------------------------------------------------------------------------------------------------------------
  // The crew tools
  // -------------------------------------------------------------------------------------------------------------

  on('tool.call', { tool: `${TOOL}send` }, async ($, e) => {
    const input = crewInput(e)

    if (st.office !== undefined) return { result: await st.office.send(input) }

    if (st.member !== undefined) {
      const result = await st.member.send(input)

      // A subagent of the member sent it. The main loop has yet to read what that agent hands back: its turn is not
      // ended over a call it did not make (found by the review).
      if (e.agentId !== undefined) st.member.ending()

      return { result }
    }

    return { result: 'NOT SENT: this session is not on a crew.' }
  })

  on('tool.call', { tool: `${TOOL}card` }, async ($, e) => {
    const input = crewInput(e)

    if (st.office !== undefined) return { result: await st.office.card(input) }
    if (st.member !== undefined) return { result: await st.member.card(input) }

    return { result: 'This session is not on a crew.' }
  })

  on('tool.call', { tool: `${TOOL}work` }, async ($, e) => ({ result: st.office === undefined ? 'Only the manager has work items.' : await st.office.work(crewInput(e)) }))

  on('tool.call', { tool: `${TOOL}status` }, async () => ({ result: st.office === undefined ? 'Only the manager sees the team.' : st.office.status() }))

  on('tool.call', { tool: `${TOOL}spend` }, async ($, e) => {
    const period = crewInput(e).period

    return { result: st.office === undefined ? 'Only the manager sees the spend.' : await st.office.spend(typeof period === 'string' ? period : undefined) }
  })

  // -------------------------------------------------------------------------------------------------------------
  // Guards (PROTOCOL 9): they only ever tighten
  // -------------------------------------------------------------------------------------------------------------

  // The order (G8): Crew's own guard, then the boss's hooks by id (the first refusal ends it), then the engine and
  // whatever hooks the repository itself carries for Claude Code (they sit beneath every plugin's `tool.call` hook).
  // A subagent's tool calls pass here too (`e.agentId`), so the boss's hooks hold for them as the guard does.
  // not run: no real subagent's call was ever seen to pass a hook of the boss's.
  on('tool.call', async ($, e, next) => {
    const tool = String(e.tool)

    // A question the mod puts to the boss itself (the pane's `compact` and `clear`) is no call of a model: there is
    // nothing to judge, and a turn that team mail started must not swallow it.
    if (ownAsk(tool, next.origin)) return next(e)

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

      // A tool that is named like Crew's own and is none of them: Crew's guard has no rule for it, and never had.
      const named = tool.startsWith(TOOL)

      if (named) {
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

    const ran = await next(e)

    // A call that was refused beneath (a permission, a hook of the repository's) did not run: nothing comes after it.
    if (ran.deny !== undefined) return ran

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

  // Members take mail from the office only: a native peer message is not read, in a run the office started and in
  // the member's own window alike.
  on('session.receive', ($, e, next) => (st.role === 'member' && e.origin.kind === 'peer' ? { consumed: 'crew members take mail from the office' } : next(e))).catch(($, e, next) => next(e))

  // -------------------------------------------------------------------------------------------------------------
  // What the model is told
  // -------------------------------------------------------------------------------------------------------------

  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)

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
  // run and a window of one conversation then send the same system prompt.
  on('prompt.section', { name: 'memory' }, ($, e, next) => (st.role === 'member' ? { text: null } : next(e))).catch(($, e, next) => next(e))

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
    // not run: an instruction as context beside a prompt in a member's own window was never tried in a real session
    // (how the model reads a block that stands beside the boss's prompt there, and that it arrives once).
    //
    // G9, G10. The same carrier for what a new conversation is given when its first prompt is typed here and no mail
    // came first: the seat's service document and what the conversation before it left, as one block behind the
    // instructions' own. A prompt that carries neither passes as typed.
    //
    // not run: the service document as context beside a prompt in a member's own window was never tried either.
    if (st.office === undefined && st.window !== undefined && !st.hosted) {
      const due = await st.window.side.instructed()
      const first = await st.window.side.arriving()

      if (due === undefined && first === undefined) return next(e)

      const blocks = [...(due === undefined ? [] : [due.text]), ...(first === undefined || first.text === '' ? [] : [first.text])]
      const entered = await next(blocks.length === 0 ? e : { ...e, context: [...(e.context ?? []), ...blocks] })

      if (!('drop' in entered && entered.drop !== undefined)) {
        due?.entered()
        first?.entered()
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

    st.typed = [...st.typed.filter(one => mine.at - one.at < JOIN_WINDOW_MS), mine].slice(-8)

    const entry = async (entered: { drop?: string | undefined }): Promise<void> => {
      if (entered.drop !== undefined || sys === undefined) st.typed = st.typed.filter(one => one !== mine)
      else join(st, await sys.now())
    }

    if (riding.blocks.length === 0) {
      riding.dropped()

      let passed = false

      try {
        const entered = await next(e)

        passed = true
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

      // A prompt that starts a turn of its own is carried by that turn: it is not waiting to be folded into another.
      st.typed = st.typed.filter(one => !plain(text).includes(plain(one.text)))
      st.sys?.log(`turn: ${at >= 0 ? 'office' : 'boss'}`)
      // With what the session has cost so far: the office books what was spent since it last looked. It is told of
      // the turn at once and waits for the engine's figures itself.
      const reading = readingOf($)

      st.office.turnStart(at >= 0 ? 'office' : 'boss', reading)
      await meter($, st, reading)
    } else if (e.agentId === undefined && st.member !== undefined) {
      const win = st.window

      // The boss's turn in the member's own window: what the session has cost so far is kept for the turn's line.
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
    // A session a member's model started does no work: every step of it, an agent's too, is answered here.
    if (st.nested === true) {
      yield { kind: 'text', index: 0, text: NESTED_SESSION }
      yield { kind: 'stop', stopReason: 'end_turn', usage: null }

      return { turnId: e.turnId, index: e.index, answer: NESTED_SESSION, toolUses: [], stopReason: 'end_turn', usage: null }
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
      void compactAfter($, st, reading)
    }

    // A member's own window writes a line for each turn of its main loop: the office books it from there.
    if (e.agentId === undefined && st.window !== undefined) turnLine($, st.window, e.answer, e.usage)

    return next(e)
  })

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

  // A prompt the boss types while the manager reads team mail does not wait for that turn to end: the engine folds
  // it into the turn and stores it as a row of its own (door `delivery`, an attachment named `queued_command`).
  // That row is half of the evidence that his words are in the turn; the prompt he typed is the other (see `join`).
  on('session.append', { door: 'delivery' }, async ($, e, next) => {
    if (st.office !== undefined && st.sys !== undefined && e.agentId === undefined && e.message.name === 'queued_command' && BOSS_ROWS.has(e.origin.kind)) {
      const now = await st.sys.now()
      const text = e.message.content.flatMap(block => (block.type === 'text' ? [block.text] : [])).join('\n')

      st.stored = seen(st.stored, text, now)
      join(st, now)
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

  on('command.run', { command: 'crew' }, async ($, e) => {
    const [sub = '', ...rest] = words(e.args)

    if (st.sys === undefined) return { text: 'not ready' }

    // Started from inside a member's run: no office is made, opened or changed from there.
    if (st.nested === true) {
      $.ui.log(NESTED_SESSION)

      return { text: NESTED_SESSION }
    }

    // A member's window is started in the layout the boss works in himself (`/crew talk`).
    if (typeof e.presentation?.isFullscreen === 'boolean') st.fullscreen = e.presentation.isFullscreen

    await ensureRole($, st)

    // An answer is shown as transcript lines the model never reads. The command's own output row is emptied for the
    // model (`session.append` above), and an emptied row draws nothing on the terminal: without these lines the
    // boss would see no answer at all (seen in a real terminal).
    const say = (text: string): { text: string } => {
      for (const line of text.split('\n')) $.ui.log(line)

      return { text }
    }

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
        const folder = rest[1] ?? defaultOffice(st.sys, target)

        if (folder === undefined) return say('give a folder: /crew init <product> <folder>')

        const made = await initOffice(st.sys, { product: target, office: folder, sessionId, pluginRoot: $.plugin.root, cwd: st.cwd })

        if ('error' in made) return say(made.error)
        // Typed outside the manager's folder: this session stays what it is, and the office gets its own terminal.
        if (made.seated === false) return say(await launch($, st.sys, target, made.office, 'office made at'))

        await becomeManager($, st, made.office)
        st.decidedFor = sessionId

        return say(`${target}: office at ${made.office}`)
      }

      const opened = await openOffice(st.sys, { target, sessionId, cwd: st.cwd })

      if ('error' in opened) return say(opened.error)

      // Opening the office this session already runs would restart it and cut every run in progress.
      if (st.office !== undefined && key(st.office.view().office) === key(opened.office)) return say(`${opened.product}: already open`)

      // Its manager's terminal is another one (design E22). While that runs, a second start would put two writers on one conversation.
      if (opened.seated === false) return say((await held(st.sys, opened.office, '', await st.sys.now())) ? `${opened.product}: already open` : await launch($, st.sys, opened.product, opened.office, 'office at'))

      await becomeManager($, st, opened.office)
      st.decidedFor = sessionId

      return say(`${opened.product}: this is the manager's terminal`)
    }

    if (st.office === undefined) return say(`no crew here — ${HELP}`)

    const name = rest[0] ?? ''

    switch (sub) {
      case '': {
        const opened = await $.ui.open({ id: PANE, title: `Crew · ${st.office.view().product}`, focus: true })

        return opened.isPlaced ? {} : say(statusText(st.office.view()))
      }

      case 'status':
        return say(statusText(st.office.view()))

      case 'hire': {
        const custom = rest[0] === '--custom'

        // The job is the rest of the line after `hire --custom <name>`, as typed.
        return say(custom ? await st.office.hire({ custom: true, ...(rest[1] === undefined ? {} : { name: rest[1] }), job: after(e.args, 3), cwd: st.cwd }) : await st.office.hire({ ...(rest[0] === undefined ? {} : { path: rest[0] }), ...(rest[1] === undefined ? {} : { name: rest[1] }), cwd: st.cwd }))
      }

      case 'fire':
        return say(await st.office.fire(name))

      case 'bring':
        // The file is the rest of the line as typed: a path may hold spaces. Quotes around it are dropped.
        return say(await st.office.bring(name, after(e.args, 2).replace(/^(["'])(.*)\1$/, '$2')))

      case 'set':
        return say(await st.office.set(name, rest.slice(1)))

      // Step 7: a round of fetches now, or the switch of the office's own fetches.
      case 'fetch':
        return say(await st.office.fetch(name))

      // Step 7, part B: a sync of a member's core. `/crew sync <name>` orders one now, `later` with the member's next
      // mail, `off` takes an order back, `done` marks the core as checked on his word. Typing it is the yes: nothing
      // is asked, as the pane's button asks. Every other form answers the usage line, which is the office's to say.
      case 'sync':
        return say(await st.office.coreSync(name, rest.slice(1)))

      case 'pause':
        return say(await st.office.pause(name, true))

      case 'resume':
        return say(await st.office.pause(name, false))

      case 'run':
        return say(await st.office.run(name))

      case 'stop':
        return say(await st.office.halt(name))

      case 'talk':
        return say(await st.office.open(name))

      // Neither asks first, as the pane's buttons do: typing the name is the confirmation.
      case 'compact':
        return say(name === MANAGER ? await compactAsked($, st) : await st.office.compact(name))

      case 'clear':
        return say(await st.office.clear(name))

      case 'budget':
        return say(await st.office.budget(name, Number((rest[1] ?? '').replace('+', ''))))

      case 'close':
        return say(await st.office.close(name))

      case 'limit':
        return say(await st.office.limit(name, rest[1] ?? ''))

      case 'spend':
        return say(await st.office.spend(rest[0]))

      // G7. Whom is the first word after `instruct`, whatever it reads: a seat may be named like a word of another
      // command, so nothing after `instruct` is a command of its own. The text is the rest of the line as typed.
      case 'instruct':
        return say(await st.office.instruct(name, after(e.args, 2)))

      case 'instructions':
        return say(await st.office.instructions())

      case 'uninstruct':
        return say(await st.office.uninstruct(name))

      // G8. Everything after `hook` is the office's to read, as typed: the command keeps its quotes and its spaces.
      case 'hook':
        return say(await st.office.hook(after(e.args, 1)))

      case 'hooks':
        return say(await st.office.hooks())

      case 'unhook':
        return say(await st.office.unhook(name))

      default:
        return say(HELP)
    }
  })

  // -------------------------------------------------------------------------------------------------------------
  // The pane
  // -------------------------------------------------------------------------------------------------------------

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const view = await read($, viewAtom)
    const ui = await read($, paneAtom)
    const tell = (line: Promise<string>): void => void line.then(text => $.ui.toast(text)).catch(() => undefined)
    // An answer about a sync: a toast, and a transcript line too where it names a command he can type (a refusal
    // with its step, as `… · /crew sync payments later rides its next mail`): a toast clips and leaves.
    const answered = (line: Promise<string>): void =>
      void line
        .then(text => {
          $.ui.toast(text)

          if (text.includes('/crew ')) $.ui.log(text)
        })
        .catch(() => undefined)
    const act: PaneActions = {
      tab: tab => void update($, paneAtom, was => ({ ...was, tab })),
      pick: seat => void update($, paneAtom, was => ({ ...was, seat: was.seat === seat ? '' : seat })),
      pickWork: work => void update($, paneAtom, was => ({ ...was, work: was.work === work ? '' : work })),
      // One row of the harness tab is open at a time, an instruction's or a hook's.
      pickInstruction: id => void update($, paneAtom, was => ({ ...was, instruction: was.instruction === id ? 0 : id, hook: 0 })),
      // What `/crew uninstruct <id>` does (G7).
      drop: id => st.office !== undefined && tell(st.office.uninstruct(String(id))),
      pickHook: id => void update($, paneAtom, was => ({ ...was, hook: was.hook === id ? 0 : id, instruction: 0 })),
      // What `/crew unhook <id>` does (G8).
      dropHook: id => st.office !== undefined && tell(st.office.unhook(String(id))),
      set: (seat, key, value) => st.office !== undefined && tell(st.office.set(seat, [`${key}=${value}`])),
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
        void confirmed($, compactAsk(seat), `${seat}: not compacted`).then(yes => {
          if (yes && st.office !== undefined) tell(seat === MANAGER ? compactAsked($, st) : st.office.compact(seat))
        }),
      clear: seat =>
        st.office !== undefined &&
        void confirmed($, clearAsk(seat), `${seat}: not cleared`).then(yes => {
          if (yes && st.office !== undefined) tell(st.office.clear(seat))
        }),
      // The button `sync` asks once (PROTOCOL 10 A sync of a member's core): the question and its answers are those of
      // the row he pressed in, as the pane drew it. `now` starts a run of the seat and is offered only where one can
      // start; `with its next mail` starts nothing; `no`, a text of his own and a closed dialog order nothing. What
      // the office answers is decided when it is called, by the state of that moment.
      sync: seat => {
        const ask = view?.rows.find(row => row.name === seat)?.core?.ask ?? null

        if (st.office === undefined || ask === null) return

        void asked($, ask.question, syncLabels(ask), `${seat}: not synced`).then(answer => {
          const how = answer === undefined ? undefined : syncPicked(ask, answer)

          if (how !== undefined && st.office !== undefined) answered(st.office.coreSync(seat, how === 'now' ? [] : ['later']))
        })
      },
      // What `/crew sync <name> off` does. It asks nothing.
      noSync: seat => st.office !== undefined && answered(st.office.coreSync(seat, ['off'])),
      hire: path => st.office !== undefined && tell(st.office.hire({ path, cwd: st.cwd })),
      budget: (work, extra) => st.office !== undefined && tell(st.office.budget(work, extra)),
      close: work => st.office !== undefined && tell(st.office.close(work)),
    }

    // Only the session that runs the office can change the team: any other draws it view only (design E16), a
    // member's own window and a second terminal whose office looks on while another one holds the folder.
    return drawPane($.ui.resolve(e), view ?? undefined, ui, act, e.props.bodyColumns, st.office === undefined || view?.halted === OFFICE_ELSEWHERE)
  })
}
