# Crew

Run a product as a team of Claude Code sessions. You talk to one session, the **manager**. Every service repo has its
own session, the **member** that owns it. Members are woken only when they have mail, do the work in their own copy of
the repo, talk to each other directly, and go back to costing nothing. When you know which service a bug is in, you
open that member's own window and talk to it there, without the manager.

Crew is a Claude Code mod: a plugin whose code runs inside Claude Code and draws its own pane.

**Status.** Crew was built and run with real sessions on macOS, with Claude Code 2.1.321 to 2.1.323. One step there
ran through a stand-in: where Crew opens a new terminal window by itself (after `/crew init` and `/crew talk`), the
scripts it starts were run for real, the window was not. It is written to work on Windows and Linux too, but **it was
never run on either**: the section "On Windows" says what that means for you. The part of Claude Code it builds on
(plugins with a hooks module) is early access and may change between releases.

Words used on this page: the **office** is the mod's own code inside the manager's terminal. It routes mail, wakes
members and keeps the books, and it never calls a model. A **seat** is a place on the team: the manager's, or one
member's. The **boss** is you. **Mail** is what seats send each other through the office: the manager's **order** to
a member, the member's **report** back, a question and its reply between members. A **work item** (`W-1`, `W-2`, …)
is one thing you asked the manager for: every order, branch and cost of that request carries its id, and it has a
**budget** of messages. A **card** is a member's short note for the others: what its service provides and consumes.

```
                you (the boss)
                 │  chat and /crew …                      │  your own prompts
                 ▼                                        ▼
        ┌──────────────────┐  one terminal        ┌────────────────────┐  one more terminal,
        │ manager (model)  │  plans, orders,      │ a member's window  │  only while you want it
        ├──────────────────┤  reads reports       │ (/crew talk orders)│  (its mail waits meanwhile)
        │ the office (mod) │  mail, wakes, books  └────────────────────┘
        └───────┬──────────┘  0 model tokens
      wakes one │ `claude -p --resume <id>` per batch of mail; nothing runs in between
       ┌────────┼────────────┐
       ▼        ▼            ▼
   ┌────────┐ ┌────────┐ ┌──────────┐
   │ orders │◄►│payments│ │ backlog* │   each: one conversation for good, its own copy of the repo (or a desk*),
   └────────┘ └────────┘ └──────────┘   its own notes; they write to each other, the manager's model never reads that
```

\* A member hired with `--custom` has no repo: its desk is a plain folder for its notes.

The examples on this page use Windows paths. On macOS and Linux everything is the same with `/` paths; the launcher
file is then `open-<product>.command` (macOS) or `open-<product>.sh` (Linux) instead of `.cmd`.

## Install

You need Claude Code 2.1.321 or newer (older versions were not tried) and Git 2.31 or newer (on Windows: Git for
Windows, on `PATH`).

**From GitHub.** At the prompt of a Claude Code session in a terminal:

```
/plugin install crew --marketplace batucodein/claude-crew
```

Claude Code asks `Add marketplace?` (press `y`), then shows the plugin and where to install it: take `Install for
you (user scope)`, and `/crew` is in every session. From a shell the same line with `claude` in front asks nothing:
`claude plugin install crew --marketplace batucodein/claude-crew` adds the marketplace and installs at the user
scope. A session that is not on a team is left alone: a few environment reads and one store read at its start, and
the one command.

**From a folder**, for one session, without installing anything. Most of Crew's real runs were made this way:

```
git clone https://github.com/batucodein/claude-crew.git C:\Users\you\claude-crew
claude --plugin-dir C:\Users\you\claude-crew
```

## Make the office

Type this in any session that has the mod loaded:

```
/crew init shop
```

It makes the office folder (`C:\Users\you\crew\shop`; give another one with `/crew init shop D:\crew\shop`) and
answers with the folder and a file:

```
shop: office made at C:\Users\you\crew\shop · its terminal: C:\Users\you\crew\shop\open-shop.cmd
```

`open-shop.cmd` is the **launcher**. Crew starts it in a new terminal window at once: that new window is the manager's
terminal, and you work there from now on. The session you typed `/crew init` in stays what it was; close it. The first
time, Claude Code asks in the new window whether you trust the folder (the first option is `No, exit`; take `Yes, I
trust this folder`).

You can also make the manager's terminal yourself, which is how this step was run so far: make the folder
`C:\crew\shop\manager`, start `claude` in it with the mod loaded, and type `/crew init shop C:\crew\shop` there. The
answer is `shop: office at C:\crew\shop`, no window is opened, and that session is the manager's.

What is on disk once the team has worked:

```
C:\Users\you\crew\shop\              the office
├─ open-shop.cmd                     the launcher: double click = the manager's terminal
├─ crew.json                         the team file (settings are yours to edit; members come and go by command)
├─ crew.bak.json                     the office's own copy of the team file
├─ ARCHITECTURE.md  cards\  work\    what the manager and the members write: the map, one card per member, the work items
├─ .crew\                            the office's books: spend\2026-11.jsonl, open\orders.cmd, …
├─ manager\                          the manager's terminal starts here
└─ members\
   └─ orders\                        one folder per member
      ├─ SERVICE.md                  the member's own notes about its service
      └─ repo\                       the member's copy of your repo (a git worktree, see "Hire")
```

### After a restart

Double click `open-shop.cmd`. It enters `manager\` and continues the manager's conversation; the team is back with no
command. The file holds this (the office writes in the `claude` it found, the conversation's id and, when the mod is
loaded from a folder, that folder; an installed mod needs no `--plugin-dir`):

```
@echo off
chcp 65001 >nul
cd /d "%~dp0manager" || (echo Crew: no manager folder beside this file & pause & exit /b 1)
(
call "C:\Users\you\.local\bin\claude.exe" --resume <id> --plugin-dir "C:\Users\you\claude-crew"
if errorlevel 1 call "C:\Users\you\.local\bin\claude.exe" --session-id <id> --plugin-dir "C:\Users\you\claude-crew"
if errorlevel 1 pause
exit /b
)
```

The `claude` it found is the first of these that answers `--version`: `claudePath` in `crew.json`,
`.local\bin\claude.exe` in your home folder, `claude.exe` on `PATH`, `claude` on `PATH`.

By hand it is the same thing: open a terminal in `C:\Users\you\crew\shop\manager` and run
`claude --continue --plugin-dir C:\Users\you\claude-crew` (without `--plugin-dir` when the mod is installed). If you
forgot where an office lies, `/crew open` with no name lists them (`crews: shop (C:\Users\you\crew\shop)`), and
`/crew open shop` typed anywhere starts its launcher (`shop: already open` while its terminal runs).

Closing the manager's terminal stops the team. Nothing runs behind your back.

## Hire

In the manager's terminal, one hire per service. Type full paths: a relative path is read from `manager\`.

```
/crew hire C:\code\shop-orders orders
/crew hire C:\code\shop\services\payments
/crew hire --custom backlog Keep the product backlog in Linear in order and answer what is planned
```

A member is named after the last part of its path (`payments`); a word after the path names it yourself (`orders`
instead of `shop-orders`). The answer names the member, its model and what its copy lacks:

```
hired orders · sonnet·medium · not in its copy: .env
```

**A member works unattended.** Its runs ask you nothing: they work in Claude Code's `auto` permission mode with
nobody at the prompt, and whatever would still ask is refused at once. Read "Rules it enforces" before the first hire.

**What a worktree is.** A git worktree is a second folder of files that belongs to the same repository as your own
folder: the two share one history and one set of branches, and each has its own checked-out files. Git makes it in one
command and it is not a clone.

**What that means for you:**

- Your own folder is never touched. The member works in `members\orders\repo`.
- Every commit a member makes is in your repo at once, on a branch of its own. You see it with `git branch` in your
  folder; there is nothing to fetch or copy.
- The branches: `crew/orders/_home` (where the copy is parked), `crew/orders/W-3` (one per work item, cut from the
  branch your folder had checked out at the hire), `crew/orders/direct` (what you ask the member yourself in its
  window).
- Merging stays yours: `git merge crew/orders/W-3` in your own folder is the whole hand-over. Members cannot push,
  unless you allow one (`/crew set orders push=on`).
- Work items you have not merged do not see each other. In a real run a second work item was cut from `main` while
  the first was not merged, and the manager reported that the two branches will conflict. Merge a finished work item
  before you order the next change to the same code.
- A path inside a bigger repo (`services\payments` above) gets a worktree of the whole repo, because a worktree cannot
  be less. The member may change only its own path; a colleague's path in the same repo is refused for it.
- The repo needs one commit (`<folder> has no commit yet: commit once, then hire.`). A worktree holds committed files
  only, so a hire also says how many files you have changed and not committed (`· 2 changed files`).
- Each copy is a full checkout and needs its own dependency install (`npm install` and the like).

A new member reads its copy, writes `SERVICE.md` and a short card (what it provides and consumes). When all are in,
the manager writes `ARCHITECTURE.md` from the cards. A custom member (`--custom`) has no repo: its desk is
`members\backlog` and its job is the text you typed.

### Bring files git does not track

A worktree has no `.env` and no other file that git does not track. None is copied by default; you bring the ones you
want:

```
/crew bring orders            →  orders · not in its copy: .env, .env.test
/crew bring orders .env       →  orders: brought .env
```

The file is copied, never linked, and its name is kept in `crew.json`, so a copy that has to be made again gets it
again.

## Work

Ask the manager in plain words: *"Add discount codes to checkout."* It finds the affected services, writes a plan and
a contract, and sends each member an order. They build on their branches, ask each other what they need, and report.

## The pane

`/crew` opens the pane. In Claude Code's fullscreen layout (`"tui": "fullscreen"` in your settings; the layout Crew
was built and run in) it docks at the right of the chat from 110 columns; below that it sits above the prompt. It
opens by itself when the manager's terminal starts and is at least 144 columns wide (110 once you have opened it
yourself and not closed it since).

Drawn by hand from the code at about 90 columns, not a capture:

```
team  work  mail
◌ manager  idle                                                             $0.27   9%
◌ catalog  idle                                              sonnet·medium  $0.06  12%
  model: sonnet ▾  effort: medium ▾  compact at: default ▾  limit: $5 ▾
  [ open ] [ pause ] [ stop ] [ compact ] [ clear ]
  C:\Users\you\crew\shop\members\catalog\repo
  C:\Users\you\crew\shop\.crew\open\catalog.cmd
» orders   elsewhere window open                             sonnet·medium  $0.11  31%
! payments needs you limit reached ($5.00)                   sonnet·medium  $5.02  44%
hire: path
```

**A row** is one seat: its mark and state, a note, then its model and effort, what waits for it (`2 pending`), what it
spent this calendar month and how full its context is. The marks: `●` working, `○` queued, `~` waiting on a colleague,
`◌` idle, `!` needs you, `‖` paused, `»` elsewhere (its own window is open), `×` retrying.

**The percentage** is the member's context against the point where Claude Code itself would compact it in the middle
of a run (200,000 tokens by default), so 100% is the line you do not want to reach. The manager's is against its
model's window.

**An open row** (Enter on a row) has two lines of controls, then what the seat owes and waits on, its folder and the
path of its window script:

| Control | What it does |
|---|---|
| `model:` `effort:` | Picked from a list; holds from the member's next wake |
| `compact at:` | `default`, `20%`, `40%`, `60%`, `80%`: compact between two jobs once the context is that full |
| `limit:` | `default`, `none`, `$1`, `$2`, `$5`, `$10`, `$20`, `$50`, `$100`: the spend limit for the month |
| `[ open ]` | Opens the member's own window (shown while the member is not working, not at its limit, and has no window) |
| `[ pause ]` | One button whose word follows the state: `pause` for a free member, `resume` for a paused one, `retry` for one that failed. At its limit a member has no such button: the `limit:` picker is the way out |
| `[ stop ]` | Ends its run and pauses it |
| `[ compact ]` | Asks first: `Compact catalog? Its chat history is replaced by a summary.` (`Compact` / `Cancel`) |
| `[ clear ]` | Asks first: `Clear catalog? It forgets its chat history. Its notes, its card and its open orders stay.` (`Clear` / `Cancel`) |

The manager's open row has `compact at:`, `limit:` and `[ compact ]`. These two buttons ask first; the typed commands
`/crew compact` and `/crew clear` do not ask, because typing the name is the confirmation.

**Keys.** `/crew` gives the pane the keyboard, and so does Tab (while the prompt shows a suggestion, Tab takes the
suggestion instead). The arrow keys move between rows, Enter opens a row, Tab then steps through its controls in the
order they are drawn, and Esc goes back to the prompt. The `work` tab lists the work items (`+20` raises a message
budget, `close` closes one); the `mail` tab lists the mail, newest first. The line `hire: path` at the bottom hires.

## Talk to one member in its own window

When you know which service a bug is in, skip the manager: no order, no report and no manager turn are paid for.

```
/crew talk orders             →  orders: opening its window
```

or press `[ open ]` on its row. A new terminal window opens with that member's conversation and its whole history.
The team pane is there too, view only: it opens by itself in a window of 144 columns or more, and `/crew` opens it in
a narrower one. Type there as in any Claude Code session. What the member changes for you goes on the branch
`crew/orders/direct`, unless it belongs to an order the member has open. The first time, Claude Code asks whether you
trust the member's folder.

While the window is open:

| | |
|---|---|
| The manager's pane | Keeps showing the whole team. The member's row reads `» orders elsewhere window open`, or `2 waiting` once mail waits for it |
| The member's mail | Waits. The office never runs a member whose window is open (one writer per conversation). The window's status line then reads `crew: 2 waiting · close to deliver` |
| A colleague's question to it | Is answered in its name after 15 minutes: `orders is open in another terminal; decide without it and state the assumption` |
| In the window | `/crew` opens the pane, `/crew status` prints the team, every other `/crew` command answers `the team is run from the manager's terminal` |
| Its cost | Is booked to the member, as a `window` line in the spend log; its limit holds there too |

Close the window when you are done (leave Claude Code as usual). The seat is free again, and waiting mail is
delivered. A window that dies without saying so is forgotten after 90 seconds.

**The note the manager gets.** When a turn you had with a member changed something, the office writes the manager one
note, with no model call:

```
orders worked with the boss directly (1 turn): <the start of its answer> · branch crew/orders/direct, commit bff67ce
```

It waits for the manager's next turn and stands there under the heading `Work the boss did with a member himself`.
One note per member waits; a newer one replaces it and counts its turns too.

Refusals you can meet: `orders is working: wait, or stop it`, `orders: its window is open`, the limit line, and in the
window, when the office is running that seat at that moment, `This seat is running in the office; wait until it is
idle.`

## Spend and limits

Every member run, every manager turn and every turn in a member's window is one line in
`.crew\spend\<YYYY-MM>.jsonl` in the office. The log survives every restart. `/crew spend` prints it with no model
call (`/crew spend last`, `/crew spend 2026-10`, `/crew spend all`):

```
spend 2026-11 · $0.30
manager $0.27 · 7 turns
orders $0.02 · 7 runs · limit $5.00
catalog $0.01 · 7 runs
W-1 $0.01 · W-2 $0.01 · W-3 $0.00
```

You can also ask the manager in plain words ("which member cost how much this month?"): it has a `spend` tool that
answers the same text.

A **limit** is an amount in US dollars per calendar month, for one seat. There is none until you set one.

```
/crew limit orders 5          →  orders: limit $5.00 a month · $1.20 spent
/crew limit manager 20
/crew limit all 3             →  the default for every member that has no limit of its own
/crew limit orders none       →  orders: no limit
```

What happens at a limit:

1. The seat's work is cut between two steps of its model, never in the middle of one. Its transcript ends with
   `[crew] The office stopped this turn here: this seat's spend limit is reached. The work is not finished.`
   The overshoot is at most one step (measured 2026-11-11: stopped at $0.10 against a limit of $0.09).
2. It is not woken again. Its row reads `needs you` with `limit reached ($5.00)`, and you are told once:
   `orders: limit reached ($5.00 this month), stopped. Raise it: /crew limit orders <usd>`.
3. To go on, raise the limit: `/crew limit orders 10` (or pick it in the pane). The mail it was reading goes again,
   headed `(sent again: your last run was stopped at the spend limit; look at what you left uncommitted and go on from
   there)`.
4. A new month starts every seat at zero by itself.

The manager at its limit: its turn is cut the same way, and what you type next is dropped with
`manager: limit reached ($20.00 this month). Raise it: /crew limit manager <usd>`. `/crew` commands still work (they
call no model). After the raise, tell it to go on.

## Compact and clear

**Compact** replaces a conversation's history by a summary, so every later wake reads less. **Clear** drops the
history altogether.

| You want to | Do | What comes back |
|---|---|---|
| Compact a member now | `/crew compact orders` or `[ compact ]` | `orders: compacting` (or `orders: compacts when its run ends`), then `orders: compacted, 12%` |
| Compact the manager now | `/crew compact manager` or its `[ compact ]` | `manager: compacting`, then `manager: compacted, 9%` |
| Compact a member by rule | `/crew set orders compactat=40` or the `compact at:` picker | `orders: compact at 40%` |
| Clear a member | `/crew clear orders` or `[ clear ]` | `orders: cleared` |
| Clear the manager | Claude Code's own `/clear` in its terminal | its seat follows |

A cleared member starts its next wake with an empty conversation and still knows who it is: the office gives it its
identity, its rules, its open orders and the questions it had not answered yet, and its notes (`SERVICE.md`) and its
card are files. In a member's own window you type `/compact` and `/clear` there; the office follows.

## All commands

`/crew` with an unknown word prints the list:

```
init <product> [folder] · open <product|folder> · hire <path> [name] · hire --custom <name> <job> · fire · bring · set · pause · resume · run · stop · talk · compact · clear · budget · close · limit · spend · status
```

| Command | What it does |
|---|---|
| `/crew` | Opens the pane (prints the status where no pane can be placed) |
| `/crew status` | The team and the open work items as text |
| `/crew init <product> [folder]` | Makes an office and starts its terminal |
| `/crew open [product\|folder]` | Opens an office's terminal; with no name, lists the offices |
| `/crew hire <path> [name]` | Hires a service: a worktree and a member |
| `/crew hire --custom <name> <job>` | Hires a member with no repo |
| `/crew fire <name>` | Lets a member go. Its copy stays on disk; the answer gives the git command that removes it |
| `/crew bring <name> [file]` | Lists, or copies, a file git does not track into the member's copy |
| `/crew set <name> key=value …` | `model=opus`, `effort=high`, `compactat=40`, `limit=5`, `push=on`, `user=on` (load your user settings for it) |
| `/crew pause <name>` · `/crew resume <name>` | Holds a member, lets it go on |
| `/crew run <name>` | Tries it again now (after a failure; also makes a copy again that is gone) |
| `/crew stop <name>` | Ends its run and pauses it |
| `/crew talk <name>` | Opens the member's own window |
| `/crew compact <name\|manager>` · `/crew clear <name>` | See above; typed, they do not ask |
| `/crew budget <work> +20` | Gives a work item more messages |
| `/crew close <work>` | Closes a work item |
| `/crew limit <name\|manager\|all> <usd\|none\|default>` | The spend limit for a month |
| `/crew spend [month\|last\|YYYY-MM\|all]` | What each seat and each work item cost |

## On Windows

Crew is written to work on Windows, and no Windows machine was there to run it. Everything below is built from the
platform's rules and tested as text on a machine whose paths have a Windows shape. Its first real run on Windows has
not happened yet.

| Built for Windows, not yet run there | What to do if it does not work |
|---|---|
| The launcher `open-<product>.cmd` and each member's window script `.crew\open\<name>.cmd` | Each is a short text file: open it in an editor. Running its `claude` line by hand in the folder it names does the same |
| Starting a new terminal window (`cmd.exe /d /c start cmd.exe /k <name>.cmd`) | The script's path is printed (`orders: no terminal could be started. Start it by hand: <script>`, or after 60 s `orders: no window reported back. Start it by hand: <script>`): double click that file. The same path is the last line of the member's open row |
| Windows Terminal instead of the plain console | Not the default. Set in `crew.json`: `"terminal": ["wt.exe","-d","{dir}","cmd.exe","/k","{name}.cmd"]` |
| `git` found by its bare name | `git was not found: install Git for Windows or put it on PATH` |
| `claude` found in `.local\bin` under your home folder, or on `PATH` | `claude not found — set claudePath in crew.json` |
| `/crew bring` copies with `robocopy` | Copy the file by hand into `members\<name>\repo` |
| Long paths | Keep the office near the drive's root (`/crew init shop C:\crew\shop`): every copy is a full checkout under it |

Known on Windows without a run: what a member's run leaves running (a dev server) is ended by the office on macOS and
Linux only; on Windows nothing is ended. A path that holds a `^` reaches `claude` wrong through the scripts. Under WSL
no terminal is started and the script's path is the answer.

A first session on Windows is best walked in this order, because each step stands on the one before:

1. The launcher by double click: does the manager's terminal open and continue its conversation?
2. One hire: does git answer, and is the copy made under `members\<name>\repo`?
3. `/crew talk <name>`: does a window open? If not, the script's path is printed: double click it.
4. `/crew bring <name> <file>`: does the file arrive in the copy?
5. Change a setting with `/crew set` while a member's window is open, then leave Claude Code in that window. The
   office writes the window's script again when a setting changes, and a script that changes while it runs must not
   start anything: the window has to show its prompt and nothing else.

## Rules it enforces

- A member reads and changes only its own folder `members\<name>` (its copy and its notes). A colleague's folder, a
  colleague's path inside one shared repo and your own real repos are refused for it, with the owner to ask.
- A member ends only its own processes, by pid or by port. `pkill` and `killall` are refused for it.
- Members commit locally on their branches `crew/<member>/…`. Pushing (unless you set `push=on` for a member), pull
  requests, `git stash` (one stack shared with your repo) and starting Claude themselves are refused for them. These
  are seat belts against mistakes, not walls: a member's process can reach whatever your shell can.
- Only you hire, fire, change models, set limits, raise budgets. The manager's model cannot, and cannot edit the team
  file or the launcher.
- Mail is typed and budgeted, so it cannot loop: a question gets exactly one reply, a reply can never be answered,
  each pair has a small budget per work item, and a work item pauses and tells you when it has used its messages. The
  spend limit is the last brake.

## What it costs

Measured 2026-11-10 with real sessions on three small services (manager on sonnet, members on haiku), on an earlier
build. Not measured again since:

| | Time | Manager | Members |
|---|---|---|---|
| Hire three services (read the repo, write notes and card; the manager writes the architecture document) | 30 s | $0.05 | $0.009 |
| One feature across two services: plan, contracts, build, tests, reports | 50–150 s | $0.12–0.14 | $0.012–0.023 |
| A change that needed one contract decision: ask a colleague, escalate, decide, build | 55–80 s | $0.07–0.09 | $0.008–0.014 |

Measured 2026-11-11 with one member on sonnet: its hire $0.054, and one small order about $0.025 (its month went from
$0.054 to $0.079). A turn in a member's own window shares the cache of its mail runs: the window's first turn read
55,123 tokens from the cache and wrote 1,609 (its price in dollars was not noted; a mail run of that size cost $0.02).

Why it stays low: no session runs while it has no mail; a service member starts lean (the shell, Read, Edit, Write,
Glob, Grep and the mod's own two tools; none of your global settings, plugins or MCP servers; no browser
integration), and only a custom member gets your full setup, because its job usually needs it; every member sends
the same first bytes, so most of a request is read from the cache; the manager is woken once for a batch of reports;
an idle team starts no process at all.

## Where things are

| | |
|---|---|
| The office | `C:\Users\you\crew\<product>\` (see the folder drawing above) |
| A member's notes | `members\<name>\SERVICE.md` (a custom member: `JOB.md`) |
| The spend log | `.crew\spend\<YYYY-MM>.jsonl` |
| A member's window script | `.crew\open\<name>.cmd` |
| The exact rules: mail, budgets, wakes, books, limits, copies, windows | `docs/PROTOCOL.md` |
| Every module's contract | `docs/MODULES.md` |
| How the office is put together | `docs/HOST.md` |

Comments cite design decisions by an id (`E22`, `D25`, `R11`). The ids are labels only: the rule itself is stated in
the comment or in `docs/PROTOCOL.md`.

## Develop

```
git clone https://github.com/batucodein/claude-crew.git
cd claude-crew
claude --plugin-dir .           # once, then leave the session again
npm run gates                   # claude plugin validate . && tsc -p . && claude plugin test .   (2181 tests)
python3 -I tests/e2e/run.py     # real sessions on three tiny services (they cost real tokens); rewritten for the current build, not run since
```

The one session started with `--plugin-dir` is there for the typecheck: Claude Code writes its type declarations into
`.claude-plugin/types/` when an interactive session loads the mod from the folder, and `tsc` reads them there. They
are not part of the repository. The mod has no dependencies: the typecheck fetches TypeScript 5.6.3 through `npx`,
so there is nothing to `npm install`, and installing the mod downloads nothing but the mod.
