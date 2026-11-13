# Crew — module contracts (v4)

Each module's file, exports and meaning. Shapes: `src/core/types.ts`. Behaviour: `docs/PROTOCOL.md` (v4). A module exports
exactly these names (private helpers are fine). Dependency rule: `src/core/*` imports only `src/core/*` (no engine);
`src/io/*`, `src/host/*`, `src/member/*` import core and take a `Sys`; `src/ui/*` and `hooks/register.tsx` are the only
files that import `'claude-code'` at run time (`src/io/sys.ts` imports its types and touches `$`).

House rules for all code:
- TypeScript strict, `noUncheckedIndexedAccess`. No `any`. No Node or DOM APIs (the mod runtime has neither `process`,
  `fs`, `path` nor `fetch`; it has `Date`, `Math.random`, `crypto.randomUUID`, `setTimeout`, `console`).
- Every path goes through `src/core/paths.ts`; never concatenate with `/`. Every file text through `src/core/text.ts`.
- Never mutate an argument: state in, new state out. No classes.
- Tests: `tests/<name>.test.ts(x)`, kit from `'claude-code/testing'`; io/host/member tests use `tests/helpers/fakesys.ts`.
  Gates from the repo root: `npm run gates` (= `claude plugin validate .` · `npx tsc -p .` · `claude plugin test .`).
- Comments say what the code cannot: the rule implemented (PROTOCOL section) or the platform fact behind a line.
  User-facing strings are short and literal: labels, actions, numbers. No explanatory copy in the UI.

---

## Core (pure)

### `src/core/paths.ts`, `src/core/text.ts` — exist. Read them for the style.

Two helpers of `text.ts` that the books rest on: `usd(amount)` (`$0.42`, how every amount is shown) and
`localMonth(ts, offsetMin)` (`YYYY-MM` of a moment in a zone `offsetMin` minutes east of UTC: the calendar month spend
is counted in; the zone itself is read in `src/io/sys.ts`).
Two readings of `paths.ts` that hold on Windows alone (PROTOCOL 1): `expandHome(p, home)` under a Windows home reads
`/c/x` and `/mnt/c/x` as `C:\x`, and `resolve(cwd, p)` reads a `p` that starts with one slash as the root of the
drive `cwd` stands on.

### `src/core/types.ts` — the shared shapes

Plain JSON data and function types; nothing in it imports the engine. The shapes the pane draws (`Kind`, `Phase`,
`SeatRow`, `WorkRow`, `MailLine`, `View`, `PaneUi`) live in `types/index.d.ts` and are passed on from here.
Constants: `MANAGER`, `BOSS`, `OFFICE`, `ONBOARD` (the pseudo work id of the onboarding order), `PLUGIN`. Fields a
builder would not guess:

- `CrewFile.dayExtra?` — added to the budget of every `day:` scope (`/crew budget today +n`); absent = 0.
- `OpenItem.deliveredAt?` — when the recipient's model read it. `handedAt?` — start of the first run that carried it,
  even one that failed; `deliveredAt` is never later than this. `state?` and `stateAt?` (order only) — the latest
  report on it said `blocked` or `partial`, and when that report was written. `replaces?` (order only) — ids of the open
  orders this one replaced, oldest first, back to the newest one the member had read.
- `Action` — `run`, `compact`, `manager`, `write`, `remind`, `drop`, `tell`, `synced`, `compacted`. `drop { seat, ids }`
  takes envelopes out of a seat's queue unread: their recipient is gone, or their item is no longer open.
- `Runtime.running[seat]` = `{ startedAt, activity, compact, batch, asked? }` (`asked`: a compaction the boss asked
  for). `Runtime.elsewhere` undefined = the liveness check failed and nobody is able. `Runtime.windows[seat]` =
  `'opening' | 'open'`: the boss has the member's own window open, or asked for it; `Runtime.opening[seat]` = when he
  asked; `Runtime.compactAsked[seat]` = he asked for a compaction now. All three live in memory only.
- `Member` — `root` is where its runs start. A service hired into a copy also has `source` (the boss's repo, its main
  working tree), `owns` (the hired path inside it, `''` = all of it), `base` (the branch work is cut from), `bring`
  (untracked files copied into the copy), `tree?` (the linked worktree of his the hire was typed in) and `worktree`
  (the copy, `<office>/members/<name>/repo`). `worktree` and `root` are worked out from the office at every load and
  never stored.
- `MemberSettings.limit` (US dollars a month, `null` = none) and `.compactAt` (a whole percentage 10 to 95, `null` =
  the team's growth rule alone). `CrewFile.manager.limit?` / `.compactAt?` (absent = none), `CrewFile.terminal?` (how a
  terminal is started for a window; absent = the platform's own way).
- `Envelope.ride?` — the office's note about work the boss did with a member himself; outside every count.
- `SeatStats` — `contextWindow?` (of the model its last run ran on), `sessionUsd?` (the running total of its
  conversation that the books cover; absent = the books have not seen this conversation's total), `sessionId?` (the
  manager's seat only: the conversation `sessionUsd` is of), `cut?: 'limit'` (its last run or turn was stopped at the
  spend limit), `cleared?` (the boss cleared it and its new conversation has not been told what is open).
- `HostFile.spend: MonthSpend` (`{ month: 'YYYY-MM', seats }`: what a limit is judged by), `.windows` (seat → the
  highest `n` of its window lines that is booked), `.compacting` (seats a compaction runs for).
- `SpendKind` = `run | compact | turn | window | unseen`; `SpendLine` = one line of the spend log `{ ts, seat, kind,
  works, model, in, out, usd }`.
- `Reading` = `{ sessionId, usd, contextTokens, contextWindow, model, tokensIn?, tokensOut? }`: what the engine says
  the manager's session has cost and holds at one moment; `usd` is the running total, `null` when the engine names none.
- `RunOutcome` gained `sessionUsd` (the result's `total_cost_usd`; 0 without a result), `model` (from `system/init`;
  `''` when none was seen) and `contextWindow` (0 when unknown).
- `WindowBeat` = `{ sessionId, at, open }`, `WindowLine` (one turn the boss had in a member's window), `Platform` =
  `windows | mac | linux | wsl`.
- `Sys.storeKeys()` — every key the store holds (asked only by `/crew open` with no name).
- `SeatRow.paused` — the boss's own hold, whatever the phase says. `SeatRow.monthUsd`, `.limitUsd`, `.contextPercent`,
  `.action`, `.canOpen`, `.compactAt` — what the row's figures and its open row are drawn from. `View.script` — the
  path of a member's window script with `{name}` where the name goes; `''` while the kind of machine is not known.

### `src/core/config.ts`

```ts
export const DEFAULT_POLICY: Policy
// maxChars 1500, maxReportChars 4000, maxOrderChars 8000, askBudgetPerPair 6, maxOpenAsksPerPair 2, tellBudgetPerPair 4,
// escalateBudget 3, orderBudget 4, workMessageBudget 80, managerHoldMs 600_000, askPatienceMs 900_000, maxParallel 4,
// maxBatch 12, maxBatchChars 24_000, maxAttachChars 12_000, triage true, compactAboveTokens 30_000, retryMs 30_000,
// runTimeoutMs 2_700_000
export const LEAN_TOOLS = 'Bash,PowerShell,Read,Edit,Write,Glob,Grep'
export const FULL_DISALLOWED = 'SendMessage,ListAgents,CronCreate,CronDelete,CronList,ScheduleWakeup,RemoteTrigger,PushNotification'
export const SERVICE_DEFAULTS: MemberSettings // sonnet, medium, auto, LEAN_TOOLS, userSettings false, mcp false, autocompact '200k', push false, limit null, compactAt null
export const CUSTOM_DEFAULTS: MemberSettings  // the same with tools null, userSettings true, mcp true
export const RESERVED_NAMES: readonly string[] // manager boss office all crew me onboard constructor + con prn aux nul com1-9 lpt1-9
export const EFFORTS: readonly Effort[]

export function newCrew(product: string, managerSessionId: string, now: number): CrewFile
/** A path below what a member owns, as crew.json may name it and the boss may type it (`/crew bring`): relative, no drive, no climb out, written with `/`. Undefined for anything else. */
export function relPath(raw: unknown): string | undefined
/** A member's own folder in the office: `<office>/members/<name>`. */
export function memberDir(office: string, name: string): string
/** Where a member's copy lies: `<office>/members/<name>/repo`. */
export function worktreeOf(office: string, name: string): string
/** The folder of the boss's that a member answers for: `source` joined with `owns` for a member that works in a copy, else its root. What the overlap rule compares. */
export function claimOf(member: Member): string
/** Any JSON → a complete CrewFile (a missing or wrongly typed field takes its default); undefined when it is not an object with `v: 1` and a product. A product name that is no valid name is read as its nearest safe form (`safeName`). For a member with `source`, and for a custom member whose desk is its own folder, `worktree` and `root` are worked out from `office` (read with no office, such a member stays only when the file names a root). A member is dropped when it lacks name or sessionId, when its name is no seat name or is taken by an earlier member, when its `owns` names a path outside the repo, or when its root breaks a rule a hand edit could break (PROTOCOL 1 Roots). `base` is read as none when it holds anything a shell reads as more than a name; `bring` keeps only `relPath`s; `manager.limit` is kept when above 0, `manager.compactAt` when it is 10 to 95, `terminal` when it is a list of non-empty words. A work item with an unusable or repeated id is dropped. A tag that is missing, malformed or held by an earlier member is made again; `nextWork` is raised above every `W-<n>`; `dayExtra` is kept when it is 1 or more. */
export function normalizeCrew(raw: unknown, office?: string): CrewFile | undefined
/** A member's own overrides over the defaults of its kind; `null` is a value of its own. `limit` and `compactAt` follow the same rule. */
export function effective(crew: CrewFile, member: Member): MemberSettings
/** What a seat may spend in one calendar month, in US dollars; null when it has no limit (and for a name that is no seat). A member's is its effective setting; the manager's is `crew.manager.limit`. */
export function limitOf(crew: CrewFile, seat: string): number | null
export function findMember(crew: CrewFile, name: string): Member | undefined
/** `manager` or a member. */
export function isSeat(crew: CrewFile, name: string): boolean
/** undefined when `name` can be a new seat (PROTOCOL 1 Names; also not a retired name). Else one line saying why. */
export function seatNameError(name: string, crew: CrewFile): string | undefined
/** The same for a product name: same pattern, reserved words and device names. */
export function productNameError(name: string): string | undefined
/** A free seat name from a folder name: safeName(basename), `-2`, `-3`… when taken or retired, `svc-…` when reserved or shorter than 2. */
export function nameFromPath(root: string, crew: CrewFile): string
/** 2–4 lower-case letters from the name (any first letter: `orders` → `or`), unique among members and retired tags; the one-letter tags `m`, `b`, `o` are the pseudo-seats'. */
export function tagFor(name: string, crew: CrewFile): string
/** `m` manager, `b` boss, `o` office, else the member's tag (`x` for an unknown seat). */
export function tagOf(crew: CrewFile, seat: string): string
/** PROTOCOL 1 Roots. `protect` = folders a root may not equal, contain or lie inside besides the office (the plugin folder, `<home>/.claude`). `home` = the home folder: a root may not be it or contain it. A service hired into a copy (`source` given, with `owns`, `base` and `tree`): `root` is the folder the boss typed; it and `source` both pass the rules, the member is refused when what it answers for holds, or lies inside, what another member answers for (`<root> overlaps what <other> owns (<its path>).`), and the member's own root becomes `worktreeOf(office, name)` joined with `owns`. `tree` is kept when it is not `source`. A service without `source` is refused when its root overlaps another member's. A custom member's desk is `memberDir(office, name)`, or a folder below `<office>/desks`. Refuses an empty session id and one already held by the manager or a member. The caller has already resolved `root` to its real path and checked it exists. */
export function addMember(crew: CrewFile, input: { name?: string; kind: 'service' | 'custom'; root: string; office: string; protect: string[]; home?: string; job?: string; sessionId: string; now: number; source?: string; owns?: string; base?: string; tree?: string }): { crew: CrewFile; member: Member } | { error: string }
/** The crew as crew.json holds it in the office `office` (what `saveCrew` writes): a member that works in a copy without `root` and `worktree`, a custom member at its own desk without `root`. They follow from the office the file lies in. */
export function storedCrew(crew: CrewFile, office: string): Record<string, unknown>
/** Notes a file the boss had copied into a member's copy, so that it is copied again when the copy is made anew. Once per file. Refuses an unknown member, one that has no copy, and a name that is no `relPath`. */
export function addBring(crew: CrewFile, name: string, file: string): CrewFile | { error: string }
/** Removes the member and records its name and tag in `retired`. */
export function removeMember(crew: CrewFile, name: string): CrewFile | { error: string }
export type MemberPatch = { [K in keyof MemberSettings]?: MemberSettings[K] | 'default' } & { paused?: boolean }
/** Sets overrides; `'default'` removes one. Refuses an effort outside EFFORTS, an unknown member, and a value that could not be one argv word. */
export function setMember(crew: CrewFile, name: string, patch: MemberPatch): CrewFile | { error: string }
/** `/crew limit`: `who` is a member (its own value; `default` removes it), `manager` (its limit; `default` and `none` both remove it) or `all` (the default of both kinds of member, not the manager's; `kept` names the members whose own value stands before it). `word` is an amount (`5`, `$12.50`: digits with at most two decimals, above 0), `none` or `default`. Anything else: `usage: /crew limit <name|manager|all> <usd|none|default>`. */
export function setLimit(crew: CrewFile, who: string, word: string): { crew: CrewFile; kept: string[] } | { error: string }
/** `/crew set <name|manager> compactat=<n|default>`: a member's own value (`default` removes it), or `crew.manager.compactAt` (`default` and `none`: the engine's own autocompact decides). Not a whole percentage from 10 to 95: `compactAt is a whole percentage from 10 to 95, or default.` */
export function setCompactAt(crew: CrewFile, who: string, word: string): CrewFile | { error: string }
/** `model=opus effort=high`, `model opus`, `mode=acceptEdits`, `tools=default`, `mcp=on`, `push=off`, `user=on` (userSettings), `autocompact=150k`, `limit=5` (`none`, `default`), `compactat=40` (also `compact-at`, `40%`, `none`, `default`), `paused=true` → a patch. `compact` and `autocompact` mean the engine's flag. */
export function parseSet(words: string[]): { patch: MemberPatch } | { error: string }
export function openWork(crew: CrewFile, title: string, now: number): { crew: CrewFile; work: Work } // id `W-<nextWork>`
export function closeWork(crew: CrewFile, id: string, now: number): CrewFile | { error: string }
export function workOf(crew: CrewFile, id: string): Work | undefined
/** An open work item, or `onboard`: what the `work` of an envelope may name. */
export function isOpenWork(crew: CrewFile, id: string): boolean
/** Message budget of a scope: policy.workMessageBudget plus the work's extraBudget (a `day:` scope: plus `dayExtra`, 0 by default). */
export function budgetOf(crew: CrewFile, scope: string): number
/** Adds to a work's extraBudget; for a `day:` scope to `dayExtra`, which holds for every day. Refuses an unknown or closed work item and an amount that is not a whole number above 0. */
export function raiseBudget(crew: CrewFile, work: string, extra: number): CrewFile | { error: string }
/** PROTOCOL 8. `claude` is the resolved executable as argv prefix. No free text in argv. */
export function launchArgv(input: { claude: string[]; crew: CrewFile; member: Member; pluginRoot: string; office: string; fresh: boolean }): { argv: string[]; env: Record<string, string> }
/** The command of a member's own window: the flags of `launchArgv` (called with `fresh: false`) less the headless ones (`-p`, `--input-format`, `--output-format`, `--verbose`, `--permission-prompts`, each with its value) and less `--resume <id>`: the script adds the conversation itself. Built from `launchArgv`, so the two lists cannot drift apart (a test holds them together). `settings`: a settings file, added as `--settings <path>` at the end. `env`: the no-push variables unless push is on, and the `core.longpaths` pair for an office on Windows; no `CREW_SEAT`, `CREW_OFFICE` or `CREW_RUN`. */
export function windowArgv(input: { claude: string[]; crew: CrewFile; member: Member; pluginRoot: string; office: string; settings?: string }): { argv: string[]; env: Record<string, string> }
/** Rows of `claude agents --json`; undefined when the text is not a JSON array (warning lines before the array are skipped). Only rows with a string `sessionId` are kept. */
export function parseAgents(stdout: string): { sessionId: string; kind: string; pid?: number; name?: string; status?: string }[] | undefined
```

`launchArgv` order: `[...claude, '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
fresh ? '--session-id' : '--resume', sessionId, '-n', '<product>-<name>', ('--model', m)?, ('--effort', e)?,
('--add-dir', memberDir(office, name))? (a member that works in a copy: its service document lies one folder above
its start folder), '--permission-mode', mode, '--permission-prompts', 'none', '--plugin-dir', pluginRoot, '--no-chrome'
(no browser integration: a window started without it did not share the runs' prompt cache), ('--tools', list)? |
('--disallowedTools', FULL_DISALLOWED)?, ('--setting-sources', 'project,local')?, ('--strict-mcp-config')?,
('--autocompact', n)?]`. env: `CREW_SEAT`, `CREW_OFFICE`, `CREW_RUN` = the member's session id (the mark everything
the run starts inherits, `src/io/procs.ts`), `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: '1000'`, and when
`push` is off the five no-push forms: `GIT_TERMINAL_PROMPT: '0'`, `GH_TOKEN: 'crew-no-push'`, `GIT_CONFIG_COUNT: '5'`,
`GIT_CONFIG_KEY_0..4: 'url.crew-no-push://blocked/.pushInsteadOf'`, `GIT_CONFIG_VALUE_0..4: 'https://', 'http://',
'ssh://', 'git://', 'git@'` (git reads each pair as config and rewrites the push URL of that remote form to a scheme no
transport handles: `git push` exits 128, fetch is untouched). A seat belt, not a wall (PROTOCOL 8). For an office on
Windows (`office` stands under a drive letter or on a share), push on or off, one pair more is counted in:
`GIT_CONFIG_KEY_<n>: 'core.longpaths'`, `GIT_CONFIG_VALUE_<n>: 'true'` (`n` is 5 and `GIT_CONFIG_COUNT` is `'6'` with
the no-push pairs, 0 and `'1'` without). `windowArgv` carries the same pairs.

### `src/core/stream.ts`

```ts
export type StreamEvent = Record<string, unknown>
/** Assembles stdout pieces (which split anywhere) into parsed JSON lines. Lines that are not JSON objects are dropped. */
export function lineReader(): { push: (text: string) => StreamEvent[] }
export type RunState = {
  sawInit: boolean
  /** `system/init` listed the plugin among `plugins` AND `mcp__<plugin>__send` among `tools`. */
  modLoaded: boolean
  /** One short line for the pane, at most 60 chars: the latest tool call (`Edit src/a.ts`, `Bash npm test`, `send ask → payments`), `thinking` or `compacting`. */
  activity: string
  toolResults: number
  /** The model has begun to answer the run's first request (a `thinking_tokens` estimate or an assistant message was seen): from then on the provider's cache holds what that request wrote. */
  answered: boolean
  /** Context size from the latest assistant message's usage (input + cache read + cache creation + output); after a compaction, what the engine says is left. A subagent's messages do not move it. */
  contextTokens: number
  /** Context size at the first assistant message of this run. */
  firstContext: number
  /** The run's folder, from `system/init`, so activity lines show paths relative to it. */
  cwd?: string
  /** The model of the run's own loop, as `system/init` names it; '' until an init was seen. */
  model: string
  compacted?: { pre: number; post: number }
  /** What turns that were not the run's own spent (a `result` of origin `task-notification` came before the run's): added to the run's outcome. */
  carried?: { costUsd: number; tokensIn: number; tokensOut: number }
  /** Set by the `result` event of the run's own turn. */
  outcome?: RunOutcome
}
export function newRunState(): RunState
/** The state after one more event. The `result` event of the run's own turn sets `outcome`; a `result` whose `origin.kind` is `task-notification` (the engine closing the notification of a background task an earlier run left behind, before this run's turn has begun) only adds what it spent to `carried`. The outcome's cost is the sum of the per-model `costUSD` of `model_usage_since_last_result` (what this wake spent); when that field is missing, `total_cost_usd` (the whole conversation) for a run that succeeded and $0 for one that failed. Its tokens are the per-model counts when there are any (the `usage` field is all zero for a /compact wake and leaves out subagents), else `usage`. `sessionUsd` is the result's `total_cost_usd`, `model` the init's, `contextWindow` that model's window as the result's usage names it (0 when it names none). */
export function reduceRun(state: RunState, event: StreamEvent, pluginName: string): RunState
/** The `result` event's outcome when there was one. Else a failed outcome: `cannot start` (that reason, or exit code -1 without a reason) with the stderr tail after it (`cannot start: <why>`); else our own reason (`timeout`, `stopped`); else the stderr tail (last 400 chars); else `no result` / `no result, exit <code>`. A run that saw init without the mod is failed with error `no mod`, whatever else happened. */
export function finishRun(state: RunState, end: { code: number | null; stderr: string; reason?: 'timeout' | 'stopped' | 'cannot start' }): RunOutcome
/** PROTOCOL 6 Failures: `hold` for `no mod`, `cannot start` and `cannot start: …`; `fresh` for "No conversation found"; `resume` for a session id that is "already in use"; else `retry`. (`stopped` is the boss's own halt: the caller does not ask.) */
export function failureMove(outcome: RunOutcome): FailureMove
```

### `src/core/guard.ts` (PROTOCOL 9)

```ts
export type GuardCtx = {
  role: 'member' | 'manager'
  seat: string
  cwd: string
  office: string
  /** The user's home folder (`Sys.home`). Without it home is read off the office, cwd, plugin folder and roots when they have a home's shape; a `~` path is ignored when that fails too. */
  home?: string
  pluginRoot: string
  /** A member's own root (a custom member's desk lies inside the office and is still its own). For a service that works in a copy it is the member's folder in the office, `<office>/members/<name>`. */
  ownRoot?: string
  /** Member only, one that works in a copy: the places inside `ownRoot` it may change (its worktree, its service document); the rest of its folder it only reads. Absent: all of `ownRoot` is its to change. */
  writes?: string[]
  /** Each seat's folder: a repo, a desk, or a member's folder in the office. A member's context also lists, under a colleague's name, that colleague's path inside the member's own copy when both work in one repo. */
  roots: { name: string; root: string }[]
  /** The boss's own repos that the members' copies are worktrees of (and the working tree a hire was typed in). Closed to every member and to the manager's model, whatever `readRepos` says. */
  sources?: string[]
  /** Manager only: may read and write member repos that lie outside the office, and read (never change) the members' folders inside it, in a turn the boss started. */
  readRepos: boolean
  /** Manager only: the running turn was started by team mail. */
  mailTurn: boolean
  /** Session names of crew seats (`<product>-<name>`), for the native SendMessage rule. */
  sessionNames: string[]
  /** Member only: the boss lets this member push and open pull requests (its `push` setting), so the push rule is not applied. */
  push?: boolean
  /** Manager only: what else in the office only the boss may change, as full paths: the launchers, and `CLAUDE.md`, `CLAUDE.local.md`, `.claude` and `.mcp.json` where a session started in the office would load them. */
  sealed?: string[]
}
/** The form paths are compared in (PROTOCOL 9 Path comparison): home expansions, `/c/x` and `/mnt/c/x` → `c:/x`, `key`, lower-cased. */
export function cmp(path: string, home?: string): string
/** Path arguments of a tool call: the known ones of the file tools (Read/Edit/Write `file_path`, NotebookEdit `notebook_path`; Glob search root = `path` else cwd, joined with the pattern's leading literal folders; Grep search root = `path` else cwd) and, for any other tool, every string argument that is path-shaped (absolute, a home spelling, starts with `./`, `../`, `~`, a `file://` URL, one word that climbs or names a `.claude` folder); those count as written to and searched. A `command` argument is not listed: it is a command line. `write` says whether the call changes the file. */
export function toolPaths(tool: string, input: Record<string, unknown>, cwd: string): { path: string; write: boolean; search: boolean }[]
/** A deny reason, or undefined, for one path. `search`: an ancestor of a protected root is denied too. `write`: the call changes the file. */
export function guardPath(ctx: GuardCtx, path: string, mode: { write: boolean; search: boolean }): string | undefined
/** Tokens of a shell command that look like paths, quotes resolved, `--x=/a/b` split at `=`, home forms expanded when `home` is given. Best effort; never throws. */
export function commandPaths(command: string, home?: string): string[]
/** Deny reason for a Bash or PowerShell command: the path rules on every word that can be a path, and for a member the push rule (without `push`), the kill rule, the stash rule (in a copy) and the rule against starting Claude. The command is read as a POSIX shell and as PowerShell would cut it. */
export function guardCommand(ctx: GuardCtx, command: string): string | undefined
/** Whether a tool call may have changed files: what the line of a turn in a member's own window calls `changed`. `Edit`, `Write` and `NotebookEdit` do; a shell command does unless every command of the line is one the guard lists as reading, with no writing flag (`find -delete`), no output sent to a file (other than `/dev/null` or another stream) and no `$(…)` that is not all readers. A command that cannot be read counts as a change. Never throws. */
export function changesFiles(tool: string, input: Record<string, unknown>): boolean
/** One entry point for the `tool.call` hook. `real` maps a path (as `toolPaths` gives it) to its link-resolved form when the caller resolved it: both forms are then judged. Member: every tool, a `command` argument by the command rules and every path argument by the path rule. Manager: the members' zones (their folders in the office open for reading with readRepos outside a mail turn; repos outside the office open whole with readRepos), the boss's own repos (`sources`) never, the office's own files, `sealed` and desk settings in any turn, and in a mail turn only the crew tools (`mcp__crew__*`) and Read/Glob/Grep/Edit/Write pass, reading inside the office and writing under `work/` and to `ARCHITECTURE.md`. `SendMessage` whose `to` is a crew session name → deny, for either role. */
export function guardTool(ctx: GuardCtx, tool: string, input: Record<string, unknown>, real?: Record<string, string>): string | undefined
```

Deny texts (the model acts on them, keep them exact):
- a colleague's zone (its repo or desk, its folder in the office, and its path inside the member's own copy when both work in one repo): `<path> belongs to <owner>. Ask <owner> with the crew send tool (kind=ask).`
- an ancestor of someone's zone (search/command; inside one's own copy only for a file tool's search): `Stay inside your own repo: <path> reaches into <owner>'s.`
- one of the boss's own repos (`sources`), for either role: `That folder is the owner's own copy.` — for a member that works in a copy (`writes` is set): `That folder is the owner's own copy. Work in your worktree.`
- office, plugin folder, `<home>/.claude`, `<home>/.claude.json`: `That is the team's office or the crew tool itself; use the crew tools.` (a member may read a `*.md` file that lies directly in `<home>/.claude`, by the Read tool or a read-only command; no write, no wildcard, nothing deeper). The same text for a member's write inside `ownRoot` that is in none of its `writes`.
- write under own `.claude/`: `Ask the boss to change this repo's Claude settings.`
- a member's command that ends processes by name (`pkill`, `killall`, `taskkill /IM`, `Stop-Process -Name`, `kill $(pgrep …)`): `That ends every process of that name: a colleague's and the boss's too. End your own by its pid (keep $! when you start it) or by the port it listens on.`
- a member in a copy, `git stash` in any form but `git stash list` and `git stash show`: `Commit to your branch instead.`
- a member's command that starts Claude (the command word `claude`, as a path too, with `.exe`, `.cmd` or `.bat`; behind `env`, `sudo`, `nohup`, `time`, `exec`, `xargs`, `timeout` and their flags; through `npx`, `bunx`, `pnpx`, `pnpm dlx|exec|run`, `yarn dlx|exec|run`, `npm exec|x`, `bun x|run`, or the bare `yarn|pnpm|bun claude`, naming `claude`, `claude-code` or `@anthropic-ai/claude-code`; not `command -v claude`, not `npm run claude`): `Starting a session is the office's job.`
- manager on a member's zone (a desk under `desks/` is part of the office and is the manager's to read): `<owner> owns <path>. Ask or order <owner> instead.`
- manager, mail turn — a tool other than the crew tools and Read/Glob/Grep/Edit/Write, a path outside the office, a write outside `work/**` and `ARCHITECTURE.md`: `This turn was started by team mail. In it only the crew tools work, and Read, Glob, Grep, Edit and Write inside the office (writes: work/ and ARCHITECTURE.md). Anything else only the boss can ask for: say so in your last line.`
- manager, any turn, a write (file tool) or any command path on `crew.json`, `crew.bak.json`, `.crew/**`, `cards/**` of the office and on what `sealed` lists (in a command also the bare words `open-*.cmd|command|sh`, `CLAUDE.md`, `CLAUDE.local.md`): `That file is the office's own; the boss changes the team with /crew.` (reading them with Read/Glob/Grep is allowed)
- manager, any turn, a write (file tool, or a command that is not read-only) to `.claude/**` or `.mcp.json` in a desk (`members/<name>/…`, `desks/<name>/…`): `Ask the boss to change this repo's Claude settings.`
- push / PR, member without `push`: `Local commits only; the boss pushes and opens pull requests.`
- member, a command read as a POSIX shell reads it, with a group glued to a word (`pay(ments)`, a name pattern in zsh): `The crew guard cannot read ( ) inside a path. Spell the path out, or quote the text.`
- SendMessage: `Use the crew send tool to reach <name>.`

How a command line is judged (the limits are listed at the top of the file):
- Every word that can be a path is resolved against the folder the line is in at that point (`cd`, `pushd`,
  `Set-Location`, `git -C`, a subshell) and judged as written: a command's words are not resolved through links. A
  quoted string or heredoc that holds a command line of its own is read the same way, three levels deep.
- Member: every such word is a search, so a folder above a colleague's root, the office or the crew tool is refused like
  the place itself. One exception: inside its own copy a command that starts above a colleague's path passes (`cd ../..
  && make`), where a file tool's search from there is refused. Manager: a word is a search only for a command that
  walks down (`rg`, `ag`, `ack`, `find`, `fd`, `tree`, `grep -r`, `Get-ChildItem -Recurse`); a search or a wildcard path
  that reaches down into a member's folder is refused wherever it starts, in the office or above it.
- A command changes the files it names unless it only reads. Read-only: `ls ll dir cat bat more head tail tac nl wc file
  stat du find rg ag ack grep egrep fgrep diff cd chdir pushd test [ [[ realpath readlink md5sum shasum sha256sum jq cut
  od strings type get-content gc get-childitem gci get-item gi test-path resolve-path select-string sls set-location sl
  push-location`, and an input redirection. `find` with `-delete -exec -execdir -ok -okdir -fprint -fprint0 -fprintf
  -fls` and `rg --pre` are not.
- The push rule, for a member whose `push` is off (what `echo` and `printf` print is not read): `git … push`,
  `gh … pr create`, `gh … pr merge`; `git send-pack`, `git subtree push`, `git remote set-url`; `gh api`, `gh release`,
  `gh auth`, `gh repo create|sync|fork|edit|delete|rename|archive|unarchive|deploy-key|set-default`; any word that names
  `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_n`, `GIT_CONFIG_VALUE_n`, `GIT_CONFIG_GLOBAL`, `GIT_CONFIG_SYSTEM`,
  `GIT_CONFIG_NOSYSTEM`, `GIT_CONFIG_PARAMETERS`, `GIT_SSH`, `GIT_SSH_COMMAND`, `GIT_ASKPASS`, `GH_TOKEN`,
  `GH_ENTERPRISE_TOKEN`, `GITHUB_TOKEN` or `GH_HOST`; a `git` command with a word that holds `insteadof`, `pushurl`,
  `credential.`, `core.sshcommand` or `core.hookspath`.

### `src/core/cards.ts`

```ts
/** A card from tool input. `purpose` (required, 200 chars) and `stack` (one line, 240 chars) are refused when too long, with the length; the lists are cut to 12 items of 160 chars. */
export function normalizeCard(input: Record<string, unknown>, who: { name: string; kind: 'service' | 'custom' }, now: number): { card: Card } | { error: string }
export function parseCard(text: string | undefined): Card | undefined
/** Compact text for prompts: `name — purpose`, then `stack:`, `owns:`, `provides:`, `consumes:`, `ask me:` sections that have entries, as `- item` lines. */
export function renderCard(card: Card): string
/** `orders — handles checkout and order state` or `orders — (no card yet)`. */
export function cardLine(name: string, card: Card | undefined): string
/** One `cardLine` per member, then `manager — plans and coordinates`. */
export function directoryText(crew: CrewFile, cards: Record<string, Card>): string
```

### `src/core/ledger.ts` (PROTOCOL 3, 4 Totals, 5 step 2)

```ts
export function newLedger(): Ledger
export function scopeOf(env: { work?: string; ts: number }): string      // work, else `day:<utcDay(ts)>`
export function pairKey(a: string, b: string): string                     // names sorted, joined by `|`
/** A scope's stats; zeroes when it has none yet (a `day:` scope with none of its own is paused when the newest day scope before it is paused). */
export function statsOf(ledger: Ledger, scope: string): ScopeStats
/** Ingest re-check, rules 1–3 of PROTOCOL 4 for an envelope as written (no budgets): undefined when admissible. Who may send what: the manager `order ask reply tell bounce`, a member `ask reply tell report escalate`, the office `order nudge notice`. `boss` sends nothing (`boss is not on the team.`) and receives nothing. */
export function admissible(ledger: Ledger, env: Envelope, crew: CrewFile): string | undefined
/** Folds one admissible envelope read from `owner`'s outbox: `seq[owner]`, scope totals and counters (a `ride` notice is not counted), pause at the budget (`budgetOf`; `onboard` never pauses), open items opened, replaced, closed or marked. A new order notes the orders it replaced (`replaces`); a `blocked`/`partial` report sets `state` and `stateAt`. A `done` report that closes its order adds the order id to `doneOrders`. */
export function fold(ledger: Ledger, env: Envelope, crew: CrewFile, owner: string): Ledger
export function openTo(ledger: Ledger, seat: string): OpenItem[]
export function openFrom(ledger: Ledger, seat: string): OpenItem[]
export function orderOf(ledger: Ledger, work: string, seat: string): OpenItem | undefined
/** Whether a report answered the order that is (or was) the live one: `re` is the open order's id or in `doneOrders`. False = "about a replaced order". */
export function reportIsCurrent(ledger: Ledger, report: Envelope): boolean
/** The batch was read by `to` at `now`: sets `deliveredAt` on the open items among it, never later than their `handedAt`; for each envelope with a work, clears `state` and `reminded` of the recipient's open order in that work unless the envelope is that order, is a `nudge`, or was sent before the report that set the state. `now` is when the recipient's model read the batch: for a member the start of the run that carried it. */
export function deliver(ledger: Ledger, batch: Envelope[], to: string, now: number): Ledger
/** A run carried these items to `to` and failed; `at` is the start of that run. Sets `handedAt` on the undelivered open items among the batch; only the first such time is kept. The items stay undelivered. */
export function handed(ledger: Ledger, batch: Envelope[], to: string, at: number): Ledger
export function remind(ledger: Ledger, ids: string[]): Ledger
/** Closes every open item to or from a seat that left. */
export function dropSeat(ledger: Ledger, seat: string): Ledger
export function dropWork(ledger: Ledger, work: string): Ledger
/** Ends a scope's pause; the scope gets stats of its own, so a `day:` scope stops taking the pause of the day before. */
export function unpause(ledger: Ledger, scope: string): Ledger
/** Whether an envelope still matters to its recipient: false for an order/ask/escalate whose open item is gone (answered, replaced, closed). */
export function live(ledger: Ledger, env: Envelope): boolean
```

### `src/core/policy.ts` (PROTOCOL 3 Inference, 4)

```ts
export type SendCtx = {
  from: string
  crew: CrewFile
  ledger: Ledger
  /** The sender's own envelopes of today and yesterday, oldest first (those with `n` above `ledger.seq[from]` are not ingested yet and are folded in first). */
  recent: Envelope[]
  now: number
  /** Manager only: the running turn was started by the boss (needed to open work items). */
  bossTurn?: boolean
  /** A member's run the office started: the ids of the batch it was started with (host.json `inflight`). With it a report's `re` is the order the run read (PROTOCOL 3 Reports). Absent when it is not known (a session opened by hand, the manager's side): `re` is then the open order. */
  batch?: string[]
}
export function capFor(kind: Kind, policy: Policy): number
/** PROTOCOL 3 Inference and the `re` of a report; also turns a `bounce` with `colleague` and no text into "Take this to <colleague> directly." Keeps `auto` and `urgent` only on what the office writes. */
export function complete(draft: Draft, ctx: SendCtx): { draft: Ready } | { error: string }
/** `complete`, then rules 1–6. */
export function validate(draft: Draft, ctx: SendCtx): Verdict
export const TRIAGE_LABELS: readonly [decision: string, detail: string]
export const TRIAGE_REFUSAL: string
/** PROTOCOL 4 rule 8, checked by the member side (it needs a file): an onboarding `done` report from a member that has no card. */
export const NO_CARD_REFUSAL: string
/** A member's `escalate` without `force` while `policy.triage` is on. */
export function needsTriage(draft: Ready, crew: CrewFile): boolean
```

### `src/core/draft.ts`

```ts
/** What a model handed the send tool, as a draft from `from`. Only fields of the right type are taken; an id typed with its `#` loses it. An unknown kind is kept as an empty kind, which validation refuses. Shared by the office (the manager's send) and the member side. */
export function draftOf(from: string, input: Record<string, unknown>): Draft
```

### `src/core/frames.ts` (PROTOCOL 7) — every text a model reads

```ts
export type FrameCtx = {
  /** The recipient. */
  seat: string
  crew: CrewFile
  ledger: Ledger
  cards: Record<string, Card>
  /** Attachment texts by office-relative path; undefined = could not be read (the frame says so). */
  files: Record<string, string | undefined>
  /** End the frame with the directory. */
  directory: boolean
  again: boolean
  /** Its last run was stopped at the spend limit with this mail in it: the count line says so in place of the plain "sent again". */
  cut?: boolean
  /** The conversation was lost, or the boss cleared it: head the frame with "your earlier conversation is gone; re-read <document>" (a service in a copy: the full path of `SERVICE.md` beside it; else the crew's `serviceDoc`; a custom member: `JOB.md`) and `orders`: the member's open orders as envelopes, with their texts, and behind them the asks it had read and not answered (those in the batch are not repeated). */
  lost?: { orders: Envelope[] }
}
/** What the mod answers a step with when the seat's spend limit is reached: `[crew] The office stopped this turn here: this seat's spend limit is reached. The work is not finished.` The office knows a run that was cut by this text. */
export const LIMIT_CUT: string
/** What a session that a member's model started gets in place of every step, and of `/crew`: `[crew] This session was started from inside a member's run. Starting sessions is the office's job.` */
export const NESTED_SESSION: string
export function indent(text: string): string                          // two spaces before every line
/** The prompt of one run or one manager turn. The count line (`[crew] 2 messages`, with `(sent again: your last run was cut off)` when `again`, or the limit's form when `cut`) leaves `ride` notes out; they stand under `[crew] Work the boss did with a member himself`, and a batch of notes alone has no count line. */
export function renderBatch(batch: Envelope[], ctx: FrameCtx): string
export const MEMBER_RULES: string                                      // byte-identical for all members: no name, no roster; at most 265 words (a test counts)
/** Seat, kind, product, root, the service document, and the member's branches (the shared rules only say "your branches"). A service in a copy is told what the copy is, the one path it may change when it owns less than the repo, how an order's branch is cut (`git switch -c crew/<name>/<work> <base>`, never checking out `<base>` itself) and the branch for what the boss asks it himself (`crew/<name>/direct`). A service that works in place: `crew/<work>`. */
export function memberIdentity(member: Member, crew: CrewFile): string
export function managerRules(crew: CrewFile, office: string): string   // a section of the manager's system prompt; once as prompt context for a conversation that had already talked (PROTOCOL 7)
export function onboardText(member: Member, crew: CrewFile): string
export function nudgeText(asks: OpenItem[], orders: OpenItem[]): string
/** The sync notice: `cards changed: a, b. Update <office>/ARCHITECTURE.md.` and under it the text of each named card (`renderCard`; a missing one as its `(no card yet)` line). No name: `the team changed. Update …`. `exists` false (there is no ARCHITECTURE.md yet): `Create` in place of `Update`. */
export function syncText(names: string[], cards: Record<string, Card>, office: string, exists?: boolean): string
export const COMPACT_PROMPT: string                                    // `/compact At most 150 words. Keep: …`: identity, open threads, pointers to the service doc; drop file contents and finished work (an uncapped summary cost more than the compaction saved)
/** The tool's answer for an accepted send: `sent #or7 to payments` (+ `; the answer wakes you — end your turn` for ask/escalate; + `; nothing else is open — end your turn with the word done` for a report when `last`: it leaves the member no other order to work on). */
export function receipt(env: Envelope, last?: boolean): string
export const NOT_SENT = 'NOT SENT: '                                   // prefix of every refusal the send tool answers
export function stdinLine(text: string): string                        // {"type":"user","message":{"role":"user","content":text}} + '\n'
/** Context blocks for a boss prompt: held mail under "Team mail the boss has not seen; his message does not answer it.", the office's `ride` notes as a block of their own under "Work the boss did with a member himself", and, when `owed` is not empty, "waiting on you: …". Empty array when there is nothing. */
export function bossContext(batch: Envelope[], owed: OpenItem[], ctx: FrameCtx): string[]
export type ToolSpec = { name: string; description: string; inputSchema: Record<string, unknown> }
export const MEMBER_TOOLS: readonly ToolSpec[]                         // send, card
export const MANAGER_TOOLS: readonly ToolSpec[]                        // send, card, work, status, spend
```

Tool inputs (schemas must match):
- member `send`: `{ kind: 'ask'|'reply'|'tell'|'report'|'escalate', text, to?, re?, work?, status?, category?, force? }`, required `kind`, `text`.
- manager `send`: `{ kind: 'order'|'ask'|'reply'|'tell'|'bounce', text?, to?, re?, work?, attach?: string[], with?: string[], colleague? }`, required `kind`.
- member `card`: `{ of?, purpose?, stack?, owns?, provides?, consumes?, ask_me? }` — with `of` (or no field at all) it reads (`of` omitted = the directory); with `purpose` it writes the caller's own card. manager `card`: `{ of? }`, read only.
- manager `work`: `{ action: 'open'|'close'|'list', title?, work? }`. manager `status`: `{}`. manager `spend`:
  `{ period?: string }` (`month, last, YYYY-MM or all.`).
Descriptions are short, state the caps, and never change between versions without need (changing one drops every
session's prompt cache).

### `src/core/schedule.ts` (PROTOCOL 6)

```ts
/** No window of its own open or opening (`runtime.windows`, asked first), not paused, not at its spend limit (`atLimit`), no hold, session not live elsewhere, retry time passed (`runtime.elsewhere` undefined = nobody is able). */
export function able(input: PlanInput, seat: string): boolean
/** A queue's batch: the head always, then more while within maxBatch and maxBatchChars (`frameSize`). Envelopes that are no longer `live` are left out. */
export function batchFor(queue: Envelope[], ledger: Ledger, policy: Policy, sizes?: Record<string, number>): Envelope[]
export function isUrgent(env: Envelope): boolean
/** Chars an envelope will take in a frame, for batching: its text plus its attachments — what the office measured when it took the order in (`sizes['att:<id>']`), else `maxAttachChars` each — plus 600 per card in `with`. */
export function frameSize(env: Envelope, policy: Policy, sizes?: Record<string, number>): number
/** Backoff after `attempts` failed runs in a row: retryMs, then 5 min, then 30 min. */
export function retryDelay(attempts: number, policy: Policy): number
/** Mail of the manager's queue that may ride on a boss prompt: done/partial reports, replies, and the office's notes about work he did with a member himself (`ride`). */
export function rideAlong(queue: Envelope[]): Envelope[]
/** Everything the office should do now. Each action's precondition is removed by applying it, so applying all of them and planning again yields nothing new for an unchanged world. */
export function plan(input: PlanInput): Action[]
/** The seats a plan would start (a run or a compaction) if no session were open elsewhere: what is worth the live-session check and the fast tick. Empty while nothing can start. */
export function startable(input: PlanInput): string[]
```

`plan` covers, in this order: stale pending mail (`drop`), member runs, manager delivery, obligations 1–2, undeliverable
mail, onboarding sync, compaction. `runtime.halted` set → no actions at all. A compaction the boss asked for
(`runtime.compactAsked`, for a member that has a conversation) takes its place before the runs of the same pass, is not
stopped by a pause, and skips every test of the natural rule; the natural rule also asks the member's `compactAt` (the
percentage reached **and** the growth above the baseline). A `ride` note in the manager's queue never makes a
hand-over due, and a manager at its limit is handed nothing. Why a seat cannot run is one of `gone`, `paused`, `limit`,
`hold`, `elsewhere` (a window, or a session live in another process), `retry`, `unchecked`; an urgent notice about an
order that cannot reach its seat is not written to the manager while the boss himself holds that seat's window. The sync notice it writes names the
members; the office puts the changed cards' text in its place (`syncText`), since the scheduler has no files.
A `run` action's `again` (the frame says "sent again") is true only when the seat has failed attempts and the batch
holds an id of the batch its cut-off run carried (`SeatStats.lastBatch`): new mail for a seat that once failed is not
marked. The scheduler knows three states of mail, not two: queued, delivered, and *on its way* (in the books, still in
`outgoing` because its sender's run or turn has not ended); obligations and the manager's hand-over wait for the third.

### `src/core/view.ts`

```ts
export function phaseOf(input: PlanInput, seat: string): { phase: Phase; note: string }
/** `script` is `View.script`: the path of a member's window script with `{name}` for the member's name. An office that only looks on (`runtime.halted` is `OFFICE_ELSEWHERE`) draws as working whoever the books name (`host.inflight`, `host.compacting`), with no activity note. */
export function buildView(input: PlanInput, office: string, script?: string): View
/** `office closed`: the first line of the pane in a member's own window when no office runs the team. */
export const OFFICE_CLOSED: string
/** `the office is running in another terminal`: why an office is not working while another one holds its folder; the office and the wiring share it. */
export const OFFICE_ELSEWHERE: string
/** What a member's own window knows of the team: the books as they are on disk, whom the office is using by them, whose own window is open (by its beat), whether an office is there at all (`closed`), and the session's own context as the engine reads it now. */
export type WindowInput = { now: number; crew: CrewFile; host: HostFile; running: string[]; compacting: string[]; open: string[]; closed: boolean; own?: { seat: string; tokens: number; window: number } }
/** The team as a member's own window shows it: the rows `buildView` makes, built by a session that runs no office. With the office closed nobody is drawn as working and `halted` is `OFFICE_CLOSED`. The window's own row takes its context from `own`. */
export function windowView(input: WindowInput, office: string): View
/** `2 waiting · close to deliver`: the status line of a member's own window while mail waits for its seat; undefined when none does. */
export function waitingLine(host: HostFile, seat: string): string | undefined
/** The manager's `status` tool and `/crew status`: one line per seat and per open work, compact. A seat's amount is the month's. */
export function statusText(view: View): string
/** `/crew status` in a member's own window: `halted` as the first line when there is one, then the status text. */
export function windowText(view: View): string
/** `2 working · 1 needs you` (the surface puts the plugin's name before it); the halt reason while the office is halted; undefined when everyone is idle. */
export function statusLine(view: View): string | undefined
```

Phase, first match: `working` (a run is in progress; note = its activity, `compacting` for a compaction run) ·
`needs you` at its spend limit (note `limit reached ($5.00)`) · `elsewhere` (the boss has its own window open or
asked for it: `window open`, `window opening`, or `N waiting` when mail waits) ·
`needs you` (hold; an order reported blocked; a scope it is in is paused; note = why) · `retrying` (failed, note = error
and when it tries again) · `paused` · `elsewhere` (pending mail and its session is open in a terminal) · `queued`
(pending mail that wakes it, not running; note `cannot check sessions` while the liveness check fails) · `waiting` (open
ask/escalate of its own; note = `on payments #or7`) · `idle`. The manager row: `working` while its turn runs (note
`team mail` in a turn the office started), `needs you` at its limit or when items addressed to it are open, else
`idle`. `SeatRow.pending` counts what waits for the seat's next run: the batch it is reading now is left out.
`SeatRow.action`: `retry` when the seat is held or waits out a retry, else `resume` when it is paused, else `''` at its
limit, else `pause`; `''` for the manager. `SeatRow.canOpen`: a member that is not working (no run, none in
`host.inflight`, no compaction in `host.compacting`), not at its limit and has no window. `SeatRow.contextPercent`:
`contextPercent` of `src/core/books.ts`.

### `src/core/books.ts` (PROTOCOL 12) — the books in figures

Pure: figures in, figures and text out. The office keeps the books (`src/host/host.ts`) and the log
(`src/io/office.ts`); nothing here reads a clock, a file or the time zone.

```ts
/** Below this many dollars a difference of two cost figures is the arithmetic's, not money: 0.000001. */
export const DUST = 1e-6
/** A token count as the `autocompact` setting writes one (`200k`, `1M`, `150000`, `0.5m`); undefined for `auto`, for none and for anything else. */
export function tokenCount(setting: string | null): number | undefined
/** What a conversation's size is measured against: the smaller of the model's window and the member's `autocompact` setting when that is a token count. Undefined when no window is known. The manager passes `null`: its base is its window. */
export function contextBase(window: number, autocompact: string | null): number | undefined
/** How full a conversation is, as a whole percentage of its base (not capped at 100); null when no window is known. */
export function contextPercent(tokens: number, window: number, autocompact: string | null): number | null
/** What a conversation's running total holds beyond what is booked with it (`own`) and what the books already cover (`kept`): spend the office did not see happen. 0 while `kept` is undefined (the books have never seen this conversation's total) and for a difference up to `DUST`. */
export function unseenOf(total: number, kept: number | undefined, own: number): number
/** Nothing is left of the limit, or less than `DUST`. */
export function reached(limit: number, spent: number): boolean
/** A seat is at its limit when it has one (`limitOf`) and the month's record `host.spend.seats[seat]` has reached it. Judged by the record as it stands. */
export function atLimit(crew: CrewFile, host: HostFile, seat: string): boolean
/** What a seat has left in `month` (`YYYY-MM`, the judge's own calendar): its limit, less the month's record (a record of another month counts as nothing), less `unbooked`. Undefined without a limit. For whoever judges outside the office: a session's own hook. */
export function leftOf(crew: CrewFile, host: HostFile, seat: string, month: string, unbooked?: number): number | undefined
/** `limit reached ($5.00)`: the note on the row of a seat at its limit. */
export function limitNote(limit: number): string
/** The answer to `/crew limit`: `orders: limit $5.00 a month · $1.20 spent`, with `, still stopped` when reached; `orders: no limit`. */
export function limitLine(crew: CrewFile, host: HostFile, seat: string): string
/** What each seat's lines add up to: the month's record is this sum over the month's log. */
export function monthTotals(lines: readonly SpendLine[]): Record<string, number>
/** The period a spend question names. Nothing or `month`: the current one; `last`: the one before; `YYYY-MM`: that month; `all`: every month on record (`month` undefined). Else `usage: /crew spend [month|last|YYYY-MM|all]`. */
export function periodOf(word: string, month: string): { label: string; month: string | undefined } | { error: string }
/** `/crew spend` and the manager's `spend` tool: `spend <label> · $total`, one line per seat that has a line in the period (highest first; `orders $0.02 · 7 runs · limit $5.00`, the manager's count is of its `turn` lines), and one line of works (a run's cost split evenly over them). No line: `spend <label> · nothing recorded`. `limits`: each seat's limit as it is set now. */
export function spendText(label: string, lines: readonly SpendLine[], limits?: Record<string, number | null>): string
```

### `src/core/copies.ts` (PROTOCOL 13) — a member's copy, as text

Pure: the names of a member's branches, what git's answers say, and the texts and command lines the office makes
from them. Git itself is asked in `src/io/git.ts`.

```ts
export function homeBranch(name: string): string     // `crew/<name>/_home`: where a copy is parked
export function workBranch(name: string): string     // `crew/<name>/<work>`, with `<work>` standing for the work id (the identity text)
export function directBranch(name: string): string   // `crew/<name>/direct`: what the boss asks a member himself
export function branchPrefix(name: string): string   // `crew/<name>/`
/** A service's own document: `SERVICE.md` in the folder that holds the copy. */
export function copyDoc(worktree: string): string
/** The starts of the two holds of a member whose copy cannot be worked in: `copy gone: ` and `repo moved or gone: `. */
export const COPY_GONE: string
export const REPO_GONE: string
/** What to tell the boss when a git command failed: the first line that says `fatal:` or `error:`, else the first line of all, else `git failed (<code>)`. */
export function gitError(out: { code: number; stdout: string; stderr: string }): string
/** The three lines of `git rev-parse --path-format=absolute --show-toplevel --show-prefix --git-common-dir`: the working tree that holds the folder, the folder's path inside it (no trailing slash; `''` for the top) and the repository. Undefined when the text is not that. */
export function parseLocate(stdout: string): { top: string; owns: string; common: string } | undefined
/** The main working tree when the repository is its `.git`, else the working tree the hired folder lies in. */
export function sourceOf(top: string, common: string): string
/** The names of `git ls-files -z --others --directory`: what git does not track, ignored or not. A folder ends in `/`. */
export function parseUntracked(stdout: string): string[]
/** How many tracked files `git status --porcelain -z` lists as changed and not committed (`??` is not counted; a rename's second name is no entry). */
export function changedCount(stdout: string): number
/** One working tree as `git worktree list --porcelain` names it: its folder, its branch (`refs/heads/…`; `''` on none), whether git no longer finds the folder, and the reason it is locked for (`''` = locked without one; undefined = not locked). */
export type Tree = { path: string; branch: string; gone: boolean; lock?: string }
export function parseTrees(stdout: string): Tree[]   // with `-z` or without
/** The folders among them that count as copies: git still finds the folder, and has not locked it with a reason (git locks a copy with one while it checks it out, and a checkout that was cut off stays so). */
export function standing(trees: Tree[]): string[]
/** The branch names of `git for-each-ref refs/heads/…`. */
export function parseBranches(stdout: string): string[]
/** The untracked names in the order they are shown: files before folders, config-like files (`.env*`, `*.local*`, `*.properties`, `*.json`) first. */
export function sortUntracked(names: string[]): string[]
/** What ends the answer of a hire: ` · not in its copy: .env, .env.test (+3: /crew bring catalog)` (six names at most), ` · 2 changed files`, ` · submodules are not checked out`, ` · branches from before: crew/orders/W-1` (six at most, then `(+n)`); `''` when the copy lacks nothing. */
export function lacksText(name: string, lacks: { untracked: string[]; changed: number; submodules: boolean; branches?: string[] }): string
/** The commands that copy one file byte for byte, making the folder it goes into; each program reads its own arguments (no shell). Windows: `robocopy <from folder> <to folder> <file> /R:1 /W:1 /NJH /NJS /NP`, both folders written with `\`. Elsewhere `mkdir -p` and `cp -p`. */
export function copyArgv(windows: boolean, from: string, to: string): string[][]
/** Whether a command of `copyArgv` did its part: robocopy's exit code below 8, else 0. */
export function copied(windows: boolean, code: number): boolean
```

### `src/core/window.ts` (PROTOCOL 14, and the launcher of PROTOCOL 2) — a member's own window, as data and text

Pure. The shapes the office and a member's own session share (the beat, the line of a turn), the note the office
writes to the manager, and the text of the scripts that open a window and the manager's terminal.

```ts
export const WINDOW_FRESH_MS = 90_000    // a window counts as open while its beat is younger than this
export const WINDOW_BEAT_MS = 30_000     // how often a member's own session writes its beat
export const WINDOW_TEXT_CHARS = 600     // how much of the member's answer a line carries
/** The store key of a seat's beat: `window:<key(office)>:<seat>`. */
export function beatKey(office: string, seat: string): string
export function beatOf(raw: unknown): WindowBeat | undefined
/** `open` and younger than 90 s; a beat from the future is as stale as an old one. */
export function isOpen(beat: WindowBeat | undefined, now: number): boolean
/** The start of a member's answer as a line carries it. */
export function answerHead(text: string): string
/** A line with exactly the fields of the type, or undefined when it has no `n`, time or session. A wrongly typed figure reads as 0. */
export function windowLineOf(raw: unknown): WindowLine | undefined
/** The lines of a window file: complete lines only, in order of `n`. */
export function windowLines(text: string | undefined): WindowLine[]
/** A window file with one more line, as its writer writes it whole: the lines the office has booked (`n <= cursor`) are dropped. `n` only grows: the largest of the last `n` plus one, the cursor plus one, and the clock. */
export function withWindowLine(text: string | undefined, cursor: number, turn: Omit<WindowLine, 'n'>, clock: number): { text: string; line: WindowLine }
/** What the lines above the office's cursor cost together. */
export function unbookedUsd(lines: WindowLine[], cursor: number): number
/** How many entries `git status --porcelain -z` lists, what git does not track too. */
export function statusCount(stdout: string): number
/** The seats the office is using, as its books name them: `inflight` (a run) and `compacting`. No books name nobody. */
export function officeUse(host: HostFile | undefined): { running: string[]; compacting: string[] }
/** `orders worked with the boss directly (3 turns): <text> · branch crew/orders/direct, commit 1a2b3c4`. The ending: no branch or no count → `· files changed`; a count above 0 → `· 2 files changed, not committed`; else the branch and the commit. One turn reads `(1 turn)`; an empty answer leaves `: <text>` out. */
export function noteText(seat: string, turns: number, line: Pick<WindowLine, 'text' | 'branch' | 'commit' | 'files'>): string
/** Whose note a text is and how many turns it stands for, read back from `noteText`'s own words. */
export function noteOf(text: string): { seat: string; turns: number } | undefined
/** From what `uname -sr` prints: `mac` for Darwin, `wsl` when the release names Microsoft, else `linux`; undefined for nothing. */
export function platformOfUname(printed: string): Platform | undefined
/** `orders.cmd` on Windows, `orders.command` on macOS, `orders.sh` elsewhere. */
export function scriptFile(name: string, platform: Platform): string
/** What a script is written from: the folder the member's runs start in, the window's command without its conversation (`windowArgv`), the variables it sets, the conversation. */
export type ScriptParts = { root: string; argv: string[]; env: Record<string, string>; sessionId: string }
/** The text of a member's window script (PROTOCOL 14 The script). `error` on Windows for a value that holds a `"` or a line break: `<value> holds a " or a line break`. */
export function scriptText(platform: Platform, parts: ScriptParts): { text: string } | { error: string }
export const TERMINAL_MS = 5000          // how long the start of a terminal is waited for
/** Whether a terminal start counts as made (PROTOCOL 14 Opening): `code` is what the command answered (-1: it could not be started, or the engine ended it at its time limit), `tookMs` how long the call lasted. True for 0, and for a -1 that came at nine tenths of `limitMs` or later (a command that did not come back by itself: on Windows `cmd /c start` lasts as long as the new window). False for a command that came back with an error, and for a -1 before that. */
export function terminalStarted(code: number, tookMs: number, limitMs: number): boolean
/** How a terminal is started for a script, run in the script's folder with the bare script name: `cmd.exe /d /c start cmd.exe /k <name>.cmd` · `open <name>.command` · one `sh -c` that tries five terminal programs. `custom` (crew.json `terminal`) takes the table's place, with `{script}`, `{dir}` and `{name}` filled in. Undefined under WSL with no `custom`. */
export function terminalArgv(input: { platform: Platform; name: string; dir: string; script: string; custom?: string[] | null }): string[] | undefined
/** `open-shop.cmd` on Windows, `open-shop.command` on macOS, `open-shop.sh` elsewhere; it lies in the office folder. */
export function launcherFile(product: string, platform: Platform): string
/** The text of an office's launcher (PROTOCOL 2): into the `manager` folder beside itself, then `--resume <id>` and, on an error, `--session-id <id>`; one start without an id while `sessionId` is empty or more than a plain word. `plugin`: the mod's folder, when it is not installed. */
export function launcherText(platform: Platform, parts: { claude: string[]; plugin?: string; sessionId: string }): { text: string } | { error: string }
```

The Windows form of a member's script, as `scriptText` writes it (CRLF line ends):

```
@echo off
chcp 65001 >nul
setlocal                                             what the block sets and the folder it enters leave with the script
(
cd /d "<root>" || (echo crew: the folder of this member cannot be entered & pause & exit /b 1)
set "GIT_TERMINAL_PROMPT=0"                          one line per no-push variable, unless push is on; then the long-paths pair
call "<claude>" -n "<product>-<name>" … --resume "<id>"
if errorlevel 1 call "<claude>" -n "<product>-<name>" … --session-id "<id>"
if errorlevel 1 pause
exit /b
)
```

The sh form is two lines: `#!/bin/sh`, then `cd '<root>' || exit 1; export NAME='value'; …; <command> --resume '<id>'
|| <command> --session-id '<id>'; exit`. A flag is written bare, every other word quoted. On a `call` line a `%` is
written four times and a closing `\` is doubled; on the `cd` and `set` lines a `%` is written twice. The launcher
(`launcherText`) has no `setlocal`: it sets no variable.

### `src/core/asks.ts` (PROTOCOL 10 Pane) — the two questions the pane asks

```ts
/** The engine's tool behind `$.ui.ask`: `AskUserQuestion`. */
export const ASK_TOOL: string
/** A question and its two labels. Only `yes` goes on. */
export type Ask = { question: string; yes: string; no: string }
/** `Compact <seat>? Its chat history is replaced by a summary.` · `Compact` · `Cancel` */
export function compactAsk(seat: string): Ask
/** `Clear <seat>? It forgets its chat history. Its notes, its card and its open orders stay.` · `Clear` · `Cancel` */
export function clearAsk(seat: string): Ask
/** A question the mod raised itself: the tool is `AskUserQuestion` and `origin.plugin` (set by the engine alone) is this plugin. The guard lets it pass. */
export function ownAsk(tool: string, origin: { plugin: string }): boolean
/** The ask rejected because the boss closed its dialog (the rejection's text holds `dismissed`): a cancel, with nothing to tell him. */
export function dismissed(error: unknown): boolean
/** Why an ask that rejected for any other reason could not be answered, on one line of at most 120 chars, without the engine's own lead-in. */
export function askFailure(error: unknown): string
```

---

## io

### `src/io/sys.ts`

```ts
import type { EngineInterface } from 'claude-code'
/** The only file that touches `$.fs`, `$.process`, `$.store`, `$.model`, `$.clock`, `$.env`. Reads home once (`USERPROFILE`, else `HOME`). `real` = `$.fs.stat(path, { resolve: true })` → `{ path: realPath ?? path, kind }`, undefined when missing. `storeKeys` = `$.store.keys()`. */
export function sysOf($: EngineInterface): Promise<Sys>
/** Minutes east of UTC on this machine at `ts`, summer time included: the zone the calendar month of the spend record is counted in. Costs no call to the engine. */
export function localOffset(ts: number): number
/** `CREW_SEAT` / `CREW_OFFICE` of this process; both are then cleared with `$.env.set(name, undefined)`. `run` is `CREW_RUN`, the mark of a member's run, read and left in place: a session with no seat that carries it was started from inside a run (PROTOCOL 1). Three environment reads, one literal name each. */
export function takeSeatEnv($: EngineInterface): Promise<{ seat?: string; office?: string; run?: string }>
```

### `tests/helpers/fakesys.ts` — an in-memory `Sys`

```ts
export type SpawnRequest = { argv: string[]; cwd: string; env: Record<string, string>; input: string }
export type SpawnReq = SpawnRequest
export type SpawnAnswer = { stdout: string[]; stderr?: string; code: number | null }
/** What a spawn handler holds of its running child: `emit` writes a piece at once, `stopped` settles when `stop()` is called. */
export type SpawnedChild = { emit: (text: string, stream?: 'stdout' | 'stderr') => void; stopped: Promise<void> }
export type FakeSys = Sys & {
  files: Map<string, string>
  /** Symbolic links: a path → where it leads. `real` and the file calls follow one wherever it sits in a path. */
  links: Map<string, string>
  store: Map<string, unknown>
  clock: { now: number }
  spawned: SpawnRequest[]
  /** How a spawned child behaves: stdout pieces to emit and the exit code; it may change `files` first. Default: exits 1 at once. A handler that throws is a command that cannot start (exit -1, the message on stderr); one that never answers hangs until `stop()`. */
  onSpawn: (handler: (req: SpawnRequest, child: SpawnedChild) => Promise<SpawnAnswer> | SpawnAnswer) => void
  /** Default: the command cannot start (code -1). */
  onExec: (handler: (argv: string[], opts?: { cwd?: string; timeoutMs?: number }) => { code: number; stdout: string; stderr: string }) => void
  onClassify: (handler: (text: string, labels: string[]) => string | undefined) => void
  /** What a read answers, given the path and the stored text: a file caught half-written, or one that cannot be read. */
  onRead: (handler: (path: string, stored: string | undefined) => string | undefined) => void
  /** Make the next `count` reads of `path` answer `text` instead of the stored file (half-written file tests). */
  failRead: (path: string, text: string, count: number) => void
  logs: string[]
}
export function fakeSys(init?: { files?: Record<string, string>; now?: number; home?: string }): FakeSys
```
`real` answers the path itself for an existing file or folder, follows `links`, and answers a link that leads nowhere
as it was spelled with kind `other`. `sleep` resolves at once and adds `ms` to `clock.now`: time never passes by itself.
The store hands back JSON copies. A child that cannot start answers code -1 with the reason on stderr, like `exec`.
Beside it: `tests/helpers/world.ts` (a pure world for scheduler tests: the office's state and the way the office
applies `plan`'s actions, with no files, processes or timers; it is a second copy of how the office applies a plan and
settles a run, and is changed together with `src/host/host.ts`), `tests/helpers/sim.ts` (a whole crew on one fake
machine, the real office and member side, each child played the way `claude -p` behaves), `tests/helpers/kit.ts`
(the engine beneath the plugin, for the tests of the wiring), `tests/helpers/fakegit.ts` (`fakeGit(fake)`: `git` on
the fake machine for every test that goes through a real hire — the commands `src/io/git.ts` runs, answered from
repos a test declares, with answers recorded from git 2.50.1, and the programs that copy a file for `/crew bring`)
and `tests/helpers/wake.ts` (`wake({ sys, office }, seat, text?)`: an urgent notice of the office's own that starts a
run of `seat`, opens no item and expects nothing back; what the tests wake a member with).

### `tests/helpers/sim.ts` — a whole crew in memory (for `tests/office-sim.test.ts`)

The real office (`createOffice`) on a `FakeSys`, with every child it starts played the way `claude -p` behaves: one
conversation per session id, the two refusals of the CLI, the real member side of the mod (`createMember`), and the
stream a run writes, tool call by tool call. Nothing waits on real time.

```ts
/** `members`: seeded as hired and started. `policy`: over the defaults. */
export function simOf(init?: { members?: string[]; policy?: Partial<Policy>; claude?: string }): Promise<Sim>
/** What a member's model does in a run: it calls `run.send` / `run.card`, may `run.work` (time and tokens), `run.seen()` (the office took in what it sent) or await `run.stopped` (a run that never ends by itself). */
export type Script = (run: MemberRun) => Promise<Ending | void> | Ending | void
/** A gate a test opens: `await held.opened` in a script, `held.open()` in the test. */
export function latch(): { opened: Promise<void>; open: () => void }
```

A `Sim` holds the office (`office`), what happened (`runs`, `trace`, `handed`, `shown`, `peak`, `ended` = the pids the
office asked to end), what a test sets (`script(seat, fn)`, `onMail(fn)` for the manager's model, `left` = processes a
run left running, `elsewhere` = sessions open in another terminal) and the knobs of the machine (`knobs`: `agentsDown`,
`noMod`, `cannotStart`, `unreadable`, `refuseMail`, `mailGate`, `compactFails`, `compactGate`, `slowAnswer`,
`staleTask`, `triage`, `diskFull`, …). A wait of five seconds or more that the office asks for is a timer here: it
rings when the clock has passed its time. `tests/office-cold.test.ts` and `tests/office-timer.test.ts` hold what the
review of the cold-start hold tried; the second runs the office on its own timer with a clock the test moves.
Time: `tick(ms)` moves the clock and lets the office look once; `pass(ms)` does it the way the timer would, every 5 s.
`boss(turn)` is a prompt of the boss that goes to the manager's model; `settle()` waits until nothing moves and checks
that the office says the same; `restart()` and `another(nonce)` are a new session and a second terminal on the folder.

### `tests/helpers/kit.ts` — the engine beneath the wiring (for `tests/register.test.tsx`)

`claude plugin test` loads the plugin and hands a test an `on` whose hooks sit beneath it: they stand for the engine.
`machine(on, init)` is those hooks on one `FakeSys`: disk, store, environment, clock and processes in memory, the
session record (`session.id`, `session.turns`), and a record of everything the plugin asked the engine for (`prompts`,
`tools`, `commands`, `lines`, `toasts`, `status`, `asked`). What a test wants the engine to do differently is a field
of the machine (`entering`, `diskFull`, `places`, `live`, `hangs`: a command that does not come back and is ended at
its own time limit), never a second hook: a hook registered twice fails the load.
The model is a script too: `steps` is what it asks for at each `turn.step` that reaches it (a list of tool calls per
step; none left = it answers `ok` and ends), and `requests` counts the steps that reached it.

### `src/io/office.ts` — all reads and writes of office files, on a `Sys`

```ts
export function officePaths(office: string): {
  crew: string; crewBak: string; architecture: string; hostFile: string; hostBak: string; ledger: string
  card: (seat: string) => string; cardMd: (seat: string) => string
  workDir: (work: string) => string; order: (work: string, seat: string, id: string) => string; report: (work: string, seat: string, id: string) => string
  desk: (seat: string) => string; member: (seat: string) => string
  outboxDir: (owner: string) => string; outboxFile: (owner: string, day: string) => string; seq: (owner: string) => string
  spendDir: string; spendFile: (month: string, nth: number) => string   // `.crew/spend/2026-11.jsonl`; `nth` 2, 3 …: `2026-11.2.jsonl`
  costless: (seat: string) => string                                     // `.crew/nocost/<seat>`
  windowDir: string; windowFile: (seat: string) => string                // `.crew/window/<seat>.jsonl`
  openDir: string; openSettings: string                                  // `.crew/open`, `.crew/open/window.json`
}
/** Parse; on failure retry up to 3 times 50 ms apart (`sys.sleep`); then undefined. A missing file is undefined at once. */
export function readJson<T>(sys: Sys, path: string): Promise<T | undefined>
/** crew.json, else crew.bak.json, through `normalizeCrew(raw, office)`. `ok` with the crew; `none` when neither exists; `broken`, naming the first of the two that is there, when one exists and neither is a crew (PROTOCOL 2). */
export function loadCrew(sys: Sys, office: string): Promise<{ state: 'ok'; crew: CrewFile } | { state: 'none' } | { state: 'broken'; path: string }>
export function saveCrew(sys: Sys, office: string, crew: CrewFile): Promise<void>      // `storedCrew(crew, office)` to the file, then .bak
export function newHost(): HostFile
/** host.json, else host.bak.json, every field in shape; the same three answers. A host file is usable only with its ledger. A field that is not read here is gone at the next load. Open items, queued envelopes and mail lines of the kinds `say` and `answer` (books written before v4) are dropped; `ride` is read from the books like `auto` and `urgent`. */
export function loadHost(sys: Sys, office: string): Promise<{ state: 'ok'; host: HostFile } | { state: 'none' } | { state: 'broken'; path: string }>
/** host.json, host.bak.json, then ledger.json (`host.ledger` with `at` = now). */
export function saveHost(sys: Sys, office: string, host: HostFile): Promise<void>
/** ledger.json; `newLedger()` when it is missing; the ledger of host.json when it is there and cannot be used. */
export function loadLedger(sys: Sys, office: string): Promise<Ledger>
/** One task at a time per `name` in this process: a promise chain in a module-level Map. A task that fails does not break the chain for the next one. The outbox, the spend log and a window file each take theirs. */
export function locked<T>(name: string, task: () => Promise<T>): Promise<T>
/** PROTOCOL 2 Append, under a mutex per office+owner (`locked`). `from` is the owner, except in the `office` outbox for an `auto` envelope; `auto`, `urgent` and `ride` are written only there. Rejects, and writes nothing, when the draft is no envelope or today's file is there and cannot be read. */
export function appendOutbox(sys: Sys, office: string, owner: string, tag: string, draft: Ready): Promise<Envelope>
/** The owner's envelopes of the given days, oldest first. `from` is the owner, as at ingest. */
export function readOutbox(sys: Sys, office: string, owner: string, days: string[]): Promise<Envelope[]>
/** PROTOCOL 5: every day file of the owner whose size differs from `sizes` (key `<owner>/<UTC-day>`; no entry = changed); from each, in file order, the envelopes with `n` above `cursor`. `from` is forced to the owner unless owner is `office` and the line has `auto`; `auto`, `urgent` and `ride` are read only from the `office` outbox. A complete line that is no envelope is skipped and logged once. Returns the envelopes and the new sizes; a file that cannot be read keeps its old size, so the next scan tries it again. */
export function scanOutbox(sys: Sys, office: string, owner: string, cursor: number, sizes: Record<string, number>): Promise<{ envelopes: Envelope[]; sizes: Record<string, number> }>
/** Adds lines to the spend log of `month` (`YYYY-MM`), under a mutex per office: the newest file of the month is written again as its complete lines plus the new ones (there is no append), or the next file is begun when that one is past 3 MiB (by the folder listing's size). Rejects, and writes nothing, when the file is there but cannot be read, whatever the folder's listing says of it (one `sys.real` where a read gives nothing and the listing shows no file). */
export function appendSpend(sys: Sys, office: string, month: string, lines: SpendLine[]): Promise<void>
/** The lines of the spend log, oldest first: of one month (all of its files), or of every month when none is named. Lines that are no spend line are left out. `unreadable` names a file that is there and cannot be read (or the log's folder): its figures are not known, which is not "nothing was spent". Read under the writer's mutex. */
export function readSpend(sys: Sys, office: string, month?: string): Promise<{ lines: SpendLine[] } | { unreadable: string }>
export function loadCards(sys: Sys, office: string, names: string[]): Promise<Record<string, Card>>
export function saveCard(sys: Sys, office: string, card: Card): Promise<void>          // .json and .md
/** Text of an office-relative file, cut at `max` chars; undefined when missing or when the path leaves the office. */
export function readAttachment(sys: Sys, office: string, rel: string, max: number): Promise<string | undefined>
export function registerSeat(sys: Sys, sessionId: string, office: string, seat: string): Promise<void>
export function lookupSeat(sys: Sys, sessionId: string): Promise<{ office: string; seat: string } | undefined>
export function forgetSeat(sys: Sys, sessionId: string): Promise<void>               // stores null: the store has no delete
/** Store key `crew:<product>` → `{ office }`, and the product's entry in the row `crews` (name → folder: what `/crew open` lists). The row has no writer of its own, so it is read and written whole; when that fails the office is registered all the same. */
export function registerCrew(sys: Sys, product: string, office: string): Promise<void>
/** The row `crews` as it was stored: name → folder. Empty when there is none or it cannot be read. */
export function storedCrews(sys: Sys): Promise<Record<string, string>>
/** The folders the rows `crew:<product>` name (`sys.storeKeys`): an office that was registered before the row `crews` was kept has only that. Empty when the store's keys cannot be listed. */
export function registeredCrews(sys: Sys): Promise<string[]>
export function lookupCrew(sys: Sys, product: string): Promise<string | undefined>
/** The office heartbeat (PROTOCOL 1 One office): reads `office:<office>` (the folder in its `key` form); `mine` when absent, stale (beat 45 s old or more) or the same nonce — and then writes `{ nonce, beat: now }`, unless its own beat is younger than 10 s; `other` otherwise, and nothing is written. A store that cannot be read or written is logged and answers `mine`. */
export function beat(sys: Sys, office: string, nonce: string, now: number): Promise<'mine' | 'other'>
/** Whether an office runs this folder now, whichever process it is in: its beat is younger than 45 s. A member's own window asks. One store read; never rejects. */
export function officeAlive(sys: Sys, office: string, now: number): Promise<boolean>
/** Whether an office other than this nonce's own holds the folder right now: a look at the beat that writes nothing (a session that only asks must not take the folder from anybody). A store that cannot be read answers false. */
export function held(sys: Sys, office: string, nonce: string, now: number): Promise<boolean>
/** Makes this nonce's own beat stale, so the next office on the folder need not wait 45 s. Another nonce's beat is left alone. Never rejects. */
export function unbeat(sys: Sys, office: string, nonce: string): Promise<void>
```

### `src/io/claude.ts` — the two questions asked of the `claude` program

```ts
/** A home folder on Windows: under a drive letter, with either slash, or on a share. How the kind of machine is told without a process. */
export function isWindowsHome(home: string): boolean
/** PROTOCOL 8 Executable, as an argv prefix: tries crew.claudePath (`~/…` read under home), `<home>/.local/bin/claude.exe` (when home is a Windows home: a drive path or a share) or `<home>/.local/bin/claude`, then on Windows `claude.exe` from the PATH (a bare `claude` there may be an npm shim that runs through `cmd.exe`), then `claude`; a candidate counts when `--version` exits 0 within 5 s and prints `<version> (Claude Code)`. The version is not compared with the session's own: a manager session that has been open for long is often older than the installed CLI. */
export function resolveClaude(sys: Sys, crew: CrewFile): Promise<string[] | undefined>
/** Ids of the sessions a process holds right now (`claude agents --json`, rows with a pid, 10 s at most); undefined when the check failed. */
export function liveSessions(sys: Sys, claude: string[]): Promise<string[] | undefined>
```

### `src/io/real.ts` — where the paths of a tool call really lead (PROTOCOL 9)

```ts
/** A path with its links resolved: the real path of its deepest existing ancestor, plus what lies below it. A home spelling is read under the home folder first. Undefined when it cannot be known: nothing on the way is there, the home folder is needed and not known, or the way leads through a link that leads nowhere. */
export function realOf(sys: Sys, path: string): Promise<string | undefined>
/** The link-resolved form of every path a tool call names, keyed as `toolPaths` gives them (what `guardTool` takes as `real`). `unresolved`: the first path whose real place could not be found; a caller that fails closed refuses then. */
export function realPaths(sys: Sys, tool: string, input: Record<string, unknown>, cwd: string): Promise<{ real: Record<string, string>; unresolved?: string }>
```

### `src/io/procs.ts` — what a member's run left running (PROTOCOL 6 Leftovers)

```ts
/** The variable of the launch environment that marks a run's processes: `CREW_RUN=<the seat's session id>`. */
export const RUN_MARK = 'CREW_RUN'
/** The live processes that carry the mark of one of these seats, by session id (`ps axeww -o pid=,command=`; a line counts when it holds ` CREW_RUN=<id>` followed by a space or its end). A seat with a run in progress is the caller's to leave out. Empty where `ps` fails or shows no environment (Windows). */
export function leftovers(sys: Sys, sessionIds: string[]): Promise<Record<string, number[]>>
/** Asks these processes to stop (`kill <pids>`; never pid 0 or 1). Never rejects. */
export function end(sys: Sys, pids: number[]): Promise<void>
/** `leftovers` then `end`; answers how many processes were asked to stop. */
export function endLeftovers(sys: Sys, sessionIds: string[]): Promise<number>
```

### `src/io/git.ts` — the questions asked of `git` (PROTOCOL 13)

Every call runs `git` through `sys.exec` and never under the office's mutex. A command that did not run (`sys.exec`
answers -1 both for "cannot start" and for "out of time") is followed by one `git --version`: when that answers, git
is only slow, and the engine's own line is the answer; else `git was not found: install Git for Windows or put it on
PATH`.

```ts
/** Two spellings of one folder: git writes `C:/x` where the office writes `C:\x`, a Mac's disk does not tell letter case apart, and git on a Mac names a folder with its accents composed. */
export function sameFolder(a: string, b: string): boolean
/** Which repo a folder lies in: the working tree that holds it (`top`), its path inside that tree (`owns`, `''` for the top itself) and the repo's main working tree (`source`). `error`: git's own first line, that git was not found, `git 2.31 or newer is needed`, or the engine's line when git took too long. */
export function locate(sys: Sys, folder: string): Promise<{ top: string; owns: string; source: string } | { error: string }>
/** Whether a worktree would hold what was hired: `none` when the repo has no commit yet, `path` when the hired path is not in the commit its folder stands at, undefined when it would. `error`: git did not run, so nothing is known. */
export function uncommitted(sys: Sys, top: string, owns: string): Promise<'none' | 'path' | { error: string } | undefined>
/** The branch a working tree has checked out; `''` when it stands on none (or the name holds what a shell would read as more than a name). */
export function branchOf(sys: Sys, top: string): Promise<string>
/** Git's words about a working tree after a turn that changed something in a member's own window: the branch (`''` on none), the short commit, and how many entries `git status --porcelain` lists. Undefined when git does not answer for the folder. Three commands, 5 s each at most. */
export function wordsOf(sys: Sys, folder: string): Promise<{ branch: string; commit: string; files: number } | undefined>
/** Makes a member's copy: `git worktree add -B crew/<name>/_home <path> HEAD` in `top` (with `core.longpaths=true`, ten minutes at most). `root` is where the member's runs will start; it has to be there afterwards. `again` (`/crew run`): the copy is made anew and stays on the member's own branch when the repo still has it (`worktree add <path> crew/<name>/_home`), so nothing the member left on it is reset. `trees`: what the repo knows of its working trees, when the caller has just asked. Before it adds, it takes away only what stands in this copy's way, each by its own path, never with `prune`: the entry at this very path, and an entry whose folder is gone and that holds a branch `crew/<name>/…`. `exists`: something already lies at `path`; nothing was touched. `error`: git's first error line; what the try made is removed again (the branch only when this try made it). */
export function makeCopy(sys: Sys, input: { top: string; name: string; path: string; root: string; again?: boolean; trees?: Tree[] }): Promise<'exists' | { error: string } | undefined>
/** Takes away what `makeCopy` made: `worktree remove --force --force <path>` (a checkout that was cut off leaves its worktree locked, and one `--force` refuses that), then, unless `branch` is false, `branch -D crew/<name>/_home`. Never rejects. */
export function dropCopy(sys: Sys, top: string, name: string, path: string, branch?: boolean): Promise<void>
/** What git does not track in a folder of the boss's, ignored or not: names relative to that folder, a folder ending in `/`. Undefined when git could not say. */
export function untrackedIn(sys: Sys, folder: string): Promise<string[] | undefined>
/** What a copy lacks, seen from the folder the boss hired: what git does not track there, how many tracked files of the repo are changed and not committed (`status --no-optional-locks`, so his index is not written), whether the repo has submodules, and the branches the repo already holds under `crew/<name>/` (the home branch left out). What cannot be asked counts as nothing. */
export function lacking(sys: Sys, folder: string, top: string, name: string): Promise<{ untracked: string[]; changed: number; submodules: boolean; branches: string[] }>
/** What a repo knows of its working trees (`worktree list --porcelain -z`; asked again without `-z` on exit 129 and when the answer holds no NUL). Undefined when the repo cannot be asked (it was moved or deleted). `unrun`: git itself did not run, with the line that says why; nothing is known then. */
export function treesOf(sys: Sys, source: string): Promise<Tree[] | { unrun: string } | undefined>
/** Whether a member's copy is on disk and among the working trees its repo counts as copies (`standing`). */
export function copyListed(sys: Sys, trees: Tree[], worktree: string): Promise<boolean>
/** Tells a repo where a copy lies now, when the copy was moved with its office (`git worktree repair <path>`). True when git was told. Only for a folder that is that very copy: git inside it names this repo, it stands on a branch, and the one entry that has that branch checked out is an entry whose own folder git no longer finds. */
export function relink(sys: Sys, source: string, path: string, trees?: Tree[]): Promise<boolean>
/** `rel` (a path below `folder`, written with `/`) as the disk spells it, for `/crew bring`: a disk that does not tell letter case apart (Windows, a Mac's by default) finds `config/app.json` where `Config/App.json` lies, and git, which does, would call the typed name untracked. Each part is looked for in its folder's listing (`sys.list`): the typed spelling when an entry has it, else the one entry that differs from it in case alone; a part that is not listed, or that two entries match, stays as typed. Asks git nothing. */
export function spelled(sys: Sys, folder: string, rel: string): Promise<string>
/** Whether git tracks `file` (a name below `folder`, taken letter for letter); undefined when git could not say. */
export function isTracked(sys: Sys, folder: string, file: string): Promise<boolean | undefined>
/** Copies one file byte for byte, making the folder it goes into (`copyArgv`; `robocopy` under a Windows home). True only when the file is there afterwards. */
export function copyFile(sys: Sys, from: string, to: string): Promise<boolean>
```

### `src/io/window.ts` — the beat, the lines and the scripts of a member's window (PROTOCOL 14)

```ts
/** A seat's beat; undefined when there is none or the store cannot be read (the window then counts as closed). Never rejects. */
export function readBeat(sys: Sys, office: string, seat: string): Promise<WindowBeat | undefined>
/** Written by a member's own session: when it takes its role, every 30 s, and with `open: false` when it leaves. Never rejects. */
export function writeBeat(sys: Sys, office: string, seat: string, beat: WindowBeat): Promise<void>
/** The lines of a seat's window file in order of `n`; undefined when the file is there and cannot be read (which is not an empty file). */
export function readWindow(sys: Sys, office: string, seat: string): Promise<WindowLine[] | undefined>
/** How far the office has booked a seat's window lines (`host.windows[seat]` on disk); 0 when the books cannot be read. */
export function windowCursor(sys: Sys, office: string, seat: string): Promise<number>
/** One more line for a turn in a member's window, written by that session at the turn's end: the file is read and written whole, less the lines the office has booked. Rejects, and writes nothing, when the file is there but cannot be read. */
export function appendWindow(sys: Sys, office: string, seat: string, turn: Omit<WindowLine, 'n'>): Promise<WindowLine>
/** Which kind of machine this is: Windows by the shape of the home folder, else by what `uname -sr` prints (one process: the caller asks once, at its first need, and never where a session starts). Undefined when it cannot be told. */
export function platformOf(sys: Sys): Promise<Platform | undefined>
/** Writes a script when the file does not hold this text already, and makes it executable where that is a thing (one `chmod +x`). True when it was written. Rejects when it cannot be written or made executable. */
export function writeScript(sys: Sys, path: string, text: string, platform: Platform): Promise<boolean>
/** An office's launcher, `<office>/open-<product>.cmd|command|sh`: written when the file does not hold its text already. Undefined for an office with no `manager` folder. `error`: a text that cannot be written into a `.cmd` file. */
export function syncLauncher(sys: Sys, input: { office: string; product: string; sessionId: string; claude: string[]; plugin?: string; platform: Platform }): Promise<{ path: string } | { error: string } | undefined>
```

---

## Roles

### `src/host/runner.ts` — one run

```ts
export type RunEnd = RunOutcome & { compacted?: { pre: number; post: number }; firstContext: number }
export type RunHandle = { /** Resolves once the child has exited: never rejects. */ done: Promise<RunEnd>; /** Ends the child; the run is then a failed one with this reason. */ stop: (reason: 'stopped' | 'timeout') => void }
export type RunRequest = { argv: string[]; env: Record<string, string>; cwd: string; /** The one stdin line. */ input: string; pluginName: string; onActivity: (line: string) => void; onToolResult: () => void; /** Once, when the model begins to answer the run's first request. */ onAnswer: () => void }
/** Spawns one run and reads its stream. `onActivity` gets each new activity line; `onToolResult` fires when the count of tool results grows; `onAnswer` fires once, when `RunState.answered` turns true. An observer that throws is logged and changes nothing about the run. The run is finished at its `result` event: the child then has 2 s to exit and is ended, and a second `result` it writes in that time is not the run's. A child whose init does not list the mod is ended at once; so is one whose stream can no longer be read. No time limit of its own: the office's cycle ends an overdue run with `stop('timeout')`. */
export function startRun(sys: Sys, req: RunRequest): RunHandle
```

### `src/host/host.ts` — the office

```ts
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
  /** The manager's conversation had made no request when the office started: its system prompt carries the manager rules, and they need not ride with a prompt. */
  briefed?: boolean
  /** False in tests: no timer; the test calls `kick()` and awaits `settled()`. Default true. */
  autoTick?: boolean
  /** Minutes east of UTC at a moment: the zone the calendar month of the spend record is counted in. Left out, the machine's own (`localOffset`); a test names one. */
  offsetMin?: (ts: number) => number
  /** The manager's own session draws in the fullscreen layout, as far as the wiring has seen: a member's window is then started in it too. */
  fullscreen?: () => boolean
}
/** A reading of the manager's session as the wiring hands it over: taken, or still on its way from the engine. */
export type Taken = Reading | Promise<Reading>
export type Office = {
  /** Runs the first cycle (it loads the files, takes the heartbeat and resolves `claude`), then starts the timer. */
  start: () => Promise<void>
  /** Ends the timer and the children. An office that holds the folder also takes its beat away and ends what its members' runs left running; one that only watched does neither. */
  stop: () => void
  /** One more cycle soon (coalesced; cycles never overlap). */
  kick: () => void
  /** A promise that resolves when no cycle is running or queued, nothing is being handed to the manager and no run is in progress (tests). */
  settled: () => Promise<void>
  input: () => PlanInput
  view: () => View
  guardCtx: (cwd: string) => GuardCtx
  // the manager model's tools: each answers the tool's result text
  send: (input: Record<string, unknown>) => Promise<string>
  card: (input: Record<string, unknown>) => Promise<string>
  work: (input: Record<string, unknown>) => Promise<string>
  status: () => string
  /** A main-loop turn of the manager begins. With a reading of its session, what the session cost since the books last looked is booked as `unseen`. The flags are set at once; the reading is waited for outside the mutex and booked in the order the readings were taken. */
  turnStart: (origin: 'boss' | 'office', reading?: Taken) => void
  /** The turn ended: with a reading it is booked as a `turn`, and the cycle that follows starts after that booking. `cut`: the mod ended the turn itself, between two steps, at the manager's spend limit. */
  turnEnd: (reading?: Taken, cut?: boolean) => void
  /** A reading taken after a compaction of the manager's conversation: what that cost is booked as `compact`. */
  reading: (reading: Taken) => void
  /** `/crew spend` and the manager's `spend` tool: what each seat and work cost in a period (`month`, `last`, `YYYY-MM`, `all`). */
  spend: (period?: string) => Promise<string>
  /** `/crew limit <name|manager|all> <usd|none|default>`: sets a spend limit and answers where the seat stands against it. */
  limit: (who: string, word: string) => Promise<string>
  /** The line a prompt the boss types is dropped with while the manager is at its spend limit; undefined while it is not. Asked before anything is attached to the prompt. It waits for the readings that are not booked yet. An office that only watches judges by the books it last read. Never rejects. */
  limitDrop: () => Promise<string | undefined>
  /** What the manager's seat has left this month while its session's running total is `usd`: its limit, less the month's record, less what the session holds beyond the total the books cover. Undefined without a limit, and before this office has read the books. Waits for the readings like `limitDrop`. Never rejects. */
  left: (usd: number | null) => Promise<number | undefined>
  /** Context blocks for a boss prompt that goes to the model: the manager rules, once, for a conversation whose system prompt does not carry them (`fresh` = this conversation has made no request yet, so it does), then held mail that may ride and items waiting on the manager. The mail that rides is spoken for until the caller says what became of the prompt: `entered()` once it entered (only then is the mail marked delivered), `dropped()` when it did not. */
  bossContext: (fresh?: boolean) => Promise<{ blocks: string[]; entered: () => void; dropped: () => void }>
  /** The same for a prompt the office hands over: the manager rules as one block when this conversation does not have them yet. */
  mailContext: (fresh?: boolean) => Promise<{ blocks: string[]; entered: () => void }>
  // the boss's actions: each answers one short line
  /** A service: makes its copy (git, outside the mutex), then the roster. A custom member: its desk and `JOB.md`. */
  hire: (input: { path?: string; name?: string; custom?: boolean; job?: string; cwd: string }) => Promise<string>
  fire: (name: string) => Promise<string>                   // removes nothing from disk; the answer names the copy that stays
  /** `file` empty: lists what is not in the member's copy. Else copies that one file into it, for good. */
  bring: (name: string, file: string) => Promise<string>
  set: (name: string, words: string[]) => Promise<string>   // `manager` takes `compactat=` alone
  pause: (name: string, on: boolean) => Promise<string>     // a seat or `all`
  run: (name: string) => Promise<string>                    // makes a copy that is gone again; clears hold and retry wait
  /** `/crew compact <name>` and the pane's `compact`: the member's conversation is compacted before anything else is run for it, as soon as it is not at work. The answer says where that stands; the outcome is told when the compaction ends. */
  compact: (name: string) => Promise<string>
  /** `/crew clear <name>` and the pane's `clear`: the member goes on in a new conversation; its notes, its card and its open orders stay. */
  clear: (name: string) => Promise<string>
  /** `/crew talk <name>` and the pane's `open`: a terminal with the member's own session, for the boss to talk in. */
  open: (name: string) => Promise<string>
  halt: (name: string) => Promise<string>                   // ends its run and pauses it
  budget: (scope: string, extra: number) => Promise<string> // a work id or `today`
  close: (work: string) => Promise<string>
}
export function createOffice(deps: HostDeps): Office
```

**Builder notes: `docs/HOST.md`** (the mutex and what runs outside it, the cycle step by step, what is saved when, the
books, limits, runs, settlements, windows, copies, leftovers, every action). In short — the cycle (PROTOCOL 5–6),
single-flight: reload `crew.json` when its size or mtime changed (the boss may edit it; a member or work item that
went missing from it is kept and written back) → heartbeat (`beat`; `other` → view only: children ended, the books
read again each cycle and never written) → at start or takeover, every `inflight` entry is a failed run → turn the
month's spend record over when the calendar month changed → reconcile the books with the roster when the file was
read → resolve `claude` → write the window scripts and the launcher whose text differs → settle the runs that ended,
one at a time (each books its spend once) → look at the members' windows (their beats, the lines of the turns the
boss had there) → tell which seats are at their spend limit → scan every outbox → fold, side files (best effort),
route (`outgoing` while the sender runs, else `pending`) → cards → flush `outgoing` of senders that ended (the
manager's: up to what it wrote in a turn that ended) → end runs past their time limit → liveness, only while a seat
could be started → `plan` → apply: `remind`/`drop`/`tell`/`synced`/`compacted` change state; `write` appends to the
office outbox and asks for one more pass (the sync notice gets the changed cards' text); `manager` renders the frame
and calls `submit` (ids in `runtime.submitting` first; not while a reading of the manager's session is unbooked; on
resolve remove from pending and `deliver`; on reject the mail stays and the next try waits); `run` / `compact` marks
the seat running and records `inflight` / `compacting`, unless a cold start or a copy that is not checked yet holds
it back → **save** the books, then append the spend lines that wait (a failure of the save unmarks those seats) →
launch (not awaited by the cycle): check liveness again, build the frame (cards, attachments, the head of a lost or
cleared conversation), spawn via `startRun`; its end is settled by the next cycle: success → remove the batch from
pending, `deliver` at the run's start, stats, `started = true` — or, when the run's final text is `LIMIT_CUT` and
the seat has a limit, the batch stays and the seat's month is raised to its limit; failure → `handed`, then
`failureMove` (fresh / resume, at most three in a row; retry with `retryDelay`, hold at the sixth failure in a row;
hold). → once per office that took the folder: the look at the copies, outside the mutex.
Each envelope taken in is also appended to `host.mail` (a `MailLine`, newest last, at most 40). Save `host.json` +
`ledger.json` at the end of every cycle that changed anything.
Timer: 2 s while anything moves or could start, else 5 s, 15 s after two idle minutes (never slower than 5 s while a
window is open or opening), as a chain of `sys.sleep`s that `stop()` ends.

### `src/host/setup.ts`

```ts
/** `<home>/crew/<product>`; undefined when home is unknown. */
export function defaultOffice(sys: Sys, product: string): string | undefined
/** A new office: the folder (kept as its real path) with its crew.json, `manager/` and `members/` (each made by writing an empty `.keep` into it). `cwd` is where the session that asks was started: one that stands in `<office>/manager` (as written, or with links followed) takes the manager's seat at once and is registered (`crew:<product>`, the row `crews`, `seat:<sessionId>`); any other stays what it is and is answered `seated: false`: the office has no manager until a session starts in that folder. A caller that names no `cwd` takes the seat. Refuses a bad product name, a folder that is no full path, a network path, an office folder that already holds a crew, and one inside the plugin folder (`pluginRoot`, when the caller names it; judged as written and with links resolved). */
export function initOffice(sys: Sys, input: { product: string; office: string; sessionId: string; pluginRoot?: string; cwd?: string }): Promise<{ office: string; seated?: false } | { error: string }>
/** Takes the manager's seat of an existing office. `target` is a product name (registry) or a folder holding crew.json (absolute, `~/…`, or relative to cwd). It writes manager.sessionId to crew.json first, then registers both keys; the session that held the seat before loses its registry key when that key still names this office. An office that has a `manager` folder is opened from that folder only: a session that started anywhere else is answered `seated: false`, and nothing but the registry's note of where the office lies is written. An office made before that folder was is taken by the session that asks. */
export function openOffice(sys: Sys, input: { target: string; sessionId: string; cwd: string }): Promise<{ office: string; product: string; seated?: false } | { error: string }>
/** The launcher of an office, for a session that is not its manager (`/crew init` and `/crew open` typed outside the manager's folder): the file is written when its text differs (`syncLauncher`), and `argv` is how a terminal is started for it, in the office folder (`terminalArgv` with the name `open-<product>`, so `crew.terminal` holds here too; absent under WSL). `error`: why there is no launcher (`no crew at <office>`, `cannot tell which kind of machine this is (`uname` fails)`, `claude not found — set claudePath in crew.json`, `no manager folder`, or `<value> holds a " or a line break`). */
export function officeLauncher(sys: Sys, input: { office: string; pluginRoot: string }): Promise<{ path: string; argv?: string[] } | { error: string }>
/** The crews this machine knows (`/crew open` with no name): what the row `crews` names, what the rows `crew:<name>` name and the folders under the default place (`<home>/crew`), each once, in order of name, by the name its own crew.json holds. A folder that holds no crew is left out. */
export function knownCrews(sys: Sys): Promise<{ name: string; office: string }[]>
```
None rejects: a write the machine refuses is answered as `{ error: 'failed: <message>' }`.

### `src/member/member.ts`

What runs inside a member's own session: a run the office started (`hosted`), or the session the boss opened himself
(its window, when a person sits at it). It never schedules anything.

```ts
export type MemberDeps = { sys: Sys; office: string; seat: string; cwd: string; pluginRoot: string; sessionId: string; /** A run the office started (CREW_SEAT was set). */ hosted: boolean; /** The zone the month of a spend limit is counted in; left out, the machine's own. */ offsetMin?: (ts: number) => number }
/** What a member's own window knows of a turn that ended: its cost and the session's, the engine's figures, whether it changed files, the member's answer. */
export type WindowTurn = Pick<WindowLine, 'usd' | 'total' | 'in' | 'out' | 'model' | 'context' | 'window' | 'changed' | 'text'>
export type MemberSide = {
  /** Loads crew.json and finds its seat (by name, and the session id must match); false = not a member here. */
  start: () => Promise<boolean>
  /** The send tool: reads crew.json, ledger.json and its own outbox of today and yesterday — for a report in a hosted run also host.json, for the ids of the batch the run was started with — validates (with triage; an onboarding `done` report also needs the member's card to be there, `NO_CARD_REFUSAL`), appends, answers the receipt or `NOT SENT: <reason>`. */
  send: (input: Record<string, unknown>) => Promise<string>
  /** The card tool: read a card or the directory, or write its own. A write also bumps nothing: the office notices the changed file. */
  card: (input: Record<string, unknown>) => Promise<string>
  /** Deny reason for a tool call, or undefined. `cwd`: the session's working folder now, when the caller knows it (else the one the session started in). Reads crew.json again at most every 30 s; resolves the real path of every path the call names and refuses the call when one cannot be resolved. Never throws: when it cannot decide it answers a reason (fails closed). */
  guard: (tool: string, input: Record<string, unknown>, cwd?: string) => Promise<string | undefined>
  sections: () => { rules: string; identity: string }
  /** A session the boss opened himself: the office is using this seat right now (a run, or a compaction), by its books on disk (`officeUse` of host.json). Never true in a run the office started, nor while no office is alive (`officeAlive`): what its books still name then is a run that was cut off. Starts no process. */
  busyElsewhere: () => Promise<boolean>
  /** True once, after a send in a hosted run that was the member's last report (no other order left to work on): the wiring then answers the model's next step itself — when the report was its step's one tool call — and the turn ends without one more request. */
  ending: () => boolean
  /** What this seat has left of its spend limit this month, by the office's books as they are on disk (crew.json first, host.json only when the seat has a limit): `leftOf`, less `unbooked`. In the member's own window the lines it wrote that are above the office's cursor and of this month come off too. Undefined: the seat has no limit, or the books cannot be read (a limit that cannot be judged stops nothing). Never rejects. */
  left: (unbooked?: number) => Promise<number | undefined>
  /** The engine gave this session no cost to hold its limit by: the mark the office reads (`.crew/nocost/<seat>`, the time) is written, once per process; the answer is the line that says so (`<seat>: the engine reports no cost, its limit cannot be held`). Never rejects. */
  costless: () => Promise<string>
  /** The boss typed `/clear` in the member's own window: the session holds the seat under its new conversation too. Its beat and its lines carry that id from here on, and the seat stays this session's whichever of its conversations crew.json names. */
  adopt: (sessionId: string) => void
  /** A member's own window: its beat in the store. `open: false` when it leaves the seat or ends, and when the team file no longer names one of this session's conversations for the seat. After a beat that said closed on leaving, none says open; a beat of a conversation this session never held is left as it is. A team file that cannot be read writes no beat. Never rejects. */
  beat: (open: boolean) => Promise<void>
  /** A member's own window: one line for a turn that ended there (`appendWindow`), for the office to book. Git is asked for its words (`wordsOf`, in the member's root) only when the turn changed something. Never rejects: a line that cannot be written is logged. */
  turn: (turn: WindowTurn) => Promise<void>
  /** A member's own window: the team as its pane shows it (`windowView` over crew.json, host.json and the beats), and the window's status line (`waitingLine`). `own`: the session's context as the engine reads it now. Undefined when the team file cannot be read. Never rejects. */
  view: (own?: { tokens: number; window: number }) => Promise<{ view: View; waiting: string | undefined } | undefined>
}
export function createMember(deps: MemberDeps): MemberSide
```

The member's `GuardCtx`: `ownRoot` = its root, or for a member that works in a copy its folder in the office
(`<office>/members/<name>`) with `writes` = `[its worktree, its SERVICE.md]`; `roots` = every other member's place
(its repo or desk, or its folder in the office) and, for a colleague of the same `source`, also that colleague's path
inside this member's own worktree; `sources` = every member's `source` and `tree`; `push` = its effective `push`
setting.
The identity text is made once, when the session loads, and never changes while it lives (it is part of the system
prompt: a text that changed after a failed read re-billed the whole context).
The office notices a changed card by the `cards/` listing (size/mtime) in its cycle and bumps `host.directory`.

---

## UI and wiring

### `src/ui/pane.tsx` (PROTOCOL 10 Pane)

```tsx
import type { Elements, RenderElement } from 'claude-code'
import type { PaneUi, View } from '../core/types'   // PaneUi and the view shapes live in types/index.d.ts (the state contract)
/** The five elements the pane draws with; every surface's table (`$.ui.resolve(e)`) carries them. */
export type PaneElements = Pick<Elements['terminal'], 'Box' | 'Text' | 'Button' | 'Input' | 'Select'>
export type PaneActions = {
  tab: (tab: PaneUi['tab']) => void; pick: (seat: string) => void; pickWork: (work: string) => void
  set: (seat: string, key: 'model' | 'effort' | 'compactat', value: string) => void
  run: (seat: string) => void; pause: (seat: string, on: boolean) => void; halt: (seat: string) => void
  /** A value of `LIMITS`, or the set one as the picker shows it (`$12.50`). */
  limit: (seat: string, value: string) => void
  open: (seat: string) => void
  /** The caller asks the boss before it compacts or clears: the pane only says which seat. */
  compact: (seat: string) => void; clear: (seat: string) => void
  hire: (path: string) => void
  budget: (work: string, extra: number) => void; close: (work: string) => void
}
/** `els` = `$.ui.resolve(e)`. Sized to `columns` (the pane's bodyColumns): every row one line, `wrap="truncate-end"`. Reads and writes no state: every press, pick and submit leaves through `act`. `viewOnly`: what a session draws that does not run the team (a member's own window, a second terminal that looks on): the pickers, the buttons and the hire field are left out, tabs and rows still open, and why the office is not working is the first line above the rows. */
export function drawPane(els: PaneElements, view: View | undefined, ui: PaneUi, act: PaneActions, columns: number, viewOnly?: boolean): RenderElement
export const MODELS: readonly string[]        // default haiku sonnet opus fable
export const COMPACT_ATS: readonly string[]   // default 20% 40% 60% 80%
export const LIMITS: readonly string[]        // default none $1 $2 $5 $10 $20 $50 $100
```

No view → `no crew in this session`; a halted office → the reason alone (view only: the reason as the first line,
the tabs and rows under it). Else the tabs `team`, `work`, `mail`.
Team: one row per seat — its mark (`●` working, `○` queued, `~` waiting, `◌` idle, `!` needs you, `‖` paused, `»`
elsewhere, `×` retrying), name, phase, note, and at the right end the figures `model·effort` (keep 1), `N pending`
(2), the month's spend `$0.42` (3) and the context percentage `37%` (4); when the row is too narrow the figure with
the lowest `keep` leaves first. Under the open row its detail, in this order: the pickers `model`, `effort` (a member
only), `compact at` (`default` or `40%`) and `limit` (`none`, `$5`, `$12.50`: the limit in force, never shortened);
the buttons `open` (while `SeatRow.canOpen`), one button whose word is `SeatRow.action` (`retry` and `resume` call
`act.run`, `pause` calls `act.pause(seat, true)`; none while the action is `''`), `stop`, `compact`, `clear` (a
member only, except `compact`); its `owes` and `waits` lines (the manager with neither: `nothing open`); its root;
and the path of its window script (`View.script` with `{name}` replaced; no line while it is `''`). The two paths are
clipped at their start, so a file's name stays. A picker shows a value that is not in its list (set by hand) beside
the list. Element keys: `seat:<seat>`, `model:<seat>`, `effort:<seat>`, `compactat:<seat>`, `limit:<seat>`,
`open:<seat>`, `state:<seat>`, `stop:<seat>`, `compact:<seat>`, `clear:<seat>`, `hire`. A `hire` field ends the tab.
Work: one row per work item; an open one has `+20` and `close`. Mail: newest first, `HH:MM` on the machine's own
clock.

### `types/index.d.ts` — the state contract

Written. Self-contained by the engine's rule (no imports): it defines `Kind` (without `say` and `answer`), `Phase`,
`SeatRow`, `WorkRow`, `MailLine`, `View`, `PaneUi` and `PluginState.crew` = `{ view: Shaped<View | null>; pane:
Shaped<PaneUi>; nonce: Shaped<string> }` (atom tags `view-6`, `pane-3`, `nonce-1`). A stored shape has a tag: a
changed `View`, `SeatRow` or `PaneUi` gets a new one, and one test of the wiring pins the tag and the fields of a view
and of a row together. `SeatRow` carries what the row and its open row are drawn from: `paused`, `monthUsd`,
`limitUsd`, `contextPercent`, `action`, `canOpen`, `compactAt`. `View.script` is the path of a member's window script,
with `{name}` where the member's name goes. `src/core/types.ts` re-exports those shapes; import them from there.

### `hooks/register.tsx` — the wiring

Engine events in, the office (manager session) or the member side (a member's session) called, the pane drawn. Nothing
in it decides anything about mail. One module instance holds what it knows about its session in one `State` object
(role, `Sys`, office or member side, cwd, whether a person sits at the session (`interactive`), the prompts it
submitted, for which conversation the role was decided, the spend meter of the turn in progress, a member's `Window`);
a reload starts over. The functions that take `$` are declared at the top of the file: the engine passes `$` only to
those.

- `session.start` — after `next`: keeps the cwd and `e.isInteractive`, builds the `Sys`, registers the `/crew`
  command. Then the role (PROTOCOL 1): `takeSeatEnv` answers both variables → member, hosted. Else, when this module
  already holds a role (the conversation was cleared), nothing. Else `decide`: `lookupSeat(session id)`: `manager` →
  manager; a member's seat → member, its own session; nothing → `seatByFolder` when the session is interactive and
  its start folder is named `manager` (one `stat` of `<parent>/crew.json`; when another office beats for that folder
  (`held`) the session becomes a manager whose office looks on, else `openOffice` and the seat); else inert. A session
  that ends up with no seat and whose environment carries `CREW_RUN` for another conversation is `nested`: it does no
  work (below).
  - Becoming the manager: `createOffice` with `nonce` = the `nonce` atom (a `uuid()` made at first use, kept in
    `$.state`), `briefed` = the conversation has made no request yet (`$.session.turns() === 0`), `submit` =
    `$.prompt.submit` (a dropped prompt rejects; the text of each submitted prompt is put on record *before* the call,
    the last 8, so the turn it starts is told from the boss's even when the engine starts it before the call
    resolves), `fullscreen` = what the last `/crew` command was told of the layout, `ui` = redraw / `$.ui.toast` /
    `$.ui.notify` / `$.ui.log`. The office is wrapped once (`putsBack`): after every `limit` that goes through it, a
    prompt text kept at the manager's limit is looked at (below). Registers `send`, `card`, `work`, `status`, `spend`
    (`isDeferred: false`); `office.start()`; draws; and, for an interactive session, opens the pane without focus,
    not waited for (`$.ui.open`; any failure is swallowed).
  - Becoming a member: `createMember`; when `start()` answers false the session stays inert; else registers `send` and
    `card` (`isDeferred: false`). A session that is not hosted and is interactive is the member's **window**
    (`openWindow`): the beat is written and repeated every 30 s (`$.clock.every`), the team is read once
    (`member.view`), the pane is opened view only, and while the pane is placed (`$.ui.panes()`) the team is read again
    every 3 s; the status line is `waitingLine`.
- `session.end` — reason `clear`: the office goes on and the seat follows the next id; a member's own session keeps
  its seat the same way. Any other reason: `leave` — the office is stopped, a window's timers end and its beat says
  closed, the role is dropped (a hosted run keeps its role). The hook waits for the closing beat and the line of the
  last turn. The process may go on with another conversation (`/resume` raises no `session.start`), so `ensureRole`
  runs before anything acts on the role (a tool call, a prompt, a turn start, a command): when the session id is not
  the one the role was decided for, then after a `/clear` the role stays (a member's side `adopt`s the new id, and a
  window writes its beat with it at once), else the role is left and decided again for this id.
- `tool.call` on `mcp__crew__send`, `card`, `work`, `status`, `spend` — answered by the office or the member side as
  `{ result }`. Only the arguments a crew tool may carry are passed on (`TOOL_KEYS`). A send that a subagent of a
  member made (`e.agentId`) takes the member's `ending()` mark with it: the main loop's turn is not ended over it.
- `tool.call` on every tool — the guard (PROTOCOL 9). A question the mod raised itself (`ownAsk(tool, next.origin)`)
  passes first. An inert session and the crew tools pass. Member: `member.guard(tool, args, cwd now)`; in a window a
  call that passed is also asked `changesFiles`, for the turn's line. Manager: `guardTool(office.guardCtx(cwd now),
  tool, args, real)` with `real` from `realPaths`; a path that cannot be resolved is judged as written. The mail-turn
  rule holds for the main loop alone (`e.agentId === undefined`): an agent the boss started keeps his authority while
  a mail turn runs beside it. A guard that throws denies in a member's session and is logged and passed in the
  manager's.
- `session.receive` — a member's session, hosted or not, consumes a message whose origin is a peer.
- `prompt.compose` — appended after what `next` answers, scope `session`. Member: `crew:rules` (the same bytes for
  every member) and `crew:you` (its identity). Manager: `crew:manager` = `managerRules(crew, office)`, on every
  request. (The engine sends a section only to a conversation that had it at its first request; for the others the
  rules ride as context, below.)
- `prompt.section` `memory` — no member session gets one (`{ text: null }`), a run and a window alike: its guard
  refuses that folder, and the two then send the same system prompt.
- `prompt.submit` — a prompt the office handed over (origin `plugin`, this plugin's name) gets the blocks of
  `office.mailContext(fresh)` as `context`. Else typed prompts only (origin `composer`, `sdk` or `bridge`, no
  command). A member's own session whose seat the office is using (`member.busyElsewhere()`): dropped with `This seat
  is running in the office; wait until it is idle.` Manager: first `office.limitDrop()` — at its limit the prompt is
  dropped with that line and `shelve` runs: 150 ms later, when the prompt box holds exactly the dropped text (the
  engine puts it back), the box is emptied and the text kept (`State.shelved`); `unshelve`, after a limit was set and
  the manager is no longer at its limit, puts it back into the empty box. Any other prompt gets the blocks of
  `office.bossContext(fresh)` appended to its `context`, then `entered()` or `dropped()` by what became of it. `fresh`
  = `$.session.turns() === 0`. A prompt that entered is noted in `State.typed` (its text and the time), and `join`
  looks for it among the rows the engine stored. A prompt that starts with `@<seat>` is a prompt like any other.
- `turn.start` (main loop) — `ensureRole`. Manager: `office.turnStart('office', reading)` when the turn's text holds
  a prompt the office submitted (the engine puts its own words around a plugin's prompt, so the first 200 chars are
  looked for inside the text), else `'boss'`; one debug line says which (`turn: office` / `turn: boss`). `reading` is
  `readingOf($)`: a promise of `$.session.id()` and `$.session.usage()` as a `Reading`, never rejected (`usd: null`
  when the engine names no cost). Then `meter`: for a seat that has a limit, the session's cost now and what the seat
  has left (`office.left(usd)`, or `member.left()`) are kept in `State.meter` for the steps that follow; a seat with no
  limit keeps nothing and asks the engine nothing. In a member's window the cost at the turn's start is kept for the
  turn's line.
- `turn.step` (every loop, a subagent's too) — an async generator that may answer the step itself, with `yield { kind:
  'text', index: 0, text }`, `yield { kind: 'stop', stopReason: 'end_turn', usage: null }` and a returned step that
  holds no tool use; `next` is then not called and no model request is made. In this order: a `nested` session →
  `NESTED_SESSION`; a hosted member's main loop whose `member.ending()` says the last report was sent and whose step
  before asked for exactly one tool call (`State.alone`, taken from each step's `toolUses`) → `done`; `spentOut` →
  `LIMIT_CUT` (and, for the manager's main loop, `State.cut`). `spentOut`: with a meter, read the cost
  (`$.session.usage()`); when the turn has spent what was left (less `DUST`), ask what is left once more (`leftNow`:
  the books as they are now) and cut only when that is nothing; a missing cost cuts nothing and is said once
  (`member.costless()`; the manager's office says it from its readings).
- `turn.complete` (main loop) — manager: `office.turnEnd(readingOf($, e.usage), State.cut)`, then `compactAfter`:
  when `crew.manager.compactAt` is set and the reading's percentage is at or above it, the manager's conversation is
  compacted (`compactSoon`, quietly given up when the next turn has begun). A member's window: `turnLine` hands
  `member.turn(…)` the turn's cost (the session's cost now less the cost at its start), the total, the usage, whether
  a call may have changed files, and the answer; the lines are written one after the other.
- Compacting the manager's conversation — `compactAsked` (`/crew compact manager`, the pane's button) answers
  `manager is working`, the limit line or `manager: compacting` and starts `compactSoon` 50 ms later: the engine
  refuses `$.session.compact()` from inside a command's own hook. `compactManager` calls it (one at a time), hands the
  reading taken afterwards to `office.reading`, and answers `manager: compacted, 9%` (no percentage when the engine
  reports no size), `manager: not compacted: <skip reason>` or, for a rejection, the same with the error; a rejection
  is tried three times, a second apart. The outcome is a toast and a transcript line.
- `session.append`, door `command` — in the manager's and in a member's session a row that holds the `/crew` command
  or its answer is stored with empty content (PROTOCOL 10).
- `session.append`, door `delivery` — in the manager's session, a row of the main conversation named
  `queued_command` whose origin can be the boss's (`composer`, `bridge`, `sdk`, `unclassified`) is the engine carrying
  a prompt into the running turn: its text is noted in `State.stored`, and `join` looks for a typed prompt it holds.
  `join(st, now)`: a typed prompt and a stored row that holds it (its first line on a line of its own, all of it
  there), both seen within five minutes, are taken off their lists; when a turn the office started is running,
  `office.turnStart('boss')` (debug line `turn: boss, joined`). `turn.start` takes a typed prompt off the list when
  the turn's own text holds it: it had a turn of its own.
- `session.append`, door `prompt` — in a hosted member, a row of origin `task-notification` that is stored before the
  process has run any tool (`State.worked`, set by the first `tool.call`) gets its text replaced by one plain line
  (PROTOCOL 7). It is the engine's news about a background task of an earlier run; it does not pass `prompt.submit`,
  and a prompt row cannot be stored empty.
- `command.run` for `crew` — the boss's commands. Every answer is written with `$.ui.log`, line by line, and returned
  as `{ text }`: the returned text lands in a transcript row that is emptied (above), and an emptied row draws
  nothing. The layout the command was told (`e.presentation.isFullscreen`) is kept for the window scripts. A `nested`
  session answers `NESTED_SESSION` to every word. A member's session: in its window, no word opens the pane (asked
  for, so it is placed at any width; the status text where no surface places it) and `status` prints `windowText`;
  everything else answers `the team is run from the manager's terminal`. `init` → `initOffice` with `pluginRoot` and
  the session's start folder; `open` → `openOffice`, or `knownCrews` with no name. A session that gets the seat
  becomes the manager; one that is answered `seated: false` stays what it is and `launch` starts the office's launcher
  in a new terminal (`officeLauncher`; not waited for; a start that failed, by `terminalStarted` with the limit
  `TERMINAL_MS`, prints a line unless an office beats for the folder by then; one the limit ended prints nothing) —
  for `open` only when no office beats for the folder (`held`), else `<product>: already open`.
  `open` on the office this session already runs answers `<product>: already open`. Without an office every other word
  answers `no crew here — ` and the list of commands. Free text (`hire --custom <name> …`, `bring <member> <file>`)
  is taken from the line as typed. With an office: no word → `$.ui.open` the pane (the status text where it cannot be
  placed); `status`; `hire`, `fire`, `bring`, `set`, `pause`, `resume`, `run`, `stop` (`office.halt`), `talk`
  (`office.open`), `compact` (`compactAsked` for `manager`, else `office.compact`), `clear`, `budget`, `close`,
  `limit`, `spend` → the office's action, whose one line is the answer; anything else → the list of commands.
- `ui.render` for the pane `crew` — reads the two atoms and calls `drawPane` with actions that change the pane atom
  (tab, open row) or call the office and toast its answer. `compact` and `clear` first ask (`confirmed`: `$.ui.ask`
  with `compactAsk` / `clearAsk`; only the first label goes on; a closed dialog (`dismissed`) says nothing, any other
  rejection is a toast `<seat>: not compacted: <askFailure>` / `<seat>: not cleared: …`). `open` toasts the answer and,
  when the answer is the script's path, also logs it (a toast clips). `viewOnly` is passed for every session that
  runs no office and for one whose view is halted with `OFFICE_ELSEWHERE`.
- Drawing: whenever the office says something changed, its view is written to the `view` atom when it differs from
  the last one written, and `statusLine(view)` goes to `$.ui.status`. A member's window writes the view it read
  itself to the same atom.
