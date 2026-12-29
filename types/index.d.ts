// The contract of what Crew keeps in `$.state`: the pane's view model and where the boss is in the pane. Self-contained
// by the engine's rule (no imports); `src/core/types.ts` passes these shapes on to the rest of the code.

export type Kind = 'order' | 'report' | 'ask' | 'reply' | 'tell' | 'escalate' | 'bounce' | 'nudge' | 'notice'

export type Phase = 'idle' | 'working' | 'queued' | 'waiting' | 'needs you' | 'paused' | 'elsewhere' | 'retrying'

/**
 * One setting as its picker shows it: `own`, the value the seat was given (`opus`, `40%`, `$5`, `none`; '' = none, so it
 * follows the default), and `base`, what the default is at this moment, written the same way ('' = Claude Code decides).
 */
export type Choice = { own: string; base: string }

/**
 * What a model's word stands for in this Claude Code, as a person reads it: `opus` → `opus 5.6`. `default`: what runs where
 * no model is named. `listed`: Claude Code has it in its own list of models; else it is known from a member's run alone.
 */
export type ModelName = { word: string; name: string; listed: boolean }

export type SeatRow = {
  name: string
  /** A submanager leads a module: it gives work to its members and writes no code itself. */
  kind: 'manager' | 'submanager' | 'service' | 'custom'
  /** The member that changes Crew itself: it stands under nobody but the manager and cannot be moved. Absent on every other row. */
  dev?: true
  /** The submanager it stands under; '' = the manager. */
  lead: string
  /** The orders open to it, oldest first: the work item, and who gave it (`manager`, or a submanager, which need not be the one it stands under now). */
  given: { work: string; from: string }[]
  /** The members of a submanager, in the order of the team; empty for everybody else. */
  team: string[]
  /** What a submanager and its members spent in the current calendar month, in US dollars; 0 for everybody else. */
  teamUsd: number
  phase: Phase
  /** What it is doing (`Bash npm test`), who it waits on (`on payments #or7`, `on 3 members`) or for (`for billing`), or why it needs the boss. */
  note: string
  model: string
  effort: string
  pending: number
  /** The boss put it on hold (the phase may still say something more urgent, e.g. `needs you`). */
  paused: boolean
  costUsd: number
  /** What it spent in the current calendar month, in US dollars. */
  monthUsd: number
  /** What it may spend in one calendar month, in US dollars; null = no limit. */
  limitUsd: number | null
  contextTokens: number
  /** How full its conversation is: a whole percentage of where the engine would compact it (the manager: of its window). Null when no window is known. */
  contextPercent: number | null
  /** What that percentage is a share of, in tokens; null when no window is known. */
  contextBase: number | null
  /** Whether its next request reads its conversation from the provider's cache (`warm`) or writes it again (`cold`), as far as the books know; '' = it made no request in its present conversation. */
  warmth: 'warm' | 'cold' | ''
  /** Whole minutes since its model last answered, for a warm seat at rest; null for a seat that is running, cold or without a word. */
  warmMin: number | null
  /** What the next prompt of a cold seat costs, in US dollars: an estimate. Null = no price (not cold, a model nobody priced, settings that changed since its last run). */
  nextUsd: number | null
  /** What it last did: the work id and the first line of its order, and the first line of its last report; '' = none. Always '' for the manager. */
  task: string
  last: string
  /** What git said of its folder when it last ran: how many files were changed (null = git was not asked or did not answer), the branch and the short commit ('' = none), and the first three names. */
  files: number | null
  branch: string
  commit: string
  names: string[]
  /**
   * Where its folder stands at this moment, read at every look (the keys above are of its last run): the branch it
   * has checked out, or `branch: ''` on no branch (a detached head, a rebase under way) with the first 7 characters
   * of the commit in `commit`, which is '' on a branch. Null = not known, or no repository (a custom member; an
   * office that lies in none).
   */
  head: { branch: string; commit: string } | null
  /**
   * How far the branch its folder stands on is behind what it is compared with, as the last look knew it. Null =
   * nothing of this shows: the manager, a custom member, a member without a copy or without a base, and a base of
   * which it is not known yet what it follows.
   * - `state`: `number` = `count` commits (0 = up to date); `stale` = the target is on a remote and was not fetched in
   *   the last 25 minutes; `gone` = the base's branch is gone on the remote `remote`; `wait` = no number is there;
   *   `missing` = the base names no branch of the repository.
   * - `count`: the number, only with the state `number`; null otherwise.
   * - `base`: the member's base. `target`: what it is compared with, as a line names it (the branch `main` of the
   *   remote `origin` reads `origin/main`; for a base that follows no remote, the base's own name); '' with `missing`.
   * - `local`: the target is the local base itself. `remote`: the remote's own name; '' for a local target.
   * - `shallow`: the repository is a shallow clone, and the number can be too large.
   * - `fetched`: when the target was last fetched with success, by Crew or by the owner himself; `failed`: when
   *   Crew's last fetch failed, if that was later. `at` is a time in milliseconds, `daysAgo` how many calendar days
   *   back it lies (0 = today). Both null for a local target, with `gone` and with `missing`.
   */
  behind: {
    state: 'number' | 'stale' | 'gone' | 'wait' | 'missing'
    count: number | null
    base: string
    target: string
    local: boolean
    remote: string
    shallow: boolean
    fetched: { at: number; daysAgo: number } | null
    failed: { at: number; daysAgo: number } | null
  } | null
  /**
   * The seat's core: its service document, judged against what its work is cut from. Null: no line `core`, no sign
   * and no button (a seat without a copy or a base, a custom member, one whose onboarding is not reported yet, a
   * base that is no branch here, and a question to git that only waits its turn).
   * - `state`: `behind` (the target has commits in the seat's part since its core was last checked) · `current` (it
   *   has none) · `unchecked` (the core was never checked) · `ordered` (a sync is ordered) · `syncing` (a sync was
   *   sent to the seat, or ended and waits for git) · `unknown` (git did not answer the count).
   * - `count`: with `behind`, how many commits; null otherwise. `target`: what it is compared with (`origin/main`,
   *   or the branch itself for a local target). `local`: the target is the local base itself.
   * - `sign`: what its row says of it: `core behind`, `core ?`, `sync ordered`, `syncing`, or ''.
   *   `warn`: the sign stands in the warning colour.
   * - `line`: the text of the line `core` in the details.
   * - `offer`: the button of the details in the office's own pane: `sync`, `no sync`, or null for none.
   * - `ask`: the question of the button `sync` with its answers, where that button is offered. `now` is null where
   *   no run can be started now (the question then ends with the reason).
   */
  core: {
    state: 'behind' | 'current' | 'unchecked' | 'ordered' | 'syncing' | 'unknown'
    count: number | null
    target: string
    local: boolean
    sign: '' | 'core behind' | 'core ?' | 'sync ordered' | 'syncing'
    warn: boolean
    line: string
    offer: 'sync' | 'no sync' | null
    ask: { question: string; now: string | null; later: string; no: string } | null
  } | null
  /**
   * The line `base` of the details: how the owner's local base lies to the branch of the remote it follows, where
   * the two differ. Null: no such line. `behind`: commits only the target has; `ahead`: commits only the local base
   * has. `pull`: the owner's folder, where the local base is behind and that folder has the branch checked out; ''
   * otherwise. `line`: the text of the line.
   */
  coreBase: { base: string; target: string; behind: number; ahead: number; pull: string; line: string } | null
  /** Open work ids it has an order in. */
  work: string
  sessionId: string
  root: string
  /** Open items it owes an answer to, and ones it waits on, one line each. */
  owes: string[]
  waits: string[]
  /** The button of its details that goes by its state: `retry` and `resume` run it, `pause` holds it; '' = none (at its limit, and the manager). */
  action: 'retry' | 'resume' | 'pause' | ''
  /** A window of its own can be opened: it is not working, not at its limit and has no window. */
  canOpen: boolean
  /** Its `compact at` setting, a whole percentage; null = default. */
  compactAt: number | null
  /** What the pickers of the open seat show. The manager has no model and no effort: both are empty there. */
  choices: { model: Choice; effort: Choice; compactAt: Choice; limit: Choice }
  /** The manager's row alone: whether a command that its model runs and that changes something is put to the boss first (`/crew set manager ask=on|off`). */
  asks?: boolean
}

export type WorkRow = {
  id: string
  title: string
  open: boolean
  /** How many members were ordered in it, submanagers not counted; how many of them have reported; and how many of those say that they cannot go on. */
  orders: number
  reported: number
  blocked: number
  messages: number
  budget: number
  paused: boolean
  costUsd: number
}

export type MailLine = { id: string; ts: number; from: string; to: string; kind: Kind; work: string; first: string }

/** One instruction of the boss's harness as the pane lists it: its id, whom it is for as a line says it (`orders, ghost (no such seat)`), and its whole text. */
export type InstructionRow = { id: number; whom: string; text: string }

/**
 * One hook of the boss's harness as the pane lists it: its id (hooks are numbered apart from instructions), whom it is
 * for as a line says it, its kind, when it runs, the tool, the text a call must contain ('' = none), its command as
 * one line, and the seconds the command may run.
 */
export type HookRow = { id: number; whom: string; kind: 'guard' | 'help'; when: 'before' | 'after'; tool: string; match: string; run: string; timeoutSec: number }

/** Something that was refused to a member (PROTOCOL 19): the permission or the name that would have opened it (`pr`, `skill:x`, `mcp:x`; `claude` = Claude Code's own check), the call by its program and verb (`gh pr merge`), how often, and when last. */
export type RefusedRow = { need: string; what: string; n: number; at: number }

/** What one member may do and what is assigned to it, as the pane draws it. */
export type RightsRow = {
  name: string
  kind: 'service' | 'custom'
  /** The ids of the catalog (src/core/permissions.ts) that are on, in its order. */
  may: string[]
  skills: string[]
  servers: string[]
  plugins: string[]
  /** What was given while its session was open and works from the next start only, as it is typed (`push`, `skill:x`). */
  later: string[]
  /** The server its repository lies on: `GitHub`, `Azure DevOps`; '' = another one, or no repository. */
  host: string
  /** Newest first. */
  refused: RefusedRow[]
}

/** One skill, MCP server or plugin the boss has and can assign, and where it comes from. `of`, with `repository`: the member whose repository holds it. */
export type GearRow = { kind: 'skill' | 'mcp' | 'plugin'; name: string; from: 'yours' | 'plugin' | 'built-in' | 'connector' | 'repository'; of?: string }

/** One note, or one decision, as the pane draws it. */
export type NoteRow = {
  /** In the book of a submanager: which of its two lists the note stands in. Absent in every other book, and for a note that the submanager wrote for itself. */
  part?: 'Notes' | 'Decisions'
  /** Its number in the list it stands in (`14`). A proposal has none there yet: it is named by its member and the number it has in that member's own book (`payments 9`). */
  ref: string
  /** The fact, or what was decided: one sentence. */
  says: string
  why: string
  /** Of a decision, the boss's own words it rests on; '' = none. */
  said: string
  /** The file, and the function in it, with ` · ` between; '' = none. */
  where: string
  /** Whom it concerns, as a line says it; '' = nobody but its writer. */
  whom: string
  /** Who wrote it, and in which work item; '' = not known, or none. */
  from: string
  work: string
  /** When: the time (`17:31`) for today, else the day (`26 Dec`). */
  when: string
  /** The short commit its writer stood on; '' = none. */
  commit: string
  /** The note it took the place of, with its sentence; '' = none. */
  replaces: string
  /** Its file changed since, so it may be old. */
  old: boolean
  /**
   * `proposed`: its writer would share it, and whoever keeps that list has not answered. `shared`: a member's own note that
   * stands in a shared list too. `doubt`: a shared one whose writer says something else by now. Of a decision who made it:
   * `yours` (the boss), `manager` or `submanager`. '' = none of these.
   */
  state: '' | 'proposed' | 'shared' | 'doubt' | 'yours' | 'manager' | 'submanager'
}

/** A book of notes as the list draws it. */
export type BookRow = {
  /** `*shared` (what everybody is given), `*decisions` (those the manager keeps), or a member's name. */
  book: string
  /** The submanager a member stands under; '' = the manager, and for every book that is no member's. */
  lead: string
  /** The book of a submanager: the notes and the decisions it keeps for its module. */
  module: boolean
  /** How many notes and decisions are in force in it, proposals to its keeper not counted. */
  count: number
  /** How many of them name a file that changed since. */
  old: number
  /** How many wait for a yes. */
  proposed: number
}

/**
 * One of the newest notes of all books: what the tab shows while no book is open. `book` and `ref`: where it is found, `ref` as
 * the pane names a note of an open book: its `ref`, and in the book of a submanager `s` (a note) or `d` (a decision) before it.
 * A member's note that is shared stands there once, as the shared one.
 */
export type LatestRow = { book: string; ref: string; says: string; when: string; proposed: boolean }

/** The book that is open in the tab `notes`. `all`: its notes, newest first, those of one `part` together. `text`: the document of a member (`SERVICE.md`, `JOB.md`) or of a module (`MODULE.md`): its file's name, the day it was written, and the whole of it. */
export type OpenBook = { book: string; all: NoteRow[]; text?: { name: string; when: string; body: string } }

export type View = {
  /** The books of notes: the shared one, the decisions, then the seats. Empty while none was read. */
  books: BookRow[]
  /** Newest first. */
  latest: LatestRow[]
  /** Why the notes or the positions of the members cannot be trusted now, as one line: a file of Crew's own is there and cannot be read. Absent when all is well. */
  broken?: string
  product: string
  office: string
  /** Why the office is not working; empty when it is. */
  halted: string
  /** The path of a member's window script, the file that opens its own session, `{name}` standing for the member's name; empty while the kind of machine is not known. */
  script: string
  /** The manager first. Then the members in the order of the team; with submanagers those directly under the manager, then each submanager with its members behind it. The member that changes Crew last. */
  rows: SeatRow[]
  /** What the whole team spent in the current calendar month, in US dollars: also what a member spent that is gone since. */
  monthUsd: number
  /** The words a model can be named by and what each stands for; empty while nobody knows. */
  models: ModelName[]
  works: WorkRow[]
  /** Newest last, at most 40. */
  mail: MailLine[]
  /** The instructions in force, in the order of the office's copy of the harness; empty when there is none. */
  instructions: InstructionRow[]
  /** The hooks in force, in the order of the office's copy of the harness; empty when there is none or the copy's hooks cannot be read. */
  hooks: HookRow[]
  /** What each member may do, in the order of the team; the member that changes Crew last. A submanager has no row. */
  rights: RightsRow[]
  /** A changed Crew that waits to go live in this crew, as one line; `until`: the end of that line, which says what it waits for and is not cut where the pane is narrow; `now`: `/crew now` would not wait for the members at work. Absent when none waits. */
  change?: { text: string; until: string; now: boolean }
}

/** A prompt the boss typed to the manager, cut to 1,000 characters. `wish`: the work item about Crew whose order took it along. */
export type TypedPrompt = { text: string; wish?: string }

/**
 * What a session keeps of the prompts the boss typed to the manager in this conversation, for a load of the mod's code
 * that begins in the middle of a turn. `typed`: the last three, newest last. `turn`: a turn runs, and who started it;
 * `his`: it holds a prompt of his. `mail`: the beginning of each piece of mail that was handed over and whose turn has
 * not begun. `at`: when the newest prompt was typed. `cost`: of a member with a spend limit, what the session had cost
 * when its last turn began.
 */
export type TurnNote = { typed: TypedPrompt[]; turn?: 'boss' | 'office'; his?: true; mail?: string[]; at?: number; cost?: number }

/**
 * A name (`skill:ux`) that keeps its line in the open entry of a member although a press gave it or took it away, so that
 * the next press hits the same name. `at`: where that line stands. `had`: among the names of the entry, since the member
 * had it. `refused`: there too, since it was refused to the member before the entry was opened. `list`: in the open list
 * of what can be given. `late`: at the end of the entry, since it was refused while that was open.
 */
export type KeptName = { word: string; at: 'had' | 'refused' | 'list' | 'late' }

/**
 * Where the boss is in the pane: the tab (`permissions`, `instructions` and `hooks` stand together under `Rules`), the
 * seat or work item whose details are open ('' = none), the setting of that seat whose amount is being typed ('' = none),
 * and the instruction and the hook that are open (their ids; 0 = none). Of the tab `permissions`: the member that is open there
 * ('' = none), which list of what can be given to it is open ('' = none), the page of that list (0 = the first), and
 * the names whose line stays where it is.
 */
export type PaneUi = {
  tab: 'team' | 'work' | 'mail' | 'notes' | 'permissions' | 'instructions' | 'hooks'
  /** Of the tab `notes`: the open book ('' = none), and the open note in it, named as in `LatestRow`, or the name of the open document (`SERVICE.md`); '' = none. */
  book: string
  note: string
  /** Of the open book: the page of its notes where they stand in pages, and the page of its document. 0 = the first. */
  older: number
  leaf: number
  /** The members of the open submanager stand open, to be ticked: whom each stood under when they were opened ('' = the manager), so that a tick that is taken back brings it there again. null = closed. */
  picking: Record<string, string> | null
  /** The field in which the name of a new submanager is typed stands in the place of the picker `Under` of the open seat. */
  naming: boolean
  seat: string
  typing: '' | 'limit' | 'compactat'
  /** What was typed in that field, or in the one for a name (`naming`), and cannot be: it stands there to be corrected. '' = nothing. */
  amount: string
  /** How often such a field was opened: the picker that comes back in its place is a new one each time (src/ui/keys.ts). */
  turn: number
  work: string
  instruction: number
  hook: number
  member: string
  list: '' | 'skill' | 'mcp' | 'plugin'
  page: number
  kept: KeptName[]
}

declare module 'claude-code' {
  /**
   * Crew's own tools, by the names the engine gives them. Once Claude Code has written a list of the MCP tools a
   * session had connected, a tool name outside its lists is a type error; this is where the mod's own names join them.
   */
  interface McpToolInputs {
    mcp__crew__send: { [key: string]: unknown }
    mcp__crew__card: { [key: string]: unknown }
    mcp__crew__work: { [key: string]: unknown }
    mcp__crew__status: { [key: string]: unknown }
    mcp__crew__spend: { [key: string]: unknown }
    mcp__crew__command: { [key: string]: unknown }
    mcp__crew__change: { [key: string]: unknown }
    mcp__crew__release: { [key: string]: unknown }
    mcp__crew__note: { [key: string]: unknown }
    mcp__crew__decide: { [key: string]: unknown }
  }

  interface PluginState {
    crew: {
      /** What the pane draws; the office replaces it whenever something changes. Null in a session with no crew. */
      view: Shaped<View | null>
      pane: Shaped<PaneUi>
      /** What the boss has that can be assigned, as last read; null = not read yet. Apart from the view: it can be a few hundred names, and it changes seldom. */
      gear: Shaped<GearRow[] | null>
      /** The book that is open in the tab `notes`; null = none is, or it is being read. Apart from the view: a member can have a few hundred notes. */
      notes: Shaped<OpenBook | null>
      /** What tells this process's office from any other on the same folder; made at first use, kept across a hot reload. */
      nonce: Shaped<string>
      /** This session has had a terminal; a hot reload keeps it. */
      terminal: Shaped<boolean>
      turn: Shaped<TurnNote>
    }
  }
}
