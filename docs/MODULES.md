# Crew — module contracts (v5)

Each module's file, exports and meaning. Shapes: `src/core/types.ts`. Behaviour: `docs/PROTOCOL.md` (v5). A module exports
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
is counted in; the zone itself is read in `src/io/sys.ts`). `localDay(ts, offsetMin)` is `YYYY-MM-DD` on the same
calendar, and `''` for a time that is none (0 too): the day in the block a new conversation reads (PROTOCOL 7).
Two readings of `paths.ts` that hold on Windows alone (PROTOCOL 1): `expandHome(p, home)` under a Windows home reads
`/c/x` and `/mnt/c/x` as `C:\x`, and `resolve(cwd, p)` reads a `p` that starts with one slash as the root of the
drive `cwd` stands on.

### `src/core/types.ts` — the shared shapes

Plain JSON data and function types; nothing in it imports the engine. The shapes the pane draws (`Kind`, `Phase`,
`SeatRow`, `WorkRow`, `MailLine`, `InstructionRow`, `HookRow`, `View`, `PaneUi`) live in `types/index.d.ts` and are
passed on from here.
Constants: `MANAGER`, `BOSS`, `OFFICE`, `ONBOARD` (the pseudo work id of the onboarding order), `PLUGIN`. Fields a
builder would not guess:

- `CrewFile.dayExtra?` — added to the budget of every `day:` scope (`/crew budget today +n`); absent = 0.
- `CrewFile.prices?: Record<string, Price>` — the boss's own prices by the start of a model's id, always in US
  dollars: an entry wins over the mod's for the same key (`src/core/prices.ts`), and a key the mod does not know adds
  a model. Absent = the mod's table alone. `Price` = `{ input, cacheWrite, cacheRead, output }`: US dollars for a
  million tokens; `cacheWrite` is the rate of an entry that lives one hour (the five-minute rate is not kept).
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
  `Runtime.heads?` = seat → `{ branch, commit }`: the branch each seat's folder stands on now, as the last look read
  it (PROTOCOL 10 The branch a seat stands on). A seat that is not named has no repository, or nothing is known of
  it; absent = nobody has looked. Optional, memory only, never in the books.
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
  spend limit), `cleared?` (the boss cleared it and its new conversation has not been told what is open). The stamp
  of its present conversation's last request (PROTOCOL 12 The stamp), four required fields whose "nothing" is a
  value: `lastRequestAt` (when its model last answered, as far as the office knows; 0 = never), `model` (the id of
  the model that last ran for it; `''` = not known), `cacheShort` (its last run wrote cache entries that live five
  minutes and none that live an hour), `launchKey` (`launchKey` of the settings its last run was started with; `''`
  = none: it never ran, and always for the manager). `launchBase?: string` — the base the seat's last run was
  started with (a member's session is told its base, so a run with another base reads nothing of what the last one
  cached); absent = not known: the seat never ran, or last ran under a build that did not keep it, and then the
  base alone makes no seat cold. `record?: SeatRecord` — what the seat last did; absent until a
  run was settled or a turn of its window was booked; it stays through a clear.
- `SeatStats.coreMarks?: CoreMarks` and `SeatStats.coreSync?: CoreSync` (PROTOCOL 10 A sync of a member's core; the
  two types are `src/core/coresync.ts`) — a member's seat only. `coreMarks`: the commits the member's core was
  checked against. Absent has a meaning of its own, "never written": such a seat takes the copy `.crew/sync.json`
  holds, and without one the commit its folder stands on at the office's first look (a member that was onboarded
  under a build that kept no marks). `coreSync`: a sync the boss ordered that is not over; absent = none. A let-go
  takes both away; a clear keeps both.
- `SeatStats.harnessSeen?: { sessionId, digest }` (PROTOCOL 15) — what the seat's conversation has read of the
  boss's instructions: the conversation's id and the digest of the list it was last given (`harnessDigest`;
  `HARNESS_UNKNOWN` once that conversation was compacted). Set where the prompt that carried the list was read: a
  run that ended well, a prompt of the manager that entered, a turn in the member's own window. Absent: that
  conversation holds no instructions. `SeatStats.harnessBefore?: { sessionId, digest }[]` — the manager's seat only:
  the conversations it held before the one `harnessSeen` names, oldest first, at most `MAX_BEFORE` (20); a member's
  seat has none.
- `SeatStats.arrival?: { sessionId: string; left?: SeatRecord }` (PROTOCOL 7 What a new conversation is given) — a
  member's seat only: its conversation `sessionId` is a new one and has not read its first prompt. `left`: a copy
  of the seat's record as the conversation before left it; absent when there was none. Set where a conversation
  ends (a clear, a `/clear` typed in the member's window that the office follows, a lost transcript) and for a new
  hire whose conversation came to exist without its first prompt being booked; taken away once the first prompt
  was read (a mail run that ended with a result, or a window's line with `arrival`). Absent for every conversation
  that is not new, so a second mail and a compaction give nothing. A new hire that never ran has no mark.
- `SeatRecord` = `{ at, task, last, branch, commit, files, names }` (PROTOCOL 12 What a seat last did): `at` when it
  was written (the settlement of the run, or the window turn's own time); `task` the work id and the first line of
  the order (`''` = none, and for a window turn); `last` the first line of the run's last report, else of its final
  text unless that is the mod's own (`''` = none); `branch` (`''` on none) and `commit` (`''` when git names none);
  `files`: how many entries git's status lists, `null` when git was not asked (a custom member) or did not answer;
  `names`: the first three of them, none for a window turn.
- `HostFile.spend: MonthSpend` (`{ month: 'YYYY-MM', seats }`: what a limit is judged by), `.windows` (seat → the
  highest `n` of its window lines that is booked), `.compacting` (seats a compaction runs for).
- `SpendKind` = `run | compact | turn | window | unseen`; `SpendLine` = one line of the spend log `{ ts, seat, kind,
  works, model, in, out, usd }`.
- `Reading` = `{ sessionId, usd, contextTokens, contextWindow, model, tokensIn?, tokensOut? }`: what the engine says
  the manager's session has cost and holds at one moment; `usd` is the running total, `null` when the engine names none.
- `RunOutcome` gained `sessionUsd` (the result's `total_cost_usd`; 0 without a result), `model` (from `system/init`;
  `''` when none was seen) and `contextWindow` (0 when unknown). `RunOutcome.cacheWrite` = `{ short, long }`: the
  tokens the run's own conversation wrote to the provider's cache, by how long the entry lives (five minutes, one
  hour); a subagent's writes are not in it; both 0 when the result does not say (a compaction, a run that ended
  without a result).
- `WindowBeat` = `{ sessionId, at, open }`, `WindowLine` (one turn the boss had in a member's window), `Platform` =
  `windows | mac | linux | wsl`. `WindowLine.harness?: string` — the turn's prompt gave the conversation the boss's
  instructions: the digest of the list it read, `''` when it was told that he took them back; absent (which is not
  `''`) when the prompt carried nothing of them. `WindowLine.arrival?: true` — the turn's prompt was the first of a
  new conversation, and the window gave it what a new one is given (the service document and what the conversation
  before left, as far as there was either; also when there was neither). The office then gives that conversation
  neither again. Absent on every other line; never `false`.
- `Sys.storeKeys()` — every key the store holds (asked only by `/crew open` with no name).
- `Sys.exec(argv, opts?: ExecOpts): Promise<ExecEnd>` — the machine interface's call that runs a command to its end,
  by its words as they are (no shell). `ExecOpts` = `{ cwd?: string; timeoutMs?: number; stdin?: string; env?:
  Record<string, string> }`: `stdin` is a text the command reads on its standard input, which is then closed
  (PROTOCOL 16: the one way a tool call reaches a hook's command); `env` is variables set over this process's own
  environment for the one command (the office's fetch, PROTOCOL 10 The fetch); a variable set to the empty text is
  set, and empty. `ExecEnd` = `{ code: number; stdout: string; stderr: string; failed?: 'start' | 'time'; cut?: true
  }`. It never rejects: a command that cannot start, or that ran longer than its time and was stopped, answers code
  -1 and the reason in `stderr`, and `failed` is there exactly then and says which of the two it was. `cut` is
  there exactly when `stdout` is only the first part of what the command wrote (the engine hands on 4 MiB of a
  stream and says when it dropped the rest); the office's question about git's settings takes such an answer for
  none (`readSettings`). Before hooks
  the call took `{ cwd?, timeoutMs? }` and answered `{ code, stdout, stderr }`; every older caller reads it as it
  did.
- `Sys.sshEnv(): Promise<{ command?: string; program?: string }>` — what this process's environment says about the
  ssh program git starts: `GIT_SSH_COMMAND` as `command`, `GIT_SSH` as `program`; one that is unset or empty is left
  out. Read at each call, with no process.
- `Runtime.behind?: Record<string, BehindFacts>` — what the last look knew of how far each seat with a base is
  behind (`BehindFacts` of `src/core/behind.ts`); a seat that is not named is compared with nothing. Memory only;
  absent = nobody has looked. `Runtime.heads` beside it is the branch each seat's folder stands on.
- `SeatRow.paused` — the boss's own hold, whatever the phase says. `SeatRow.monthUsd`, `.limitUsd`, `.contextPercent`,
  `.action`, `.canOpen`, `.compactAt` — what the row's figures and its open row are drawn from; so are
  `.contextBase`, `.warmth`, `.warmMin`, `.nextUsd`, `.task`, `.last`, `.files`, `.branch`, `.commit`, `.names`,
  `.head` and `.behind` (each is described at `types/index.d.ts` below). `View.instructions: InstructionRow[]` — the instructions in
  force, for the pane's `harness` tab; `[]` when there are none. `View.hooks: HookRow[]` — the hooks in force, for
  the same tab; `[]` when there are none or the copy's hooks cannot be read. `View.script` — the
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
/** Any JSON → a complete CrewFile (a missing or wrongly typed field takes its default); undefined when it is not an object with `v: 1` and a product. A product name that is no valid name is read as its nearest safe form (`safeName`). For a member with `source`, and for a custom member whose desk is its own folder, `worktree` and `root` are worked out from `office` (read with no office, such a member stays only when the file names a root). A member is dropped when it lacks name or sessionId, when its name is no seat name or is taken by an earlier member, when its `owns` names a path outside the repo, or when its root breaks a rule a hand edit could break (PROTOCOL 1 Roots). `base` is read as none when it holds anything a shell reads as more than a name; `bring` keeps only `relPath`s; `manager.limit` is kept when above 0, `manager.compactAt` when it is 10 to 95, `terminal` when it is a list of non-empty words. A work item with an unusable or repeated id is dropped. A tag that is missing, malformed or held by an earlier member is made again; `nextWork` is raised above every `W-<n>`; `dayExtra` is kept when it is 1 or more. `prices` is carried when at least one entry of it is whole (four numbers, none below 0; the key trimmed): an entry that lacks a figure is left out, never filled in, since a rate read as 0 would price a prompt at nothing. */
export function normalizeCrew(raw: unknown, office?: string): CrewFile | undefined
/** A member's own overrides over the defaults of its kind; `null` is a value of its own. `limit` and `compactAt` follow the same rule. */
export function effective(crew: CrewFile, member: Member): MemberSettings
/** What a seat may spend in one calendar month, in US dollars; null when it has no limit (and for a name that is no seat). A member's is its effective setting; the manager's is `crew.manager.limit`. */
export function limitOf(crew: CrewFile, seat: string): number | null
export function findMember(crew: CrewFile, name: string): Member | undefined
/** `manager` or a member. */
export function isSeat(crew: CrewFile, name: string): boolean
/** Whether `name` has the shape of a seat name (PROTOCOL 1 Names). It says nothing of who is on a team: `manager` and `all` have it too. */
export function seatShaped(name: string): boolean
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
/** `/crew set <name> base=<branch>`: the member's base is `base` from here on. `No member named <name>.` for an unknown name, `<name> has no copy` for a member without `source` or `worktree`, `"<base>" cannot be a base` for a name `baseOf` does not give back as it is, or `''`. Whether the name is a branch of the repository is the caller's to ask git. */
export function setBase(crew: CrewFile, name: string, base: string): CrewFile | { error: string }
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
/** The settings that decide the start every request of a seat has in common (PROTOCOL 12 The stamp), as one plain text: the model, the effort, the tool list, `mcp` or nothing, `user` or nothing, joined by `|` (`sonnet|medium|Bash,PowerShell,Read,Edit,Write,Glob,Grep||`); a setting that is `null` is written as nothing, as `launchArgv` leaves its flag out. Two runs with the same key send the same system prompt and tools to the same model. Call it with `effective(crew, member)`. Not run: that these five are all the cached start depends on (an update of Claude Code between two runs changes it too). */
export function launchKey(settings: MemberSettings): string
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
  /** How many lines of the run's own answers were seen so far. A subagent's line is not its own, and a line with no usage is the mod's, not the model's. Whoever reads the stream reads the clock when it grows: that is when the seat's model last answered. */
  answers: number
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
// The outcome's `cacheWrite` is read from the result's `usage.cache_creation` (`ephemeral_5m_input_tokens`, `ephemeral_1h_input_tokens`): the main conversation's requests alone. Recorded: a member's run on a subscription names one-hour tokens and no five-minute ones, and a compaction names neither. Not run: a result of an account whose own conversation gets five-minute entries.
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
- manager, any turn, a write (file tool) or any command path on `crew.json`, `crew.bak.json`, `harness.json`, `.crew/**`, `cards/**` of the office (the list `OWN_FILES`) and on what `sealed` lists (in a command also the bare words `crew.json`, `crew.bak.json`, `harness.json`, `cards`, `open-*.cmd|command|sh`, `CLAUDE.md`, `CLAUDE.local.md`: `OWN_WORD`): `That file is the office's own; the boss changes the team with /crew.` (reading them with Read/Glob/Grep is allowed, but for the two below)
- manager, any turn, any file tool, reading ones too, on `<office>/harness.json`, `<office>/.crew/harness.json` or anything in the folder `<office>/.crew/harness/` (the lines the boss's hooks left, PROTOCOL 16) by its own plain path (the list `CLOSED_FILES`): the same text. A path with a wildcard, and a search that starts in a folder above the file (`Grep path=<office>`), is judged as it always was and may show a line of it. A member needs no such rule: all three lie in the office zone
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
  `credential.`, `core.sshcommand` or `core.hookspath`. The switches of git itself that take the next word
  (`GIT_VALUED`) now hold `--attr-source` too, so `git --attr-source HEAD push` is read as a push.
- The rule for the settings a fetch runs by (`fetchSettings`, not exported; PROTOCOL 9), for **every** member,
  whatever its `push` says, behind the push rule in `judge` (so a command both rules refuse gets the push rule's
  text from a member that may not push) and never for what `echo` and `printf` print: deny `These git settings are
  the boss's: remotes, and what a fetch runs by.` For each `git` in the command, the subcommand is the first plain
  word behind git's own switches. `git remote` with the first plain word `add`, `set-url`, `rename`, `remove`, `rm`
  or `set-branches` is refused. `git config` is judged on its key, never on every word: a word that starts with
  `-` is a switch whether it was typed in quotes or not (git gets its words with the quotes taken off); behind `--`
  every word is plain; the word behind `-f`, `--file`, `--blob`, `-t`, `--type`, `--default`, `--comment`,
  `--value` and `--url` is that switch's value and no key. Then, first match: `--edit` or `-e` → refused; with
  `--rename-section` or `--remove-section` → refused when a plain word names a section `remote`, `protocol`,
  `http`, `credential`, `include`, `includeif`, `ssh`, `url` or `core`; with `--add`, `--replace-all`, `--unset`
  or `--unset-all` → refused when the first plain word is a fetch key; with a switch that reads (`--get`,
  `--get-all`, `--get-regexp`, `--get-urlmatch`, `--get-color`, `--get-colorbool`, `-l`, `--list`) → passes; with
  a subcommand of newer gits as the first plain word: `edit` → refused, `set` and `unset` → by the word behind it,
  `rename-section` and `remove-section` → by the sections, `list` and `get` → pass; else `git config <key>
  <value>` (two plain words) → refused when the key is a fetch key, and `git config <key>` passes. A fetch key,
  in any case of letters: one under `remote.`, `protocol.`, `http.`, `credential.`, `include.`, `includeif.` or
  `ssh.`; `core.gitproxy`, `core.sshcommand`, `core.hookspath`, `core.alternaterefscommand`; any key that ends
  in `insteadof`. The file the
  command names (`--global`, `--file`) makes no difference. `git -c <key>=<value> <command>` passes: it is
  written nowhere. Not caught, and listed at the top of the file: an editor or a script on the config file, a key
  held in a variable, `git branch --set-upstream-to`.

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
  /** What heads the frame, before everything else (PROTOCOL 7 The head of a frame): the boss's instructions for the seat as it is to read them now, or the line that says he took them back (`harnessDelivery` of `src/core/harness.ts`). Absent or `''`: the frame begins as it always did. A member's mail, and a hand-over of team mail to the manager. */
  harness?: string
  /** The first mail of a member's new conversation: what the conversation before it left, as the block to read (`leftText` of `src/core/arrival.ts`). Absent or `''`: no such block. */
  left?: string
  /** The first mail of a member's new conversation: its service document as the section to read (`docSection` of `src/core/arrival.ts`). The head of the frame then no longer says "re-read". Absent or `''`: the document is not handed over, and the frame says what it always said. */
  doc?: string
  /** A sync of the member's core rides this mail (PROTOCOL 10 A sync of a member's core): the office's own part that asks for it, every line at column zero (`syncMailText` of `src/core/coresync.ts`). It stands as a part of its own in front of the count line and the messages; a frame with it, no message and no note has no count line. Absent or `''`: none. */
  sync?: string
  /** The office's own line behind a message, by the message's id: where an order's branch is still to be made, the commit to make it from (`branchLine` of `src/core/coresync.ts`). It is the last line of that message, at column zero, behind the files and cards the message brings. Absent: no message is followed by one. */
  after?: Record<string, string>
}
/** What the mod answers a step with when the seat's spend limit is reached: `[crew] The office stopped this turn here: this seat's spend limit is reached. The work is not finished.` The office knows a run that was cut by this text. */
export const LIMIT_CUT: string
/** What a session that a member's model started gets in place of every step, and of `/crew`: `[crew] This session was started from inside a member's run. Starting sessions is the office's job.` */
export const NESTED_SESSION: string
/** `done`: what the mod answers a hosted run's last step with in place of the model, and the word the receipt of a last report tells the model to end with. */
export const CLOSING_WORD: string
/** A turn's final text that is the mod's own and says nothing of the work: the closing word (also `Done.` and `done!`, as a model writes it), `LIMIT_CUT`, `NESTED_SESSION`. Such a text is never the `last` of a seat's record. */
export function ownWords(text: string): boolean
export function indent(text: string): string                          // two spaces before every line
/** The prompt of one run or one manager turn. The count line (`[crew] 2 messages`, with `(sent again: your last run was cut off)` when `again`, or the limit's form when `cut`) leaves `ride` notes out; they stand under `[crew] Work the boss did with a member himself`, and a batch of notes alone has no count line. `ctx.harness`, when it is not empty, is the first part, one empty line above the rest. The order of the parts (PROTOCOL 7), each but the mail absent when it has nothing: `ctx.harness`; `ctx.left`; the head of a new conversation with `ctx.doc` under it (for `ctx.lost`: `[crew] your earlier conversation is gone. Your service document[ and your open orders]:`, or the old `…; re-read <document>…` head when `ctx.doc` is empty; without `ctx.lost`: `docPart(ctx.doc)`, or nothing) and behind it the lost conversation's orders and asks; the mail; the `ride` notes; the directory. With `left` and `doc` absent or `''` the frame is byte for byte what it was. */
export function renderBatch(batch: Envelope[], ctx: FrameCtx): string
/** A member's service document as a part of its own, for a new conversation whose frame is not headed as one whose earlier conversation is gone (a new hire's first mail, and the context block of a member's own window): `[crew] your conversation is new. Your service document:` and `section` on the next line. `section`: what `docSection` made; not `''`. Not run: neither this head nor the one of a conversation that is gone was ever read by a real model. */
export function docPart(section: string): string
export const MEMBER_RULES: string                                      // byte-identical for all members: no name, no roster; at most 265 words (a test counts)
/** Seat, kind, product, root, the service document, and the member's branches (the shared rules only say "your branches"). A service in a copy is told what the copy is, the one path it may change when it owns less than the repo, how an order's branch is cut (`git switch -c crew/<name>/<work> <base>`, never checking out `<base>` itself) and the branch for what the boss asks it himself (`crew/<name>/direct`). A service that works in place: `crew/<work>`. */
export function memberIdentity(member: Member, crew: CrewFile): string
export function managerRules(crew: CrewFile, office: string): string   // a section of the manager's system prompt; once as prompt context for a conversation that had already talked (PROTOCOL 7)
export function onboardText(member: Member, crew: CrewFile): string
export function nudgeText(asks: OpenItem[], orders: OpenItem[]): string
/** The sync notice: `cards changed: a, b. Update <office>/ARCHITECTURE.md.` and under it the text of each named card (`renderCard`; a missing one as its `(no card yet)` line). No name: `the team changed. Update …`. `exists` false (there is no ARCHITECTURE.md yet): `Create` in place of `Update`. */
export function syncText(names: string[], cards: Record<string, Card>, office: string, exists?: boolean): string
export const COMPACT_PROMPT: string                                    // `/compact At most 150 words. Keep: …`: identity, open threads, pointers to the service doc; drop file contents and finished work (an uncapped summary cost more than the compaction saved)
/** The input line of a compaction run of a seat. `instructed` (the boss has instructions for it): `the boss's instructions for you; ` stands behind the first thing to keep. Else `COMPACT_PROMPT`, byte for byte. A summary of 150 words cannot keep twenty instructions word for word: the office gives the seat its list again with its next mail. */
export function compactPrompt(instructed: boolean): string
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
mail, onboarding sync, compaction. A member is runnable when mail wakes it **or** a sync of its core is ordered for
now and can be sent (`coreNow` of `src/core/coresync.ts`); only in the second case may its `run` action have an
empty batch, and the time of the order sorts it among the seats that wait. That clause is the one place where a
sync of a core starts a run: it puts nothing in a queue, uses no message of the day, and every test a run with mail
must pass (a pause, the limit, a hold, an open window, the number of runs at once, a cold start) holds for it too. `runtime.halted` set → no actions at all. A compaction the boss asked for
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
/** `script` is `View.script`: the path of a member's window script with `{name}` for the member's name. An office that only looks on (`runtime.halted` is `OFFICE_ELSEWHERE`) draws as working whoever the books name (`host.inflight`, `host.compacting`), with no activity note. `harness`: the office's copy of the boss's harness; `View.instructions` is `instructionRows(crew, harness)` and `View.hooks` is `hookRows(crew, harness)`, each `[]` when it is absent. */
export function buildView(input: PlanInput, office: string, script?: string, harness?: Harness): View
/** The pane's `harness` tab: one row `{ id, whom, text }` for each instruction of the copy, in its order; `whom` is `whomText` against the team's seats (the manager's too), so a name that is no seat reads `ghost (no such seat)`; `text` is whole. No copy, no rows; a hook is no row among them. */
export function instructionRows(crew: CrewFile, harness: Harness | undefined): InstructionRow[]
/** The same tab's hook rows (PROTOCOL 16): one `HookRow` for each hook of the copy (`hooksOf`), in its order; `whom` as in an instruction's row; `match` is `''` for none; `run` is the command as one line (`commandLine`); `timeoutSec` is the seconds in force (`secondsOf`: 30 where the entry sets none). No copy, no rows; none either for a copy whose hooks cannot be read. */
export function hookRows(crew: CrewFile, harness: Harness | undefined): HookRow[]
/** `office closed`: the first line of the pane in a member's own window when no office runs the team. */
export const OFFICE_CLOSED: string
/** `the office is running in another terminal`: why an office is not working while another one holds its folder; the office and the wiring share it. */
export const OFFICE_ELSEWHERE: string
/** What a member's own window knows of the team: the books as they are on disk, whom the office is using by them, whose own window is open (by its beat), whether an office is there at all (`closed`), and the session's own figures as it has them now (`own`): its context as the engine reads it (`tokens` 0 = no reading), when its last turn in this window ended and which model answered it (`turnAt` 0 or absent = none yet), and whether a turn of it is in progress (`busy`). */
export type WindowInput = { now: number; crew: CrewFile; host: HostFile; running: string[]; compacting: string[]; open: string[]; closed: boolean; own?: { seat: string; tokens: number; window: number; turnAt?: number; model?: string; busy?: boolean }; /** The office's copy of the boss's harness as the session read it; absent when there is none or it cannot be read. `windowView` hands it to `buildView`. */ harness?: Harness; /** The branch each seat's folder stands on now, as the session read it itself; a seat that is not named shows none. `windowView` hands it on as `Runtime.heads`. */ heads?: Record<string, { branch: string; commit: string }>; /** How far each seat is behind, as the session read it from what the office stored and from the seats' own files (`lookOn` of `src/io/behind.ts`); a seat that is not named shows nothing of it. `windowView` hands it on as `Runtime.behind`. */ behind?: Record<string, BehindFacts> }
/** The team as a member's own window shows it: the rows `buildView` makes, built by a session that runs no office. With the office closed nobody is drawn as working and `halted` is `OFFICE_CLOSED`. The window's own row takes its context from `own` when that has a reading, and its warmth from the window's own last turn (PROTOCOL 12 Warm and cold): warm while `busy`; else by `turnAt`, when that is later than the books' `lastRequestAt`, with the model `own` names and without a launch key (a window runs with what it was started with); else the books' word. Not run: how long the provider keeps what a turn typed in a window wrote; the row takes the hour measured for a run. */
export function windowView(input: WindowInput, office: string): View
/** `2 waiting · close to deliver`: the status line of a member's own window while mail waits for its seat; undefined when none does. */
export function waitingLine(host: HostFile, seat: string): string | undefined
/** The manager's `status` tool and `/crew status`: one line per seat and per open work, compact. A seat's amount is the month's. A seat's line ends with its context percentage and its word (`orders · idle · sonnet·medium · $0.42 · 45% · cold`), each left out while there is none. */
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
`contextPercent` of `src/core/books.ts`; `SeatRow.contextBase`: `contextBase` of it (null when no window is known).
`SeatRow.warmth`, `.warmMin` and `.nextUsd` come from `warmthOf` and `nextPromptUsd` of the books: a member's key is
`launchKey(effective(crew, member))`, the manager has none; a member that works in a copy also hands its `base`
(`''` for none) to `warmthOf`, which holds it against `SeatStats.launchBase`; running is `runtime.managerBusy` for the manager and an
entry in `runtime.running` for a member (a compaction is a run); `crew.prices` is passed on. `warmMin` is in whole
minutes and only a warm seat at rest has one: the view is stored whenever it changes, and an age in seconds would
store it at every look. `SeatRow.task`, `.last`, `.files`, `.branch`, `.commit`, `.names` are the seat's
`SeatStats.record` (`''`, `null` and `[]` without one); the manager's row never holds a record. The record stays in
the row after a clear. `SeatRow.head` is a copy of `runtime.heads[seat]`, `null` when the seat is not named there
or nobody has looked: it comes from the caller's memory, not from the books, and the view shares no object with it.
`SeatRow.behind` is `behindRow(runtime.behind[seat], input.now)` of `src/core/behind.ts` for a member, and `null`
for the manager, for a seat that is not named there and while nobody has looked: the facts come from the caller's
last look, and the 25 minutes are judged by the clock of this view. `SeatRow.core` and `.coreBase` are `coreRow`
and `coreBaseRow` of `src/core/coresync.ts` over `coreCase(input, member, <the row's nextUsd>)` for a member, and
`null` for the manager: the same facts, the member's marks and the record of an open sync from the books, and the
answers of the last look at its core while they are of the commits the caller's look read. A session that only
looks builds them the same way from what `lookOn` handed it.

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
/** How long after a request the provider's cache is taken to hold what that request wrote and read: 55 minutes (an entry lives one hour and every read renews it; five minutes are margin). The office holds the team's shared start to the same figure (its cold start, `src/host/host.ts`). Not run: never checked against a real cache; the hour was measured for a member's run on a subscription, not for the manager's terminal, a member's window, a conversation that was just compacted or an update of Claude Code between two runs. */
export const WARM_MS: number
/** The same for a seat whose last run wrote entries that live five minutes (`SeatStats.cacheShort`): 4 minutes. Not run: an account whose conversations get five-minute entries was never run. */
export const WARM_SHORT_MS: number
/** `warm` or `cold`, and how long ago the seat's model last answered, in milliseconds. */
export type Warmth = { word: 'warm' | 'cold'; ageMs: number }
/** Whether a seat's next request reads its conversation from the provider's cache (`warm`) or writes it again (`cold`), as far as the books know. Undefined: the seat has made no request in its present conversation (`lastRequestAt` is not above 0), and has no word. `seat.running` (a run of it is in progress; the manager: a turn): warm, age 0, whatever the stats say. Else warm while `now - lastRequestAt` is below `WARM_MS`, or below `WARM_SHORT_MS` when `cacheShort`; cold from then on. `seat.key`: `launchKey` of the settings the seat has now (leave it out for the manager): a seat whose `launchKey` is another one is cold whatever the clock says. A clock that was set back gives age 0. */
export function warmthOf(stats: Pick<SeatStats, 'lastRequestAt' | 'cacheShort' | 'launchKey' | 'launchBase'> | undefined, now: number, seat?: { key?: string; base?: string; running?: boolean }): Warmth | undefined
// `seat.base`: the member's base now. A seat whose books name another `launchBase` is cold whatever the clock says; books that name none are not held against it.
/** What the next prompt of a cold seat costs, in US dollars: `contextTokens × cacheWrite / 1,000,000` at the price of the model that last ran (`priceOf(stats.model, seat.own)`). An estimate, not a figure of the books. Undefined, and then no price is shown: `warmth` (what `warmthOf` answered) is not `cold`; the model has no price (`seat.own`: `crew.prices`); the settings changed since its last run (`seat.key`, as for `warmthOf`: the model that will answer is not known before it ran); `cacheShort` (the five-minute rate is not kept); the books hold no size. Not run: a conversation above 200,000 tokens, and one the engine summarized by itself after an idle hour. */
export function nextPromptUsd(stats: Pick<SeatStats, 'contextTokens' | 'model' | 'cacheShort' | 'launchKey'> | undefined, warmth: Warmth | undefined, seat?: { key?: string; own?: Readonly<Record<string, Price>> }): number | undefined
/** The `task` of a seat's record: the work id and the first line of the order, at most 80 chars of it (`W-3 Add discount codes to checkout`). The onboarding order's text is the office's own, so its task is `onboard` alone. `''` without an order. */
export function taskOf(order: Pick<Envelope, 'work' | 'text'> | undefined): string
/** The `last` of a seat's record: the first line of the last report the run sent (`report`), at most 120 chars; when it sent none, of the run's final text (`final`), unless that is one of the mod's own (`ownWords` of `src/core/frames.ts`). `''` when neither says anything. */
export function lastOf(report: string | undefined, final: string): string
/** The seat's record after a turn in a member's own window: `at` = the line's time, no task, `last` = `lastOf(undefined, line.text)`; git's words from the line when the turn changed something (`branch`, `commit`, `files`; no names), else as `before` had them. Here, and not in the office, so that the member's own session works out the same record as the office does when it takes the line (what a new conversation is told its predecessor left, PROTOCOL 14). */
export function turnRecord(before: SeatRecord | undefined, line: Pick<WindowLine, 'ts' | 'text' | 'changed' | 'branch' | 'commit' | 'files'>): SeatRecord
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

### `src/core/prices.ts` (PROTOCOL 12 The price of the next prompt) — what a model costs

Pure, and the one place where the mod knows a price. Every other dollar figure of the books is the engine's own (a
run's result, a session's running total); a price is needed only for money that has not been spent yet, which no
result can name. List prices in US dollars for a million tokens. Only models that were measured with the mod are in
the table; a seat on any other model has no price until the boss enters one in `crew.json` (`prices`).

```ts
/** By the start of a model's id, frozen: `claude-fable-5-2` = `{ input: 8, cacheWrite: 16, cacheRead: 0.2, output: 40 }`, `claude-haiku-5-5` = `{ input: 0.1, cacheWrite: 0.2, cacheRead: 0.01, output: 0.5 }`. Each figure was solved from the per-model usage and cost of a recorded `claude -p` run on that model (2026-11-21, list price) and gives that run's cost again to the last digit; the comment beside each row names the run. Not run: a request above 200,000 tokens (whether another rate holds there was never measured). */
export const PRICES: Readonly<Record<string, Price>>
/** The price of a model: the entry with the longest key the id starts with (`claude-haiku-5-5-20261001` is priced by `claude-haiku-5-5`), letter case and outer spaces aside. `own` is the boss's map from `crew.json`: its entry wins over the table's for the same key. Undefined for a model nobody priced, and for no id. */
export function priceOf(model: string, own?: Readonly<Record<string, Price>>): Price | undefined
```

`Price` is defined in `src/core/types.ts`. A test holds the Haiku row against what the engine itself charged in a
recorded run; the Fable row is held against the cost its own comment names, which proves the arithmetic and no more
(that run is not among the recorded streams).

### `src/core/harness.ts` (PROTOCOL 15, 16) — the boss's harness: instructions, and what a hook is

Pure. The shape of the boss's `harness.json` and of the office's copy of it, the check of a file he wrote by hand,
the list for one seat, the text a seat reads, the digest a delivery is remembered by, and the lines the commands
answer. Of a hook it holds what one is and how one is written, checked and listed; which hooks apply to a tool call
and what a command's end means is `src/core/hooks.ts`.

```ts
export const MAX_INSTRUCTIONS = 20          // how many instructions a team may have
export const MAX_INSTRUCTION_CHARS = 600    // how long one may be, in characters of its text as it is stored
/** How many conversations the manager's seat held before its present one are remembered by what they read (`SeatStats.harnessBefore`). One older than these is given the list as it is then, and is not told of a list that was taken back meanwhile. */
export const MAX_BEFORE = 20
/** Whom an instruction is for: every seat (the manager too), the manager alone, or the seats named. */
export type Whom = 'all' | 'manager' | string[]
/** `id`: given by the office, from 1 up, never given twice. `text`: one paragraph of plain text (`safeText`). */
export type Instruction = { id: number; for: Whom; text: string }
/** `<office>/.crew/harness.json`: the office's copy, the one every session reads; what the office last found valid in his file. `nextInstruction`: the id the next new instruction gets (kept here and not in his file, so a dropped id is not given again). `nextHook`: the same for hooks; absent = 1 (no hook ever got an id), so a copy without hooks reads as it always did. `hooks`: the hooks, checked; absent when his file has no `hooks`. `null`: the copy's file held a `hooks` value that is no list of whole hooks, so what is in force is not known, which is never "no hooks" (a guard may be among them). Only a reader of the copy meets `null`; what the office checked in his file is always a list. Never read this field directly: `hooksOf`. */
export type Harness = { v: 1; nextInstruction: number; instructions: Instruction[]; nextHook?: number; hooks?: Hook[] | null }
/** No harness: what an office holds that never had a `harness.json`. A fresh value each time. */
export function emptyHarness(): Harness
/** Nothing in it (no instruction, no `hooks` key) and no id ever given, of an instruction or of a hook: such a copy is not worth a file. */
export function isBlank(harness: Harness): boolean
/** The copy once his file is gone: no instruction and no hook, and both counters as they stood, so an id that was given is not given again when he writes a new file. */
export function emptied(harness: Harness): Harness
/** The hooks of a copy, for whoever is about to act on them: the list (`[]` when the copy has no `hooks`), or undefined when the copy's `hooks` cannot be read (`Harness.hooks` is `null`). Undefined is not an empty list: whoever runs hooks treats it as a copy that cannot be read at all. */
export function hooksOf(harness: Harness): Hook[] | undefined
/** An instruction's text as it is stored: line ends of every kind are `\n`, a tab is a space, control characters and the characters that show nothing and hide or reorder what stands beside them are gone, each line is trimmed and no line is empty. `''` when nothing is left. */
export function safeText(text: string): string
/** A longer text that somebody else wrote, as a seat reads it (a member's service document): line ends of every kind are `\n`, and the control and invisible characters `safeText` removes are gone. Its lines, their indentation, its tabs and its blank lines stay as they are. */
export function safeLines(text: string): string
/** A short text of the books as one safe line (a line of a seat's record): `safeText`, its lines joined by a space. */
export function safeLine(text: string): string
/** What an instruction costs each seat that reads it, in tokens: its characters divided by four, rounded up. An estimate (the mod has no token counter), too low for most languages other than English. */
export function tokensOf(text: string): number
/** The first word after `/crew instruct`: `all`, `manager`, or seat names with commas and no space (`orders,payments`; the manager may be one of them). Names are lower-cased and must be `seatShaped`; `all` anywhere means all; doubles go. Undefined for anything else, a comma with nothing behind it too. */
export function whomOf(word: string): Whom | undefined
/** Whether something that is for `whom` (an instruction, a hook) is for a seat (`manager`, or a member's name): `all`, the seat itself, or a list that holds it. Never for a session without a seat (`''`). */
export function isFor(whom: Whom, seat: string): boolean
/** The seats an instruction names that are not on the team; `seats` is every seat's name, the manager's too. */
export function noSuchSeats(whom: Whom, seats: readonly string[]): string[]
/** Whom, as a line says it: `all`, `manager`, `orders, payments`. With `seats` a name that is none of them reads `ghost (no such seat)`. */
export function whomText(whom: Whom, seats?: readonly string[]): string
/** His `harness.json` as it parsed, against the copy in force (`before`, for the id counter). `harness`: the new copy. `numbered`: an entry without an id got one, so his file is to be written again (`ownerFile`). `error`: what is wrong (`entry 2 of "instructions": no text`); then nothing of the file counts. The file holds `v`, `instructions` and `hooks`; one more key is an error (`unknown key "<key>"`). The same id twice is an error. A name in `for` that is no seat is kept. The limits of the command hold. The counter ends above every id of the file and every id ever given. `hooks` (PROTOCOL 16) is checked more strictly, because a hook is a command that will be started: it must be a list of at most `MAX_HOOKS` entries, each with the keys of `Hook` and no other, every one of the right type, nothing repaired; one entry that is wrong is an error of the whole file (`entry 1 of "hooks": "kind" must be "guard" or "help"`), since a guard that was left out would be a guard switched off without a word. Hooks get their ids from `before.nextHook` by the rule of the instructions; `numbered` is true for a hook without an id too. The harness has `hooks` exactly when the file has the key. */
export function checkHarness(raw: unknown, before: Harness): { harness: Harness; numbered: boolean } | { error: string }
/** What the office writes to his file: `v`, the instructions and the hooks as they stand, each with its id (so a hand-written hook gets its id into his file). No `hooks` key when the harness has none; a list he emptied stays an empty list. Neither counter. (Before hooks were checked this took a second parameter, his file as it last parsed, and carried its `hooks` unread; that is gone.) */
export function ownerFile(harness: Harness): Record<string, unknown>
/** The office's copy as its file holds it, shaped field by field; undefined when it is no copy at all (no object, or `v` is not 1). An instruction that is not whole is left out. `hooks` is not trusted and not thinned out (the copy may have been written by a version that carried his `hooks` unread, or damaged since, and a hook left out may be a guard): the value is checked whole, by every reader, with the check his file gets plus "every entry has an id of its own"; a list of whole hooks is the list, anything else is `null` (`hooksOf` → undefined), no key is no hooks. `nextHook` ends above every id of the list. */
export function copyOf(raw: unknown): Harness | undefined
/** The instructions that are for a seat (`manager`, or a member's name), in the order of the file (`isFor`: none for `''`). */
export function instructionsFor(harness: Harness, seat: string): Instruction[]
/** The block a seat reads: `[crew] the boss's instructions for you (they hold until he changes them)` and under it `  <id>. <text>` for each, a further line of a text set in under the first. `''` for an empty list. Not run: whether a model obeys text that stands indented under a line of the office. */
export function harnessText(list: Instruction[]): string
/** `[crew] the boss took his instructions for you back`: what a seat reads when the last instruction for it is gone and its conversation still holds the list. */
export const HARNESS_BACK: string
/** What a delivery is remembered by: `1,3|74|<16 hex digits>`: the ids, the length of the list's lines and two 32-bit FNV-1a passes over them. `''` for an empty list. */
export function harnessDigest(list: Instruction[]): string
/** `?`: what stands in the books in place of a digest once a conversation was compacted. No digest reads like this, so the seat gets its list again, and a seat whose list is empty by then is told so. */
export const HARNESS_UNKNOWN = '?'
/** What a seat's next prompt carries of the harness. `seen`: the digest its present conversation last read (`''` = none, `HARNESS_UNKNOWN` after a compaction). Undefined when the conversation holds the list as it is. Else `text` (the whole list, or `HARNESS_BACK`) and the `digest` to remember once the prompt was read. */
export function harnessDelivery(harness: Harness, seat: string, seen: string): { text: string; digest: string } | undefined
export const INSTRUCT_USAGE: string     // usage: /crew instruct <all|manager|name[,name]> <text>
export const UNINSTRUCT_USAGE: string   // usage: /crew uninstruct <id>
/** One more instruction, with the next id; `typed` is stored safe. `error`: the usage line for a text with nothing in it, else `instruction: 640 of 600 characters` or `instructions: 20 of 20. Drop one: /crew uninstruct <id>`. */
export function addInstruction(harness: Harness, whom: Whom, typed: string): { harness: Harness; instruction: Instruction } | { error: string }
/** The list without that instruction, and the instruction that went; the counter stays. `error`: `no instruction <id>`. */
export function dropInstruction(harness: Harness, id: number): { harness: Harness; instruction: Instruction } | { error: string }
export function instructedLine(instruction: Instruction): string   // instruction 3 · orders, payments · 40 tokens
export function droppedLine(instruction: Instruction): string      // instruction 3 dropped · orders, payments
/** `/crew instructions`: one line for each, `3 · orders, payments · Answer the boss in Turkish.`, a text of several lines on one; `no instructions` for none. `seats` marks a name that is none of them. `error`: what is wrong with his file now; it is the first line (`fileError`), and the list below it is the one still in force. */
export function instructionsText(harness: Harness, seats: readonly string[], error?: string): string
/** `harness.json: <error>`: what the boss is told of a file that does not count. */
export function fileError(error: string): string

// Hooks (PROTOCOL 16)
export const MAX_HOOKS = 20                 // how many hooks a team may have: every hook that applies starts one process for each tool call
export const MAX_HOOK_WORDS = 32            // words of one command
export const MAX_HOOK_WORD_CHARS = 1000     // chars of one word (a word may be a whole path, or a script given to an interpreter)
export const MAX_MATCH_CHARS = 200          // chars of `match`
export const MAX_HOOK_SECONDS = 600         // the upper bound of `timeoutSec`: the longest the engine lets a command run
export const HOOK_SECONDS = 30              // what holds without `timeoutSec`. Not run: no command was ever left to run for 30 s, or for 600, while a real tool call waited
/** `guard`: the call is refused when the command says no or fails. `help`: the call goes on whatever the command does. */
export type HookKind = 'guard' | 'help'
export type HookWhen = 'before' | 'after'
/** A command of the boss's that runs around a tool call of the seats it is for. `id`: given by the office from a counter of the hooks' own, from 1 up, never given twice (an instruction may have the same number). `when`: a guard is always `before`. `tool`: a tool's name as the engine has it, or `*` (every tool but Crew's own). `match`: a text the call must contain (`hooksFor`); absent = every call of the tool. `run`: the command as words, started as they are; at least one. `timeoutSec`: 1 to `MAX_HOOK_SECONDS`; absent = `HOOK_SECONDS`. */
export type Hook = { id: number; for: Whom; kind: HookKind; when: HookWhen; tool: string; match?: string; run: string[]; timeoutSec?: number }
/** `mcp__crew__`: how the engine's names of Crew's own tools begin. A hook's `tool` that begins so is refused, in the file and in the command. (Which tools are Crew's own when one is called is `ownTool` of `src/core/hooks.ts`: five whole names.) */
export const OWN_TOOLS: string
/** `*`: the word for every tool but Crew's own. */
export const EVERY_TOOL = '*'
/** A hook's `tool` as it is stored: `*`, or a tool's name of 1 to 100 of the chars `A-Z a-z 0-9 _ . : -`. One of twelve names of the engine in other letters is stored as the engine writes it (`bash` → `Bash`; the twelve: Bash, PowerShell, Read, Edit, Write, NotebookEdit, Glob, Grep, Agent, Task, WebFetch, WebSearch), so a list and the pane show the tool's own name; any other name stays as written. Undefined for what is no name. */
export function toolOf(word: string): string | undefined
/** How long a hook's command may run, in seconds: `timeoutSec`, or `HOOK_SECONDS`. */
export function secondsOf(hook: Hook): number
export const HOOK_USAGE: string         // usage: /crew hook <all|manager|name[,name]> <guard|help> <before|after> <tool|*> <command>
export const UNHOOK_USAGE: string       // usage: /crew unhook <id>
export const HOOKS_UNREAD: string       // hooks cannot be read
/** A typed command as the words a process is started with. No shell reads them, so the rules are these, on every system: white space separates words; a pair of double quotes groups what stands between them into the word it stands in and is not part of it (`--name="a b"` is the word `--name=a b`); `""` is an empty word; every other character is itself (a backslash, a single quote, `$`, `|`, `>`, `*`). Undefined for a quote that is never closed. Not run: no word list of this function was ever handed to a real system; on Windows a first word that is a `.cmd` file may not start from its bare name. */
export function commandWords(text: string): string[] | undefined
/** A command as one line: its words with a space between them, a word that holds white space in double quotes. */
export function commandLine(run: readonly string[]): string
/** What is typed after `/crew hook`, read. */
export type HookTyped = { whom: Whom; kind: HookKind; when: HookWhen; tool: string; run: string[] }
/** The text after `/crew hook`: whom (`whomOf`), the kind, when (both in whatever case) and the tool (`toolOf`) as its first four words, the rest as the command (`commandWords`). `error`: `HOOK_USAGE` for anything that is not that, a guard `after`, a quote left open, an empty word and a word with a character that is no text among them; else `hook: <tool> is one of Crew's own tools`, `hook: 33 words, at most 32` or `hook: word 2 has 1001 characters, at most 1000`. */
export function hookTyped(text: string): HookTyped | { error: string }
/** One more hook, with the next id of the hooks' own counter; no `match` and no `timeoutSec` (only the file sets them). `error`: `HOOKS_UNREAD` for a copy whose hooks cannot be read, else `hooks: 20 of 20. Drop one: /crew unhook <id>`. */
export function addHook(harness: Harness, typed: HookTyped): { harness: Harness; hook: Hook } | { error: string }
/** The list without that hook, and the hook that went; the counter stays. `error`: `HOOKS_UNREAD`, or `no hook <id>`. */
export function dropHook(harness: Harness, id: number): { harness: Harness; hook: Hook } | { error: string }
export function hookWhat(hook: Pick<Hook, 'kind' | 'when' | 'tool'>): string   // guard before Bash
export function hookedLine(hook: Hook): string       // hook 2 · orders, payments · guard before Bash · node check-commit.js   (the command cut at 200 chars)
export function unhookedLine(hook: Hook): string     // hook 2 dropped · orders, payments
/** `/crew hooks`: one line for each hook, `2 · orders, payments · guard before Bash · node check-commit.js`; `match "git commit"` and `60s` stand before the command only when the entry sets them; `no hooks` for none; `HOOKS_UNREAD` for a copy whose hooks cannot be read. `seats` and `error` as for `instructionsText`. */
export function hooksText(harness: Harness, seats: readonly string[], error?: string): string
```

One entry of `hooks` is checked by one private function (`hookOfEntry`) for his file and for the copy alike; its
messages are listed in PROTOCOL 16. "A character that is no text" in `match` or in a word of `run` is anything
`safeText` would take out or change, a tab and a line end too.

### `src/core/hooks.ts` (PROTOCOL 16) — the rules of the boss's hooks

Pure, imports only `src/core`. Which hooks apply to one tool call, which tools have a guard for a seat, the line a
command reads on its standard input, what a command's end means, and the lines a member's run leaves. Nothing here
starts a command or reads a file: that is `src/io/hooks.ts`.

```ts
/** Whether a tool is one of Crew's own, by its whole name: `mcp__crew__send`, `…card`, `…work`, `…status`, `…spend` (the tools of `MANAGER_TOOLS` and `MEMBER_TOOLS`). No hook applies to one. Never by how the name begins: a tool of another server that is also called `crew` (`mcp__crew__shell`) is not Crew's. */
export function ownTool(tool: string): boolean
/** Whether a hook's `tool` names the tool that is called: the same name in whatever case, `Bash` for the PowerShell tool too, `*` for every tool. Never one of Crew's own. */
export function hookNames(hook: Pick<Hook, 'tool'>, tool: string): boolean
/** The texts of a tool call that a hook's `match` is looked for in. A shell tool (`Bash`, `PowerShell`): its `command`. A file tool: its path as the tool was given it (`file_path` of Read, Edit, Write; `notebook_path` of NotebookEdit). Any other tool, and a shell or file tool whose input has no such field: every text of its input, at any depth down to 32 (not the names of its fields). */
export function matchTexts(tool: string, input: Record<string, unknown>): string[]
/** One tool call of a seat, before or after it ran. `seat`: `manager`, or a member's name; `''` for a session that has no seat. */
export type HookCall = { seat: string; when: HookWhen; tool: string; input: Record<string, unknown> }
/** Whether a `match` stands in one of a call's texts: without regard to case, a `\` read as a `/` (one file has many spellings, and the comparison only ever finds more, never less). */
export function matches(match: string, texts: readonly string[]): boolean
/** The hooks that apply to one tool call, in the order of their ids (the order they run in). A hook applies when it is for the seat (`isFor`; never a session without a seat), is for this side of the call (`when`), names the tool (`hookNames`), and its `match`, when it has one, stands in one of the call's texts. A call that cannot be searched whole (its input is no object, or it is searched whole and nested deeper than 32) is a call every hook with a `match` applies to. `match` chooses calls; it is no fence. */
export function hooksFor(hooks: readonly Hook[], call: HookCall): Hook[]
/** The tools that have a guard for one seat: every tool but Crew's own (`all`), or the tools named. */
export type Guarded = { all: boolean; tools: string[] }
/** No guard for the seat. A fresh value each time. */
export function noGuards(): Guarded
/** Which tools have a guard for a seat. A session keeps this in memory, so that a call of such a tool is refused when the code that would run the guard breaks. `match` is not looked at: when the hooks cannot be worked out, whether a call matches cannot either. */
export function guardedTools(hooks: readonly Hook[], seat: string): Guarded
/** Whether a tool is among the guarded ones, by the rule of `hookNames`. Never one of Crew's own. */
export function isGuarded(guarded: Guarded, tool: string): boolean
/** The longest text of a tool's input a helper's command is given, in chars. Not run: a guess at what a command that does not read its input can be sent without harm. */
export const MAX_INPUT_TEXT = 8000
/** One tool call as a hook's command is told of it. `error`: for `after` only, whether the tool failed. */
export type HookTold = HookCall & { cwd: string; error?: boolean }
/** The one line of JSON a helper's command reads on its standard input, without a line end: `hook_event_name` (`PreToolUse` | `PostToolUse`), `tool_name`, `tool_input`, `cwd`, after the call `tool_error`, then `seat`; a text of the input longer than `MAX_INPUT_TEXT` is cut to that (never between the two halves of a character), a value deeper than 32 levels is `null`, and then `"cut": true` stands at the end. One line whatever the input holds (U+0085, U+2028 and U+2029 are written as escapes). Never mutates the input. Not run: no real command ever read it. */
export function hookInput(told: HookTold): string
/** The longest line a guard is given, in chars. */
export const MAX_GUARD_INPUT = 4_000_000
/** The line a guard's command reads: the same line with nothing of the input cut, or undefined when the call cannot be shown whole (longer than `MAX_GUARD_INPUT`, or nested deeper than 32). A guard judges the call, so it never reads a part of it: a call that cannot be shown whole is refused (`hookEnd` with `size`). */
export function guardInput(told: HookTold): string | undefined
/** How much of what a command wrote anybody reads, in chars. */
export const MAX_SAID = 500
/** What a hook's command said: of its standard error, or of its standard output when the other shows nothing, the first 4,000 chars made safe (`safeText`) and cut at `MAX_SAID`. A stranger's text: whoever shows it sets every line but the first in from column zero (`hookEnd` does). `''` for nothing. */
export function hookSaid(out: string, err: string): string
/** How a hook's command ended: with a code, or it could not be started (`start`), or it ran longer than its time and was stopped (`time`). `size`: it was not started, because it is a guard and the call cannot be shown to it whole. */
export type HookEnd = { code: number } | 'start' | 'time' | 'size'
/** `does`: `go`, the call goes on (or, after it, nothing more happens); `refuse`, the call is not made and the model reads `text` in its place; `note`, the call goes on and the model reads `text` after its result. `line`: what is left for the boss; `about` says which kind of line it is, `reason` what tells two lines of one hook apart (`exit 3`, `exit ?`, `timed out after 30s`, `could not start`, `input too large`; `refused` for every refusal). */
export type HookVerdict = { does: 'go' } | { does: 'go'; line: string; about: 'failed'; reason: string } | { does: 'refuse'; text: string; line: string; about: 'failed' | 'refused'; reason: string } | { does: 'note'; text: string }
/** What the end of a hook's command means (PROTOCOL 16, the table). The kind of the hook decides, never the seat. A guard only ever answers `go` or `refuse`; a helper never answers `refuse`. 0: `go`. 2: a guard refuses with what the command said (`Refused by the boss's hook 2: <said>`, `Refused by the boss's hook 2.` for nothing) and the line `<seat>: hook 2 refused: <its first line, cut at 120>`; a helper gives a note (`Note from the boss's hook 2: <said>`), or `go` when it said nothing. Anything else: a guard refuses (`The boss's hook 2 failed (<reason>), so this is refused.`), a helper goes on; both with the line `<seat>: hook 2 failed: <reason>`. A code that is no whole number reads `exit ?` and is a failure. */
export function hookEnd(hook: Hook, seat: string, end: HookEnd, out: string, err: string): HookVerdict
/** What becomes of a tool call when the code that handles it broke past every catch of its own: the last resort of the wiring. `ran`: the tool had already run, so its result stands (`on`). Before that, a member's session refuses whatever the tool (`guard`), and any seat refuses a tool the boss has put a guard on (`hooks`). Anything else goes on (`on`). */
export function whenBroken(ran: boolean, member: boolean, guarded: boolean): 'on' | 'guard' | 'hooks'
/** `The boss's hooks could not be checked for this call; nothing was run.`: what the model reads in place of a tool's result when the session cannot work out the boss's hooks. */
export const HOOKS_CLOSED: string
/** How many lines a seat's file keeps: the last ones. */
export const MAX_HOOK_LINES = 50
/** One line a hook left in a member's run: which hook, whether it `failed` or `refused`, the `reason`, and the `line` for the boss as `hookEnd` wrote it. `at`: when. */
export type HookLine = { at: number; hook: number; about: 'failed' | 'refused'; reason: string; line: string }
/** A line of a seat's file with exactly the fields of the type, or undefined for what is none. The file is another session's: `reason` must be one of the shapes `hookEnd` gives, and of the kind `about` says (the office tells once for each hook and reason, so reasons of a file's own making would have the boss told without end); `line` is read as a stranger's, one safe line cut at 240 chars. */
export function hookLineOf(raw: unknown): HookLine | undefined
/** The lines of a seat's file, oldest first. What is no line is left out; a last line that is half written is too. */
export function hookLines(text: string | undefined): HookLine[]
/** A seat's file with one more line, as its writer writes it whole: the last `MAX_HOOK_LINES` lines. */
export function withHookLine(text: string | undefined, line: HookLine): string
/** `hook:<id>:<seat>:<reason>`: the key the office remembers a line by (`HostFile.told`). The id stands first: a hook that is dropped takes its keys with it. */
export function hookToldKey(seat: string, line: Pick<HookLine, 'hook' | 'reason'>): string
/** The id of the hook such a key is of; undefined for a key of something else. */
export function hookOfToldKey(key: string): number | undefined
```

### `src/core/arrival.ts` (PROTOCOL 7 What a new conversation is given, 14) — what a member's new conversation is given

Pure. The two texts the first prompt of a member's new conversation carries: what the conversation before it left
(from the seat's record) and the member's service document. The office makes them for a frame
(`FrameCtx.left`, `.doc`), a member's own session for the context beside the boss's prompt. Nothing here asks a
model, and neither text is ever part of a system prompt, a tool or a launch flag. Not run: no first prompt of a
new conversation was ever read by a real model.

```ts
/** The block about the conversation before: `[crew] left by your last conversation (2026-11-25)` and under it `  task     <task>`, `  last     <last>`, `  changed  3 files · <branch> · <commit>` (the label filled up to nine characters). A line without content is left out (`changed` when `files` is `null`; `1 file`; a branch or commit that is `''` left out); with no line, and for no record, `''`. The day is `localDay(record.at, offsetMin)`; a record without a time has none, and the brackets go. Every text is `safeLine`, cut at 200 characters. */
export function leftText(record: SeatRecord | undefined, offsetMin: number): string
/** `--- your service document`: the office's line the document stands under. */
export const DOC_LINE: string
/** The document as a section: `DOC_LINE`, then the text (`safeLines`; blank lines at its start and white space at its end gone), every line two spaces in. A text longer than `max` characters (`policy.maxAttachChars`) is cut in the middle: the first `max - floor(max / 2)` characters and the last `floor(max / 2)` stay, never half of a two-unit character, and between them stands `--- cut here: <n> characters are left out. The whole document: <path>` (`1 character is left out`) at column zero. `room`: the longest the section itself may be, the two spaces before every line counted; a section that is longer is cut further, in the middle still, until it fits (each round takes at least a tenth off). Left out, there is no such bound (a mail). `''`: no text, a text with nothing left in it, `max` not above 0, or no room for any of it. */
export function docSection(text: string | undefined, max: number, path: string, room?: number): string
/** 90,000: the longest document a member's own window hands over, whatever `policy.maxAttachChars` says. The engine reads one entry of context whole up to 100,000 characters. Not run: no entry of that length was ever put beside a prompt; the 100,000 is the figure of the engine's documentation. */
export const CONTEXT_DOC_CHARS: number
/** 98,000: the longest the document's section may be in a member's own window (`room` of `docSection`): what the engine reads whole, less 2,000 characters for the rest of the block. */
export const CONTEXT_SECTION_CHARS: number
/** The one block of context a member's own window puts beside the first prompt of a new conversation: `left` (from `leftText`), an empty line, `docPart(doc)` (`doc` from `docSection`); one of them alone when the other is `''`; `''` for neither. */
export function arrivalContext(left: string, doc: string): string
```

### `src/core/head.ts` (PROTOCOL 10 The branch a seat stands on) — the branch a seat's folder stands on now, as text

Pure: the text of a working tree's `HEAD` file in, the words for the open row out (the line under a seat's row is
`secondLine` of `src/core/behind.ts`; `branchFigure` and `BRANCH_CHARS`, the figure of the one-line row, are gone).
Reading the file and asking git where it lies is `headsOf` of `src/io/git.ts`. The file is written by whoever can write the git folder, so its text is taken
as a stranger's.

```ts
/** Where a working tree stands: on a branch (`commit` is then `''`), or on no branch (`branch` `''`) with the first 7 characters of its commit. */
export type Head = { branch: string; commit: string }
/** What a `HEAD` file says. `ref: refs/heads/<branch>` (spaces or tabs after the colon, white space at the line's end aside) → that branch. A line of 40 or of 64 lower-case hex digits → no branch, with its first 7 characters. Only the first line counts (ended by `\n`, `\r\n` or a lone `\r`). Undefined, which counts as not known, for everything else: no text, an empty file, a first line longer than 512 characters, a ref outside `refs/heads/`, the name `.invalid` (a repository of the reftable format), and a name that holds white space or that `safeLine` would change (a control character, a character that shows nothing). */
export function parseHead(text: string | undefined): Head | undefined
/** The folder git answers `rev-parse --absolute-git-dir` with: its answer without the one line end, when that is not empty, holds no further line end and no NUL, and is an absolute path (`isAbs`: a drive path with `/` or `\`, a network path, a path from `/`). Kept as git wrote it, a space and all. Undefined for anything else. Not run: Git for Windows writes `C:/Users/b/repo/.git`; that such a path is then read was never watched. */
export function gitDirOf(stdout: string): string | undefined
/** The seats whose folder may be a working tree, each with that folder: first the manager with the office's own, then every member of kind `service` with its `root`, in the team's order. A custom member is not listed. */
export function headFolders(crew: CrewFile, office: string): { seat: string; folder: string }[]
/** The branch as the parts of the line `branch` of a seat's open row: `[<the whole name>]`, cut at its start (`… ` and its end) only where it is longer than `room` (at least 4); `['none', <commit>]` on no branch (`['none']` without a commit); `[]` for null. */
export function branchParts(head: Head | null, room: number): string[]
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
/** What `git status --porcelain -z --branch` says of a working tree, for a seat's record: the branch it stands on (`''` on a commit that is no branch's; in a repository without a commit the branch that is to be), how many entries are listed, what git does not track too (a file a run made is a change), and the first three of their names: below the top of the working tree, with `/`, a folder ending in `/`. The second name of a rename or a copy is no entry of its own. A name is kept as one line whatever it holds (with `-z` git writes it as it is on disk: a line break, an escape sequence), at most 120 chars, of a longer one the end; a name with nothing to show is counted and not named. The first entry is the branch line (`## main`, `## main...origin/main [ahead 1]`, `## HEAD (no branch)`, `## No commits yet on main`). */
export function parseStatus(stdout: string): { branch: string; files: number; names: string[] }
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
/** A line with exactly the fields of the type, or undefined when it has no `n`, time or session. A wrongly typed figure reads as 0. `harness` is kept only when it is a string: absent is not `''`. `arrival` is kept only when it is `true`. */
export function windowLineOf(raw: unknown): WindowLine | undefined
/** The lines of a window file: complete lines only, in order of `n`. */
export function windowLines(text: string | undefined): WindowLine[]
/** A window file with one more line, as its writer writes it whole: the lines the office has booked (`n <= cursor`) are dropped. `n` only grows: the largest of the last `n` plus one, the cursor plus one, and the clock. */
export function withWindowLine(text: string | undefined, cursor: number, turn: Omit<WindowLine, 'n'>, clock: number): { text: string; line: WindowLine }
/** What the lines above the office's cursor cost together. */
export function unbookedUsd(lines: WindowLine[], cursor: number): number
/** What a conversation has read of the boss's instructions by the lines above the office's cursor (PROTOCOL 15): the `harness` of the newest such line of that conversation that names one (`''` = it was told that he took them back). Undefined when none does: then the books say what it holds. */
export function toldInWindow(lines: WindowLine[], cursor: number, sessionId: string): string | undefined
/** Whether a line above the office's cursor says `arrival` for that conversation: its window gave it what a new conversation is given, and the office has not booked that yet (PROTOCOL 14). */
export function arrivedInWindow(lines: WindowLine[], cursor: number, sessionId: string): boolean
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

### `src/core/fetch.ts` (PROTOCOL 10 The fetch) — the office's own fetch, as words

Pure: git's answers in, the command and the lines for the owner out. Running them is `src/io/fetch.ts`. Every text
git, ssh or the repository's config hands in is a stranger's: a name is taken only when it is one plain word (not
empty, at most 512 chars, no white space, no control or invisible character, no `-` in front), and a line that is
shown is one safe line of at most 200 chars. The header of the file says what each word of the fetch command keeps
git from doing; no word is dropped or moved without a real git. It also says what no word can switch off (a helper
program for the remote, a credential helper, the proxy program of a `git://` address, the ssh command), how that is
asked for in front of every fetch and judged by the place each value comes from, and what is not closed.

```ts
/** 60 000: how long a fetch of a regular round may run before the engine stops it. */
export const FETCH_MS: number
/** 600 000: how long a fetch may run that the owner asked for himself (`/crew fetch`). */
export const FETCH_ASKED_MS: number
/** 25 minutes: how long a target on a remote counts as fetched after a fetch of it. */
export const FRESH_MS: number
/** What a base follows. `remote`: a branch of a remote (`upstream` `refs/remotes/origin/main`, `remote` `origin`, `remoteRef` `refs/heads/main`, `short` `origin/main`); the only kind that is fetched. `local`: another local branch. `none`: nothing; also where git names nothing (a remote that is an address, no fetch rule covers it). `missing`: the name is no local branch of the repository. */
export type Follows = { kind: 'remote'; upstream: string; remote: string; remoteRef: string; short: string } | { kind: 'local'; upstream: string; short: string } | { kind: 'none' } | { kind: 'missing' }
/** What a seat is compared with: a ref's full name, its name for the screen, and whether it is the local base itself. */
export type Target = { ref: string; short: string; local: boolean }
/** The words after `git -C <source>` of the one question about a base: `for-each-ref`, the format of five fields set apart by NULs, `refs/heads/<base>`. */
export function followsWords(base: string): string[]
/** The answer to it. Only the line whose first field is exactly `refs/heads/<base>` counts (git also answers for `release/2.5` when asked for `release`); no such line → `missing`. Undefined when the text holds lines and no NUL: nothing is known. An upstream or a short name that is no plain word → `none`. Remote `.` with an upstream under `refs/heads/` → `local`. Any other remote with an upstream under `refs/remotes/`, and a remote and a remote ref (under `refs/`) that are plain words → `remote`. Else `none`. */
export function parseFollows(stdout: string, base: string): Follows | undefined
/** `remote` → the remote-tracking ref, not local. `local` and `none` → `refs/heads/<base>`, short `<base>`, local. `missing` → undefined. */
export function targetOf(base: string, follows: Follows): Target | undefined
/** The fetch of one branch as the whole command, word for word (PROTOCOL 10 The fetch). Among its `-c` words, directly behind `protocol.ext.allow=never`: `core.alternateRefsCommand=`, so that a repository that borrows objects from another one starts no command its config names for that one's refs; and directly behind that, `core.hooksPath=/dev/null`, so that a fetch that moves the ref starts no hook of the repository (`reference-transaction`), from its `hooks` folder or from a folder its config names; and `http.saveCookies=false`, so that the fetch writes no cookies over the file `http.cookieFile` of the repository's config names. No word is about the proxy program of a `git://` address: a word switches nothing off there (git keeps the first value of `core.gitProxy` it reads, and reads the command's last), and `settingsSkip` is what closes it. The command has 31 words, `fetch` at index 21. */
export function fetchArgv(source: string, follows: { remote: string; remoteRef: string; upstream: string }): string[]
/** The variables every fetch runs with: `GIT_TERMINAL_PROMPT=0`, `GIT_ASKPASS` and `SSH_ASKPASS` set and empty, `SSH_ASKPASS_REQUIRE=never`, `GCM_INTERACTIVE=never`, `GIT_NO_LAZY_FETCH=1`, and `GIT_SSH_COMMAND` = `ssh`, then the office's four options `-o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=15 -o ServerAliveCountMax=2`, then `behind` where it is not empty. `ssh` and `behind` are the `command` and the `behind` of `sshOf`: for the owner's own command the whole command and nothing, so his own values of an option win (ssh takes the first); for a plain command of the repository's own config its program and its own options, so the office's four win. */
export function fetchEnv(ssh: string, behind?: string): Record<string, string>
/** `^(core\.sshcommand|core\.gitproxy|ssh\.variant|credential\.(.*\.)?helper|remote\..*\.vcs)$`: the pattern of the one question about git's settings in front of a fetch. */
export const SETTING_KEYS: string
/** The words after `git -C <source>` of that question: `config`, `--show-scope`, `-z`, `--get-regexp`, `SETTING_KEYS`. Every value of the settings through which a fetch starts a program that no word of the fetch command switches off, each with the place it comes from. */
export function settingsWords(): string[]
/** The places git reads a setting from, in the order it reads them. */
export const SCOPES: readonly ['system', 'global', 'local', 'worktree', 'command']
export type Scope = (typeof SCOPES)[number]
/** One value of one setting. `key`: section and name in lower case, what stands between them (a remote's name, a url) as written. `local` and `worktree` are the repository's own config, which a member's copy shares. */
export type Setting = { scope: Scope; key: string; value: string }
/** The answer to `settingsWords()`: records `<scope>` NUL `<key>` LF `<value>` NUL in git's order. Only the first LF ends the key (a CR in front of it is dropped); an empty value is the key, LF and nothing; a key with no value at all is the key alone (value `''`). `''` → no record. A field in a scope's place that is none of the five words, or a scope with nothing behind it, is itself read as a record with the scope `local`, and the next field is looked at anew: a value whose place cannot be told is the repository's own. Undefined when the text is not empty and does not end with a NUL: it is no answer. */
export function parseSettings(stdout: string): Setting[] | undefined
/** Why no fetch is made, as the words behind `not fetched by Crew: `. `its ssh program is not OpenSSH` · `the remote is reached by a helper program` (by its address, `addressSkip`, by its `vcs` setting, or by a proxy program of the repository's own config for a `git://` address) · `the repository's own config names a credential helper` · `the repository's own config names an ssh command Crew does not run by itself`. */
export const NOT_OPENSSH: string
export const STARTS_PROGRAM: string
export const OWN_HELPER: string
export const NOT_PLAIN: string
/** First `STARTS_PROGRAM` when a record's key is exactly `remote.<remote>.vcs` (the name compared as written; any scope, any value: with an empty one git started a program named `git-remote-`). Then `OWN_HELPER` when a record with the key `credential.helper` or `credential.<anything>.helper` has a value that is not empty and the scope `local` or `worktree`. Then `STARTS_PROGRAM` when `address` (the remote's address as `git remote get-url` answers it, trimmed) starts with `git://` and a record with the key `core.gitproxy` has a value that is not empty and the scope `local` or `worktree` (any such value, also `none` and one `for` another host). Else undefined: a helper and a proxy program from `system`, `global` or `command` are the owner's own and stay. */
export function settingsSkip(settings: readonly Setting[], remote: string, address: string): string | undefined
/** `core.sshCommand` and `ssh.variant` among the records, each trimmed; the last value of a key counts, from whatever place, as for git itself. `scope`: the place that last value of the command comes from. */
export function parseSshConfig(settings: readonly Setting[]): { command?: string; scope?: Scope; variant?: string }
/** Whether an ssh command of the repository's own config is a plain one (PROTOCOL 10 The fetch, point 7). Judged as the shell reads it: a blank ends a word; a backslash outside the quotes takes the next character as it is and is refused in front of a blank, a quote or the end, and in a word that holds a `~`; one pair of double quotes may stand around the first word (inside it a blank and `(` `)` too, and a backslash is itself unless a second one follows). Every other character must be an ASCII letter, a digit or one of `_ . / \ : ~ @ % + , = -`. The first word is `ssh` or `ssh.exe` in any letter case, alone, or a path to one of the places a system installs OpenSSH at: `/usr/bin/ssh`, `/bin/ssh`, `/usr/local/bin/ssh`, `/opt/homebrew/bin/ssh`, `/opt/local/bin/ssh` (written exactly so where `drives` is false), and only when `drives` is true, on any drive, `C:/Windows/System32/OpenSSH/ssh.exe`, `C:/Program Files/Git/usr/bin/ssh.exe`, `C:/Program Files/OpenSSH/ssh.exe`, `C:/Program Files (x86)/OpenSSH/ssh.exe` (there without regard to letter case and to the kind of slash, with or without `.exe`, the drive also as `/c/…`). Every other path is refused, and so is one of these below `source` when that is handed in. Behind it only `-4 -6 -a -q -T -x -v -vv -vvv`, `-i <word>`, `-l <word>`, `-p <digits>`, `-o <Key>=<value>` and `-o<Key>=<value>` with a key of the list in PROTOCOL (without regard to letter case; `BatchMode` only with `yes`, `UserKnownHostsFile` only with `/dev/null`; `GlobalKnownHostsFile`, `HostKeyAlias`, `ControlMaster`, `ControlPath`, `ControlPersist`, `IdentityAgent`, `AddKeysToAgent` and `ConnectionAttempts` are not on it); a word and a value are not empty and do not start with `-`. */
export function plainSsh(command: string, drives: boolean, source?: string): boolean
/** The ssh command of a fetch, judged by the place it comes from, as the two parts `fetchEnv` takes. `{ skip: NOT_OPENSSH }` when `env.program` (`GIT_SSH`) is set or `ssh.variant` names another kind than `ssh` or `auto`. Then `env.command` (his `GIT_SSH_COMMAND`), kept as it is (`{ command }`) when the program it names (its first word, quotes off, as a file name without `.exe`, in lower case) is `ssh` and it holds no line end, else `NOT_OPENSSH`. Then `config.command` (`core.sshCommand`, its last value) with `config.scope`: empty → `ssh`; from `system`, `global` or `command` (the owner's own) → kept as it is under the same two conditions as the command of his environment, else `NOT_OPENSSH`; from `local` or `worktree`, and where no scope is handed in (the repository's own) → `NOT_OPENSSH` when its program is not `ssh`, kept when `plainSsh` (with `drives` true where `source`, the repository's folder, is written with a drive or as a network path with backslashes, and with `source` itself, so that no place below the repository counts), else `{ skip: NOT_PLAIN }`. A kept plain command is written anew from its words (a backslash doubled; a word with a blank or a bracket, which only the program can be, in double quotes): the program as `command`, its own options, when it has any, as `behind`. Else `ssh`. */
export function sshOf(env: { command?: string; program?: string }, config: { command?: string; scope?: Scope; variant?: string }, source: string): { command: string; behind?: string } | { skip: string }
/** `STARTS_PROGRAM` for an address that makes git start a program from the path (the address is trimmed first): the form `<name>::<rest>`, also with no name in front of the `::`; and the form `<scheme>://<rest>` whose scheme is not exactly one of `http`, `https`, `ftp`, `ftps`, `ssh`, `git`, `git+ssh`, `ssh+git`, `file` (in lower case only: git started `git-remote-SSH` for `SSH://`). A name or a scheme is a letter or a digit, then letters, digits, `+`, `-`, `.`. Undefined otherwise: a path (`/srv/git/x.git`, `C:\repos\x`, `C:/repos/x`, `../x`) and the form `host:path` (`git@host:org/repo.git`, `[::1]:org/repo`) are fetched. */
export function addressSkip(address: string): string | undefined
/** How a fetch ended. `ok`: it brought something (`moved`, with the commit the ref stands on now) or nothing new. `raced`: it lost against another git at the same moment; no failure, nobody is told. Every other end has the line the owner reads, and `end` is the reason that line is told once for. */
export type FetchEnd = { end: 'ok'; moved: boolean; commit?: string } | { end: 'raced' } | { end: 'failed' | 'asks' | 'time' | 'gone' | 'lock' | 'old' | 'skip'; line: string }
/** The ends as they are written down in `.crew/sync.json`. */
export const FETCH_ENDS: readonly ['ok', 'raced', 'failed', 'asks', 'time', 'gone', 'lock', 'old', 'skip']
export type FetchAbout = { source: string; remote: string; remoteRef: string; timeoutMs: number }
/** `<source>: not fetched by Crew: <reason>`, end `skip`. */
export function skipped(source: string, reason: string): FetchEnd
/** `<source>: fetch failed: <the line that names the cause>`, end `failed`: also for a question in front of the fetch that git did not answer. The cause: git's first `fatal:` or `error:` line, unless that is `Could not read from remote repository.`; then the first line written at all; `git ended with <code>` when nothing was written. Git's line about the empty command the fetch hands it (`error: cannot run : …`, `cannot spawn` as git's source words it on Windows) is left out before the cause is looked for. Shown without the name and password of an address (cut up to the last `@` in front of the host). */
export function failed(source: string, out: { code: number; stdout: string; stderr: string }): FetchEnd
/** `<source>: fetching needs git 2.41 or newer`, end `old`: a git that does not know a switch it was handed (exit code 129). */
export function tooOld(source: string): FetchEnd
/** Reads how the question `settingsWords()` ended. First, an answer the engine cut (`cut`) and one of more than 1,000,000 characters (every answer cut at the engine's 4 MiB is longer, so this holds without the engine's word) → `failed` with `git's answer about its settings is too long to be read whole`, whatever its exit code and whatever is left of it: a setting that starts a program could stand in what is missing. Exit 1 with nothing on stdout → `[]` (nothing is set). Exit 129 → `tooOld`. Exit 0 → `parseSettings`, and where the text is no answer `failed` with `git's answer about its settings could not be read`. Anything else → `failed` with what git wrote on stderr. What git wrote on stdout is never shown: it is the values of settings. */
export function readSettings(source: string, out: { code: number; stdout: string; stderr: string; cut?: true }): Setting[] | FetchEnd
/** Reads how the fetch command ended, first match: stopped at its time → `time` (`60 s` or `10 min` from `timeoutMs`); exit 0 → `ok`, whatever stderr holds (`moved` when stdout holds a line ` <old> <new> <ref>`, also with `+` or `*` in front); exit 129 → `old`; `couldn't find remote ref` → `gone`; `cannot lock ref '…': is at … but expected` → `raced`; `Unable to create '….lock': File exists` → `lock`; `terminal prompts disabled`, `unable to get password from user` or `Permission denied (publickey` → `asks`; else `failed`. The lines: PROTOCOL 10 The fetch. */
export function readFetch(out: ExecEnd, about: FetchAbout): FetchEnd
/** The later of the office's last good fetch and the owner's own; undefined when neither is known. */
export function fetchedAt(crew: number | undefined, his: number | undefined): number | undefined
/** Whether a time lies more than 5 s ahead of the clock: such a time says nothing of when anything was fetched, and is left out before the later of two is taken. */
export function ahead(at: number | undefined, now: number): boolean
/** Whether a fetch at `at` still counts at `now`: not `ahead`, and at most `FRESH_MS` ago. */
export function fresh(at: number | undefined, now: number): boolean
```

### `src/core/refs.ts` (PROTOCOL 10 The number) — the commit a ref stands on, from the files of a git folder, as words

Pure: a file's text in, a name or a commit out. The files are written by whoever can write the git folder, so a
text is a stranger's: its first line only (at most 512 chars), and a name or a commit only when it has exactly the
shape of one.

```ts
/** What a commit was read from, kept beside a number so that a session which only looks can tell with no process whether the number still holds. `head`: the working tree's `HEAD` names the commit itself (`text`). `file`: the ref's own file (`text` its first line; `''` when neither the file nor a `packed-refs` is there). `packed`: the ref is a line of `packed-refs`, which is not read: its size and time. `tables`: the reftable format: the text of `reftable/tables.list` (for a linked working tree, the tree's own behind a line feed). */
export type RefSource = { from: 'head'; text: string } | { from: 'file'; ref: string; text: string } | { from: 'packed'; ref: string; size: number; mtimeMs: number } | { from: 'tables'; text: string }
/** 4096: the longest text of a `tables.list` that is kept. */
export const TABLES_CHARS: number
/** 40 lower-case hex digits, or 64. */
export function isCommit(text: string): boolean
/** The text when it is a ref's full name that is safe as a word of a command and as a path below a git folder: it starts with `refs/`, is at most 512 chars, holds no white space, control or invisible character, `\` or `:`, and no part that is empty, `.` or `..`. Undefined otherwise. */
export function refName(text: string): string | undefined
/** A working tree's `HEAD` with a commit's whole name: `{ ref }` on a branch (a ref under `refs/heads/`), `{ commit }` on none, `{ tables: true }` for `ref: refs/heads/.invalid` (the reftable format). Undefined for everything else. */
export function headOf(text: string | undefined): { ref: string } | { commit: string } | { tables: true } | undefined
/** The commit a ref's own file names: its first line when that is a commit's full name. Undefined for a ref that names another ref. */
export function commitOf(text: string | undefined): string | undefined
/** The first line of a ref's file as a `RefSource` keeps it: one safe line of at most 512 chars. */
export function refText(text: string): string
/** The repository's own git folder, from a working tree's git folder and the text of its file `commondir`: the text joined to `dir` (git writes `../..` for a linked tree), or itself when it is absolute; `dir` when there is no such file or it is no single line. */
export function commonOf(dir: string, text: string | undefined): string
/** A ref's own file below the repository's git folder. */
export function refFile(common: string, ref: string): string
/** Whether two commits were read from the same thing in the same state. */
export function sameSource(a: RefSource | undefined, b: RefSource | undefined): boolean
/** A `RefSource` out of a stranger's JSON value; undefined when it is none. */
export function sourceFrom(value: unknown): RefSource | undefined
```

### `src/core/sync.ts` (PROTOCOL 10 The stored file) — `.crew/sync.json`, as text

Pure: the file's text in, its content out, and back. Reading and writing the file is `src/io/refs.ts`. The file is
the office's alone to write and is still read as a stranger's text.

```ts
/** How the last fetch of a base ended: the reason, when, and the line the owner read (none for `ok` and `raced`). */
export type SyncLast = { end: FetchEnd['end']; at: number; line?: string }
export type SyncBase = { source: string; base: string; follows?: Follows; fetchedAt?: number; last?: SyncLast }
/** One seat. A number (`behind`) is there only together with `target`, `commit` and `from`. `marks`: the copy of the marks the books hold for the member's core (`CoreMarks` of `src/core/coresync.ts`), read with `coreMarksOf`. `core`: what the office's last look at that core found, with the commits and the marks it was asked for (`CoreAnswers`), read with `coreAnswersOf`. `rest`: fields this build does not know, as they were read. */
export type SyncSeat = { target?: { ref: string; short: string; local: boolean; commit: string }; commit?: string; behind?: number; from?: { folder: RefSource; target: RefSource }; shallow?: boolean; marks?: CoreMarks; core?: CoreAnswers; rest?: Record<string, unknown> }
export type SyncFile = { v: 1; fetch: boolean; bases: SyncBase[]; seats: Record<string, SyncSeat>; rest?: Record<string, unknown> }
/** `{ v: 1, fetch: true, bases: [], seats: {} }`. */
export function emptySync(): SyncFile
/** The content out of the text. Undefined when the text is no JSON object. Inside an object, whatever has not its shape is left out; `fetch` is true unless the file says `false`. At most 200 bases (one for each repository and name) and 200 seats; a seat named `__proto__` is not read. Unknown fields of the file and of a seat go into `rest`: at most 16 each, each at most 4096 chars as JSON. */
export function parseSync(text: string | undefined): SyncFile | undefined
/** The file's text: one JSON object and a line feed, the same text for the same content (bases by repository and name, seats by name, every field in one fixed order; `rest` first). Always `"v": 1`. */
export function syncText(file: SyncFile): string
/** The base's row, by the repository's folder and the base's name as they are written. */
export function syncBase(file: SyncFile, source: string, base: string): SyncBase | undefined
/** The marks in one fixed order of fields (`synced`, `seen`, `unnamed` by commit, `cut`, `hired`), as the file and a comparison of two sets write them. */
export function marksOut(marks: CoreMarks): CoreMarks
```

A seat's fields are written in the order `target`, `commit`, `behind`, `from`, `shallow`, `marks`, `core`, behind
what `rest` carries. A seat with a copy and no base has an entry with its `marks` alone.

### `src/core/behind.ts` (PROTOCOL 10 How far a seat is behind) — a seat's row, its second line and two commands, as words

Pure: facts in, words out.

```ts
/** 10 minutes: how long after a round of fetches ended the next one starts. */
export const ROUND_MS: number
/** What one look knows of a seat with a base; nothing in it depends on the clock. `follows`: as the office last asked git (absent = not asked yet). `count`: for the two commits this look read (absent = no number). `crewAt`: the office's last good fetch of the base. `hisAt`: the time of the owner's `FETCH_HEAD`. `last`: how the office's last fetch ended, and when. */
export type BehindFacts = { base: string; follows?: Follows; count?: number; shallow: boolean; crewAt?: number; hisAt?: number; last?: { end: FetchEnd['end']; at: number }; commits?: { folder: string; target: string; base?: string }; core?: CoreAnswers; hisBranch?: string }
// For a sync of the seat's core (`src/core/coresync.ts`). `commits`: the commits this look read, by their full names: the seat's folder, the target, and the owner's local base where the target is a branch of a remote. `core`: what the last look at the seat's core found, only while it is of these very commits. `hisBranch`: the branch the owner's own folder stands on, as its `HEAD` file says; absent when that was not read.
export type BehindSeat = { seat: string; folder: string; source: string; base: string }
/** The seats that are compared with something: a member of kind `service` with `source`, `worktree` and a base that is not `''`; `folder` is its `root`. */
export function behindSeats(crew: CrewFile): BehindSeat[]
/** Whole calendar days between two moments on the machine's own clock (0 = the same day, never below 0). `offsetMin`: minutes east of UTC, for a caller that knows better. */
export function daysAgo(ts: number, now: number, offsetMin?: number): number
/** `SeatRow.behind` at `now`. `follows` absent → null. `missing` → state `missing`. A local target → `number` or `wait`, no times. Else, first match: the office's last fetch ended `gone` → `gone`; the later of `crewAt` and `hisAt` (one that lies ahead of the clock left out) is not `fresh` → `stale`; else `number` or `wait`. `fetched` is that later time; `failed` is `last.at` when `last.end` is `failed`, `asks`, `time`, `lock` or `old` and later than `fetched` (or none is known). */
export function behindRow(facts: BehindFacts, now: number, offsetMin?: number): SeatRow['behind']
/** The branch as the second line writes it: `…/<rest>` for a branch under `crew/<seat>/`, any other name whole, `no branch` on none, `''` for null. */
export function branchShort(seat: string, head: SeatRow['head']): string
/** The number part: `3 behind`, `up to date`, each with ` · local` for a local target; `not fetched` (`stale`); `gone on <remote>`; `''` for null, `wait` and `missing`. */
export function behindWord(behind: SeatRow['behind']): string
/** The second line in `room` cells, as the two texts the pane draws side by side: `lead` (the branch, the number part, and the ` · ` in front of the sign) and `sign`, the sign of the seat's core (`SeatRow.core.sign`: `core behind`, `core ?`, `sync ordered`, `syncing`, or `''`); `warn` says that the sign stands in the warning colour, and is false without a sign. Together they read `<branch> · <number part> · <sign>` and are never wider than `room`. Too wide: the name is cut at its start (`… ` and its end), down to 8 of its chars beside the mark; then the number part leaves and the name gets back what fits beside the sign; then the sign leaves and the name gets `room`. A name of fewer than 10 chars is never cut for another part. No branch: the number part and the sign, then the sign alone, then nothing. A row without the key `core` reads as one without a sign. */
export function secondParts(row: Pick<SeatRow, 'name' | 'head' | 'behind'> & { core?: SeatRow['core'] }, room: number): { lead: string; sign: string; warn: boolean }
/** The same line as one text: `lead + sign`. `''` when nothing is known. */
export function secondLine(row: Pick<SeatRow, 'name' | 'head' | 'behind'> & { core?: SeatRow['core'] }, room: number): string
/** The parts of the open row's line `branch` behind the name (PROTOCOL 10 has every text). `clock` writes a time of today. */
export function comparedParts(behind: SeatRow['behind'], clock: (ts: number) => string): string[]
/** `fetching is off` · `fetching is on` · `usage: /crew fetch [on|off]` · `nothing to fetch`. */
export const FETCH_OFF: string
export const FETCH_ON: string
export const FETCH_USAGE: string
export const FETCH_NOTHING: string
/** `fetching 3 repositories`, `fetching 1 repository`, `FETCH_NOTHING` for 0. */
export function fetchingText(repositories: number): string
/** `base is set by itself: /crew set <name> base=<branch>`. */
export const BASE_ALONE: string
/** The words of `/crew set <name> …` when they set the base: `base=<b>`, `base <b>`, `--base=<b>`. Undefined when no word names `base`; `{ error: BASE_ALONE }` when the base is named with another setting or is not the first word. */
export function baseWords(words: string[]): { base: string } | { error: string } | undefined
/** `"<name>" cannot be a base` for an empty name, one with white space, a control character, a `-` in front or one of `; & | < > ( ) $ ` ' " \ ! * ? [ ] { } ~ ^ : #`; `crew/… is a member's own branch` for a name under `crew/`; else undefined. */
export function baseRefusal(name: string): string | undefined
/** `<name> has no copy`. */
export function noCopy(name: string): string
/** `no branch <base> in <folder>`, or with a remote `no local branch <base> in <folder> (git branch <base> <remote>/<base> makes it)`. */
export function noBranch(base: string, folder: string, remote?: string): string
/** `git did not answer in <folder>: the base stays as it is`. */
export function noAnswer(folder: string): string
/** `<name>: base <base> · from its next wake`, with ` · its next prompt is billed anew` when `anew`, and ` (~<price>)` behind that when a price is given. */
export function baseAnswer(name: string, base: string, anew: boolean, price: string | undefined): string
/** `['remote']`: the words after `git -C <source>` that list the remotes. */
export const REMOTES_WORDS: string[]
/** The names `git remote` lists, each one plain word of at most 256 chars, sorted. */
export function parseRemotes(stdout: string): string[]
/** `for-each-ref`, `--format=%(refname)`, and `refs/remotes/<remote>/<base>` for each remote. */
export function onRemotesWords(remotes: string[], base: string): string[]
/** The first remote by name whose line is exactly `refs/remotes/<remote>/<base>`. */
export function remoteWith(stdout: string, remotes: string[], base: string): string | undefined
```

### `src/core/asks.ts` (PROTOCOL 10 Pane) — the questions the pane asks

```ts
/** The engine's tool behind `$.ui.ask`: `AskUserQuestion`. */
export const ASK_TOOL: string
/** A question and its two labels. Only `yes` goes on. */
export type Ask = { question: string; yes: string; no: string }
/** `Compact <seat>? Its chat history is replaced by a summary.` · `Compact` · `Cancel` */
export function compactAsk(seat: string): Ask
/** `Clear <seat>? It forgets its chat history. Its notes, its card and its open orders stay.` · `Clear` · `Cancel` */
export function clearAsk(seat: string): Ask
/** The question of the button `sync` as a seat's row carries it (`SeatRow.core.ask`, written by `coreRow` of `src/core/coresync.ts`): the question, and the text of each answer. `now` is null where no run of the member can start now; the question then ends with the reason. */
export type SyncAsk = { question: string; now: string | null; later: string; no: string }
/** The answers in the order they are offered: `now` (left out when null), `later`, `no`. Two or three labels. */
export function syncLabels(ask: SyncAsk): string[]
/** What an answer orders: `now` only for the very label that was offered (a typed `now` beside `now · from ~$3.68` is none), `later` for the label of `later`, undefined for `no`, a text of his own and everything else. */
export function syncPicked(ask: SyncAsk, answer: string): 'now' | 'later' | undefined
/** A question the mod raised itself: the tool is `AskUserQuestion` and `origin.plugin` (set by the engine alone) is this plugin. The guard lets it pass. */
export function ownAsk(tool: string, origin: { plugin: string }): boolean
/** The ask rejected because the boss closed its dialog (the rejection's text holds `dismissed`): a cancel, with nothing to tell him. */
export function dismissed(error: unknown): boolean
/** Why an ask that rejected for any other reason could not be answered, on one line of at most 120 chars, without the engine's own lead-in. */
export function askFailure(error: unknown): string
```

### `src/core/coresync.ts` (PROTOCOL 10 A sync of a member's core) — a member's core and a sync of it, as decisions and words

Pure: nothing here reads a file or starts a process. The core is the member's service document; a sync of its core
is the run in which the member merges what its work is cut from and corrects that document. (The word `sync` alone
names the notice about changed cards elsewhere in the code, so the names here say `core`.) The one place that
starts git for these questions is `src/io/coresync.ts`; the office applies what a look found.

```ts
/** 8: how many `seen` commits are kept. 24 hours: a mark git has not named for this long leaves the books. */
export const SEEN_MOST: number
export const UNNAMED_MS: number
/** What a member's core was checked against. `synced`: one commit of the target. `seen`: commits of the member's own folder, oldest first, at most `SEEN_MOST`. `unnamed`: marks git did not name at the last look, each with the time it first did not. `cut`: left by a change of the base: the branch the folder stood on then and the base the member had; while the folder still stands there no sync is offered. `hired`: left by a hire: the onboarding is not reported done, so there is no service document to judge. No `synced` and no `seen`: never checked. */
export type CoreMarks = { synced?: string; seen: string[]; unnamed?: Record<string, number>; cut?: { branch: string; base: string }; hired?: true }
/** Every mark once, `synced` first · the marks as one word (two sets are the same exactly when their words are). */
export function marksList(marks: CoreMarks | undefined): string[]
export function marksKey(marks: CoreMarks | undefined): string
/** `{ seen: [] }`, with `cut` as a change of the base leaves it · `{ seen: [], hired: true }` · the record after an onboarding that was reported done: `hired` goes, and the folder's commit joins `seen` where git named one. */
export function noMarks(cut?: { branch: string; base: string }): CoreMarks
export function hiredMarks(): CoreMarks
export function onboardedMarks(marks: CoreMarks | undefined, commit: string | undefined): CoreMarks
/** The folder's commit joins `seen` (newest last). One that is `synced` or listed changes nothing. A ninth pushes one out: one git did not name first, else the oldest. */
export function joinSeen(marks: CoreMarks, commit: string): CoreMarks
/** `synced` becomes `commit`; a `seen` commit equal to it leaves, and so does `gone`. The caller has made sure that it may: `commit` holds the old one, there was none, or the target no longer holds the old one. */
export function moveSynced(marks: CoreMarks, commit: string, gone?: string): CoreMarks
/** Step 1 taken into the marks: a mark git named is no longer noted as unnamed; one it did not name is noted with `now` and leaves after `UNNAMED_MS`. `known`: the marks to ask the other questions with. */
export function namedMarks(marks: CoreMarks, named: string[], now: number): { marks: CoreMarks; known: string[] }
/** Step 5 taken into the marks: of the `seen` commits that were asked about, those git names as independent stay; `synced` stays whatever git names. */
export function keepIndependent(marks: CoreMarks, asked: string[], independent: string[]): CoreMarks
/** The marks as the books or `.crew/sync.json` hold them, read as a stranger's text: only full commit names, `seen` at most 8, `cut` only with two one-line names, `hired` only with no mark. Undefined for what is no object. */
export function coreMarksOf(value: unknown): CoreMarks | undefined

/** A sync the owner ordered and that is not over. `ordered`: nothing was sent; `how` is `now` (the office starts a run for it) or `mail` (it rides the next mail). `sent`: a run of the member is in flight or waits to be settled; `commit` is the target's commit the text names, `branch` the branch the folder stood on then, `target` the target's name as the text writes it. `ended`: that run ended with a result and git has yet to say whether the member's branch holds the commit; `said` is the last line the run wrote. `at`: when it was ordered. */
export type CoreSync = { state: 'ordered' | 'sent' | 'ended'; how: 'now' | 'mail'; at: number; commit?: string; branch?: string; target?: string; said?: string }
export function orderedSync(how: 'now' | 'mail', at: number): CoreSync
export function sentSync(order: CoreSync, with_: { commit: string; branch: string; target: string }): CoreSync
/** `sent` becomes `ordered` again: the next mail gets the text anew. `spent`: the run that carried the text may have been paid for (its model answered and it ended without a result, or nobody knows how it ended); the order then rides the next mail whatever `how` was, since one yes to `now` buys one run. */
export function againSync(sync: CoreSync, spent?: boolean): CoreSync
/** `sent` becomes `ended`. `said`: the last line of the run's final text that is not empty, at most 120 chars; `''` where that text is one of the mod's own (`ownWords`). */
export function endedSync(sync: CoreSync, said: string): CoreSync
/** The record as the books hold it, read as a stranger's text. A `sent` or `ended` record that names no commit, branch or target is an order again. `how` is `now` only where the books say that very word: anything else is `mail`, so a record that cannot be read starts no run. */
export function coreSyncOf(value: unknown): CoreSync | undefined

/** An answer of git, or undefined when the command did not start · asks git in a folder, never rejects. */
export type GitEnd = Pick<ExecEnd, 'code' | 'stdout' | 'stderr'> & { failed?: ExecEnd['failed'] }
export type AskGit = (folder: string, words: string[]) => Promise<GitEnd | undefined>
/** The words behind `git -C <folder>` of each question. Every commit in them is a full name read from a file or from git before. */
export function knownWords(marks: string[]): string[]                                      // rev-list --no-walk --ignore-missing <marks…>
export function partOf(owns: string): string                                               // `:/`, or `:(top,literal)<path>`
export function countWords(tips: string[], not: string[], owns: string, full?: boolean): string[]  // rev-list --count --no-merges [--full-history] <tips…> --not <not…> -- <part>
export function treeWords(commit: string, owns: string): string[]                          // rev-parse <commit>:<path>, or <commit>^{tree}
export function heldWords(folder: string, marks: string[]): string[]                       // rev-list --count <folder> --not <marks…> --
export function independentWords(marks: string[]): string[]                                // merge-base --independent <marks…>
export function forkWords(a: string, b: string): string[]                                  // merge-base <a> <b>
export function pairWords(base: string, target: string): string[]                          // rev-list --left-right --count <base>...<target>
export function holdsWords(commit: string, tip: string): string[]                          // merge-base --is-ancestor <commit> <tip>
export function branchWords(branch: string): string[]                                      // rev-parse --verify --quiet refs/heads/<branch>
export const HEAD_WORDS: string[]                                                          // rev-parse HEAD
/** What an answer says. Each counts only when the command ran to its end with exit code 0: the commits it lists (every line a full name), its one number of 1 to 9 digits, the one object it names, the two numbers of `--left-right --count`. */
export function commitsOf(end: GitEnd | undefined): string[] | undefined
export function numberOf(end: GitEnd | undefined): number | undefined
export function objectOf(end: GitEnd | undefined): string | undefined
export function pairOf(end: GitEnd | undefined): [number, number] | undefined
/** The answer of a question that answers by its exit code: `yes` (0), `no` (1), `unknown` (128 with git's words for a name it does not know). Undefined for every other end. */
export function yesNoOf(end: GitEnd | undefined): 'yes' | 'no' | 'unknown' | undefined

/** What a look is asked for: the owner's repository, the folder the member owns in it (`''` = all of it), the commits of the target, of the member's folder and of the local base (where known), whether the base follows a branch of a remote, the marks, whether the member is busy (a run in progress, a sync sent or ended: the folder's commit is then not tested), and the branch's own number where there is one. */
export type CoreLookInput = { source: string; owns: string; target: string; folder: string; base?: string; remote: boolean; marks: CoreMarks; busy: boolean; behind?: number; now: number }
/** What a look found, with the commits and the marks (`marksKey`) it was asked for. `count`: commits of the target in the member's part since the core was last checked; absent with `none` (git names no mark) and absent without it when git did not answer. `file`: where the count is 0 and the branch is behind, whether a merge would change a file (false where the target's whole tree is that of the commit the two parted at, and where it is the folder's own). `pair`: where the base follows a branch of a remote, what only the local base has and what only the target has. `failed`: a question the look needs got no answer (`time`: git did not come back; `code`: an error of its own). `unnamed`: a mark is there that git did not name. */
export type CoreAnswers = { target: string; folder: string; base?: string; marks: string; busy?: true; at: number; count?: number; none?: true; file?: boolean; pair?: [number, number]; failed?: 'time' | 'code'; unnamed?: true }
/** The answers as `.crew/sync.json` holds them, read as a stranger's text. */
export function coreAnswersOf(value: unknown): CoreAnswers | undefined
/** Whether kept answers are those of this look's commits, marks and `busy`: such a look asks nothing again. */
export function sameLook(kept: CoreAnswers | undefined, input: Pick<CoreLookInput, 'target' | 'folder' | 'base' | 'marks' | 'busy'>): boolean
/** One look, in the order of its seven steps (PROTOCOL 10 The look at a core); `ask` plays git. Changes nothing: the marks as the look would leave them and its answers are handed back. Never asks about a mark git did not name. */
export function coreLook(input: CoreLookInput, ask: AskGit): Promise<{ marks: CoreMarks; answers: CoreAnswers }>

/** Why no run can be started for a member now. */
export type CoreStop = 'paused' | 'limit' | 'hold' | 'window' | 'terminal'
/** Everything a decision about one member's core is made from: the roster, the books, and what the last look read. `answers` is there only while it is of the commits and marks that are there now, and its `pair` only for the local base's commit of now. */
export type CoreCase = { name: string; kind: Member['kind']; copy: boolean; base: string; doc: string; onboarded: boolean; head: { branch: string; commit: string } | null; own: boolean; behind: SeatRow['behind']; branchBehind?: number; commit?: string; answers?: CoreAnswers; marks?: CoreMarks; sync?: CoreSync; working: boolean; stop?: CoreStop; stopLine?: string; usd: number | null; hisBranch?: string; source: string }
export function coreCase(input: PlanInput, member: Member, nextUsd?: number | null): CoreCase
/** The onboarding was reported: no onboarding order waits for the member's report, and the member has run or its conversation has started. */
export function onboardedOf(host: Pick<HostFile, 'onboardPending' | 'seats'>, member: Member): boolean
/** What a sync can be sent with now, or undefined: the core is judged, the target's commit is known and not gone on its remote, the folder stands on a branch of the member's own, and no change of the base holds the sync back. */
export function coreSendable(c: CoreCase): { commit: string; branch: string; target: string } | undefined
/** The one clause that starts a run with no mail: a sync is `ordered` with `how: 'now'` and `coreSendable`. Whether the seat can run at all is the plan's own test. */
export function coreNow(input: PlanInput, seat: string): boolean
export type CoreState = 'behind' | 'current' | 'unchecked' | 'ordered' | 'syncing' | 'unknown'
/** The state, or null (no line, no sign, no button): no core that is judged (a service in a copy with a base that is a branch here, whose onboarding is reported), marks that are not in the books yet, or answers that are not there yet. An open sync comes first, then the marks, then the count. */
export function coreState(c: CoreCase): CoreState | null
/** `SeatRow.core`: the state with its number and target, the sign, whether it warns, the line of the open row, the button that is offered (`sync` exactly where `coreRefusal(c, 'mail')` is undefined and no sync is open; `no sync` while one is ordered), and the question (`now` null where `c.stop` is set). */
export function coreRow(c: CoreCase): SeatRow['core']
/** `SeatRow.coreBase`: where the core is judged, the target is on a remote and the pair is not `[0, 0]`. `pull`: the owner's folder where the local base is behind and `hisBranch` is the base. */
export function coreBaseRow(c: CoreCase): SeatRow['coreBase']
/** `with its next mail` · `no` · `now`, or `now · from ~$3.68` with a price. */
export const SYNC_LATER: string
export const SYNC_NO: string
export function nowAnswer(usdNext: number | null): string
/** The question of the button `sync` (PROTOCOL 10 has both forms, the note about the fetch, and the reason behind it where no run can start). */
export function syncQuestion(c: CoreCase): string
/** `usage: /crew sync <name> [later|done|off]`. */
export const SYNC_USAGE: string
/** Why `/crew sync <name>` (`now`) or `/crew sync <name> later` (`mail`) is refused, word for word, or undefined · the same for `done`. */
export function coreRefusal(c: CoreCase, how: 'now' | 'mail'): string | undefined
export function doneRefusal(c: CoreCase): string | undefined
/** The answers of the commands: `<name>: sync ordered[ · from ~$3.68]`, `<name>: syncs when its run ends`, `<name>: sync ordered for its next mail` · what `off` answers and whether the record goes · `<name>: core checked against <target> (<7 chars>), on your word` · `<name>: its branch lacks <target> (<7 chars>)` · `<name>: git does not answer about its core` · `<name>: sync not done: its branch lacks <target> (<7 chars>)[ · it said: <line>]`. */
export function orderedAnswer(c: CoreCase, how: 'now' | 'mail'): string
export function offAnswer(name: string, sync: CoreSync | undefined): { text: string; goes: boolean }
export function doneAnswer(name: string, target: string, commit: string): string
export function lacksAnswer(name: string, target: string, commit: string): string
export function noAnswerLine(name: string): string
export function notDoneLine(name: string, sync: CoreSync): string
export function shortCommit(commit: string): string

/** The commit a mail names as "last checked against": `synced`, without it the newest `seen`. */
export function lastChecked(marks: CoreMarks | undefined): string | undefined
/** The office's own part of a mail that carries a sync, every line at column zero. `first`: the member merges into the branch it is on. `branch`: the mail brings an order whose branch is still to be made and will hold the commit. */
export function syncMailText(kind: 'first' | 'branch', input: { target: string; commit: string; doc: string; marks: CoreMarks | undefined }): string
/** The orders whose branch the office names by itself: kind `order`, with a work id that is not the onboarding's · `crew/<name>/<work>`. */
export function branchOrders(batch: Envelope[]): Envelope[]
export function orderBranch(name: string, work: string): string
/** The line that follows an order whose branch does not exist yet, where the target has commits the local base lacks (`pair[1] >= 1`); undefined otherwise. */
export function branchLine(input: { branch: string; base: string; commit: string; pair: [number, number] }): string | undefined
/** What the office writes into one mail, from git's answers. `there`: for each order of `branchOrders`, by its id, whether its branch exists (undefined = git did not say). `after`: the line behind each order. `text`: the sync's part, or undefined where it cannot be written (no record that is `sent`, a branch git did not answer for, or an order's branch of which the office cannot say that it will hold the commit). */
export function coreMail(input: { name: string; base: string; doc: string; orders: Envelope[]; there: Record<string, boolean | undefined>; local: boolean; gone: boolean; target?: string; pair?: [number, number]; sync?: CoreSync; marks: CoreMarks | undefined }): { after: Record<string, string>; text?: string }
```

Not run: no sync was ever read by a real model, and nothing here was run on Windows. What git answers to each
question was recorded from git 2.50.1 on macOS in a folder outside the project, and `coreLook` was run there
against that git (the member's work merged by a merge commit, by a fast-forward, as a squash and as a rebase, a
target that was pushed over, marks that were pruned). The office that applies a look never met a real git.

---

## io

### `src/io/sys.ts`

```ts
import type { EngineInterface } from 'claude-code'
/** The only file that touches `$.fs`, `$.process`, `$.store`, `$.model`, `$.clock`, `$.env`. Reads home once (`USERPROFILE`, else `HOME`). `real` = `$.fs.stat(path, { resolve: true })` → `{ path: realPath ?? path, kind }`, undefined when missing. `storeKeys` = `$.store.keys()`. `sshEnv` = two `$.env.get` calls, `GIT_SSH_COMMAND` and `GIT_SSH`, each name spelled out at the call (one that cannot be read counts as unset). `exec` = `$.process.run(argv, { cwd?, timeoutMs?, stdin?, env? })` (`env` is handed on as a copy; not run: that a variable set to the empty text reaches a child as set and empty was never watched through the engine, and on Windows it may count as unset) (a time limit is cut to the engine's ten minutes; without one the engine's own 30 s hold); it never rejects. `$.process.run` rejects both for a command that cannot start and for one still running at its limit, and nothing in the rejection is declared to tell the two apart, so the clock does: `$.clock.now()` is read before the call and after a rejection, and a rejection at least the limit less 50 ms after the start answers `failed: 'time'`, an earlier one (and one where the clock cannot be asked) `failed: 'start'`. So every `exec` of the mod, git's too, reads the clock once more. An answer of which the engine handed on only the first part of standard output (it keeps 4 MiB of a stream) answers `cut: true`; what standard error lost is not marked. Not run: no real command was ever left to run into its limit, how early the engine's timer fires was never measured, and no real command ever wrote more than the engine keeps. */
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
  /** Every command that was run to its end (`exec`), in order, with what it was started with (its `stdin` too). A test of "off means off" reads here that nothing was started. */
  execs: { argv: string[]; opts: ExecOpts }[]
  /** How a command answers. Default: it cannot start (code -1). A handler that throws is the same. An answer with code -1 that does not say how it failed is a command that could not start (`failed: 'start'`); `failed: 'time'` is one that ran longer than its time. */
  onExec: (handler: (argv: string[], opts?: ExecOpts) => ExecEnd) => void
  onClassify: (handler: (text: string, labels: string[]) => string | undefined) => void
  /** What a read answers, given the path and the stored text: a file caught half-written, or one that cannot be read. */
  onRead: (handler: (path: string, stored: string | undefined) => string | undefined) => void
  /** Make the next `count` reads of `path` answer `text` instead of the stored file (half-written file tests). */
  failRead: (path: string, text: string, count: number) => void
  logs: string[]
  /** What `sshEnv` answers: the two variables of the environment that name git's ssh program. Default: neither is set. */
  ssh: { command?: string; program?: string }
}
export function fakeSys(init?: { files?: Record<string, string>; now?: number; home?: string }): FakeSys
```
`real` answers the path itself for an existing file or folder, follows `links`, and answers a link that leads nowhere
as it was spelled with kind `other`. `sleep` resolves at once and adds `ms` to `clock.now`: time never passes by itself.
The store hands back JSON copies. A child that cannot start answers code -1 with the reason on stderr, like `exec`.
`execs` records each command's `env` too, as a copy made when the command was started, and the handler of `onExec`
gets a copy of its own.
Beside it: `tests/helpers/world.ts` (a pure world for scheduler tests: the office's state and the way the office
applies `plan`'s actions, with no files, processes or timers; it is a second copy of how the office applies a plan and
settles a run, and is changed together with `src/host/host.ts`), `tests/helpers/sim.ts` (a whole crew on one fake
machine, the real office and member side, each child played the way `claude -p` behaves), `tests/helpers/kit.ts`
(the engine beneath the plugin, for the tests of the wiring), `tests/helpers/fakegit.ts` (`fakeGit(fake)`: `git` on
the fake machine for every test that goes through a real hire — the commands `src/io/git.ts` runs, answered from
repos a test declares, with answers recorded from git 2.50.1, and the programs that copy a file for `/crew bring`;
`status --branch` on a branch and `log -1 --format=%h` are recorded, the branch line of a detached commit and of a
repository without a commit are written as git's source writes them, not recorded; `rev-parse --absolute-git-dir`
is recorded too: `<top>/.git` for a main working tree, also asked below its top, `<top>/.git/worktrees/<name>` for
a linked one, exit 128 outside a repository, and the name of a linked tree's git folder as git hands it out, the
last part of the tree's path with the first free number behind it where that is taken (`repo`, `repo1`, `repo2`),
a freed name going to the next tree that is made; a drive path is answered with `/`, which is played, not recorded.
The fake writes no `HEAD` file by itself: a test that wants a branch read puts the file on the fake disk.
For the office's fetch a `FakeRepo` has eight more fields, all empty unless a test fills them, so a repository a test
declares has no remote and its branches follow nothing: `remotes` (name → address), `upstreams` (branch → the remote's
name, `.` for a local one, and the ref there), `config` (the settings of the repository's own config file, scope
`local`, by their key: section and name in lower case, a remote's name or a url between them as written), `scoped`
(every other value git reads, each with its place: `system`, `global`, `worktree`, `command`, or one more `local`
value; `value: null` is a key written with no value), `refs` (packed refs with their commits), `tips` (what each
remote holds), `behind` (the answer of a count, by `<a>..<b>`), `started` (every program a fetch would have started
because the repository names it; the fake starts none and writes each one down).
The fake reads the `-c` words of a command, the last word for a key before the repository's `config`. In a repository
that borrows objects from another one (a file `.git/objects/info/alternates` on the fake disk) a fetch does what was
recorded: with `core.alternaterefscommand` named and not switched off by the command, that command is noted in
`started`, twice where the ref moved and once where nothing is new; with the empty value the fetch that moved the ref
writes `error: cannot run : No such file or directory` twice to stderr and ends with exit 0, and one that found
nothing new writes nothing. A fetch that moves the ref also does what was recorded for the repository's hooks: a
file `reference-transaction` on the fake disk, in `.git/hooks` or in the folder `core.hookspath` names (a word of
the command before the repository's `config`), is noted in `started` twice, with `prepared` and with `committed`;
with `-c core.hooksPath=/dev/null` nothing is noted. The commands, recorded from git 2.50.1 on 2026-12-04 in a folder outside the project with
a bare repository on the same disk as the only remote: `for-each-ref` with the format of five fields (a line for the
branch asked for and for every branch below that name; nothing and exit 0 for a name that is no branch); `remote
get-url` (exit 2 and `error: No such remote`); `config --get-regexp` (exit 1 and nothing for no match); `config
--show-scope -z --get-regexp` (a record `<scope>` NUL `<key>` LF `<value>` NUL for each value, by place in git's
order and a `local` value of `scoped` behind those of `config`; a key with no value has no LF; exit 1 and nothing
for no match); the fetch of
one branch (nothing when nothing moved, ` <old> <new> <ref>` for a move, `*` and forty zeros for a new ref, the ref's
own file written, `fatal: couldn't find remote ref` and exit 128, two `fatal:` lines for a remote that is no
repository); `rev-parse <ref>…` (a commit for each ref; at the first it does not know, the word itself, `fatal:
ambiguous argument` and exit 128; `--symbolic-full-name HEAD`); `rev-list --count <a>..<b> --`; `git remote` (the
names, sorted); `for-each-ref --format=%(refname) <ref>…` (each ref that is there or lies below a word). The fake
counts nothing itself, and it cannot tell a forced update, a fetch that lost against another git, one that met a lock
file or one that would have asked: a test scripts those answers)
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
`staleTask`, `triage`, `diskFull`, `cache`, …). A script's `run.compacts()` lets the engine compact the conversation
in the middle of the run: the stream shows the boundary and the run goes on from the summary (the boundary's fields
are those of the recorded `/compact` run; one the engine made by itself was never recorded, and its `trigger` word
is the simulator's own). `cache` is `'5m'`, `'1h'` or undefined: how long the cache entries
live that a run's own conversation writes, as its result's usage then splits them (undefined: the result names no
split). The `'5m'` form is the recorded result with its figure moved to the other field: no such account was
recorded. A wait of five seconds or more that the office asks for is a timer here: it
rings when the clock has passed its time. `tests/office-cold.test.ts` and `tests/office-timer.test.ts` hold what the
review of the cold-start hold tried; the second runs the office on its own timer with a clock the test moves.
Time: `tick(ms)` moves the clock and lets the office look once; `pass(ms)` does it the way the timer would, every 5 s.
`forget(seat)` loses a conversation's transcript; `talked(sessionId)` makes a conversation exist that no run made
(the boss had a turn in the member's window: a test that only writes a window's line has made none, and the run
after it would be refused with "no conversation").
`boss(turn)` is a prompt of the boss that goes to the manager's model; `settle()` waits until nothing moves and checks
that the office says the same; `restart()` and `another(nonce)` are a new session and a second terminal on the folder.

### `tests/helpers/kit.ts` — the engine beneath the wiring (for `tests/register.test.tsx`)

`claude plugin test` loads the plugin and hands a test an `on` whose hooks sit beneath it: they stand for the engine.
`machine(on, init)` is those hooks on one `FakeSys`: disk, store, environment, clock and processes in memory, the
session record (`session.id`, `session.turns`), and a record of everything the plugin asked the engine for (`prompts`,
`tools`, `commands`, `lines`, `toasts`, `status`, `asked`). What a test wants the engine to do differently is a field
of the machine (`entering`, `diskFull`, `places`, `live`, `hangs`: a command that does not come back and is ended at
its own time limit; `answers(argv, opts)`: how a command that is neither git nor `claude` ends, which is how a test
plays a hook of the boss's: its exit code and what it wrote, `failed: 'time'` for one still running at its limit
(the call then waits out the limit on the test's clock and rejects, as the engine does), undefined for a command
that cannot start; `process.run` passes `stdin`, `timeoutMs` and `env` on, and what each command was started with is in
`sys.execs`; `beneath(call)`: how a tool call that reached the engine ends when it does not simply run: refused
beneath the plugin, `{ deny }`, or run with an error of the tool's, `{ result, isError: true }`), never a second
hook: a hook registered twice fails the load. No test starts a real process.
The model is a script too: `steps` is what it asks for at each `turn.step` that reaches it (a list of tool calls per
step; none left = it answers `ok` and ends), and `requests` counts the steps that reached it.

### `src/io/office.ts` — all reads and writes of office files, on a `Sys`

`loadHost` reads one more field of a seat's stats: `launchBase`, a text of at most 512 chars, left out when the
books do not name one. It reads `coreMarks` and `coreSync` (PROTOCOL 10 A sync of a member's core) as a stranger's
text too, with `coreMarksOf` and `coreSyncOf` of `src/core/coresync.ts`; each is left out when the books name none,
and neither is written for a seat that has none.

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
  harness: string; harnessCopy: string                                   // `<office>/harness.json` (the boss's), `.crew/harness.json` (the office's copy)
  hookLogDir: string; hookLog: (seat: string) => string                  // `.crew/harness`, `.crew/harness/<seat>.jsonl` (the lines the boss's hooks left in that member's runs)
  hookHome: string                                                       // `.crew`: the folder every command of a hook is started in; no model can write there
}
/** Parse; on failure retry up to 3 times 50 ms apart (`sys.sleep`); then undefined. A missing file is undefined at once. */
export function readJson<T>(sys: Sys, path: string): Promise<T | undefined>
/** crew.json, else crew.bak.json, through `normalizeCrew(raw, office)`. `ok` with the crew; `none` when neither exists; `broken`, naming the first of the two that is there, when one exists and neither is a crew (PROTOCOL 2). */
export function loadCrew(sys: Sys, office: string): Promise<{ state: 'ok'; crew: CrewFile } | { state: 'none' } | { state: 'broken'; path: string }>
export function saveCrew(sys: Sys, office: string, crew: CrewFile): Promise<void>      // `storedCrew(crew, office)` to the file, then .bak
/** The boss's `harness.json` as it parses, for the office alone to read (a session reads `loadHarness`). `none`: there is no such file. `broken`: it is there and `why` it cannot be used: `not valid JSON` (after the retries of every JSON file here; he may be saving it this moment) or `cannot be read` (`sys.real` tells a file that cannot be read from one that is not there). */
export function readHarnessFile(sys: Sys, office: string): Promise<{ state: 'ok'; value: unknown } | { state: 'none' } | { state: 'broken'; why: string }>
/** Writes the boss's `harness.json`, one field per line: he reads and edits this file. */
export function saveHarnessFile(sys: Sys, office: string, file: Record<string, unknown>): Promise<void>
/** The office's copy of the harness, `.crew/harness.json`, through `copyOf`: what is in force, for every session to read (a member's own session too). `none`: no copy was ever written, which is an office without a harness. `broken`: a file is there and is no copy; what is in force is then not known, which is not the same as nothing. `ok` says that of the instructions: the hooks of the copy are read apart, with `hooksOf(harness)`, which answers undefined when the copy's `hooks` cannot be read, and whoever runs hooks treats that as `broken`. */
export function loadHarness(sys: Sys, office: string): Promise<{ state: 'ok'; harness: Harness } | { state: 'none' } | { state: 'broken' }>
/** Writes the office's copy of the harness, on one line. Written by the office alone. */
export function saveHarness(sys: Sys, office: string, harness: Harness): Promise<void>
/** What the office's copy looks like on disk: `size:mtime`; `''` when the listing of `.crew` shows none. One listing of a small folder: a session asks before every tool call (PROTOCOL 16), so a hook that was added, changed or dropped holds from the next call on. It says only whether to read again, never what is in force: a listing that fails reads as `''`, and `loadHarness` then tells the two apart. */
export function harnessStamp(sys: Sys, office: string): Promise<string>
/** One more line a hook of the boss's left in a member's run, written by that member's session to `hookLog(seat)`. There is no append: the file is read and written whole under a lock of this process, and keeps its last 50 lines (`withHookLine`). A file that is there and cannot be read is written anew. Rejects, and writes nothing, when what is there is not the seat's own plain file at its real place (a link, a folder). The engine has no no-follow call: a link swapped in after the look is not caught. */
export function appendHookLine(sys: Sys, office: string, seat: string, line: HookLine): Promise<void>
/** The lines the hooks left in the runs of `seats`, for the office to tell the boss of: for each seat whose file does not look as it did in `seen` (`size:mtime`; `''` for no file), its lines (`hookLines`). One listing of `hookLogDir`, one read for each file that changed. `seen` is answered as it is now. A file above 200,000 bytes was not written by Crew and is not read (the member's next line cuts it to fifty); neither is what is no plain file at its real place. */
export function readHookLines(sys: Sys, office: string, seats: string[], seen: Record<string, string>): Promise<{ lines: Record<string, HookLine[]>; seen: Record<string, string> }>
/** Where a member's service document lies when the office hands it over: `<office>/members/<name>/SERVICE.md`, beside the member's copy. Undefined for a member that has no document there: a service that works in the boss's own folder (its document is inside his repository) and a custom member (a job file). */
export function serviceDocPath(office: string, member: Member): string | undefined
/** The text of a member's service document, for the first prompt of its new conversation. Read only when it is a plain file at its real place (`sys.real` of the path is a file, and is the document's path under the office's real path): a link planted there pulls no other file into a prompt. A link swapped in between the check and the read is not caught (the engine has no no-follow read), and a hard link is not seen. The whole file is read; the caller cuts it. Undefined when the member has no document in the office, when nothing is there, and when what is there is not that file. For the office and for the member's own session alike. Never rejects. */
export function readServiceDoc(sys: Sys, office: string, member: Member): Promise<string | undefined>
export function newHost(): HostFile
/** host.json, else host.bak.json, every field in shape; the same three answers. A host file is usable only with its ledger. A field that is not read here is gone at the next load. Open items, queued envelopes and mail lines of the kinds `say` and `answer` (books written before v4) are dropped; `ride` is read from the books like `auto` and `urgent`. A seat's stamp and record are read field by field: books written before them read with `lastRequestAt: 0`, `model: ''`, `cacheShort: false`, `launchKey: ''` and no `record`, and a record with a wrongly typed field takes that field's nothing. `harnessSeen` counts only with both its `sessionId` and its `digest` (half of it is none: the seat is given its list again); `harnessBefore` keeps its whole entries, the newest `MAX_BEFORE`. `arrival` counts only with its `sessionId`; its `left` is read like any record and is absent when it is none. */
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

### `src/io/hooks.ts` (PROTOCOL 16) — the boss's hooks as they run

One of these stands in every session that holds a seat, between Crew's own guard and the engine, and starts the
boss's commands around that seat's tool calls. The rules are `src/core/hooks.ts`; this file reads the office's copy
of the harness, starts the commands on a `Sys` and leaves the lines. Not run: no real command was ever started from
a real tool call, on no system.

```ts
/** The copy is read again after this long whatever it looks like on disk: two writes of one size in one tick of the file system's clock look the same. */
export const HOOKS_AGAIN_MS = 30_000
export type HooksDeps = {
  sys: Sys
  office: string
  /** `manager`, or the member's name. */
  seat: string
  /** A member's session: when the copy of the harness cannot be read, every tool call but Crew's own is refused. The manager's terminal (`false`): the last list that was read stays in force, and before any was read no hook runs. */
  closed: boolean
  /** Where a line for the boss goes: the transcript of a terminal a person sits at, or the seat's file in a member's run. Called once for each hook and reason while the list of hooks stays as it is. It may reject: a line that cannot be left stops nothing. */
  line: (line: HookLine) => void | Promise<void>
}
/** One tool call as the session sees it. `cwd`: the session's working folder now, which a hook's command is told of and never started in. */
export type ToolCall = { tool: string; input: Record<string, unknown>; cwd: string }
export type Hooks = {
  /** Reads the office's copy again when it changed on disk. The wiring calls it before Crew's own guard judges a call, so that `guarded` speaks of the list as it is now when that guard breaks. Never rejects: a look that failed is remembered, and `before` judges by it. */
  look: () => Promise<void>
  /** Before a tool call, after Crew's own guard let it go on. `deny`: the call is not made, and the model reads this in place of a result. `notes`: what the model reads after the result (a helper that ended with 2). `looked`: `look` was just called for this call. Never rejects: whatever breaks on the way refuses the call when the tool has a guard for this seat, by the list this session last read, and lets it go on when it has none; a member's session whose copy cannot be looked at or read refuses whatever the tool. */
  before: (call: ToolCall, looked?: boolean) => Promise<{ deny?: string; notes: string[] }>
  /** After a tool call that ran. `error`: the tool reported one. Answers the notes the model reads after the result. Never rejects and never refuses. By the list the call was judged by before it ran: nothing is read again. */
  after: (call: ToolCall, error: boolean) => Promise<string[]>
  /** Whether a tool has a guard for this seat, by the list this session last read. Asks nothing of the machine, so the wiring can still ask when everything else broke. */
  guarded: (tool: string) => boolean
}
/** The hooks of one seat in one session. */
export function createHooks(deps: HooksDeps): Hooks
```

`look`: `sys.now()` and `harnessStamp` (one listing of `<office>/.crew`); the copy is read (`loadHarness`, then
`hooksOf`) only when the stamp changed, when the copy could not be used the last time, or after `HOOKS_AGAIN_MS`.
`none` is an office without a harness: no hooks. A copy that is `broken`, one whose `hooks` cannot be read, and one
that is gone after this session read hooks from it or could not read it, are all "not known": a session with
`closed` refuses from then on (`HOOKS_CLOSED`), the manager's keeps its last list. On a list that reads, the list,
its JSON and `guardedTools(list, seat)` are kept in memory; when the JSON differs from the one before, the lines
that were left are forgotten.
`before`: nothing for one of Crew's own tools. `hooksFor(…, when: 'before')`; none → `{ notes: [] }` with nothing
built and nothing started. Else a helper's line is `hookInput(told) + '\n'` and a guard's `guardInput(told) + '\n'`;
when `guardInput` answers undefined the guard is not started and its verdict is `hookEnd(hook, seat, 'size', '',
'')`. In the order of the ids: `sys.exec([...hook.run], { cwd: officePaths(office).hookHome, timeoutMs: secondsOf(hook) ×
1000, stdin })` (the office's own folder, never the call's `cwd`, which is the model's and goes on the line only), no
environment passed; the end is `failed` when the machine names one, `start` for a code of -1 without one, else the
code; `hookEnd`; the line is left (once for `hook id + reason`, through `deps.line`); a refusal ends it and drops
the notes so far.
`after`: the same with `hookInput` for `PostToolUse` and `tool_error`; only notes come back.
What it writes to the debug log, and nowhere else: `the hooks of <seat> could not be looked at: …`, `the hooks of
<seat> broke on <tool>: …`, `the hooks of <seat> broke after <tool>: …`, `a line of hook <id> could not be left: …`.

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
/** Git's words about the folder a member works in, asked where a run of it was settled, for the seat's record: the branch (`''` on none), the short commit (`''` in a repository without one), how many entries the status lists and the first three of their names (`parseStatus`). Undefined when git does not answer for the folder. Two commands, 5 s each at most: `git --no-optional-locks status --porcelain -z --branch` and `git log -1 --format=%h`. Without the optional locks: a plain status refreshes the index and writes it back, and the folder may be the boss's own working tree, or hold something the member left running. */
export function stateOf(sys: Sys, folder: string): Promise<{ branch: string; commit: string; files: number; names: string[] } | undefined>
/** What `headsOf` answers. `peek`: the branch by the folder's `HEAD` file alone (`parseHead` of one `sys.read` of `<git folder>/HEAD`, joined with the separator the git folder came with), never a process; null when no git folder is known for the folder or the file says nothing; a file that is not there or cannot be read is noted as a miss. `due`: git would be asked about the folder now: always for a folder nothing is known of; else only when git named no git folder for it or a miss is noted, and the last question about it is at least 60 s old (or lies in the future: a clock that was set back does not hold the question off for good). `find`: asks git (`git -C <folder> rev-parse --absolute-git-dir`, 5 s at most; the time of the question is noted before git answers, so a second look meanwhile does not ask too). An answer of git's settles the place and clears the miss: exit 0 with a path `gitDirOf` takes → that git folder; anything else → none. A git that did not run (code -1: it is missing, or was ended at its time limit) leaves what was known, a noted miss too. Asks nothing about a folder that `only` did not name. `look`: `peek`, and when the folder is `due`, `find` and `peek` again. `only`: the folders the caller looks at from now on (its team's, named at each look); what was learnt of any other folder is forgotten, and nothing is learnt of one until it is named again; a caller that never calls it has every folder counted. None of the five rejects, and none writes anything. */
export type Heads = { peek: (folder: string) => Promise<Head | null>; due: (folder: string, now: number) => boolean; find: (folder: string, now: number) => Promise<void>; look: (folder: string, now: number) => Promise<Head | null>; only: (folders: string[]) => void; /** The git folder git last named for a working tree's folder, as it is kept; undefined when none is known. No process, no file. It is in doubt exactly when the place itself is. For whoever reads more of that folder's files (`src/io/refs.ts`). */ dir: (folder: string) => string | undefined }
/** The branch each folder stands on now, for a caller that looks every few seconds (the office's cycle, a member's own window): one memory for the caller's life, by `key` of the folder. The rule for the cost (PROTOCOL 10 The branch a seat stands on): a look starts no process; git is asked once for each folder where its git folder lies, again only after its file was missed at some look or while git names none, and never twice within a minute about one folder. A miss stays noted until git has answered again, also when the file reads at the next look: a git folder that went away may come back as another working tree's (git names the git folder of a member's copy `repo`, `repo1`, `repo2` and hands a freed name to the next copy it makes), and such a file reads at every look. Not run: never on a real system; on Windows git answers `C:/…/.git` for a folder the office spells `C:\…`, and a path may hold a space, neither watched there; nor a `HEAD` read at the moment git replaces it. */
export function headsOf(sys: Sys): Heads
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

### `src/io/fetch.ts` (PROTOCOL 10 The fetch) — the office's own fetch, run

Every call is a command through `Sys.exec`: no shell, an argument per word. Only the office that holds the folder
calls anything here, and never inside its cycle or under its mutex. Not run: never on a real system through Crew;
whether the engine's time limit stops git's own helpers with git is not known.

```ts
/** What a base follows: `git -C <source> for-each-ref …`, one process, 5 s at most. Undefined when git did not answer (no git, too slow, exit code not 0, a text that is no answer): nothing is known then, which is not "follows nothing". Never rejects. */
export function followsOf(sys: Sys, source: string, base: string): Promise<Follows | undefined>
/** One fetch of one base, with what has to be known first; each question 5 s at most. (1) What the base follows, at every call; no answer → `{ follows: undefined, end: failed }`. (2) Not `remote` → `end` undefined: no fetch is made and there is nothing to tell. (3) `git remote get-url <remote>`; no answer → `failed`; `addressSkip` → `skip`. (4) `git config --show-scope -z --get-regexp <SETTING_KEYS>`, read by `readSettings` (exit 1 with nothing written = nothing is set; exit 129 → `old`; any other failure, a text that is no answer and an answer the engine cut → `failed`); `settingsSkip` with the address of step 3 → `skip` (the remote's `vcs`, a credential helper of the repository's own, a proxy program of the repository's own for a `git://` address); then `sys.sshEnv()` and `sshOf` with the repository's folder → `skip` (the kind of ssh, an ssh command of the repository's own config that is not a plain one). (5) `fetchArgv` with `fetchEnv` (the two parts `sshOf` answered), stopped after `timeoutMs`; `readFetch`. So one process for a base that follows nothing, four for one that is fetched. Never rejects. */
export function fetchBase(sys: Sys, input: { source: string; base: string; timeoutMs: number }): Promise<{ follows: Follows | undefined; end: FetchEnd | undefined }>
```

### `src/io/refs.ts` (PROTOCOL 10 The number, The stored file) — a seat's two commits, the count, and `.crew/sync.json`

The rule for the cost is the one of `headsOf`: a look starts no process. Git is asked only where the files cannot
say it, once for each state of the file that tells such a ref has moved, and a number is counted once for each pair
of commits.

```ts
/** One of the two commits of a seat: the ref's full name (`''` on no branch, and in the reftable format until git was asked), the commit's full name (`''` when it is not known without git or the ref is not there), and what it was read from. */
export type Side = { ref: string; commit: string; source: RefSource }
/** What one look at a seat reads. `target`: absent when the look named none. `branch`: only in the reftable format, the branch as git answered it (`''` on none), absent until git was asked. `common`: the repository's own git folder. `shallow`: the file `shallow` lies there. `hisFetchAt`: the time of the file `FETCH_HEAD` there when it is not empty. `due`: git has something to say that the files do not, and would be asked now. */
export type Seen = { folder: Side; target?: Side; branch?: string; common: string; shallow: boolean; hisFetchAt?: number; due: boolean }
/** A seat to look at: its folder, its working tree's git folder (`Heads.dir`), and the full name of the ref it is compared with. */
export type Look = { folder: string; dir: string; target?: string }
export type Refs = { peek: (look: Look, now: number) => Promise<Seen | undefined>; ask: (look: Look, now: number) => Promise<void>; only: (folders: string[]) => void }
/** One memory for the caller's life, by `key` of the folder. `peek`: reads the tree's `HEAD` and `commondir`, lists the repository's git folder once (for `FETCH_HEAD`, `packed-refs`, `shallow`), and reads each ref's own file; never a process, never rejects; undefined when `HEAD` says nothing usable or the target is no ref's name. A ref without a file of its own is packed: `peek` answers what git said for that size and time of `packed-refs`, or `''` and `due`. In the reftable format `reftable/tables.list` is read instead and git's answers are kept by its text. `ask`: one `git -C <folder> rev-parse <ref>…` (in the reftable format `HEAD <target> --symbolic-full-name HEAD`), 5 s, with `GIT_NO_LAZY_FETCH=1`; it reads the state before and after and keeps the answer only when both are the same; a ref git does not know is kept as "not there" for that state. Never two for one seat at a time; after one that failed or did not end, none within a minute. An answer is forgotten at the first look that finds another state. `only`: the folders the caller looks at from now on; what was kept of any other is forgotten, and a folder that is not named is not asked about. Known hole: on a disk whose file times are whole seconds, refs that are packed, moved and packed again within one second leave `packed-refs` as it looked. */
export function refsOf(sys: Sys): Refs
/** Whether a number written down for a seat still holds for what a look reads now: the same target ref, and each commit read from the same thing in the same state (`sameSource`). False without a stored number, its sources or its target. */
export function holds(stored: SyncSeat | undefined, seen: Seen | undefined): boolean
/** The same test without the number: whether a look reads the two commits that were written down for a seat. `holds` is `stored.behind !== undefined && reads(stored, seen)`. What the office stored about a seat's core is drawn by a session that only looks while this says yes. */
export function reads(stored: SyncSeat | undefined, seen: Seen | undefined): boolean
/** `git -C <source> rev-list --count <from>..<to> --`, 5 s, `GIT_NO_LAZY_FETCH=1`: how many commits `to` has that `from` has not. Undefined when either is no commit's full name (nothing is started then) or git gave no number of 1 to 9 digits. Never rejects. */
export function countBehind(sys: Sys, source: string, from: string, to: string): Promise<number | undefined>
export type Counts = { get: (seat: string, from: string, to: string) => number | undefined; due: (seat: string, from: string, to: string, now: number) => boolean; count: (seat: string, source: string, from: string, to: string, now: number) => Promise<number | undefined>; put: (seat: string, from: string, to: string, behind: number) => void; only: (seats: string[]) => void }
/** The number of each seat, one pair of commits and its number for each, in memory. `get`: the number for this very pair. `due`: a count would start now: no number for the pair, none under way for the seat, none failed within a minute, none made within 10 s. `count`: counts when due and answers what is then kept; to be started, not awaited, in a cycle. `put`: takes a number counted before (the one `.crew/sync.json` holds for this pair), unless a count is under way. `only`: the seats (by name) the caller has from now on. */
export function countsOf(sys: Sys): Counts
/** `<office>/.crew/sync.json`. */
export function syncPath(office: string): string
/** Reads the file. `none`: no file is there (the empty file: fetching on, nothing known). `broken`: a file is there and is no JSON object; `file` is the empty one, and the switch is not known. `retry`: up to three more reads, 50 ms apart, before it is called broken. No process. Never rejects. */
export function readSync(sys: Sys, office: string, retry?: boolean): Promise<{ state: 'read' | 'none' | 'broken'; file: SyncFile }>
/** Writes the file whole, and only when its text differs from what is on the disk. True when it wrote. Rejects when the disk refuses the write. */
export function writeSync(sys: Sys, office: string, file: SyncFile): Promise<boolean>
```

### `src/io/behind.ts` (PROTOCOL 10 A session that only looks) — the look of a session that runs no office

```ts
/** A base's row of the stored file, by the repository's folder however it is spelled (`syncBase`, else by `key` of the folder). */
export function baseRow(file: SyncFile, source: string, base: string): SyncBase | undefined
/** What the stored file says of a seat's base, as facts: `follows`, `crewAt` (the row's `fetchedAt`), `last`; `shallow` false. The look adds what it reads itself. */
export function storedFacts(file: SyncFile, seat: BehindSeat): BehindFacts
/** The branch the owner's own folder stands on, from the file `HEAD` in the folder `.git` of `source`; undefined on no branch and where that file is not there (a folder that is itself a linked working tree keeps it elsewhere). One file, no process. Never rejects. */
export function hisBranchOf(sys: Sys, source: string): Promise<string | undefined>
/** One look of a member's own window or of an office that looks on: `refs.only` for the team's folders, one `readSync`, and for each seat of `behindSeats(crew)` its `storedFacts`, with `shallow` and `hisAt` from `refs.peek` and `count` = the stored number while `holds` says so. For a sync of the seat's core: `commits` and `core` (the stored answers) while `reads` says that the session reads the two commits the file names and the answers are of those commits; the local base's commit is among `commits`, and `hisBranch` is read, only while the session reads the base's commit the answers name (one more `peek`, by a reader of its own). A seat whose git folder `heads` does not know yet shows no number at this look. No process. Never rejects. */
export function lookOn(sys: Sys, crew: CrewFile, office: string, heads: Heads, refs: Refs, now: number): Promise<Record<string, BehindFacts>>
```

### `src/io/coresync.ts` (PROTOCOL 10 A sync of a member's core) — the questions about a core, run

The one place that starts git for a sync of a core, and the limits its questions run under. Every question is a
`rev-list`, a `rev-parse` or a `merge-base`: none is a `git diff`, a `git status` or a `git log`, which can start
a program the repository's settings name.

```ts
/** 5000: what a question of this file may take · `{ GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' }`: what every one runs with (no fetch of what a clone without trees lacks; a `git replace` in the owner's repository does not change what a commit holds). */
export const CORE_ASK_MS: number
export const CORE_ENV: Record<string, string>
/** When a look is made again: 60 s after one that got no answer in time · 10 minutes after one git answered with an error of its own · 60 minutes while a mark is there that git did not name · and a seat whose commits move again and again is looked at once in 10 s at most. */
export const LOOK_MISS_MS: number
export const LOOK_ERROR_MS: number
export const LOOK_UNNAMED_MS: number
export const LOOK_GAP_MS: number
/** A `Sys` whose `exec` always runs with `CORE_ASK_MS` and `CORE_ENV`, whoever words the command. The office reads a member's local base through a `refsOf` over it. */
export function coreSys(sys: Sys): Sys
/** A question to git in `folder` (`git -C <folder> <words…>`), through `coreSys`. Never rejects; undefined when nothing came back. */
export function coreAsk(sys: Sys): AskGit
/** Whether a look is made now: its commits, marks or `busy` are other than those of the kept answers (then not within `LOOK_GAP_MS` of `lastAt`), or those answers failed or name a mark git did not name and their time has come. A clock that was set back does not hold a look off. */
export function lookDue(kept: CoreAnswers | undefined, input: Pick<CoreLookInput, 'target' | 'folder' | 'base' | 'marks' | 'busy'>, now: number, lastAt?: number): boolean
/** The questions about each seat's core, under their limits. `ask`: one question about a seat; the questions about one seat run one after the other, whoever asks them (a look, the question behind a settlement, a command, a mail that is built). `due`: a look of the seat would start now (`lookDue`, and none is out). `look`: makes the look when it is due (`coreLook`) and answers what it found, undefined when none was made; to be started, not awaited, in a cycle; never rejects. `only`: the seats the caller has from now on; what was kept of any other is forgotten, and no look is due for it. */
export type Cores = { ask: (seat: string, folder: string, words: string[]) => Promise<GitEnd | undefined>; due: (seat: string, kept: CoreAnswers | undefined, input: CoreLookInput) => boolean; look: (seat: string, kept: CoreAnswers | undefined, input: CoreLookInput) => Promise<{ marks: CoreMarks; answers: CoreAnswers } | undefined>; only: (seats: string[]) => void }
/** One memory for the caller's life: when each seat was last looked at, and whether a look of it is out. */
export function coresOf(sys: Sys): Cores
```

Not run: never through the office on a real system, and nothing on Windows. Recorded from git 2.50.1 on macOS, in
a folder outside the project: with the two variables set, each command answered as `src/core/coresync.ts` reads it,
in the owner's repository and in a member's copy whose path holds a blank. Run there too, through `coresOf` with a
process call of that folder's own: a repository whose settings, hooks and attributes name a program in every place,
one with a replaced object, and three partial clones that lack a commit. No question started one of those programs
or the remote's; a plain `git status` and a `git diff` in the same repository did.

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
/** `answeredAt`: when the last answer of the run's own model arrived, by this machine's clock (read at the arrival of each line that raises `RunState.answers`; a clock that fails keeps the stamp before); 0 when none did. A run can end long after it, so the end of the run is not when the provider last heard of the conversation. */
export type RunEnd = RunOutcome & { compacted?: { pre: number; post: number }; firstContext: number; answeredAt: number }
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
  /** A promise that resolves when no cycle is running or queued, nothing is being handed to the manager, no run is in progress and no reading of the branches is out (tests). */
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
  /** Context blocks for a boss prompt that goes to the model: the manager rules, once, for a conversation whose system prompt does not carry them (`fresh` = this conversation has made no request yet, so it does), then the boss's instructions for the manager when this conversation has not read them as they are now (one block: the whole list, or the line that takes it back; booked in `entered()`), then held mail that may ride and items waiting on the manager. The mail that rides is spoken for until the caller says what became of the prompt: `entered()` once it entered (only then is the mail marked delivered), `dropped()` when it did not. */
  bossContext: (fresh?: boolean) => Promise<{ blocks: string[]; entered: () => void; dropped: () => void }>
  /** The same for a prompt the office hands over: the manager rules as one block when this conversation does not have them yet. Nothing of the harness: a hand-over's frame is headed with the instructions itself. */
  mailContext: (fresh?: boolean) => Promise<{ blocks: string[]; entered: () => void }>
  /** `/crew instruct <all|manager|name[,name]> <text>` (PROTOCOL 15): one more instruction of the boss's for the seats named, written to his `harness.json` and to the office's copy. `whom` is the first word as he typed it, `text` the rest of the line. Answers `instructedLine`, or the usage line, `no member <names>`, a limit in figures, or `harness.json: <what is wrong>`. */
  instruct: (whom: string, text: string) => Promise<string>
  /** `/crew instructions`: one line for each instruction in force (`instructionsText`); the first line says what is wrong with his file while it is not valid. */
  instructions: () => Promise<string>
  /** `/crew uninstruct <id>` and the pane's `drop`: that instruction is dropped (`droppedLine`); a seat whose list is then empty is told that he took it back. `id` is the word as typed: 1 to 9 digits, else the usage line. */
  uninstruct: (id: string) => Promise<string>
  /** `/crew hook <all|manager|name[,name]> <guard|help> <before|after> <tool|*> <command>` (PROTOCOL 16): one more hook of the boss's, written to his `harness.json` and to the office's copy. `typed` is everything after `hook`, as he typed it (`hookTyped` reads it). The answer is `hookedLine`, or what refused it. Nothing is started here: the command is stored as words. */
  hook: (typed: string) => Promise<string>
  /** `/crew hooks`: one line for each hook in force (`hooksText`); the first line says what is wrong with his file while it is not valid. */
  hooks: () => Promise<string>
  /** `/crew unhook <id>` and the pane's `drop` on a hook: that hook is dropped (`unhookedLine`). `id` is the word as typed: 1 to 9 digits, else the usage line. */
  unhook: (id: string) => Promise<string>
  /** The boss's harness as it is in force: the office's copy of his `harness.json` (an empty one before it was read, and with no harness). */
  harness: () => Harness
  // the boss's actions: each answers one short line
  /** A service: makes its copy (git, outside the mutex), then the roster. A custom member: its desk and `JOB.md`. */
  hire: (input: { path?: string; name?: string; custom?: boolean; job?: string; cwd: string }) => Promise<string>
  fire: (name: string) => Promise<string>                   // removes nothing from disk; the answer names the copy that stays
  /** `file` empty: lists what is not in the member's copy. Else copies that one file into it, for good. */
  bring: (name: string, file: string) => Promise<string>
  set: (name: string, words: string[]) => Promise<string>   // `manager` takes `compactat=` alone; `base=<branch>` is set by itself, git is asked outside the mutex, and a base that changed is fetched at once (not awaited) while fetching is on
  fetch: (word: string) => Promise<string>                  // '' = a round of fetches now (the answer waits for none); `on` / `off` = the switch, kept in .crew/sync.json; `on` where it was off or not known starts a regular round at once
  /** `[]` = a sync of the member's core now (a run is started for it); `['later']` = with its next mail (no run); `['off']` = an ordered sync is taken back; `['done']` = the boss says the core is in order: git is asked, outside the mutex, whether the member's folder holds the target's commit, and no run is started. Any other words, more than one, or an empty name: `SYNC_USAGE`. The answer is the line the boss reads; every refusal is one too. Never rejects. */
  coreSync: (name: string, words: string[]) => Promise<string>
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
went missing from it is kept and written back) → the branches (`headsLook`: names the team's folders to its
`headsOf(sys)` and starts `readHeads`, which is not awaited, fills `runtime.heads` and calls `ui.changed()` itself
when what it read differs; in a watching office too; it adds no export, and `view()` carries the result as
`SeatRow.head`) → heartbeat (`beat`; `other` → view only: children ended, the books
read again each cycle and never written; the look at how far each seat is behind is started as one that only
looks, `behindLook(team, false)`) → how far each seat is behind (`applyFetched` takes the fetches that ended into
the office's copy of `.crew/sync.json` and tells their lines; `behindLook(team, true)` starts `readBehind`, which
is not awaited, starts a round of fetches when one is due, fills `runtime.behind` and writes the file; it adds no
export beside `Office.fetch`, and `view()` carries the result as `SeatRow.behind`; `docs/HOST.md` step 4a) → at start or takeover, every `inflight` entry is a failed run → turn the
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
The harness (PROTOCOL 15): each cycle of an office that holds the folder looks at the boss's `harness.json` right
after the month's turn-over (`readHarness`; read only when its size or mtime changed) and keeps the checked copy; an
office that looks on reads the copy from disk instead. `launch` heads a member's mail with `harnessDelivery` for its
conversation and the settlement books it (`harnessSeen`) only where the run ended well; a compaction blurs it (`?`),
a clear or a lost transcript removes it; `handOver` heads the manager's frame the same way and books it once the
prompt entered (`docs/HOST.md`, "The harness").
The hooks (PROTOCOL 16): the office checks the `hooks` of his file with the rest of it and writes them into the copy;
it starts no hook's command (each seat's own session does, `src/io/hooks.ts`). Right after `readHarness` each cycle
writes a copy that is gone again while the harness has `hooks` (`restoreCopy`), and after the settlements it reads
what the hooks left in the members' runs (`readHookLines`) and tells the boss once for each hook, seat and reason
(`hookNotices`; the key `hook:<id>:<seat>:<reason>` in `host.told`, taken away when the hook is dropped). `view()`
carries `hooks` (`docs/HOST.md`, "The hooks").
A new conversation (PROTOCOL 7, 14): `launch` asks whether the member's conversation is new (the mark `arrival` in
its stats, or a new hire that never ran) and then puts `leftText` of the mark's `left` and `docSection` of
`readServiceDoc` into the frame (`FrameCtx.left`, `.doc`); the settlement takes the mark away where the run ended
with a result. A clear, a followed `/clear` and a lost transcript set the mark; `takeWindow` takes it away on a
window's line that says `arrival`. `createOffice` exports no new name for it (`docs/HOST.md`, "A new conversation").
A sync of a member's core (PROTOCOL 10 A sync of a member's core; `docs/HOST.md` step 4b): the look that reads a
seat's commits also reads its local base's commit and the owner's branch from files, and starts the look at its
core where one is due (`coresOf(sys)`, not awaited). Whatever a question to git found (a look, the commit of an
onboarding that was reported done, the answer about a sync that ended) is put into one list and taken into the
books by the next cycle, right behind the settlements (`applyCore`), only while the base, the marks and the record
are the ones it was asked for; `coreSweep` then makes a record `ordered` again that is `sent` with no run in
flight, and asks again about one that `ended` without an answer. `plan` starts the run of a sync that was ordered
for now; applying that `run` makes the record `sent`; `launch` asks git what the mail needs and hands
`FrameCtx.sync` and `.after` to the frame; the settlement makes the record `ended` or `ordered` again. It adds one
export, `Office.coreSync`, and `view()` carries the result as `SeatRow.core` and `.coreBase`.
A settlement also stamps the seat (`lastRequestAt`, `model`, `launchKey`, `launchBase`, `cacheShort`) and, for a mail run, leaves
a record due that is written behind the same cycle's ingest; git's words for it are asked outside the mutex
(`docs/HOST.md`, "Settlement" and "The record"). `settled()` also waits for those questions.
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
  /** A member's own window: the team as its pane shows it (`windowView` over crew.json, host.json and the beats), and the window's status line (`waitingLine`). `own`: the session's context as the engine reads it now (`tokens` 0 = no reading), and whether a turn of it is in progress (`busy`). Its own row is warm from the last turn that `turn` was told of in the conversation it holds now, not from the books: the time and the model of that turn are kept in memory (set before the turn's line is written, forgotten when `adopt` takes another conversation) and handed to `windowView` as `turnAt` and `model`. Its instructions are those of the office's copy of the harness (`loadHarness`; a copy that cannot be read gives no rows). The branches (PROTOCOL 10 The branch a seat stands on) it reads itself, with one `headsOf(sys)` kept for the session's life: at each call `heads.only` names the folders of `headFolders(crew, office)`, then `heads.look(folder, now)` for each, awaited one after the other, and what is known goes to `windowView` as `heads`. It shares no memory with the office. A git that hangs holds the view up for up to 5 s for each folder that is due, at most once a minute for a folder. How far each seat is behind (PROTOCOL 10 A session that only looks) it reads with `lookOn` of `src/io/behind.ts` and one `refsOf(sys)` kept for the session's life, of which only `peek` is used: what the office stored in `.crew/sync.json`, and a seat's number only while this session reads the same two commits from the same files; the result goes to `windowView` as `behind`. No process is started for it: this session never asks git about those commits and counts nothing. Undefined when the team file cannot be read. Never rejects. */
  view: (own?: { tokens: number; window: number; busy?: boolean }) => Promise<{ view: View; waiting: string | undefined } | undefined>
  /** A member's own window (PROTOCOL 15): what the boss's next prompt carries of his instructions for this seat, as context beside it. `text`: the seat's whole list as the office's copy holds it (never his own file), or the line that says he took it back. Undefined when the conversation this session holds now has read the list as it is, and when that cannot be told (the copy or the books are there and cannot be read: the next prompt asks again). No copy at all is an empty list. What the conversation has read: the digest a prompt of this session delivered and no line has carried yet (in memory; forgotten when `adopt` takes another conversation); else `toldInWindow` over the window's lines the office has not taken; else `harnessSeen` of the books when it names this conversation; else nothing. `entered`: the prompt went in; the line of the next turn that ends carries the digest (`turn` writes `harness` and forgets it once the line is on disk; a line that cannot be written leaves it for the next). Never called for a prompt that was dropped. Always undefined in a run the office started. Never rejects. Not run: no real window ever got an instruction this way. */
  instructed: () => Promise<{ text: string; entered: () => void } | undefined>
  /** A member's own window (PROTOCOL 14 The first prompt of a new conversation): what the boss's next prompt carries because it is the first of a new conversation, as one block of context beside it: `arrivalContext` of what the conversation before left and the member's service document (`readServiceDoc`, cut at the smaller of `policy.maxAttachChars` and `CONTEXT_DOC_CHARS`, its section within `CONTEXT_SECTION_CHARS`). `text` is `''` when there is neither; `entered` is to be called all the same, so that the conversation counts as begun. The conversation this session holds now is new when the books mark it (`SeatStats.arrival`), when the boss typed `/clear` here and crew.json still names the conversation before, or when it is a new hire's first and no line of it stands above the office's cursor. What was left: the mark's `left`, else the seat's record, then `turnRecord` over every line above the cursor that is of another conversation; nothing for a new hire. Undefined when the conversation is not new, when a prompt of this session told it already (kept for as long as the session lives) or a line above the cursor says so (`arrivedInWindow`), and when that cannot be told (crew.json, the books or the window's lines cannot be read: the next prompt asks again). `entered`: the prompt went in; the line of the next turn that ends carries `arrival: true` (`turn` forgets it once the line is on disk; a line that cannot be written leaves it for the next). Never called for a prompt that was dropped. Always undefined in a run the office started. Never rejects. Not run: no real window ever got its service document this way. */
  arriving: () => Promise<{ text: string; entered: () => void } | undefined>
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
  /** Opens or closes an instruction's row on the `harness` tab. */
  pickInstruction: (id: number) => void
  /** Drops an instruction: what `/crew uninstruct <id>` does. */
  drop: (id: number) => void
  /** Opens or closes a hook's row on the `harness` tab, by its id. */
  pickHook: (id: number) => void
  /** Drops a hook: what `/crew unhook <id>` does. */
  dropHook: (id: number) => void
  set: (seat: string, key: 'model' | 'effort' | 'compactat', value: string) => void
  run: (seat: string) => void; pause: (seat: string, on: boolean) => void; halt: (seat: string) => void
  /** A value of `LIMITS`, or the set one as the picker shows it (`$12.50`). */
  limit: (seat: string, value: string) => void
  open: (seat: string) => void
  /** The caller asks the boss before it compacts or clears: the pane only says which seat. */
  compact: (seat: string) => void; clear: (seat: string) => void
  /** The button `sync` of a seat's open row: the caller asks the question the row carries (`SeatRow.core.ask`) and orders what the boss answers. The pane only says which seat. */
  sync: (seat: string) => void
  /** The button `no sync`: an ordered sync of the seat's core is taken back. Nothing is asked. */
  noSync: (seat: string) => void
  hire: (path: string) => void
  budget: (work: string, extra: number) => void; close: (work: string) => void
}
/** `els` = `$.ui.resolve(e)`. Sized to `columns` (the pane's bodyColumns): every row one line, `wrap="truncate-end"`. Reads and writes no state: every press, pick and submit leaves through `act`. `viewOnly`: what a session draws that does not run the team (a member's own window, a second terminal that looks on): the pickers, the buttons (the `drop` of an instruction and of a hook too) and the hire field are left out, tabs and rows still open, and why the office is not working is the first line above the rows. */
export function drawPane(els: PaneElements, view: View | undefined, ui: PaneUi, act: PaneActions, columns: number, viewOnly?: boolean): RenderElement
export const MODELS: readonly string[]        // default haiku sonnet opus fable
export const COMPACT_ATS: readonly string[]   // default 20% 40% 60% 80%
export const LIMITS: readonly string[]        // default none $1 $2 $5 $10 $20 $50 $100
```

No view → `no crew in this session`; a halted office → the reason alone (view only: the reason as the first line,
the tabs and rows under it). Else the tabs `team`, `work`, `mail`, `harness`.
Team: one row per seat — its mark (`●` working, `○` queued, `~` waiting, `◌` idle, `!` needs you, `‖` paused, `»`
elsewhere, `×` retrying), name, phase, note, and at the right end six figures: `model·effort` (keep 1), `N
pending` (3), the month's spend `$0.42` (4), `SeatRow.warmth` (5; `warm` in the theme colour `claude`, `cold` in
`#5f87af`), the bar (6) and the context percentage `37%` (7); when the row is too narrow the figure with the lowest
`keep` leaves first (the numbers are those the code has; 2 was the branch, which is no figure of the row any more). The bar: 8 cells in a pane of at least 64 columns, 5 below; `floor(percent × cells / 100)` full cells
(`█`), at least one from 1%, never more than all, the rest `░`; no colour. The percentages are padded to the widest
of all rows, so the bars stand under each other. Bar and percentage are left out while `contextPercent` is null, the
word while `warmth` is `''`. A row is one `Button` that holds the mark and one `Text` for each run of one colour.
Under it, when `secondParts(row, <the pane's inner width>)` of `src/core/behind.ts` has a `lead` or a `sign`, a
second `Button` with the key `branch:<seat>`, plain, that holds one dim `Text` (cut at its end): two blanks and the
`lead` (`  …/W-3 · 3 behind`, or `  …/W-3 · 3 behind · ` in front of a sign), and behind it, where there is a
`sign`, a second `Text` with the sign: in the theme colour `warning` where `warn` says so (`core behind`, `core
?`), with no colour otherwise (`sync ordered`, `syncing`), and never dim. The button itself is dim only where it
holds no sign. A press on it calls `act.pick(seat)`, as a press on the row does. A button holds text side
by side only, so one button cannot hold both lines. The manager's row has such a line when its `head` is known; a
view-only pane draws it too.
Under the open row its detail, in this order: the pickers `model`, `effort` (a member
only), `compact at` (`default` or `40%`) and `limit` (`none`, `$5`, `$12.50`: the limit in force, never shortened);
the buttons `open` (while `SeatRow.canOpen`), one button whose word is `SeatRow.action` (`retry` and `resume` call
`act.run`, `pause` calls `act.pause(seat, true)`; none while the action is `''`), `stop`, `compact`, `clear` (a
member only, except `compact`), and last `sync` (`act.sync(seat)`) while `SeatRow.core.offer` is `sync`, or `no
sync` (`act.noSync(seat)`) while it is `no sync`: the pane decides neither, it draws what the row offers; the lines of its record and its figures, each label padded to 9 cells: `task` and
`last` (a member; left out while `''`), `branch` (`branch   crew/orders/W-3 · 3 behind origin/main · fetched
09:50`, on no branch `branch   none · 1a2b3c4`: the parts `branchParts(SeatRow.head, <the room behind the
label>)` and then `comparedParts(SeatRow.behind, clock)`; for the manager too, above `context`; left out while
`head` is null and `behind` gives no part; it is where the folder stands now, and may name another branch than
`changed`), `core` (directly under `branch`: `SeatRow.core.line` as one line, with no colour; left out while `core`
is null), `base` (under it: `SeatRow.coreBase` as up to three parts, the base's name, the numbers and `pull in
<folder>`, so that a part that does not fit goes under the one before; the folder is cut at its start to the room
of a line, never below 8 chars; left out while `coreBase` is null), `changed` (`3 files · crew/orders/W-3 · bff67ce`; a member; left out while
`files` is null, `1 file` for one) with the names under it, `context` (`███░░░░░  45% of 200k · warm 12m`: the bar,
the percentage, `of` the base, then `warm <warmMin>m`, `warm` alone while `warmMin` is null, or `cold`, then `next
prompt ~$3.68` while `nextUsd` is not null) and `spent` (`$0.42 this month · $1.10 in all`, always there). The parts
of `branch`, `changed`, `context` and `spent` that do not fit the pane go on in a line of their own, set in under the first;
every text of the record is drawn as its first line. Then its `owes` and `waits` lines (the manager with neither:
`nothing open`); its root;
and the path of its window script (`View.script` with `{name}` replaced; no line while it is `''`). The two paths are
clipped at their start, so a file's name stays. View only: the same detail without the pickers and the buttons.
Not run: the two colours were never looked at in a terminal, the block characters were never drawn on Windows, and
a row of more than two `Text`s side by side was only drawn by the test kit. The second line and the line `branch`
were only drawn by the test kit too: two buttons for one row, and where the focus goes between them, were never
looked at in a terminal. The second line is the only thing to press for the branch, and it opens the row; the pane
has no picker and no input for it. The sign of a core was only drawn by the test kit as well: the warning colour,
and whether a `Text` with a colour of its own inside a button that is dim would be drawn dim (which is why the
button is not dim where it holds a sign), were never looked at in a terminal.
A picker shows a value that is not in its list (set by hand) beside
the list. Element keys: `seat:<seat>`, `model:<seat>`, `effort:<seat>`, `compactat:<seat>`, `limit:<seat>`,
`open:<seat>`, `state:<seat>`, `stop:<seat>`, `compact:<seat>`, `clear:<seat>`, `sync:<seat>`, `nosync:<seat>`,
`hire`. A `hire` field ends the tab.
Work: one row per work item; an open one has `+20` and `close`. Mail: newest first, `HH:MM` on the machine's own
clock.
Harness (PROTOCOL 10, 15): one `Button` row for each `View.instructions` entry, `<id>  <whom>  <first line of the
text>`; from 48 columns the ids are padded at the left and whom at the right, so the texts stand under each other.
Whom is clipped at `max(8, floor(width × 0.4))` cells. The row whose id is `PaneUi.instruction` is open (an id
whose instruction was dropped opens nothing): whom whole and dim, only when the row clipped it; the whole text
wrapped by words to the inner width (its own line breaks kept, a word longer than a line broken inside); then the
button `drop` (`act.drop(id)`; none view only). No instruction: `no instructions`. Element keys: `tab:<tab>`,
`instruction:<id>`, `drop:<id>`. Not run: the row of four tabs takes 25 cells (16 before `harness`); a pane narrower
than that was never looked at in a terminal.
The same tab's hooks (PROTOCOL 10, 16): when `View.hooks` is not empty, one dim line `hooks` under the instructions
(the two are numbered apart), then one `Button` row for each entry, `<id>  <whom>  <kind> <when> <tool>  <run>`, cut
at the row's end. The ids and whom are padded over both lists together. The row whose id is `PaneUi.hook` is open:
whom whole and dim, only when the row clipped it; `<kind> <when> <tool> · <timeoutSec>s`, dim; `match <match>`, dim,
when it is not `''`; the whole command, wrapped by words; then the button `drop` (`act.dropHook(id)`; none view
only). Element keys: `hook:<id>`, `unhook:<id>`. Not run: these rows were only drawn by the test kit.

### `types/index.d.ts` — the state contract

Written. Self-contained by the engine's rule (no imports): it defines `Kind` (without `say` and `answer`), `Phase`,
`SeatRow`, `WorkRow`, `MailLine`, `InstructionRow`, `HookRow`, `View`, `PaneUi` and `PluginState.crew` = `{ view: Shaped<View |
null>; pane: Shaped<PaneUi>; nonce: Shaped<string> }` (atom tags `view-12`, `pane-5`, `nonce-1`; before `core` and `coreBase` `view-11`, before `behind` `view-10`, before the branch `view-9`, before hooks `view-8` and `pane-4`). A stored shape has a tag: a
changed `View`, `SeatRow` or `PaneUi` gets a new one, a value stored under an old tag reads as absent, and one test of the wiring pins the tag and the fields of a view
and of a row together. Under `view-12` a view has the 9 keys `halted`, `hooks`, `instructions`, `mail`, `office`, `product`,
`rows`, `script`, `works` (`instructions` and `hooks` are there, `[]`, in an office without a harness too), and a row the 35 keys `action`, `behind`, `branch`, `canOpen`, `commit`, `compactAt`, `contextBase`,
`contextPercent`, `contextTokens`, `core`, `coreBase`, `costUsd`, `effort`, `files`, `head`, `kind`, `last`, `limitUsd`, `model`, `monthUsd`,
`name`, `names`, `nextUsd`, `note`, `owes`, `paused`, `pending`, `phase`, `root`, `sessionId`, `task`, `waits`,
`warmMin`, `warmth`, `work`. `SeatRow` carries what the row and its open row are drawn from: `paused`, `monthUsd`,
`limitUsd`, `contextPercent`, `action`, `canOpen`, `compactAt`, and since `view-7`: `contextBase` (what the
percentage is a share of, in tokens; null when no window is known), `warmth` (`'warm' | 'cold' | ''`; `''` = no
request in its present conversation), `warmMin` (whole minutes since its model last answered, for a warm seat at
rest; null for a seat that is running, cold or without a word), `nextUsd` (the estimate of a cold seat's next
prompt in US dollars; null = no price), `task` and `last` (the two texts of its record; `''` = none, always `''`
for the manager), `files` (null = git was not asked or did not answer), `branch`, `commit` (`''` = none) and
`names` (git's words of the record), and since `view-10`: `head` (`{ branch: string; commit: string } | null`:
where its folder stands at this moment, read at every look, while the keys before it are of its last run; on a
branch `commit` is `''`; on no branch `branch` is `''` and `commit` the first 7 characters of the commit; null = not
known, or no repository: a custom member, an office that lies in none); and since `view-11`: `behind` (`{ state:
'number' | 'stale' | 'gone' | 'wait' | 'missing'; count: number | null; base: string; target: string; local:
boolean; remote: string; shallow: boolean; fetched: { at: number; daysAgo: number } | null; failed: { at: number;
daysAgo: number } | null } | null`: how far the branch its folder stands on is behind what it is compared with, as
the last look knew it. Null = nothing of this shows: the manager, a custom member, a member without a copy or
without a base, and a base of which it is not known yet what it follows. `state`: `number` = `count` commits (0 =
up to date); `stale` = the target is on a remote and was not fetched in the last 25 minutes; `gone` = the base's
branch is gone on the remote `remote`; `wait` = no number is there; `missing` = the base names no branch of the
repository. `count` is a number only with the state `number`. `target` is what it is compared with as a line
names it (`origin/main`; for a base that follows no remote the base's own name; `''` with `missing`); `local`: the
target is the local base itself; `remote`: the remote's own name, `''` for a local target. `shallow`: the
repository is a shallow clone. `fetched`: when the target was last fetched with success, by Crew or by the owner;
`failed`: when Crew's last fetch failed, if that was later; `at` in milliseconds, `daysAgo` in whole calendar days
(0 = today); both null for a local target, with `gone` and with `missing`); and since `view-12`: `core` (`{ state:
'behind' | 'current' | 'unchecked' | 'ordered' | 'syncing' | 'unknown'; count: number | null; target: string; local:
boolean; sign: '' | 'core behind' | 'core ?' | 'sync ordered' | 'syncing'; warn: boolean; line: string; offer: 'sync'
| 'no sync' | null; ask: { question: string; now: string | null; later: string; no: string } | null } | null`: the
member's core, which is its service document, against what its work is cut from (PROTOCOL 10 A sync of a member's
core). Null = no line, no sign and no button. `count` is a number only with `behind`. `sign` is what the second
line ends with and `warn` whether it stands in the warning colour; `line` is the text of the open row's line
`core`; `offer` is the button the office's own pane offers, and a pane that only looks draws none whatever it
says; `ask` is there exactly where `offer` is `sync`, and its `now` is null where no run of the member can start
now) and `coreBase` (`{ base: string; target: string; behind: number; ahead: number; pull: string; line: string } |
null`: how the owner's local base lies to the branch it follows, where the two differ; `behind` is what only the
target has, `ahead` what only the local base has, `pull` the owner's folder where the local base is behind and
that folder has the branch checked out, else `''`; `line` is the whole text of the open row's line `base`. Null =
no line: a local target, the two are level, or git has not said). The view carries these two as texts, because
the office words them and the pane decides nothing. `InstructionRow` = `{ id: number; whom: string; text: string }`: one
instruction as the pane lists it, `whom` as a line says it (`orders, ghost (no such seat)`), `text` whole.
`HookRow` = `{ id: number; whom: string; kind: 'guard' | 'help'; when: 'before' | 'after'; tool: string; match:
string; run: string; timeoutSec: number }`: one hook as the pane lists it (hooks are numbered apart from
instructions): `match` is `''` for none, `run` the command as one line, `timeoutSec` the seconds the command may
run. `View.hooks: HookRow[]`: the hooks in force, in the order of the office's copy; empty when there is none or the
copy's hooks cannot be read. Under
`pane-5`, `PaneUi` = `{ tab: 'team' | 'work' | 'mail' | 'harness'; seat: string; work: string; instruction: number;
hook: number }`: the tab, the seat and the work item whose detail is open (`''` = none), and the instruction or the
hook whose row is open (its id; 0 = none; never both); its start value is `{ tab: 'team', seat: '', work: '',
instruction: 0, hook: 0 }`. `View.script` is the
path of a member's window script,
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
    every 3 s; the status line is `waitingLine`. Each look hands `member.view` the session's own context
    (`$.session.usage()`; a reading that fails is `{ tokens: 0, window: 0 }`, so the warmth still reaches the row)
    and `busy`: a turn of the main loop is in progress.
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
  passes first. An inert session and Crew's own tools (`ownTool`: the five whole names) pass. A tool that only
  begins `mcp__crew__` and is none of them is not judged by the guard, as before, and goes on to the boss's hooks.
  Member: `member.guard(tool, args, cwd now)`; in a window a
  call that passed is also asked `changesFiles`, for the turn's line. Manager: `guardTool(office.guardCtx(cwd now),
  tool, args, real)` with `real` from `realPaths`; a path that cannot be resolved is judged as written. The mail-turn
  rule holds for the main loop alone (`e.agentId === undefined`): an agent the boss started keeps his authority while
  a mail turn runs beside it. A guard that throws denies in a member's session and is logged and passed in the
  manager's, unless the boss has put a guard hook on that tool for the manager's seat (`hooks.guarded(tool)`): then
  it denies there too, with the guard's text.
- `tool.call` on every tool, the same hook, behind the guard — the boss's hooks (PROTOCOL 16). `State.hooks` is the
  `Hooks` of the seat this session holds (`createHooks`), undefined in a session without a seat, where no hook runs.
  Made when the session becomes the manager (`seat: 'manager'`, `closed: false`, a line → `$.ui.log`) or a member
  (`closed: true`; a line → `appendHookLine` in a run the office started, `$.ui.log` in any other member session),
  dropped by `leave`. The order in the hook: `hooks.look()` before anything is judged; Crew's guard, and a call it
  denies starts nothing; `hooks.before({ tool, input, cwd }, true)` with `cwd` = `$.session.cwd()` at the call, else
  the folder the session started in; a `deny` is answered as `{ deny }`; `next(e)`; a call that was refused beneath
  (`ran.deny`) is answered as it is, and nothing runs after it; `hooks.after(call, ran.isError === true)`; with no
  note the very object `next` answered goes back, else `{ ...ran, context: [...(ran.context ?? []), ...notes] }`.
  A subagent's call passes the same hook (`e.agentId`), so the boss's hooks hold for it. The hook's `.catch` is the
  last resort: `whenBroken(next.called, member, hooks.guarded(tool))` → the result stands or the call goes on (`on`),
  `{ deny: CLOSED }` (`guard`: a member before the tool ran) or `{ deny: HOOKS_CLOSED }` (`hooks`: a tool the boss has
  a guard on). Nothing here changes a system prompt, a tool definition or a launch flag. Not run: a note as
  `context` read by a real model; a real subagent's call passing a hook of the boss's.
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
  `office.bossContext(fresh)` (the boss's instructions for the manager among them, PROTOCOL 15) appended to its
  `context`, then `entered()` or `dropped()` by what became of it. A member's own window (no office, a `Window`, not
  hosted), after the busy check: `member.instructed()`; when it answers, its `text` is appended to the prompt's
  `context` as one block and `entered()` is called unless the prompt was dropped; when it answers nothing, the
  prompt passes as typed. Then `member.arriving()` (PROTOCOL 14): its `text`, unless `''`, is a second block behind
  the instructions' own, and its `entered()` is called unless the prompt was dropped, for an empty text too. With
  neither due, and with an `arriving` whose text is `''` and no instructions, the prompt's `context` is not touched. A member's session with no window (started by hand with `-p`) attaches nothing: it has no
  turn line to say what it delivered. Not run: an instruction as context beside a prompt in a real window. `fresh`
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
  before asked for exactly one tool call (`State.alone`, taken from each step's `toolUses`) → `CLOSING_WORD`
  (`done`); `spentOut` →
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
  placed); `status`; `hire`, `fire`, `bring`, `set`, `fetch` (`office.fetch(<the word after it>)`: none, `on` or `off`),
  `sync` (`office.coreSync(<the name>, <every word behind the name>)`: no word, `later`, `done` or `off`; the usage
  line for anything else is the office's to say, and nothing is asked first),
  `pause`, `resume`, `run`, `stop` (`office.halt`), `talk`
  (`office.open`), `compact` (`compactAsked` for `manager`, else `office.compact`), `clear`, `budget`, `close`,
  `limit`, `spend`, `instruct` (`office.instruct(<the first word after it>, <the rest of the line as typed>)`: the
  first word is whom whatever it reads, so nothing after `instruct` is a command of its own), `instructions`,
  `uninstruct` (`office.uninstruct(<the word>)`), `hook` (`office.hook(<everything after the word, as typed>)`: the
  command keeps its quotes and its spaces), `hooks`, `unhook` (`office.unhook(<the word>)`) → the office's action,
  whose one line is the answer; anything else → the list of commands, which names the six before `status`.
- `ui.render` for the pane `crew` — reads the two atoms and calls `drawPane` with actions that change the pane atom
  (tab, open row; `pickInstruction` sets `instruction` to the id, or to 0 when that row is open, and `hook` to 0;
  `pickHook` the other way round: one row of the tab is open at a time) or call the office
  and toast its answer (`drop` → `office.uninstruct(String(id))`, `dropHook` → `office.unhook(String(id))`; neither asks first). `compact` and `clear` first ask (`confirmed`: `$.ui.ask`
  with `compactAsk` / `clearAsk`; only the first label goes on; a closed dialog (`dismissed`) says nothing, any other
  rejection is a toast `<seat>: not compacted: <askFailure>` / `<seat>: not cleared: …`). `sync` asks the question
  of the row as the pane drew it (`asked`: `$.ui.ask` with `SeatRow.core.ask.question` and `syncLabels`; a row
  without a question asks nothing), and orders what `syncPicked` says: `now` → `office.coreSync(seat, [])`, `later`
  → `office.coreSync(seat, ['later'])`, anything else and a closed dialog nothing; a question that could not be
  put is a toast `<seat>: not synced: <askFailure>`. `noSync` → `office.coreSync(seat, ['off'])`, with no question.
  What the office answers to either is a toast, and a transcript line too where the text names a command he can
  type (it holds `/crew `). `confirmed` is `asked` with two labels. `open` toasts the answer and,
  when the answer is the script's path, also logs it (a toast clips). `viewOnly` is passed for every session that
  runs no office and for one whose view is halted with `OFFICE_ELSEWHERE`.
- Drawing: whenever the office says something changed, its view is written to the `view` atom when it differs from
  the last one written, and `statusLine(view)` goes to `$.ui.status`. A member's window writes the view it read
  itself to the same atom.
