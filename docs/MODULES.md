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
  Those of submanagers and of the memory (PROTOCOL 21 and 22) stand in `tests-modules/`: `claude plugin validate` looks at
  the types of what the hooks module imports and of everything in `tests/`, and does not look at all above 8 MB. The
  runner finds a test in any folder; `tsconfig.json` names the folders for `tsc`.
  Gates from the repo root: `npm run gates` (= `claude plugin validate .` · `npx tsc -p .` · `claude plugin test .`).
- Comments say what the code cannot: the rule implemented (PROTOCOL section) or the platform fact behind a line.
  User-facing strings are short and literal: labels, actions, numbers. No explanatory copy in the UI.

---

## Core (pure)

### `src/core/paths.ts`, `src/core/text.ts` — exist. Read them for the style.

Helpers of `text.ts` that the books and the pane rest on: `usd(amount)` (`$0.42`, how every amount is shown) and
`limitText(limitUsd)` (`none`, `$5`, `$12.50`: a limit as it is typed, never shortened), `tokensText(n)` (`200k`, `1M`) and
`localMonth(ts, offsetMin)` (`YYYY-MM` of a moment in a zone `offsetMin` minutes east of UTC: the calendar month spend
is counted in; the zone itself is read in `src/io/sys.ts`). `localDay(ts, offsetMin)` is `YYYY-MM-DD` on the same
calendar, and `''` for a time that is none (0 too): the day in the block a new conversation reads (PROTOCOL 7).
`andList(names)` is `payments, orders and tax`. `stopped(text)` ends a sentence with a full stop, unless it ends with a quote that has one.
`hash16(text)` is 16 hex digits that tell texts apart (two FNV-1a runs; not for secrets): the digest of a list of
instructions (`harnessDigest`) and the name of a row's file in the registry are made with it.
Two readings of `paths.ts` that hold on Windows alone (PROTOCOL 1): `expandHome(p, home)` under a Windows home reads
`/c/x` and `/mnt/c/x` as `C:\x`, and `resolve(cwd, p)` reads a `p` that starts with one slash as the root of the
drive `cwd` stands on.

### `src/core/types.ts` — the shared shapes

Plain JSON data and function types; nothing in it imports the engine. The shapes the pane draws (`Kind`, `Phase`,
`SeatRow`, `WorkRow`, `MailLine`, `InstructionRow`, `HookRow`, `RightsRow`, `RefusedRow`, `GearRow`, `NoteRow`,
`BookRow`, `LatestRow`, `OpenBook`, `View`, `KeptName`, `PaneUi`)
live in `types/index.d.ts` and are passed on from here.
Constants: `MANAGER`, `BOSS`, `OFFICE`, `ONBOARD` (the pseudo work id of the onboarding order), `PLUGIN`. Fields a
builder would not guess:

- `CrewFile.dayExtra?` — added to the budget of every `day:` scope (`/crew budget today +n`); absent = 0.
- `CrewFile.prices?: Record<string, Price>` — the boss's own prices by the start of a model's id, always in US
  dollars: an entry wins over the mod's for the same key (`src/core/prices.ts`), and a key the mod does not know adds
  a model. Absent = the mod's table alone. `Price` = `{ input, cacheWrite, cacheRead, output }`: US dollars for a
  million tokens; `cacheWrite` is the rate of an entry that lives one hour (the five-minute rate is not kept).
- `Modules` = `Record<string, string[]>` (PROTOCOL 21): each submanager with the members of its module, as
  `.crew/modules.json` holds it. A name without a seat is a module that is gone. `CrewFile.modules?` — read from that
  file with every load and never written into `crew.json` (an older Crew would drop it). Absent: no submanagers, or the
  file cannot be read. Nobody looks into it but `src/core/circles.ts`.
- `OpenItem.deliveredAt?` — when the recipient's model read it. `handedAt?` — start of the first run that carried it,
  even one that failed; `deliveredAt` is never later than this. `state?` and `stateAt?` (order only) — the latest
  report on it said `blocked` or `partial`, and when that report was written. `replaces?` (order only) — ids of the open
  orders this one replaced, oldest first, back to the newest one the member had read.
- `Action` — `run`, `compact`, `manager`, `write`, `remind`, `drop`, `pass`, `tell`, `synced`, `compacted`. `drop {
  seat, ids }` takes envelopes out of a seat's queue unread: their recipient is gone, or their item is no longer open.
  `pass { seat, ids }` gives the manager what a submanager did not answer or cannot (questions, `blocked` reports).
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
- `Member.dev?: true` — the member Crew adds itself, to change Crew's own code (PROTOCOL 17). Found by this mark
  (`devOf`), never by its name.
- `MemberSettings.may`, `.skills`, `.servers`, `.plugins` (PROTOCOL 19) — what the member may do as far as that differs
  from the start of its kind, and the names assigned to it (`['*']` = every one). Nobody reads them but
  `src/core/config.ts`: everything else asks `rightsOf`. They took the place of `push`, `mcp` and `userSettings`.
- `SeatStats.refused?: RefusedRow[]` (PROTOCOL 19) — what was refused to a member, newest first, one row for each
  `need`, at most 8. `.refusedTold?: Record<string, number>` — by need, the count the manager was last told of under a
  report of the member's; absent = none. `.refusedAt?: number` — the time of the newest line of the seat's file that is
  in the books: a row goes long before its line leaves the file. `Runtime.hosts?` = seat → the server its repository lies on (`GitHub`, `Azure DevOps`; not named:
  another one, none, or not looked at yet). `Runtime.later?` = seat → what a member with an open session has from its
  next start only, as it is typed. Both in memory only.
- `MemberSettings.limit` (US dollars a month, `null` = none) and `.compactAt` (a whole percentage 10 to 95, `null` =
  the team's growth rule alone). `CrewFile.manager.limit?` / `.compactAt?` (absent = none), `CrewFile.manager.ask?: false`
  (there only where the boss turned the questions off that stand before the manager's commands; absent = they ask),
  `CrewFile.terminal?` (how a
  terminal is started for a window; absent = the platform's own way).
- `Envelope.ride?` — the office's note about work the boss did with a member himself; outside every count.
- `Envelope.quiet?: true` — written by the office alone: it wakes nobody and is outside every count. `.said?` — of an
  order, what the boss typed that it goes back to, at most 4,000 characters. `.below?: Below[]` (`{ seat, status, first,
  file }`) — of a submanager's report, what its members reported to it in that item. `.passed?` — the submanager that
  did not answer it. The last two and `quiet` are read from the office's outbox and books alone; `said` stands on a line
  of a submanager's too.
- `SeatStats.notesSeen?: { sessionId, digest, at }` (PROTOCOL 22) — what the seat's conversation has read of the memory
  (`notesDigest`), and when. Absent: nothing, and its next prompt has all of it. `.notesBefore?` — the manager's seat
  only: the conversations before that one, at most 20.
- `HostFile.stood?` = member → `{ lead, was }` (PROTOCOL 21): whom each member under a submanager, or that was under
  one, stands under, and stood under before. `.talks?` = `<seat>:<mark of the talk>` → the work item the office opened
  for it.
- `WindowLine.notes?`, `.notesAt?`, `.asked?` — the digest of what the turn's prompt, or a compaction since the line
  before, gave the conversation of the memory, when that was read, and the proposals it told of.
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
  `HARNESS_UNKNOWN` once that conversation was compacted); for a member with a second half behind a `#`, the hash of
  what it was told it may do (PROTOCOL 19). Set where the prompt that carried them was read: a
  run that ended well, a prompt of the manager that entered, a turn in the member's own window. A run that failed after
  its model had answered leaves `harnessForgotten` of what headed its mail, each half it carried as `?`. Absent: that
  conversation holds neither. `SeatStats.harnessBefore?: { sessionId, digest }[]` — the manager's seat only:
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
- `WindowBeat` = `{ sessionId, at, open, later?, from? }` (`later`: what works from that window's next start only, as it is typed;
  absent where there is nothing, and from an older Crew; `from`: the conversation a window that was moved went on from), `WindowLine` (one turn the boss had in a member's window), `Platform` =
  `windows | mac | linux | wsl`. `WindowLine.harness?: string` — the turn's prompt gave the conversation the boss's
  instructions, or what the member may do: the digest `harnessDelivery` gave with it, `''` when it was told that
  everything was taken back; absent (which is not `''`) when the prompt carried nothing of them. `WindowLine.arrival?: true` — the turn's prompt was the first of a
  new conversation, and the window gave it what a new one is given (the service document and what the conversation
  before left, as far as there was either; also when there was neither). The office then gives that conversation
  neither again. Absent on every other line; never `false`.
- `Sys.storeGet(key)`, `.storeSet(key, value)`, `.storeEnsure(key, value)`, `.storeKeys(prefix?)` — the registry
  (PROTOCOL 2; `src/io/registry.ts`). The names are from when the rows lay in the engine's store. `storeGet` answers
  undefined for no row and rejects for one that cannot be read. `storeEnsure` writes the row unless the registry's own
  file holds exactly this value, and answers whether it wrote: `storeGet` cannot tell that, since it answers with an
  older Crew's row too. `storeKeys`: every key, or those that start with `prefix` (asked by `/crew open` with no
  name, and where a member or a crew goes). `Sys.storeDrop(key)` takes a row away, its file too; false when the file is
  still there.
- `Sys.look(path)` and `Sys.there(path)` — what a folder holds, and whether something lies at a path, for whoever deletes:
  undefined where the machine refuses to say. `list` and `real` answer a refusal like a path that is not there.
- `Sys.create(path, text)` — writes the whole file where nothing lies; false when something does. Of two callers one
  makes it, in whatever process they are: how a note gets its number.
- `Sys.remove(path)` — takes away one file or one empty folder; false when nothing was removed, never a rejection.
  `Sys.rename(from, to)` — one regular file in one step, over one that is there; rejects when it cannot.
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
- `Sys.claude: { folder: string; file: string } | undefined` — where Claude Code keeps what is the boss's own: the
  folder with their skills, and the file with their MCP servers. `CLAUDE_CONFIG_DIR` moves both; undefined when neither
  that nor the home folder is known.
- `Sys.sshEnv(): Promise<{ command?: string; program?: string }>` — what this process's environment says about the
  ssh program git starts: `GIT_SSH_COMMAND` as `command`, `GIT_SSH` as `program`; one that is unset or empty is left
  out. Read at each call, with no process.
- `Runtime.behind?: Record<string, BehindFacts>` — what the last look knew of how far each seat with a base is
  behind (`BehindFacts` of `src/core/behind.ts`); a seat that is not named is compared with nothing. Memory only;
  absent = nobody has looked. `Runtime.heads` beside it is the branch each seat's folder stands on.
- `SeatRow.paused` — the boss's own hold, whatever the phase says. `SeatRow.monthUsd`, `.limitUsd`, `.contextPercent`,
  `.action`, `.canOpen`, `.compactAt`, `.asks` (the manager's row alone: `crew.manager.ask !== false`) — what the row and the details are drawn from; so are
  `.contextBase`, `.warmth`, `.warmMin`, `.nextUsd`, `.task`, `.last`, `.files`, `.branch`, `.commit`, `.names`,
  `.head` and `.behind` (each is described at `types/index.d.ts` below). `View.instructions: InstructionRow[]` — the instructions in
  force, for the pane's tab `Instructions`; `[]` when there are none. `View.hooks: HookRow[]` — the hooks in force, for
  the tab `Hooks`; `[]` when there are none or the copy's hooks cannot be read. `View.script` — the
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
export const SERVICE_DEFAULTS: MemberSettings // sonnet, medium, auto, LEAN_TOOLS, may {}, no skills, servers or plugins, autocompact '200k', limit null, compactAt null
export const CUSTOM_DEFAULTS: MemberSettings  // the same with tools null
/** What a submanager has of its own (PROTOCOL 21): `opus`, `high`, the tools to read, search and write its own texts, and `run`, `web` and `agents` off. */
export const SUB_SETTINGS: Partial<MemberSettings>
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
/** Any JSON → a complete CrewFile (a missing or wrongly typed field takes its default); undefined when it is not an object with `v: 1` and a product. A product name that is no valid name is read as its nearest safe form (`safeName`). For a member with `source`, and for a custom member whose desk is its own folder, `worktree` and `root` are worked out from `office` (read with no office, such a member stays only when the file names a root). A member is dropped when it lacks name or sessionId, when its name is no seat name or is taken by an earlier member, when its `owns` names a path outside the repo, or when its root breaks a rule a hand edit could break (PROTOCOL 1 Roots). `base` is read as none when it holds anything a shell reads as more than a name; `bring` keeps only `relPath`s; `manager.limit` is kept when above 0, `manager.compactAt` when it is 10 to 95, `terminal` when it is a list of non-empty words. A work item with an unusable or repeated id is dropped. The three switches of an older file (`push`, `mcp`, `userSettings`) are read as what they gave (PROTOCOL 19, The data), as long as the entry does not hold the newer keys; the defaults' own are read only where they are a choice of the boss's. A tag that is missing, malformed or held by an earlier member is made again; `nextWork` is raised above every `W-<n>`; `dayExtra` is kept when it is 1 or more. `prices` is carried when at least one entry of it is whole (four numbers, none below 0; the key trimmed): an entry that lacks a figure is left out, never filled in, since a rate read as 0 would price a prompt at nothing. */
export function normalizeCrew(raw: unknown, office?: string): CrewFile | undefined
/** A member's own overrides over the defaults of its kind; `null` is a value of its own. `limit` and `compactAt` follow the same rule. */
/** What a member falls back to for a setting it has no value of its own for: the defaults of its kind; the member that changes Crew falls back to what it came with, and so does a submanager for what stands in `SUB_SETTINGS`. */
export function defaultsOf(crew: Pick<CrewFile, 'defaults' | 'members' | 'modules'>, member: Pick<Member, 'name' | 'dev' | 'kind'>): MemberSettings
export function effective(crew: CrewFile, member: Member): MemberSettings
/** Why a typed amount cannot be the value of this setting, in the words of its command; undefined where it can. */
export function amountRefusal(key: 'limit' | 'compactat', text: string): string | undefined
/** What a member may do and what is assigned to it (PROTOCOL 19), every permission with a yes or a no: the start of its kind, the kind's default, its own. `edit`, `run`, `web` and `agents` begin with the tool list where the boss set one by hand; over a list of the member's own, what was given to everybody does not come back, and what was taken from everybody stays off. What everybody but this file reads. */
export function rightsOf(crew: CrewFile, member: Member): Rights
/** What a member's own tool list holds and the member may not all the same, since it was taken from everybody: for the line behind `/crew set <name> tools=…`. */
export function listedOff(crew: CrewFile, member: Member): PermissionId[]
/** `service` or `custom`: whose start and defaults a member has. The member that changes Crew counts as `service`. */
export function rightsKind(member: Pick<Member, 'kind' | 'dev'>): 'service' | 'custom'
/** The same, or `sub`: a submanager starts with less than a custom member, and only the positions tell the two apart. */
export function startKind(crew: Pick<CrewFile, 'members' | 'modules'>, member: Pick<Member, 'name' | 'kind' | 'dev'>): StartKind
/** What a command changed for one member. `items`: what it has now and had not, or the other way round; empty when nothing changed. `still`: what had come along and stays (`deny`). `stuck`: names it has with something wider (`deny`). `cold`: its next prompt reads nothing of what is cached (`launchKey` differs). */
export type RightsStep = { name: string; items: Item[]; still: PermissionId[]; stuck: Stuck[]; cold: boolean }
/** `/crew allow` and `/crew deny`, and the pane's press, on the crew. The names in `grants` are found already (`src/core/gear.ts`). `all`: the defaults of both kinds and every member; `allow` leaves the member that changes Crew as it was, `deny` takes from it too. A name that is no member, and `manager`, are an error, and nothing is changed. Only what differs from the member's kind is written. */
export function changeRights(crew: CrewFile, verb: 'allow' | 'deny', grants: readonly Grant[]): { crew: CrewFile; steps: RightsStep[] } | { error: string }
/** What the members of a crew.json from before the catalog had and have no longer (custom ones by default; one with a repository the plugins, and with the tool `Skill` the skills, that came with the boss's settings), as the words for `/crew allow`; for the one line at the first start. `raw` is the file as it parses. Undefined for a file that knows the catalog. */
export function lostRights(raw: unknown): { name: string; words: string[] }[] | undefined
/** What a seat may spend in one calendar month, in US dollars; null when it has no limit (and for a name that is no seat). A member's is its effective setting; the manager's is `crew.manager.limit`. */
export function limitOf(crew: CrewFile, seat: string): number | null
export function findMember(crew: CrewFile, name: string): Member | undefined
export const DEV_NAME = 'crew-dev', DEV_JOB = 'Crew itself'
/** The member that changes Crew itself, by its mark; undefined in a crew that has none yet. `normalizeCrew` gives the mark back to a custom member with that name (`crew-dev`, `crew-dev-<n>`) and that job, and keeps it on the first one only. */
export function devOf(crew: CrewFile): Member | undefined
/** The product's team: every member but that one. It is what `all` means, and whom the members know of. `effective` passes the defaults of the crew by for it as well. */
export function teamOf(crew: CrewFile): Member[]
/** Adds it at the end of the roster: a custom member at its desk, with settings of its own; the first of `crew-dev`, `crew-dev-2` … that nobody has or had. */
export function addDev(crew: CrewFile, input: { office: string; sessionId: string; now: number }): { crew: CrewFile; member: Member } | { error: string }
/** A new submanager with an empty module, at the end of the roster: a custom member at its own folder, with `SUB_SETTINGS`. The crew that comes back has the positions too. The name of a module that is gone is given again, with another tag. */
export function addSub(crew: CrewFile, input: { name: string; office: string; sessionId: string; now: number }): { crew: CrewFile; member: Member } | { error: string }
/** What a submanager may touch beside its own folder, as the guard takes it (`GuardCtx.lead`): it reads the folders of its members and of whoever has open work from it, the work items it has a part in, and `work/modules`; it writes `work/<W>/modules/<its name>`. Undefined for any other seat. */
export function leadPlaces(crew: Pick<CrewFile, 'members' | 'modules'>, ledger: Pick<Ledger, 'open'>, office: string, seat: string): { reads: string[]; writes: string[] } | undefined
/** `Crew: `: how the title of a wish begins, which tells it from any other work item. */
export const WISH_TITLE: string
/** `<product>-<when the crew was made>/<work>`: the name of a wish in the store, which all offices of the computer share. Two crews may bear one product name, and one that is made anew counts its work from W-1 again. */
export function wishName(crew: Pick<CrewFile, 'product' | 'createdAt'>, work: string): string
/** `manager` or a member. */
export function isSeat(crew: CrewFile, name: string): boolean
/** Whether `name` has the shape of a seat name (PROTOCOL 1 Names). It says nothing of who is on a team: `manager` and `all` have it too. */
export function seatShaped(name: string): boolean
/** undefined when `name` can be a new seat (PROTOCOL 1 Names): also not a retired name, not that of a module that is gone, and none of `shared decision decisions notes module modules`, which the commands read as words (a member that has such a name already keeps it). Else one line saying why. */
export function seatNameError(name: string, crew: CrewFile): string | undefined
/** The same for a new submanager, which may have the name of a module that is gone. Asked before the module is opened. */
export function subNameError(name: string, crew: CrewFile): string | undefined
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
/** The crew as crew.json holds it in the office `office` (what `saveCrew` writes): a member that works in a copy without `root` and `worktree`, a custom member at its own desk without `root`. They follow from the office the file lies in. Both defaults also say `push`, `mcp` and `userSettings` `false`, for an older Crew that reads the file. Without `modules`, and a submanager with every one of `SUB_SETTINGS`, since an older Crew runs it as a custom member and these alone keep it from a shell. */
export function storedCrew(crew: CrewFile, office: string): Record<string, unknown>
/** Notes a file the boss had copied into a member's copy, so that it is copied again when the copy is made anew. Once per file. Refuses an unknown member, one that has no copy, and a name that is no `relPath`. */
export function addBring(crew: CrewFile, name: string, file: string): CrewFile | { error: string }
/** Removes the member and records its name and tag in `retired`. Who stands under a submanager is settled before (`ended` of `src/core/circles.ts`). */
export function removeMember(crew: CrewFile, name: string): CrewFile | { error: string }
export type MemberPatch = { [K in keyof MemberSettings]?: MemberSettings[K] | 'default' } & { paused?: boolean; drop?: readonly PermissionId[] }
/** Sets overrides; `'default'` removes one. `may` is joined with what the member has, id by id; `drop` names permissions that go back to the start of its kind; a new tool list takes the member's own yes or no for the four permissions of tools away, but for a yes to a tool the list holds. Refuses an effort outside EFFORTS, an unknown member, and a value that could not be one argv word. */
export function setMember(crew: CrewFile, name: string, patch: MemberPatch): CrewFile | { error: string }
/** `/crew set <name> base=<branch>`: the member's base is `base` from here on. `No member named <name>.` for an unknown name, `<name> has no copy` for a member without `source` or `worktree`, `"<base>" cannot be a base` for a name `baseOf` does not give back as it is, or `''`. Whether the name is a branch of the repository is the caller's to ask git. */
export function setBase(crew: CrewFile, name: string, base: string): CrewFile | { error: string }
/** `/crew limit`: `who` is a member (its own value; `default` removes it), `manager` (its limit; `default` and `none` both remove it) or `all` (the default of both kinds of member, not the manager's; `kept` names the members whose own value stands before it). `word` is an amount (`5`, `$12.50`: digits with at most two decimals, above 0), `none` or `default`. Anything else: `usage: /crew limit <name|manager|all> <usd|none|default>`. */
export function setLimit(crew: CrewFile, who: string, word: string): { crew: CrewFile; kept: string[] } | { error: string }
/** `/crew set <name|manager> compactat=<n|default>`: a member's own value (`default` removes it), or `crew.manager.compactAt` (`default` and `none`: the engine's own autocompact decides). Not a whole percentage from 10 to 95: `compactAt is a whole percentage from 10 to 95, or default.` */
export function setCompactAt(crew: CrewFile, who: string, word: string): CrewFile | { error: string }
/** `/crew set manager ask=on|off`: `crew.manager.ask`, `false` where it is off and not there where it is on. `normalizeCrew` reads it with the reader of the typed word; what cannot be read is on. */
export function setAsk(crew: CrewFile, on: boolean): CrewFile
/** `model=opus effort=high`, `model opus`, `mode=acceptEdits`, `tools=default`, `autocompact=150k`, `limit=5` (`none`, `default`), `compactat=40` (also `compact-at`, `40%`, `none`, `default`), `paused=true` → a patch. `compact` and `autocompact` mean the engine's flag. The switches from before the catalog are still read: `push=on` gives `may.push`, `push=off` shuts all nine permissions of the remote side, `mcp=` is `servers`, `user=` is `may.settings`. */
export function parseSet(words: string[]): { patch: MemberPatch; ask?: boolean } | { error: string }   // `ask`: the manager's switch, beside the patch; `ask=default` is on
export function openWork(crew: CrewFile, title: string, now: number): { crew: CrewFile; work: Work } // id `W-<nextWork>`
export function closeWork(crew: CrewFile, id: string, now: number): CrewFile | { error: string }
export function workOf(crew: CrewFile, id: string): Work | undefined
/** An open work item, or `onboard`: what the `work` of an envelope may name. */
export function isOpenWork(crew: CrewFile, id: string): boolean
/** Message budget of a scope: policy.workMessageBudget plus the work's extraBudget (a `day:` scope: plus `dayExtra`, 0 by default). */
export function budgetOf(crew: CrewFile, scope: string): number
/** Adds to a work's extraBudget; for a `day:` scope to `dayExtra`, which holds for every day. Refuses an unknown or closed work item and an amount that is not a whole number above 0. */
export function raiseBudget(crew: CrewFile, work: string, extra: number): CrewFile | { error: string }
/** The tools a member is started with (PROTOCOL 19): `only` its list, less those of what it may not do, plus those of what it may, plus `Skill` where a skill or a plugin is assigned; `without` for a member with the engine's whole set. The same rights give the same bytes. */
export function toolsOf(settings: MemberSettings): { only: string[] } | { without: string[] }
/** What the office laid ready for one start (`src/io/kit.ts`), as the flags name it. `file` = `CREW_KIT`; `settings` = `--settings`; `servers` = the boss's own file for `--mcp-config`, absent when none of those is assigned; `strict` = `--strict-mcp-config`; `dir` = the folder the skills were copied below, for a member that is not given its own folder anyway. */
export type Kit = { file: string; settings: string; servers?: string; strict: boolean; dir?: string; copied?: boolean }
/** PROTOCOL 8. `claude` is the resolved executable as argv prefix. No free text in argv. Every start has a `kit`; without one (a call that only asks for the flags) no MCP server is started. */
export function launchArgv(input: { claude: string[]; crew: CrewFile; member: Member; pluginRoot: string; office: string; fresh: boolean; change?: string; kit?: Kit }): { argv: string[]; env: Record<string, string> }
/** The command of a member's own window: the flags of `launchArgv` (called with `fresh: false`) less the headless ones (`-p`, `--input-format`, `--output-format`, `--verbose`, `--permission-prompts`, each with its value) and less `--resume <id>`: the script adds the conversation itself. Built from `launchArgv`, so the two lists cannot drift apart (a test holds them together). Its settings file is the kit's own for a window, which the fullscreen layout stands in too: the engine reads one such file. `env`: `CREW_KIT` and `remoteEnv(…, true)`; no `CREW_SEAT`, `CREW_OFFICE` or `CREW_RUN`. */
export function windowArgv(input: { claude: string[]; crew: CrewFile; member: Member; pluginRoot: string; office: string; kit?: Kit }): { argv: string[]; env: Record<string, string> }
/** What git, `gh` and `az` read from the environment of a member's session, by what it may do (PROTOCOL 19, the table of the environment). `window`: the boss sits there, so in one that may push git may ask for a password. */
export function remoteEnv(rights: Pick<Rights, 'may'>, office: string, window: boolean): Record<string, string>
/** Counted up whenever the rules every member is started with or the texts of its tools change; part of `launchKey`. A test holds it to those texts. */
export const START_STAMP = 3
/** What decides the start every request of a seat has in common (PROTOCOL 12 The launch key), as one plain text of seven parts joined by `|`: the model, the effort, the tools (`toolsOf`; for the engine's whole set those left out beyond the usual, each behind a `-`), the servers, `user` or nothing, the plugins, `s<START_STAMP>` (`sonnet|medium|Bash,PowerShell,Read,Edit,Write,Glob,Grep||||s3`); a setting that is `null` is written as nothing, as `launchArgv` leaves its flag out. A skill more or less is not in it: only the first one changes the tool list (`Skill`). Two runs with the same key send the same system prompt and tools to the same model. Call it with `effective(crew, member)`. Not run: that these are all the cached start depends on (an update of Claude Code between two runs changes it too). */
export function launchKey(settings: MemberSettings): string
/** The folders a member is given beside the one it starts in: `kit.dir`, else its folder in the office where it works in a copy; a submanager besides `members`, `work` and every member's root outside the office. They stand in the start of its conversation, so it is given everybody's and a move changes nothing; which of it is its to read is the guard's to say. A run names them with `--add-dir`, any window but one of `dirsByFlag` in its settings file (`kitSettings`, `folders`). */
export function extraDirs(office: string, crew: Pick<CrewFile, 'members' | 'modules'>, member: Member, kit: Pick<Kit, 'dir'> | undefined): string[]
/** A window has the flag too where skills were copied below such a folder (`kit.copied`) and the member does not start in it: the flag alone loads them. */
export function dirsByFlag(office: string, member: Member, kit: Pick<Kit, 'copied'>): boolean
/** Rows of `claude agents --json`; undefined when the text is not a JSON array (warning lines before the array are skipped). Only rows with a string `sessionId` are kept. */
export function parseAgents(stdout: string): { sessionId: string; kind: string; pid?: number; name?: string; status?: string }[] | undefined
```

`launchArgv` order: `[...claude, '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
fresh ? '--session-id' : '--resume', sessionId, '-n', '<product>-<name>', ('--model', m)?, ('--effort', e)?,
('--add-dir', ...extraDirs(office, crew, member, kit))? (a member that works in a copy: its service document lies one
folder above its start folder; any member whose kit names a folder; a submanager), '--permission-mode', mode,
'--permission-prompts', 'none', '--plugin-dir', pluginRoot, '--no-chrome' (no browser integration: a window started
without it did not share the runs' prompt cache), ('--tools', list) | ('--disallowedTools', list),
('--setting-sources', 'project,local')?, ('--mcp-config', kit.servers)?, ('--strict-mcp-config')?, ('--settings',
kit.settings)?, ('--autocompact', n)?]`. The two lists are `toolsOf(settings)`. env: `CREW_SEAT`, `CREW_OFFICE`,
`CREW_RUN` = the member's session id (the mark everything
the run starts inherits, `src/io/procs.ts`), `CREW_CHANGE` = `change` when it is given (the wish the run works on),
`CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: '1000'`, `CREW_KIT` = `kit.file`, and what `remoteEnv` gives:
- `GIT_TERMINAL_PROMPT: '0'` and `GCM_INTERACTIVE: 'never'`, but not in a window that may push;
- `GH_TOKEN` and `AZURE_DEVOPS_EXT_PAT`, both `'crew-no-push'`, while no permission of the remote side is on;
- pairs of `GIT_CONFIG_KEY_<n>` and `GIT_CONFIG_VALUE_<n>`, counted in `GIT_CONFIG_COUNT` (absent when there is none):
  for a member that may not push `'url.crew-no-push://blocked/.pushInsteadOf'` with `'https://'`, `'http://'`,
  `'ssh://'`, `'git://'`, `'git@'` (git reads each pair as config and rewrites the push URL of that remote form to a
  scheme no transport handles: `git push` exits 128, fetch is untouched); for one with `push` and not `push-any`
  `'push.default'` with `'nothing'`; for an office on Windows (`office` stands under a drive letter or on a share)
  `'core.longpaths'` with `'true'`.

A seat belt, not a wall (PROTOCOL 8). `windowArgv` gives the same with `window` true.

### `src/core/circles.ts` (PROTOCOL 21) — who stands under whom, and what follows from it

Pure; imports the shapes alone. `config.ts`, `ledger.ts` and `policy.ts` import it. Everything is worked out from
`CrewFile.modules` and the open items each time it is asked: a move writes one thing and can be taken back without a
trace.

```ts
export const ALL = 'all'                                              // whom a note or a decision for everybody names
// positions. `Crew` = the members and the modules
export function isSub(crew: Crew, name: string): boolean              // a custom member, never `crew-dev`, that the positions name
export function subsOf(crew: Crew): string[]                          // in the order of the team, like every list here
export function leadOf(crew: Crew, name: string): string              // the first submanager that lists it, else `manager`
export function leadName(lead: string): string                        // `the manager`, or the name
export function workersOf(crew: Crew): string[]                       // the members that do the work: no submanager, not `crew-dev`
export function membersOf(crew: Crew, lead: string): string[]         // directly under it
/** The file of positions made sound for this crew: each member under one submanager, no submanager in a list. The list of a module that is gone stays as it is. Undefined: this is no such file. */
export function readModules(raw: unknown, crew: Crew): Modules | undefined
export function put(crew: Crew, names: readonly string[], to: string): Modules     // they stand under `to` now
export function opened(crew: Crew, name: string): Modules             // a new module, empty; an old one of that name gives its list up
export function ended(crew: Crew, name: string, to: string): Modules  // `to` takes its members over; the name keeps the list
// notes and decisions
/** `for`: names of members and submanagers, or `all`; of a shared note the first name is its list. `had`: whom a decision of the boss was given to on its day. */
export type Kept = { what: 'shared' | 'decision' | 'proposal'; for: readonly string[]; had?: readonly string[] }
export function meant(crew: Crew, name: string): string[]             // the members a name in `for` stands for now
export function keeperOf(crew: Crew, item: Kept): string              // the submanager of the one module it is about, else the manager
export function listFor(crew: Crew, whom: readonly string[]): string  // the list a note for these goes into; asked once, on the day it is written
export function sharedFor(crew: Crew, whom: readonly string[]): string[]   // `for` of a shared note: its list, then the names besides
/** Whether a seat is given it. A member that still works for a submanager is given that module's too. Not asked about the manager, who opens everything. */
export function isGiven(crew: Crew, ledger: Pick<Ledger, 'open'>, seat: string, item: Kept): boolean
export function hadBy(crew: Crew, ledger: Pick<Ledger, 'open'>, item: Kept, replaced?: Kept): string[]
export function staysBehind(item: Kept, seat: string, module: string): boolean     // a decision that does not go along with a member that leaves the module
// work. `Books` = the open items
export function giverOf(item: Pick<OpenItem, 'from'>): string         // the office's own order counts as the manager's
/** Who gets a report or a question of this seat: whoever gave the piece, else whom it stands under. Never a seat that leads no module any more. */
export function superiorOf(crew: Crew, ledger: Books, seat: string, work: string | undefined): string
/** Why `from` may not order `to` in this item, with what to do instead. `able`: whether a submanager can run now; the manager steps in for one that cannot. */
export function orderError(crew: Crew, ledger: Books, from: string, to: string, work: string, able: (seat: string) => boolean): string | undefined
export function unsaid(ledger: Books, giver: string, work: string): string[]       // who has an order from it there and has reported nothing
export function stillWork(ledger: Books, work: string): string[]                   // the same of everybody's orders: who a close names
export type Passed = { id: string; seat: string; work: string; from: string; to: string }
/** These orders are led by `to` from now on, and the open questions about them go there as new ones. The orders keep their ids. */
export function passOn<T extends Books>(ledger: T, ids: readonly string[], to: string): { ledger: T; passed: Passed[] }
export function askInstead<T extends Books>(ledger: T, ids: readonly string[], to: string): T   // the same for questions alone
export function goesAlong(crew: Crew, ledger: Books, sub: string, work: string): string[]       // the manager's orders to its members there: they go with its first part
export function gaveOf(ledger: Books, seat: string): OpenItem[]
export function needsPart(crew: Crew, ledger: Books, seat: string, work: string): boolean       // a submanager without an order of its own in an item it leads work in
```

### `src/core/permissions.ts` (PROTOCOL 19) — the catalog, what a member has, and the words for both

Which command needs which permission is `src/core/remote.ts`; what refuses a call is `src/core/guard.ts`.

```ts
export type PermissionId = 'edit' | 'run' | 'push' | 'push-any' | 'read-remote' | 'pr' | 'merge' | 'issues' | 'pipelines' | 'publish' | 'admin' | 'web' | 'agents' | 'settings'
/** `label`: what stands behind "may". `not`: what stands behind "You may not" where a member is refused it (the label with `or` for `and`, unless the entry names its own). `start`: what a member with and one without a repository has. `needs`: what it is of no use without. `holds`: what it holds in itself. `tools`: the engine's tools offered only with it, those a member is given first. */
export type Permission = { id: PermissionId; label: string; not: string; start: { service: boolean; custom: boolean }; needs: readonly PermissionId[]; holds: readonly PermissionId[]; tools: readonly string[] }
/** Every permission, in the order it is listed in. An id is written into crew.json: add one, never rename or remove one. */
export const CATALOG: readonly Permission[]
export const PERMISSION_IDS: readonly PermissionId[], REMOTE_IDS: readonly PermissionId[], TOOL_IDS: readonly PermissionId[]   // all; the nine of the remote side; those that are a choice of tools
export function permissionOf(id: PermissionId): Permission
export function isPermission(word: string): word is PermissionId
/** What a refusal was for; `claude` = Claude Code's own check. */
export type Need = PermissionId | `skill:${string}` | `mcp:${string}` | `plugin:${string}` | 'claude'
export function needLabel(need: string): string                  // a permission by its label, `skill x`, `MCP server x`, `Claude Code's own check`
export const EVERY = '*'
/** What a member may do, every permission with a yes or a no, and the names assigned to it (`*` = every one). */
export type Rights = { may: Record<PermissionId, boolean>; skills: string[]; servers: string[]; plugins: string[] }
/** Whose start a member has. `sub`: a submanager, a custom member without `run`, `web` and `agents`. */
export type StartKind = 'service' | 'custom' | 'sub'
export function startMay(kind: StartKind): Record<PermissionId, boolean>
export function startRights(kind: StartKind): Rights
/** One of the nine is on, so the member's programs can reach the boss's login. */
export function reachesRemote(rights: Pick<Rights, 'may'>): boolean
/** A plugin's own name, of `<name>@<marketplace>`; a server's name as it stands in its tools' names; the plugin a server or a skill comes with. */
export function pluginName(id: string): string
export function serverKey(name: string): string
export function pluginOfServer(name: string): string | undefined
export function pluginOfSkill(name: string): string | undefined
/** Assigned by its own name, with its plugin, or with every one. A server is told by its `serverKey`, a skill also with a `/` in front. */
export function mayUseSkill(rights: Pick<Rights, 'skills' | 'plugins'>, name: string): boolean
export function mayUseServer(rights: Pick<Rights, 'servers' | 'plugins'>, name: string): boolean
/** The assigned server a tool `mcp__…` belongs to, told by the front of its name (a server's name may hold `__` itself). `''`: every server is assigned. Undefined: no server's tool, or its server is not assigned. */
export function serverOfTool(rights: Pick<Rights, 'servers' | 'plugins'>, tool: string): string | undefined
export function serverInTool(tool: string): string | undefined   // as far as the name alone tells it
export function toolInTool(tool: string): string                 // `create_issue` of `mcp__github__create_issue`
export type ItemKind = 'may' | 'skill' | 'mcp' | 'plugin'
export type Item = { kind: 'may'; id: PermissionId } | { kind: 'skill' | 'mcp' | 'plugin'; name: string }
/** One item as typed (`pr`, `prs`, `skill:x`, `mcp:x`); undefined when it is none. A name is taken as it stands, on one line. */
export function itemOf(word: string): Item | undefined
export function itemWord(item: Item): string                     // as it is typed
export function itemLabel(item: Item): string                    // as it reads behind "may"
/** `everything`: that word, `all` or `*` was among them. */
export type ItemsRead = { items: Item[]; everything: boolean }
/** Each item once, in the order typed; a comma cuts a word. `error`: `no permission or item "x" · /crew catalog`. */
export function readItems(words: readonly string[]): ItemsRead | { error: string }
/** `orders pr / payments skill:x mcp:y / docs,catalog web`: one grant for each part. `usage` when a part names nobody or nothing. */
export type Grant = ItemsRead & { who: string[] }
export function readGrants(words: readonly string[], usage: string): { grants: Grant[] } | { error: string }
export function givenWith(id: PermissionId): PermissionId[]      // itself, what it holds, what it needs
export function takenWith(id: PermissionId): PermissionId[]      // itself, what holds it, what is of no use without it
export function listOf(kind: 'skill' | 'mcp' | 'plugin'): 'skills' | 'servers' | 'plugins'
/** `added`: what was not there before, in the catalog's order, then the names. */
export function allowed(rights: Rights, items: readonly Item[]): { rights: Rights; added: Item[] }
/** A name that could not be taken: it is had with something wider (`mcp:*`, a plugin). It is out of its own list all the same. */
export type Stuck = { item: Item; through: Item }
/** `still`: what had been given along with something that went, and stays. */
export function denied(rights: Rights, items: readonly Item[]): { rights: Rights; removed: Item[]; still: PermissionId[]; stuck: Stuck[] }
export function everyItem(): Item[]                              // `allow … everything`
export function beyondStart(rights: Rights, kind: StartKind): Item[]   // `deny … everything`
export function rightsLine(rights: Rights): string               // `edit · run · push · skill x · mcp github · plugin y`; `nothing`
export function differs(rights: Rights, kind: 'service' | 'custom'): { more: Item[]; less: Item[] }
/** What a permission that is off does not stop, because a program can do it too: `run` for `edit` and `web`. */
export function openThrough(rights: Pick<Rights, 'may'>, id: PermissionId): PermissionId | undefined
export type RemoteHost = 'GitHub' | 'Azure DevOps'
/** Which of the two servers the address of a git remote names. */
export function hostOf(address: string): RemoteHost | undefined
export const HOST_COMMANDS: Readonly<Record<RemoteHost, string>> // `gh pr, gh issue, gh run` · `az repos, az boards, az pipelines`
/** The first line of `rightsText`, and what a member reads in its place once everything was taken back. */
export const RIGHTS_HEAD: string, RIGHTS_BACK: string
/** What a member reads of its rights at the head of a prompt; '' when it was given nothing. `own`: what its branches begin with; `desk`: it works at a desk of its own, where no form of a command passes by itself, so the line about the form is left out; `later`: what works from its next start only. The same rights give the same bytes. */
export type RightsTold = { own: string; host?: RemoteHost; desk?: boolean; later?: readonly Item[] }
export function rightsText(rights: Rights, told: RightsTold): string
```

Called by `src/core/config.ts`, the guard, the kit, the commands, the pane and both roles.

### `src/core/remote.ts` (PROTOCOL 19 Which command needs what) — what a command does to the server, as permissions

```ts
/** What one command asks of the remote side. `needs`: every permission it needs, the one it is about first. `what`: the command as it is told and kept: program, group, verb, a bare number, nothing else that was typed. `push`: it is a `git push` or a relative of it; `wish`: what a member asks for that has neither permission to push (`push` where the words name no other branch and no force). */
export type Asked = { needs: PermissionId[]; what: string; push?: { wish: 'push' | 'push-any' } }
/** How the words are to be read. `own`: what the names of the member's branches start with. `sure`: a shell runs them for sure (false: a script for Python, `find -exec`). `more`: more words come at run time (`… | xargs gh pr`). `cut`: the command goes on behind a `$(…)` and is asked again as a whole. `mine`: whether a folder named with `git -C` is the member's own; absent: none is. */
export type How = { own: string; sure: boolean; more?: boolean; cut?: boolean; mine?: (folder: string) => boolean }
/** The needs of one command, its words from the program on, redirections left out. Undefined: nothing of the catalog. The package tools are read only where `sure`. */
export function needsOf(words: readonly string[], how: How): Asked | undefined
/** The same for a tool of GitHub's or Azure DevOps' own MCP server, by its own name (without the server's) and what its arguments say (`action`, else `method`, by a table for the tools that do several things; `event`, `status`, `vote`, `autoComplete`). Empty: it reads. */
export function toolNeeds(tool: string, input: Record<string, unknown>): PermissionId[]
/** The text is a command as this module words it (`Asked.what`), so the office may repeat it to another model. */
export function isWorded(what: string): boolean
export function commandName(word: string): string                // `git` of `C:\Program Files\Git\bin\git.exe`
export function remoteName(word: string | undefined): boolean    // a remote as a plain name: no address, no path
/** `alone` takes no value; the others do: any text, a file it reads, the name of a branch, a number, a program for `jq`. */
export type FlagKind = 'alone' | 'text' | 'file' | 'name' | 'number' | 'jq'
export type FlagTable = ReadonlyMap<string, { name: string; kind: FlagKind }>   // by `--name` and by `-n`
/** `title:t= body-file:F@ draft:d base:B# jq:q%`: the long name, its letter behind a `:`, and the kind (`=` text, `@` file, `#` name, `+` number, `%` jq, nothing: alone). */
export function flagTable(text: string): FlagTable
export type FlagsRead = { flags: { name: string; kind: FlagKind; value: string }[]; plain: string[]; odd: boolean }
/** The flags of a command as `gh` and git read them (`--title x`, `--title=x`, `-t x`, `-tx`, `-df`). `odd`: one is not in the table. */
export function readFlags(args: readonly string[], known: FlagTable): FlagsRead
export const GIT_VALUED: ReadonlySet<string>, GH_VALUED: ReadonlySet<string>    // the switches in front of the verb that take the next word
export const PUSH_WIDE: ReadonlySet<string>                      // the flags of `git push` that change what is sent and start nothing
export const REMOTE_PROGRAMS: ReadonlySet<string>                // git, gh, az: read wherever in a command they stand
```

It reads `git push` and its like, `gh`, `az` and the package tools by tables, word by word; what changes something on the
server and is not known needs `admin`, and so does a verb a variable holds. `needsOf` is called by `src/core/guard.ts`
for every command of a member's, and by `src/core/shapes.ts`; `toolNeeds` by the guard alone; `isWorded` by
`src/core/gear.ts`. The tables are in PROTOCOL 19; a command that is missing there is a line in this file.
`tests/truth.test.ts` holds it against what `gh` and `az` themselves asked a server for, line by line
(`tests/helpers/truth-rows.ts`): a change that needs less than the truth fails there.

### `src/core/shapes.ts` (PROTOCOL 19 The guard, at two places) — the shell lines that pass without the engine's own check

```ts
/** Where a line is typed. `own`: what the names of the member's branches start with. `top`: the place `path` stands for from the folder `base`, when it is the top of the member's own repository, else undefined. `inside`: it lies in that repository. */
export type Place = { cwd: string; own: string; top: (base: string, path: string) => string | undefined; inside: (base: string, path: string) => boolean }
/** Every command of the line has a known shape, and at least one does something on the remote side. `sh` for the tool Bash, `ps` for PowerShell. */
export function knownLine(line: string, shell: 'sh' | 'ps', place: Place): boolean
```

A positive list: `cd` to the top of the repository, the local git commands, `git push`, and the commands of `gh` and `az`
with the flags of two tables. False says only "not known here", and the engine then judges the line. Whether the member
may do it is not asked here. Called by `granted` of `src/core/guard.ts`, for a line in which the guard found nothing. A
flag is added to a table only when it names no file, no other repository and no program.

`commandsOf` reads the words here, and not the readers of `src/core/lines.ts` and `src/core/windows.ts`: those may never
miss a command that would run, this one may never say it knows a line that it did not read exactly as the shell does. So
it gives no answer for any word that a shell cuts, changes or expands. In a POSIX shell that is any line with a carriage
return; in PowerShell what is glued behind a closing quote (`'x'--approve`), a switch with one dash and a dot in it
(`-q.number`, `PS_BARE`), an empty word, a quote right behind a dot, a backtick right behind a word at the end of a line,
and a list but of plain names and numbers (`title,body,state` passes); in both any white space but a blank, a tab and a
line end, and a `2>&1` in front of a command. A word with a blank in it that ends in a backslash gets none in PowerShell
either.

### `src/core/kit.ts` (PROTOCOL 19 The kit of a start) — what a start is laid ready with, as data

```ts
/** The file `CREW_KIT` names. `also`: the second name of an assigned skill, and the one it is assigned by. `loads`: the full ids of the plugins this start brings, whole or for one skill or server. `hosts`: of the assigned servers those that are GitHub's or Azure DevOps' own, by `serverKey`. `host`: the server the member's repository lies on, where it is one of the two. */
export type KitFile = { v: 1; may: PermissionId[]; skills: string[]; servers: string[]; plugins: string[]; also: Record<string, string>; loads: string[]; hosts: Record<string, RemoteHost>; host?: RemoteHost }
/** Nothing is assigned: what holds for a file that is not there or cannot be read. */
export const SHUT: Readonly<KitFile>
export function kitFile(rights: Rights, hosts: Readonly<Record<string, RemoteHost>>, more?: { host?: RemoteHost | undefined; also?: Readonly<Record<string, string>>; loads?: readonly string[] }): KitFile
/** The file as it was read. Anything but an object with `v: 1` is `SHUT`; of such an object whatever has another shape is left out. */
export function readKit(text: string | undefined): KitFile
/** What was given since that start and works from the next one only: a tool, the settings, a push address, the first login, a name. What the guard alone kept back is not in it. */
export function laterItems(rights: Rights, kit: KitFile): Item[]
/** The same for an open window whose beat says it too (`WindowBeat.later`): `items`, and of `said` what is not among them and the member still has. */
export function withSaid(items: readonly Item[], said: readonly string[], rights: Rights): Item[]
/** What of the rights holds in a session that was started with this kit: `may` as it is now; a name when it is assigned now and was at the start; a skill's second name with it. */
export function heldTo(rights: Rights, kit: KitFile): Rights
/** The settings file of a start, for `--settings`. */
export type KitSettings = { env: Record<string, string>; enabledPlugins?: Record<string, boolean>; allowedMcpServers?: { serverName: string }[]; deniedMcpServers?: { serverName: string }[]; disableClaudeAiConnectors?: boolean; permissions?: { additionalDirectories: string[] }; tui?: 'fullscreen' }
/** `plugins`: the ids to load. `known`: every server the office knows of. `connectors`: a connector, or every server, is assigned. `folders`: a window's, beside the one it starts in (`extraDirs`). */
export function kitSettings(input: { env: Record<string, string>; rights: Rights; plugins: readonly string[]; known: readonly string[]; connectors: boolean; folders?: readonly string[]; fullscreen?: boolean }): KitSettings
/** Something that is assigned and that a session is started without; `why` is one of the three texts, or why a skill was not copied (`src/io/kit.ts`). */
export type Left = { item: Item; why: string }
export const LEFT_GONE = 'not found any more', LEFT_UNREAD = 'could not be looked up', LEFT_THERE = 'its repository has a skill of that name'
export function leftLine(seat: string, left: Left): string       // `orders starts without skill x: not found any more`
/** What of a member's names a start brings. `rights`: without what is left out. `copies`: the boss's own skills to copy, by folder. `plugins`: the ids to load. `yours`: one of the boss's own servers is assigned (`--mcp-config`). `strict`: `--strict-mcp-config`. `connectors`: as in `kitSettings`. */
export type Assigned = { rights: Rights; copies: { name: string; path: string }[]; also: Record<string, string>; plugins: string[]; yours: boolean; strict: boolean; connectors: boolean; hosts: Record<string, RemoteHost>; left: Left[] }
/** The names held against what there is. One that is gone or could not be looked up is left out, but for a connector, and for a skill that may be built in while the session's list is unread. Another member's repository is no place of this one's. */
export function assigned(rights: Rights, gear: Gear, seat: string): Assigned
/** Which of the two a claude.ai connector is, by its name; and which a server's definition names, by its address or its program. Nothing of the definition is kept. */
export function connectorHost(name: string): RemoteHost | undefined
export function hostOfServer(definition: unknown): RemoteHost | undefined
```

The assigned servers are named in `allowedMcpServers` where the engine takes each of the names there (letters, digits,
`_` and `-`) and no plugin is assigned; else the known ones that are not assigned are named in `deniedMcpServers` (none
for `*`). The office writes both files (`src/io/kit.ts`); the member's session reads the first (`src/member/kit.ts`,
`src/member/member.ts`).

### `src/core/gear.ts` (PROTOCOL 19) — what the boss has to assign, and the answers about it

```ts
export type { GearRow } from '../../types'
export type GearFrom = GearRow['from']                           // 'yours' | 'plugin' | 'built-in' | 'connector' | 'repository'
/** One skill, server or plugin. `name` as it is assigned; `of`: the plugin's id, or the member whose repository holds it; `also`: a skill's second name; `path`: the folder of a skill of the boss's or of a repository; `host`: a server that is GitHub's or Azure DevOps' own; `off`: a plugin that is switched off: it can be assigned by its name, and `*` does not mean it. */
export type GearItem = { kind: GearRow['kind']; name: string; from: GearFrom; of?: string; also?: string; path?: string; host?: RemoteHost; off?: true }
/** The three places that may give no answer: `claude plugin list`, the boss's own file with the servers, the manager's session. */
export type GearSource = 'plugin' | 'yours' | 'session'
/** `at`: when it was read. `missing`: what could not be read, one line each. `unread`: the places that gave no answer. */
export type Gear = { at: number; items: GearItem[]; missing: string[]; unread?: GearSource[] }
export const NO_GEAR: Readonly<Gear>
export type Named = Exclude<Item, { kind: 'may' }>
/** `unknown`: nothing of that name is there, so a new look at what the boss has may find it. */
export type Found = { item: Item } | { error: string; unknown: boolean }
/** What was typed behind `allow`, for one member (undefined: for `all`, for whom nothing of a repository is found): the name itself, a server's name as it stands in its tools, a skill's second name, a short name that fits one thing only. `error`: the nearest name, or both places of a name that is also in the member's repository. */
export function findItem(gear: Gear, item: Item, member?: string): Found
/** The same behind `deny`: first among what is held and what was refused, since a thing can be taken that is no longer installed. */
export function findHeld(held: readonly Rights[], refused: readonly RefusedRow[], gear: Gear, item: Item, member?: string): Found
/** The grants with every name found, one grant for each member. `refused`: by seat. A `who` that is no member is handed on alone, for `changeRights` to refuse. */
export function findGrants(input: { gear: Gear; crew: CrewFile; verb: 'allow' | 'deny'; grants: readonly Grant[]; refused?: Readonly<Record<string, readonly RefusedRow[] | undefined>> }): { grants: Grant[] } | { error: string; unknown: boolean }
/** The names among these that only the member's own repository holds. */
export function fromTheirs(gear: Gear, items: readonly Item[], member: string): string[]
export function hiredRights(crew: CrewFile, kind: 'service' | 'custom'): Rights   // of a member the moment it is hired
/** What a yes to the question before `allow` is about: the grants with every name found, and what they come to. */
export type AllowAsked = { grants: Grant[]; gains: string }
/** What each member gains, whoever is hired later too, and every place a thing of such a name lies at, as one text to compare. */
export function gainsOf(gear: Gear, steps: readonly RightsStep[], hired: readonly Item[]): string
export const ASK_AGAIN: string   // nothing was given: what it would give changed while the question stood · run it again
export const ALLOW_USAGE: string, DENY_USAGE: string
// what a change is answered with
/** What the office knows beside the step: what was typed, `anew` = the next prompt is billed anew (with the price where one is known), the rights after it, what works from the next start only and which session is open, the servers that are one of the two's own, the names of the member's repository alone. */
export type StepFacts = { asked: readonly Item[]; everything?: boolean; anew?: { price?: string }; rights: Rights; later: readonly Item[]; open?: 'window' | 'run'; hosts?: readonly string[]; theirs?: readonly string[] }
export function stepLine(verb: 'allow' | 'deny', step: RightsStep, facts: StepFacts): string   // one member, one line
export function changeText(verb: 'allow' | 'deny', steps: readonly { step: RightsStep; facts: StepFacts; named: boolean }[], hired: readonly Item[], kept?: readonly Item[]): string   // the whole answer; `named`: by its own name, not by `all`; `kept`: what whoever is hired later has all the same, after a `deny`
export function askLines(steps: readonly { step: RightsStep; facts: StepFacts }[], hired: readonly Item[]): string[]   // the lines under the question
export function rightsBetween(was: Rights, now: Rights): { gained: Item[]; lost: Item[] }
/** The three older switches of `/crew set` as the commands they are called now. */
export function switchedTo(name: string, patch: Pick<MemberPatch, 'may' | 'servers'>): { verb: 'allow' | 'deny'; items: Item[]; line: string }[]
// what was refused
export function rowsLeft(rows: readonly RefusedRow[], grant: Pick<Grant, 'items' | 'everything'>): RefusedRow[]   // the rows a `deny` does not answer
export function refusedWord(row: Pick<RefusedRow, 'need' | 'what' | 'n'>, bare?: boolean): string   // `merge (gh pr merge 12) 2×`; `bare`: without the command
/** The same for the manager's model: a name only where the boss has a thing of that name (`known`), else `a skill 1×`; a command only where `isWorded`, or one of the catalog's own tools. */
export function refusedPlain(row: Pick<RefusedRow, 'need' | 'what' | 'n'>, known: (item: Named) => boolean): string
/** The row with nothing in it that a member's model wrote: for the lists the manager's model asks for (`status`, `permissions`). */
export function plainRow<Row extends Pick<RefusedRow, 'need' | 'what' | 'n'>>(row: Row, known: (item: Named) => boolean): Row
export function refusedSaid(rows: readonly RefusedRow[]): string // `refused merge 2×, web 1×`; '' for none
// the lists
export function rowRights(row: Pick<RightsRow, 'may' | 'skills' | 'servers' | 'plugins'>): Rights
export function moreSaid(rights: Rights, kind: 'service' | 'custom'): { more: string; less: string }   // `may push, pr` · `may not run`
export function teamText(rows: readonly RightsRow[], hired: Readonly<Record<'service' | 'custom', Rights>>): string   // `/crew permissions`
export function memberText(row: RightsRow, more: { mode: string; now: number }): string                              // `/crew permissions <name>`
export function catalogText(gear: Gear): string                                                                    // `/crew catalog`
export function catalogNames(gear: Gear, word: string, members: readonly { name: string; rights: Rights }[]): string   // `/crew catalog <word>`, at most 200 names
/** A name on the boss's screen: one line, at most 80 characters, none that draws nothing; and an item as it can be typed, in quotes where it holds a space. */
export function plainName(name: string): string
export function typedItem(item: Item): string
```

Called by the office; `refusedPlain` by `src/core/frames.ts`, `moreSaid`, `refusedSaid` and `rowRights` by
`src/core/view.ts`. A name of a repository's is a stranger's text: it goes through `plainName` before it is shown.

### `src/core/refused.ts` (PROTOCOL 19 Refusals) — what was refused to a member, as lines and rows

```ts
export type RefusedLine = { at: number; need: string; what: string }      // one line of the seat's file
export const MAX_REFUSED_LINES = 50, MAX_REFUSED_ROWS = 8, REFUSED_MS = 14 * 24 * 60 * 60_000
/** A line as it may be written or taken from a file; undefined for anything else. Its texts are cut and made one line. */
export function refusedLineOf(value: unknown): RefusedLine | undefined
export function refusedLines(text: string | undefined): RefusedLine[]   // a line that is none is left out
export function withRefused(text: string | undefined, line: RefusedLine): string   // the file with one line more, its newest 50
/** The member has what this was refused for; never for `claude`. */
export function hasNeed(rights: Rights, need: string): boolean
/** The rows of the books with these new lines taken in: one for each need, newest first, at most 8; without what the member has now and what is older than 14 days. `lines`: only those that are not in the books yet. */
export function foldRefused(rows: readonly RefusedRow[], lines: readonly RefusedLine[], rights: Rights, now: number): RefusedRow[]
```

The member's session writes the lines (`src/io/refused.ts`), the office folds them into `SeatStats.refused`.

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
/** The state after one more event. The `result` event of the run's own turn sets `outcome`; a `result` whose `origin.kind` is `task-notification` (the engine closing the notification of a background task an earlier run left behind, before this run's turn has begun) only adds what it spent to `carried`. The outcome's cost is the sum of the per-model `costUSD` of `model_usage_since_last_result` (what this wake spent); when that field is missing, `total_cost_usd` (the whole conversation) for a run that succeeded and $0 for one that failed. Its tokens are the per-model counts when there are any (the `usage` field is all zero for a /compact wake and leaves out subagents), else `usage`. `sessionUsd` is the result's `total_cost_usd`, `model` the init's, `contextWindow` that model's window as the result's usage names it (0 when it names none). A result with the subtype `success` is a run that ended well also with `is_error`, when every one of its errors ends in `[auto_mode_unchecked]`: some calls were refused because the engine's own check does not run in that session, and the member did the rest. */
// The outcome's `cacheWrite` is read from the result's `usage.cache_creation` (`ephemeral_5m_input_tokens`, `ephemeral_1h_input_tokens`): the main conversation's requests alone. Recorded: a member's run on a subscription names one-hour tokens and no five-minute ones, and a compaction names neither. Not run: a result of an account whose own conversation gets five-minute entries.
export function reduceRun(state: RunState, event: StreamEvent, pluginName: string): RunState
/** The `result` event's outcome when there was one. Else a failed outcome: `cannot start` (that reason, or exit code -1 without a reason) with the stderr tail after it (`cannot start: <why>`); else our own reason (`timeout`, `stopped`); else the stderr tail (last 400 chars); else `no result` / `no result, exit <code>`. A run that saw init without the mod is failed with error `no mod`, whatever else happened. */
export function finishRun(state: RunState, end: { code: number | null; stderr: string; reason?: 'timeout' | 'stopped' | 'cannot start' }): RunOutcome
/** PROTOCOL 6 Failures: `hold` for `no mod`, `cannot start` and `cannot start: …`; `fresh` for "No conversation found"; `resume` for a session id that is "already in use"; else `retry`. (`stopped` is the boss's own halt: the caller does not ask.) */
export function failureMove(outcome: RunOutcome): FailureMove
```

### `src/core/lines.ts` (PROTOCOL 9 Text in a command) — a line as a POSIX shell cuts it

```ts
/** A word of a command. `redirect`, `out`: it follows a redirection, one that writes. `heredoc`: the body of one, or (`here`) a here-string of PowerShell's of more than one word. `runs`: the commands a shell runs inside it. `maybe`: texts in it that only some shell runs. `torn`, `glob`, `rest`: what could not be read for sure. `sets`: PowerShell, it fills a variable or an entry of `@{…}`; its plain value begins there in `text`, else a command follows. `parts`: PowerShell, the parts of a list. */
export type Word = { text: string; alt?: string; quoted: boolean; redirect: boolean; out: boolean; heredoc?: boolean; here?: boolean; runs?: string[]; maybe?: string[]; torn?: boolean; rest?: string; glob?: boolean; sets?: number; parts?: string[] }
/** What stands between two commands. `glued`: a closing bracket behind which the word goes on. */
export type Item = Word | { op: string; glued?: boolean }
export type Cut = { items: Item[]; end?: number }
export const MAX_NEST = 8
/** `sure`: a shell runs the text, it is none of another language. */
export function cutSh(src: string, sure: boolean): Item[]
export function markAt(src: string, i: number): { mark: string; live: boolean; end: number }
export function endsBehind(src: string, i: number, mark: string, tabs: boolean, inside: boolean): boolean
export function leftOpen(src: string, i: number): string | undefined
```

### `src/core/windows.ts` (PROTOCOL 9 Text in a command) — a line as PowerShell and cmd cut it

```ts
export function cutPs(src: string, sure: boolean): Item[]
/** The text behind `cmd /c`. */
export function cutCmd(src: string): Item[]
```

The rules of PowerShell at the top of the file were watched in version 7.7.1; those of `cmd` are the documented ones.

### `src/core/held.ts` (PROTOCOL 9 Text in a command) — what a line puts into its own variables

```ts
/** What one variable is filled with: each time a word or a list of words. `once`: at one place alone, and with nothing that is not known. */
export type Held = { values: string[][]; once: boolean }
/** `cut`: reads what stands in a `$(…)` between quotes. */
export function heldIn(items: readonly Item[], ps: boolean, cut: (text: string) => readonly Item[]): ReadonlyMap<string, Held>
/** The line with each program that a bracket looks up at the start of a command in the bracket's place (`& (Get-Command git) push`); what stood in it goes in front, as a command of its own. */
export function lookedUp(items: Item[], ps: boolean, cut: (text: string) => readonly Item[]): Item[]
/** The command with those values in the place of the variables: one reading where each is known for sure, else the words as they stand and one for each value. Undefined: more than 20,000 characters for the whole text. */
export function fillings(words: Word[], at: number, held: ReadonlyMap<string, Held>, ps: boolean, spent: { chars: number }, rest: (words: Word[]) => boolean): Word[][] | undefined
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
  /** Where Claude Code keeps what is the boss's own, in every spelling (`claudePlaces`): closed to a member as `<home>/.claude` is, which stays closed without it. */
  claude?: readonly string[]
  pluginRoot: string
  /** A member's own root (a custom member's desk lies inside the office and is still its own). For a service that works in a copy it is the member's folder in the office, `<office>/members/<name>`. */
  ownRoot?: string
  /** Member only, one that works in a copy: the places inside `ownRoot` it may change (its worktree, its service document); the rest of its folder it only reads. Absent: all of `ownRoot` is its to change. */
  writes?: string[]
  /** A submanager only (`leadPlaces` of `src/core/config.ts`): what it may read beside its own folder, and the few places in there it may change. Full paths. */
  lead?: { reads: readonly string[]; writes: readonly string[] }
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
  /** Member only: what it may do and what is assigned to it (PROTOCOL 19), as it holds in this session (`heldTo`). Absent: nothing beyond the start of a member with a repository. */
  rights?: Rights
  /** Member only: what the names of its own branches start with (`crew/orders/`). Absent: `crew/<seat>/`. */
  own?: string
  /** Member only: the kind whose start it has (`granted` leaves what it had from the start to the engine). Absent: `service`. */
  start?: 'service' | 'custom'
  /** Member only: the assigned servers that are GitHub's or Azure DevOps' own, by the name in their tools: only there are tools told apart. */
  hosts?: Readonly<Record<string, RemoteHost>>
  /** The folder Crew is delivered from, where that is another one than `pluginRoot`: closed as that one is (a member neither reads nor writes there; the manager's model reads). */
  delivered?: string
  /** Only for the member that changes Crew: its clone. The three check commands (`claude plugin validate [--strict] .`, `claude plugin test .`) pass there, alone or after one `cd`. */
  clone?: string
  /** Manager only: what else in the office only the boss may change, as full paths: the launchers and the rescue script, and `CLAUDE.md`, `CLAUDE.local.md`, `.claude` and `.mcp.json` where a session started in the office would load them. */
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
/** Deny reason for a Bash or PowerShell command: the path rules on every word that can be a path, and for a member what it may not do (PROTOCOL 19), the kill rule, the stash rule (in a copy) and the rule against starting Claude. The command is read as a POSIX shell and as PowerShell would cut it. */
export function guardCommand(ctx: GuardCtx, command: string): string | undefined
/** Whether a tool call may have changed files: what the line of a turn in a member's own window calls `changed`. `Edit`, `Write` and `NotebookEdit` do; a shell command does unless every command of the line is one the guard lists as reading, with no writing flag (`find -delete`), no output sent to a file (other than `/dev/null` or another stream) and no `$(…)` that is not all readers. A command that cannot be read counts as a change. Never throws. */
export function changesFiles(tool: string, input: Record<string, unknown>): boolean
/** One entry point for the `tool.call` hook. `real` maps a path (as `toolPaths` gives it) to its link-resolved form when the caller resolved it: both forms are then judged. Member: every tool, a `command` argument by the command rules and every path argument by the path rule. Manager: the members' zones (their folders in the office open for reading with readRepos outside a mail turn; repos outside the office open whole with readRepos), the boss's own repos (`sources`) never, the office's own files, `sealed` and desk settings in any turn, and in a mail turn only the crew tools (`mcp__crew__*`) and Read/Glob/Grep/Edit/Write pass, reading inside the office and writing under `work/` and to `ARCHITECTURE.md`. `SendMessage` whose `to` is a crew session name → deny, for either role. */
export function guardTool(ctx: GuardCtx, tool: string, input: Record<string, unknown>, real?: Record<string, string>): string | undefined
/** Why a call is refused: the text its model reads; `need`: what of the catalog would have opened it, where anything would; `what`: the call as it is told (`gh pr create`: program, group, verb, a bare number, nothing else that was typed). */
export type Refusal = { deny: string; need?: Need; what?: string }
/** `guardTool` with what the refusal was for. The member's session asks this one, at `tool.call` and at `tool.check`. */
export function judgeTool(ctx: GuardCtx, tool: string, input: Record<string, unknown>, real?: Record<string, string>): Refusal | undefined
/** The boss gave this member exactly this (PROTOCOL 19 The guard, at two places): where the engine would ask, the call is let through. True for an assigned skill, a tool of an assigned server, `WebSearch` and `WebFetch` for a kind that does not start with them, and a line `knownLine` knows, for a member with a permission of the remote side that has no desk of its own. False for the manager, without `rights`, for Crew's own tools, for whatever is more than what was given, and for what `judgeTool` refuses. */
export function granted(ctx: GuardCtx, tool: string, input: Record<string, unknown>): boolean
/** What Claude Code keeps in its folder and reads from there: `.claude.json`, `.credentials.json`, the two settings files, `CLAUDE.md`, `skills`, `plugins`, `agents`, `commands`, `hooks`, `rules`, `output-styles`. */
export const CLAUDE_KEEPS: readonly string[]
/** The places of Claude Code's own that no member may touch, and none can be hired in: each as it is; of a folder that holds the office too, only what `CLAUDE_KEEPS` names in it. */
export function claudeClosed(places: readonly string[], office: string): string[]
```

Deny texts (the model acts on them, keep them exact):
- a colleague's zone (its repo or desk, its folder in the office, and its path inside the member's own copy when both work in one repo): `<path> belongs to <owner>. Ask <owner> with the crew send tool (kind=ask).`
- an ancestor of someone's zone (search/command; inside one's own copy only for a file tool's search): `Stay inside your own repo: <path> reaches into <owner>'s.`
- one of the boss's own repos (`sources`), for either role: `That folder is the owner's own copy.` — for a member that works in a copy (`writes` is set): `That folder is the owner's own copy. Work in your worktree.`
- office, plugin folder, `<home>/.claude`, `<home>/.claude.json`, `<home>/.crew`: `That is the team's office or the crew tool itself; use the crew tools.` (a member may read a `*.md` file that lies directly in `<home>/.claude`, by the Read tool or a read-only command; no write, no wildcard, nothing deeper). The same text for the manager's write in `<home>/.crew`, which it may read.
- a member's write inside `ownRoot` that is in none of its `writes`: `In your folder of the office you change repo/ and SERVICE.md, nothing else. A scratch file belongs in the system's temp folder.`
- write under own `.claude/`: `Ask the boss to change this repo's Claude settings.`
- a member's command that ends processes by name (`pkill`, `killall`, `taskkill /IM`, `Stop-Process -Name`, `kill $(pgrep …)`): `That ends every process of that name: a colleague's and the boss's too. End your own by its pid (keep $! when you start it) or by the port it listens on.`
- a member in a copy, `git stash` in any form but `git stash list` and `git stash show`: `Commit to your branch instead.`
- a member's command that starts Claude (the command word `claude`, as a path too, with `.exe`, `.cmd` or `.bat`; behind `env`, `sudo`, `nohup`, `time`, `exec`, `xargs`, `timeout` and their flags; through `npx`, `bunx`, `pnpx`, `pnpm dlx|exec|run`, `yarn dlx|exec|run`, `npm exec|x`, `bun x|run`, or the bare `yarn|pnpm|bun claude`, naming `claude`, `claude-code` or `@anthropic-ai/claude-code`; not `command -v claude`, not `npm run claude`): `Starting a session is the office's job.` For `crew-dev` (a `clone` in the ctx) a `claude plugin validate|test` that is not one of the three plain checks: `release runs these checks and names what fails. By hand each is a command of its own, nothing beside it: claude plugin validate --strict . or claude plugin test .`
- manager on a member's zone (a desk under `desks/` is part of the office and is the manager's to read): `<owner> owns <path>. Ask or order <owner> instead.`
- manager, mail turn — a tool other than the crew tools and Read/Glob/Grep/Edit/Write, a path outside the office, a write outside `work/**` and `ARCHITECTURE.md`: `This turn was started by team mail. In it only the crew tools work, and Read, Glob, Grep, Edit and Write inside the office (writes: work/ and ARCHITECTURE.md). Anything else only the boss can ask for: say so in your last line.`
- manager, any turn, a write (file tool) or any command path on `crew.json`, `crew.bak.json`, `harness.json`, `.crew/**`, `cards/**` of the office (the list `OWN_FILES`) and on what `sealed` lists (in a command also the bare words `crew.json`, `crew.bak.json`, `harness.json`, `cards`, `open-*.cmd|command|sh`, `CLAUDE.md`, `CLAUDE.local.md`: `OWN_WORD`): `That file is the office's own; the boss changes the team with /crew.` (reading them with Read/Glob/Grep is allowed, but for the two below)
- manager, any turn, any file tool, reading ones too, on `<office>/harness.json`, `<office>/.crew/harness.json` or anything in the folder `<office>/.crew/harness/` (the lines the boss's hooks left, PROTOCOL 16) by its own plain path (the list `CLOSED_FILES`): the same text. A path with a wildcard, and a search that starts in a folder above the file (`Grep path=<office>`), is judged as it always was and may show a line of it. A member needs no such rule: all three lie in the office zone
- manager, any turn, a write (file tool, or a command that is not read-only) to `.claude/**` or `.mcp.json` in a desk (`members/<name>/…`, `desks/<name>/…`): `Ask the boss to change this repo's Claude settings.`
- a permission the member lacks, for a command and for a tool of the catalog's alike: `You may not <not> here. Do the
  rest, and say in your report what is left for the boss.` (`not` of the catalog's entry)
- a push in another form than `push` covers, by a member that has it: `You may push only branches of your own, each by
  its name and without force: git push -u origin crew/<name>/<work>.` It has no `need`, so nothing is written down
- the tool `Skill` with a skill that is not assigned: `The skill "x" is not assigned to you. Go on without it, and say
  in your report that you need it.`; a tool of a server that is not assigned: `The MCP server "x" is not assigned to
  you. Go on without it, and say in your report that you need it.` The tools that read a server's resources are judged
  by the server they name
- a member's command that sets or takes away `CREW_SEAT`, `CREW_OFFICE`, `CREW_RUN`, `CREW_KIT` or `CLAUDE_CONFIG_DIR`,
  in a line a shell runs for sure: the text of the office. No permission opens it
- member, a command read as a POSIX shell reads it, with a group glued to a word (`pay(ments)`, a name pattern in zsh): `The crew guard cannot read ( ) inside a path. Spell the path out, or quote the text.`
- member, the same with a `'` in a `"${…}"` or a `((…))` that bash and zsh end at different places: `The crew guard cannot tell where a ${…} or a ((…)) with a ' in it ends. Put that text into a variable first.`
- any of these behind the text of a script for an interpreter (`python3 - <<'E'`, `node -e "…"`; not a shell): the text, then ` If that only stands in text you write to a file: use Edit or Write.` (`TEXT_HINT`)
- member, a command that names more than 60 programs of the catalog, or a text that would grow beyond 20,000 characters
  with its variables: `The crew guard cannot read a command that long. Put that text into a file first.`
- SendMessage: `Use the crew send tool to reach <name>.`

How a command line is judged (the limits are listed at the top of the file):
- `readings` has the line cut into words by the shell that runs it, by each where that is not known, and by a POSIX shell
  twice where it holds a carriage return (something in front of the shell may have taken that off). A command inside a
  command leaves a `$` where its output would stand and follows as one of its own: `$(…)`, backticks, `<(…)`,
  PowerShell's `(…)`. A heredoc body is one marked word (`Word.heredoc`), and so is a here-string of PowerShell's with a
  blank in it (`Word.here`), which `lacking` reads as a word of the command. `Word.runs` holds what the shell itself runs
  inside a word: what stands in `$(…)` or backticks between double quotes, or in a heredoc whose mark is not quoted; in
  a figure `$((…))` and in `${…}` only what stands in such brackets again. A `$(` or a quote that nothing closes: no
  shell runs such a line, or the guard misread it, so what follows is judged as commands. `judge` expands an unquoted
  `{a,b}` first.
- Where shells differ. `((…))` is a figure only where two brackets close it together, else a subshell begins the
  command (`((a) | (b))`); what stands in a figure `((…))` is judged as well, as what may be a command line
  (`Word.maybe`), for a shell that knows no figures. A `'` between the double quotes of a `"${…}"`, and any quote in a
  figure, quotes for bash and not for zsh: `expansionAt` looks for the end both ways, and where both find one and not
  the same, the word is `torn` and the command refused. Neither is read further than 300 characters (`MAX_EXPANSION`).
- A heredoc ends at a line that is its mark (`endsBehind`), and the mark is what the shell makes of the word (`markAt`:
  `'a b'`, `""`). Where no line is, all that follows is its text, but only for a plain mark outside brackets in a text
  that a shell runs for sure: `1 << n` in a script for Python, `a[1<<2]` and `1 << 2` are figures shifted. The text of
  `<<1` is judged as `maybe` too.
- A command that goes on behind such brackets is judged twice: where it is cut, and as a whole where it ends (`Scope`,
  `joined`; `git -C $(pwd) push`). One of more than 200 words, or with a word of more than 400 characters put together
  this way, is not followed any further; where it names `git`, `gh` or `az` it is refused.
- `fillings` puts what the line fills its variables with in their place: in the command word, and in the words behind it
  for a command whose words decide (`decides`: `git`, `gh`, `az`, a shell, `Start-Process`, a program that publishes).
  `toldIn` finds the texts that only fill a variable which is used as text; they are not read as what may be a command
  line. `wholeScripts` gives the scripts a command puts together of several words: `eval a b`, `cmd /c a b`, `env -S`, and
  what `echo` prints for a shell. All of it only for a member, in a text that a shell runs for sure.
- Every word that can be a path is resolved against the folder the line is in at that point (`cd`, `pushd`,
  `Set-Location`, `git -C`, a subshell) and judged as written: a command's words are not resolved through links. A
  quoted string or heredoc that holds a command line of its own is read the same way, three levels deep.
- Text (PROTOCOL 9 Text in a command). `proseOf` names the words of a command that are only text to it: what `echo` and
  its like print, the value of a flag of `PROSE_FLAGS` behind the commands of `GIT_PROSE` and `GH_PROSE`, the pattern of a search (`PATTERN_FIRST`,
  `git grep`), and what `putAway` finds, a text of several words alone: the name of a test, what a file is to hold, one side
  of a comparison, the text of a pull request in `az`. `patternsOf` finds the pattern. It reads the flags as the command does, letter by letter (`Flags`,
  `flagOf`): the pattern is what a flag brings, else the first plain word; where a flag brings it or its file, every
  plain word is a file. A flag that stands neither in the table nor in `LONG_PLAIN` leaves the pattern undefined: every
  word is judged then, and for a search the folder it stands in too. No rule reads such words but for their `runs`; the
  strings of an awk program that calls `system`, `getline` or a pipe are read as commands (`awkRuns`). A heredoc is a script where it feeds one of the
  `RUNNERS`, through a pipe too (`fed`), or where what prints it hands it to a shell (`Guard.handed`: `bash <(cat <<'E'
  …)`), else text. `givenTo` says which shell runs the texts of a command, and they are read as that one reads them;
  `eval`, `trap`, `watch` and `cmd` count as the command itself alone, being ordinary words elsewhere. `ran` says
  whether a shell runs the text for sure. Where it does not (`false`: a script for an interpreter, a string of more than
  one word), a word that only looks like a path passes (`loose`), a place in the office is judged only when an office
  has it (`officeHolds`), and a write beside `writes` passes (`Mode.maybe`).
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
- A submanager (`GuardCtx.lead`, PROTOCOL 9). What it may read are zones with `reads`, each deeper than the office's,
  and in a work item one folder below is its own. A search passes the zone it starts in and is judged by what lies
  below. In a shell line a place it only reads may be named only when the whole line does nothing but read (`onlyReads`,
  not exported, asked once for the line, `Guard.feeds`): commands of `PLAIN`, one after the other or one into the next,
  with plain words and one kind of quotes; no `$`, no backtick, no redirection but `2>/dev/null` and `2>&1`, no wildcard
  outside quotes, no `find -exec` and its like (`DOES_MORE`). A `cd` or a `-C` into such a place counts as a change. Its
  refusals say what it can do instead (`leadText`: order the member, write below `modules/<its name>`, escalate).
- What a member may do (PROTOCOL 19; words that are only text are not read), in `lacking`: `needsOf` of
  `src/core/remote.ts` says what the command needs, and one need the member lacks refuses it. `git`, `gh` and `az` are
  read wherever in the command they stand, a package tool only as the command itself. A `git` whose verb only the run
  knows (`hiddenVerb`: `git $V`, `git "$@"`, `git push${x}`) needs `push-any`; the refusal ends with `Crew cannot see what
  a variable will run: type the word behind git out.` The block of the environment is not the member's
  to take off: any word that names `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_n`, `GIT_CONFIG_VALUE_n`, `GIT_CONFIG_GLOBAL`,
  `GIT_CONFIG_SYSTEM`, `GIT_CONFIG_NOSYSTEM`, `GIT_CONFIG_PARAMETERS`, `GIT_SSH`, `GIT_SSH_COMMAND`, `GIT_ASKPASS`,
  `GIT_TERMINAL_PROMPT` or `GCM_INTERACTIVE` needs `push-any` (but for `GIT_TERMINAL_PROMPT=0` and
  `GCM_INTERACTIVE=never`, which the run has anyway); one that names `GH_TOKEN`, `GH_ENTERPRISE_TOKEN`, `GITHUB_TOKEN`,
  `GITHUB_ENTERPRISE_TOKEN`, `GH_HOST` or `AZURE_DEVOPS_EXT_PAT` needs `admin` while nothing of the remote side is on, but for a command that only asks
  whether it is set (`ASKS`, `ASKED`: `[ -z "$GH_TOKEN" ]`, `if (-not $env:GH_TOKEN)`) or prints one of the two that hold
  the block's own word (`ASKED_HELD`: `printenv GH_TOKEN`). A
  `git` command needs `push-any` where it is `git remote set-url`, or a word of it holds `insteadof`, `pushurl`,
  `credential.`, `core.sshcommand` or `core.hookspath`; where the next rule refuses it as well, the refusal has no
  `need`, since no permission opens it. The switches of git itself that take the next word
  (`GIT_VALUED` of `src/core/remote.ts`) hold `--attr-source` and `--shallow-file` too, so `git --attr-source HEAD push` is read as a push.
- The two rules for git's settings (`writesSettings`, not exported; PROTOCOL 9), for **every** member, whatever it
  may push, behind the rule before this one in `judge` (so a command that one refuses too is answered with its text)
  and never for words that are only text. It answers the text to refuse with, or undefined.
  First the settings a fetch runs by: `These git settings are the boss's: remotes, and what a fetch runs by.` For
  each `git` in the command, the subcommand is the first plain word behind git's own switches. `git remote` with the
  first plain word `add`, `set-url`, `rename`, `remove`, `rm` or `set-branches` is refused. `git config` is judged on
  its key, never on every word, and its words are read as git reads them (`readConfig`, not exported; watched with git
  2.50.1): the quotes are taken off; switches stand before the first plain word and once more between a subcommand
  (`list`, `get`, `set`, `unset`, `rename-section`, `remove-section`, `edit`) and the plain word behind it, and from
  there on every word is a key or a value (`git config <key> x --get` sets); `--` ends the switches; a long switch may
  be cut short, and one that fits several counts for each (an error to git); short ones may stand in one word; the
  word behind `-f`, `--file`, `--blob`, `-t`, `--type`, `--default`, `--comment`, `--value` and `--url` is that
  switch's value and no key; a switch that starts with `--no-` has no value, and `--no-file`, cut short or not, takes
  the file named before it back. Then, first match, by a switch or the subcommand of that name: `edit` → refused;
  `rename-section` and `remove-section` → refused when a plain word names a section `remote`, `protocol`, `http`,
  `credential`, `include`, `includeif`, `ssh`, `url` or `core`; `add`, `replace-all`, `unset`, `unset-all` and `set` →
  refused when the first plain word is a fetch key; what reads (`get`, `get-all`, `get-regexp`, `get-urlmatch`,
  `get-color`, `get-colorbool`, `list`) → passes; else `git config <key> <value>` (two plain words) → refused when the
  key is a fetch key, and `git config <key>` passes. A fetch key, in any case of letters: one under `remote.`,
  `protocol.`, `http.`, `credential.`, `include.`, `includeif.` or `ssh.`; `core.gitproxy`, `core.sshcommand`,
  `core.hookspath`, `core.alternaterefscommand`; any key that ends in `insteadof`. The file the command names
  (`--global`, `--file`) makes no difference. Then every other setting, by the same reading of what writes: `Git's
  settings are the boss's: their own folder reads these too. For one command: git -c <key>=<value> <command>.` It is
  refused where the boss's own git reads it: always, for a member that works in a copy (`writes`) or in his folder
  itself (an `ownRoot` outside the office); with `--global` or `--system` for a member at a desk (`atDesk`: an
  `ownRoot` inside the office and no `writes`) too; and with `--file` for any file but the project's own
  `.gitmodules` and `.lfsconfig` (`CONFIG_TRACKED`). `git -c <key>=<value> <command>` passes: it is written nowhere.
  Not caught, and listed at the top of the file: an editor or a script on the config file, a key that a variable or
  another command holds, a tool that writes settings for its own work, `git branch --set-upstream-to`.
- Measured with 6,000 lines of Crew's own source, a line at a time, in each of the forms a model writes a file with:
  `cat > f <<'E'`, `tee`, `git apply`, `sed -i`, a commit message in any form and PowerShell's here-strings are never
  refused for what the line says; a script for Python or Node is for 2 lines in 100, most of them lines of the guard's
  own tests and documents, which do hold such commands.

### `src/core/cards.ts`

```ts
/** A card from tool input. `purpose` (required, 200 chars) and `stack` (one line, 240 chars) are refused when too long, with the length; the lists are cut to 12 items of 160 chars. */
export function normalizeCard(input: Record<string, unknown>, who: { name: string; kind: 'service' | 'custom' }, now: number): { card: Card } | { error: string }
export function parseCard(text: string | undefined): Card | undefined
/** Compact text for prompts: `name — purpose`, then `stack:`, `owns:`, `provides:`, `consumes:`, `ask me:` sections that have entries, as `- item` lines. */
export function renderCard(card: Card): string
/** `orders — handles checkout and order state` or `orders — (no card yet)`. */
export function cardLine(name: string, card: Card | undefined): string
/** One `cardLine` per member, then `manager — plans and coordinates`. A submanager without a card reads `billing — submanager`. */
export function directoryText(crew: CrewFile, cards: Record<string, Card>): string
```

### `src/core/ledger.ts` (PROTOCOL 3, 4 Totals, 5 step 2)

```ts
export function newLedger(): Ledger
export function scopeOf(env: { work?: string; ts: number }): string      // work, else `day:<utcDay(ts)>`
export function pairKey(a: string, b: string): string                     // names sorted, joined by `|`
/** A scope's stats; zeroes when it has none yet (a `day:` scope with none of its own is paused when the newest day scope before it is paused). */
export function statsOf(ledger: Ledger, scope: string): ScopeStats
/** Ingest re-check, rules 1–3 of PROTOCOL 4 for an envelope as written (no budgets): undefined when admissible. Who may send what: the manager `order ask reply tell bounce`, a submanager `order ask reply tell report escalate bounce`, a member `ask reply tell report escalate`, the office `order nudge notice`; a report and an escalate go to the manager or a submanager. Whether this seat may order that one is not asked here (`orderError`): a move between the send and the ingest must not swallow an order. `boss` sends nothing (`boss is not on the team.`) and receives nothing. */
export function admissible(ledger: Ledger, env: Envelope, crew: CrewFile): string | undefined
/** Folds one admissible envelope read from `owner`'s outbox: `seq[owner]`, scope totals and counters (a `ride` notice and `quiet` mail are not counted), pause at the budget (`budgetOf`; `onboard` never pauses), open items opened, replaced, closed or marked. A new order notes the orders it replaced (`replaces`); a `blocked`/`partial` report sets `state` and `stateAt`. A `done` report that closes its order adds the order id to `doneOrders`. With submanagers: an order that gives a piece another giver takes the open questions about it along; the manager's order to a submanager puts what it gave that one's members there under it (`goesAlong`); a submanager's `done` closes what its members left `partial` or `blocked`, and a piece nobody has reported on goes to the manager. */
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
/** The key orders are counted under: the member; for a submanager's `billing>orders`, so that a new giver does not find them used up. */
export function orderKey(from: string, to: string): string
/** Whether this order of the manager's gives a submanager its first part in the item, which then gets more messages. Asked before `fold`. */
export function firstPart(ledger: Ledger, env: Envelope, crew: CrewFile): boolean
/** Closes what is open to a seat that left, and its own questions. The orders it gave stay: whoever takes over leads them (`passOn`, before this). */
export function dropSeat(ledger: Ledger, seat: string): Ledger
export function dropWork(ledger: Ledger, work: string): Ledger
/** Ends a scope's pause; the scope gets stats of its own, so a `day:` scope stops taking the pause of the day before. */
export function unpause(ledger: Ledger, scope: string): Ledger
/** Whether an envelope still matters to its recipient: false for an order/ask/escalate whose open item is gone (answered, replaced, closed), and for a quiet notice about an order (`re`) that is closed. */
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
  /** Whether a submanager can lead its module now (`canLead` of `src/core/schedule.ts`). Absent: every one can. */
  able?: (seat: string) => boolean
}
export function capFor(kind: Kind, policy: Policy): number
/** PROTOCOL 3 Inference and the `re` of a report; also turns a `bounce` with `colleague` and no text into "Take this to <colleague> directly." Keeps `auto` and `urgent` only on what the office writes. `to` of a report and of an escalate is `superiorOf`. `said` of an order is kept: `draftOf` takes none from a model, so whoever set it found it where the boss typed. */
export function complete(draft: Draft, ctx: SendCtx): { draft: Ready } | { error: string }
/** `complete`, then rules 1–6, and behind the first three (`admissible`) who may order whom (`orderError`) and whether a submanager may say `done` yet (`unsaid`). A submanager has twice the escalations of a member. */
export function validate(draft: Draft, ctx: SendCtx): Verdict
export const TRIAGE_LABELS: readonly [decision: string, detail: string]
export const TRIAGE_REFUSAL: string
/** PROTOCOL 4 rule 8, checked by the member side (it needs a file): an onboarding `done` report from a member that has no card. */
export const NO_CARD_REFUSAL: string
/** A member's `escalate` without `force` while `policy.triage` is on; not `crew-dev`'s and not a submanager's. */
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
  /** What the seat is given of the memory, and whom it stands under where that is new to it (`notesDelivery` of `src/core/notes.ts`): office lines at column zero with set-in lines under them. It stands behind the head of a new conversation and before the sync. Absent or `''`: nothing is new. */
  memory?: string
  /** A sync of the member's core rides this mail (PROTOCOL 10 A sync of a member's core): the office's own part that asks for it, every line at column zero (`syncMailText` of `src/core/coresync.ts`). It stands as a part of its own in front of the count line and the messages; a frame with it, no message and no note has no count line. Absent or `''`: none. */
  sync?: string
  /** The office's own line behind a message, by the message's id: where an order's branch is still to be made, the commit to make it from (`branchLine` of `src/core/coresync.ts`); under a member's report, as the manager reads it, what that member was refused (`refusedNote`). It is the last line of that message, at column zero, behind the files and cards the message brings. Absent: no message is followed by one. */
  after?: Record<string, string>
  /** The office's own words ahead of a message, by the message's id: what really came of the wish a report of `crew-dev` is about. The first line at column zero, behind `[crew] `; the ones under it are notes a model wrote and stand set in by two spaces. */
  before?: Record<string, string>
  /** Lines of the office in front of the mail, each behind `[crew] `: what `crew-dev` has to know of its clone before it begins. */
  notes?: string[]
}
/** What the mod answers a step with when the seat's spend limit is reached: `[crew] The office stopped this turn here: this seat's spend limit is reached. The work is not finished.` The office knows a run that was cut by this text. */
export const LIMIT_CUT: string
/** What a session that a member's model started gets in place of every step, and of `/crew`: `[crew] This session was started from inside a member's run. Starting sessions is the office's job.` */
export const NESTED_SESSION: string
/** The same for a background session that holds a member's kit and no seat: `[crew] This session holds no seat. Open the member again from the manager's terminal: /crew talk <name>` */
export const COPY_SESSION: string
/** `done`: what the mod answers a hosted run's last step with in place of the model, and the word the receipt of a last report tells the model to end with. */
export const CLOSING_WORD: string
/** A turn's final text that is the mod's own and says nothing of the work: the closing word (also `Done.` and `done!`, as a model writes it), `LIMIT_CUT`, `NESTED_SESSION`. Such a text is never the `last` of a seat's record. */
export function ownWords(text: string): boolean
export function indent(text: string): string                          // two spaces before every line
/** `[crew] refused to orders: merge (gh pr merge 12) 2×`: the line under a member's report; `''` for no rows. Each row by `refusedPlain` of `src/core/gear.ts`: a name only where the boss has a thing of that name (`known`). */
export function refusedNote(seat: string, rows: readonly RefusedRow[], known: (item: Named) => boolean): string
/** The prompt of one run or one manager turn. The count line (`[crew] 2 messages`, with `(sent again: your last run was cut off)` when `again`, or the limit's form when `cut`) leaves `ride` notes out; they stand under `[crew] Work the boss did with a member directly`, and a batch of notes alone has no count line. `ctx.harness`, when it is not empty, is the first part, one empty line above the rest. The order of the parts (PROTOCOL 7), each but the mail absent when it has nothing: `ctx.harness`; `ctx.left`; the head of a new conversation with `ctx.doc` under it (for `ctx.lost`: `[crew] your earlier conversation is gone. Your service document[ and your open orders]:`, or the old `…; re-read <document>…` head when `ctx.doc` is empty; without `ctx.lost`: `docPart(ctx.doc)`, or nothing) and behind it the lost conversation's orders and asks; `ctx.memory`; `ctx.sync`; `ctx.notes`; the mail, and behind one with an order of the manager's or a submanager's the line that asks for a note; the `ride` notes; the directory. A member reads whose submanager an order is from; under an order stand the boss's words (`said`, for a member 600 characters), under a submanager's report a line for each entry of `below`; a question with `passed` says who did not answer. Of a `done` report the manager and a submanager read the first `DONE_CHARS`. With `left` and `doc` absent or `''` the frame is byte for byte what it was. */
export function renderBatch(batch: Envelope[], ctx: FrameCtx): string
/** A member's service document as a part of its own, for a new conversation whose frame is not headed as one whose earlier conversation is gone (a new hire's first mail, and the context block of a member's own window): `[crew] your conversation is new. Your service document:` and `section` on the next line. `section`: what `docSection` made; not `''`. Not run: neither this head nor the one of a conversation that is gone was ever read by a real model. */
export function docPart(section: string): string                      // a submanager's MODULE.md is a part of its memory (`notesDelivery`)
export const DONE_CHARS = 600
export const MEMBER_RULES: string                                      // byte-identical for all members: no name, no roster; at most 300 words (a test counts); a change of them counts `START_STAMP` up
/** Seat, kind, product, root, the service document, and the member's branches (the shared rules only say "your branches"). A service in a copy is told what the copy is, the one path it may change when it owns less than the repo, how an order's branch is cut (`git switch -c crew/<name>/<work> <base>`, never checking out `<base>` itself) and the branch for what the boss asks it himself (`crew/<name>/direct`). A service that works in place: `crew/<work>`. */
export function memberIdentity(member: Member, crew: CrewFile): string
export const SUB_RULES: string                                         // a submanager's, byte-identical for each of them, at most 300 words
export function subIdentity(member: Member, crew: CrewFile): string    // what `memberIdentity` answers for a submanager
export function managerRules(crew: CrewFile, office: string): string   // a section of the manager's system prompt; once as prompt context for a conversation that had already talked (PROTOCOL 7); fewer than 380 words (a test counts)
export function onboardText(member: Member, crew: CrewFile): string
/** `held`: by work item, why a submanager will hear nothing more from its members there: `report on W-1: blocked or partial, since payments is paused`. */
export function nudgeText(asks: OpenItem[], orders: OpenItem[], held?: Readonly<Record<string, string>>): string
/** The sync notice: `cards changed: a, b. Update <office>/ARCHITECTURE.md.` and under it the text of each named card (`renderCard`; a missing one as its `(no card yet)` line). No name: `the team changed. Update …`. `exists` false (there is no ARCHITECTURE.md yet): `Create` in place of `Update`. */
export function syncText(names: string[], cards: Record<string, Card>, office: string, exists?: boolean): string
export const COMPACT_PROMPT: string                                    // `/compact At most 150 words. Keep: …`: identity, open threads, pointers to the service doc; drop file contents and finished work (an uncapped summary cost more than the compaction saved)
/** The input line of a compaction run of a seat. `instructed` (the boss has instructions for it): `the boss's instructions for you; ` stands behind the first thing to keep. Else `COMPACT_PROMPT`, byte for byte. A summary of 150 words cannot keep twenty instructions word for word: the office gives the seat its list again with its next mail. */
export function compactPrompt(instructed: boolean): string
/** The tool's answer for an accepted send: `sent #or7 to payments` (+ `; the answer wakes you — end your turn` for ask/escalate; + `; nothing else is open — end your turn with the word done` for a report when `last`: it leaves the member no other order to work on). */
export function receipt(env: Envelope, last?: boolean): string
export const NOT_SENT = 'NOT SENT: '                                   // prefix of every refusal the send tool answers
export function stdinLine(text: string): string                        // {"type":"user","message":{"role":"user","content":text}} + '\n'
/** Context blocks for a boss prompt: held mail under "Team mail the boss has not seen; their message does not answer it.", the office's `ride` notes as a block of their own under "Work the boss did with a member directly", and, when `owed` is not empty, "waiting on you: …". Empty array when there is nothing. */
export function bossContext(batch: Envelope[], owed: OpenItem[], ctx: FrameCtx): string[]
/** What stands beside a prompt in a member's own window while mail waits for its seat: what each message is, ten at most, and not its text. `opens`: a submanager, for which a report has the path of its copy. */
export function waitsText(mail: readonly Envelope[], opens: boolean): string
/** `<desk>/code`, where `crew-dev` has its clone of Crew's code. */
export function devClone(member: Member): string
/** `unfinished work of another wish: branch left/<…> in code/`, for the branches of `Clone.left`. */
export function leftNote(left: readonly string[]): string
/** The text of an order about Crew: the prompts he typed for an earlier wish, under a line that says so, then those that came after it, each set in by two spaces, then the manager's words. At most `max` characters: his oldest prompts go first, then the end. */
export function wishText(typed: Typed, text: string, max: number): string
export type ToolSpec = { name: string; description: string; inputSchema: Record<string, unknown> }
export const MEMBER_TOOLS: readonly ToolSpec[]                         // send, card, note
export const SUB_TOOLS: readonly ToolSpec[]                            // send, card, note, decide
export const DEV_TOOLS: readonly ToolSpec[]                            // send, release, note: the member that changes Crew
export const MANAGER_TOOLS: readonly ToolSpec[]                        // send, card, work, status, spend, command, change, note, decide
```

Tool inputs (schemas must match):
- member `send`: `{ kind: 'ask'|'reply'|'tell'|'report'|'escalate', text, to?, re?, work?, status?, category?, force? }`, required `kind`, `text`.
- manager `send`: `{ kind: 'order'|'ask'|'reply'|'tell'|'bounce', text?, to?, re?, work?, attach?: string[], with?: string[], colleague? }`, required `kind`.
- submanager `send`: the kinds of both, `{ kind, text?, to?, re?, work?, status?, category?, attach?, with?, colleague?
  }`, required `kind`; no `force`, since its questions pass without triage. `note` and `decide`: `src/core/notes.ts`.
- member `card`: `{ of?, purpose?, stack?, owns?, provides?, consumes?, ask_me? }` — with `of` (or no field at all) it reads (`of` omitted = the directory); with `purpose` it writes the caller's own card. manager `card`: `{ of? }`, read only.
- manager `work`: `{ action: 'open'|'close'|'list', title?, work? }`. manager `status`: `{}`. manager `spend`:
  `{ period?: string }` (`month, last, YYYY-MM or all.`).
- manager `command` (`MANAGER_COMMAND`, PROTOCOL 10 Commands through the manager): `{ command: string }`, required
  `command`: one `/crew` command as the boss types it after `/crew`, on one line. The tool's description is one line
  of fewer than 60 words: it runs one `/crew` command for the boss, only in a turn his prompt started; `help` lists
  the forms; a change first asks them to confirm, `deny` excepted, and after `set manager ask=off` only one that deletes
  something or gives rights or money; full paths; no quotes around the text of an instruction or of a
  job. The field's description, fewer than 25 words, gives the form with one example (`limit orders 5`).
- manager `change` (PROTOCOL 17): `{ text: string, change?: string }`, required `text`. `crew-dev`'s `release`:
  `{ note: string }`, required `note`.
Descriptions are short, state the caps, and never change between versions without need (changing one drops every
session's prompt cache).

### `src/core/schedule.ts` (PROTOCOL 6)

```ts
/** No window of its own open or opening (`runtime.windows`, asked first), not paused, not at its spend limit (`atLimit`), no hold, session not live elsewhere, retry time passed (`runtime.elsewhere` undefined = nobody is able). */
export function able(input: PlanInput, seat: string): boolean
/** Whether a submanager can lead its module now, or the manager may step in for it: not while it is paused, at its limit, held, or open in a window. A failed check of the sessions and the waits after a first and a second failed run count for nothing. */
export function canLead(input: PlanInput, seat: string): boolean
/** A queue's batch: the head always, then more while within maxBatch and maxBatchChars (`frameSize`). Envelopes that are no longer `live` are left out. Reports are outside maxBatch: only a submanager has any, and it waited to have them all. */
export function batchFor(queue: Envelope[], ledger: Ledger, policy: Policy, sizes?: Record<string, number>): Envelope[]
export function isUrgent(env: Envelope): boolean
/** Chars an envelope will take in a frame, for batching: its text plus its attachments — what the office measured when it took the order in (`sizes['att:<id>']`), else `maxAttachChars` each — plus `said`, plus 600 per card in `with`; of a `done` report `DONE_CHARS` at most. */
export function frameSize(env: Envelope, policy: Policy, sizes?: Record<string, number>): number
/** Backoff after `attempts` failed runs in a row: retryMs, then 5 min, then 30 min. */
export function retryDelay(attempts: number, policy: Policy): number
/** Mail of the manager's queue that may ride on a boss prompt: done/partial reports, replies, the office's notes about work he did with a member himself (`ride`), and what wakes nobody (`quiet`). */
export function rideAlong(queue: Envelope[]): Envelope[]
/** What `crew-dev` is handed of its queue: the mail of one wish (`wish`, the one ordered first) and mail that names no work. `plan` cuts its batch from this, and gives it a place of its own beside `maxParallel`. */
export function wishMail(queue: Envelope[], ledger: Ledger, dev: string): { wish?: string; mail: Envelope[] }
/** Everything the office should do now. Each action's precondition is removed by applying it, so applying all of them and planning again yields nothing new for an unchanged world. */
export function plan(input: PlanInput): Action[]
/** The seats a plan would start (a run or a compaction) if no session were open elsewhere: what is worth the live-session check and the fast tick. Empty while nothing can start. */
export function startable(input: PlanInput): string[]
```

`plan` covers, in this order: stale pending mail (`drop`, `pass`), member runs, manager delivery, obligations 1–2,
undeliverable mail, onboarding sync, compaction. A submanager (PROTOCOL 21, Its runs) is not woken by `done` and
`partial` reports before nobody it gave work in those items has anything to say who could (`together`), or one that is
not `done` has waited `managerHoldMs`; it is not asked for its own report meanwhile; and one of them may run beside a
full `maxParallel`. A question it read and did not answer is asked for once, then passed (`pass`); so is what waits
`askPatienceMs` behind one that cannot run. What the obligations write goes to `superiorOf`. `quiet` mail wakes nobody
and makes no hand-over due. A member is runnable when mail wakes it **or** a sync of its core is ordered for now and can
be sent (`coreNow` of `src/core/coresync.ts`); only in the second case may its `run` action have an empty batch, and the
time of the order sorts it among the seats that wait. That clause is the one place where a sync of a core starts a run:
it puts nothing in a queue, uses no message of the day, and every test a run with mail must pass (a pause, the limit, a
hold, an open window, the number of runs at once, a cold start) holds for it too. `runtime.halted` set → no actions at
all. A compaction the boss asked for (`runtime.compactAsked`, for a member that has a conversation) takes its place
before the runs of the same pass, is not stopped by a pause, and skips every test of the natural rule; the natural rule
also asks the member's `compactAt` (the percentage reached **and** the growth above the baseline). A `ride` note in the
manager's queue never makes a hand-over due, and a manager at its limit is handed nothing. Why a seat cannot run is one
of `gone`, `paused`, `limit`, `hold`, `elsewhere` (a window, or a session live in another process), `retry`,
`unchecked`; an urgent notice about an order that cannot reach its seat is not written to the manager while the boss
himself holds that seat's window. The sync notice it writes names the members; the office puts the changed cards' text
in its place (`syncText`), since the scheduler has no files. A `run` action's `again` (the frame says "sent again") is
true only when the seat has failed attempts and the batch holds an id of the batch its cut-off run carried
(`SeatStats.lastBatch`): new mail for a seat that once failed is not marked. The scheduler knows three states of mail,
not two: queued, delivered, and *on its way* (in the books, still in `outgoing` because its sender's run or turn has not
ended); obligations and the manager's hand-over wait for the third.

### `src/core/view.ts`

```ts
export function phaseOf(input: PlanInput, seat: string): { phase: Phase; note: string }
/** `script` is `View.script`: the path of a member's window script with `{name}` for the member's name. An office that only looks on (`runtime.halted` is `OFFICE_ELSEWHERE`) draws as working whoever the books name (`host.inflight`, `host.compacting`), with no activity note. `harness`: the office's copy of the boss's harness; `View.instructions` is `instructionRows(crew, harness)` and `View.hooks` is `hookRows(crew, harness)`, each `[]` when it is absent. */
/** `memory`: the books of notes as the caller read them; `broken` is why neither they nor the positions can be trusted. `rows` stand as the pane draws them: the manager, those directly under it, each submanager with its members behind it, `crew-dev`. */
export type MemoryRows = { books: readonly BookRow[]; latest: readonly LatestRow[]; broken?: string }
export function buildView(input: PlanInput, office: string, script?: string, harness?: Harness, memory?: MemoryRows): View
/** The pane's tab `Instructions`: one row `{ id, whom, text }` for each instruction of the copy, in its order; `whom` is `whomText` against the team's seats (the manager's too), so a name that is no seat reads `ghost (no such seat)`; `text` is whole. No copy, no rows; a hook is no row among them. */
export function instructionRows(crew: CrewFile, harness: Harness | undefined): InstructionRow[]
/** The pane's tab `Permissions` (PROTOCOL 19): one row for each member in the order of the team but a submanager, the one that changes Crew last, from `rightsOf`, `SeatStats.refused`, `Runtime.hosts` and `Runtime.later`. Plain copies. */
export function rightsRows(input: PlanInput): RightsRow[]
export function rightsRow(input: PlanInput, member: Member): RightsRow   // of a submanager too, which has none in the view
/** The rows of the tab `Hooks` (PROTOCOL 16): one `HookRow` for each hook of the copy (`hooksOf`), in its order; `whom` as in an instruction's row; `match` is `''` for none; `run` is the command as one line (`commandLine`); `timeoutSec` is the seconds in force (`secondsOf`: 30 where the entry sets none). No copy, no rows; none either for a copy whose hooks cannot be read. */
export function hookRows(crew: CrewFile, harness: Harness | undefined): HookRow[]
/** `office closed`: the first line of the pane in a member's own window when no office runs the team. */
export const OFFICE_CLOSED: string
/** `the office is running in another terminal`: why an office is not working while another one holds its folder; the office and the wiring share it. */
export const OFFICE_ELSEWHERE: string
/** What a member's own window knows of the team: the books as they are on disk, whom the office is using by them, whose own window is open (by its beat), whether an office is there at all (`closed`), and the session's own figures as it has them now (`own`): its context as the engine reads it (`tokens` 0 = no reading), when its last turn in this window ended and which model answered it (`turnAt` 0 or absent = none yet), and whether a turn of it is in progress (`busy`). */
export type WindowInput = { now: number; crew: CrewFile; host: HostFile; running: string[]; compacting: string[]; open: string[]; closed: boolean; own?: { seat: string; tokens: number; window: number; turnAt?: number; model?: string; busy?: boolean }; /** The office's copy of the boss's harness as the session read it; absent when there is none or it cannot be read. `windowView` hands it to `buildView`. */ harness?: Harness; /** The branch each seat's folder stands on now, as the session read it itself; a seat that is not named shows none. `windowView` hands it on as `Runtime.heads`. */ heads?: Record<string, { branch: string; commit: string }>; /** How far each seat is behind, as the session read it from what the office stored and from the seats' own files (`lookOn` of `src/io/behind.ts`); a seat that is not named shows nothing of it. `windowView` hands it on as `Runtime.behind`. */ behind?: Record<string, BehindFacts>; /** What each open window has from its next start only: the session's own as it knows it, a colleague's as its beat says. `windowView` hands it on as `Runtime.later`. */ later?: Record<string, string[]>; /** The books of notes as the session read them. */ memory?: MemoryRows }
/** The team as a member's own window shows it: the rows `buildView` makes, built by a session that runs no office. With the office closed nobody is drawn as working and `halted` is `OFFICE_CLOSED`. The window's own row takes its context from `own` when that has a reading, and its warmth from the window's own last turn (PROTOCOL 12 Warm and cold): warm while `busy`; else by `turnAt`, when that is later than the books' `lastRequestAt`, with the model `own` names and without a launch key (a window runs with what it was started with); else the books' word. Not run: how long the provider keeps what a turn typed in a window wrote; the row takes the hour measured for a run. */
export function windowView(input: WindowInput, office: string): View
/** `2 waiting · close to deliver`: the status line of a member's own window while mail waits for its seat; undefined when none does. */
export function waitingLine(host: HostFile, seat: string): string | undefined
/** The mail of a seat's queue that somebody has to read: not what is no longer live, nor the office's own lines that ride with other mail. */
export function mailOf(host: HostFile, seat: string): Envelope[]
/** The manager's `status` tool and `/crew status`: one line per seat and per open work, compact. A seat's amount is the month's. A seat's line ends with its context percentage and its word (`orders · idle · sonnet·medium · $0.42 · 45% · cold`), and behind them what the member may do beyond the start of its kind and what it was refused (`may push, pr`, `refused merge 2×`), each left out while there is none. A submanager's line names whom it leads and what its module spent, and work that somebody else gave than whom a member stands under reads `W-5 for sales`. */
export function statusText(view: View): string
/** `/crew status` in a member's own window: `halted` as the first line when there is one, then the status text. */
export function windowText(view: View): string
/** `2 working · 1 needs you` (the surface puts the plugin's name before it); the halt reason while the office is halted; undefined when everyone is idle. */
export function statusLine(view: View): string | undefined
```

Phase, first match: `working` (a run is in progress; note = its activity, `compacting` for a compaction run) ·
`needs you` at its spend limit (note `limit reached ($5.00)`) · `elsewhere` (the boss has its own window open or
asked for it: `window open` or `window opening`, with ` · 2 waiting` where mail waits) ·
`needs you` (hold; an order reported blocked; a scope it is in is paused; note = why) · `retrying` (failed, note = error
and when it tries again) · `paused` · `elsewhere` (pending mail and its session is open in a terminal: `session open · 2
waiting`) · `queued`
(pending mail that wakes it, not running; note `cannot check sessions` while the liveness check fails) · `waiting` (it
reported blocked and its submanager can act: `for billing`; a submanager with orders out: `on payments, invoices`, from
three on `on 3 members`; an open ask/escalate of its own: `on payments #or7`) · `idle`. An order reported blocked needs
the boss only where the manager gave it, or a submanager that cannot run. The manager row: `working` while its turn runs
(note `team mail` in a turn the office started), `needs you` at its limit or when items addressed to it are open, else
`idle`. `SeatRow.pending` counts what waits for the seat's next run: the batch it is reading now is left out, and so is
`quiet` mail. `WorkRow.orders` and `.reported` count members and no submanager.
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
looks builds them the same way from what `lookOn` handed it. `SeatRow.choices`: the seat's own settings beside `defaultsOf`; the
default of `compactAt` is the team's rule (`policy.compactAboveTokens` as `30k growth`) or its percentage. `View.monthUsd` is the
sum of `host.spend.seats`; `View.models` is `modelNames(crew, host, runtime.models)`.

### `src/core/models.ts` (PROTOCOL 10 The pickers) — what a model's word stands for. Pure

```ts
export function modelName(id: string): string         // `claude-opus-5-6` → `opus 5.6`, `…[1m]` → `opus 5.6 1M`; '' for no such id
export function modelsFrom(stdout: string): ModelName[] | undefined   // Claude Code's answer to the question of `src/io/models.ts`; nothing but words and names is taken out of it
export function modelNames(crew, host, asked: Runtime['models']): ModelName[]   // that answer, and over it what a member's last run got, where that is newer and ran with the settings the member has now
export function modelShown(word: string, names: readonly ModelName[]): string   // the name, an id by its name, else the word
```

`ModelName` = `{ word, name, listed }`; `listed`: Claude Code has it in its own list. A word that is known from a run alone has its number
but does not make the menu shorter. No version stands in this code: what `opus` is depends on the installed Claude Code and
on the account.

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
/** The `task` of a seat's record: the work id and the first line of the order, at most 80 chars of it (`W-3 Add discount codes to checkout`). The onboarding order's text is the office's own, so its task is `onboard` alone. `''` without an order. `title`: stands for that line. */
export function taskOf(order: Pick<Envelope, 'work' | 'text'> | undefined, title?: string): string
/** The title of the work item for the member that changes Crew, whose order begins with a heading; undefined for any other seat. */
export function wishOf(crew: Pick<CrewFile, 'members' | 'works'> | undefined, seat: string, order: Pick<Envelope, 'work'> | undefined): string | undefined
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
/** The harness once a seat is gone for good: what was for it alone goes, and its name goes out of what is for others too. `instructions` and `hooks`: how many went. Hooks that cannot be read stay as they are. */
export function withoutSeat(harness: Harness, seat: string): { harness: Harness; instructions: number; hooks: number; changed: boolean }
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
/** The block a seat reads: `[crew] the boss's instructions for you (they hold until the boss changes them)` and under it `  <id>. <text>` for each, a further line of a text set in under the first. `''` for an empty list. Not run: whether a model obeys text that stands indented under a line of the office. */
export function harnessText(list: Instruction[]): string
/** `[crew] the boss took the instructions for you back`: what a seat reads when the last instruction for it is gone and its conversation still holds the list. */
export const HARNESS_BACK: string
/** What a delivery is remembered by: `1,3|74|<16 hex digits>`: the ids, the length of the list's lines and two 32-bit FNV-1a passes over them. `''` for an empty list. */
export function harnessDigest(list: Instruction[]): string
/** `?`: what stands in the books in place of a digest once a conversation was compacted. No digest reads like this, so the seat gets its list again, and a seat whose list is empty by then is told so. */
export const HARNESS_UNKNOWN = '?'
/** What a seat's next prompt carries of the harness, and of what the boss lets it do (PROTOCOL 19). `seen`: the digest of what its present conversation last read (`''` = nothing, `HARNESS_UNKNOWN` after a compaction). `rights`: a member's `rightsText`; `''` = nothing beyond its own folder, and for the manager. Undefined when the conversation holds both as they are. Else `text` (each half that changed, whole, or the line that takes it back) and the `digest` to remember once the prompt was read: the list's, and behind a `#` the hash of `rights` where there is any. */
export function harnessDelivery(harness: Harness, seat: string, seen: string, rights?: string): { text: string; digest: string } | undefined
/** What the books hold once the conversation that read `seen` was compacted: each half it had read is `?`, one it had not stays away. */
export function harnessForgotten(seen: string): string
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
/** `mcp__crew__`: how the engine's names of Crew's own tools begin. A hook's `tool` that begins so is refused, in the file and in the command (`unhookable`), but for `COMMAND_TOOL`. (Which tools are Crew's own when one is called is `ownTool` of `src/core/hooks.ts`, by their whole names.) */
export const OWN_TOOLS: string
/** `mcp__crew__command`: the manager's tool `command`, the one tool of Crew's own that the boss's hooks hold for (PROTOCOL 16). */
export const COMMAND_TOOL: string
/** A hook's `tool` that names a tool of Crew's no hook applies to: it begins `mcp__crew__` and is not `COMMAND_TOOL` (in whatever case). */
export function unhookable(tool: string): boolean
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

`byName(harness: Harness): Harness` is the harness as `crew-dev` has it (PROTOCOL 17): without the instructions for
`all` and without the `after` hooks for `all`; a hook `before` a call that is for `all` stays, and a harness whose
hooks cannot be read stays one.

### `src/core/hooks.ts` (PROTOCOL 16) — the rules of the boss's hooks

Pure, imports only `src/core`. Which hooks apply to one tool call, which tools have a guard for a seat, the line a
command reads on its standard input, what a command's end means, and the lines a member's run leaves. Nothing here
starts a command or reads a file: that is `src/io/hooks.ts`.

```ts
/** Whether a tool is one of Crew's own, by its whole name: `mcp__crew__send`, `…card`, `…work`, `…status`, `…spend`, `…change`, `…release`, `…note`, `…decide` (the tools of `MANAGER_TOOLS`, `MEMBER_TOOLS` and `DEV_TOOLS` but `command`, which the boss's hooks hold for). No hook applies to one. Never by how the name begins: a tool of another server that is also called `crew` (`mcp__crew__shell`) is not Crew's. */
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

Pure: the text of a working tree's `HEAD` file in, the words for the line `Branch` of the details out.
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
/** The branch as the parts of the line `Branch` of a seat's details: `[<the whole name>]`, cut at its start (`… ` and its end) only where it is longer than `room` (at least 4); `['none', <commit>]` on no branch (`['none']` without a commit); `[]` for null. */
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
/** What `git status --porcelain -z --ignored` lists, by name: what is not committed, new files too, and what git is told to ignore. A folder ends in `/`. */
export function parseUnsaved(stdout: string): { changed: string[]; ignored: string[] }
/** One working tree as `git worktree list --porcelain` names it: its folder, its branch (`refs/heads/…`; `''` on none), whether git no longer finds the folder, and the reason it is locked for (`''` = locked without one; undefined = not locked). */
export type Tree = { path: string; branch: string; gone: boolean; lock?: string }
export function parseTrees(stdout: string): Tree[]   // with `-z` or without
/** The folders among them that count as copies: git still finds the folder, and has not locked it with a reason (git locks a copy with one while it checks it out, and a checkout that was cut off stays so). */
export function standing(trees: Tree[]): string[]
/** The branch names of `git for-each-ref refs/heads/…`. */
export function parseBranches(stdout: string): string[]
/** The untracked names in the order they are shown: files before folders, config-like files (`.env*`, `*.local*`, `*.properties`, `*.json`) first. */
export function sortUntracked(names: string[]): string[]
/** A name as one line shows it: white space and control characters as one blank, of a longer one the last 120 characters. */
export function shownName(name: string): string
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
/** The registry's key of a seat's beat: `window:<key(office)>:<seat>`. */
export function beatKey(office: string, seat: string): string
/** A beat as it was stored. `later` is kept as far as it is a list of words; anything else in its place is left out, and the beat counts. */
export function beatOf(raw: unknown): WindowBeat | undefined
/** `open` and younger than 90 s; a beat from the future is as stale as an old one. */
export function isOpen(beat: WindowBeat | undefined, now: number): boolean
/** The start of a member's answer as a line carries it. */
export function answerHead(text: string): string
/** A line with exactly the fields of the type, or undefined when it has no `n`, time or session. A wrongly typed figure reads as 0. `harness` is kept only when it is a string: absent is not `''`. `arrival` is kept only when it is `true`; `notesAt` and `asked` only beside a `notes` that is not empty. */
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
/** How a terminal is started for a script, run in the script's folder with the script named from that folder: `cmd.exe /d /c start cmd.exe /k .\<name>.cmd` (the `.\` because cmd does not look in the current folder for a name alone where `NoDefaultCurrentDirectoryInExePath` is set) · `open <name>.command` · one `sh -c` that tries five terminal programs with `./<name>.sh`. `custom` (crew.json `terminal`) takes the table's place, with `{script}`, `{dir}` and `{name}` filled in. Undefined under WSL with no `custom`. */
export function terminalArgv(input: { platform: Platform; name: string; dir: string; script: string; custom?: string[] | null }): string[] | undefined
/** `open-shop.cmd` on Windows, `open-shop.command` on macOS, `open-shop.sh` elsewhere; it lies in the office folder. */
export function launcherFile(product: string, platform: Platform): string
/** The text of an office's launcher (PROTOCOL 2): into the `manager` folder beside itself, then `--resume <id>` and, on an error, `--session-id <id>`; one start without an id while `sessionId` is empty or more than a plain word. The live folder `../.crew/live` when its hooks/hooks.json is there at the start, else `plugin`: the mod's folder, when it is not installed. Both ways always stand in the text. */
export function launcherText(platform: Platform, parts: { claude: string[]; plugin?: string; sessionId: string }): { text: string } | { error: string }
/** The folder a launcher's text names for an office without a live folder (`plugin` above), read back; undefined for an installed Crew and for a text that is no launcher's. */
export function launcherPlugin(platform: Platform, text: string | undefined): string | undefined
```

The Windows form of a member's script, as `scriptText` writes it (CRLF line ends):

```
@echo off
chcp 65001 >nul
setlocal                                             what the block sets and the folder it enters leave with the script
(
cd /d "<root>" || (echo crew: the folder of this member cannot be entered & pause & exit /b 1)
set "GIT_TERMINAL_PROMPT=0"                          one line per variable of `windowArgv`: the kit, and what keeps the remote side shut
call "<claude>" -n "<product>-<name>" … --resume "<id>"
if errorlevel 1 call "<claude>" -n "<product>-<name>" … --session-id "<id>"
if errorlevel 1 pause
exit /b
)
```

The sh form is two lines: `#!/bin/sh`, then `cd '<root>' || exit 1; export NAME='value'; …; <command> --resume '<id>'
|| <command> --session-id '<id>'; exit`. A flag is written bare, every other word quoted. On a `call` line a `%` is
written four times and a closing `\` is doubled; on the `cd` and `set` lines a `%` is written twice. The launcher
(`launcherText`) has no `setlocal`: it sets no variable. It has two such blocks, `if exist "..\.crew\live\hooks\hooks.json"
( … exit /b )` with the live folder and `( … exit /b )` as described, and in sh one line `if [ -f … ]; then …; else …; fi; exit`.

### `src/core/change.ts` — Crew's own code and the changes to it, as text

A **version** is one complete copy of Crew's code, named by a commit; the **store** is the bare repository
`<home>/.crew/code.git`: its branch `upstream` is Crew as it was delivered, its branch `live` is that plus the owner's
changes, one commit each. A change he took back stays below `refs/undone/`.

```ts
/** One commit of `live` as the owner reads it. `removed`: how many tests it took out. `safety`: it touched the code of a safety rule. `update`: the delivered version it is or brought in. `wish`: what it was made for. */
export type Change = { commit: string; at: number; note: string; removed: number; safety: boolean; update?: string; wish?: string }
/** A version ready for the checks, not on `live` yet. `base`: the commit of `live` it was compared with. `clean`: git alone made it (an update). */
export type Candidate = { folder: string; commit: string; tree: string; base: string; update?: string; note: string; safety: boolean; clean?: true }
/** What the store holds after `prepare`. `waiting`: a delivered version `live` does not contain. `missed`: why the delivered Crew could not be looked at this time. */
export type Prepared = { live: string; upstream: string; version: string; waiting?: { version: string }; missed?: string }
export type Source = …                                 // source.json: the installed plugin of an id, or a folder
/** A change as one line for him: the note, then `with Crew 0.1.4`, `2 tests removed`, `safety rule changed` where they are true. */
export function noteText(change: Pick<Change, 'note' | 'removed' | 'safety' | 'update'>): string
export function noteError(note: string): string | undefined   // why a note is none: empty, more than one visible line, over 100 characters
export function wishLine(wish: string): string         // the name of a wish as `Change.wish` keeps it: compare with this
export function isCommit(text: string | undefined): text is string     // a full commit id, 40 hex digits
export function isCommitStart(text: string): boolean                   // the first 7 to 40 of them
```

The rest is what src/io/code.ts runs git with (`gitEnv`, `storeConfig`, `cloneConfig`, `ownConfig`: none of the owner's
settings counts, and none a model wrote in its clone), what of a folder is a delivered Crew (`isDelivered`), and the
refusals a model reads (`conflictText`, `undoneText`, `fixedText`). `SAFETY_FILES`, `SAFETY_CALLS` say what `safety` means;
`FIXED_PATHS` are the files the way back rests on, which no change may touch.

### `src/core/live.ts` (PROTOCOL 2 The live folder, The rescue script) — the live folder, as text

```ts
export const BACKS = 3                   // how many versions the way back reaches: back1.json … back3.json
/** A version's id: the first 12 digits of its commit. Answers for any text; `isCommit` of src/core/change.ts says whether it was one. */
export function shortId(commit: string): string
/** A version's id, which is also the name of its folder: 12 hex digits. */
export function isId(id: string): boolean
/** Whether a session loaded from this folder runs from an office's live folder, any office's: `…/.crew/live`, or a folder in it. */
export function isLiveFolder(folder: string): boolean
export const LIVE_PLUGIN: string         // the live folder's plugin.json
/** The text of hooks/hooks.json, and of a back file, that switches a version on. */
export function slotText(id: string): string
/** The version such a text names; undefined for every text that is not exactly that (line ends and blanks do not count). */
export function slotOf(text: string | undefined): string | undefined
/** state.json. `trying`: a version that was switched on and has not proved itself (`from`: the one before it, absent when the delivered Crew ran; `say`: the lines to show once it has; `note`: what it is called when it does not start; `halted`: why the office stood still at the switch). `say`: lines the version that ran wrote for the next one. `failed`: a version that did not start in this office; `told` once he was told. */
export type LiveState = { trying?: { to: string; from?: string; at: number; say: string[]; note?: string; halted?: string }; say?: string[]; failed?: { id: string; note: string; reason: string; at: number; told?: boolean } }
/** state.json field by field; a part that names no version is left out, a text that is none of ours is {}. */
export function readState(text: string | undefined): LiveState
export function stateText(state: LiveState): string
/** tried.json, oldest first: the versions of which a look got to its end in this office, and those that did not start here. In neither list: never at work here. */
export type Tried = { ran: string[]; failed: string[] }
export const TRIED_KEPT = 200            // the most of each that are kept
export function readTried(text: string | undefined): Tried
/** With what a version showed now, which counts whatever it did before. The same object when nothing is new. */
export function withTried(was: Tried, id: string, how: keyof Tried): Tried
export function triedText(tried: Tried): string
/** `crew-back.cmd` · `crew-back.command` · `crew-back.sh`. */
export function rescueFile(platform: Platform): string
/** The rescue script: the same text for every office, ASCII alone. */
export function rescueText(platform: Platform): string
```

The .cmd texts (the launcher with two blocks, the rescue script) were never run on Windows. The sh texts were run on
macOS, in a folder whose name holds a blank, `%`, `&`, `'`, `$` and letters outside ASCII; the rescue script also killed
before each of the programs it starts and run once more.

### `src/core/golive.ts` (PROTOCOL 18) — when a changed Crew goes live, and every line about it

```ts
/** What a load of new code would run into. `busy`: something that lasts (a question, a turn being handed over); `brief`: what is over in a moment. `released`: this run has released what waits. */
export type Way = { runs: { seat: string; released?: boolean }[]; turn: boolean; busy: boolean; brief: boolean }
/** `switch` now; `soon`: put this look off, begin nothing; `wait`. `urgent`: `/crew back` and `/crew now`, which do not wait for runs. */
export function due(way: Way, urgent?: boolean): 'switch' | 'soon' | 'wait'
export const HOLD_MS: number              // ten minutes
export type Hold = { since: number; past?: string[] }
/** Whether new runs are kept back. `past`: what was in the way when the ten minutes were over; when all of it has ended they begin anew. */
export function holding(hold: Hold | undefined, way: Way, now: number): { hold: Hold; keep: boolean }
/** What a switch brings and takes away, newest first. */
export type Step = { added: Change[]; removed: Change[] }
export function isWish(title: string | undefined): boolean        // a work item about Crew itself, by its title
export function wishOf(crew: Pick<CrewFile, 'product' | 'createdAt'>, work: string): string     // the name a release carries (`wishName`), as `Change.wish` keeps it
/** The pane's line; `until` is its end by itself, for a pane that is too narrow for one line. */
export function waitLine(step: Step, until: Until): { text: string; until: string }
/** What became of a wish: every change released for it since its newest order, newest first, and where the newest stands in this crew. */
export type Outcome = { changes: Change[]; at: 'on' | 'back' | { failed: string } | Until }
/** What the office says in front of a report about it: one line of its own, and under it, set in by two spaces, a line for each note. */
export function outcomeText(work: string, outcome: Outcome): string
export function unknownLine(work: string): string                  // the same when the store does not answer: not knowing is said too
/** What the question before `/crew back` and `/crew now` says: `removes: <note>` for each, `puts on: <notes>`, `stops: orders, payments`. */
export function commandFacts(step: Step, stops: string[]): string[]
/** `Crew's changes cannot be read now · <reason>`, and the way out where a changed version is on that `script` could take out. */
export function unreadLine(reason: string, script?: string): string
/** `not taken back · Crew 0.1.4 does not start here`: below what `/crew back` would take, nothing starts in this crew. */
export function deadEndLine(to: Change): string
// The rest are texts alone: switchedLines, backLine, notesOf, stepText, readyLine, failedLine, wayOut, brokenLine,
// toldLine, changesText, whyOff, updateLine, notTakenLine.
/** joining.json: how long another office may still be at joining that version with the changes, a quarter of an hour at most; 0: nobody is. */
export function joiningFor(text: unknown, version: string, now: number): number
export const promptOf: (text: string) => string    // a prompt as a turn's note keeps it: its first TYPED_CHARS characters
/** What a session keeps of the prompts he typed (the last three) and of the open turn, for a load of the code in the middle of it. The same prompt twice in a row is one, but not when the first went with a wish. */
export function withTyped(note: TurnNote, text: string, at: number): TurnNote
/** A prompt that was stopped on its way in is off the record again; `before`: what was on it then. */
export function withoutTyped(note: TurnNote, before: readonly TypedPrompt[], text: string): TurnNote
/** The order for `wish` took these prompts along: they stay, marked with it. What he typed since is not marked. */
export function withOrdered(note: TurnNote, texts: readonly string[], wish: string): TurnNote
/** The prompts for an order: `before` went with another wish; `now` are new, or went with `wish`, which the order goes on with. */
export type Typed = { before: string[]; now: string[] }
export function typedOf(typed: readonly TypedPrompt[], wish?: string): Typed
/** Undefined: no turn runs. `by`: who started it; `his`: it holds a prompt of his. */
export function withTurn(note: TurnNote, turn: { by: 'boss' | 'office'; his: boolean } | undefined): TurnNote
/** The mail that was handed over and has no turn yet, the beginning of each (`MAIL_CHARS`, 200). */
export function withMail(note: TurnNote, mail: readonly string[]): TurnNote
```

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
/** The answer to `settingsWords()`: records `<scope>` NUL `<key>` LF `<value>` NUL in git's order. Only the first LF ends the key (a CR in front of it is dropped); an empty value is the key, LF and nothing; a key with no value at all is the key alone (value `''`). `''` → no record. `unknown`, which Apple's git prints for the config it ships, is read as `system`. Any other field in a scope's place that is none of the five words, or a scope with nothing behind it, is itself read as a record with the scope `local`, and the next field is looked at anew: a value whose place cannot be told is the repository's own. Undefined when the text is not empty and does not end with a NUL: it is no answer. */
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

### `src/core/behind.ts` (PROTOCOL 10 How far a seat is behind) — what a seat's row and details say of it, and two commands, as words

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
/** The branch as a row writes it: `…/<rest>` for a branch under `crew/<seat>/`, any other name whole, `no branch` on none, `''` for null. */
export function branchShort(seat: string, head: SeatRow['head']): string
/** The number part: `3 behind`, `up to date`, each with ` · local` for a local target; `not fetched` (`stale`); `gone on <remote>`; `''` for null, `wait` and `missing`. */
export function behindWord(behind: SeatRow['behind']): string
/** How a seat at rest stands, in `room` cells, as the two texts its row draws side by side: `lead` (the branch, the number part, and the ` · ` in front of the sign) and `sign`, the sign of the seat's core (`SeatRow.core.sign`: `core behind`, `core ?`, `sync ordered`, `syncing`, or `''`); `warn` says that the sign stands in the warning colour, and is false without a sign. Together they read `<branch> · <number part> · <sign>` and are never wider than `room`. Too wide: the name is cut at its start (`… ` and its end), down to 8 of its chars beside the mark; then the number part leaves and the name gets back what fits beside the sign; then the name leaves and the sign stands alone. A name of fewer than 10 chars is never cut for another part. No branch: the number part and the sign, then the sign alone, then nothing. A row without the key `core` reads as one without a sign. */
export function rowParts(row: Pick<SeatRow, 'name' | 'head' | 'behind'> & { core?: SeatRow['core'] }, room: number): { lead: string; sign: string; warn: boolean }
/** The parts of the line `Branch` of the details behind the name (PROTOCOL 10 has every text). `clock` writes a time of today. */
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

### `src/core/asks.ts` (PROTOCOL 10 Pane, Commands through the manager) — the questions the mod asks the boss

```ts
/** The engine's tool behind `$.ui.ask`: `AskUserQuestion`. */
export const ASK_TOOL: string
/** A question and its two labels. Only `yes` goes on. */
export type Ask = { question: string; yes: string; no: string }
/** `no`, then `yes`: a bare Enter picks the first label. */
export function askLabels(ask: Ask): string[]
/** `Compact <seat>? Its chat history is replaced by a summary.` · `Compact` · `Cancel` */
export function compactAsk(seat: string): Ask
/** `Clear <seat>? It forgets its chat history. Its notes, its card and its open orders stay.` · `Clear` · `Cancel` */
export function clearAsk(seat: string): Ask
/** `Drop instruction 3? Are you sure?` and the instruction or the hook itself in the line under it · `Drop` · `Cancel` */
export function dropAsk(what: 'instruction' | 'hook', id: number, line: string): Ask
/** `Drop note 14 of orders? Are you sure?`, `shared note 6 (everybody)`, `decision 3 (billing)`, with its sentence in the line under it · `Drop` · `Cancel`. `whom`: whom it is for. */
export function noteDropAsk(what: { of: string } | { list: 'shared' | 'decision'; whom: string }, n: number, says: string): Ask
/** A work item somebody still works on (`still`: `stillWork` of `src/core/circles.ts`): `closeAgain` is what the manager's model reads at the first close, `closeAsk` the same as a question where the boss closes it. `closesNow`: nobody does, or it was `asked` within the last ten minutes. */
export const CLOSE_AGAIN_MS = 600_000
export function closesNow(still: readonly string[], asked: number | undefined, now: number): boolean
export function closeAsk(work: string, still: readonly string[]): Ask
export function closeAgain(work: string, still: readonly string[]): string
/** The question of the button `sync` as a seat's row carries it (`SeatRow.core.ask`, written by `coreRow` of `src/core/coresync.ts`): the question, and the text of each answer. `now` is null where no run of the member can start now; the question then ends with the reason. */
export type SyncAsk = { question: string; now: string | null; later: string; no: string }
/** The answers in the order they are offered: `no` (a bare Enter picks the first), `now` (left out when null), `later`. Two or three labels. */
export function syncLabels(ask: SyncAsk): string[]
/** What an answer orders: `now` only for the very label that was offered (a typed `now` beside `now · from ~$3.68` is none), `later` for the label of `later`, undefined for `no`, a text of his own and everything else. */
export function syncPicked(ask: SyncAsk, answer: string): 'now' | 'later' | undefined
/** A question the mod raised itself: the tool is `AskUserQuestion` and `origin.plugin` (set by the engine alone) is this plugin. The guard lets it pass. */
export function ownAsk(tool: string, origin: { plugin: string }): boolean
/** The question of the manager's tool `command` (PROTOCOL 10 Commands through the manager): `Run /crew <shown>?`, `shown` being the command as `src/core/commands.ts` shows it, with the labels `Cancel` and `Run` in that order (a bare Enter picks the first). Only `Run` runs. `facts`: lines that stand under the question (what `allow` would open, what `back` and `now` would change). */
export function commandAsk(shown: string, facts?: string[]): { question: string; labels: string[] }
/** `Run`: the one label that runs the command. */
export const COMMAND_RUN: string
/** `NOT RUN: the boss said no.` · `NOT RUN: the boss said no to a crew command. Wait for their next prompt.` · `NOT RUN: the turn that asked has ended.` · `this session has no terminal` (the reason `unasked` gives where nothing is asked). */
export const SAID_NO: string
export const NO_AGAIN: string
export const ASK_ENDED: string
export const NO_TERMINAL: string
/** `NOT RUN: the boss could not be asked (<reason>). Tell them the line to type: /crew <shown>` */
export function unasked(reason: string, shown: string): string
/** What came back from that question, as the model reads it: `Run` runs; `Cancel` and a rejection that `dismissed` reads are `SAID_NO`; a text of his own is `NOT RUN: the boss answered: <text on one line, at most 200 chars>. They did not choose Run: follow their words, and call again only if those ask for it.`; any other rejection is `unasked(askFailure(error), shown)`. `no`: `Cancel` and every rejection, not a text of his. `yes`: the label that runs it where the command has a question of its own (`Fire`). */
export function commandAnswer(answer: { picked: string } | { error: unknown }, shown: string, yes?: string): { run: true } | { run: false; text: string; no: boolean }
/** The ask rejected because the boss closed its dialog (the rejection's text holds `dismissed` or `rejected`, in whatever case; Esc gives the second): a cancel, with nothing to tell him. The pane's questions and the tool `command` read it alike. */
export function dismissed(error: unknown): boolean
/** Why an ask that rejected for any other reason could not be answered, on one line of at most 120 chars, without the engine's own lead-in. */
export function askFailure(error: unknown): string
```

### `src/core/remove.ts` (PROTOCOL 20) — what goes with a member and with a crew, as text and decisions

```ts
/** `.crew/gone`: where the folders of members that were let go wait to be deleted, each as `<name>-<n>/`. `note.json` beside it says whose it was. */
export const GONE: string
export const NOTE: string
/** `.crew-gone-<n>`, directly in the office folder: a crew that is being deleted. */
export function crewTrash(n: number): string
export function isCrewTrash(name: string): boolean
/** The folders of an office that are looked into to tell Crew's files from others: `''`, `members`, `desks`, `cards`, `work`, `work/modules` (the texts of submanagers that are gone), `manager`, `manager/.claude`. */
export const LOOKED_INTO: readonly string[]
/** `parts`: what is moved away, below the office with `/`: `crew.bak.json` and `crew.json` first, a folder whole where nothing in it is somebody else's. `others`: what is not Crew's and stays; a folder ends in `/`. `links`: places of Crew's that are links. */
export type Sorted = { parts: string[]; others: string[]; links: string[] }
/** `names`: every member, present and former. `lists`: what lies in each folder of `LOOKED_INTO` that is there. */
export function sortOffice(product: string, names: readonly string[], lists: Readonly<Record<string, readonly DirEntry[]>>): Sorted
/** What a system drops into any folder somebody looks into (`.DS_Store`, `Thumbs.db`, `desktop.ini`): nobody's. */
export function isDropped(entry: DirEntry): boolean
export type Kept = { branch: string; commits?: number }
/** `where` of commits in a member's folder that is a clone of its own, no working tree of the boss's repository. */
export const OWN_CLONE = '.'
/**
 * What goes with a member and would be missed: `changed` and `ignored` by name; `loose` commits (`where`: a submodule's name, `''` for
 * the copy, `OWN_CLONE`); `files` in its folder that are neither Crew's nor git's; `unknown`: something could not be asked; the
 * branches that stay (`kept`, or all of them: `shared`) and those that go although nothing is lost (`goes`); how many instructions
 * and hooks are for it alone; `unreleased` work of `crew-dev`; `moduleText`: a submanager wrote its `MODULE.md`, which is kept; `away`: the boss's own folder it works in (an office from before
 * copies), where its conversation stays.
 */
export type Loss = { name: string; source?: string; changed: string[]; ignored: string[]; loose: { where: string; commits: number }[]; files: string[]; unknown: boolean; kept: Kept[]; goes: string[]; shared: boolean; instructions: number; hooks: number; unreleased?: true; moduleText?: true; away?: string }
export function noLoss(name: string): Loss
/** What a second look names that the first one did not. Less than before is no news. */
export function lostMore(before: Loss, now: Loss): boolean
/** The questions. Every name in them that somebody else gave is made one line first (`shownName`, `safeLine`). `working`: a run of it is under way. `former`: it is off the team already; the label is `Delete` then, else `FIRE`. */
export const FIRE = 'Fire'
/** What `to` takes over from a submanager: its members, the open orders it gave, the items it has an order in itself. */
export type HandedOn = { to: string; team: string[]; gave: { seat: string; work: string }[]; part: string[] }
export function handedOn(crew: Pick<CrewFile, 'members' | 'modules'>, ledger: Pick<Ledger, 'open'>, name: string, to: string): HandedOn
export function fireAsk(loss: Loss, opts?: { working?: boolean; former?: boolean; handed?: HandedOn }): Ask
export function deleteAsk(input: { product: string; office: string; team: readonly string[]; losses: readonly Loss[]; parts: readonly string[]; others: readonly string[] }): Ask
export function halfAsk(product: string, office: string): Ask      // before a deletion goes on that nobody began on this computer
export function goneAsk(product: string, office: string): Ask      // about a crew whose folder is not there any more
/** Why a conversation is still there: no `claude` that knows the command, a plan that names other things too, an error. */
export type Unpurged = 'unknown' | 'mixed' | 'failed'
/**
 * How a deletion ended: branches that stayed; paths that are still there (`left`), and those that were not tried since this computer
 * did not show how it treats links (`unsafe`); folders whose conversations are still there; the boss's own folders in which a member
 * worked (`away`); repositories whose git could not be asked; `blind`: nobody knows any more which repositories they were; `empty`:
 * the office folder, empty and in use; `late`: what some program wrote there again meanwhile.
 */
export type Ended = { kept: { source: string; branches: string[] }[]; left: string[]; unsafe: string[]; talks: { folder: string; gone: boolean; why: Unpurged }[]; away: string[]; unasked: string[]; blind?: true; empty?: string; late: string[] }
export function noEnd(): Ended
export function endText(end: Ended, again: string): string        // the rest of an answer; `again`: the command that tries once more
export function firedText(name: string, end: Ended, handed?: HandedOn): string
export function deletedText(product: string, end: Ended, others: readonly string[], office: string): string
export function inUse(who: string, windows: boolean, part: string): string      // why `part` could not be moved, and what to do
export function pasteLine(target: string, plugin: string | undefined): string   // `claude "/crew delete shop"`; `target`: the name, or the folder where the name leads to another crew too
/** Whether everything a dry run of `claude project purge` names belongs to `folder`. `claude`: Claude Code's own folder in every spelling it may print. `beside`: the folders beside this one (`orders-2` begins like `orders` once `/` is written as `-`). Below `projects/` only a name that begins with this folder's counts, elsewhere only one that begins with a conversation's id. An item of a kind that is not known, or none at all: false. */
export function planFits(text: string, folder: string, claude: readonly string[], beside?: readonly string[]): boolean
```

### `src/core/loop.ts` (PROTOCOL 20 Esc and long work) — work that Esc does not end

```ts
/** Runs work in a loop of the session's own and answers what it answers, one after the other. Esc in the prompt ends every call to the engine a typed command or a tool call began, whoever makes it for them; work in a loop that began with the session goes on. */
export type OwnLoop = <T>(work: () => Promise<T>) => Promise<T>
/** Starts such a loop. Called where a session begins, never in a command. */
export function ownLoop(): OwnLoop
```

### `src/core/commands.ts` (PROTOCOL 10 Commands through the manager) — a `/crew` command read for the manager's tool

The pure part of the tool `command`: whether a text may run, in which group, and the text the question shows; how a
command's text is split, for the typed `/crew` and the tool alike; the texts the model reads. No engine and no office
in reach. The wiring runs the command through the same function as the typed `/crew` (`hooks/register.tsx`), handed
the same `args`, so the group and the text as shown come from the same split words that function runs.

```ts
/** What follows the first `count` words of a command's arguments, as typed (the words counted at the spaces). */
export function after(args: string, count: number): string
/** The file of `bring <name> <file>` as the office gets it: `after(args, 2)` with one pair of quotes around it dropped. */
export function bringFile(args: string): string
/** The five texts of when the tool is open, in the order they are checked: `Only the manager runs crew commands.` · `NOT RUN: only the manager's own turn runs a crew command.` · `NOT RUN: no turn of the boss's is running.` · `NOT RUN: a turn that team mail started runs no crew command. Say in your last line what the boss should run.` · `NOT RUN: this turn was not started by a prompt of the boss's.` */
export const NOT_MANAGER: string
export const NOT_OWN_CALL: string
export const NO_TURN: string
export const MAIL_TURN: string
export const NOT_HIS: string
/** `NOT RUN: a crew command is one line of visible characters. The boss has to type this one.` · `NOT RUN: too long to show the boss in one question (400 characters at most). The boss has to type this one.` · `NOT RUN: a budget amount is digits only.` */
export const UNSEEN_TEXT: string
export const TOO_LONG: string
export const BUDGET_DIGITS: string
/** `NOT RUN: a name before the text holds a space. Write several names as orders,payments, with no space.` (a word before the rest of the line of `hire --custom`, `instruct` or `bring` holds a space) · `NOT RUN: a word holds both kinds of quote marks. The boss has to type this one.` (a word the question shows word by word) */
export const SPACED_NAME: string
export const MIXED_QUOTES: string
/** The texts of PROTOCOL 10 Typed by the boss only: `init`, `open` and `delete`; `hook`, `hooks` and `unhook`; `compact manager`. */
export const OFFICE_TYPED: string
export const HOOKS_TYPED: string
export const OWN_COMPACT: string
/** The main loop's own model made the call: no `agentId`, and the engine raised it (`raisedBy`, the call's `origin.plugin`, is `engine`). */
export function modelsOwnCall(agentId: string | undefined, raisedBy: string): boolean
/** `NOT RUN: /crew <sub> does not read "<word>". Send only the words it reads.` */
export function extraWord(sub: string, word: string): string
/** `crew command failed: <reason>`, on one line; behind it the way out (`wayOut` of `src/core/golive.ts`) where there is one. */
export function commandFailed(error: unknown, way?: string): string
/** The transcript line of a command the tool ran: `manager ran /crew <shown> · <the first line of the answer>`, each part cut to 200 characters. For `allow` and `deny` every line of the answer, joined by ` · ` and cut to 400. `whole`: no question stood before it, so the command is not cut; a run of blanks in it is one. */
export function ranLine(shown: string, answer: string, whole?: boolean): string
/** `status`, `spend`, `permissions`, `catalog`, `notes` and `sheet`: run, and leave no transcript line. */
export function silentRun(sub: string): boolean
/** The list of forms that `help`, the empty command and an unknown word answer: one form a line, the forms that run at
 * once first, then those that ask, then `typed by the boss only: /crew alone, init, open, delete, hook, hooks, unhook,
 * compact manager`. The forms are those of the README's table "All commands". */
export const FORMS: string
/** What the typed `/crew` answers to a word that is no command. */
export const HELP: string
/** The words behind the commands about modules and notes, read once for the typed command and the tool; `error` is the usage line. `readHire`: `--under <submanager>` may stand anywhere among them; not asked for `--custom`, whose job is the rest of the line. */
export const SUBMANAGER_USAGE, MOVE_USAGE, HAND_USAGE, HIRE_USAGE, FIRE_USAGE, NOTES_USAGE, SHARE_USAGE, REFUSE_USAGE, DROP_USAGE: string
export function readSubmanager(rest: readonly string[]): { name: string; members: string[] } | { error: string }
export function readMove(rest: readonly string[]): { members: string[]; to: string } | { error: string }
export function readHand(rest: readonly string[]): { member: string; work: string } | { error: string }
export function readHire(rest: readonly string[]): { words: string[]; under?: string } | { error: string }
export function deskHead(rest: readonly string[]): string[]                   // the words before a custom member's job: `--custom <name>`, and `--under <submanager>` right behind them
export function readFire(rest: readonly string[]): { name: string; to?: string } | { error: string }
/** Where a note stands, as a command names it. A member that is called `shared` since before the lists had the word is named `member shared`. */
export type NoteBook = { list: 'shared' | 'decision' } | { seat: string }
export function readNotes(rest: readonly string[]): { book?: NoteBook } | { error: string }
export function readNote(sub: 'share' | 'refuse' | 'drop', rest: readonly string[]): { book: NoteBook; n: number } | { error: string }
/** Why one of these cannot be done, or would change nothing, in one line; undefined when it does something. `submanagerRefusal` is asked before the module is opened. */
export function submanagerRefusal(crew: CrewFile, name: string, members: readonly string[]): string | undefined
export function moveRefusal(crew: CrewFile, members: readonly string[], to: string): string | undefined
export function underRefusal(crew: Pick<CrewFile, 'members' | 'modules'>, to: string): string | undefined
export function handRefusal(crew: CrewFile, ledger: Pick<Ledger, 'open'>, member: string, work: string): string | undefined
export function fireRefusal(crew: Pick<CrewFile, 'members' | 'modules'>, name: string, to: string | undefined): string | undefined
/** `now` never asks; `ask` asks unless `crew.manager.ask` is false; `always` asks whatever is set. */
export type CommandGroup = 'now' | 'ask' | 'always'
/** The commands of the group `always`: `fire`, `clear`, `uninstruct`, `drop`, `back`, `allow`, `limit`, `budget`. */
export const ALWAYS_ASK: readonly string[]
/** `fire, clear, uninstruct, drop, back, allow, limit and budget still ask`: in the question before `ask=off`, in the answer to it, and in `/crew permissions` while it is off. */
export const STILL_ASK: string
/** Whether a command is put to the boss before it runs, with `crew.manager.ask` as it stands. */
export function asksFirst(group: CommandGroup, ask: false | undefined): boolean
/** What the tool does with one text. `forms` and `refused`: `text` is the answer, nothing runs and nothing is asked.
 * `command`: `args` (the text with a leading `/crew` dropped) is what the shared function runs; `sub` its first word;
 * `shown` the command as the question shows it; `group`. */
export type CommandRead = { kind: 'forms'; text: string } | { kind: 'refused'; text: string } | { kind: 'command'; sub: string; shown: string; group: CommandGroup; args: string }
/** Reads one text for the tool, in this order: a leading word `/crew` is dropped; no text, an empty one, `help` or a
 * first word that is no command (matched as typed: `HIRE` is no command) → `forms`; a character that is not visible
 * or not the plain space (a line break, a tab, any other control character, a format character, a line or paragraph
 * separator, a space other than U+0020, the blank letters U+115F, U+1160, U+3164, U+FFA0, U+2800, the variation
 * selectors, a lone surrogate, a private-use or unassigned code point) → `UNSEEN_TEXT`; `init`, `open`, `delete` →
 * `OFFICE_TYPED`; `hook`, `hooks`, `unhook` → `HOOKS_TYPED`; `compact manager` → `OWN_COMPACT`; a word shown word
 * by word that holds both `"` and `'` → `MIXED_QUOTES`; a word before the rest of the line of `hire --custom`,
 * `instruct` or `bring` that holds a space → `SPACED_NAME`; `shown` longer than
 * 400 characters or the text as sent longer than 2,000 (counted in characters, not UTF-16 units) → `TOO_LONG`; a word
 * the command would not read, and behind `allow` and `deny` an empty one or one of commas alone → `extraWord`; words a command
 * about modules and notes cannot be done with → `NOT RUN: <its usage line>`; a `budget` amount that is neither `+` and digits nor digits (none at all
 * too) → `BUDGET_DIGITS`. Else `command`.
 * How many words each command reads: `status`, `instructions`, `changes`, `back`, `now`, `sheet` none; `spend`, `fetch`, `permissions`, `catalog`, `notes` at most one; `pause`, `stop`,
 * `close`, `resume`, `run`, `talk`, `compact`, `clear`, `uninstruct` one; `budget`, `limit`, `move`, `hand`, `share`, `refuse`, `drop` two (the last three, and `notes`, one more where the first is `member`); `hire <path>
 * [name]` (`--under <submanager>` besides), `submanager` and `fire` at most two; `set`, `sync`, `bring`, `allow`, `deny`, `instruct` and `hire --custom` all that follows.
 * The group: `now` for `status`, `spend`, `changes`, `permissions`, `catalog`, `notes`, `sheet`, `deny`, and `pause`, `stop` and `close` with exactly one word (`pause all` asks);
 * `always` for the commands of `ALWAYS_ASK`, and for `set` when `parseSet` of its words gives a patch with anything but `model`, `effort`, `autocompact`, `compactAt` and `paused`;
 * `ask` for every other command (`set` with `base`, with `ask`, or with words that cannot be read among them). `shown`: the words joined by one space each, a word that holds a space or is empty in
 * double quotes, one that holds a quote mark in the quotes that keep it whole (single quotes around a word that holds a
 * double one); for `hire --custom <name>`, `instruct <whom>` and `bring <name>`, those words joined the same way, a
 * space, and the rest of the line as the office gets it (`after`, `bringFile`). */
export function readCommand(command: unknown): CommandRead
/** The origin kinds of a typed `/crew` that the boss raised himself: `composer`, `bridge`, `sdk`, `slack-ping`. A list of those that may run; every other kind (`unclassified` and kinds added later too) answers `TYPED_BY_BOSS` (`crew commands are typed by the boss`) and runs nothing. */
export const TYPED_ORIGINS: ReadonlySet<string>
/** True for a kind of `TYPED_ORIGINS`, and for no origin at all (an older engine, which ran every command). */
export function typedByPerson(kind: string | undefined): boolean
export const TYPED_BY_BOSS: string
```

### `src/core/typed.ts` (PROTOCOL 6, 21, 22) — which prompts the boss typed are in the turn that runs

Two things have to say so together: a prompt entered with an origin the engine attests as theirs, and the engine carried
it into the turn, as the text the turn begins with or as a row it stores in it. The wiring asks for the manager's
terminal, `src/member/talk.ts` for a member's window.

```ts
export type Seen = { text: string; at: number }
export const JOIN_WINDOW_MS = 300_000    // how long the prompt and the turn, or the row, are looked for in each other
export const SAME_MOMENT_MS = 2000       // how much earlier than the note of a prompt its row can be stored
export const plain: (text: string) => string                          // every run of white space as one blank
export function seen(list: readonly Seen[], text: string, now: number): Seen[]     // with one more; the last 8 within the window
export function holds(row: string, text: string): boolean             // its first line on a line of its own, and all of it there
/** The prompts a turn with this text began with: the one it is, or several in a row that make up all of it. None: nobody typed it. */
export function begunWith(typed: readonly Seen[], text: string, now: number): Seen[]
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
/** `SeatRow.core`: the state with its number and target, the sign, whether it warns, the line of the details, the button that is offered (`sync` exactly where `coreRefusal(c, 'mail')` is undefined and no sync is open; `no sync` while one is ordered), and the question (`now` null where `c.stop` is set). */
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

### `src/core/notes.ts` (PROTOCOL 22) — the memory of a crew: its rules and its texts

Pure; the files are `src/io/notes.ts`, who is given what is `src/core/circles.ts`. A note is a file that is written
once. What holds is worked out from the files and two small lists each time, so nothing that was replaced comes back by
itself. Whatever a model wrote stands in a prompt on a line of its own, set in by two spaces.

```ts
export const MAX_SAYS = 160, MAX_WHY = 400, MAX_WHERE = 200, MAX_SAID = 600, LIST_LINES = 100
// one note and its file
export type What = 'own' | 'shared' | 'decision'
/** `n`: of a shared note, the number of the member's note it was made from. `by`: what started the turn. */
export type From = { seat: string; n?: number; work: string; at: number; commit: string; by: '' | 'mail' | 'boss' }
export type NoteDraft = { says: string; why: string; where: string; for: readonly string[]; replaces?: number; said: string; had: readonly string[]; from: From }
export type Note = NoteDraft & { what: What; seat: string; n: number }     // `seat` '' for a shared one and a decision
export type Ref = string                                                   // `orders 14`, `shared 6`, `decision 3`; `member shared 6` for a member of such a name
export function refOf(note: { what: What; seat: string; n: number }): Ref
export function readRef(word: string, plain: { what: What; seat: string }): { what: What; seat: string; n: number } | undefined   // `plain`: the book of a bare number
export function noteText(what: What, note: NoteDraft): string
/** Undefined for a file that is none, or not whole: the line `from` is the last one. What a hand made too long is cut; only an older number can be replaced. */
export function readNote(at: { what: What; seat: string; n: number }, text: string | undefined): Note | undefined
export function pathOf(where: string): string                              // the path in it, for git; '' for none below the member's folder
export function placesIn(where: string): { path: string; within: string }[]   // every way to cut a path from what stands behind it, the longest first
// the small files. Each reader answers undefined for what it cannot be, which is never the same as empty
export type Gone = { at: number; by: string; why?: string }
export type NotesState = { v: 1; gone: Record<Ref, Gone>; refused: Record<string, Gone>; asked: Record<string, string[]> }   // the last two by `Proposal.key`
export type Dropped = Record<string, { at: number }>
export type Given = { sessionId: string; digest: string; at: number; asked?: string[] }   // `digest` '': compacted, and nothing could be put back
export type GitMarks = { v: 1; ids: Record<Ref, string>; seen: Record<string, { commit: string; of: string; old: Ref[]; open?: true; stuck?: true }> }
export function emptyState(): NotesState; export function emptyMarks(): GitMarks
export function readState, readDropped, readGiven, readMarks               // (value: unknown) => the type, or undefined
// what was read, and what follows from it
/** `broken`: what is there and cannot be read. Nothing is handed out or written then. */
export type Memory = { own: Record<string, Note[]>; dropped: Record<string, Dropped>; shared: Note[]; decisions: Note[]; state: NotesState; old: Ref[]; broken?: string }
export function emptyMemory(): Memory
/** What a member would have others know: a note for others, one in the place of a shared one (`of`), or a shared one taken out. `judge`: who says yes. */
export type Proposal = { ref: Ref; key: string; what: 'share' | 'replace' | 'drop'; note: Note; of?: Note; for: string[]; judge: string }
export function inForce(memory: Memory, what: What, seat?: string): Note[]                 // newest first
export function proposalsOf(crew: Crew, memory: Memory, judge?: string): Proposal[]
export function unreadOf(crew: Crew, ledger: Books, memory: Memory, module: string): Ref[] // made for a module that is gone, and given to nobody
export function lastNumber(memory: Memory, what: What, seat: string): number               // the highest one anything still names: a name can come back
export function withAsked(state: NotesState, keeper: string, keys: readonly string[]): NotesState
// the mark of a changed file: what git has to be asked, and the marks after its answers (`markNotes` of `src/io/notes.ts`)
export type Marked = { ref: Ref; path: string }
export function marksDue(memory: Memory, marks: GitMarks, seat: string, at: { commit: string; rest: boolean; ended: boolean }): { ids: Marked[]; head: Marked[] }
export function withIds(marks: GitMarks, found: Readonly<Record<Ref, string>>): GitMarks
export function differing(marks: GitMarks, notes: readonly Marked[], head: ReadonlyMap<string, string>): Marked[]
/** A note is old when its file is another one in the last commit and on the disk: until then it is the member's own work. */
export function looked(memory: Memory, marks: GitMarks, seat: string, commit: string, head: ReadonlyMap<string, string>, disk: ReadonlyMap<string, string>): GitMarks
export function unanswered(memory: Memory, marks: GitMarks, seat: string, commit: string): GitMarks
export function oldOf(marks: GitMarks): Ref[]
// what a conversation is given
/** `seen`: what it was last given; undefined for a new one and after a compaction. `now`: taken before the memory was read. `was`: whom each member stood under before. `module`: the text of a submanager's MODULE.md. */
export type Delivery = { crew: CrewFile; ledger: Books; memory: Memory; seat: string; seen: { digest: string; at: number } | undefined; now: number; cards?: Readonly<Record<string, Card>>; module?: string; was?: Readonly<Record<string, string>> }
export type Delivered = { text: string; digest: string; at: number; asked: string[] }      // `asked`: the proposals it tells of
/** Undefined: nothing is new. `text` can be '' for a new conversation; the digest is to be kept all the same. */
export function notesDelivery(input: Delivery): Delivered | undefined
/** `<position>|<hash of the lists>[|<its own notes it has through a list alone>]`: what a seat has read once it has read everything. The mark of a changed file is no part of it. */
export function notesDigest(crew: Crew, ledger: Books, memory: Memory, seat: string): string
export function sheetText(input: { crew: CrewFile; ledger: Books; memory: Memory; seat: string; cards?: Readonly<Record<string, Card>> }): string   // `Where things stand`; '' for nothing
export function whomText(names: readonly string[]): string                 // `everybody`, `billing (payments, invoices)`
export function sayWhom(names: readonly string[]): string                  // the same in a sentence: `billing, naming payments, invoices`
/** The crew as a submanager is told of it: a member joins once its onboarding was reported. */
export function learnedCrew(crew: CrewFile, seat: string, pending: readonly string[]): CrewFile
// the calls
/** What the office is asked to write: `share`, `decide`, `accept`, `refuse` or `drop`. A submanager hands it over as a line of its outbox. */
export type KeepRequest; export type KeepPlan = { write?: { what: 'shared' | 'decision'; draft: NoteDraft }; gone: Record<Ref, Gone>; refused: Record<string, Gone>; answer: (n?: number) => string }
/** `seat`: `boss` for a command or a button. `typed`: the boss's own words that count as a proof; undefined: they were proved before. `docs`: the texts `moduleAsked` named. */
export type CallCtx = { crew: CrewFile; ledger: Books; memory: Memory; seat: string; now: number; typed?: readonly string[]; docs?: Readonly<Record<string, string | undefined>>; offsetMin?: (ts: number) => number }
/** `write`: a note of the caller's own. `keep`: for the office. */
export type NoteCall = { do: 'refuse'; answer: string } | { do: 'read'; answer: string } | { do: 'write'; draft: Omit<NoteDraft, 'from'> } | { do: 'drop'; n: number; answer: string } | { do: 'keep'; request: KeepRequest; answer: string }
export function checkNote(raw: Readonly<Record<string, unknown>>, ctx: CallCtx): NoteCall
export function checkDecide(raw: Readonly<Record<string, unknown>>, ctx: CallCtx): NoteCall
/** The same function judges a request where it is made and where it is taken in: between the two a member can move, or somebody else said yes. */
export function checkKeep(request: KeepRequest, ctx: CallCtx): KeepPlan | { error: string }
export function withPlan(state: NotesState, plan: KeepPlan): NotesState
/** A line of an outbox of the kind `keep`, which `Kind` does not name, so that nobody takes it for mail; an older office passes it over. */
export function keepLine(seat: string, request: KeepRequest): Ready
export function isKeep(env: Pick<Envelope, 'kind'>): boolean
export function readKeep(value: unknown): KeepRequest | undefined          // held to the limits again
export function isDone(memory: Memory, request: KeepRequest, by: string): boolean   // an office that ended reads a line twice
export function requestText(request: KeepRequest): string
export function looksLikeKey(text: string): boolean
export function isSaid(said: string, typed: readonly string[]): boolean    // three whole words at least, or a whole prompt; white space folded
export function keptAnswer(crew: Crew, memory: Memory, note: Note, lost?: string): string
export function moduleAsked(read: unknown): string | undefined             // the module whose text a `read` asks for
export function readText(read: string, ctx: CallCtx): string
export const MEMBER_NOTE: ToolSpec, LEAD_NOTE: ToolSpec, DECIDE: ToolSpec  // a change of them counts `START_STAMP` up
// the pane and `/crew notes`
export const SHARED_BOOK = '*shared', DECISIONS_BOOK = '*decisions'        // no seat can have such a name
export type Clock = { now: number; offsetMin: (ts: number) => number }
export function whenText(at: number, clock: Clock): string                 // `17:31` today, else `26 Dec`
export function noteRows(crew: Crew, memory: Memory, book: string, at: Clock): NoteRow[]   // what waits for a yes first
export function bookRows(crew: Crew, memory: Memory): BookRow[]            // a proposal counts in the book of whoever answers it
export function latestRows(crew: Crew, memory: Memory, at: Clock): LatestRow[]             // the newest eight
export function noteId(row: Pick<NoteRow, 'part' | 'ref'>): string         // `14`; in a submanager's book `s7` and `d5`, since its two lists count apart
export function refIn(book: string, id: string): Ref | undefined           // `*shared` and `6` → `shared 6`, `billing` and `d3` → `decision 3`
export function notesAnswer(crew: CrewFile, memory: Memory, what: string, at: Clock): string
```

### `src/core/suite.ts` — the checks of a changed Crew, as text and data

Pure. What the two commands of Claude Code and a headless start print, what of it speaks against a change, the books of
the throwaway office, the words of a refusal. `src/io/checks.ts` runs it.

```ts
/** One test by its place (`file` with `/` on every system) · one that failed (`late`: it ran out of its time) · a run that came to its end. */
export type TestName = { file: string; name: string }
export type TestFailure = TestName & { detail: string; late: boolean }
export type Suite = { tests: TestName[]; failures: TestFailure[] }
/** The name a file that could not be loaded has among the failures. */
export const NOT_LOADED: string
/** The output of `claude plugin test`. Undefined without its last line, or when its counts are not those of its lines. */
export function readSuite(stdout: string): Suite | undefined
/** The last test file that was printed: a suite that hangs hangs there or in the file after it. */
export function lastFile(stdout: string): string | undefined
/** The failures `known` does not have (file and name) · what failed in both runs · how many tests of `before` are not in `after`: by name, whatever file they stand in; a test that is gone is no removed one when a new test of its file shares two thirds of the words of its name (it was renamed). */
export function newFailures(suite: Suite, known: TestName[]): TestFailure[]
export function failedTwice(first: Suite, second: Suite): Suite
export function removedTests(before: TestName[], after: TestName[]): number
/** The failing tests with their details, at most 4,000 characters, with the number of those left out. */
export function failuresText(failures: TestFailure[]): string
/** A kept result, `<home>/.crew/checked/<tree id>.json`: its text, and back. Undefined for a damaged one and for one made under another Claude Code. */
export type Kept = { v: 1; at: number; claude: string; pass: number; fail: number; tests: Record<string, string[]>; failed: Record<string, string[]> }
export function keptText(suite: Suite, claude: string, at: number): string
export function keptOf(text: string | undefined, claude: string): Suite | undefined
/** The errors and warnings of a failed `claude plugin validate --strict` with the file each is about, at most 1,500 characters. */
export function complaints(output: string, folder: string): string
/** A headless start: Crew's tools by their bare names, and the lines and the status it showed. */
export type Start = { tools: string[]; said: string[] }
export function readStart(stdout: string): Start
/** What Crew's own code threw, and why its office stopped, from the debug log of a start · which of its hooks threw, by the event's name. */
export function errorsOf(log: string | undefined): string[]
export function threwIn(errors: string[]): string[]
/** The first line that says the office does not work; judged by how a line begins. */
export function troubleOf(said: string[]): string | undefined
/** The crew file of the trial office: the same team, everybody paused and custom, nothing that reaches out of the trial, new conversation ids for all (`renamed`: old → new). */
export type TrialIds = { office: string; claude: string | null; terminal: string[] | null; next: () => string }
export function trialBooks(crew: CrewFile, ids: TrialIds): { crew: CrewFile; renamed: Record<string, string> }
/** host.json or ledger.json for the trial office, unknown fields kept: the new ids, nothing in progress, no mail for the main session · the counter of each outbox. */
export function trialText(text: string, renamed: Record<string, string>): string
export function trialCounters(text: string): Record<string, number>
/** The script that stands in for `claude` when the launcher is run (it writes down where and with what it was started) · what it wrote; undefined when it was not started. */
export function standInText(platform: Platform, said: string): string
export function startedOf(text: string | undefined, platform: Platform): { folder: string; args: string[] } | undefined
/** The name of a throwaway folder, and when it was made by that name. */
export function trialName(now: number, chance: string): string
export function trialTime(name: string): number | undefined
```

## io

### `src/io/sys.ts`

```ts
import type { EngineInterface } from 'claude-code'
/** The only file that touches `$.fs`, `$.process`, `$.store`, `$.model`, `$.clock`, `$.env`. Reads home once (`USERPROFILE`, else `HOME`). The four `store…` calls are `registryOf` (below), which gets `$.store` only for the rows an older Crew left. `claude` = `CLAUDE_CONFIG_DIR` and `.claude.json` in it, else `<home>/.claude` and `<home>/.claude.json`; read once. `create` = `$.fs.write(path, text, { ifVersion: 0 })`, the engine's own "only where nothing is". `remove` = `$.fs.remove`, `rename` = `$.fs.rename`; an engine that has no such call counts as one that refuses. `real` = `$.fs.stat(path, { resolve: true })` → `{ path: realPath ?? path, kind }`, undefined when missing. `sshEnv` = two `$.env.get` calls, `GIT_SSH_COMMAND` and `GIT_SSH`, each name spelled out at the call (one that cannot be read counts as unset). `exec` = `$.process.run(argv, { cwd?, timeoutMs?, stdin?, env? })` (`env` is handed on as a copy; not run: that a variable set to the empty text reaches a child as set and empty was never watched through the engine, and on Windows it may count as unset) (a time limit is cut to the engine's ten minutes; without one the engine's own 30 s hold); it never rejects. `$.process.run` rejects both for a command that cannot start and for one still running at its limit, and nothing in the rejection is declared to tell the two apart, so the clock does: `$.clock.now()` is read before the call and after a rejection, and a rejection at least the limit less 50 ms after the start answers `failed: 'time'`, an earlier one (and one where the clock cannot be asked) `failed: 'start'`. So every `exec` of the mod, git's too, reads the clock once more. An answer of which the engine handed on only the first part of standard output (it keeps 4 MiB of a stream) answers `cut: true`; what standard error lost is not marked. Not run: no real command was ever left to run into its limit, how early the engine's timer fires was never measured, and no real command ever wrote more than the engine keeps. */
export function sysOf($: EngineInterface): Promise<Sys>
/** Minutes east of UTC on this machine at `ts`, summer time included: the zone the calendar month of the spend record is counted in. Costs no call to the engine. */
export function localOffset(ts: number): number
/** `CREW_SEAT` / `CREW_OFFICE` of this process; both are then cleared with `$.env.set(name, undefined)`. `run` is `CREW_RUN`, the mark of a member's run, read and left in place: a session with no seat that carries it was started from inside a run (PROTOCOL 1). Three environment reads, one literal name each. */
/** `change` is `CREW_CHANGE`, the wish about Crew a run works on: read and cleared like the first two. */
export function takeSeatEnv($: EngineInterface): Promise<{ seat?: string; office?: string; run?: string; change?: string }>
/** `CREW_SEAT` and `CREW_KIT`, for what a session holds back before it has a role (PROTOCOL 19). Read and left in place: a load of new code reads them again. */
export function kitEnv($: EngineInterface): Promise<{ seat?: string; kit?: string }>
/** `CLAUDE_JOB_DIR`: the engine's own folder of a background session; undefined when it is not set. */
export function jobFolder($: EngineInterface): Promise<string | undefined>
/** Takes a member's variables out of a background session that is not the member's (PROTOCOL 1 A conversation that moves): `CREW_KIT`, and of the others those that hold what Crew alone writes. */
export function dropMemberEnv($: EngineInterface): Promise<void>
/** Gives a member's window that was moved what its own window was opened with: `CREW_KIT`, and the variables of `remoteEnv` that `env` names. False when one of them could not be written: the session then takes no seat. */
export function giveMemberEnv($: EngineInterface, kit: string, env: Readonly<Record<string, string>>): Promise<boolean>
```

### `src/io/registry.ts` — the registry's rows as files (PROTOCOL 2 The registry)

```ts
/** What it needs of the machine: `Sys` without the calls it answers itself. */
export type RegistrySys = Pick<Sys, 'now' | 'read' | 'write' | 'list' | 'real' | 'remove' | 'rename' | 'sleep' | 'log' | 'home'>
/** The engine's store of this plugin id, where an older Crew kept the rows. */
export type OldStore = { get: (key: string) => Promise<unknown>; set: (key: string, value: unknown) => Promise<void>; keys: () => Promise<string[]> }
export type Registry = Pick<Sys, 'storeGet' | 'storeSet' | 'storeEnsure' | 'storeKeys' | 'storeDrop'>
/** The name of a key's file: at most 40 readable characters, `-`, `hash16(key)`, `.json`. */
export function rowFile(key: string): string
/** `<home>/.crew/registry`; undefined without a home folder that can hold it (none, not absolute, a network path). */
export function registryDir(home: string | undefined): string | undefined
/** The registry of this computer. Without a folder for it all five calls are the old store's. */
export function registryOf(sys: RegistrySys, old: OldStore): Registry
```

- `storeGet`: the row's file, else the old store. A read that gives nothing while `sys.real` says that the file is there
  counts as a file being written, as text that does not parse does: read 5 times, 50 ms apart, then a rejection. The old
  row is never the answer for a file that cannot be read.
- `storeSet`: temporary file (`<row file>.<uuid>.tmp`), rename (5 tries, 30 ms apart), else a write in place. Sets of one
  key by one process are put in line. When the temporary file cannot be written the set rejects and the row is as it
  was. A set of undefined writes a file without `value`: the key reads as undefined, is not listed, and hides an old row.
- `storeDrop`: the row's file goes, behind the sets of its key that are on their way (5 tries, 30 ms apart). Where the old
  store holds a row of that key, a file without `value` is written instead.
- `storeKeys(prefix)`: only files whose name can belong to such a key are read. A file that cannot be read, and an old
  store that cannot, are logged and passed. Removes temporary files older than a day; nobody waits for that.

Not run: Windows, and an engine without `$.fs.rename` (every set would then take its 120 ms of tries and write in place).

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
  /** Paths the machine refuses to look at or into: `look` and `there` answer undefined for them, `list` nothing. */
  refused: Set<string>
  /** The registry's rows by their keys, with no files behind them (what the files are held to is `tests/registry.test.ts`). */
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
  /** When each file was last changed, by `key` of its path; one that is not named has time 0. */
  written: Map<string, number>
  /** What `sshEnv` answers: the two variables of the environment that name git's ssh program. Default: neither is set. */
  ssh: { command?: string; program?: string }
}
/** `claude`: what `CLAUDE_CONFIG_DIR` names; without it `Sys.claude` follows from `home`. */
export function fakeSys(init?: { files?: Record<string, string>; now?: number; home?: string; claude?: string }): FakeSys
```
`real` answers the path itself for an existing file or folder, follows `links`, and answers a link that leads nowhere
as it was spelled with kind `other`. `create` is refused by a link and answers false where a file or a folder lies.
`sleep` resolves at once and adds `ms` to `clock.now`: time never passes by itself. The registry's rows are JSON copies.
A child that cannot start answers code -1 with the reason on stderr, like `exec`. `execs` records each command's `env`
too, as a copy made when the command was started, and the handler of `onExec` gets a copy of its own.
Beside it: `tests/helpers/world.ts` (a pure world for scheduler tests: the office's state and the way the office
applies `plan`'s actions, with no files, processes or timers; it is a second copy of how the office applies a plan and
settles a run, and is changed together with `src/host/host.ts`), `tests/helpers/sim.ts` (a whole crew on one fake
machine, the real office and member side, each child played the way `claude -p` behaves), `tests/helpers/kit.ts`
(the engine beneath the plugin, for the tests of the wiring), `tests/helpers/fakegit.ts` (`fakeGit(fake)`: `git` on
the fake machine for every test that goes through a real hire — the commands `src/io/git.ts` runs, answered from
repos a test declares, with answers recorded from git 2.50.1, and the programs that copy files for `/crew bring` and for a skill (`cp -p`, `robocopy`; one file to a name or
several into a folder, each with the time of its original);
`status --branch` on a branch and `log -1 --format=%h` are recorded, the branch line of a detached commit and of a
repository without a commit are written as git's source writes them, not recorded; `rev-parse --absolute-git-dir`
is recorded too: `<top>/.git` for a main working tree, also asked below its top, `<top>/.git/worktrees/<name>` for
a linked one, exit 128 outside a repository, and the name of a linked tree's git folder as git hands it out, the
last part of the tree's path with the first free number behind it where that is taken (`repo`, `repo1`, `repo2`),
a freed name going to the next tree that is made; a drive path is answered with `/`, which is played, not recorded.
`--git-common-dir` beside it is the repository's own `.git`. `fsmonitor--daemon stop` answers that none runs (exit 128).
The fake writes no `HEAD` file by itself: a test that wants a branch read puts the file on the fake disk.
For the office's fetch, and for a member that goes, a `FakeRepo` has nine more fields, all empty unless a test fills them, so a repository a test
declares has no remote and its branches follow nothing: `remotes` (name → address), `upstreams` (branch → the remote's
name, `.` for a local one, and the ref there), `symrefs` (a name that only stands for another ref → that ref; `for-each-ref` with
`%(symref)` says so), `config` (the settings of the repository's own config file, scope
`local`, by their key: section and name in lower case, a remote's name or a url between them as written), `scoped`
(every other value git reads, each with its place: `system`, `global`, `worktree`, `command`, or one more `local`
value; `value: null` is a key written with no value), `refs` (packed refs with their commits), `tips` (what each
remote holds), `behind` (the answer of a count, by `<a>..<b>`), `started` (every program git would have started
because the repository names it; the fake starts none and writes each one down). `core.fsmonitor` in `config` is noted
there by `status`, `ls-files` and `worktree add`, once each, unless a `-c` word of the command switches it off, as
recorded.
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
names, sorted; with `-v` two lines for each, `(fetch)` and `(push)`, written and not recorded); `for-each-ref --format=%(refname) <ref>…` (each ref that is there or lies below a word). The fake
counts nothing itself, and it cannot tell a forced update, a fetch that lost against another git, one that met a lock
file or one that would have asked: a test scripts those answers),
`tests/helpers/rights.ts` (`mayNot(id)`, the exact refusal for one permission; `lackIn(deny)`, a text with any such
refusal as the one word `NOT_GIVEN`; `withRights(...ids)` and `EVERYTHING`, rights to judge by),
`tests/helpers/remote-rows.ts` (`GIT_ROWS`, `GH_ROWS`, `AZ_ROWS`, `PACKAGE_ROWS`: a command line for every row of the
tables of PROTOCOL 19 with what it needs, and `FREE`, lines that need nothing; `tests/remote.test.ts` holds
`needsOf` to them and `tests/guard-rights.test.ts` the guard)
and `tests/helpers/wake.ts` (`wake({ sys, office }, seat, text?)`: an urgent notice of the office's own that starts a
run of `seat`, opens no item and expects nothing back; what the tests wake a member with).

### `tests/helpers/disk.ts` — the programs that move and delete folders, on that machine

`diskOf(fake)` plays `mv`, `rm -rf` and `find … chmod`, and cmd's `move`, `rmdir` and `mklink /J`. `busy`: paths some program has
open (a folder that holds one can neither be moved nor deleted). `closed`: folders nobody may write in. `follows`: `rmdir /s` empties
what a link leads to, the worst of what is reported of Windows. `tests/helpers/fakegit.ts` has one as `disk`.

### `tests/helpers/sim.ts` — a whole crew in memory (for `tests/office-sim.test.ts`)

The real office (`createOffice`) on a `FakeSys`, with every child it starts played the way `claude -p` behaves: one
conversation per session id, the two refusals of the CLI, the real member side of the mod (`createMember`), and the
stream a run writes, tool call by tool call. Nothing waits on real time.

```ts
/** `members`: seeded as hired and started. `policy`: over the defaults. `modules`: each submanager with its members; it is on the team behind them. */
export function simOf(init?: { members?: string[]; policy?: Partial<Policy>; claude?: string; offsetMin?: number; readings?: boolean; load?: string; changes?: boolean; gear?: (fresh: boolean) => Promise<Gear>; modules?: Modules }): Promise<Sim>
/** `gear`: what the boss has that can be assigned (`HostDeps.have`), in place of the look at the fake machine. */
/** `changes`: this crew can change Crew itself (PROTOCOL 17). `sim.changing` then has the store (`tests/helpers/fakestore.ts`), what the checks answer (`checked`) and what was asked of them; a run of `crew-dev` has `run.edit(name, text)` for its clone, `run.release(input)` and `run.env`. */
/** What a member's model does in a run: it calls `run.send` / `run.card` / `run.note` / `run.decide`, may `run.work` (time and tokens), `run.seen()` (the office took in what it sent) or await `run.stopped` (a run that never ends by itself). */
export type Script = (run: MemberRun) => Promise<Ending | void> | Ending | void
/** A gate a test opens: `await held.opened` in a script, `held.open()` in the test. */
export function latch(): { opened: Promise<void>; open: () => void }
```

A `Sim` holds the office (`office`), what happened (`runs`, `trace`, `handed`, `shown`, `peak`, `ended` = the pids the
office asked to end), what a test sets (`script(seat, fn)`, `onMail(fn)` for the manager's model, `left` = processes a
run left running, `elsewhere` = sessions open in another terminal) and the knobs of the machine (`knobs`: `agentsDown`,
`noMod`, `cannotStart`, `unreadable`, `refuseMail`, `mailGate`, `compactFails`, `compactGate`, `slowAnswer`,
`staleTask`, `triage`, `diskFull`, `session`, `cache`, `noHook`, …). `noHook`: the mod's hook on a compaction does not
run, so nothing is put back. `session` is what the manager's session says it has (`SessionGear`;
nothing at the start, undefined = it does not say). A script's `run.compacts()` lets the engine compact the conversation
in the middle of the run: the stream shows the boundary and the run goes on from the summary (the boundary's fields
are those of the recorded `/compact` run; one the engine made by itself was never recorded, and its `trigger` word
is the simulator's own); `run.compactsWell()` is the same with the mod's own hook on it, and answers what was put back.
`cache` is `'5m'`, `'1h'` or undefined: how long the cache entries live that a run's own conversation writes, as its
result's usage then splits them (undefined: the result names no split). The `'5m'` form is the recorded result with its
figure moved to the other field: no such account was recorded. A wait of five seconds or more that the office asks for
is a timer here: it rings when the clock has passed its time. `tests/office-cold.test.ts` and
`tests/office-timer.test.ts` hold what the review of the cold-start hold tried; the second runs the office on its own
timer with a clock the test moves. Time: `tick(ms)` moves the clock and lets the office look once; `pass(ms)` does it
the way the timer would, every 5 s. `forget(seat)` loses a conversation's transcript; `talked(sessionId)` makes a
conversation exist that no run made (the boss had a turn in the member's window: a test that only writes a window's line
has made none, and the run after it would be refused with "no conversation").
`boss(turn)` is a prompt of the boss that goes to the manager's model; `settle()` waits until nothing moves and checks
that the office says the same; `restart()` and `another(nonce)` are a new session and a second terminal on the folder;
`another(nonce, load)` with the running office's nonce is a later load of the code in its own process.

### `tests/helpers/kit.ts` — the engine beneath the wiring (for `tests/register.test.tsx`)

`claude plugin test` loads the plugin and hands a test an `on` whose hooks sit beneath it: they stand for the engine.
`machine(on, init)` is those hooks on one `FakeSys`: disk, the old store (`sys.store`; a test reads and writes the
registry's rows through `registry`, which looks at the files first, as the plugin does), environment, clock and processes in memory, the
session record (`session.id`, `session.turns`), and a record of everything the plugin asked the engine for (`prompts`,
`tools`, `commands`, `lines`, `toasts`, `status`, `asked`). What a test wants the engine to do differently is a field
of the machine (`usage.skills`: the skills the engine's breakdown of the context lists, undefined = it gives no
breakdown; `entering`, `diskFull`, `places`, `live`, `hangs`: a command that does not come back and is ended at
its own time limit; `answers(argv, opts)`: how a command that is neither git nor `claude` ends, which is how a test
plays a hook of the boss's: its exit code and what it wrote, `failed: 'time'` for one still running at its limit
(the call then waits out the limit on the test's clock and rejects, as the engine does), undefined for a command
that cannot start; `process.run` passes `stdin`, `timeoutMs` and `env` on, and what each command was started with is in
`sys.execs`; `beneath(call)`: how a tool call that reached the engine ends when it does not simply run: refused
beneath the plugin, `{ deny }`, or run with an error of the tool's, `{ result, isError: true }`), never a second
hook: a hook registered twice fails the load. No test starts a real process.
`fs.write` with `ifVersion: 0` is `create`, and `prompt.context` hands on what reached it.
The model is a script too: `steps` is what it asks for at each `turn.step` that reaches it (a list of tool calls per
step; none left = it answers `ok` and ends), and `requests` counts the steps that reached it.

### `tests/helpers/reload.ts` — one process that loads the mod more than once (for `tests/reload.test.ts`, `tests/change-reload.test.ts`)

`claude plugin test` loads the plugin once for each test, so a hot reload cannot be seen there. `processOn(sys, init)` is
a process played by hand, with a `$` that has the calls these tests walk through: `load()` runs the mod's own `register`
on a fresh set of hooks and raises `session.start`, while disk, clock and `$.state` stay; what the load before still has
under way goes on, except its children: a new load ends them. `asked` counts what makes the engine look (a tool the mod
calls itself) and its reload command, and the test answers with `load()` (tests/change-reload.test.ts). `clear(load,
id)` does what the engine was measured to do at a `/clear`, in its order. `raise(event, e, core)` raises any event of
the engine; `core` answers beneath the hooks, or is a function of what reached it. `hold(path)` keeps the next write (or
read) of a file waiting. Several processes can stand on one `FakeSys`, each with a `$.store` of its own: two terminals,
or two copies of the mod.

### `tests/helpers/circles.ts`, `modules.ts`, `positions.ts`, `notes.ts`, `lines.ts` — crews with submanagers, and notes

| File | What it holds |
|---|---|
| `circles.ts` | An office with no files, processes or models around the real rules of `src/core/circles.ts`: `newOffice`, `send`, `later` (everybody reads, a quarter of an hour goes by), `move`, `hand`, `fire`, `letGo`, `hire`, `make`, `share`, `decide`, `propose`, … A second copy of the steps of `src/host/modules.ts`, changed together with it. For `tests-modules/circles-play.test.ts`, which plays random days |
| `modules.ts` | `modular()`: a crew file with the submanagers `billing` and `sales`, one member in a copy and one in the boss's own folder; `order`, `books`. For the pure tests of config, guard, commands |
| `positions.ts` | The same on `sim.ts`: `modularSim`, `ordered`, `leads` and `does` (a submanager and a member that follow their rules), `broken(sim)` (what is wrong with the books of a crew at rest), `windowOf` and `typedIn` (a member's window), and `dying(made, act, after)`: the office ends between any two writes of `act`, once for each of them, and one starts again on what is on the disk |
| `notes.ts` | `shop()`, notes by the few words that matter to a rule (`own`, `shared`, `decision`), and `memoryOf(notes, more)` |
| `lines.ts` | `KEEP`: the line that ends the messages of a mail with an order |

`world.ts` takes `modules` too, and applies `pass`. `team-pane.ts` and `pane-lists.tsx` have the new presses, rows and
books.

### `src/io/office.ts` — all reads and writes of office files, on a `Sys`

`loadHost` reads one more field of a seat's stats: `launchBase`, a text of at most 512 chars, left out when the
books do not name one. It reads `coreMarks` and `coreSync` (PROTOCOL 10 A sync of a member's core) as a stranger's
text too, with `coreMarksOf` and `coreSyncOf` of `src/core/coresync.ts`; each is left out when the books name none,
and neither is written for a seat that has none. `notesSeen` and `notesBefore` count only with their id, digest and
time; `stood` and `talks` are absent, not empty, where the file has none. So are `refused` (PROTOCOL 19), the rows of
what was refused, at most 8, `refusedAt` and `refusedTold`.

```ts
export function officePaths(office: string): {
  crew: string; crewBak: string; modules: string; modulesBak: string; architecture: string; hostFile: string; hostBak: string; ledger: string
  card: (seat: string) => string; cardMd: (seat: string) => string
  workDir: (work: string) => string; order: (work: string, seat: string, id: string) => string; report: (work: string, seat: string, id: string) => string
  itemsDir: string; itemWords: (work: string) => string                  // `.crew/items`, `<W>.boss.json`: not under `work`, where the manager's model writes
  itemOrder: (work: string, seat: string, id: string) => string; itemReport: (work: string, seat: string, id: string) => string   // `<W>.order.<seat>-<id>.json`, `<W>.report.…`
  moduleText: (name: string) => string; keptModule: (name: string) => string   // `members/<name>/MODULE.md`, `work/modules/<name>.md`
  notes: (seat: string) => string                                        // `.crew/notes/<seat>`
  desk: (seat: string) => string; member: (seat: string) => string
  outboxDir: (owner: string) => string; outboxFile: (owner: string, day: string) => string; seq: (owner: string) => string
  spendDir: string; spendFile: (month: string, nth: number) => string   // `.crew/spend/2026-11.jsonl`; `nth` 2, 3 …: `2026-11.2.jsonl`
  costless: (seat: string) => string                                     // `.crew/nocost/<seat>`
  windowDir: string; windowFile: (seat: string) => string                // `.crew/window/<seat>.jsonl`
  openDir: string                                                        // `.crew/open`: the window scripts
  kitDir: string; kit: (seat: string) => string                          // `.crew/kit`, `.crew/kit/<seat>.json`
  kitSettings: (seat: string, start: 'run' | 'window') => string         // `.crew/kit/<seat>.run.json`, `.window.json`
  kitCopies: (seat: string) => string                                    // `.crew/kit/<seat>.copies.json`: the names of the copies the office laid below `skills`
  refusedDir: string; refused: (seat: string) => string                  // `.crew/refused`, `.crew/refused/<seat>.jsonl`
  skills: (seat: string) => string                                       // `members/<seat>/.claude/skills`: the copies of the boss's skills
  harness: string; harnessCopy: string                                   // `<office>/harness.json` (the boss's), `.crew/harness.json` (the office's copy)
  hookLogDir: string; hookLog: (seat: string) => string                  // `.crew/harness`, `.crew/harness/<seat>.jsonl` (the lines the boss's hooks left in that member's runs)
  hookHome: string                                                       // `.crew`: the folder every command of a hook is started in; no model can write there
}
/** Parse; on failure retry up to 3 times 50 ms apart (`sys.sleep`); then undefined. A missing file is undefined at once. */
export function readJson<T>(sys: Sys, path: string): Promise<T | undefined>
/** crew.json, else crew.bak.json, through `normalizeCrew(raw, office)`. `ok` with the crew; `none` when neither exists; `broken`, naming the first of the two that is there, when one exists and neither is a crew (PROTOCOL 2). `lost`: `lostRights` of the file; absent for one that knows the catalog. The positions come with it as `crew.modules`; `unplaced` is the path of their file when it is there and neither it nor its `.bak` can be read: everybody then stands under the manager, and whoever would act on a position must not. `unused`: that path, when the file cannot be used and its `.bak` stands in for it; `spare`: the same of crew.json. */
export function loadCrew(sys: Sys, office: string): Promise<{ state: 'ok'; crew: CrewFile; lost?: { name: string; words: string[] }[]; unplaced?: string; unused?: string; spare?: string } | { state: 'none' } | { state: 'broken'; path: string }>
export function saveModules(sys: Sys, office: string, modules: Modules): Promise<void>   // the file, then .bak
export function keepModules(sys: Sys, office: string, modules: Modules): Promise<void>   // the .bak alone, where it says something else: after an edit by hand
export function saveCrew(sys: Sys, office: string, crew: CrewFile): Promise<void>      // `storedCrew(crew, office)` to the file, then .bak
export function keepCrew(sys: Sys, office: string, crew: CrewFile): Promise<void>      // the .bak alone, where it says something else: after an edit by hand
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
/** PROTOCOL 2 Append, under a mutex per office+owner (`locked`). `from` is the owner, except in the `office` outbox for an `auto` envelope; `auto`, `urgent`, `ride` and `quiet` are written only there. Rejects, and writes nothing, when the draft is no envelope or today's file is there and cannot be read. */
export function appendOutbox(sys: Sys, office: string, owner: string, tag: string, draft: Ready): Promise<Envelope>
/** For a name that is used again: its outbox counts on above `last`, the cursor of the seat before (`scanOutbox` would pass its first lines over), and the office's state without anything of that seat but the cursors and the month's spend. */
export function continueOutbox(sys: Sys, office: string, owner: string, last: number): Promise<void>
export function seatAgain(host: HostFile, seat: string): HostFile
/** The owner's envelopes of the given days, oldest first. `from` is the owner, as at ingest. */
export function readOutbox(sys: Sys, office: string, owner: string, days: string[]): Promise<Envelope[]>
/** PROTOCOL 5: every day file of the owner whose size differs from `sizes` (key `<owner>/<UTC-day>`; no entry = changed); from each, in file order, the envelopes with `n` above `cursor`. `from` is forced to the owner unless owner is `office` and the line has `auto`; `auto`, `urgent`, `ride`, `quiet`, `below` and `passed` are read only from the `office` outbox. A complete line that is no envelope is skipped and logged once. Returns the envelopes and the new sizes; a file that cannot be read keeps its old size, so the next scan tries it again. */
export function scanOutbox(sys: Sys, office: string, owner: string, cursor: number, sizes: Record<string, number>): Promise<{ envelopes: Envelope[]; sizes: Record<string, number> }>
/** Adds lines to the spend log of `month` (`YYYY-MM`), under a mutex per office: the newest file of the month is written again as its complete lines plus the new ones (there is no append), or the next file is begun when that one is past 3 MiB (by the folder listing's size). Rejects, and writes nothing, when the file is there but cannot be read, whatever the folder's listing says of it (one `sys.real` where a read gives nothing and the listing shows no file). */
export function appendSpend(sys: Sys, office: string, month: string, lines: SpendLine[]): Promise<void>
/** The lines of the spend log, oldest first: of one month (all of its files), or of every month when none is named. Lines that are no spend line are left out. `unreadable` names a file that is there and cannot be read (or the log's folder): its figures are not known, which is not "nothing was spent". Read under the writer's mutex. */
export function readSpend(sys: Sys, office: string, month?: string): Promise<{ lines: SpendLine[] } | { unreadable: string }>
export function loadCards(sys: Sys, office: string, names: string[]): Promise<Record<string, Card>>
export function saveCard(sys: Sys, office: string, card: Card): Promise<void>          // .json and .md
/** Text of an office-relative file, cut at `max` chars; undefined when missing or when the path leaves the office. */
export function readAttachment(sys: Sys, office: string, rel: string, max: number): Promise<string | undefined>
/** Registry row `seat:<sessionId>`. `from`: the conversations a member's window held the seat under before a `/clear` typed there; left out of the row when there are none. `moved`: the id the conversation had before it was moved to this session. */
export function registerSeat(sys: Sys, sessionId: string, office: string, seat: string, from?: string[], moved?: string): Promise<void>
export function lookupSeat(sys: Sys, sessionId: string): Promise<{ office: string; seat: string; from?: string[]; moved?: string } | undefined>
export function forgetSeat(sys: Sys, sessionId: string): Promise<void>               // the row goes, its file too
/** An office that is gone is no crew any more: the rows `crew:<name>` that lead to this folder go, and its names in the row `crews`. Those of another folder stay, whatever they are called. Never rejects. */
export function forgetCrew(sys: Sys, office: string): Promise<void>
/** Every conversation the registry gives a seat of an office to, with the ones it had before. */
export function seatRows(sys: Sys, office: string): Promise<{ id: string; seat: string; from: string[] }[]>
/** The folders the rows of the seats name, each once: the only rows that still name a crew whose name another one bears since. Never rejects. */
export function seatedOffices(sys: Sys): Promise<string[]>
/** Registry row `crew:<product>` → `{ office }`, and the product's entry in the row `crews` (name → folder: what `/crew open` lists). The row has no writer of its own, so it is read and written whole; when that fails the office is registered all the same. */
export function registerCrew(sys: Sys, product: string, office: string): Promise<void>
/** The row `crews` as it was stored: name → folder. Empty when there is none or it cannot be read. */
export function storedCrews(sys: Sys): Promise<Record<string, string>>
/** The folders the rows `crew:<product>` name (`sys.storeKeys('crew:')`): an office that was registered before the row `crews` was kept has only that. Empty when the keys cannot be listed. */
export function registeredCrews(sys: Sys): Promise<string[]>
export function lookupCrew(sys: Sys, product: string): Promise<string | undefined>
/** A right row in the registry's files for everybody in crew.json: `seat:<id>` of the manager and of each member, `crew:<product>`, the product in `crews` (`Sys.storeEnsure`: what is right is not written again). An office asks when it takes its folder. Never rejects; a row that cannot be written is logged, and a list `crews` that cannot be read is made again from the rows `crew:<product>`, as `registerCrew` does. */
export function registerTeam(sys: Sys, office: string, crew: CrewFile): Promise<void>
/** The id of one load of the mod's code: how long the process has run, in microseconds (not the time of day, which can be set back; where the engine has no such count, the time of day), `-`, a uuid. */
export function newLoad(at?: number): string
/** Who asks for the beat: its load, and what it is to the folder: `new` = has not looked yet, `view` = looked and another office held it, `holds`. */
export type Load = { id: string; state: 'new' | 'view' | 'holds' }
/** The office heartbeat (PROTOCOL 1 One office): reads `office:<office>` (the folder in its `key` form); `mine` when absent, stale (beat 45 s old or more) or the same nonce — and then writes `{ nonce, beat: now, load }`, unless its own beat is younger than 10 s and names this load; `other` otherwise, and nothing is written; `replaced` when the nonce is this one and a later load of the code has written the row (of two ids that do not say when they were made, the holder's is the old one), never at an office's first look. Without `load` the row has none and nothing is ever replaced. A registry that cannot be read or written is logged and answers `mine`. */
export function beat(sys: Sys, office: string, nonce: string, now: number, load?: Load): Promise<'mine' | 'other' | 'replaced'>
/** Whether a later load runs this process's office by now: the same question, and nothing is written. A row that cannot be read answers false. */
export function replaced(sys: Sys, office: string, nonce: string, load: Load): Promise<boolean>
/** Whether an office runs this folder now, whichever process it is in: its beat is younger than 45 s. A member's own window asks. One registry read; never rejects. */
export function officeAlive(sys: Sys, office: string, now: number): Promise<boolean>
/** Whether an office other than this nonce's own holds the folder right now: a look at the beat that writes nothing (a session that only asks must not take the folder from anybody). A row that cannot be read answers false. */
export function held(sys: Sys, office: string, nonce: string, now: number): Promise<boolean>
/** Makes this nonce's own beat stale, so the next office on the folder need not wait 45 s. Another nonce's beat is left alone, and so is that of a later load. Never rejects. */
export function unbeat(sys: Sys, office: string, nonce: string, load?: Load): Promise<void>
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
  /** The session of `crew-dev`: of the hooks for `all` it has only those `before` a call (`byName`). */
  apart?: boolean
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
export function resolveClaude(sys: Sys, crew: Pick<CrewFile, 'claudePath'>): Promise<string[] | undefined>
/** Ids of the sessions a process holds right now (`claude agents --json`, rows with a pid, 10 s at most); undefined when the check failed. */
export function liveSessions(sys: Sys, claude: string[]): Promise<string[] | undefined>
```

### `src/io/models.ts` (PROTOCOL 10 The pickers) — the installed Claude Code asked for its models

```ts
export function askModels(sys: Sys, claude: string[], cwd: string): Promise<ModelName[] | undefined>
```

`claude -p --input-format stream-json …` with one line on its standard input, a `control_request` `initialize`: how a program
opens a session. No prompt is sent, so no model is asked. It is asked with no settings at all (`--setting-sources ''`): the
person's own can make a word another model than it is for a member, and those of the folder could run a hook. 20 s at most;
undefined for an exit code other than 0 and for an answer without a list. The answer names the account too: no word of it is
logged. A word with anything but printable characters in it is left out: the engine draws no picker with one, and no pane.

### `src/io/real.ts` — where the paths of a tool call really lead (PROTOCOL 9)

```ts
/** A path with its links resolved: the real path of its deepest existing ancestor, plus what lies below it. A home spelling is read under the home folder first. Undefined when it cannot be known: nothing on the way is there, the home folder is needed and not known, or the way leads through a link that leads nowhere. */
export function realOf(sys: Sys, path: string): Promise<string | undefined>
/** Where Claude Code keeps what is the boss's own, its folder and the file with the MCP servers, in every spelling a call may name: at home, where `CLAUDE_CONFIG_DIR` puts them, and where a link of either, or of what `CLAUDE_KEEPS` names in the folder, leads. `cwd`: where a name that is no whole path is read from. Never rejects. */
export function claudePlaces(sys: Sys, cwd: string): Promise<string[]>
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

### `src/io/checks.ts` — the checks a changed Crew goes through before it goes live

In a folder of its own, `<home>/.crew/trial/<name>/`, that is removed at the end: `claude plugin validate --strict`; four
headless starts on one throwaway office (the version before, the changed one, the version before again, the changed one as
a run of the member that changes Crew), and between them one run of the launcher the changed one wrote, with a stand-in
for `claude`; the suite. The throwaway office has the crew's positions too. For the starts the versions lie in that
office's live folder, `office/.crew/live`, as they will; each suite runs in a plain folder `v/<id>`, as in the member's
clone, since a test may depend on where Crew was loaded from. A fault the version before has on this computer too is
passed over.

The engine ends the code behind a tool call that has waited for some seconds with no command of its own running (measured:
40 s; its declarations name 10 for other builds). So while a `check` waits for a baseline a command that sleeps runs
beside it (`waited`; the one for Windows was never run).

```ts
export type Version = { commit: string; tree: string }
export type Fill = (commit: string, folder: string) => Promise<string | undefined>
export type BaselineInput = { home: string; fill: Fill; base: Version; progress?: (line: string) => void }
export type CheckInput = BaselineInput & { next: Version; books: { crew: CrewFile; host?: string; ledger?: string }; dev: string }
/** `removed`: tests of the version before that are gone. `known`: faults passed over. `refused`: what is wrong and what was seen, for a model. */
export type CheckEnd = { removed: number; known: number } | { refused: string }
export type Checks = { check: (input: CheckInput) => Promise<CheckEnd>; baseline: (input: BaselineInput) => Promise<void> }
/** One pair for one session. `baseline` runs the suite of `base` ahead of time; a `check` that comes meanwhile waits for it. Neither rejects. */
export function checksOf(sys: Sys, claude: string[]): Checks
/** The path of a new throwaway folder (nothing is made) · removes one with everything in it: false when something is left, and for any path that is not directly below `<home>/trial`. */
export function trialFolder(sys: Sys, home: string): Promise<string>
export function dropTrial(sys: Sys, home: string, path: string): Promise<boolean>
```

### `src/io/git.ts` — the questions asked of `git` (PROTOCOL 13)

Every call runs `git` through `sys.exec` and never under the office's mutex. A command that did not run (`sys.exec`
answers -1 both for "cannot start" and for "out of time") is followed by one `git --version`: when that answers, git
is only slow, and the engine's own line is the answer; else `git was not found: install Git for Windows or put it on
PATH`. Every `status`, `ls-files` and `worktree add` here goes with `-c core.fsmonitor=false`: each of the three starts
the program that setting names (measured), and a member's copy shares the setting with the boss's folder.

```ts
/** Two spellings of one folder: git writes `C:/x` where the office writes `C:\x`, a Mac's disk does not tell letter case apart, and git on a Mac names a folder with its accents composed. */
export function sameFolder(a: string, b: string): boolean
/** Which repo a folder lies in: the working tree that holds it (`top`), its path inside that tree (`owns`, `''` for the top itself) and the repo's main working tree (`source`). `error`: git's own first line, that git was not found, `git 2.31 or newer is needed`, or the engine's line when git took too long. */
export function locate(sys: Sys, folder: string): Promise<{ top: string; owns: string; source: string } | { error: string }>
/** Whether a worktree would hold what was hired: `none` when the repo has no commit yet, `path` when the hired path is not in the commit its folder stands at, undefined when it would. `error`: git did not run, so nothing is known. */
export function uncommitted(sys: Sys, top: string, owns: string): Promise<'none' | 'path' | { error: string } | undefined>
/** The branch a working tree has checked out; `''` when it stands on none (or the name holds what a shell would read as more than a name). */
export function branchOf(sys: Sys, top: string): Promise<string>
/** The address of a working tree's remote: `origin`'s, else the first one's (`git remote -v`, 5 s at most, with the boss's own rewrites applied); undefined without one, and where git does not answer. It may hold a password: the caller reads the server off it (`hostOf`) and keeps nothing else. */
export function remoteOf(sys: Sys, folder: string): Promise<string | undefined>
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
/** PROTOCOL 20. What would go with a working tree: what is not committed and what git ignores there, by name, and the commits that are nowhere else: for a working tree those no branch, remote branch or tag holds; for its submodules (`where`: the name) and for a clone of its own (`OWN_CLONE`), which go with all their branches, those no remote branch holds. `partly`: some of it could not be found out. Undefined when git does not name the folder itself as a working tree. */
export function unsavedIn(sys: Sys, folder: string): Promise<{ changed: string[]; ignored: string[]; loose: { where: string; commits: number }[]; partly: boolean } | undefined>
/** The working trees of a repository that lie in a folder of an office. Undefined when git could not say. */
export function treesIn(sys: Sys, source: string, folder: string): Promise<Tree[] | undefined>
/** Which branches of a member go (another ref, not below `crew/<name>/` and no name that only stands for one, holds the last commit) and which stay, with the number of commits that are only there. `shared`: a working tree outside `folder` stands on one of them, so none goes. */
export function branchesOf(sys: Sys, source: string, name: string, folder: string): Promise<{ go: string[]; kept: Kept[]; shared: boolean } | undefined>
export function dropBranch(sys: Sys, source: string, branch: string): Promise<boolean>   // false when git refuses
/** Ends the program with which git watches a working tree (`core.fsmonitor`): on Windows it would hold the folder. Nothing happens where none runs. Only for a folder git names as a working tree. */
export function unwatch(sys: Sys, folder: string): Promise<void>
/** Makes a repository forget a working tree whose folder is gone; with the folder there it does nothing, since git would delete it. */
export function forgetTree(sys: Sys, source: string, path: string): Promise<boolean>
/** The id git gives each of these files as it lies on the disk ('' where none does), and as it stands in the last commit (left out where it does not). By their paths below `folder`. Undefined when git did not say, which is not the same as absent. As many paths in a command as a Windows command line holds; 10 s each. */
export function idsOnDisk(sys: Sys, folder: string, paths: readonly string[]): Promise<Map<string, string> | undefined>
export function idsInHead(sys: Sys, folder: string, paths: readonly string[]): Promise<Map<string, string> | undefined>
export function shortHead(sys: Sys, folder: string): Promise<string>     // the commit for the line `from` of a note; '' where git does not say
```

### `src/io/remove.ts` (PROTOCOL 20 Deleting) — a folder moved aside, and what was moved aside deleted

```ts
/** Moves parts of an office (named below it with `/`) to the same places below `trash`, in which nothing lies, in this order, all of them or none; a part that is not there is passed over. Moved is what lies at the new place afterwards, whatever a program made at the old one meanwhile. `refused`: the part that could not be moved; those before it are back. `link`: it is a link, or lies behind one. `stuck`: parts that could not even be put back, or of which nobody could say where they are. */
export function moveAside(sys: Sys, office: string, trash: string, parts: readonly string[]): Promise<{ moved: string[] } | { refused: string; link?: true; stuck: string[] }>
/** Puts parts back, the last one first. Answers those that stay in the trash. */
export function moveBack(sys: Sys, office: string, trash: string, parts: readonly string[]): Promise<string[]>
/** Whether the way from `base` down to a folder below it (named with `/`), as far as it is there, leads through folders alone and through no link. */
export function plainWay(sys: Sys, base: string, rel: string): Promise<boolean>
/** What lies at a path itself, no link followed. Undefined when the machine does not say. */
export function kindOf(sys: Sys, path: string): Promise<'nothing' | 'file' | 'dir' | 'other' | undefined>
/** What a deletion left: the first path that is still there. `unsafe`: nothing was tried, since this computer did not show that a link goes without what it leads to. */
export type Left = { path: string; unsafe?: true }
/** Deletes a folder with everything in it, only below `office` and never through a link. Undefined when it is gone. Never rejects. */
export function removeTree(sys: Sys, office: string, path: string): Promise<Left | undefined>
```

macOS and Linux: `mv`, `rm -rf`, `find … chmod u+rwx`. Windows: `cmd /d /c move`, `mklink /J` and `rmdir`, each started in a folder
with names of Crew's own, so no letter of the boss's paths passes through `cmd`; the one exception is the last try, `rmdir /s /q
\\?\<path>`, for a path that holds no character `cmd` reads as anything else. What the trial of a session found out is kept, a
trial that failed is not. Not run: anything of the Windows way.

### `src/io/purge.ts` (PROTOCOL 20 Claude Code's own data) — the conversations of a folder that is gone

```ts
/** `gone`: nothing of the folder's is left. The others: src/core/remove.ts. */
export type Purged = 'gone' | Unpurged
/** `claude project purge <folder>`, else `claude purge <folder>`: the dry run first, and `--yes` only when it names something and `planFits` it. `claude` undefined: there is none on this computer (`unknown`). Never rejects. */
export function purge(sys: Sys, claude: readonly string[] | undefined, folder: string): Promise<Purged>
/** The folders at or below one that Claude Code keeps settings for (the keys of `projects` in its settings file, which is only read), the deepest first: its command takes such an entry away for the very folder it is asked about alone. */
export function startedIn(sys: Sys, folder: string): Promise<string[]>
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

### `src/io/notes.ts` (PROTOCOL 22) — the files of the memory

All below `<office>/.crew/notes`: a folder for each seat, written by that seat's own process alone; `_shared`,
`_decisions` and the state, written by the office alone. The office and a member's session read them with the same
functions. Every read tells "nothing is there" from "it cannot be read".

```ts
export function notesPaths(office: string): { dir: string; book: (what: What, seat: string) => string; dropped: (seat: string) => string; given: (seat: string) => string; state: string; stateBak: string; marks: string }
/** What a look found. Handed back at the next one it saves the reading: a file with the size and time it had is not read again. */
export type NotesLook = { memory: Memory; marks: GitMarks; given: Record<string, Given>; notes: Record<string, { stamp: string; note?: Note }>; small: Record<string, { stamp: string; value: unknown }> }
/** One listing for each folder, one read for each file that is new or changed. A folder of notes that is a link is not read. `unplaced`: the file of positions, while it cannot be read. Never rejects; `memory.broken` names what could not be read. */
export function readNotes(sys: Sys, office: string, crew: CrewFile, last?: NotesLook, unplaced?: string): Promise<NotesLook>
export function saveGiven(sys: Sys, office: string, seat: string, given: Given): Promise<void>      // by the seat's own process, after a compaction
export function givenBy(sys: Sys, office: string, seat: string): Promise<Given | undefined>
export function saveMarks(sys: Sys, office: string, marks: GitMarks): Promise<void>
export function askedNotes(sys: Sys, office: string, crew: CrewFile, keeper: string, keys: readonly string[], last?: NotesLook): Promise<void>   // its prompt told of these proposals
/** `moved`: from which digest to which the lists of whoever asked went: it knows what it did. */
export type KeepEnd = { ok: boolean; answer: string; moved?: { from: string; to: string } }
/** By the office alone, for the manager, a submanager or `boss`: read, judged and written under one lock, the note's file before the state. Never rejects. */
export function keepNotes(sys: Sys, office: string, input: { request: KeepRequest; by: string; crew: CrewFile; ledger: Ledger; typed?: readonly string[]; unplaced?: string }, last?: NotesLook): Promise<KeepEnd>
export type Turn = Pick<From, 'work' | 'commit' | 'by'>
/** A call of `note` or `decide`, in the process of the seat that made it. A note of its own is written here. `keep`: a submanager's request, for the caller to put into its outbox; the manager's is carried out at once (`moved`). `agent`: a subagent reads and writes a note of the seat's own, nothing else. `folder`: where a service's runs start. Never rejects. */
export function callNotes(sys: Sys, office: string, call: { tool: 'note' | 'decide'; input: Readonly<Record<string, unknown>>; crew: CrewFile; ledger: Ledger; seat: string; typed: readonly string[]; turn: Turn; agent?: boolean; folder?: string; unplaced?: string; offsetMin?: (ts: number) => number }, last?: NotesLook): Promise<{ answer: string; keep?: KeepRequest; moved?: KeepEnd['moved'] }>
/** `where` with its path as git and the disk spell it. `lost`: why no change of that file will be seen; the note is kept all the same. */
export function placed(sys: Sys, folder: string, where: string): Promise<{ where: string; lost: string }>
/** One look at the files a seat's notes name; the same object when nothing was due (`marksDue`). */
export function markNotes(sys: Sys, folder: string, memory: Memory, marks: GitMarks, seat: string, at: { commit: string; rest: boolean; ended: boolean }): Promise<GitMarks>
export function modulePath(office: string, crew: CrewFile, name: string): string          // in its submanager's folder, or where the office keeps it
export function readModule(sys: Sys, office: string, crew: CrewFile, name: string): Promise<string | undefined>   // only a plain file at its real place
/** What a seat's next prompt carries, with what only a submanager is told read from the disk: its members' cards, and MODULE.md for a new conversation. A question the seat has not read yet is left out of the sheet: it comes with its mail. */
export function deliveryOf(sys: Sys, office: string, input: { crew: CrewFile; ledger: Pick<Ledger, 'open'>; host: Pick<HostFile, 'onboardPending' | 'stood'>; look: NotesLook; seat: string; seen: { digest: string; at: number } | undefined; now: number }): Promise<Delivered | undefined>
/** The rows of the pane are made anew only when `rowsMark` differs. */
export function rowsMark(look: NotesLook, crew: CrewFile, unplaced: string | undefined, clock: Clock): string
export function memoryRows(look: NotesLook, crew: CrewFile, unplaced: string | undefined, clock: Clock): MemoryRows
export function openBook(sys: Sys, office: string, crew: CrewFile, memory: Memory, book: string, clock: Clock): Promise<OpenBook>   // with SERVICE.md, JOB.md or MODULE.md
```

A number is taken by making the file (`Sys.create`): where two processes want one, the second takes the next.

### `src/io/gear.ts` (PROTOCOL 19) — what the boss has that can be assigned, read from this computer

```ts
/** What only the manager's own session knows: the skills built into Claude Code, and the connectors of claude.ai by the name `/mcp` shows. */
export type SessionGear = { skills: string[]; connectors: string[] }
/** Everything there is to assign: of the boss, of each member's repository, of the manager's session. Never rejects: what cannot be read is one line of `missing`, and the source that gave no answer stands in `unread`. A folder of skills or a `.mcp.json` that is not there is neither. */
export function readGear(sys: Sys, input: { claude: string[]; crew: CrewFile; office: string; session?: SessionGear }): Promise<Gear>
/** The name a skill's file gives it in its head; undefined when it names none. */
export function secondName(text: string | undefined): string | undefined
/** A skill's folder, by its name; `also`: the name its file gives it, where that is another. */
export type SkillFolder = { name: string; also?: string; path: string }
/** The folders with a `SKILL.md` in a folder. A link counts where it leads to a folder. */
export function skillsIn(sys: Sys, folder: string): Promise<SkillFolder[]>
/** Where a member's session looks for the repository's skills and servers: the folder it starts in, and each above it up to the top of its copy. */
export function repositoryFolders(member: Pick<Member, 'root' | 'worktree'>): string[]
/** The skills in those folders, without the copies the office laid. */
export function repositorySkills(sys: Sys, office: string, member: Member): Promise<SkillFolder[]>
/** The names of the copies the office laid below a member's folder (`officePaths.kitCopies`). */
export function copiesLaid(sys: Sys, office: string, seat: string): Promise<string[]>
```

Names and where they come from, never what a definition holds: the files hold passwords. Plugins are asked of
`claude plugin list --json` (10 s at most; Crew's own and the engine's built-in ones are left out, one that is switched
off is `off`); servers are the keys of `mcpServers` in the boss's own file (for a project of theirs too), the
repositories' `.mcp.json` and the plugins. Called by the office, which keeps the answer for five minutes and asks anew
when a name was not found.

### `src/io/kit.ts` (PROTOCOL 19 The kit of a start) — the kit, laid ready before a start

```ts
export const MAX_COPY_BYTES = 5_000_000, MAX_COPY_FILES = 200    // what one skill's folder may hold to be copied
/** The copies of the boss's own skills below `officePaths.skills(seat)`, made as they are assigned: a new one is copied, one whose original changed (size, or time by more than 2 s) is made anew, one that is not assigned any more goes. Only what stands in the office's own list (`kitCopies`) is overwritten or taken away. Nothing is written where the way there leads through a link, and a link in an original is not followed. Answers what was not copied, by folder, and why. */
export function syncCopies(sys: Sys, office: string, seat: string, want: Assigned['copies']): Promise<Record<string, string>>
/** What a start has: the flags' names, the lists as they were written, what the member may do of it, what was left out. */
export type Laid = { kit: Kit; file: KitFile; rights: Rights; left: Left[] }
/** Brings the copies up to date and writes the seat's two files (`kitFile`, `kitSettings`), one call at a time for a seat. `env`: the environment of that start. `gear`: what the boss has; asked with `true` when a name is not in it, and not at all for a member with nothing assigned. `host`: the server its repository lies on. `error`: the files could not be written, and the member is not started. Never rejects. */
export function layKit(sys: Sys, input: { office: string; crew: CrewFile; member: Member; start: 'run' | 'window'; env: (kit: Kit) => Record<string, string>; gear: (fresh?: boolean) => Promise<Gear>; host?: RemoteHost | undefined; fullscreen?: boolean }): Promise<Laid | { error: string }>
/** A seat that was let go: its lists, its two settings files, and the file of what was refused to it. */
export function dropKit(sys: Sys, office: string, seat: string): Promise<void>
```

`layKit` is called by the office before every run and wherever it writes a member's window script.

### `src/io/refused.ts` (PROTOCOL 19 Refusals) — the files of what was refused

```ts
/** One more line, by the member's session. The file is read and written whole, under a lock of this process. Rejects, and writes nothing, when what is there is not the seat's own plain file at its real place. */
export function appendRefused(sys: Sys, office: string, seat: string, line: RefusedLine): Promise<void>
/** For the office: the lines of each seat whose file does not look as it did in `seen` (`size:mtime`; `''` for no file). One listing, one read for each file that changed; a file above 200,000 bytes, and what is no plain file at its real place, is not read. `seen` is answered as it is now. */
export function readRefused(sys: Sys, office: string, seats: readonly string[], seen: Readonly<Record<string, string>>): Promise<{ lines: Record<string, RefusedLine[]>; seen: Record<string, string> }>
```

### `src/io/job.ts` — a background session (PROTOCOL 1 A conversation that moves)

```ts
/** `from`: the conversation the session's own was moved from; absent for one that began there. */
export type Job = { from?: string }
/** `folder` is `jobFolder`'s answer. Undefined: the session has a terminal of its own (no variable, or another session's). A `state.json` that is missing or cannot be read says that nothing was moved. Never rejects. */
export function jobOf(sys: Pick<Sys, 'read'>, folder: string | undefined, sessionId: string): Promise<Job | undefined>
/** Whether a background session with no seat stands with the member whose kit it finds: in the folder that member's sessions start in, or below it. True when the team file cannot be read. */
export function isOwnKit(sys: Sys, kit: string, cwd: string): Promise<boolean>
/** Its own row, else that of the conversation it was moved from. */
export function seatOfJob(sys: Sys, job: Job, sessionId: string): Promise<{ office: string; seat: string } | undefined>
```

### `src/io/window.ts` — the beat, the lines and the scripts of a member's window (PROTOCOL 14)

```ts
/** A seat's beat; undefined when there is none or the registry cannot be read (the window then counts as closed). Never rejects. */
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
/** How a launcher names the mod for an office without a live folder: `pluginRoot`, or `source` (the folder Crew is delivered from, '' for an installed one) when `pluginRoot` is a live folder. {} for an installed mod; `keep` when the source is not known; never a live folder. */
export function pluginFlag(sys: Sys, input: { pluginRoot: string; source?: string }): { plugin?: string; keep?: true }
/** An office's launcher, `<office>/open-<product>.cmd|command|sh`: written when the file does not hold its text already. Undefined for an office with no `manager` folder. `error`: a text that cannot be written into a `.cmd` file. `keep` (from `pluginFlag`): the folder the file names already is written into it again. Beside it the rescue script: written when it is missing, and anew only with `delivered` (the code at work is the delivered Crew); one that cannot be written is logged. */
export function syncLauncher(sys: Sys, input: { office: string; product: string; sessionId: string; claude: string[]; plugin?: string; keep?: boolean; platform: Platform; delivered?: boolean }): Promise<{ path: string } | { error: string } | undefined>
```

### `src/io/code.ts` — the store of Crew's own code, and the clone a change is written in

```ts
export type Code = {
  home: string                                         // <home>/.crew
  /** The commit of the branch `live`, `upstream`. Each reads one small file and starts no process. Undefined: no store yet, or a file that could not be read at this moment; never "no changes". */
  live: () => Promise<string | undefined>
  upstream: () => Promise<string | undefined>
  /** Makes or repairs the store and takes in the delivered Crew when it is a new one. `root`: the folder this session loaded Crew from; `live`: the office's live folder; `claude`: the program as an argv prefix. */
  prepare: (from: { root: string; live: string; claude: string[] }) => Promise<Prepared | { error: string }>
  fill: (commit: string, folder: string) => Promise<string | undefined>  // writes a version's files; the reason when not all are there
  change: (commit: string) => Promise<Change | undefined>
  version: (commit: string) => Promise<{ commit: string; tree: string } | undefined>  // as src/io/checks.ts names one
  changes: () => Promise<Change[]>                     // from `live` down to the first version, newest first
  /** Takes the last change off `live`, and with it those right below whose id is in `over`; newest first in `removed`. Where nothing of his is left, `live` is the delivered version as it is now. `original`: nothing of his is on `live`, nothing was moved. Of two calls at the same moment the second answers what the first one took. */
  // Where the installed Crew is in `over`, the last step ends on the delivered version his change was made on.
  back: (over?: readonly string[]) => Promise<{ removed: Change[]; live: string } | 'original' | { error: string }>
  /** What `back` would take now, and the version it would lead to (`live` itself where nothing of his is on it). Nothing is moved. Undefined when the store cannot be read. */
  last: (over?: readonly string[]) => Promise<{ removed: Change[]; to: Change } | undefined>
  /** What was taken back, newest first. Undefined when that cannot be read. */
  undone: () => Promise<Change[] | undefined>
  /** The delivered version `live` stands on; `waits`: the one delivered last, where `live` does not hold it, `back` when he took it back. Undefined when the store cannot be read. */
  stands: () => Promise<{ on: Change; waits?: { version: string; back: boolean } } | undefined>
  backTo: (id: string) => Promise<{ removed: Change[]; live: string } | 'there' | 'elsewhere' | { error: string }>  // to a version below, by its id; `elsewhere`: it is none of those below, nothing is moved
  backToDelivered: () => Promise<{ removed: Change[]; live: string } | 'there' | { error: string }>  // every change off; an update that was joined with them lies beside, not below
  line: (from: string, to: string) => Promise<{ added: Change[]; removed: Change[] } | undefined>  // what a switch brings and takes away
  /** The clone the change for `wish` is written in. The same wish: nothing of its work is touched. Another one: what is unfinished goes to `left/<that wish>-<n>`, and this wish goes on where it was left. `left`: such branches of other wishes. Nobody else may be at work there. */
  clone: (folder: string, opts: { wish: string; types?: string }) => Promise<{ left: string[] } | { error: string }>
  /** Commits what lies in the clone, with `live` merged in, as a version to check. `refused` is for the model and says what to do. */
  candidate: (folder: string, note: string) => Promise<Candidate | 'same' | { refused: string }>
  merged: (folder: string) => Promise<Candidate | { conflicts: string[] } | 'nothing' | { error: string }>  // the update that waits, joined with his changes by git alone
  /** Puts a candidate on `live` as one commit; refused when `live` moved since. */
  release: (candidate: Candidate, facts: { removed: number; wish?: string }) => Promise<{ commit: string; change: Change } | { refused: string }>
  /** Whether a clone, or one that was moved aside beside it, holds work nobody released: files that are not committed, commits of any branch in no version. No file and no branch of the work is touched. Undefined when it cannot be read. */
  unfinished: (folder: string) => Promise<boolean | undefined>
}
export function codeOf(sys: Sys): Code | undefined     // undefined where the environment names no home folder
/** Where the delivered Crew lies: `source` for a launcher ('' for an installed one), `folder` when its files are read from somebody's own folder. Undefined while nobody ever asked for a change here. */
export async function deliveredAt(sys: Sys): Promise<{ source: string; folder?: string } | undefined>
```

Several sessions use the store at one moment and nothing here holds a lock: a branch moves only from the commit it was
read at, so a step that lost starts anew. Nothing but `live`, `upstream` and `deliveredAt` may be awaited inside the
office's cycle: the others start git.

A clone is a folder a model writes in, its `.git` included. Before the office runs git there, the settings are written
anew, files that send git elsewhere go, a git folder with a link in it is not used, and the names of repositories
inside the clone leave the index; no hook is ever looked for. What a version holds, and what he took back, is asked in the
store, never in the clone. Run on macOS with git 2.50.1: every step beside another session's, a kill at random moments
in between, and a clone prepared to run a program or to write elsewhere. Not run: anything of it on Windows.

### `src/io/live.ts` (PROTOCOL 2 The live folder) — the versions of Crew an office can run, on disk

```ts
/** Writes the files of a commit into a folder; undefined when done, else the reason. */
export type Fill = (commit: string, folder: string) => Promise<string | undefined>
export type Live = {
  folder: string                                       // <office>/.crew/live
  /** The id hooks.json names, complete or not; undefined when it is missing or holds any other text (one that cannot be read or is no JSON is read again up to 3 times). Never rejects. */
  on: () => Promise<string | undefined>
  room: (id: string) => string                         // the folder of a version; only a path
  ready: (id: string) => Promise<boolean>              // that folder is complete
  /** Fills the folder of a commit and marks it complete; undefined when it is, else the reason. A complete one is never written again; what an earlier try left is removed first, except in the folder that is on, which is written over. Refuses a text that is no full commit id and a version without hooks/register.tsx. Switches nothing. Never rejects. */
  put: (commit: string, fill: Fill) => Promise<string | undefined>
  /** Switches a complete version on and makes the folder when there is none: plugin.json when missing, `state`, the back files, hooks.json, each replaced in one step. `before`: the versions under this one, newest first; the first three that are complete, without `to` and without repetitions, become back1 to back3, and files of a longer list go. hooks.json is written also when it names the version already (an open session then loads it again). Rejects when the version is not complete, when a file that is there cannot be read (nothing is written then) or when one cannot be written; the files are then put back. */
  point: (to: string, about: { before: string[]; state: LiveState }) => Promise<void>
  state: () => Promise<LiveState>                      // {} when it cannot be read; a `trying.to` that is not `on()` was taken out by the rescue script (`rescued`) or was never on
  settle: (state: LiveState) => Promise<void>          // writes state.json whole; rejects when it cannot
  tried: () => Promise<Tried>                          // which versions were at work in this office, and which did not start here; never rejects
  note: (id: string, how: 'ran' | 'failed') => Promise<boolean>   // writes only what is new; never rejects; false when it could not be written
  before: () => Promise<string[]>                      // the ids of back1 to back3
  rescued: (take?: boolean) => Promise<boolean>        // the rescue script ran, also in vain; `take` removes the mark
  /** Whether this run of the script takes `commit` off, the one on top of the store: noted in the mark, so a start that was cut off takes no second one. Rejects when it cannot be noted. */
  takes: (commit: string) => Promise<boolean>
  /** Removes the versions that are not on, not in the way back, not in `trying` and not in `keep`. Nothing while hooks.json, a back file or state.json is there and does not say what it means. `.complete` goes first, so half a version never counts as one; links are not followed. Never rejects. */
  tidy: (keep: string[]) => Promise<void>
}
export function liveOf(sys: Sys, office: string): Live
```

Run on a real disk (macOS) with git filling the folders: a `point` was killed before each of its steps and made again, a
`put` was killed at three places. Run with Claude Code 2.1.355, in an open session loaded from the folder by its
launcher: a switch from outside, one through `$.fs` from the session's own code, the rescue script beside it, `tidy`.
Every switch loaded the new version once. How soon varies: 0.4 to 0.9 s most times; 8.4 s for every second one when
they follow each other within seconds; 11 s after five quiet minutes; 30 s when there is one a minute; up to 70 s
after several in a few minutes. A `--plugin-dir` of the live folder takes the place of an installed Crew. The live folder
itself does not pass `claude plugin validate`, since its plugin.json names no types (a version's folder does); a
session loads it all the same. A hooks.json with the same text and a new time loads the same version again. One that is removed unloads Crew from the
session (its command is then unknown and its timers stop), and a session loads it again when the file is back. Not run:
anything of this on Windows, where the move over a file that another program reads may be refused; the file is then
written in place. A refusal is waited for first (four tries, 50 ms apart), and where not even the new file can be written
(a full disk) the call rejects and the old file stays as it is.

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
  /** Which load of the mod's code this is (`newLoad`): an office that finds a later one under its own nonce ends in silence (PROTOCOL 1 One office). Left out, it cannot tell and goes on. */
  load?: string
  sessionId: () => Promise<string>
  /** Nobody can see this session any more, though it had a terminal: the office gives its folder up, and takes none while it lasts (PROTOCOL 1 A conversation that moves). Asked every 3 s. */
  hidden?: () => Promise<boolean>
  /** The conversation this session's own was moved from: what the books hold of that one is this one's. */
  movedFrom?: string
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
  /** The folder Crew is delivered from, for the launcher of a session that was loaded from its live folder; '' for an installed Crew. Undefined while it is not known: the folder the launcher names already stays. Asked in every cycle. */
  source?: () => string | undefined
  /** Whether the code of this session is the delivered Crew, which alone writes the rescue script anew. Left out: when it was not loaded from a live folder. Asked in every cycle. */
  delivered?: () => boolean
  /** What changing Crew itself needs (`ChangeDeps` of `src/host/change.ts`). Left out, or in a session nobody sits at: the office adds no `crew-dev`, changes nothing of Crew, and answers `no changes`. */
  change?: ChangeDeps
  /** What the boss has that can be assigned, in place of the look at this computer: a test names it. `fresh`: asked again because a name was not found. Asked by the commands alone; the kit and the pane read the office's own. */
  have?: (fresh: boolean) => Promise<Gear>
  /** What only the manager's own session knows of that; undefined while it cannot say. */
  gear?: () => Promise<SessionGear | undefined>
  /** Where work goes on that Esc must not cut off (`src/core/loop.ts`). Left out, it runs where it was asked for. */
  loop?: OwnLoop
  /** This load of the code began in the middle of a turn: the boss's, or one the office's mail started. No mail is handed over until it ends. */
  busy?: 'boss' | 'office'
}
/** A reading of the manager's session as the wiring hands it over: taken, or still on its way from the engine. */
export type Taken = Reading | Promise<Reading>
export type Office = {
  /** Runs the first cycle (it loads the files, takes the heartbeat and resolves `claude`), then starts the timer. */
  start: () => Promise<void>
  /** Ends the timer and the children. An office that holds the folder also takes its beat away and ends what its members' runs left running; one that only watched does neither. */
  /** Ends the office and its children; resolves when the beat that gives the folder up is written. Never rejects. */
  stop: () => Promise<void>
  /** One more cycle soon (coalesced; cycles never overlap). */
  kick: () => void
  /** A promise that resolves when no cycle is running or queued, nothing is being handed to the manager, no run is in progress and no reading of the branches is out (tests). */
  settled: () => Promise<void>
  input: () => PlanInput
  view: () => View
  guardCtx: (cwd: string) => GuardCtx
  // the manager model's tools: each answers the tool's result text
  /** `his`: the call passed `hisTurn` of the wiring. Without it nothing goes to `crew-dev`. `typed`, here and in `work`: the boss's prompts that are in this turn; the work item of the order keeps them (PROTOCOL 21). */
  send: (input: Record<string, unknown>, his?: boolean, typed?: readonly string[]) => Promise<string>
  /** The tool `change` (PROTOCOL 17), once the wiring has made sure of the same. `typed`: what he typed last, oldest first, each with the wish it went with. */
  change: (input: Record<string, unknown>, typed: readonly TypedPrompt[]) => Promise<string>
  card: (input: Record<string, unknown>) => Promise<string>
  work: (input: Record<string, unknown>, typed?: readonly string[]) => Promise<string>
  /** The tools `note` and `decide` (PROTOCOL 22); `NoteTurn` of `src/host/notes.ts` says how the call came about. */
  note: (input: Record<string, unknown>, by: NoteTurn) => Promise<string>
  decide: (input: Record<string, unknown>, by: NoteTurn) => Promise<string>
  status: () => string
  /** A main-loop turn of the manager begins. With a reading of its session, what the session cost since the books last looked is booked as `unseen`. The flags are set at once; the reading is waited for outside the mutex and booked in the order the readings were taken. */
  turnStart: (origin: 'boss' | 'office', reading?: Taken) => void
  /** The turn ended: with a reading it is booked as a `turn`, and the cycle that follows starts after that booking. `cut`: the mod ended the turn itself, between two steps, at the manager's spend limit. */
  turnEnd: (reading?: Taken, cut?: boolean) => void
  /** A reading taken after a compaction of the manager's conversation: what that cost is booked as `compact`. `putBack`: `compacted` was asked in it, so the conversation has the lists of the memory again. */
  reading: (reading: Taken, putBack?: boolean) => void
  /** The manager's conversation was compacted: the text that is put back into it, booked as read. '' or undefined: nothing is. `later`: no turn goes on behind it, and the next prompt brings it. Never rejects. */
  compacted: (later?: boolean) => Promise<string | undefined>
  /** A conversation began in this process while its session is the manager's (a typed `/clear`): its system prompt has the manager rules, so they do not ride its first prompt. */
  began: (sessionId: string) => void
  /** `/crew spend` and the manager's `spend` tool: what each seat and work cost in a period (`month`, `last`, `YYYY-MM`, `all`). */
  spend: (period?: string) => Promise<string>
  /** `/crew limit <name|manager|all> <usd|none|default>`: sets a spend limit and answers where the seat stands against it. */
  limit: (who: string, word: string) => Promise<string>
  /** The line a prompt the boss types is dropped with while the manager is at its spend limit; undefined while it is not. Asked before anything is attached to the prompt. It waits for the readings that are not booked yet. An office that only watches judges by the books it last read. Never rejects. */
  limitDrop: () => Promise<string | undefined>
  /** What the manager's seat has left this month while its session's running total is `usd`: its limit, less the month's record, less what the session holds beyond the total the books cover. Undefined without a limit, and before this office has read the books. Waits for the readings like `limitDrop`. Never rejects. */
  left: (usd: number | null) => Promise<number | undefined>
  /** Context blocks for a boss prompt that goes to the model: the manager rules, once, for a conversation whose system prompt does not carry them (`fresh` = this conversation has made no request yet, so it does), then the boss's instructions for the manager when this conversation has not read them as they are now (one block: the whole list, or the line that takes it back; booked in `entered()`), then what of the memory is new to it (booked there too, and there can be something to book with no block at all), then held mail that may ride and items waiting on the manager. The mail that rides is spoken for until the caller says what became of the prompt: `entered()` once it entered (only then is the mail marked delivered), `dropped()` when it did not. */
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
  /** `/crew allow` and `/crew deny` (PROTOCOL 19). `words`: what stands behind the command, split, each name whole. The answer is one line for each member that changed. */
  allow: (words: string[]) => Promise<string>
  deny: (words: string[]) => Promise<string>
  /** The pane's press: these items of one member, never read as words, since a repository names its skills as it likes (`ux,everything`). */
  press: (verb: 'allow' | 'deny', name: string, items: readonly Item[]) => Promise<string>
  /** The lines under the question before `/crew allow` when the manager's model runs it, and what a yes is about (`asked`); `error` is the answer the command would give, and nothing is asked then. Changes nothing. Never rejects. */
  allowFacts: (words: string[]) => Promise<{ lines: string[]; asked: AllowAsked } | { error: string }>
  /** The lines under the question before `/crew set` when the manager's model runs it: what the member may do then that it may not now (`push=on`, `tools=full`); for `set manager ask=off` that its commands run without a question then, and which still ask. Empty where it opens nothing, and where the command would be refused. Changes nothing. Never rejects. */
  setFacts: (name: string, words: string[]) => Promise<string[]>
  /** The boss said yes to that question: gives exactly that. The names are looked up once more, and where they come to anything else by now nothing is given (`ASK_AGAIN`). */
  allowAsked: (asked: AllowAsked) => Promise<string>
  /** `/crew permissions`: one line for each member (`name` `''`), or everything about one. `model`: the manager's model reads it, so a refusal stands there in the office's own words alone (`plainRow`), as it does in `status`. */
  permissions: (name: string, model?: boolean) => Promise<string>
  /** `/crew catalog`: every permission; with a word, the names that hold it. */
  catalog: (word: string) => Promise<string>
  /** What the boss has that can be assigned, for the pane's lists. Read again when it is older than a few minutes. Never rejects. */
  gear: () => Promise<GearRow[]>
  /** `/crew hooks`: one line for each hook in force (`hooksText`); the first line says what is wrong with his file while it is not valid. */
  hooks: () => Promise<string>
  /** `/crew unhook <id>` and the pane's `drop` on a hook: that hook is dropped (`unhookedLine`). `id` is the word as typed: 1 to 9 digits, else the usage line. */
  unhook: (id: string) => Promise<string>
  /** The boss's harness as it is in force: the office's copy of his `harness.json` (an empty one before it was read, and with no harness). */
  harness: () => Harness
  // the boss's actions: each answers one short line
  /** A service: makes its copy (git, outside the mutex), then the roster. A custom member: its desk and `JOB.md`. */
  /** `under`: the submanager a service stands under from its first moment. */
  hire: (input: { path?: string; name?: string; custom?: boolean; job?: string; cwd: string; under?: string }) => Promise<string>
  /** PROTOCOL 21: a new submanager · whom members stand under from now on · one piece of work goes to whom the member stands under. */
  submanager: (name: string, members: readonly string[]) => Promise<string>
  move: (members: readonly string[], to: string) => Promise<string>
  hand: (member: string, work: string) => Promise<string>
  /** What stands under the question before one of those three, or before a hire, when the manager's model runs it; `error`: why it would do nothing. */
  placeFacts: (sub: string, rest: readonly string[]) => Promise<{ error: string } | { lines: string[] }>
  /** PROTOCOL 22: `/crew notes` (the books, or one of them), `sheet`, `share`, `refuse`, `drop` (which asks first, like `fire`), and one book whole for the pane. */
  notes: (book?: NoteBook) => Promise<string>
  sheet: () => Promise<string>
  shareNote: (name: string, n: number) => Promise<string>
  refuseNote: (name: string, n: number) => Promise<string>
  dropNote: (book: NoteBook, n: number) => Promise<NoteDrop>
  book: (name: string) => Promise<OpenBook | undefined>
  /** PROTOCOL 20. What he is asked before a member goes with its files, and `go`, the work after his yes, which looks again first. No `ask`: he said yes before, and what was left then is only finished. `said`: nothing is to be done, and this is the answer. Neither rejects. `to`: who takes over from a submanager; the manager where nobody is named. */
  fire: (name: string, to?: string) => Promise<{ ask?: Ask; go: () => Promise<string> } | { said: string }>
  /** `file` empty: lists what is not in the member's copy. Else copies that one file into it, for good. */
  bring: (name: string, file: string) => Promise<string>
  set: (name: string, words: string[]) => Promise<string>   // `manager` takes `compactat=` and `ask=` and nothing else; `base=<branch>` is set by itself, git is asked outside the mutex, and a base that changed is fetched at once (not awaited) while fetching is on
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
  /** `sure`: the boss was asked (`closeAsk`: the question; undefined where nobody works on it, and in a crew without submanagers). Without it the first call answers who still works on it, and a second one closes. */
  close: (work: string, sure?: boolean) => Promise<string>
  closeAsk: (work: string) => Ask | undefined
}
export function createOffice(deps: HostDeps): Office
```

**Builder notes: `docs/HOST.md`** (the mutex and what runs outside it, the cycle step by step, what is saved when, the
books, limits, runs, settlements, windows, copies, leftovers, every action). In short — the cycle (PROTOCOL 5–6),
single-flight: reload `crew.json` and the positions when the size or mtime of either changed (the boss may edit them; a
member or work item that went missing from it is kept and written back) → the branches (`headsLook`: names the team's
folders to its `headsOf(sys)` and starts `readHeads`, which is not awaited, fills `runtime.heads` and calls
`ui.changed()` itself when what it read differs; in a watching office too; it adds no export, and `view()` carries the
result as `SeatRow.head`) → heartbeat (`beat`; `other` → view only: children ended, the books
read again each cycle and never written; the look at how far each seat is behind is started as one that only
looks, `behindLook(team, false)`) → how far each seat is behind (`applyFetched` takes the fetches that ended into
the office's copy of `.crew/sync.json` and tells their lines; `behindLook(team, true)` starts `readBehind`, which
is not awaited, starts a round of fetches when one is due, fills `runtime.behind` and writes the file; it adds no
export beside `Office.fetch`, and `view()` carries the result as `SeatRow.behind`; `docs/HOST.md` step 4a) → at start or takeover, every `inflight` entry is a failed run → turn the
month's spend record over when the calendar month changed → reconcile the books with the roster when the file was
read → resolve `claude` → write the window scripts and the launcher whose text differs → settle the runs that ended,
one at a time (each books its spend once) → look at the members' windows (their beats, the lines of the turns the
boss had there) → tell which seats are at their spend limit → positions: what is left to be done of a change
(`modules.parts`) → scan every outbox, the office's own last and `modules.parts` once more before it → a line of the
kind `keep` is carried out and is no mail; of the rest: whom it is for by now, fold, side files (best effort),
route (`outgoing` while the sender runs, else `pending`) → cards → look at the notes, and beside the cycle ask git about
the files they name → flush `outgoing` of senders that ended (the
manager's: up to what it wrote in a turn that ended) → end runs past their time limit → liveness, only while a seat
could be started → `plan` → apply: `remind`/`drop`/`pass`/`tell`/`synced`/`compacted` change state; `write` appends to
the office outbox and asks for one more pass (the sync notice gets the changed cards' text); `manager` renders the frame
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
What a member may do (PROTOCOL 19): before every run and every window script the office lays the member's kit ready
(`layKit`) and hands it to `launchArgv` or `windowArgv`; in `launch` that comes before the look at the open sessions, and
an error of it is a run that did not start. `launch` hands `rightsText` to `harnessDelivery`, so the member is told with
its instructions, and the two are booked together; a run that failed after its model had answered books
`harnessForgotten` of them. In a cycle: `sayLost` once for a file from before the catalog; the script of each window
whose member's rights changed is written again; behind `hookNotices` the files of refusals that changed are read
(`readRefused`), folded into the books (`foldRefused`) and the boss is told once for each member and need, until it is
given or a day has passed; behind the look at the windows `runtime.later` is worked out from the kit each open session
was started with (`laterItems`, and for a window `withSaid` with what its beat says); last, and not awaited, `hostsLook` asks git which server a repository lies on
(`runtime.hosts`, every ten minutes). What the engine itself refused in a run (`RunOutcome.denials`) becomes a row
`claude`, by the tool's name alone. The manager's frame has what is new of the refusals under a member's last report
(`refusedNote`), and so has the mail that rides with a prompt of the boss's; `refusedTold` is booked once the prompt
entered. The eight methods from `allow` to `gear` are the commands and the pane (`docs/HOST.md`, "What a member may do").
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
Positions and the memory (PROTOCOL 21, 22) are two parts of their own, `createModules` and `createNotes` (below): the
office hands them its state, its mutex and its save, and calls them at the places named above, in `launch` (`forRun`),
`settle` (`ended`), `handOver` and `bossContext` (`forManager`, `entered`), `takeWindow` (`windowed`), `reseat`
(`forget`) and `offTheTeam` (`leaves`). A settlement also stamps the seat (`lastRequestAt`, `model`, `launchKey`,
`launchBase`, `cacheShort`) and, for a mail run, leaves a record due that is written behind the same cycle's ingest;
git's words for it are asked outside the mutex (`docs/HOST.md`, "Settlement" and "The record"). `settled()` also waits
for those questions. Each envelope taken in is also appended to `host.mail` (a `MailLine`, newest last, at most 40).
Save `host.json` + `ledger.json` at the end of every cycle that changed anything.
Timer: 2 s while anything moves or could start, else 5 s, 15 s after two idle minutes (never slower than 5 s while a
window is open or opening), as a chain of `sys.sleep`s that `stop()` ends.

### `src/host/modules.ts` (PROTOCOL 21) — positions and submanagers in the office

The steps around `src/core/circles.ts`: what changes a position, what follows from it in the books and the queues, who
is told, and the order in which files are written. Every call is made under the office's mutex. `docs/HOST.md`,
"Positions and submanagers".

```ts
/** What it needs of the office: its input, its state (`setCrew`, `change`, `save`), `place` (writes the positions and keeps them with the crew), `unplaced` (the path of a file of positions that cannot be read), `again` (one more look; `mail`: it wrote some), `zero`, `unread` (of the memory), `settled` (the registry row and the script of a new seat), `trouble`. */
export type ModulesPort
export function saidOf(words: readonly { at: number; text: string }[]): string    // the newest prompts that fit into 4,000 characters, whole, oldest first
export function stoodNow(crew: CrewFile, stood?: HostFile['stood']): NonNullable<HostFile['stood']>   // the same object when nothing changed
export function countsAgain(ledger: Ledger, seat: string): Ledger                 // the counts without a seat whose name is used again
export function createModules(port: ModulesPort): {
  // one envelope is taken in, in this order
  arriving; raised; carried; taken
  // every look
  strays; parts; look; pass
  // changes of position
  submanager; move; hand; hired; unlisted; underError; leaves
  // what the rest of the office asks
  addWords; owedBy; unread; led; able; beside; closed; under; memoryWith; mayClose; closeAsk; facts
}
```

`strays` and `parts` never look at what a step before them meant to do: they read the books. So whatever an office left
half done is repaired by them, and a step that adds something to be done has to be found there too.

### `src/host/notes.ts` (PROTOCOL 22) — the office's side of the memory

It keeps the last look at the notes, says what a run or a prompt of the manager's carries, books what each conversation
has read, and carries out what is asked for. Nothing here rejects or holds mail up. `docs/HOST.md`, "The memory".

```ts
export type Noted = Delivered & { sessionId: string }              // what a prompt carried, and for which conversation: booked once it was read
/** `typed`: what counts as a proof of the boss's words. `turn`: what started the turn. `agent`: a subagent made the call. */
export type NoteTurn = { typed: readonly string[]; turn: '' | 'mail' | 'boss'; agent: boolean }
export type NoteDrop = { ask: Ask; go: () => Promise<string> } | { said: string }
export type NotesDesk                                              // what it needs of the office: the crew, the books, `act`, `book` (the mutex and a save), `beside` (work `settled()` waits for), `tell`
/** How a run or a compaction ended. `since`: when it began. `read`: its model answered. */
export type NotedEnd = { seat: string; sessionId: string; since: number; ok: boolean; read: boolean; compacted: boolean; noted?: Noted }
export type OfficeNotes = {
  look: (team: CrewFile) => Promise<void>; rows: () => MemoryRows | undefined      // once a cycle, and what the pane draws of it
  forRun: (member: Member) => Promise<Noted | undefined>; forManager: (id: string) => Promise<Noted | undefined>
  entered: (noted: Noted) => Promise<void>                         // the manager's prompt was read; the caller holds the mutex and saves
  ended: (end: NotedEnd) => Promise<void>
  windowed: (seat: string, sessionId: string, lines: readonly WindowLine[]) => Promise<void>
  forget: (seat: string, sessionId?: string) => void; moved: (seat: string, from: string, to: string) => void
  compacted: (later?: boolean) => Promise<string | undefined>
  keep: (from: string, env: Envelope, team: CrewFile) => Promise<void>             // a submanager's request, out of its outbox
  marks: (team: CrewFile) => void                                  // beside the cycle
  note; decide; text; sheet; share; refuse; drop; unread; book     // the tools, the commands, the pane; `unread`: what a module that is gone leaves to nobody
}
export function createNotes(desk: NotesDesk): OfficeNotes
```

### `src/host/change.ts` (PROTOCOL 18) — a changed Crew goes live in this office

```ts
export interface Changer {                       // what the tools of the manager use
  ready(): Promise<string | undefined>           // the first wish: makes the store and the live folder; or why not
  fromLive: boolean
  about(work: string): Promise<string | undefined>   // what really came of a wish (`outcomeText`); undefined for work that is no wish
  told(): string[]
}
export type OfficeChanger = Changer & { look; ended; waits; putOff; clear; view; back; now; changes; facts }
/** What the wiring gives: the store, the live folder, the checks, the version this load of the code is (`mine`), whether anything of Crew's is open (`idle`), the call that makes the engine look (`nudge`) and its command (`reload`). */
export type ChangeDeps
/** What it asks of the office it belongs to: the clock, the team, who works, whether another office holds the folder, a line for him. */
export type Desk
export function createChanger(deps: ChangeDeps, desk: Desk): OfficeChanger
/** Calls the engine until the new code is there. False after a minute without a turn; it does not come back at all when the engine loads the code, which ends this load's waits. */
export function push(deps, at): Promise<boolean>
/** The manager's session threw at its start: when that code is the version on trial, the one before is switched on. */
export function startFailed(live: Live, error: unknown, now: number, elsewhere: () => Promise<boolean>): Promise<boolean>
```

The way back leads onto no version that did not start here (`dead`: `failed` of tried.json, and the one state.json
names). `stepBack` reckons what `/crew back` takes; a version it would lead to that was never at work here is loaded for
a test first (`unloadable`), and `stuck` means that this crew runs what would go and nothing below it starts here. The
store may name another version than the rescue script went to (`'elsewhere'` of `Code.backTo`: another crew went back
over it, or it is the delivered one that waits): `takeBack` then takes one change out where there is one to take, once
for each run of the script (`Live.takes`). Why a version does not start here say `state.failed` and `unloads`, the
latter for code the engine cannot load, which is asked again (`against`). `ChangeDeps.ordered` is called when the order
for a wish went out, with the prompts it took along (`withOrdered`).

One state, `stage`: `new` (no look yet) → `proving` (this load is a version on trial) → `opening` (what the rescue script
did is entered, a new delivery is looked at) → `open` ⇄ `leaving` (hooks.json names another version; nothing is started
until the engine has loaded it, or a minute has passed). `shut`: the store could not follow the rescue script.

The office calls `look(facts, save)` in every cycle that holds the folder, before anything is started, and `ended(stop)`
after every cycle, also one that threw or that an unreadable file ended; an office that stands still calls `look` too,
since what waits may be what repairs it. What takes long is done beside the look (`getReady`: the version's files, `claude
plugin validate` on them, what the switch brings; `open`: the first run of `prepare`). `mine` is read once, first of all
in `session.start`: hooks.json may name another version a moment later.

### `src/host/setup.ts`

```ts
/** `<home>/crew/<product>`; undefined when home is unknown. */
export function defaultOffice(sys: Sys, product: string): string | undefined
/** A new office: the folder (kept as its real path) with its crew.json, `manager/` and `members/` (each made by writing an empty `.keep` into it). `cwd` is where the session that asks was started: one that stands in `<office>/manager` (as written, or with links followed) takes the manager's seat at once and is registered (`crew:<product>`, the row `crews`, `seat:<sessionId>`); any other stays what it is and is answered `seated: false`: the office has no manager until a session starts in that folder. A caller that names no `cwd` takes the seat. Refuses a bad product name, a folder that is no full path, a network path, an office folder that already holds a crew, and one inside the plugin folder (`pluginRoot`, when the caller names it; judged as written and with links resolved). */
export function initOffice(sys: Sys, input: { product: string; office: string; sessionId: string; pluginRoot?: string; cwd?: string }): Promise<{ office: string; seated?: false } | { error: string }>
/** Takes the manager's seat of an existing office. `target` is a product name (registry) or a folder holding crew.json (absolute, `~/…`, or relative to cwd). It writes manager.sessionId to crew.json first, then registers both keys; the session that held the seat before loses its registry key when that key still names this office. An office that has a `manager` folder is opened from that folder only: a session that started anywhere else is answered `seated: false`, and nothing but the registry's note of where the office lies is written. An office made before that folder was is taken by the session that asks. */
export function openOffice(sys: Sys, input: { target: string; sessionId: string; cwd: string }): Promise<{ office: string; product: string; seated?: false } | { error: string }>
/** The launcher of an office, for a session that is not its manager (`/crew init` and `/crew open` typed outside the manager's folder): the file is written when its text differs (`syncLauncher`), and `argv` is how a terminal is started for it, in the office folder (`terminalArgv` with the name `open-<product>`, so `crew.terminal` holds here too; absent under WSL). `error`: why there is no launcher (`no crew at <office>`, `cannot tell which kind of machine this is (`uname` fails)`, `claude not found — set claudePath in crew.json`, `no manager folder`, or `<value> holds a " or a line break`). */
export function officeLauncher(sys: Sys, input: { office: string; pluginRoot: string; source?: string; delivered?: boolean }): Promise<{ path: string; argv?: string[] } | { error: string }>
/** The crews this machine knows (`/crew open` with no name): what the row `crews` names, what the rows `crew:<name>` name, what the rows of the seats name (a crew whose name another one bears since) and the folders under the default place (`<home>/crew`), each once, in order of name, by the name its own crew.json holds. A folder that holds no crew is left out. */
export function knownCrews(sys: Sys): Promise<{ name: string; office: string }[]>
/** The folders the registry names that are not there any more: deleted by hand, or on a disk that is not connected. */
export function goneOffices(sys: Sys): Promise<string[]>
/** `<home>/.crew`: the registry and the boss's changes to Crew, which all crews of this computer share. No office may hold it or lie in it: `initOffice` refuses such a folder, and `lookAtCrew` such an office. */
export function commonFolder(sys: Sys): Promise<string | undefined>
```
None rejects: a write the machine refuses is answered as `{ error: 'failed: <message>' }`. Both `initOffice` and `openOffice` refuse a
folder in which a deletion of a crew was cut off (`<name> is not deleted whole yet · /crew delete <name> goes on`).

### `src/host/remove.ts` (PROTOCOL 20) — a member's files taken away, and a whole crew's

```ts
/** A member as its files are known by: from the roster (`whoOf`), or of a former one what the disk still says (`formerOf`). `root`: where its sessions start, when that lies in the office; else `away`. `sub`: a submanager, by the positions: its `MODULE.md` is kept as `work/modules/<name>.md` before its folder goes. */
export type Who = { name: string; source?: string; root?: string; dev?: true; sub?: true; away?: string; bring: readonly string[] }
export function whoOf(member: Member, office: string, crew?: Pick<CrewFile, 'members' | 'modules'>): Who
export function formerOf(sys: Sys, office: string, name: string, modules?: Modules): Promise<Who | undefined>
/** Whether another crew of this computer has a member of that name for that repository. */
export function sharedWith(sys: Sys, office: string, who: Who): Promise<boolean>
/** What would be gone for good with its files. */
export function lossOf(sys: Sys, office: string, who: Who, more?: { harness?: Harness; code?: Pick<Code, 'unfinished'> }): Promise<Loss>
/** The files an office keeps about a member beside its folder, its notes among them; none behind a link. Answers those that are still there. */
export function dropSeatFiles(sys: Sys, office: string, name: string): Promise<string[]>
/** The notes of members an older Crew let go, which knows none and left them. Only of names in `retired`: a member that a hand took out of crew.json comes back. When the office takes its folder. Never rejects. */
export function dropFormerNotes(sys: Sys, office: string, crew: Pick<CrewFile, 'members' | 'retired'>): Promise<void>
/** What lies in `.crew/gone`: each trash folder, and what its note says. Of a note only what a member can be is taken: a name of that shape, no folder outside the office. */
export function waiting(sys: Sys, office: string): Promise<{ trash: string; note: Omit<Who, 'bring'> | undefined }[]>
/** Moves a member's folder into the trash, the note first; git's own watchers of its working trees are ended before. `why`: it could not be moved, or a submanager's `MODULE.md` could not be kept, and nothing has changed. */
export function asideMember(sys: Sys, office: string, who: Who): Promise<{ trash: string } | { why: string }>
/** Everything else about it, then its trash, the note last. What a program wrote at its old place meanwhile goes the same way. May be done twice. Never rejects. */
export function finishMember(sys: Sys, office: string, trash: string, who: Who, claude: readonly string[] | undefined): Promise<Ended>

export type Doomed = { product: string; office: string; crew: CrewFile; who: Who[]; sorted: Sorted; losses: Loss[]; claude: string[] | undefined; ids: string[] }
export type Asker = { cwd: string; places: readonly string[]; code?: Pick<Code, 'unfinished'> }   // where the session that asks stands, and where its Crew was loaded from
/** What is left of a crew: an earlier deletion was cut off (`known`: the registry of this computer names the folder, so he said yes to it here), or its folder is `gone`. */
export type Half = { product: string; office: string; trash: string; known: boolean; gone?: true }
export function halfQuestion(half: Half): Ask | undefined         // undefined: he said yes to it already
/** How a crew is called in a command that is to reach this folder: by its name where that leads here and nowhere else, else by the folder. */
export function callFor(sys: Sys, office: string, name: string | undefined): Promise<string>
export function isCrewName(sys: Sys, name: string): Promise<boolean>
export function crewsText(sys: Sys): Promise<string>              // ` · crews: shop (<folder>) · not there any more: <folder> · …`: what can be named after `/crew delete`
/** Before the question. `here`: the asker stands in that office. `error`: why it is not deleted, one line. Changes nothing. */
export function lookAtCrew(sys: Sys, target: string, asker: Asker): Promise<{ doomed: Doomed } | { half: Half } | { here: string } | { error: string }>
export function crewAsk(doomed: Doomed): Ask
export function changedSince(before: Doomed, now: Doomed): boolean
export function deleteCrew(sys: Sys, doomed: Doomed, nonce: string): Promise<string>    // the line he reads; never rejects
export function resumeDelete(sys: Sys, half: Half, nonce: string): Promise<string>      // looks again first: a crew that is there again is left alone
```

### `src/member/release.ts` (PROTOCOL 17) — the tool `release`, and the clone in `crew-dev`'s own window

```ts
export type ReleaserDeps = { sys: Sys; office: string; seat: string; pluginRoot: string; /** A run the office started; else the member's own window. */ hosted: boolean; /** A run: the work item of its wish (`CREW_CHANGE`). */ change?: string; /** Undefined where the environment names no home folder. */ code: Code | undefined; checks: (claude: string[]) => Checks }
export type Releaser = {
  /** `code.candidate` → `checks.check` → the wish is looked at once more → `code.release`. `agent`: a subagent called it, which is refused. Never rejects: what went wrong is the answer. */
  release: (input: Record<string, unknown>, agent: boolean) => Promise<string>
  /** The boss typed a prompt in the window, in the conversation `sessionId`: the first one there makes the store (when there is none) and the clone ready; the answer rides beside that prompt. Undefined afterwards and in a run. After a failure the next prompt tries again. Never rejects. */
  typed: (sessionId: string) => Promise<string | undefined>
  /** Runs the tests of the released version ahead. Awaited by nobody. */
  begin: () => void
}
export function createReleaser(deps: ReleaserDeps): Releaser
```

The wish of a run is `wishName(crew, CREW_CHANGE)`; that of a window `window-<the first 8 characters of the
conversation's id>`, so a window that is opened again goes on with what it had. One `checksOf` for a session: a check
waits only for a baseline of the same pair.

### `src/member/kit.ts` (PROTOCOL 19 How each kind is held) — what a member's session holds back while it loads

```ts
/** What this session was started with, by `kitEnv`: the file `kit` names, read by `readKit`. Undefined: neither a seat nor a kit, so no member's session, and nothing is held back. A seat without a kit, and a kit that cannot be read, are `SHUT`. Never rejects. */
export function takeKit(env: { seat?: string; kit?: string }, read: (path: string) => Promise<string | undefined>): Promise<KitFile | undefined>
/** Why a server is not started; undefined when it is. `provider`: who brings it, by the engine's word: a plugin's id, or `mcp:<name>` for one a settings file or `.mcp.json` names, which may call itself `plugin:x:y` and is no plugin's for that. `own`: Crew's name; the server of that name that Crew itself brings, with its own tools, is never held back. */
export function heldServer(kit: KitFile, server: string, provider: { plugin: string; tier: string }, own: string): string | undefined
/** Of what the engine says of a plugin it is about to load, what is looked at. */
export type PluginSeen<Parts> = { name: string; root: string; tier: string; provenance: string; provides: Parts; unread: readonly string[] }
/** Undefined: it loads whole (assigned by its very id, Crew's own folder `own`, the engine's own). `provides`: only the assigned skills and servers of a plugin in `kit.loads`; every other part but `themes` and `bin` is emptied. `refuse`: nothing of it is assigned, or a part that runs by itself could not be listed. (`PluginParts`, not exported: `skills` and `mcpServers`.) */
export function judgePlugin<Parts extends PluginParts>(kit: KitFile, plugin: PluginSeen<Parts>, own: string): { refuse: string } | { provides: Parts } | undefined
/** The list of skills a model is given, with the assigned ones alone; null when none is left. */
export function listedSkills(kit: KitFile, text: string): string | null
```

The engine starts servers and loads plugins before the session has a role, so these decisions rest on the kit alone. They
answer `mcp.connect`, `plugin.register` and `prompt.attachment`; what came through all the same ends at the guard. A
member's window names a kit and no seat. Called by `hooks/register.tsx` alone.

### `src/member/member.ts`

What runs inside a member's own session: a run the office started (`hosted`), or the session the boss opened himself
(its window, when a person sits at it). It never schedules anything.

```ts
export type MemberDeps = { sys: Sys; office: string; seat: string; cwd: string; pluginRoot: string; sessionId: string; /** The conversations this window held the seat under before a `/clear` typed there started `sessionId` (the registry row's `from`): crew.json may still name one of them. */ from?: string[]; /** The one of them this session's own was moved from: the same conversation. */ moved?: string; /** A run the office started (CREW_SEAT was set). */ hosted: boolean; /** The zone the month of a spend limit is counted in; left out, the machine's own. */ offsetMin?: (ts: number) => number }
/** What a member's own window knows of a turn that ended: its cost and the session's, the engine's figures, whether it changed files, the member's answer. */
export type WindowTurn = Pick<WindowLine, 'usd' | 'total' | 'in' | 'out' | 'model' | 'context' | 'window' | 'changed' | 'text'>
export type MemberSide = {
  /** Loads crew.json and finds its seat (by name, and the session id must match); false = not a member here. */
  start: () => Promise<boolean>
  /** The send tool: reads crew.json, ledger.json and its own outbox of today and yesterday — for a report in a hosted run also host.json, for the ids of the batch the run was started with — validates (with triage; an onboarding `done` report also needs the member's card to be there, `NO_CARD_REFUSAL`), appends, answers the receipt or `NOT SENT: <reason>`. In a submanager's window an order that names no work item, in a turn that holds a prompt of the boss's, is judged by `asTalk` and carries their words; it is refused while no office runs. `agent`: a subagent or another plugin made the call, and such an order opens nothing. */
  send: (input: Record<string, unknown>, agent?: boolean) => Promise<string>
  /** The card tool: read a card or the directory, or write its own. A write also bumps nothing: the office notices the changed file. */
  card: (input: Record<string, unknown>) => Promise<string>
  /** Deny reason for a tool call, or undefined. `cwd`: the session's working folder now, when the caller knows it (else the one the session started in). Reads crew.json again at most every 30 s; resolves the real path of every path the call names and refuses the call when one cannot be resolved. Never throws: when it cannot decide it answers a reason (fails closed). */
  guard: (tool: string, input: Record<string, unknown>, cwd?: string) => Promise<string | undefined>
  /** The boss gave this member exactly this call (`granted` of the guard, PROTOCOL 19). Asked only of a call `guard` let pass. False whenever that cannot be told. */
  granted: (tool: string, input: Record<string, unknown>, cwd?: string) => Promise<boolean>
  /** The rules and tools of a submanager, as it was when the session began, for as long as it lives. */
  isSub: () => boolean
  sections: () => { rules: string; identity: string }
  /** The boss's prompts in the turn that runs in this window (`src/member/talk.ts`). */
  spoken: Talk['spoken']; begins: Talk['begins']; joined: Talk['joined']; ends: Talk['ends']; words: () => string[]
  /** The memory (`src/member/notes.ts`): the tools, what the next prompt typed in the window carries, what a compaction puts back, one book for the pane. */
  note: (input: Record<string, unknown>, by: NoteBy) => Promise<string>; decide: (input: Record<string, unknown>, by: NoteBy) => Promise<string>
  noted: MemberNotes['due']; compacted: (later?: boolean) => Promise<string | undefined>; rewound: () => Promise<void>; book: (name: string) => Promise<OpenBook | undefined>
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
  /** The same moment, for the registry: the new conversation gets its row, with the ones before it. No row for a seat that was let go. Never rejects. */
  cleared: (sessionId: string) => Promise<void>
  /** A member's own window: its beat in the registry. `open: false` when it leaves the seat or ends, and when the team file no longer names one of this session's conversations for the seat. After a beat that said closed on leaving, none says open; a beat of a conversation this session never held is left as it is. A team file that cannot be read writes no beat. Never rejects. */
  beat: (open: boolean) => Promise<void>
  /** A member's own window: one line for a turn that ended there (`appendWindow`), for the office to book. Git is asked for its words (`wordsOf`, in the member's root) only when the turn changed something. Never rejects: a line that cannot be written is logged. */
  turn: (turn: WindowTurn) => Promise<void>
  /** A member's own window: the team as its pane shows it (`windowView` over crew.json, host.json and the beats), and the window's status line (`waitingLine`). `own`: the session's context as the engine reads it now (`tokens` 0 = no reading), and whether a turn of it is in progress (`busy`). Its own row is warm from the last turn that `turn` was told of in the conversation it holds now, not from the books: the time and the model of that turn are kept in memory (set before the turn's line is written, forgotten when `adopt` takes another conversation) and handed to `windowView` as `turnAt` and `model`. Its instructions are those of the office's copy of the harness (`loadHarness`; a copy that cannot be read gives no rows). The branches (PROTOCOL 10 The branch a seat stands on) it reads itself, with one `headsOf(sys)` kept for the session's life: at each call `heads.only` names the folders of `headFolders(crew, office)`, then `heads.look(folder, now)` for each, awaited one after the other, and what is known goes to `windowView` as `heads`. It shares no memory with the office. A git that hangs holds the view up for up to 5 s for each folder that is due, at most once a minute for a folder. How far each seat is behind (PROTOCOL 10 A session that only looks) it reads with `lookOn` of `src/io/behind.ts` and one `refsOf(sys)` kept for the session's life, of which only `peek` is used: what the office stored in `.crew/sync.json`, and a seat's number only while this session reads the same two commits from the same files; the result goes to `windowView` as `behind`. No process is started for it: this session never asks git about those commits and counts nothing. Undefined when the team file cannot be read. Never rejects. */
  view: (own?: { tokens: number; window: number; busy?: boolean }) => Promise<{ view: View; waiting: string | undefined } | undefined>
  /** A member's own window (PROTOCOL 15): what the boss's next prompt carries of his instructions for this seat, as context beside it. `text`: the seat's whole list as the office's copy holds it (never his own file), or the line that says he took it back; and what the member may do (`rightsText`, with `laterItems` of the kit as what works from its next start), each only when it changed (`harnessDelivery`). Undefined when the conversation this session holds now has read both as they are, and when that cannot be told (the copy, the team file or the books cannot be read: the next prompt asks again). No copy at all is an empty list. What the conversation has read: the digest a prompt of this session delivered and no line has carried yet (in memory; forgotten when `adopt` takes another conversation); else `toldInWindow` over the window's lines the office has not taken; else `harnessSeen` of the books when it names this conversation; else nothing. `entered`: the prompt went in; the line of the next turn that ends carries the digest (`turn` writes `harness` and forgets it once the line is on disk; a line that cannot be written leaves it for the next). Never called for a prompt that was dropped. Always undefined in a run the office started. Never rejects. Not run: no real window ever got an instruction this way. */
  instructed: () => Promise<{ text: string; entered: () => void } | undefined>
  /** A member's own window (PROTOCOL 14 The first prompt of a new conversation): what the boss's next prompt carries because it is the first of a new conversation, as one block of context beside it: `arrivalContext` of what the conversation before left and the member's service document (`readServiceDoc`, cut at the smaller of `policy.maxAttachChars` and `CONTEXT_DOC_CHARS`, its section within `CONTEXT_SECTION_CHARS`). `text` is `''` when there is neither; `entered` is to be called all the same, so that the conversation counts as begun. The conversation this session holds now is new when the books mark it (`SeatStats.arrival`), when the boss typed `/clear` here and crew.json still names the conversation before, or when it is a new hire's first and no line of it stands above the office's cursor. What was left: the mark's `left`, else the seat's record, then `turnRecord` over every line above the cursor that is of another conversation; nothing for a new hire. Undefined when the conversation is not new, when a prompt of this session told it already (kept for as long as the session lives) or a line above the cursor says so (`arrivedInWindow`), and when that cannot be told (crew.json, the books or the window's lines cannot be read: the next prompt asks again). `entered`: the prompt went in; the line of the next turn that ends carries `arrival: true` (`turn` forgets it once the line is on disk; a line that cannot be written leaves it for the next). Never called for a prompt that was dropped. Always undefined in a run the office started. Never rejects. Not run: no real window ever got its service document this way. */
  arriving: () => Promise<{ text: string; entered: () => void } | undefined>
}
export function createMember(deps: MemberDeps): MemberSide
```

`MemberDeps.kit?: KitFile` is what the session was started with (`takeKit`); absent for a session of the member's that was
opened without Crew's own script: nothing is held back there, and what is given works at once. `MemberDeps.change?` is `CREW_CHANGE`; `MemberDeps.crewCode?` = `{ code, checks }`, for the member that changes Crew.
`MemberSide` has three methods for it: `isDev()` (after `start`), `release(input, agent)` and `typed()`, the
`Releaser`'s with the conversation it holds now. In a run on a wish a `send` that names no work is about that wish.

The member's `GuardCtx`: `ownRoot` = its root, or for a member that works in a copy its folder in the office
(`<office>/members/<name>`) with `writes` = `[its worktree, its SERVICE.md]`; `roots` = every other member's place
(its repo or desk, or its folder in the office) and, for a colleague of the same `source`, also that colleague's path
inside this member's own worktree; `sources` = every member's `source` and `tree`; `rights` = `heldTo(rightsOf(…), kit)`,
`start` = its kind (`rightsKind`), `own` = what its branches begin with (`crew/<name>/`, for a member of an office
made before copies `crew/`), `lead` = `leadPlaces` for a submanager, with the ledger read at each call, `hosts` = those
of its kit (without one, of the kit the office laid last); `delivered` = `deliveredAt(sys)?.folder`, read with the
roster; `clone` = `devClone(member)` for `crew-dev`. What was refused is written down by this session (`appendRefused`),
a run and a window alike; what the member may do is told in its window with the instructions (`instructed`, PROTOCOL
19). The guard is asked with `judgeTool`, so that a refusal says what would have opened the call. One that the crew's
rights as they are now would open is answered `The <needLabel> is yours from your next start. Go on without it until
then.` and is not written down. A tool that begins `mcp__crew__` and is none of Crew's own is refused before that unless
a server `crew` is assigned. The identity text is made once, when the session loads, and never changes while it lives
(it is part of the system prompt: a text that changed after a failed read re-billed the whole context).
The office notices a changed card by the `cards/` listing (size/mtime) in its cycle and bumps `host.directory`.
A turn's line (`turn`) also carries what the memory's part says of it (`MemberNotes.line`), and `view` draws the books
of notes.

### `src/member/notes.ts` (PROTOCOL 22) — the memory in a member's own session

For a member, a submanager and `crew-dev` alike. This process writes the folder of its own seat alone; a submanager's
request goes to the office as a line of its outbox.

```ts
export type NotesSeat                                                        // what it needs of the session: the seat, `hosted`, the crew, the conversation, the batch of the run
export type NoteBy = { typed: readonly string[]; agent: boolean }
export type MemberNotes = {
  note: (input: Record<string, unknown>, by: NoteBy) => Promise<string>; decide: (input: Record<string, unknown>, by: NoteBy) => Promise<string>
  /** What the next prompt typed in the window carries, as entries of context. `texts` can be empty, and `entered` is to be called all the same. Undefined: nothing is new, or it cannot be told now; always in a run, whose mail the office heads. */
  due: () => Promise<{ texts: string[]; entered: () => void } | undefined>
  /** The text that is put back, in a run and in a window; written to `given.json` for the office. */
  compacted: () => Promise<string | undefined>
  /** Rows were taken off the end of the conversation, or a part of it was summed up: the next prompt brings all of it, and `given.json` tells the office so. */
  rewound: () => Promise<void>
  /** What the line of the turn that ends says of it, and what to call when that line is on the disk. */
  line: (sessionId: string) => { fields: Pick<WindowLine, 'notes' | 'notesAt' | 'asked'>; written: () => void } | undefined
  rows: (crew: CrewFile, unplaced: string | undefined) => Promise<MemoryRows | undefined>; book: (name: string) => Promise<OpenBook | undefined>
}
export function entriesOf(text: string, most?: number): string[]             // whole parts, else whole lines: the engine hands an entry of more than 98,000 characters on as its start and a path
export function createMemberNotes(at: NotesSeat): MemberNotes
```

What a conversation has read is looked for in this order: this session's own memory, the newest of the books and of the
window's lines the office has not taken, and `given.json` where it is later. The work item of a note is that of the
run's one order, else of the only open one. A submanager's proof of the boss's words is what was typed in this turn, and
the words that came with its open orders (`.crew/items`).

### `src/member/talk.ts` (PROTOCOL 21, 22) — what the boss types in a member's own window

```ts
export type Talk = {
  spoken: (text: string, at: number) => () => void        // a prompt is on its way in; the answer takes it back when it was dropped
  stored: (row: string, at: number) => void               // the engine stored this prompt for the turn that comes
  begins: (text: string, at: number) => void              // a turn begins with this text
  joined: (row: string, at: number) => void               // the engine stored this row in the turn that runs
  ends: () => void                                        // its words prove nothing any more
  now: () => { mark: string; words: string[] } | undefined   // the prompts of the running turn, and the mark of that talk
}
export function createTalk(make?: () => string): Talk
export function saidIn(words: readonly string[]): string  // as an order carries them
/** The books as they will be once the office has opened the item `talk-<mark>`: what the order is judged by before it is written. */
export function asTalk(seat: string, mark: string, crew: CrewFile, ledger: Ledger, now: number): { work: string; crew: CrewFile; ledger: Ledger }
```

A prompt and the row that holds it can come in either order. All of it is memory of the session: after a load of new
code a running turn holds no words.

---

## UI and wiring

The pane is drawn by the files in `src/ui`. `pane.tsx` is the frame; it asks one *sheet* for each tab and says where the
details stand. Example: with the tab `Team` open in a pane of 49 columns and 40 lines, `drawPane` draws the tabs, calls
`teamSheet(ctx).list(49, 24)`, a line, and under it `detail(49)` of the seat that is open.

| File | What it holds |
|---|---|
| `pane.tsx` | The frame, and `PaneActions`: every press leaves through them |
| `kit.tsx` | A line, a row that can be pressed, a button; what a tab is drawn from (`Ctx`) and what it gives back (`Sheet`) |
| `cells.ts` | Lines as runs of text in one look each, counted in cells: cutting, setting flush, breaking |
| `parts.tsx` | What the tabs share: the title line of the details, buttons side by side, labelled lines, lists of names |
| `team.tsx`, `member.tsx` | The tab `Team`: the list, and the details of one seat |
| `lists.tsx`, `permissions.tsx` | `Work`, `Mail`, `Instructions`, `Hooks`; and `Permissions` |
| `notes.tsx` | The tab `Notes` |
| `choices.ts` | What the pickers offer and how each value reads |
| `rights.ts`, `books.ts`, `places.ts` | What a press in `Permissions`, in `Notes` and about positions does |
| `keys.ts`, `ring.ts` | The keys of the buttons, and the button the keyboard belongs on after a drawing |

### `src/ui/pane.tsx` (PROTOCOL 10 Pane)

```tsx
export type { PaneElements } from './kit'
export type PaneActions = {
  tab: (tab: PaneUi['tab']) => void
  /** A row of a list, or the name at the top of its details: opens it, or closes it. */
  pick: (seat: string) => void; pickWork: (work: string) => void; pickInstruction: (id: number) => void; pickHook: (id: number) => void
  /** The member's row in `Permissions`; `showRights` opens it there from the lines `May` and `Refused` of the tab `Team`. */
  pickRights: (seat: string) => void; showRights: (seat: string) => void
  /** What `/crew uninstruct <id>` and `/crew unhook <id>` do. */
  drop: (id: number) => void; dropHook: (id: number) => void
  set: (seat: string, key: 'model' | 'effort' | 'compactat' | 'ask', value: string) => void
  /** A value of `LIMITS`, or an amount as it is typed (`$12.50`). */
  limit: (seat: string, value: string) => void
  /** Opens the field in which an amount of the open seat is typed, in the place of that picker; '' closes it. */
  typing: (what: PaneUi['typing']) => void
  /** What was typed in it: an amount the setting cannot have leaves the field open and says why. */
  typed: (seat: string, what: 'limit' | 'compactat', text: string) => void
  run: (seat: string) => void; pause: (seat: string, on: boolean) => void; halt: (seat: string) => void; open: (seat: string) => void
  /** The caller asks the boss before it compacts, clears or syncs: the pane only says which seat. */
  compact: (seat: string) => void; clear: (seat: string) => void; sync: (seat: string) => void
  /** An ordered sync is taken back. Nothing is asked. */
  noSync: (seat: string) => void
  hire: (path: string) => void
  budget: (work: string, extra: number) => void; close: (work: string) => void
  /** What `/crew now` does. */
  changeNow: () => void
  /** Positions: a pick in `Under` (`lead`: a submanager or `manager`), the field for a new submanager and what was typed in it, the boxes under `Members`, `Fire` and `Hand to …` (`src/ui/places.ts`). */
  under: (seat: string, lead: string) => void; naming: (on: boolean) => void; named: (seat: string, name: string) => void
  pickTeam: () => void; fireSub: (seat: string) => void; handOver: (seat: string, work: string) => void
  /** Notes (`src/ui/books.ts`). `ref`: `14`, a proposal `payments 9`; in the book of a submanager with `s` (a note) or `d` (a decision) before it, or the name of its document. `openNote` leads there from elsewhere. */
  pickBook: (book: string) => void; pickNote: (ref: string, page: number) => void; openNote: (book: string, ref: string) => void
  shareNote: (member: string, id: string) => void; refuseNote: (member: string, id: string) => void; dropNote: (book: string, ref: string) => void
  turnNotes: (what: 'older' | 'leaf', page: number) => void
  /** A line with a box, or a name of an open list (`listed`): what is off is given, what is on is taken. `word`: the item as it is typed (`pr`, `skill:x`). */
  pressRight: (seat: string, word: string, listed?: boolean) => void
  /** `Add a skill` and its like: opens the list of that kind, or closes it; and another page of it. */
  pickGear: (kind: GearRow['kind']) => void; pageGear: (step: 1 | -1, last: number) => void
}
export const SIDE = 84, LEFT = 42             // from SIDE columns on the details stand beside the list, which then has LEFT cells
/** `els` = `$.ui.resolve(e)`. Sized to `columns` (the pane's bodyColumns; 40 where that is no number, 12 at least) and to `rows` (its bodyRows; 40 where that is no number). `viewOnly`: what a session draws that does not run the team: nothing to set or press but tabs and rows. `gear`: what the boss has that can be given; null while it was never read. `notes`: the open book; null while it is read. Reads and writes no state. */
export function drawPane(els: PaneElements, view: View | undefined, ui: PaneUi, act: PaneActions, columns: number, rows: number, viewOnly?: boolean, gear?: readonly GearRow[] | null, notes?: OpenBook | null): RenderElement
```

No view: `no crew in this session`. A halted office: the reason alone; view only: the reason as the first line, the tabs and
rows under it; `View.broken` stands in a line of its own under that. Else the tabs, the month's sum (`View.monthUsd`)
and the sheet of the open tab. Where the details stand:

| | |
|---|---|
| `columns >= SIDE`, and something is open or the tab is `Team` or `Permissions` | `list(LEFT, free)` and beside it `detail`, or in `Team` with nobody open the newest mail (`mailLines`) |
| Narrower, and `least(columns)` leaves a line and 8 lines more | `list(columns, …)` with what two fifths of `free` (8 lines at least, 12 at most) and a line leave it, a line, and `detail` in a Box with `overflowY: 'scroll'` |
| Else | `list(columns, free, detail)`: the sheet puts it under the open row |

`free` is what the tabs leave of `rows`. The lines a list gets depend on the pane alone, never on what is open: that is why no row
moves. A sheet may take more of it up to `most` before it stands closer than who works can be read. Element keys here:
`tab:team`, `tab:work`, `tab:mail`, `tab:notes`, `tab:rules`, `tab:permissions`, `tab:instructions`, `tab:hooks`.

### `src/ui/kit.tsx`

```tsx
export type PaneElements = Pick<Elements['terminal'], 'Box' | 'Text' | 'Button' | 'Input' | 'Select'>   // every surface's table has them
export const OPEN = 'userMessageBackground'   // the ground of the open row; a surface that does not know it draws the row without
export type Kit = {
  els: PaneElements
  line: (segs, room) => RenderElement          // one line, cut at its end
  lines: (all, room) => RenderElement[]
  gap: () => RenderElement
  /** A row that can be pressed anywhere on it, of one line or of more. `open`: on the ground of the open row, over its whole width. `off`: dim until it has the keyboard. */
  row: (key, all, room, open, press, off?) => RenderElement
  /** `[ label ]`. `dim`: it does nothing now, but keeps its place. `main`: the one that solves it. */
  button: (key, label, press, look?: { dim?; main? }) => RenderElement
}
export function kitOf(els: PaneElements): Kit
export type Ctx = { kit: Kit; view: View; ui: PaneUi; act: PaneActions; width: number; viewOnly: boolean; gear: readonly GearRow[] | null; notes: OpenBook | null }
export type Sheet = {
  least: (room: number) => number                                                     // the least lines the list can stand in
  list: (room: number, lines: number, under?: RenderElement, most?: number) => RenderElement   // as roomy as fits into `lines`, else as close as it can stand; `under`: drawn right under the open row; `most`: the lines it may take at the cost of the details
  detail?: (room: number, lines?: number) => RenderElement                            // undefined while nothing is open; `lines`: what the pane has beside the list
}
```

A `Button` holds strings and `Text`s only, so a row of two lines is one button whose text has a line break; each line is cut to
the room before, so nothing is left for the surface to wrap.

### `src/ui/cells.ts` — lines as runs of text. Pure

```ts
export type Seg = { text: string; color?: Color; dim?: boolean; bold?: boolean; underline?: boolean }
export const WARMTH: Record<'warm' | 'cold', Color>   // `claude`, `#5f87af`
export const LABEL = 11                               // cells of a label in the details
export function widthOf(text: string): number         // cells a terminal takes: two for a character of East Asia and a picture, none for a mark over another one
export function whole(text: string): string           // a text of the view without what is no text (`safeText`), its lines kept
export function plain(text: string, max?: number): string   // the same as one line: the first that holds anything
export function size(segs): number
export function cutText(text, max): string            // cut at its end: `disco…`
export function cutStart(text, max): string           // cut at its start: `…/orders/repo`
export function cutName(name, max): string            // cut in its middle: `paymen…svc-1`
export function cut(segs, max): Seg[]
export function spread(width, left, right): Seg[]     // one line of exactly `width` cells: `left`, cut to what `right` leaves it, and `right` flush at the end
export function headed(room, left, right?): Seg[]     // `left ──────  right`: a row that heads those under it
export function joined(parts, between?): Seg[]        // `edit · run · push`
export function fold(parts, room, column?, between?): Seg[][]   // the same as lines: a part that does not fit starts the next one, set in by `column`
export function wrap(text, room): string[]            // broken between words, a word longer than a line inside; nothing is left out
export function meter(row, cells): Seg[]              // the bar in the colour of `warm` or `cold`, and the percentage in five cells; [] while no window is known
export function fullCells(percent, cells): number     // rounded, at least 1 from 1%
export function runs(segs): Seg[]                     // neighbours of one look as one
```

### `src/ui/parts.tsx` — what the tabs share

```tsx
export const LIST_LINES = 3
export type Figure = { segs: Seg[]; keep: number }    // at the right end of a row; the lowest `keep` leaves first
export function flush(room, head, text, figures): Seg[]
export function padded(text, width): string
export function stack(kit, room, rows, under): RenderElement      // rows, and `under` right below the open one
export function empty(kit, room, text): RenderElement             // `no work`
/** `labels`: the longest first; the first that fits is drawn (`+20 messages`, `+20`). */
export type Press = { key: string; labels: readonly string[]; press: () => void; dim?: boolean; main?: boolean }
export function pressesWidth(all, room): number
export function presses(kit, all, room): RenderElement            // side by side
export function pressRows(kit, all, room): RenderElement[]        // as many rows as they need
export function title(ctx, room, key, name, close, buttons?): RenderElement[]   // the name, which closes the details, and the buttons flush right or under it
export function valueRoom(room): number               // beside the label, or from under 24 cells on the whole next line
export function fact(label, lines, room): Seg[][]     // a label and its value's lines; no lines, no label; '' goes on under the label above
export function facts(label, parts, room, between?): Seg[][]
export function broken(text, width, look?, most?): Seg[][]
export function tells(label, text, room, look?): Seg[][]          // the whole text
export function names(label, all, room, look?, comma?): Seg[][]   // `release-notes · docs-kit:glossary · +12`, at most LIST_LINES lines
```

### `src/ui/team.tsx`, `src/ui/member.tsx` — the tab `Team`

```tsx
export function teamSheet(ctx: Ctx): Sheet
export function memberDetails(ctx: Ctx, row: SeatRow, room: number): RenderElement
/** What the list draws of a seat too. `key`: the same button stands in the list and in the details under two keys. */
export function atLimit(row): boolean                 // as the office judges it (`reached` of `src/core/books.ts`)
export function why(row): string                      // `Limit reached, $5.02 of $5.00`, else the note with a capital
export function doing(row): string                    // `Bash npm test`, `waits on orders #or7`, `queued · 2 waiting`, `paused · 2 waiting`, else the state
export function raise(ctx, row, key): Press[]         // `Raise to $10`; none above the last step
export function stateOf(ctx, row, key): Press[]       // `Pause`, `Resume` or `Retry`, by `SeatRow.action`
export function opener(ctx, row, key): Press
```

`teamSheet` builds the list as blocks of groups at each level and takes the first whose height fits; the height is
counted from the same blocks that are drawn. A flat team has four levels (`LEVELS`), one with submanagers more and
closer ones (`MODULES`, `TIGHTEST`): there a block is who needs the boss, the manager with those directly under it, or a
submanager, whose row heads its module, with its members. What stands where is in PROTOCOL 10. Element keys:
`seat:<name>`, `raise:<name>`, `card-state:<name>`, `card-open:<name>`, `hire`, `change:now`; in the details
`title:seat:<name>`, `title-raise:<name>`, `state:<name>`, `stop:<name>`, `open:<name>`, `sync:<name>`, `nosync:<name>`,
`compact:<name>`, `clear:<name>`, `model:<name>`, `effort:<name>`, `compactat:<name>`, `limit:<name>`, `ask:manager`,
`field:<what>:<name>`, `cancel:<name>`, `may:<name>`, `refused:<name>`, `notes:<name>`, `under:<name>`, `naming:<name>`,
`unname:<name>`, `hand:<name>-<work>`, and for a submanager `team:<name>`, `tick:<name>-<member>`, `fire:<name>`.

### `src/ui/lists.tsx`, `src/ui/permissions.tsx` — the other tabs

```tsx
export function workSheet(ctx): Sheet; export function mailSheet(ctx): Sheet
export function instructionsSheet(ctx): Sheet; export function hooksSheet(ctx): Sheet
export function mailLines(ctx, room, lines?): Seg[][]  // whole entries only; the frame shows them beside the team
export function permissionsSheet(ctx): Sheet
export const GEAR_PAGE = 20                            // names of an open list drawn at once
/** The words the details of a seat use too. */
export function mayParts(rights): string[]             // `edit`, `run`, …; `nothing`
export function assignedLines(row, room): Seg[][]      // `Skills`, `MCP`, `Plugins`, `Next start`
export function refusedLines(rows, room): Seg[][]
```

`permissionsSheet` has three forms: roomy (everything the member has, in as many lines as that takes), one line for each
member, and columns with the number of its permissions, drawn line by line so that the details can stand under the open one.
A box of what is off is dim (`dimColor` on the button, which a terminal draws at full strength while it has the keyboard).
Element keys: `work:<id>`, `title:work:<id>`, `budget:<id>`, `close:<id>`; `instruction:<id>`, `title:instruction:<id>`, `drop:<id>`;
`hook:<id>`, `title:hook:<id>`, `unhook:<id>`; `rights:<name>`, `title:rights:<name>`, `right:<name>:<word>`, `add:<name>:<kind>`,
`give:<name>:<word>`, `back:<name>:<page>`, `more:<name>:<page>`. The key of a row or of an `Add …` button that is open ends in
`:open`, in every tab.

### `src/ui/notes.tsx` (PROTOCOL 22) — the tab `Notes`

```tsx
export function notesSheet(ctx): Sheet                 // the books by module; the open one, or the newest notes of all
export function bookName(book: string): string         // `Shared`, `Decisions`, or the member's name
export function bookParts(row: BookRow): Seg[][]       // `1 proposed`, `2 may be old`
export function noteParts(books: readonly BookRow[], seat: string, manager: boolean): Seg[][]   // the line `Notes` in the details of a seat
```

The open book comes apart from the view (`Ctx.notes`) and reads `reading` until it is that book's. Its notes stand in
pages of whole notes where the details cannot scroll by themselves, and its document in pages of 20 lines. No button
while `View.broken` is set. Element keys: `book:<book>`, `title:book:<book>`, `note:<book>-<note>`, `note:<file>`,
`latest:<book>-<note>`, `sharenote:`, `refusenote:` and `dropnote:<book>-<note>`, `moreolder:<page>`,
`backolder:<page>`, `moreleaf:<page>`, `backleaf:<page>`; a space in a note's name is a `-` there.

### `src/ui/choices.ts` — what the pickers offer. Pure

```ts
export type Choices = { value: string; options: { value: string; label: string }[] }   // `value` always stands among the options
export const MODELS, COMPACT_ATS, LIMITS: readonly string[]
export const OTHER = 'other'                          // the last option of `Compact at` and `Limit`: a field opens
export function modelChoices(row, names: readonly ModelName[]): Choices   // the models Claude Code lists, by number; the four words where it lists none
export function effortChoices(row): Choices; export function compactChoices(row): Choices
export function limitChoices(row): Choices            // the manager has no `default`: it has none but none
export function askChoices(row): Choices
export function raised(row): string | undefined       // the next step of LIMITS above what was spent and above the limit
```

A value set by hand joins the list, a model's id behind its name (`opus 5.6 (claude-opus-5-6)`). `default (…)` names `SeatRow.choices.<what>.base`; '' there reads `Claude Code decides`, for a
model the one Claude Code names as its default.

### `src/ui/ring.ts` (PROTOCOL 10 Pane, The keyboard) — where the keyboard belongs. Pure

```ts
export type Ring = { key: string; at: number }        // the button it is on, and its place among the buttons
export function keysIn(node: RenderNode): string[]    // the buttons, fields and pickers of a drawing, in the order Tab goes through them
export function heirsOf(key: string): string[]        // what stands for a button that is gone: `raise:orders` → the row of `orders`
export function ringIn(ring: Ring, keys: readonly string[]): Ring | undefined   // the same button, else its first heir that is there, else what stands at its place
```

The engine keeps the keyboard by its place. `hooks/register.tsx` remembers the button (`ui.focus`) and that place, and puts the
keyboard back after a drawing in which the button has another one (`follow`, `keepKeyboard`). Until that is done a press or a
pick that meets another button is dropped (`slipped`, in the hooks on `ui.press` and `ui.select`).

### `src/ui/rights.ts` (PROTOCOL 10 Pane, 19) — what a press in the tab `Permissions` does

```ts
export function rightsOfRow(row: RightsRow): Rights
export function hasItem(rights: Rights, item: Item): boolean     // a permission that is on, a name in its own list
/** What the last press that gave something added: whose, for which line, the items, and what the member had right after it. */
export type LastGiven = { name: string; word: string; added: Item[]; after: string }
/** What is off is given, what is on is taken. The press right after the one that gave it takes back all that one had added, as long as nothing else of the member changed. Undefined: the word is no item. */
export function pressOf(row: RightsRow, word: string, last: LastGiven | undefined): { does: 'allow' | 'deny'; items: Item[]; given?: LastGiven } | undefined
/** What can still be given to this member of one kind, each name once, by where it comes from and then by name; `has`: it has it already. Nothing of another member's repository. */
export function gearFor(gear: readonly GearRow[], kind: GearRow['kind'], row: RightsRow, has: (name: string) => boolean): GearRow[]
/** The names an open entry has a line for in their place, by kind and then by name: had, and those of `kept` that stand there. */
export type NameItem = Extract<Item, { name: string }>
export function namesOf(row: RightsRow): NameItem[]
export function entryNames(row: RightsRow, kept: readonly KeptName[]): NameItem[]
/** The names that keep their line from the moment an entry is opened, or a list in it: what was refused by then. */
export function keptFirst(row: RightsRow | undefined): KeptName[]
/** The names that were refused since: they stand at the end of the entry, behind every other button. */
export function lateNames(row: RightsRow, kept: readonly KeptName[]): NameItem[]
/** The names that keep their line once `word` was pressed: it does too, where it was pressed. */
export function keptWith(kept: readonly KeptName[], row: RightsRow, word: string, listed: boolean): KeptName[]
/** What the member had when the open list was drawn first, so that the list and its pages stay as they are. */
export function rightsForList(row: RightsRow, kept: readonly KeptName[]): Rights
/** Which button has the keyboard after a press, by a key that only the next drawing has; `show`: it is brought into view too, to the top of the pane or into its middle, which a click needs. */
export type Hand = { key: string; show?: 'start' | 'center' }
/** What the presses need of the wiring. `view`: as it is at the press. `ui`: as drawn. `moved` stores where the boss is and hands the keyboard on. `keep` stores the list, `told` shows an answer. `memo` outlives one drawing; `ahead`: a member with what the office was handed and has not answered yet, so that the second of two quick presses takes the first one back. */
export type RightsPort = { office: () => { press: (verb: 'allow' | 'deny', name: string, items: readonly Item[]) => Promise<string>; gear: () => Promise<GearRow[]> } | undefined; view: () => View | null | undefined; ui: PaneUi; moved: (change: (was: PaneUi) => PaneUi, hand?: (now: PaneUi) => Hand | undefined) => void; keep: (gear: GearRow[]) => void; told: (line: Promise<string>) => void; memo: { given?: LastGiven | undefined; ahead?: RightsRow | undefined } }
export function rightsActs(port: RightsPort): Pick<PaneActions, 'pickRights' | 'showRights' | 'pressRight' | 'pickGear' | 'pageGear'>
```

It knows no engine and no element, so every press is tested without a pane. A press hands the office items
(`office.press`), never words. Opening a list asks `office.gear()`.

### `src/ui/books.ts`, `src/ui/places.ts` (PROTOCOL 10 Pane, 21, 22) — the presses about notes and positions

```ts
/** The book and the number a note of the open book is named by; undefined where it is the name of none. */
export function noteAt(book: string, id: string): { book: NoteBook; n: number } | undefined
export type NotesPort                                  // the office's three methods, `moved`, `read` (reads the book that stands open by now), `told`, `sure`
export function notesActs(port: NotesPort): Pick<PaneActions, 'pickBook' | 'pickNote' | 'openNote' | 'shareNote' | 'refuseNote' | 'dropNote' | 'turnNotes'>
export type PlacesPort                                 // `move`, `hand`, `submanager` and `fire` of the office, the view, `moved`, `told`, `asked`, `confirmed`, `running`
export function placeActs(port: PlacesPort): Pick<PaneActions, 'under' | 'naming' | 'named' | 'pickTeam' | 'handOver' | 'fireSub'>
```

Like `rights.ts` they know no engine. Each press does what the typed command does, through the same method of the
office. The open book is read again after a press on a note, since the office's next look is a moment away. `fireSub` first
asks who takes over, where there is another submanager (two of them stand as answers, any other is typed; a name that is none is answered as `/crew fire` answers it), and then what
`/crew fire` asks. A name that cannot be leaves the field open.

### `src/ui/keys.ts` (PROTOCOL 10 Pane, The keyboard) — the keys that change with what a press draws

```ts
export type RowKind = 'seat' | 'work' | 'instruction' | 'hook' | 'rights' | 'book' | 'note' | 'latest'
export function rowKey(kind: RowKind, id: string | number, open: boolean): string          // `seat:orders`, `seat:orders:open`
export function titleKey(kind: RowKind, id: string | number): string                       // `title:seat:orders`: the name at the top of the details
export function fieldKey(seat: string, what: 'limit' | 'compactat'): string                // `field:limit:orders`: where an amount is typed
export function nameKey(seat: string): string                                               // `naming:orders`: where the name of a new submanager is typed
/** `limit:orders`, `limit:orders:2`. `turn`: how often a field was opened in the place of one; a picker that comes back is a new one. */
export function pickerKey(seat: string, what: 'model' | 'effort' | 'limit' | 'compactat' | 'ask' | 'under', turn?: number): string
export function addKey(member: string, kind: string, open: boolean): string                // `add:orders:skill`, `add:orders:skill:open`
export function pageKey(way: 'back' | 'more', member: string, page: number): string        // `more:orders:0`
/** The button that has the keyboard once a page is drawn: the pressed one, or the other one where the pages end. */
export function turnedKey(member: string, page: number, last: number, onward: boolean): string
```

### `types/index.d.ts` — the state contract

Written. Self-contained by the engine's rule (no imports): it defines `Kind` (without `say` and `answer`), `Phase`,
`SeatRow`, `WorkRow`, `MailLine`, `InstructionRow`, `HookRow`, `RightsRow`, `RefusedRow`, `GearRow`, `NoteRow`,
`BookRow`, `LatestRow`, `OpenBook`, `View`, `KeptName`, `PaneUi`
and `PluginState.crew` = `{ view: Shaped<View | null>; pane: Shaped<PaneUi>; nonce: Shaped<string>; terminal: Shaped<boolean>; turn:
Shaped<TurnNote>; gear: Shaped<GearRow[] | null>; notes: Shaped<OpenBook | null> }` (atom tags `view-17`, `pane-9`,
`nonce-1`, `terminal-1`, `turn-1`, `gear-1`, `notes-1`; before the positions in a row, the view's `books` and `latest`
and the tab `notes` `view-16` and `pane-8`; before `choices` in a row and the view's `models` and `monthUsd` `view-15`,
before the tabs `instructions` and `hooks` and the field for an amount `pane-7`; before the names that keep their line
`pane-6`; before `asks` in the manager's row `view-14`, before the view's `rights` `view-13` and before the tab
`permissions` `pane-5`; before the view's `change` `view-12`, before `core` and `coreBase` `view-11`, before `behind`
`view-10`, before the branch `view-9`, before hooks `view-8` and `pane-4`). A stored shape has a tag: a changed `View`,
`SeatRow` or `PaneUi` gets a new one, a value stored under an old tag reads as absent, and one test of the wiring pins
the tag and the fields of a view and of a row together. Under `view-17` a view has `change` (`{ text, until, now }`)
while a changed Crew waits, `broken` (one line) while the notes or the positions cannot be read, and always the 14 keys
`books`, `halted`, `hooks`, `instructions`, `latest`, `mail`, `models`, `monthUsd`, `office`, `product`, `rights`,
`rows`, `script`, `works` (`instructions` and `hooks` are there, `[]`, in an office without a harness too), and a row
(the manager's has `asks` too, `crew-dev`'s `dev`) the 40 keys `action`, `behind`, `branch`, `canOpen`, `choices`,
`commit`, `compactAt`, `contextBase`, `contextPercent`, `contextTokens`, `core`, `coreBase`, `costUsd`, `effort`,
`files`, `given`, `head`, `kind`, `last`, `lead`, `limitUsd`, `model`, `monthUsd`, `name`, `names`, `nextUsd`, `note`,
`owes`, `paused`, `pending`, `phase`, `root`, `sessionId`, `task`, `team`, `teamUsd`, `waits`, `warmMin`, `warmth`,
`work`. `SeatRow` carries what the row and the details are drawn from: `paused`, `monthUsd`, `limitUsd`,
`contextPercent`, `action`, `canOpen`, `compactAt`, and since `view-7`: `contextBase` (what the percentage is a share
of, in tokens; null when no window is known), `warmth` (`'warm' | 'cold' | ''`; `''` = no request in its present
conversation), `warmMin` (whole minutes since its model last answered, for a warm seat at rest; null for a seat that is
running, cold or without a word), `nextUsd` (the estimate of a cold seat's next prompt in US dollars; null = no price),
`task` and `last` (the two texts of its record; `''` = none, always `''` for the manager), `files` (null = git was not
asked or did not answer), `branch`, `commit` (`''` = none) and `names` (git's words of the record), and since `view-10`:
`head` (`{ branch: string; commit: string } | null`: where its folder stands at this moment, read at every look, while
the keys before it are of its last run; on a branch `commit` is `''`; on no branch `branch` is `''` and `commit` the
first 7 characters of the commit; null = not known, or no repository: a custom member, an office that lies in none); and
since `view-11`: `behind` (`{ state: 'number' | 'stale' | 'gone' | 'wait' | 'missing'; count: number | null; base:
string; target: string; local: boolean; remote: string; shallow: boolean; fetched: { at: number; daysAgo: number } |
null; failed: { at: number; daysAgo: number } | null } | null`: how far the branch its folder stands on is behind what
it is compared with, as the last look knew it. Null = nothing of this shows: the manager, a custom member, a member
without a copy or without a base, and a base of which it is not known yet what it follows. `state`: `number` = `count`
commits (0 = up to date); `stale` = the target is on a remote and was not fetched in the last 25 minutes; `gone` = the
base's branch is gone on the remote `remote`; `wait` = no number is there; `missing` = the base names no branch of the
repository. `count` is a number only with the state `number`. `target` is what it is compared with as a line names it
(`origin/main`; for a base that follows no remote the base's own name; `''` with `missing`); `local`: the target is the
local base itself; `remote`: the remote's own name, `''` for a local target. `shallow`: the repository is a shallow
clone. `fetched`: when the target was last fetched with success, by Crew or by the owner; `failed`: when Crew's last
fetch failed, if that was later; `at` in milliseconds, `daysAgo` in whole calendar days (0 = today); both null for a
local target, with `gone` and with `missing`); and since `view-12`: `core` (`{ state: 'behind' | 'current' | 'unchecked'
| 'ordered' | 'syncing' | 'unknown'; count: number | null; target: string; local: boolean; sign: '' | 'core behind' |
'core ?' | 'sync ordered' | 'syncing'; warn: boolean; line: string; offer: 'sync'
| 'no sync' | null; ask: { question: string; now: string | null; later: string; no: string } | null } | null`: the
member's core, which is its service document, against what its work is cut from (PROTOCOL 10 A sync of a member's
core). Null = no line, no sign and no button. `count` is a number only with `behind`. `sign` is what the row
ends with and `warn` whether it stands in the warning colour; `line` is the text of the line `Core` in the details; `offer` is the button the office's own pane offers, and a pane that only looks draws none whatever it
says; `ask` is there exactly where `offer` is `sync`, and its `now` is null where no run of the member can start
now) and `coreBase` (`{ base: string; target: string; behind: number; ahead: number; pull: string; line: string } |
null`: how the owner's local base lies to the branch it follows, where the two differ; `behind` is what only the
target has, `ahead` what only the local base has, `pull` the owner's folder where the local base is behind and
that folder has the branch checked out, else `''`; `line` is the whole text of the line `Base` in the details. Null =
no line: a local target, the two are level, or git has not said). The view carries these two as texts, because
the office words them and the pane decides nothing. Since `view-16`: `choices` (`{ model, effort, compactAt, limit }`, each a
`Choice` = `{ own: string; base: string }`: what the seat was given, '' for nothing, and what the default is at this moment, both as the
picker writes them: `opus`, `40%`, `$5`, `none`, `30k growth`; '' as `base`: Claude Code decides; the manager has '' for its model and its
effort); and in the view `monthUsd` (what the whole team spent in this calendar month, members that are gone included) and `models`
(`ModelName[]`, `{ word; name; listed }`: what each word for a model stands for; empty while nobody knows). Since
`view-17`: `kind` can be `submanager`; `lead` (the submanager a seat stands under; '' = the manager), `given` (`{ work,
from }[]`: its open orders and who gave each), `team` and `teamUsd` (a submanager's members, and what the module spent
this month), `dev` (`crew-dev`); and in the view `books` (`BookRow[]`: `{ book, lead, module, count, old, proposed }`;
empty while none was read) and `latest` (`LatestRow[]`: `{ book, ref, says, when, proposed }`, the newest eight).
`NoteRow` = one note as the pane draws it, `state` being `''`, `proposed`, `shared`, `doubt`, or of a decision `yours`,
`manager`, `submanager`. `OpenBook` = `{ book; all: NoteRow[]; text?: { name, when, body } }`: the open book, held apart
from the view under the key `notes`, since a member can have a few hundred notes. `InstructionRow` = `{ id: number;
whom: string; text: string }`: one instruction as the pane lists it, `whom` as a line says it (`orders, ghost (no such
seat)`), `text` whole. `HookRow` = `{ id: number; whom: string; kind: 'guard' | 'help'; when: 'before' | 'after'; tool:
string; match: string; run: string; timeoutSec: number }`: one hook as the pane lists it (hooks are numbered apart from
instructions): `match` is `''` for none, `run` the command as one line, `timeoutSec` the seconds the command may run.
`View.hooks: HookRow[]`: the hooks in force, in the order of the office's copy; empty when there is none or the copy's
hooks cannot be read. `RightsRow` = `{ name; kind: 'service' | 'custom'; may: string[]; skills: string[]; servers:
string[]; plugins: string[]; later: string[]; host: string; refused: RefusedRow[] }`: what one member may do (`may`: the
ids that are on, in the catalog's order; `later`: what works from its next start only; `host`: `GitHub`, `Azure DevOps`
or `''`). `RefusedRow` = `{ need; what; n; at }`. `View.rights: RightsRow[]`: one for each member but a submanager, the
one that changes Crew last. `GearRow` = `{ kind: 'skill' | 'mcp' | 'plugin'; name; from: 'yours' | 'plugin' | 'built-in'
| 'connector' | 'repository'; of? }`: one skill, server or plugin that can be assigned, and where it comes from (`of`: the member whose repository holds it); the key `gear` holds them apart from the view, since they can be a few hundred and change seldom; null = not read yet.
Under `pane-9`, `PaneUi` = `{ tab: 'team' | 'work' | 'mail' | 'notes' | 'permissions' | 'instructions' | 'hooks'; seat:
string; typing: '' | 'limit' | 'compactat'; amount: string; turn: number; work: string; instruction: number; hook:
number; member: string; list: '' | 'skill' | 'mcp' | 'plugin'; page: number; kept: KeptName[]; book: string; note:
string; older: number; leaf: number; picking: Record<string, string> | null; naming: boolean }`: the tab, the seat and
the work item whose details are open (`''` = none), the setting of that seat whose amount is being typed, what was typed
there and cannot be, how often such a field was opened, the instruction and the hook that are open (their ids; 0 =
none), and of the tab `Permissions` the member that is open, the list under it, its page, and the names that keep their
line; of the tab `Notes` the open book and note, the page of its notes and of its document; `picking`: the boxes under
`Members` stand open, with whom each member stood under then; `naming`: the field for a new submanager stands in the
place of `Under`. `KeptName` = `{ word: string; at: 'had' | 'refused' | 'list' | 'late' }`: a name that keeps its line
and where that stands. `View.script` is the path of a member's window script, with `{name}` where the member's name
goes. `src/core/types.ts` re-exports those shapes; import them from there.

### `hooks/register.tsx` — the wiring

Engine events in, the office (manager session) or the member side (a member's session) called, the pane drawn. Nothing
in it decides anything about mail. One module instance holds what it knows about its session in one `State` object
(role, `Sys`, office or member side, cwd, which version of Crew it is (`mine`) and how much of Crew's is open (`open`: PROTOCOL 18), whether a person sits at the session (`interactive`), the prompts it
submitted, for which conversation the role was decided, the spend meter of the turn in progress, a member's `Window`,
and for the tool `command`: the mark that the running turn of the main loop is the boss's, a count of the main
loop's turn starts, the chain of its questions and whether he said no since his last prompt; for the memory: the boss's
prompts in the running turn (`carried`), the last ones whole (`whole`), whether the last compaction put the lists back
(`putBack`), and which reading of the open book is the newest (`shelf`)); a reload starts over. The functions that take
`$` are declared at the top of the file: the engine passes `$` only to those.

- `session.start` — after `next`: keeps the cwd and `e.isInteractive`, builds the `Sys`, registers the `/crew`
  command. Then the role (PROTOCOL 1): `takeSeatEnv` answers both variables → member, hosted. Else, when this module
  already holds a role (the conversation was cleared), nothing. Else `jobOf` (kept in `State.job`), then `decide`: `lookupSeat(session id)`: `manager` →
  manager; a member's seat → member, its own session; nothing → `seatByFolder` when the session is interactive and
  its start folder is named `manager` (one `stat` of `<parent>/crew.json`; when another office beats for that folder
  (`held`) the session becomes a manager whose office looks on, else `openOffice` and the seat); else inert. A session
  that ends up with no seat and whose environment carries `CREW_RUN` for another conversation, or a background session
  with a member's kit, is `idle`: it does no work (below). A background session with no seat of its own takes the one of
  the conversation it was moved from; the folder counts for it only when it was moved.
  - Becoming the manager: `createOffice` with `nonce` = the `nonce` atom (a `uuid()` made at first use, kept in
    `$.state`), `load` = `newLoad(…)`, made once in `register`, `briefed` = the conversation has made no request yet (`$.session.turns() === 0`), `submit` =
    `$.prompt.submit` (a dropped prompt rejects; the text of each submitted prompt is put on record *before* the call,
    the last 8, so the turn it starts is told from the boss's even when the engine starts it before the call
    resolves), `fullscreen` = what the last `/crew` command was told of the layout, `ui` = redraw / `$.ui.toast` /
    `$.ui.notify` / `$.ui.log`. The office is wrapped once (`putsBack`): after every `limit` that goes through it, a
    prompt text kept at the manager's limit is looked at (below). Registers `send`, `card`, `work`, `status`, `spend`,
    `command`, `change`, `note`, `decide` (`isDeferred: false`); `HostDeps.change` where the environment names a home
    folder (`codeOf`); `HostDeps.gear` = `sessionGear` (the built-in skills of `$.session.usage({ breakdown: 'summary'
    })`, and the claude.ai connectors of the engine's own list of servers); `office.start()`; draws; and, for an
    interactive session, opens the pane without focus, not waited for (`$.ui.open`; any failure is swallowed).
  - Becoming a member: `createMember`, with the kit (`kitOf`: `takeKit` of `kitEnv`, asked once for each load); when
    `start()` answers false the session stays inert; else registers `send`, `card` and `note` (`isDeferred: false`), for
    a submanager (`isSub()`) with that one's texts and `decide` beside them. A session that is not hosted and is
    interactive is the member's **window** (`openWindow`): the beat is written and repeated every 30 s
    (`$.clock.every`), the team is read once (`member.view`), the pane is opened view only, and while the pane is placed
    (`$.ui.panes()`) the team is read again every 3 s; the status line is `waitingLine`. Each look hands `member.view`
    the session's own context (`$.session.usage()`; a reading that fails is `{ tokens: 0, window: 0 }`, so the warmth
    still reaches the row) and `busy`: a turn of the main loop is in progress.
  - A start that throws (`startBroke`): `/crew` answers `the crew did not start · <reason> · <way out>`; when the code that
    threw is a version on trial, the one before is switched on and the engine is called (PROTOCOL 18).
- One outermost `tool.call` hook, `prompt.compose` and `command.run` wait for a `session.start` under way (`started`, 5
  s at most), but for a call the mod makes itself, which may be part of that start. A tool call, Crew's own tools among
  them, that finds the start still under way after that, and no seat known yet, is denied (`STARTING`); a minute after
  the start began (`START_MOST_MS`) it goes on instead, since a start that hangs must not hold the session. In a run the
  office started it does not (`st.hosted`, set before anything slow), and where the start ended without the seat every
  call is denied (`NOT_STARTED`). `ensureRole` waits for the start too: a prompt or a turn beside it would decide the
  role a second time and forget what he typed before. A call that another plugin makes during a start goes on.
- The atom `turn` (`TurnNote`) is written at `prompt.submit`, `turn.start` (`withTurn`: who started the turn, whether it
  is his), at a turn's end, and around the office's `submit` (`withMail`, before the prompt is handed to the engine). A
  load in the middle of a turn takes `HostDeps.busy`, `st.his` and `st.mail` from it; whether a turn runs says the
  engine (`inTurn`, `$.session.info()`), and the note where the engine cannot. A turn the note does not know counts as
  the office's. A prompt is marked with a wish (`withOrdered`) when the order that holds it went out, and by nothing
  else; one that another hook stopped is taken off the record (`withoutTyped`). The hook at `prompt.submit` runs
  `ensureRole` first: after a `/resume` the prompt that brings the office is on record too. `cost` is what a member's
  session had cost when its turn began: `meterOn` holds the rest of the turn to the seat's limit from there.
- `session.state`, `turn.complete` — the end of a turn that this load did not see begin (`midTurn`) is taken from
  whichever comes first, or from `$.session.info()`, asked every 2 s; an answer that says nothing of a turn ends it too.
- `session.end` — reason `clear`: the office goes on and the seat follows the next id; a member's own session keeps
  its seat the same way. Any other reason: `leave` — the office is stopped, a window's timers end and its beat says
  closed, the role is dropped (a hosted run keeps its role). The hook waits for what is then under way (`st.closing`):
  the closing beat, the line of the last turn, and the write by which the office gives its folder up, that one for
  1000 ms at most (the engine gives all hooks of a session's end 1.5 s together). The process may go on with another conversation (`/resume` raises no `session.start`), so `ensureRole`
  runs before anything acts on the role (a tool call, a prompt, a turn start, a command): when the session id is not
  the one the role was decided for, then after a `/clear` the role stays (a member's side `adopt`s the new id, and a
  window writes its beat with it at once), else the role is left and decided again for this id.
- `classic.SessionStart` — `next` first, and its answer is handed back whatever happens here. The source `compact` while no
  `session.compact` is under way (`st.compacts` is 0) is a summary of a part, made from the menu of `/rewind`: `giveAgain`,
  as for a rewind; inside of a compaction it says nothing new. The source
  `clear` (`afterClear`; PROTOCOL 1 Lifecycle): the manager's session puts the nonce back into the `nonce` atom and
  pushes the view again although it did not change (`st.drawn`); a member's window has `member.cleared(e.session_id)`
  write the registry's row, and draws its team again. For the manager `office.began(id)` is called too. The role itself
  follows where it always did (`ensureRole`).
- `tool.call` on `mcp__crew__send`, `card`, `work`, `status`, `spend` — answered by the office or the member side as
  `{ result }`. Only the arguments a crew tool may carry are passed on (`TOOL_KEYS`, `command` among them). A send that a subagent of a
  member made (`e.agentId`) takes the member's `ending()` mark with it: the main loop's turn is not ended over it.
  A `send` and a `work` that pass `hisTurn` hand on the prompts of the turn (`State.carried`).
- `tool.call` on `mcp__crew__note` and `mcp__crew__decide` (PROTOCOL 22) — `noteCall`. The manager: `typed` is the last
  three prompts of the atom `turn`, whole where this load saw them, only in a turn that passes `hisTurn`; else none. A
  member: `member.words()`. `agent` is true for a subagent's call and for one another plugin raised.
- `tool.call` on `mcp__crew__command` (PROTOCOL 10 Commands through the manager) — registered after the guard, so it
  is the inner hook: the guard and the boss's hooks judge the call first (PROTOCOL 16) and pass it on. The manager's alone; it never
  throws (an error before or after the command ran is `crew command failed: <reason>`). In this order, the first that
  fails answering and nothing run or asked: the session holds the manager's seat (`Only the manager runs crew
  commands.`); the call is the main loop's and the model's own, no `e.agentId` and `next.origin.plugin === 'engine'`
  (`NOT RUN: only the manager's own turn runs a crew command.`); `runtime.managerBusy` (`NOT RUN: no turn of the
  boss's is running.`); `runtime.turnOrigin !== 'office'` (`NOT RUN: a turn that team mail started runs no crew
  command. …`); the mark that the turn is the boss's (`NOT RUN: this turn was not started by a prompt of the
  boss's.`). Then `readCommand` of `src/core/commands.ts`: `forms` and `refused` are the answer. The group `now` runs
  at once. The groups `ask` and `always`: refused with `NOT RUN: the boss said no to a crew command. Wait for their next prompt.` when
  he said no since his last prompt; else it waits for the question before it in the chain (and its command, when
  that one ran), or for the turn's end; then, in this order, a turn that is no longer the one of the call answers
  `NOT RUN: the turn that asked has ended.`, a no said meanwhile the no's text; a command that `asksFirst` lets through
  with `crew.manager.ask` as it is now runs; and `st.interactive` not true
  `NOT RUN: the boss could not be asked (this session has no terminal). …`; else `$.ui.ask` with the question the
  command has when it is typed (`office.fire` for `fire`, `office.dropNote` for `drop`, `deleteAsk` for `clear` and
  `uninstruct`, undefined for a name this session knows nothing of), or with
  `commandAsk(shown, <the lines under it>)`. For `set` those are `office.setFacts`, for `allow` `office.allowFacts`, for
  `submanager`, `move`, `hand` and `hire` `office.placeFacts`; where one of the last two answers an error, that is the
  result and nothing is asked, and a turn that ended meanwhile is answered as ended. A yes to it runs
  `office.allowAsked` with what stood in the question, not the words again. `Run` runs the command only while the count
  of turn starts is the one of the call and the mark still holds (else `NOT RUN: the turn that asked has ended.`);
  `Cancel` and a rejection that `dismissed` reads answer `NOT RUN: the boss said no.`; a text of his own `NOT RUN: the
  boss answered: …`; any other rejection `NOT RUN: the boss could not be asked (<askFailure>). …`. `Cancel` and every
  rejection set the no. The command runs through the same function as the typed `/crew` (below), and its answer is the
  tool's result; every command that ran, but for those `silentRun` names, writes `ranLine` with `$.ui.log`. It leaves
  the layout the last typed command was told as it is.
- `hisTurn(st, agentId, raisedBy)` — the five conditions above as one function: `{ office }`, or `{ not }` with the
  first that fails (`NotHis`; the words are `COMMAND_REFUSALS` and `CHANGE_REFUSALS` of `src/core/commands.ts`). The
  tools `command` and `change` ask it, and `send`, which hands the answer to `office.send` as `his`.
- `tool.call` on `mcp__crew__change` (PROTOCOL 17) — `hisTurn`, then `office.change(input, typedOf(<atom turn>))`: the
  last three prompts he typed, 1,000 characters of each, kept in `$.state` at `prompt.submit` and emptied when the
  manager's role is left. On `mcp__crew__release` — `member.release(input, e.agentId !== undefined)`; the
  member side whose `isDev()` is true gets `release` in place of `card`.
- `tool.call` on every tool — the guard (PROTOCOL 9). A question the mod raised itself (`ownAsk(tool, next.origin)`)
  passes first. An inert session and Crew's own tools (`ownTool`: by their whole names) pass. A tool that only
  begins `mcp__crew__` and is none of them is judged for a member (its server has to be assigned) and not for the
  manager, and goes on to the boss's hooks. Member: `member.guard(tool, args, cwd now)`; in a window a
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
  (`ran.deny`, or an error of a call that never came to run: `beneathStopped`, by `tool.run` below) is answered as it
  is, and nothing runs after it; `hooks.after(call, ran.isError === true)`; with no
  note the very object `next` answered goes back, else `{ ...ran, context: [...(ran.context ?? []), ...notes] }`.
  A subagent's call passes the same hook (`e.agentId`), so the boss's hooks hold for it. The hook's `.catch` is the
  last resort: `whenBroken(next.called, member, hooks.guarded(tool))` → the result stands or the call goes on (`on`),
  `{ deny: CLOSED }` (`guard`: a member before the tool ran) or `{ deny: HOOKS_CLOSED }` (`hooks`: a tool the boss has
  a guard on). Nothing here changes a system prompt, a tool definition or a launch flag. Not run: a note as
  `context` read by a real model; a real subagent's call passing a hook of the boss's.
- `tool.run` — in a session with hooks of the boss's: notes the id of each call that runs. The engine raises it for no
  other, which is how `beneathStopped` tells a call that was refused beneath from a tool that failed.
- `mcp.connect`, `plugin.register`, `prompt.attachment` (PROTOCOL 19 How each kind is held) — what a member's session
  loads, asked of `src/member/kit.ts` and before a role is decided. In a session that names neither a kit nor a seat
  each hands on what `next` answers. Each has a `.catch` that holds back: a hook that throws would let everything
  pass.
- `tool.check` (PROTOCOL 19 The guard, at two places) — for `Bash`, `PowerShell` and `Monitor` the start is waited for
  and the line judged here too, since a command line inside a skill's file raises no `tool.call`: by the guard in a
  member's session, and in any session by the boss's `before` hooks, unless they judged this very call already. A refusal
  is a `deny`. Then `next(e)`: in a member's session only a plain `ask`, with no `rule`, `hook`, `plugin`, `setting` or
  `ceiling` in the verdict, is turned into `allow`, and only where `member.granted` says that the boss gave the member
  exactly this. Its `.catch` denies a shell line in a member's session, and one the boss has a guard on.
- `session.receive` — a member's session, hosted or not, consumes a message whose origin is a peer.
- `prompt.compose` — appended after what `next` answers, scope `session`. Member: `crew:rules` (the same bytes for
  every member) and `crew:you` (its identity). Manager: `crew:manager` = `managerRules(crew, office)`, on every
  request. (The engine sends a section only to a conversation that had it at its first request; for the others the
  rules ride as context, below.)
- `prompt.section` `memory` — no session with a seat gets one (`{ text: null }`), a run, a window and the manager's
  terminal alike: a member's guard refuses that folder, a run and a window then send the same system prompt, and what
  the crew has to remember stands in its notes. `prompt.context` takes the files of the kind `memory` out of what comes
  with the first message, the other half of it; the `CLAUDE.md` files stay.
- `session.compact` — `next` first. Then, but for `precompute`, a subagent's conversation and one that was skipped,
  `office.compacted(later)` or `member.compacted(later)`: its text is one more message of the user's behind the summary (PROTOCOL
  22). `later` where a person sits and the trigger is not `auto`: nothing is put back, and the next prompt brings it. An error is logged: the lists then come with the next prompt. `st.compacts` counts
  those under way, of whatever kind: see `classic.SessionStart`.
- `session.load` — with `messages` (a `/rewind`: the rows that stay, under the same id) `giveAgain`: `office.rewound(id)` or
  `member.rewound()`, then `next`. Without them (`/resume`, `/clear`) nothing: that is a conversation with another id.
- `prompt.submit` — a prompt the office handed over (origin `plugin`, this plugin's name) gets the blocks of
  `office.mailContext(fresh)` as `context`. Else typed prompts only (origin `composer`, `sdk` or `bridge`, no
  command). A member's own session whose seat the office is using (`member.busyElsewhere()`): dropped with `This seat
  is running in the office; wait until it is idle.` Manager: first `office.limitDrop()` — at its limit the prompt is
  dropped with that line and `shelve` runs: 150 ms later, when the prompt box holds exactly the dropped text (the
  engine puts it back), the box is emptied and the text kept (`State.shelved`); `unshelve`, after a limit was set and
  the manager is no longer at its limit, puts it back into the empty box. Any other prompt gets the blocks of
  `office.bossContext(fresh)` (the boss's instructions for the manager among them, PROTOCOL 15) appended to its
  `context`, then `entered()` or `dropped()` by what became of it, with no block too: there can be something to book
  where there was nothing to say. A member's own window (no office, a `Window`, not
  hosted), after the busy check: `member.instructed()`; when it answers, its `text` is appended to the prompt's
  `context` as one block and `entered()` is called unless the prompt was dropped; when it answers nothing, the
  prompt passes as typed. Then `member.arriving()` (PROTOCOL 14): its `text`, unless `''`, is a second block behind
  the instructions' own, and its `entered()` is called unless the prompt was dropped, for an empty text too. Then
  `member.noted()` (PROTOCOL 22): its `texts` are blocks of their own, with the same rule. With nothing to say in any of
  the three the prompt's `context` is not touched. `member.spoken(text)` is called before the prompt enters, since its
  turn may have begun by then, and taken back when it does not. A member's session with no window (started by hand with
  `-p`) attaches nothing: it has no turn line to say what it delivered. In the window of `crew-dev` a typed prompt first
  waits for `member.typed()`, whose text is one more block (PROTOCOL 17). Not run: an instruction as context beside a
  prompt in a real window. `fresh` = `$.session.turns() === 0`. A prompt that entered is noted in `State.typed` (its
  text and the time), and `join` looks for it among the rows the engine stored. A prompt that starts with `@<seat>` is a
  prompt like any other.
- `turn.start` (main loop) — `ensureRole`. Manager: `office.turnStart('office', reading)` when the turn's text holds
  a prompt the office submitted (the engine puts its own words around a plugin's prompt, so the first 200 chars are
  looked for inside the text), else `'boss'`; one debug line says which (`turn: office` / `turn: boss`). For the
  tool `command`: the count of turn starts goes up, the mark that the turn is the boss's is taken off, then set when
  the turn is not the office's hand-over and a note of `State.typed` from the last five minutes (`JOIN_WINDOW_MS`),
  not empty, is the turn's text (`plain` of both equal), and the no is cleared; `State.carried` is that prompt. A
  member's window: `member.begins(text)`. `reading` is
  `readingOf($)`: a promise of `$.session.id()` and `$.session.usage()` as a `Reading`, never rejected (`usd: null`
  when the engine names no cost). Then `meter`: for a seat that has a limit, the session's cost now and what the seat
  has left (`office.left(usd)`, or `member.left()`) are kept in `State.meter` for the steps that follow; a seat with no
  limit keeps nothing and asks the engine nothing. In a member's window the cost at the turn's start is kept for the
  turn's line.
- `turn.step` (every loop, a subagent's too) — an async generator that may answer the step itself, with `yield { kind:
  'text', index: 0, text }`, `yield { kind: 'stop', stopReason: 'end_turn', usage: null }` and a returned step that
  holds no tool use; `next` is then not called and no model request is made. In this order: an `idle` session →
  its line (`NESTED_SESSION`, `COPY_SESSION`); a hosted member's main loop whose `member.ending()` says the last report was sent and whose step
  before asked for exactly one tool call (`State.alone`, taken from each step's `toolUses`) → `CLOSING_WORD`
  (`done`); `spentOut` →
  `LIMIT_CUT` (and, for the manager's main loop, `State.cut`). `spentOut`: with a meter, read the cost
  (`$.session.usage()`); when the turn has spent what was left (less `DUST`), ask what is left once more (`leftNow`:
  the books as they are now) and cut only when that is nothing; a missing cost cuts nothing and is said once
  (`member.costless()`; the manager's office says it from its readings).
- `turn.complete` (main loop) — manager: the mark that the turn is the boss's is taken off and the chain of the
  tool's questions dropped; `office.turnEnd(readingOf($, e.usage), State.cut)`, then `compactAfter`:
  when `crew.manager.compactAt` is set and the reading's percentage is at or above it, the manager's conversation is
  compacted (`compactSoon`, quietly given up when the next turn has begun). A member's window: `turnLine` hands
  `member.turn(…)` the turn's cost (the session's cost now less the cost at its start), the total, the usage, whether
  a call may have changed files, and the answer; the lines are written one after the other; `member.ends()` ends the
  talk.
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
  there), both seen within five minutes, the row stored at the earliest `SAME_MOMENT_MS` (2 s) before the prompt,
  are taken off their lists, with every other typed prompt the row holds; when a turn the office started is
  running, `office.turnStart('boss')` (debug line `turn: boss, joined`). A pair found while any turn runs sets the
  mark that the turn is the boss's, and clears the no of the tool `command` when the prompt was typed at or after
  that no (`State.saidNoAt`). A typed prompt replaces an earlier note of the same text. In a member's window such a row
  goes to `member.joined`. `turn.start` takes a typed prompt off the list when the turn's own text holds it: it had a
  turn of its own.
- `session.append`, door `prompt` — in a hosted member, a row of origin `task-notification` that is stored before the
  process has run any tool (`State.worked`, set by the first `tool.call`) gets its text replaced by one plain line
  (PROTOCOL 7). It is the engine's news about a background task of an earlier run; it does not pass `prompt.submit`,
  and a prompt row cannot be stored empty.
- `command.run` for `crew` — the boss's commands. A command runs only when `typedByPerson(e.origin?.kind)`: its
  origin is `composer`, `bridge`, `sdk` or `slack-ping`, or there is none. Every other origin answers `crew commands
  are typed by the boss` (also as a transcript line) and runs nothing. The `switch` below is one function of the
  argument text that this hook and the tool `command` both call, so a command answers alike either way. Typed, every
  answer is written with `$.ui.log`, line by line, and returned
  as `{ text }`: the returned text lands in a transcript row that is emptied (above), and an emptied row draws
  nothing. The layout the command was told (`e.presentation.isFullscreen`) is kept for the window scripts. An `idle`
  session answers its line to every word. A member's session: in its window, no word opens the pane (asked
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
  placed); `status`; `hire`, `fire` (below), `bring`, `set`, `fetch` (`office.fetch(<the word after it>)`: none, `on` or `off`),
  `submanager`, `move`, `hand`, `notes`, `sheet`, `share`, `refuse` (each read by its reader of `src/core/commands.ts`,
  whose usage line is the answer to anything else),
  `sync` (`office.coreSync(<the name>, <every word behind the name>)`: no word, `later`, `done` or `off`; the usage
  line for anything else is the office's to say, and nothing is asked first),
  `pause`, `resume`, `run`, `stop` (`office.halt`), `talk`
  (`office.open`), `compact` (`compactAsked` for `manager`, else `office.compact`), `clear`, `budget`, `close`,
  `limit`, `spend`, `instruct` (`office.instruct(<the first word after it>, <the rest of the line as typed>)`: the
  first word is whom whatever it reads, so nothing after `instruct` is a command of its own), `instructions`,
  `uninstruct` (`office.uninstruct(<the word>)`), `permissions` (`office.permissions(<the name, or ''>)`), `catalog`
  (`office.catalog(<the word, or ''>)`), `allow` and `deny` (`office.allow` and `office.deny` with every word behind,
  a name in quotes whole), `hook` (`office.hook(<everything after the word, as typed>)`: the
  command keeps its quotes and its spaces), `hooks`, `unhook` (`office.unhook(<the word>)`) → the office's action,
  whose answer is written; anything else → the list of commands (`HELP`).
  What deletes something asks first (`sure`: `$.ui.ask`; a closed dialog is a no, one that cannot be shown a no with the
  reason): `clear` with `clearAsk` and `uninstruct` with `dropQuestion`, both from `deleteAsk`, which the tool `command` asks too; `unhook`
  with `dropQuestion` (`dropAsk` with the entry's own words; the boss's
  file is read for it), `drop` with that of `office.dropNote`, `close` with that of `office.closeAsk` where there is
  one, and `fire` with the question of `office.fire`, whose `go` runs after the yes, or at once where there is no
  question. `delete` (`deleteTyped`, from any session) → `lookAtCrew`, the question, `lookAtCrew` again, `deleteCrew`;
  of a crew that is only half there `halfQuestion`, then `resumeDelete`. In the manager's own terminal the crew's name
  means its own folder. Such work may take minutes: `soon` waits 6 s for it, then answers `<name>: not done yet · a line
  says how it ended`, and the answer is a line of its own when it comes. It runs in the loop `State.loop`, which
  `session.start` begins. In a session without a seat no line is written beside the answer: there the command's own row
  draws.
- `ui.render` for the pane `crew` — reads the atoms `view` and `pane`, `gear` while a list of the tab `Permissions`
  is open, and `notes` while a book of the tab `Notes` is (`readBook` fills it, `followBook` reads it again when the
  view's rows of the books changed), and calls `drawPane` with actions that change the pane atom
  (tab, what is open, the field for an amount; a press that opens or closes something hands the keyboard on with `$.ui.focus`, by the key that only the next drawing has; the next press of that kind waits for it, 500 ms at most; `typed` holds the text to `amountRefusal` before it
  goes to `office.limit` or `office.set`, and says a refusal as a toast) or call the office
  and toast its answer (`drop` → `office.uninstruct(String(id))`, `dropHook` → `office.unhook(String(id))`; both ask
  first, with `dropQuestion`). The presses about notes and positions are `notesActs` and `placeActs`; `close` asks where
  `office.closeAsk` has a question. The presses of the tab `Permissions` are `rightsActs` of `src/ui/rights.ts`; they
  ask nothing, and their answer is told as that of `sync`. `compact` and `clear` first ask (`confirmed`: `$.ui.ask` with
  `compactAsk` / `clearAsk`; the labels in the order of `askLabels`, only `yes` goes on; a closed dialog (`dismissed`)
  says nothing, any other rejection is a toast `<seat>: not compacted: <askFailure>` / `<seat>: not cleared: …`). `sync`
  asks the question of the row as the pane drew it (`asked`: `$.ui.ask` with `SeatRow.core.ask.question` and
  `syncLabels`; a row without a question asks nothing), and orders what `syncPicked` says: `now` →
  `office.coreSync(seat, [])`, `later` → `office.coreSync(seat, ['later'])`, anything else and a closed dialog nothing;
  a question that could not be put is a toast `<seat>: not synced: <askFailure>`. `noSync` → `office.coreSync(seat,
  ['off'])`, with no question. What the office answers to either is a toast, and a transcript line too where the text
  names a command he can type (it holds `/crew `). `confirmed` is `asked` with two labels. `open` toasts the answer and,
  when the answer is the script's path, also logs it (a toast clips). `viewOnly` is passed for every session that runs
  no office and for one whose view is halted with `OFFICE_ELSEWHERE`.
- The keyboard of the pane (`State.keyboard`, `src/ui/ring.ts`) — the hook on `ui.focus` notes the button the boss goes to (`standOn`),
  `toButton` does the same for a move of Crew's own. `ui.render` hands the keys of each drawing to `follow`; where they are not
  those of the drawing before, `keepKeyboard` puts the keyboard back on its button, 10, 50 and 250 ms after the last such
  drawing, unless it is on its way by somebody else. `keepKeyboard` begins with the session and only waits in between: what a
  render hook starts itself ends with `superseded` when the next drawing comes. While the pane does not have the keyboard
  (`isFocused`) nothing is moved.
- Drawing: whenever the office says something changed, its view is written to the `view` atom when it differs from
  the last one written, and `statusLine(view)` goes to `$.ui.status`. A member's window writes the view it read
  itself to the same atom.
