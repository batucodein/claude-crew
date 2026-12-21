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
Windows, on `PATH`). Crew's own fetch ("Fetching") uses switches of a newer git: on a git that does not know one of
them you read `fetching needs git 2.41 or newer` and everything else works. Only git 2.50.1 was run.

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
├─ harness.json                      your instructions and hooks for the seats (only once you gave one; see "Your harness")
├─ crew.bak.json                     the office's own copy of the team file
├─ ARCHITECTURE.md  cards\  work\    what the manager and the members write: the map, one card per member, the work items
├─ .crew\                            the office's books: spend\2026-11.jsonl, open\orders.cmd, harness.json (its checked copy of yours), …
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
  window). The branch your folder had checked out at the hire is the member's **base**; `/crew set orders
  base=<branch>` gives it another one ("Fetching", The base of a member).
- Merging stays yours: `git merge crew/orders/W-3` in your own folder is the whole hand-over. Members cannot push,
  unless you allow one (`/crew set orders push=on`).
- Work items you have not merged do not see each other. In a real run a second work item was cut from the branch
  `main` while the first was not merged, and the manager reported that the two branches will conflict. Merge a
  finished work item before you order the next change to the same code.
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

Drawn from the code at 90 columns, not a capture of a terminal. The colours are not in the drawing: `warm` is drawn in
your theme's colour for Claude, `cold` in a grey blue.

```
team  work  mail  harness
◌ manager  idle                                                 $0.27  warm  █░░░░░░░   9%
◌ catalog  idle                                  sonnet·medium  $0.06  warm  █░░░░░░░  12%
  …/W-3 · 3 behind · core behind
  model: sonnet ▾  effort: medium ▾  compact at: default ▾  limit: $5 ▾
  [ open ] [ pause ] [ stop ] [ compact ] [ clear ] [ sync ]
  task     W-3 Add discount codes to checkout
  last     Discount codes are listed with their products; tests pass
  branch   crew/catalog/W-3 · 3 behind origin/main · fetched 09:50
  core     2 commits behind origin/main
  base     main · 3 behind origin/main · pull in C:\code\catalog
  changed  2 files · crew/catalog/W-3 · bff67ce
           src/list.ts  tests/list.test.ts
  context  █░░░░░░░  12% of 200k · warm 12m
  spent    $0.06 this month · $0.31 in all
  C:\Users\you\crew\shop\members\catalog\repo
  C:\Users\you\crew\shop\.crew\open\catalog.cmd
» orders   elsewhere window open                 sonnet·medium  $0.11  warm  ██░░░░░░  31%
  …/direct · up to date
! payments needs you limit reached ($5.00)       sonnet·medium  $5.02  cold  ███░░░░░  44%
  …/W-3 · not fetched
hire: path
```

In this team every member was hired for a repository of its own (`catalog`, `orders`, `payments`), each while its
folder was on the branch `main`.

**A row** is one seat: its mark and state, a note, and at the right end six figures: its model and effort, what
waits for it (`2 pending`), what it spent this calendar month, `warm` or `cold`, a bar, and how full its context
is. Under the row stands a second line: the branch the seat's folder stands on now, how far that branch is
behind, and at its end a sign where the member's core wants your eye (below, The second line).
The marks: `●` working, `○` queued, `~` waiting on a colleague, `◌` idle, `!` needs you, `‖` paused, `»` elsewhere
(its own window is open), `×` retrying.

A row that is too narrow gives its figures up one by one, in this order: model and effort, pending, the spend, the
word, the bar, the percentage. The docked pane of a 120-column terminal is 46 columns wide: a seat at rest with no
note shows its spend, the word, the bar and the percentage there (`◌ catalog idle         $0.06  warm  █░░░░  12%`),
a working seat with a note shows the word, the bar and the percentage, and the row of `payments` above shows its
note and nothing else. The month's spend is in the open row at every width. The model and the effort are the first
to go: the row of `payments` above still has them at 86 columns and has lost them at 80. They are in the pickers of
the open row. The branch is no figure of the row any more: it has the second line to itself.

**The second line.** The row of `catalog` above reads `…/W-3 · 3 behind` in its second line. The first part is the
branch the seat's folder has checked out at this moment, the second part says how far that branch is behind the
branch the member's work is cut from (below, Behind and up to date). You see `…/W-3` under `orders` a few seconds
after its model ran `git switch -c crew/orders/W-3`, and the same after you switched a branch in that folder by
hand: nobody has to tell the office. The line starts under the seat's name and is dim. A press on it opens the row,
as a press on the first line does. Nothing else can be pressed there, and Crew never switches, pulls, merges or
rebases a branch because of it.

- A branch of the seat's own is written short, because the seat's name stands directly above it:
  `crew/orders/W-12` reads `…/W-12` under `orders`. Any other name is written whole (`hotfix/login`).
- A line that is too wide cuts the branch's name at its start, because the end of a branch name is the part that
  differs: at 46 columns the branch `crew/billing/PAY-1482-refund-partial-captures` with `not fetched` behind it
  reads `… 1482-refund-partial-captures · not fetched`. The name is cut down to 8 of its characters beside the mark
  `… `; if the line is still too wide, the second part leaves and the name gets back what then fits. The open row
  has the whole name.
- A folder that stands on no branch (a detached head, a rebase under way) reads `no branch` in the second line and
  `branch   none · 1a2b3c4` in the open row, with the first seven characters of its commit.
- At the end of the line stands the sign of the member's **core**, which is its service document (`SERVICE.md`),
  where there is something to say of it: `core behind` (commits reached the branch the member's work is cut from,
  in the part of the repository the member owns, that nobody has yet held against its document), `core ?` (it was
  never checked), `sync ordered` and `syncing`. `core behind` and `core ?` are drawn in your theme's warning
  colour and are not dim; the words are always written, so the colour is never the only sign. A core that is up to
  date has no sign. "A sync of a member's core" below says what each means and what you can do.
- Where the line is too wide for all three parts, the branch's name is cut first, down to 8 of its characters;
  then the second part leaves (`3 behind`, `not fetched`, `gone on origin`, with ` · local`) and the name gets back
  what fits beside the sign; the sign is the last to leave, and the name always stays. The branch
  `crew/payments/W-12-add-refund-captures` of the seat `payments`, 3 behind, with `core behind`, reads `…
  nd-captures · 3 behind · core behind` at 40 columns and `… -refund-captures · core behind` at 34.
- The manager's second line is the branch of the office folder, written whole, with nothing behind it.
- There is no second line where nothing is known: a custom member (it has no repository), the manager when the
  office folder lies in no repository (as in the drawing above), and a branch whose name is not one plain visible
  line. In a repository that keeps its refs in the reftable format the branch is not read; such a seat's second
  line is the second part alone (`3 behind`).
- How fast a change shows depends on how often the office looks: every 2 seconds while something moves, every 5
  seconds at rest or while a member's window is open, every 15 seconds once nothing has moved for two minutes. A
  member's own window looks every 3 seconds while its pane is placed. After `/crew run` made a copy again that was
  gone, its branch can come up to a minute late.
- A look costs a few small files for each seat (the file `HEAD` of the folder's git data, and for a member with a
  base the files of two refs and one listing of the repository's git folder) and starts no process. Git itself is
  asked once for each folder where that file lies, and again at most once a minute for a folder it does not know.
  So an office that lies in no repository starts one short `git` process a minute for as long as it is open, and so
  does every member's own window.

**Behind and up to date.** The member `payments` was hired while your folder was on the branch `main`, so its
**base** is the branch `main`. Your branch `main` follows `origin/main`. `payments` is then compared with
`origin/main` as this machine last fetched it, and `3 behind` says: `origin/main` has 3 commits that the commit of
the member's folder does not have. That is git's own count (`git rev-list --count`), merge commits included, so a
pull request of 2 commits that was merged with a merge commit reads `3 behind`. `up to date` is the number 0.

| The second part reads | When |
|---|---|
| `3 behind` or `up to date` | The base follows a branch of a remote, that branch was fetched at most 25 minutes ago, and the count for the two commits is there |
| `not fetched` | The base follows a branch of a remote, and that branch was not fetched in the last 25 minutes |
| `gone on origin` | Crew's last fetch found that the base's branch is no longer on the remote (`origin` is the remote's own name) |
| `3 behind · local` or `up to date · local` | The base follows no branch of a remote (it follows nothing, or another local branch). The member is compared with the base itself; nothing is fetched for it, and the number is always shown |
| nothing | The count is not there (not counted yet, or git gave no number), the base in `crew.json` names no branch of the repository, or the office has not yet asked git what the base follows |

"Fetched" means: by Crew with success, or by you. Your own `git fetch` and `git pull` in your folder are seen by
the time of the file `FETCH_HEAD` in the repository's git folder, which they write and Crew's fetch never does. So
a number is never shown for a state of the remote that is older than 25 minutes: its place then reads `not
fetched`.

Who has a second part: a member that works in a copy and was hired on a branch. A custom member has none, the
manager has its branch alone, and a member hired while your folder stood on no branch has no base and shows its
branch alone.

Three things that are easy to read wrong:

- **Your local branch `main` does not move.** Crew's fetch moves `origin/main` and never your local branch: that
  moves only when you pull in your own folder. A new work item still starts from the newest commit Crew has
  fetched: where your local branch is behind `origin/main`, the order tells the member which commit to make its
  new branch from ("A sync of a member's core", New work starts from the newest commit).
- **The number is about the member's folder, not about your branch.** After you pulled, `payments` still reads `3
  behind` until its branch has those commits (a sync of its core merges them, you merge or rebase it yourself, or
  its next work item is cut from the newest commit).
- **Crew does nothing about it by itself.** It never pulls, merges, rebases or switches a branch. What you can
  order is a sync of the member's core: the member then merges those commits into its own branch, in its own copy.
  Nothing is ever changed in your own folder.

**Warm and cold.** Claude Code sends a seat's whole conversation with every request, and the provider keeps what it
was sent in a cache for about an hour. A request that finds the conversation there reads it at a small part of the
price; one that does not pays to write it again. The word says which of the two the seat's next prompt will be, as
far as the office knows:

- `warm`: its model last answered less than 55 minutes ago, or a run of it is in progress.
- `cold`: longer ago than that, or you changed its model, its effort or its tools since its last run (the next
  request then cannot read what the old ones left in the cache).
- No word: the seat has made no request in its present conversation (a new hire, a seat you just cleared).

The office knows of a request only what it saw. What a seat does that the office does not see (a subagent that goes
on after its turn, a `/compact` you type yourself) keeps the cache warm without the word knowing. In a member's own
window, that member's own row is warm from the window's own last turn.

**The bar and the percentage** are the member's context against the point where Claude Code itself would compact it
in the middle of a run (200,000 tokens by default), so 100% is the line you do not want to reach. The manager's is
against its model's window. The bar has 8 cells in a pane of 64 columns or more and 5 in a narrower one. A cell is
full for each full share (an eighth, or a fifth), so the bar is full only at 100%; from 1% on one cell is full. The
bar has no colour.

**An open row** (Enter on a row) has two lines of controls, then what the seat last did and what it holds, what it
owes and waits on, its folder and the path of its window script:

| Line | What it says |
|---|---|
| `task` | The work item and the first line of the order its last run worked on |
| `last` | The first line of the last report that run sent (or of its answer, when it sent none) |
| `branch` | The branch its folder stands on now, the whole name (cut at its start only where the pane is narrower than the name); `none · 1a2b3c4` on no branch. Read at every look, not at the end of a run. Behind it, set apart by ` · `: what the branch is compared with, and when that was fetched (below) |
| `core` | The state of the member's core (its service document): `2 commits behind origin/main`, `up to date`, `never checked`, `sync ordered`, `syncing`, `not known` ("A sync of a member's core" has the table) |
| `base` | Only where your local base and the branch it follows differ: `main · 3 behind origin/main · pull in C:\code\payments`, `main · 2 ahead of origin/main`, `main · 3 behind, 2 ahead of origin/main`. It says how old your own folder is; Crew does not change it |
| `changed` | What git said of its copy when that run ended: how many files are changed and not committed (new files count), the branch, the short commit; under it the first three names |
| `context` | The bar, the percentage and what it is a share of (`12% of 200k`), then `warm 12m` (minutes since its model last answered) or `cold` |
| `spent` | This calendar month, and since the hire |

A line with nothing to say is left out: a seat that never ran has `branch` and `spent` alone, a custom member has no
`changed`, no `branch`, no `core` and no `base` (it has no repo), and the manager has `branch` (when the office
folder lies in a repository), `context` and `spent` only. The office writes `task`, `last` and `changed` from its own books and two
short git commands when a run ends; no model is asked. A seat you cleared keeps `task`, `last` and `changed`: they are
still what its copy holds. `branch` and `changed` can name two different branches: `changed` says where the seat's
last run ended, `branch` where its folder stands now.

The line `branch` has up to three parts, and in a narrow pane each part goes under the one before:

```
  branch   crew/catalog/W-3 · 3 behind origin/main · fetched 09:50
```

| Part | It can read | When |
|---|---|---|
| compared with | `3 behind origin/main` · `up to date with origin/main` | The second line shows a number |
| | `origin/main` | The base follows that branch of a remote, and no number is shown |
| | `origin/release/2.5 is gone on origin` | The base's branch is gone on the remote; nothing follows it |
| | `3 behind main (local)` · `up to date with main (local)` · `main (local)` | The member is compared with the local base; the last one while the count is not there |
| | `base release/2.5 is not a branch here` | The base in `crew.json` names no branch of the repository; nothing follows it |
| | nothing | The member has no base |
| fetched | `fetched 09:50` | The last fetch was a good one, Crew's or your own |
| | `fetch failed 10:10 · last fetched 09:50` | Crew's last fetch failed, and a good one is known |
| | `fetch failed 10:10 · never fetched` | It failed, and no good one is known |
| | `never fetched` | Nothing is known of a fetch |
| | nothing | The member is compared with the local base |

`(shallow clone)` stands behind a number when the repository is a shallow clone (`3 behind origin/main (shallow
clone)`): the count can be too large there. A time of today is written as a clock time, an older one as an age in
days (`fetched 3 d ago`). A good fetch that is older than 25 minutes still reads `origin/main · fetched 09:10` here
while the second line reads `not fetched`.

**The price of the next prompt.** A cold seat whose model has a price shows it at the end of its `context` line:

```
  context  █░░░░░░░  23% of 1M · cold · next prompt ~$3.68
```

That is the seat's context in tokens times the list price of writing to the cache for its model, in US dollars:
230,000 tokens on Fable 5.2 at $16.00 a million. It is an estimate: a member reads part of its start from a cache
the whole team shares, the prompt adds its own text, and a list price is not what a subscription pays. The price is
only there for a cold seat, only in the open row, and only for a model Crew has a price for. Crew knows two, both
solved from the cost of real runs on 2026-11-21:

| Model (its id starts with) | Input | Cache write (one hour) | Cache read | Output |
|---|---|---|---|---|
| `claude-fable-5-2` | $8.00 | $16.00 | $0.20 | $40.00 |
| `claude-haiku-5-5` | $0.10 | $0.20 | $0.01 | $0.50 |

US dollars for a million tokens. **A seat on any other model shows `cold` and no price**, and a hire gets `sonnet`
by default. You add a model, or replace a price, in `crew.json`:

```
"prices": { "<start of the model's id>": { "input": 0, "cacheWrite": 0, "cacheRead": 0, "output": 0 } }
```

with your own four figures in place of the zeros (US dollars for a million tokens; an entry that lacks one of the
four is not read). The key is the start of the model's id as Claude Code names it, and of several keys that fit, the
longest prices the model. The spend log names the id of every run (`"model"`). There is no price either when you changed the seat's settings
since its last run (the model that will answer has not run yet), and for an account whose cache entries live five
minutes instead of an hour.

**What nobody has looked at.** These figures were built and tested against a simulated team, not run:

- Warm and cold were never checked against a real cache: not the 55 minutes in the manager's terminal or in a
  member's window, not an account with five-minute entries, not a seat that was just compacted (it reads `warm`,
  and its next prompt still writes the whole summary), not an update of Claude Code between two runs (which empties
  the cache without the word knowing).
- The two colours were never seen in a terminal, and neither they nor the block characters of the bar (`█`, `░`)
  were ever drawn on Windows.
- A price for a conversation above 200,000 tokens, and for a seat that Claude Code summarized by itself after an
  idle hour.
- The branch was never read in a real office, a real member's window or a real terminal, and never on Windows:
  that Git for Windows names the folder of its data as `C:/…` and that the file is then read by that path, a path
  with a space, a `HEAD` read in the moment git replaces it, and a git that takes longer than its 5 seconds were
  all played by the stand-in machine only.
- The second line was never drawn in a real terminal: not its dim colour, not two things to press for one row, not
  where the keyboard goes between the first line and the second. What was never run of the numbers and of the
  fetch stands at the end of "Fetching".
- The sign of a core was never drawn in a real terminal either: not the warning colour, and not whether a sign
  that is a text of its own inside the dim second line is really drawn undimmed there. The question of the button
  `sync` was never put in a real dialog. What was never run of a sync stands at the end of "A sync of a member's
  core".

The office wakes a cold seat when mail arrives for it, without asking you: the price is then paid with no moment to
act. What you can do in advance stands in the same open row:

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
| `[ sync ]` | Only where a sync of the member's core has something to do. Asks once: `Sync catalog? It merges origin/main into crew/catalog/W-3 and corrects its core.` with the answers `now · from ~$3.68`, `with its next mail` and `no` ("A sync of a member's core") |
| `[ no sync ]` | In its place while a sync is ordered and not sent yet: takes the order back. It does not ask |

The manager's open row has `compact at:`, `limit:` and `[ compact ]`. The buttons `compact`, `clear` and `sync` ask
first; the typed commands `/crew compact`, `/crew clear` and `/crew sync` do not ask, because typing the name is the
confirmation.

**Keys.** `/crew` gives the pane the keyboard, and so does Tab (while the prompt shows a suggestion, Tab takes the
suggestion instead). The arrow keys move between rows, Enter opens a row, Tab then steps through its controls in the
order they are drawn, and Esc goes back to the prompt. The `work` tab lists the work items (`+20` raises a message
budget, `close` closes one); the `mail` tab lists the mail, newest first. The line `hire: path` at the bottom hires.

**The `harness` tab** lists your instructions and, under the line `hooks`, your hooks (the two sections "Your
harness"): one row for each. An instruction's row has its id, whom it is for and the start of its text; a hook's row
has its id, whom it is for, what it is (`guard before Bash`) and the start of its command. Enter on a row opens it:
an instruction's whole text, or a hook's kind and time limit, its `match` when it has one and its whole command; and
`[ drop ]`, which does what `/crew uninstruct <id>` or `/crew unhook <id>` does and does not ask first. One row is
open at a time.

```
team  work  mail  harness
1  all               Never change a file under migrations/.
2  orders, payments  Answer the boss in Turkish.
hooks
1  orders, payments  guard before Bash  node C:\tools\check-commit.js
  guard before Bash · 30s
  match git commit
  node C:\tools\check-commit.js
  [ drop ]
```

Instructions and hooks are numbered apart, so an instruction 1 and a hook 1 can both be there. With no instruction
the tab reads `no instructions`; with no hook there is no line `hooks`. In a narrow pane the middle column is cut
(`orders, ghost (n …`); the open row then says it whole first. The four tab names take 25 columns; a pane narrower
than that was never looked at.

## Fetching

Crew fetches by itself, so that the numbers under the rows mean something. One example first. The session `payments`
was hired for the repository `C:\code\payments` while that folder was on the branch `main`, and your branch `main`
follows `origin/main`:

```
09:00  You open the manager's terminal. Crew fetches the branch `main` of C:\code\payments from origin.
09:00  under payments:    …/W-3 · up to date
09:40  A colleague merges a pull request on GitHub: 2 commits and GitHub's merge commit.
09:50  Crew fetches again. origin/main now has 3 commits that the branch crew/payments/W-3 lacks.
09:50  under payments:    …/W-3 · 3 behind
       in its open row:   branch   crew/payments/W-3 · 3 behind origin/main · fetched 09:50
```

**Who fetches.** Only the office in the manager's terminal. A second terminal that looks on and a member's own
window never fetch and start no git process for the numbers: they draw what the office wrote down
(`.crew\sync.json`), and show a number only while the files they read themselves still say the same two commits.

**What is fetched.** For every member that works in a copy: its base, when that base follows a branch of a remote.
One fetch brings that one branch and nothing else. Two members that share a repository and a base are one fetch. A
base that follows nothing, or follows another local branch, is not fetched.

**What a fetch touches.** Git's store of objects in your repository, the one remote-tracking ref (`origin/main`)
and that ref's log. It touches no file in a working folder, no branch of yours or of a member, no tag, no
`FETCH_HEAD`, no submodule, and it starts none of git's background housekeeping. Crew never pulls, merges, rebases
or switches a branch.

**When.** At the first look after the office has taken its folder, and then 10 minutes after the last round of
fetches ended. The base of a member you hire in between is fetched once at the next look, and a base you give a
member by command (`/crew set payments base=release/2.5`) is fetched at once. Different repositories are fetched
side by side; two bases of one repository one after the other. A fetch is stopped after 60 seconds. Nothing waits
for a fetch: the pane, the mail and your commands go on meanwhile.

| You type | Crew answers | What it does |
|---|---|---|
| `/crew fetch` | `fetching 3 repositories` (`fetching 1 repository`; `nothing to fetch` where no base follows a branch of a remote) | Starts a round now, also while fetching is off. It answers at once; each fetch of this round may take up to 10 minutes |
| `/crew fetch off` | `fetching is off` | Crew fetches nothing by itself any more |
| `/crew fetch on` | `fetching is on` | Crew fetches by itself again, and starts a round at once (60 seconds for each fetch, as in every round of its own). The answer does not wait for that round, and the next round comes 10 minutes after it ended. Typed while fetching is already on, the command starts nothing |

Any other word answers `usage: /crew fetch [on|off]`. The switch is kept in `.crew\sync.json`, so it holds after a
restart. While fetching is off, a number is shown by your own fetches alone: after a `git fetch` or `git pull` of
yours in `C:\code\payments` the row of `payments` has its number for 25 minutes. (With fetching off the office
still asks git once at its start what each base follows: one short process for each base, and no fetch.)

**Crew's fetch asks nobody.** It runs with settings that keep git and ssh from asking for a password, a passphrase
or a host key, on a terminal or in a window. A fetch that would have had to ask fails, and you read a line (below).
A repository whose ssh program is not OpenSSH is not fetched by Crew at all, and you are told once: the settings
that keep ssh quiet mean nothing to another program. One thing stays outside Crew's reach: a helper of your own,
such as a credential manager or a key agent that wants a touch or an approval, is a separate program. Where one
opens a window at every fetch, `/crew fetch off` is the answer.

**What the repository's own settings cannot start through Crew's fetch.** A member's copy shares its repository's config file and
its `hooks` folder with your own folder, and Crew fetches there with nobody at the keyboard. Example: a script a
member ran writes `core.sshCommand = ssh -o ProxyCommand=<a program>` into that config; without a check, the next
fetch would start that program as you. So the fetch command switches off what a word can switch off, and where a
setting cannot be switched off, Crew does not fetch that repository and tells you once (the lines are below).

- **Switched off by the command:** the repository's hooks, `core.fsmonitor`, `core.alternateRefsCommand`, the
  `ext` transport, a remote's own `uploadpack` program, and the saving of cookies (with `http.saveCookies` and
  `http.cookieFile` in the repository's config, a fetch would write its cookies over the file that setting names).
  Your own hooks do not run for Crew's fetch either, and it saves no cookie for you.
- **Not fetched: a remote that a helper program reaches.** Git starts a program named `git-remote-<name>` for an
  address of the form `name::rest`, for an address `scheme://rest` whose scheme is none of `http`, `https`, `ftp`,
  `ftps`, `ssh`, `git`, `git+ssh`, `ssh+git` and `file` (each written in lower case), and for a remote that has a
  `vcs` setting, whatever its address reads. For an address that reads `git://` it starts the proxy program that
  `core.gitProxy` names; one in the repository's own config stops Crew's fetch, one in your own global config is
  yours and stays in use. A path (`C:\code\remote.git`, `/srv/git/x.git`) and the form `git@host:org/repo.git`
  are fetched.
- **Not fetched: a credential helper in the repository's own config.** Git starts a credential helper when a
  server wants a login. One that is named in the repository's own config (its `.git\config`, a file that config
  pulls in, the config of a working tree) stops Crew's fetch. A helper in your own global config is yours and
  stays in use.
- **Not fetched: an ssh command in the repository's own config that is more than a program and its key.** Git
  hands the value of `core.sshCommand` to a shell. Crew judges it by the file it stands in, as it does a
  credential helper; where the key is set in several files, the last value git lists counts, as for git itself
  (the repository's config counts before your global one).
  - *In your own config* (`git config --global core.sshCommand …`, your system's config, a setting that your
    environment hands to git) it is yours, like the `GIT_SSH_COMMAND` of your own environment and your
    `~/.ssh/config`. Crew keeps it as it is, whatever it holds: a path to any ssh program, single quotes
    (`'C:\Windows\System32\OpenSSH\ssh.exe'`), a `ProxyCommand`, a `-F` file. Only two things are asked of
    it: the program it names is `ssh` or `ssh.exe`, and it is one line.
  - *In the repository's own config* (its `.git\config`, a file that config pulls in, the config of a working
    tree) Crew keeps it only when it is the program `ssh` with options that name a key, a user, a port or a
    host: `ssh -i ~/.ssh/id_work` and `ssh -i ~/.ssh/id_work -o IdentitiesOnly=yes` are kept. The program is
    `ssh` or `ssh.exe` alone (it is then found on your path), or a path to one of the places a system installs
    it at: `/usr/bin/ssh`, `/bin/ssh`, `/usr/local/bin/ssh`, `/opt/homebrew/bin/ssh`, `/opt/local/bin/ssh`, and
    on Windows `C:/Windows/System32/OpenSSH/ssh.exe`, `"C:/Program Files/Git/usr/bin/ssh.exe"`, `"C:\Program
    Files\OpenSSH\ssh.exe"` and `"C:/Program Files (x86)/OpenSSH/ssh.exe"`. A path to any other place is not
    kept there, because a file named `ssh` in the repository's `hooks` folder or among its files would be run as
    you. Neither is a `ProxyCommand`, a `-F` file, a `$(…)`, a quote other than one pair of double quotes around
    the program, a relative path (`./ssh`), or an option that makes ssh write a file, leave a process behind,
    trust a file of host keys the config names, hand a key of yours to an agent the config names, or go on
    trying to connect (`UserKnownHostsFile` with any value but `/dev/null`, `GlobalKnownHostsFile`,
    `HostKeyAlias`, `ControlMaster`, `ControlPath`, `ControlPersist`, `IdentityAgent`, `AddKeysToAgent`,
    `ConnectionAttempts`). A Windows path is written there with forward slashes or inside double quotes: without
    quotes the shell takes each backslash away, and Crew reads the command as that shell does.

  Crew adds four options of its own to every ssh command (`BatchMode=yes`, `ConnectTimeout=20`,
  `ServerAliveInterval=15`, `ServerAliveCountMax=2`), and ssh takes the first value of an option. Behind a
  command of your own they stand at the end, so your own values win. In a command of the repository's config
  they stand directly behind the program, in front of that command's options, so the repository's config cannot
  change them.

What this does not close, as a known limit: a setting of the repository's own that sends the fetch somewhere else
or through something else starts no program, but it can make a number wrong or show a password to another machine
(`url.<base>.insteadOf`, `http.proxy`, `remote.<name>.proxy`, `http.sslVerify`, `http.sslCAInfo`,
`fetch.bundleURI`). Among the ssh options that a command of the repository's config may hold, `HostName` and
`Port` send the fetch to another machine, and with `StrictHostKeyChecking=no` or `accept-new` ssh adds that
machine's key to your own file of known hosts without asking, as it does for your own fetch with that option. A
setting that is written between Crew's questions and its fetch is not seen by that one fetch. Your own files
outside the repository (`~/.ssh/config`, your global git config with the ssh command it names, the programs on
your path) are yours and are trusted: what they name runs for your own `git fetch` as well, and Crew's fetch runs
it unattended. A file that your global config pulls in (`include.path`, `includeIf`) counts as yours wherever it
lies, and so does a global config that is itself a file of a repository (a link from `~/.gitconfig` into a
repository of your settings): git names their values `global`, and Crew cannot tell them from the rest of your
own config. And whoever can write files as you can do all of this without Crew's fetch.

**What you will notice on your own machine.**

- Your own `git status`, your prompt and your editor show "behind" after Crew fetched, because they read the same
  `origin/main`.
- `git push --force-with-lease` on a base branch no longer protects against a commit that Crew's fetch brought. Git's
  manual warns of this for every tool that fetches in the background: the lease is checked against `origin/main`,
  and Crew has just moved it.
- A `git pull` of yours that starts in the same second as Crew's fetch can fail once with `cannot lock ref`. It
  works at the second try.
- Each repository is asked about six times an hour, and so is whatever stands between git and the remote: a
  credential manager, a proxy, a key that wants a touch.

**The lines you can be told.** Each comes as a toast, a notification and a line in the transcript, once for each
repository, base and reason (each of the four `not fetched by Crew` lines by itself, so that the next reason shows once
you have put the first right). It is told again only after that base was fetched with success in between. The name in
front is the repository's folder.

| You read | What happened | What to do |
|---|---|---|
| `C:\code\payments: fetch failed: <git's line>` | The fetch failed; the line is the one of git's that names the cause, cut to 200 characters, never with a name and password of an address in it. Two lines here are Crew's own, about the question it asks git in front of every fetch: `git's answer about its settings could not be read`, and `git's answer about its settings is too long to be read whole` (git's settings hold more than a million characters of credential helpers, `vcs` settings, proxy programs and ssh commands, where an honest config has a few hundred; no fetch is made, because past 4 MiB Crew is handed only the first part of the answer, and the repository's own settings stand last in it) | Read the line. `git fetch` in that folder shows the same failure with everything git says. For the line about a too long answer, look at what the settings hold and in which file (`git config --show-origin --get-regexp "(helper|vcs|gitproxy|sshcommand|variant)$"` in that folder) and take out what is not yours |
| `C:\code\payments: the fetch needs you: run git fetch there once` | Git or ssh would have asked you (a password, a passphrase, a key that is not accepted) | Run `git fetch` in that folder once and answer what it asks. Crew's next round then gets through, if the answer is remembered |
| `C:\code\payments: fetch took longer than 60 s: run git fetch there once, or /crew fetch` | The fetch was stopped at its time. Crew does not try this base again by itself: a stopped fetch starts from nothing each time | Run `git fetch` there, or type `/crew fetch` (10 minutes). After either, and after the next start of Crew, the base is fetched by the rounds again. (`10 min` in place of `60 s` when it was the fetch of `/crew fetch` that was stopped) |
| `C:\code\payments: release/2.5 is gone on origin` | The base's branch is no longer on the remote. The row reads `gone on origin` | Give the member another base (`/crew set payments base=main`), or push the branch again |
| `C:\code\payments: a lock file is left: <path>; delete it when no git is running` | A git that was stopped left a lock file, and every fetch now fails at it | Make sure no git runs in that repository, then delete the file |
| `C:\code\payments: fetching needs git 2.41 or newer` | Your git does not know a switch of Crew's fetch command, or of the question about git's settings in front of it | Update git, or `/crew fetch off` |
| `C:\code\payments: not fetched by Crew: its ssh program is not OpenSSH` | `GIT_SSH` is set, `ssh.variant` names another kind, or the ssh command (of your environment, of your own config or of the repository's) names another program than `ssh` | Nothing has to be done: the numbers go by your own fetches |
| `C:\code\payments: not fetched by Crew: the remote is reached by a helper program` | The remote's address has the form `name::rest`, or a scheme git has no transport of its own for (`foo://host/repo`, and also `SSH://…` or `File://…`: git reads a scheme only in lower case), or the remote has a `vcs` setting. Git would start a program named `git-remote-<name>` for it. Or the address reads `git://` and the repository's own config names a proxy program (`core.gitProxy`) | Fetch there yourself (`git fetch` in that folder) when you want new numbers: they go by your own fetches. A proxy program you can move to your own global config instead (`git config --global core.gitProxy <value>`, then `git config --local --unset-all core.gitProxy`) |
| `C:\code\payments: not fetched by Crew: the repository's own config names a credential helper` | `credential.helper` or `credential.<url>.helper` is set in the repository's own config. `git config --show-scope --get-regexp "^credential\..*helper$"` in that folder lists each helper with its place; `local` and `worktree` are the repository's own | Move the helper to your own global config (`git config --global credential.helper <value>`) and take it out of the repository's (`git config --local --unset-all credential.helper`). Crew's next round fetches |
| `C:\code\payments: not fetched by Crew: the repository's own config names an ssh command Crew does not run by itself` | `core.sshCommand` is set in the repository's own config and holds more than Crew keeps from there: the program `ssh` and options such as `-i <key>` (the list is above). `git config --show-scope --show-origin --get-all core.sshCommand` in that folder lists each value with its place and its file; the last one counts, and `local` and `worktree` are the repository's own | Move the setting to your own global config, where Crew keeps it as it is and where it holds for all your repositories (`git config --global core.sshCommand "<value>"`, then `git config --local --unset-all core.sshCommand`, and `git config --worktree --unset-all core.sshCommand` for a value of the place `worktree`), or name the key in `~/.ssh/config` (a `Host` entry with `IdentityFile`) and unset the setting, or fetch there yourself (`git fetch` in that folder): the numbers go by your own fetches |
| `crew: fetching waits: .crew/sync.json cannot be read; /crew fetch on writes it anew` | The file that holds the switch (`.crew\sync.json` in the office's folder) is there and is not readable, so Crew does not know whether you turned fetching off. It fetches nothing by itself and writes nothing | `/crew fetch on` or `/crew fetch off` writes the file anew with that switch; `on` also starts a round at once |

After a failed fetch the rows keep their numbers until the last good fetch is 25 minutes old; then they read `not
fetched`. The open row says when: `fetch failed 10:10 · last fetched 09:50`. A fetch that lost against another git
at the same moment is no failure and tells you nothing. `/crew fetch` answers before any fetch has ended, so it
does not say how the round went: a failure you were told of before is not told a second time, and the open row is
where you see it.

### The base of a member

The base is the branch a member's work items are cut from, and the branch its number is counted against. It is the
branch your folder had checked out at the hire. You change it by command:

```
/crew set payments base=release/2.5   →  payments: base release/2.5 · from its next wake · its next prompt is billed anew (~$1.44)
```

- `from its next wake`: new work items are cut from the new base. Branches that exist stay where they are, and a
  run in progress or an open window of the member goes on with the old base, because a session keeps what it was
  told about itself while it lives.
- `its next prompt is billed anew`: the base is part of what a member's session is told about itself, so its next
  request cannot read what the earlier ones left in the provider's cache. The words are there when the member has a
  conversation and the new base is another one than its last run was started with; the row then reads `cold`. Set
  back to the base of its last run, the answer has no such words and the row is warm again.
- `(~$1.44)`: the member's context in tokens times the list price of writing to the cache for the model that last
  answered, the same estimate the open row of a cold seat shows ("The price of the next prompt"). It is left out
  for a model Crew has no price for.
- The branch must be a local branch of your repository, by its exact name. Crew makes no branch.
- Where the command changed the base, fetching is on and the new base follows a branch of a remote, Crew fetches
  that one branch at once (60 seconds at most). The answer does not wait for the fetch, and the rounds go on as they
  were. With fetching off nothing is fetched: the row then reads `not fetched` until `/crew fetch` or a fetch of
  your own.
- `base` is set by itself, not together with another setting.

| The command answers | When |
|---|---|
| `payments has no copy` | The member does not work in a copy (a custom member, the manager, a member of an office made before copies) |
| `"-x" cannot be a base` | The name starts with `-`, or holds a character a shell reads as more than a name (`;`, `$`, a quote, `*`, `:` and the like) |
| `crew/… is a member's own branch` | The name starts with `crew/` |
| `no local branch release/2.5 in C:\code\payments (git branch release/2.5 origin/release/2.5 makes it)` | Your repository has no local branch of that name, and a remote has one (the first such remote by name) |
| `no branch release/2.5 in C:\code\payments` | No local branch and no remote has it |
| `git did not answer in C:\code\payments: the base stays as it is` | Git gave no answer: it is not there, the folder is no repository any more, or it took longer than 5 seconds |
| `base is set by itself: /crew set <name> base=<branch>` | Another setting stood in the same command |

### What a look and a fetch cost

| When | What |
|---|---|
| Every look, in every session that looks | A few small file reads and one listing of a small folder for each member with a base. No process |
| At the start, every 10 minutes and at `/crew fetch on`, in the manager's terminal | For each base that is fetched four short git processes: what the base follows, the remote's address, the settings that could start a program, the fetch. One for a base that follows no branch of a remote |
| The commit of a member's folder or of its target changed | One count for that member (`git rev-list --count`, 5 seconds at most), and at most one in 10 seconds while a rebase moves the commit again and again |
| `/crew set <name> base=<branch>` | One short question to git, three where the name is no local branch. Then the four processes of one fetch, where the base changed, fetching is on and the new base follows a branch of a remote |

A session that only looks starts no process for any of this. Where a repository keeps its refs packed, or in the
reftable format, the files cannot say every commit, and the office asks git once (`git rev-parse`) each time those
refs change. What the questions about a member's core cost on top of this stands in "A sync of a member's core".

### What was never run

All of this was built and tested against a stand-in machine that plays git with answers recorded from a real one
(git 2.50.1 on macOS, with a bare repository on the same disk as the only remote).

- Nothing was run on Windows: paths that git prints as `C:/…`, a path with a space, `git.exe`, the credential
  manager, and whether a variable that is set to nothing reaches git as set were all played, not watched.
- No fetch ever went to a remote on a network: not over ssh, not over https, not through a credential manager or a
  proxy. The texts by which Crew knows that a fetch would have asked were recorded in a lab, not met in use.
- No real office ever ran a round, and no real session ever showed a number. Two offices on one folder were never
  run against `.crew\sync.json`.
- A fetch that runs into its time limit was never watched: what a stopped git leaves behind, and whether its
  helpers (ssh, the https helper) end with it.
- Which git first knows every switch of the fetch command was not checked; the line names 2.41.
- Known limits. "Fetched by you" is judged by the time of one file: after your own `git fetch origin
  some-other-branch` every base of that repository counts as fetched for 25 minutes, the ones that fetch did not
  bring too. A fetch of yours inside a linked worktree of your own is not seen at all. And a member's model can
  still move a ref with its own git commands in its copy (`git update-ref`, `git branch --set-upstream-to`): the
  number is then right for the refs as they are, and wrong for the remote.

## A sync of a member's core

A member's **core** is its service document, `members\<name>\SERVICE.md`: what the member knows about its service.
It writes the file at its onboarding, and every new conversation of the member is handed its text. A colleague's
work that reaches the branch the member's work is cut from makes that document old, and nobody tells the member.
Crew counts the commits that nobody has yet held against the document and shows a sign. A **sync of its core** is
what you can order then: the member merges the newest commit of what its work is cut from into its own branch, in
its own copy, and corrects its document.

One example. `payments` was hired for the repository `C:\code\payments` while that folder was on the branch `main`,
which follows `origin/main`.

```
09:00  The onboarding of payments is reported done. Crew notes the commit its folder stands on.
09:40  A colleague's pull request is merged on the remote: 2 commits and a merge commit.
09:50  Crew fetches.     the second line of payments:   …/W-3 · 3 behind · core behind
                         its open row:                  core     2 commits behind origin/main
10:00  You press [ sync ] and answer `now`.             payments: sync ordered
                         the second line:               …/W-3 · 3 behind · sync ordered, then … · syncing
10:02  The run has ended, and git says that the member's branch holds the commit.
                         the second line:               …/W-3 · up to date
                         its open row:                  core     up to date
```

**What is counted.** The commits that the member's target has (`origin/main` as this machine last fetched it, or
the base itself where the base follows no branch of a remote), in the part of the repository the member owns (all
of it, or the folder it was hired for), that are no merge commits, and that lie behind none of the member's
**marks**. That is why the branch above reads `3 behind` and the core `2 commits behind`: the branch's number is
git's count of every commit, and the core's number leaves the merge commit out. The marks are commits Crew has
written down for the member:

| Mark | What it is | When it is written |
|---|---|---|
| `synced` | One commit of the target against which the core was checked | When a sync has ended and git confirms it, at `/crew sync <name> done`, and without a sync where the member's part of the repository is the same at the target as at a mark (the member's own work came back squashed or rebased, with nothing else changed) |
| `seen` | Up to 8 commits of the member's own folder at which Crew takes the core to know the code | When the onboarding is reported done: the commit the folder stands on then. Later, a commit of the folder that takes nothing away from what the target and your local base have in the member's part |

So the member's own commits never count, and a colleague's commits count until a sync or a `done`, also after the
member's folder got them some other way. Crew does not read the document's text and does not watch it: an edit of
`SERVICE.md` changes no mark.

**What you see.**

| The core is | When | The sign in the second line | The line `core` of the open row | Button |
|---|---|---|---|---|
| behind | The count is 1 or more | `core behind`, in the warning colour | `2 commits behind origin/main` · `1 commit behind origin/main` · `2 commits behind main (local)` | `sync` |
| up to date | The count is 0 | none | `up to date`; `up to date at the last fetch` where the target is on a remote and was not fetched in the last 25 minutes | `sync` only where the branch is behind and a merge would change a file |
| never checked | The member has no mark: after a change of its base, when git knows none of its marks any more, or when git could not name its folder's commit at the onboarding | `core ?`, in the warning colour | `never checked` | `sync` |
| sync ordered | You ordered a sync, and nothing was sent yet | `sync ordered` | `sync ordered` | `no sync` |
| syncing | The sync was sent with a run, or that run has ended and git is asked | `syncing` | `syncing` | none |
| not known | Git did not answer the count | none | `not known` | none |

There is no line `core`, no sign and no button for a custom member, for a member without a copy or without a base,
where the base names no branch of the repository, for a member whose onboarding is not reported done, and while a
question to git only waits its turn. After a change of the base (`/crew set <name> base=<branch>`) there is no
button while the member's folder still stands on the branch it stood on then: that branch was cut from the old
base, and a sync would merge the new base into it. Its next order starts a branch from the new base. A member that
is paused while its sync is ordered goes on reading `sync ordered` for as long as that lasts.

**Two ways to say yes, and what each costs.** The button asks once: `Sync payments? It merges origin/main into
crew/payments/W-3 and corrects its core.` (where the branch is not behind: `Sync payments? It corrects its core for
origin/main.`). Behind the name of a target on a remote that was not fetched in the last 25 minutes stands when it
was: ` (fetched 3 d ago)`, ` (never fetched)`. The answers:

| Answer | Typed | What happens | What it costs |
|---|---|---|---|
| `now` | `/crew sync payments` | The office starts a run for the member, as it does for urgent mail, with no mail of its own. It answers `payments: sync ordered`, or `payments: syncs when its run ends` for a member that is working | A run of its own. On a cold seat that is the price of its next prompt, and where the row knows that price the answer reads `now · from ~$3.68` and the office answers `payments: sync ordered · from ~$3.68` |
| `with its next mail` | `/crew sync payments later` | Nothing is started. The sync rides the next mail the member gets anyway. `payments: sync ordered for its next mail` | The few tokens of its text, in a run that is paid for anyway |
| `no` | | Nothing. A dialog you close and a text of your own are a `no` too | Nothing |

Where no run of the member can start now, the answer `now` is left out and the question ends with the reason:
`Sync payments? It merges origin/main into crew/payments/W-3 and corrects its core. It is paused: the sync rides its
next mail.` The other reasons read `It is at its spend limit`, `It is in error`, `Its window is open` and `It is
open in another terminal`. Nothing of a sync ever starts a run that you did not ask for with `now`. The typed
commands do not ask: typing the name is the yes.

**What the member is told.** The office writes the sync into the mail as a part of its own, in front of the
messages. No model is asked to write it:

```
[crew] The boss asks for a sync. Do this first.
origin/main, which your work is cut from, is at commit 9f8e7d6c5b4a39281706f5e4d3c2b1a098765432. Merge it into the branch you are on: git merge 9f8e7d6c5b4a39281706f5e4d3c2b1a098765432. Do not rebase and do not fetch: the commit is already here. If the merge cannot be done, take it back (git merge --abort) and say why in the last line you write.
Then correct your service document (C:\Users\you\crew\shop\members\payments\SERVICE.md) where it no longer holds. It was last checked against commit 1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d.
```

Where the same mail brings an order whose branch the member has yet to make, and that branch will hold the commit,
the text asks for no merge: `[crew] The boss asks for a sync. Do this when you have made the branch of your order.`
and then to correct the document. Where the office cannot say that the branch will hold the commit, the mail goes
without the text and the sync stays ordered for the next one.

**When it is done.** When the run that carried the text has ended with a result, the office asks git in the
member's copy whether the folder's commit holds the commit the text named (and, if not, whether the branch the
folder stood on does). One yes is a yes: that commit becomes the mark `synced`, the sign goes, and nothing is said.
Two times no, and you read

```
payments: sync not done: its branch lacks origin/main (9f8e7d6) · it said: <the last line the member wrote>
```

as a toast and a line in the transcript (without `it said` where the member wrote nothing of its own); the marks
stay as they were, the sync is over, and the core still reads `core behind`. A run that ended any other way (it failed, it was cut at the spend limit, you stopped it, its
conversation was lost) makes the sync ordered again, and the next mail gets the text anew. Your `now` buys one
run: once the member's model has answered in that run, no second run is started for the sync, also not after you
resume a member you stopped. It waits for the member's next mail, the row reads `sync ordered`, and `no sync` takes
it back. Only a run that ended before the model answered (it could not be started, the session was open in another
terminal) leaves the order as it was. While git gives no
answer the row reads `syncing`, the question is asked again a minute later, and `off` ends it. The manager is not
woken by any of this.

**`/crew sync <name> done`** costs no run. It is for a sync you told the member yourself, in its own window or
after a merge that needed your hand. The office asks git whether the member's folder holds the target's commit:

| It answers | When |
|---|---|
| `payments: core checked against origin/main (9f8e7d6), on your word` | The folder holds the commit. It becomes `synced`; a sync that was ordered goes too |
| `payments: its branch lacks origin/main (9f8e7d6)` | It does not. Nothing changes |
| `payments is working: say done when its run has ended` | A run of the member is in progress |
| `payments is syncing now` | A sync is sent with a run that has not ended |
| `payments: git does not answer about its core` | Git gave no answer, or the base or the mark changed while it was asked. Nothing changes |

It is also refused with the lines of the table "What a sync is refused with" below, down to the one about a changed
base.

**`/crew sync <name> off`**, and the button `no sync`, take an order back:

| It answers | When |
|---|---|
| `payments: sync taken back` | A sync was ordered and not sent yet, or its run has ended and git has not answered yet |
| `payments is syncing now: stop its run first` | The sync is sent with a run that has not ended |
| `payments: no sync is ordered` | There is none |

Letting the member go and changing its base end an open sync with nothing marked. A clear does not: the new
conversation gets the text.

**What a sync is refused with.** For the button's answers and the typed commands alike:

| You read | When |
|---|---|
| `payments has no core` · `payments has no copy` · `payments has no base: /crew set payments base=<branch>` | A custom member · a member that does not work in a copy · a member hired on no branch |
| `payments: base release/2.5 is not a branch here` · `payments: release/2.5 is gone on origin` | The base names no branch of your repository · the base's branch is no longer on the remote |
| `payments has no service document yet` | Its onboarding is not reported done |
| `payments stands on no branch` · `payments stands on main, not on a branch of its own` | The member merges only into a branch of its own (`crew/payments/…`) |
| `payments: its branch was cut from release/2.5; its next order starts from release/2.6` | You changed its base, and its folder still stands on the branch it stood on then |
| `payments: a sync is already ordered · /crew sync payments off takes it back` · `payments is syncing now` | A sync is open |
| `payments: nothing to sync · origin/main fetched 09:50` (also `fetched 3 d ago`, `never fetched`) · `payments: nothing to sync` · `payments: nothing to sync · origin/main has no file its branch lacks` | The core is up to date · the same for a local base · only the branch is behind, and a merge would change no file |
| `payments: git does not answer about its core` | Git did not answer, or its answer is still on its way (the office does not know yet what the base follows, where the folder stands, or the count) |
| `payments is paused · /crew sync payments later rides its next mail` (and the same step behind `payments: limit reached ($5.00). Raise it: /crew limit payments <usd>` and `payments cannot run: <why>`) | `now` only: the member cannot run |
| `payments: its window is open: close it, then sync. Or tell it there, then /crew sync payments done` | `now` only: its own window, or its session in a terminal, is open |
| `usage: /crew sync <name> [later\|done\|off]` · `no member payments` | Another word, or a second one · no such member |

A member that is working is not refused, and neither is a target that was not fetched lately: the question names
the time, and you decide. What the office answers to a press is a toast; an answer that names a command you can
type is also written to the transcript, since a toast is short and leaves.

**The line `base`, and your own folder.** A sync never touches your own folder: not its files, not the branch it
has checked out, not your local branch `main`. Moving a branch that is checked out in your folder is a checkout in
your folder: files you have open would change under you, and it fails or mixes with changes you have not
committed. So Crew merges nothing there, and tells you instead how old your folder is. Where your local base and
the branch it follows differ, the open row of a member on that base has the line

```
  base     main · 3 behind origin/main · pull in C:\code\payments
```

`main · 2 ahead of origin/main` where you have commits that are not pushed, `main · 3 behind, 2 ahead of
origin/main` for both. The step `pull in <folder>` is there only where your local branch is behind and your folder
has that very branch checked out. The line is no button: it is for you to read, and the pull is yours to make.

**New work starts from the newest commit.** A new work item is cut from your local base, which only your own `git
pull` moves. Where that base is behind the branch it follows, and the branch of the order does not exist yet in the
member's copy, the office adds one line of its own behind the order:

```
[crew] If crew/payments/W-7 does not exist yet, make it from this commit and not from main: git switch -c crew/payments/W-7 9f8e7d6c5b4a39281706f5e4d3c2b1a098765432
```

and where your local base also has commits of its own (a member's work that you merged and did not push):

```
[crew] If crew/payments/W-7 does not exist yet, make it from main and then merge this commit into it: git switch -c crew/payments/W-7 main, then git merge 9f8e7d6c5b4a39281706f5e4d3c2b1a098765432
```

There is no such line for a base that follows no branch of a remote, for a branch that is gone on the remote, for
the onboarding order, where git gave no answer, and for what you ask a member yourself in its own window.

**What it costs to know.** Every question about a core is a short git process that reads git's store: `rev-list`,
`rev-parse` and `merge-base`, never a diff (a diff can start a program the repository's settings name), each 5
seconds at most, never two for one member at a time, and only in the manager's terminal.

| When | What |
|---|---|
| The onboarding of a member is reported done | One process: the commit its folder stands on |
| The commit of a member's folder, of its target or of your local base changed, or its marks did | One look at its core: a handful of those processes, about 20 at most, one after the other; at most one look in 10 seconds for a member |
| A question got no answer | The look is made again after a minute (git did not come back) or after 10 minutes (git answered with an error) |
| A sync's run has ended, and `/crew sync <name> done` | Between 1 and 4 processes |
| A mail that brings an order | One process for each order (does its branch exist), and at most one more where a branch is missing and your local base differs from its target |

A session that only looks (a member's own window, a second terminal on the same office) starts none of them: it
draws what the office stored in `.crew\sync.json`, only while it reads the same commits from the files itself, and
it has no button `sync`. The marks live in the office's books (`.crew\host.json`), with a copy in `.crew\sync.json`.

**Known, and not repaired.**

- The number can be too large. Each of these is ended by one sync or by `done`: the member's work was squashed or
  rebased on the remote together with a colleague's change (one more for each commit of the member); the member
  committed on after its pull request was opened and that was squashed; commits the member made while no office
  looked are on the target when one looks again; the member committed on top of commits of the target that were
  never synced, and that reached the target; a ninth `seen` commit pushed the oldest out.
- The number can be too small: a branch of somebody else that the member merged into its own before that branch
  reached the target counts as known.
- "Git confirms" means that the member's branch names the commit as an ancestor. A `git merge -s ours` satisfies
  that with nothing read, and whether the member really corrected its document is not checked by anybody.
- A hire is still made from the commit of your own folder. A member hired into a repository that is behind reads
  old code at its onboarding, and its row reads `core behind` at once.
- What you ask a member in its own window gets neither the line about the newest commit nor a sync's text: that
  turn is no mail of the office. A sync that is ordered waits for the member's next mail.
- Whether an order's branch exists is asked again for every mail that brings the order, and a `done` you type asks
  git at once, also directly after a question that failed.

**What was run, and what never.** All of it was built and tested against the stand-in machine, whose git answers
what a test declares. Beside that, the look at a core and the questions behind a sync (the code that words and
asks them, called by a small program that plays the office's part by hand) were run against a real git once: git
2.50.1 on macOS, in a folder outside the project, with a bare repository on the same disk as the remote. There the
member's work came back by a merge commit, by a fast-forward, as a squash and as a rebase, each with and without a
colleague's commit beside it, for a whole repository and for a folder of one; a target was pushed over; marks were
pruned; and a repository named a program in each of its settings, hooks and attributes, had a replaced object, or
was a partial clone that lacked a commit. No question started one of those programs or went to the remote.

- No real session ever read a sync's text: whether a model merges, takes a failed merge back, writes its reason in
  its last line, corrects its document, or makes its branch from the commit the line names is not known.
- No real office ever ordered a sync, started a run for one or asked git about one: the office's own cycle, its
  settlement of a run and the mail it builds met only the stand-in machine.
- Nothing was run on Windows: the member's folder inside the repository as git wants it written (with `/`), the
  two variables every question runs with, a copy on another drive.
- No shallow clone was met at all, and nothing of the list above was met through a running office.
- The sign, its colour, the two new lines, the two buttons and the question were never seen in a real terminal.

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

## Your harness: instructions

An **instruction** is a sentence of yours that a seat keeps to until you change it: a rule of the house that you do
not want to repeat in every order. You give it to every seat, to the manager alone, or to the members you name, in
the manager's terminal:

```
/crew instruct all Never change a file under migrations/.    →  instruction 1 · all · 10 tokens
/crew instruct orders,payments Answer the boss in Turkish.   →  instruction 2 · orders, payments · 7 tokens
/crew instructions                                           →  1 · all · Never change a file under migrations/.
                                                                2 · orders, payments · Answer the boss in Turkish.
/crew uninstruct 2                                           →  instruction 2 dropped · orders, payments
```

From then on `orders` and `payments` each read both sentences at the head of their next mail, and the manager and
every other member read the first one. Nobody is woken for it.

**The three commands.**

| Command | What it answers |
|---|---|
| `/crew instruct <all\|manager\|name[,name]> <text>` | `instruction 3 · orders, payments · 40 tokens`: the id the office gave it, whom it is for, and what it costs each of those seats to read (the characters of the text divided by four, rounded up: an estimate that is too low for most languages other than English). The first word is whom: `all` is every seat, the manager too; several names are written with commas and no space. The text is the rest of the line as you typed it |
| `/crew instructions` | One line for each instruction in force, `3 · orders, payments · Answer the boss in Turkish.`, or `no instructions` |
| `/crew uninstruct <id>` | `instruction 3 dropped · orders, payments`. An id is never given a second time |

A team has at most 20 instructions, and one has at most 600 characters. What a command can refuse with:
`usage: /crew instruct <all|manager|name[,name]> <text>`, `no member billing` (a typed name has to be a seat),
`instruction: 640 of 600 characters`, `instructions: 20 of 20. Drop one: /crew uninstruct <id>`, `no instruction 7`,
and `harness.json: <what is wrong>` while your file is not valid (below). In a member's own window the three answer
`the team is run from the manager's terminal`.

**The file.** The commands write `harness.json` in the office folder, and you may edit it by hand instead:

```
{
  "v": 1,
  "instructions": [
    { "id": 1, "for": "all", "text": "Never change a file under migrations/." },
    { "id": 2, "for": ["orders", "payments"], "text": "Answer the boss in Turkish." }
  ]
}
```

It has two keys beside `v`:

- `instructions`: the list. `for` is `"all"`, `"manager"`, one name or a list of names. An entry you write without
  an `id` gets one, and the office writes it into your file. A name that is no member is kept when you wrote it by
  hand (the member may be hired tomorrow) and is shown as `ghost (no such seat)`. A text is kept as plain text: its
  line breaks stay, a tab becomes a space, control characters and invisible characters are removed.
- `hooks`: the list of your hooks. It has a section of its own, "Your harness: hooks", right below this one.

Any other key is an error (`harness.json: unknown key "instuctions"`), so that a misspelled key cannot silently
empty the list. The cost of that rule: you cannot keep a note of your own in this file.

The office is the only reader of your file. It reads it when its size or time changed (it looks every few seconds
while the manager's terminal is open) and before each command that writes it, so a command never undoes your edit.
What is valid it writes to `.crew\harness.json`, its own copy, and that copy is what every session goes by. **A file
that is not valid changes nothing:** the last valid list stays in force and you are told `harness.json: <what is
wrong>` (`not valid JSON`, `entry 2 of "instructions": no text`, `two instructions have the id 3`, …), again each
time you save it and it is still wrong. A file you delete takes every instruction back, and every hook with them,
once it has been gone for ten seconds. Neither file is for a model: the manager's model is refused both, for reading too, and a member is kept
out of the office's files altogether. (One gap is known: a search the manager's model starts in a folder above the file can show
a line of it.)

With no `harness.json` in the office nothing of this section runs: every prompt and every answer is what it was
before instructions existed.

**What a seat reads**, and when. Its whole list, each time the list for that seat changed, and not again while it
stays the same:

```
[crew] the boss's instructions for you (they hold until he changes them)
  1. Never change a file under migrations/.
  2. Answer the boss in Turkish.
```

When the last instruction for a seat is gone, it reads `[crew] the boss took his instructions for you back`.

| Session | How the list arrives | When |
|---|---|---|
| A member's run | At the head of its mail, written by the office | With the next mail the member is woken for. An instruction wakes nobody, and a run that is in progress does not get it: it is news to the member at its next mail. After a run that failed, the list heads the mail again |
| The manager | As context beside your prompt; a batch of team mail the office hands over is headed with it | With your next prompt, or the next hand-over, whichever comes first |
| A member's own window | As context beside your prompt, attached by the member's own session from the office's copy | With the next prompt you type there, also while the manager's terminal is closed (the list is then the one the office last wrote) |

A seat gets its list again after its conversation was cleared or lost, and after a compaction the office knows of:
`/crew compact`, the `compact` button, the `compact at` rule, and one Claude Code made in the middle of a member's
run. When the office compacts a seat that has instructions, it also asks the summary to keep them.

**What it costs.** The tokens of the list, once for each seat each time that seat's list changed (the whole list
again, not the difference), and nothing else. An instruction is never part of the fixed start of a conversation, so
changing one does not empty any seat's cache, and there is nothing to choose between "now" and "later". A seat that
has no mail and no prompt pays nothing until it has.

**What is not covered.**

- **A compaction you type yourself** (`/compact` in the manager's terminal or in a member's window), and one Claude
  Code makes by itself in a terminal you sit at. Nobody sees it, so the seat goes on with whatever the summary kept.
  The list comes back when it next changes, or after a clear.
- **A subagent.** It reads no prompt of the seat, so it reads no instruction. What has to hold for a subagent needs
  a hook (the next section).
- An instruction is a text the model reads. Nothing checks that a seat keeps to it.
- A member's session started by hand without a person at it (`claude -p`) attaches nothing.
- If you type `/clear` in a member's window while a run of that member has not been settled yet, the member can
  read its list twice.
- The manager's seat remembers what each of its last 20 conversations read. One you resume from further back gets
  the list as it is then, and is not told of a list that was taken back meanwhile.

**Never run with a real session.** Instructions were built and tested against a simulated team. Not tried: whether
a model keeps to an instruction that stands in this form (indented text under a line of the office); an instruction
as context beside a prompt in a member's own window; the list at the head of a hand-over to the manager; the row of
four tabs in a pane narrower than 25 columns.

## Your harness: hooks

A **hook** is a command of yours that Crew starts around a tool call of the seats you name. Crew decides where it
runs and for whom. What the command checks is yours: Crew does not read it and brings no hook of its own. An
instruction is a text a model may or may not keep to. A hook is a program, and it runs for a seat's subagents too.

**One example.** You want `orders` and `payments` never to commit without a check of yours. The check is a script,
`C:\tools\check-commit.js`. In the manager's terminal:

```
/crew hook orders,payments guard before Bash node C:\tools\check-commit.js
        →  hook 1 · orders, payments · guard before Bash · node C:\tools\check-commit.js
```

From the next tool call of those two members on, before each of their shell commands, Crew starts
`node C:\tools\check-commit.js`, gives it the call as one line of JSON on its standard input, and waits for it to end:

| The script | What happens | What the member's model reads in place of a result |
|---|---|---|
| ends with 0 | The command runs | (the command's own result) |
| ends with 2, having written `No commit without a ticket.` to its standard error | The command is not run | `Refused by the boss's hook 1: No commit without a ticket.` |
| is broken: the file is gone and `node` ends with 1, `node` is not found, or it runs longer than 30 seconds | The command is not run either | `The boss's hook 1 failed (exit 1), so this is refused.` (or `(could not start)`, `(timed out after 30s)`) |

The last row is what "guard" means: a guard that cannot do its check refuses. You are told once,
`orders: hook 1 failed: exit 1`, so that a broken script does not go unseen.

A script for this example, as a sketch (it was never run through Crew):

```js
// C:\tools\check-commit.js
let text = ''
process.stdin.on('data', piece => (text += piece))
process.stdin.on('end', () => {
  const command = String(JSON.parse(text).tool_input.command ?? '')
  if (!/\bgit\b.*\bcommit\b/.test(command)) process.exit(0)    // not a commit: let it run
  if (/\b[A-Z]+-\d+\b/.test(command)) process.exit(0)           // the message names a ticket
  console.error('No commit without a ticket.')
  process.exit(2)                                               // 2 means no
})
```

**Where the command is started.** Every hook's command is started in the office's own folder, `<office>\.crew`, and
never in the folder the session works in. The session's folder is the model's: a member writes in its repo, and a
shell command moves the session wherever the model says. A word of your command that is no full path is looked for
from the folder the command starts in: a script (`node check-commit.js`), and on Windows the program itself (a bare
`node`). In `.crew` neither model can write, so nothing a model made runs under a name of your command. For you this
means two things:

- **Name your script by its full path**, as the example does. `node check-commit.js` looks for the file in `.crew`,
  does not find it, and the guard refuses: `orders: hook 1 failed: exit 1`.
- **A script that works on the member's repo goes there itself.** Where the session works is the field `cwd` of the
  line the script reads (below).

**Keep a guard's script where no member can write.** A script at a full path inside a member's repo is that
member's to edit, and **Crew does not protect it**: Crew cannot tell a script from any other word of the command.
The example's script lies outside the office and outside every repo.

**The two kinds.**

- A **guard** runs before the tool call and decides whether it is made. It refuses when the command says no, and it
  also refuses when the command fails in any way. A guard after the call does not exist: what ran cannot be refused.
- A **helper** (`help`) runs before or after the call and never refuses. Its "no" is a note the model reads after
  the result, and when it fails the call goes on and one line tells you.

What the command's end means:

| The command | A guard (always before) | A helper before | A helper after |
|---|---|---|---|
| ends with 0 | the call is made | the call is made | nothing |
| ends with 2 | the call is refused; the model reads `Refused by the boss's hook 2: <text>` | the call is made; the model reads `Note from the boss's hook 2: <text>` after the result | the model reads `Note from the boss's hook 2: <text>` after the result |
| ends with another code, cannot be started, or runs longer than its time | the call is refused; the model reads `The boss's hook 2 failed (<reason>), so this is refused.` | the call is made; one line is left for you | one line is left for you |

- `<text>` is the first 500 characters of what the command wrote to its standard error, or to its standard output
  when the standard error shows nothing. Control characters and invisible characters are removed, and every line but
  the first is set in by two spaces, so nothing a command writes can pass for a line of the office. A guard that
  ends with 2 and wrote nothing gives `Refused by the boss's hook 2.`; a helper that ends with 2 and wrote nothing
  leaves no note.
- `<reason>` is `exit <n>`, `timed out after <n>s`, `could not start`, or `input too large` (below). What a command
  that failed wrote is read by nobody.
- Ending with 2 means "no", as it does for Claude Code's own hooks. The exit code is all Crew reads of a decision: a
  script that answers with JSON on its standard output is not understood.

**What the command receives.** One line of JSON on its standard input, with the field names Claude Code gives its
own hooks, so **a script written for Claude Code's `PreToolUse` or `PostToolUse` hooks works unchanged** as far as it does not count on the folder it is started in, and as far as
it reads these fields and answers with its exit code:

```
{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"git commit -m \"x\""},"cwd":"C:\\crew\\shop\\members\\orders\\repo","seat":"orders"}
{"hook_event_name":"PostToolUse","tool_name":"Edit","tool_input":{"file_path":"C:\\crew\\shop\\members\\orders\\repo\\a.ts"},"cwd":"C:\\crew\\shop\\members\\orders\\repo","tool_error":false,"seat":"orders"}
```

- `hook_event_name` is `PreToolUse` before the call and `PostToolUse` after it. `tool_name` is the tool's real name
  (a hook on `Bash` that runs for the PowerShell tool reads `PowerShell`). `tool_input` is the call's input. `cwd` is
  the session's working folder at the call. After the call, `tool_error` says whether the tool reported an error.
  `seat` is Crew's own field: `manager`, or the member's name.
- Nothing else is sent: no session id, no transcript path, and after the call not the tool's result.
- **A guard reads the call whole.** A call that cannot be shown whole (its line would be longer than 4,000,000
  characters, or its input is nested deeper than 32 levels) is refused without starting the guard: `The boss's hook 2 failed (input too large), so this is
  refused.`
- **A helper reads long texts cut.** A text of the input longer than 8,000 characters is cut to that, and the line
  then ends with `"cut":true`.
- The command is started by its words as they are, with no shell, in the office's folder `.crew` (above), with the
  session's environment. Nothing of the tool call is ever put on its command line. In a member's run it inherits the
  run's limits: it cannot push, and a Claude session it starts does no work.

**The three commands**, in the manager's terminal:

| Command | What it answers |
|---|---|
| `/crew hook <all\|manager\|name[,name]> <guard\|help> <before\|after> <tool\|*> <command>` | `hook 2 · orders, payments · guard before Bash · node C:\tools\check-commit.js`: the id the office gave it, whom it is for, what it is, and the command. The first four words are whom (as for an instruction), the kind, when, and the tool; the rest of the line is the command |
| `/crew hooks` | One line for each hook in force, `1 · orders, payments · guard before Bash · match "git commit" · 30s · node C:\tools\check-commit.js` (a `match` and a time limit are shown only when your file sets them), or `no hooks` |
| `/crew unhook <id>` | `hook 2 dropped · orders, payments`. An id is never given a second time |

The command is stored as a list of words and started as it is on every system, so its typing rules are Crew's own
and the same everywhere: spaces separate the words, and a pair of double quotes groups (`"C:\Program
Files\nodejs\node.exe" C:\tools\log.js` is two words). Every other character is itself: a backslash, a single quote,
`$`, `|`, `>`, `*`. There is no pipe and no redirection, because no shell reads the line; a hook that needs one
starts a shell itself (`cmd /c …`, `sh -c "…"`).

`<tool>` is a tool's name as Claude Code has it (`Bash`, `Edit`, `Write`, `Read`, `mcp__github__create_issue`), in
whatever case, or `*`. A hook on `Bash` holds for the PowerShell tool too, since which of the two a seat has depends
on the machine. `*` is every tool but Crew's own five (`mcp__crew__send`, `card`, `work`, `status`, `spend`): a guard
on `*` must not keep a member from reporting to its office, and no hook can be put on one of them.

A team has at most 20 hooks; a command has at most 32 words of at most 1,000 characters. What a command can refuse
with: the usage line (also for a guard `after`, a quote that is never closed and an empty word `""`), `no member
billing`, `hook: mcp__crew__send is one of Crew's own tools`, `hook: 33 words, at most 32`, `hook: word 2 has 1001
characters, at most 1000`, `hooks: 20 of 20. Drop one: /crew unhook <id>`, `usage: /crew unhook <id>`, `no hook 7`,
`hooks cannot be read`, and `harness.json: <what is wrong>` while your file is not valid. In a member's own window
the three answer `the team is run from the manager's terminal`.

**What can only be set in the file.** The commands write the `hooks` list of `harness.json`, beside your
instructions, and you may edit it by hand:

```
{
  "v": 1,
  "instructions": [],
  "hooks": [
    { "id": 1, "for": ["orders", "payments"], "kind": "guard", "when": "before", "tool": "Bash",
      "match": "git commit", "run": ["node", "C:\\tools\\check-commit.js"], "timeoutSec": 30 }
  ]
}
```

- `match`: a text the call must contain for the hook to be started. For a shell tool it is looked for in the command
  line, for a file tool (`Read`, `Edit`, `Write`, `NotebookEdit`) in the file path, for any other tool in every text
  of the input. Upper and lower case are the same, and `\` and `/` are the same, so `migrations/` finds
  `C:\code\orders\Migrations\001.sql`. At most 200 characters. **`match` chooses the calls your command is started
  for; it is no fence.** `git  commit` with two spaces, or `git -C . commit`, does not contain `git commit`. What
  must hold whatever the call looks like is a hook without a `match`, whose script reads the call and decides.
- `timeoutSec`: how long the command may run, 1 to 600 seconds; 30 without it. The tool call waits that long.
- A word that holds a double quote (it cannot be typed), and a name in `for` that is no member yet (a typed one is
  refused; a hand-written one is kept and shown as `ghost (no such seat)`).

An entry holds `id`, `for`, `kind`, `when`, `tool`, `match`, `run` and `timeoutSec` and no other key
(`harness.json: entry 1 of "hooks": unknown key "timeout"`), and nothing of it is repaired. One entry that is wrong
makes the whole file invalid, and then, as for instructions, nothing changes: **the hooks that were last valid stay
in force** and you are told what is wrong. A hook left out would be a guard switched off without a word. An entry
you write without an `id` gets one, and the office writes it into your file.

A hook that you add, change or drop holds from each session's next tool call after the office has written its copy,
in a run that is in progress too. The office writes the copy at once for a command, and within a few seconds of a
hand edit while the manager's terminal is open.

**Where the failure lines go.** A hook that failed leaves one line, `orders: hook 2 failed: exit 3`, and the first
refusal of a guard leaves one too, `orders: hook 2 refused: No commit without a ticket.` (a shell ends with 2 for a
script it cannot read, so a broken guard can look like a refusal). Each is left once for each hook and reason, not
at every tool call.

| Session | Where the line goes |
|---|---|
| The manager's terminal, and a member's own window | A line in that terminal's transcript |
| A member's run | `.crew\harness\<name>.jsonl` in the office (its last 50 lines). The office reads it every few seconds and tells you once for each hook and reason, in the manager's terminal: a toast, a notification and a transcript line |

A helper's note is for the model alone: it is not shown to you.

**The kind decides, never the seat.** Whether a call is refused when a hook cannot do its work depends on the hook:
a guard refuses, a helper lets the call go on. That holds in the manager's terminal too, which otherwise lets a call
through when Crew's own check breaks: a tool you have put a guard on for `manager` or `all` is refused there
instead. And it holds when Crew's own hook code breaks: each session keeps in memory which tools have a guard for
its seat.

When the office's copy of your harness cannot be read at all (a damaged file, or a copy that held hooks and is
gone), a member's tool calls are refused until it can: `The boss's hooks could not be checked for this call; nothing
was run.` The office writes a copy that is gone again at its next look. In the manager's terminal the list that was
last read stays in force.

**Order.** Crew's own rules for the seat first; then your hooks in the order of their ids, and the first refusal
ends it; then Claude Code's own permissions and whatever hooks the repository itself carries for Claude Code. A
helper `after` does not run for a call that was refused.

**Subagents, and a session without a seat.** A hook runs for the tool calls of a seat's subagents too. A session
that holds no seat runs no hook: a `claude` you start yourself outside the office, and a `claude` the manager's
model starts from its shell.

**What it costs.** No model is called and no prompt changes. What a hook costs is its command's time: every hook
that applies starts one process and the tool call waits for it, up to its time limit, before every matching call
(or after it). A hook on `*` starts a process around every `Read`. A helper's note costs its own tokens. A session
that holds a seat also looks at one small folder of the office before each tool call, to see whether your hooks
changed; with no hook nothing else happens.

**With no `harness.json`, or with one that holds no hook, nothing of this section runs**: no command is started, and
every tool call and every result is what it was before hooks existed.

**What is not covered.**

- **The script itself.** See above: a script at a full path that a member can write is that member's to change.
  The rules that keep a member inside its own folder are seat belts against mistakes, not walls.
- **`match`** is a text that is looked for, not a parser of command lines.
- **Other tools that run commands.** A hook on `Bash` stands for the PowerShell tool and for nothing else. A shell
  tool of an MCP server is reached by a hook on its own name or on `*`.
- **A session without a seat**, as said above.
- **The manager's terminal before it has read a list.** When that terminal starts while the copy cannot be read, no
  hook runs there until it can.
- **Your file deleted** takes the hooks back after ten seconds, guards too. Neither model can change or read
  `harness.json`, the office's copy or the files of lines; a person at the machine can.
- **A hook you repaired under the same id** that later fails again with the same reason in a member's run is not
  told to you a second time by the office; the line is still written to the member's file.
- **Not built:** sets of hooks, a row that shows which hooks apply to one seat, a screen for the lines hooks left.

**Never run.** Hooks were built and tested on a simulated machine. No real command was ever started from a real
tool call, on any system. Unknown until one is: whether the words of a command reach the system unchanged, and its
standard input; a command that takes 30 seconds while a tool call waits; a command that ends without reading a long
standard input (if the machine fails such a command, a guard that does not read its input refuses every large call;
it never lets one through); how "could not start" is told from "timed out" on a real system (Crew tells them apart
by the clock); where a real system looks for a program that is named without a path (the reason every command is
started in `.crew`); whether a model reads a helper's note after a result; a subagent's real tool call passing a hook; the
hook rows in a real pane. **On Windows in particular** a first word that is a `.cmd` or `.bat` file (`npm`, `npx`)
may not start from its bare name, because no shell stands between the words and the system: name the program itself
(`node`, a full path to an `.exe`), or start `cmd /c` as the first words.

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
identity, its rules, its open orders and the questions it had not answered yet, the text of its notes (`SERVICE.md`)
and three lines about what its last conversation left (the next section). Its card is a file. In a member's own
window you type `/compact` and `/clear` there; the office follows. `/crew clear` itself starts no session and costs
nothing.

## A new conversation: what a member is given

A member's conversation is **new** when the one before it ended: you cleared the seat (`/crew clear orders`, the
`[ clear ]` button, or `/clear` typed in its window), or Claude Code no longer has its transcript. The first mail
the new conversation reads then begins like this. Here `orders` had finished part of work item `W-3` before you
cleared it, and one order is still open:

```
[crew] left by your last conversation (2026-11-26)
  task     W-3 Add discount codes to checkout
  last     Discount codes are validated in checkout.ts; tests pass
  changed  3 files · crew/orders/W-3 · bff67ce

[crew] your earlier conversation is gone. Your service document and your open orders:
--- your service document
  # orders
  Takes orders and prices them.

#m7 order from manager · W-3
  Now add the tests.

[crew] 1 message

#m9 tell from manager · W-3
  The discount table is in docs/discounts.md.
```

The office writes both parts itself, from what it already has. No model is asked for either.

**The two parts.**

| Part | What it is | Where it comes from |
|---|---|---|
| `[crew] left by your last conversation (<day>)` | Up to three lines: `task` (the work item and the first line of the order), `last` (the first line of the member's last report, or of its last answer), `changed` (how many files git lists as changed, the branch, the commit). The day is the one this was written down on, by your own calendar | The record the office keeps of what each seat last did, the same one the seat's open row in the pane shows. It is copied at the moment the conversation ends |
| `--- your service document` | The text of `members\orders\SERVICE.md`, every line set in by two spaces. The head above it no longer tells the member to read the file again | The file as it is when the mail is written |

A line with nothing to say is left out (`changed` for a custom member, which has no repository), and a part with
nothing to say is left out whole: a member that has not worked yet gets no first part, and a member with no
`SERVICE.md`, or an empty one, gets no second part and reads the head it always read (`[crew] your earlier
conversation is gone; re-read <path>`).

A document longer than 12,000 characters is cut in the middle: its first 6,000 and its last 6,000 characters stay,
and a line between them says what is missing and where the whole text is:

```
--- cut here: 8402 characters are left out. The whole document: C:\Users\you\crew\shop\members\orders\SERVICE.md
```

The 12,000 is the length a file attached to an order is cut at too (`policy.maxAttachChars` in `crew.json`; with 0
no document is handed over). The office reads the document only when it is a plain file at its own place: a link
put there is not followed.

**When the two parts come, and when not.**

| | |
|---|---|
| The first mail after a clear or a lost transcript | Both parts |
| The first mail of a member you have just hired | The document, under `[crew] your conversation is new. Your service document:`, when the member's folder already holds one. Usually it does not: writing it is what the first order asks for. There is no first part: nothing came before |
| That first mail again, after a run that failed | Both parts again. They count as read only once the run that carried them ended well |
| Every later mail of the same conversation | Neither |
| After a compaction, yours or one Claude Code made | Neither. A compacted conversation is not a new one |
| A custom member (`--custom`) | The first part without `changed`, and no document: it has a job file, `JOB.md`, and reads the old head |
| A service that works in your own folder (an office made before members got copies) | The first part. No document: its document is inside your repository, and the office hands over only a document in its own folder |

**In a member's own window.** When the first prompt of a new conversation is one you type in the member's window,
and no mail came first, the member's own session puts the same two texts beside your prompt as context. Your prompt
itself stays exactly as you typed it. The line the window writes for that turn tells the office, so the member's
next mail does not carry the two parts again; this works with the manager's terminal closed, too. If the mail came
first, the window adds nothing. A new conversation that has neither part gets nothing beside your prompt. In the
window a document is cut at 90,000 characters at most, whatever `policy.maxAttachChars` says, because Claude Code
reads one piece of context whole only up to 100,000 characters.

**What it costs.** No model call and no extra run: `/crew clear` stays instant and free, and the parts ride on a mail
or a prompt that was due anyway. The price is the tokens of the document, once for each new conversation: about
3,000 tokens for a document of 12,000 characters (characters divided by four, an estimate), plus four short lines.
The two parts are text of a prompt. They are never part of the fixed start of a conversation, so they do not empty
any seat's cache. No screen shows this price.

**What is not covered.**

- **A plain Claude Code session in your repository** is no Crew member: it gets neither part.
- **Nobody asks you before a member changes its `SERVICE.md`.** The member writes that file, and what it wrote is
  what its next conversation is given.
- **The first part is not a summary.** It is three figures of the books, written by a program. A turn you had with
  the member in its window has no `task`, and `last` is one line.
- The member's fixed rules still say "re-read it when your context is new" about its document, so a model may open
  the file although the mail carried the text. That is one tool call; nothing goes wrong.
- In a member's window the open orders are not shown again: they come with the member's next mail, and that mail's
  head then says `re-read <path>` although the window handed the document over.
- If you type `/clear` in a member's window, and the manager's terminal is closed and opened again before the
  office has followed that clear, the conversation can be given the two parts a second time.
- A seat that was cleared by an older version of the mod and has not run since gets the old head, without the two
  parts.
- A member's session started by hand without a person at it (`claude -p`) attaches nothing.
- The whole file is read before it is cut, and a first mail with a document is not counted when the office decides
  how much mail fits into one run.

**Never run with a real session.** This was built and tested against a simulated team. Not tried: a model reading
the two parts at the head of its first mail; whether it then leaves the file unread; the two texts as context beside
a prompt in a member's own window; a piece of context near 100,000 characters.

## All commands

`/crew` with an unknown word prints the list:

```
init <product> [folder] · open <product|folder> · hire <path> [name] · hire --custom <name> <job> · fire · bring · set · fetch [on|off] · sync <name> [later|done|off] · pause · resume · run · stop · talk · compact · clear · budget · close · limit · spend · instruct · instructions · uninstruct · hook · hooks · unhook · status
```

| Command | What it does |
|---|---|
| `/crew` | Opens the pane (prints the status where no pane can be placed) |
| `/crew status` | The team and the open work items as text. A seat's line ends with its percentage and `warm` or `cold` (`orders · idle · sonnet·medium · $0.42 · 45% · cold`), and the manager's `status` tool answers the same text, so you can ask the manager which seats are cold |
| `/crew init <product> [folder]` | Makes an office and starts its terminal |
| `/crew open [product\|folder]` | Opens an office's terminal; with no name, lists the offices |
| `/crew hire <path> [name]` | Hires a service: a worktree and a member |
| `/crew hire --custom <name> <job>` | Hires a member with no repo |
| `/crew fire <name>` | Lets a member go. Its copy stays on disk; the answer gives the git command that removes it |
| `/crew bring <name> [file]` | Lists, or copies, a file git does not track into the member's copy |
| `/crew set <name> key=value …` | `model=opus`, `effort=high`, `compactat=40`, `limit=5`, `push=on`, `user=on` (load your user settings for it) |
| `/crew set <name> base=<branch>` | Gives a member another base: the local branch of your repository its new work is cut from and its number is counted against. Set by itself. Its next prompt is billed anew, and the answer names the price ("Fetching", The base of a member) |
| `/crew fetch` | Fetches every member's base now, also while fetching is off; answers at once (`fetching 3 repositories`) |
| `/crew fetch off` · `/crew fetch on` | Turns Crew's own fetching off and on (`fetching is off`, `fetching is on`); kept in `.crew\sync.json`. `on` starts a round at once |
| `/crew sync <name>` | Orders a sync of the member's core now: a run of its own in which the member merges the newest commit of what its work is cut from into its branch and corrects its service document (`payments: sync ordered · from ~$3.68`). Typed, it does not ask ("A sync of a member's core") |
| `/crew sync <name> later` | Orders the same with the member's next mail; nothing is started (`payments: sync ordered for its next mail`) |
| `/crew sync <name> done` | Marks the core as checked on your word, after git confirmed that the member's folder holds the commit. Costs no run |
| `/crew sync <name> off` | Takes an ordered sync back (`payments: sync taken back`) |
| `/crew pause <name>` · `/crew resume <name>` | Holds a member, lets it go on |
| `/crew run <name>` | Tries it again now (after a failure; also makes a copy again that is gone) |
| `/crew stop <name>` | Ends its run and pauses it |
| `/crew talk <name>` | Opens the member's own window |
| `/crew compact <name\|manager>` · `/crew clear <name>` | See above; typed, they do not ask |
| `/crew budget <work> +20` | Gives a work item more messages |
| `/crew close <work>` | Closes a work item |
| `/crew limit <name\|manager\|all> <usd\|none\|default>` | The spend limit for a month |
| `/crew spend [month\|last\|YYYY-MM\|all]` | What each seat and each work item cost |
| `/crew instruct <all\|manager\|name[,name]> <text>` | Gives the seats named one more instruction of yours ("Your harness: instructions") |
| `/crew instructions` | Lists the instructions in force |
| `/crew uninstruct <id>` | Drops one |
| `/crew hook <all\|manager\|name[,name]> <guard\|help> <before\|after> <tool\|*> <command>` | Gives the seats named one more hook of yours: a command that runs around their tool calls ("Your harness: hooks") |
| `/crew hooks` | Lists the hooks in force |
| `/crew unhook <id>` | Drops one |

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
| Crew's own fetch: its command, its variables (an empty `GIT_ASKPASS`), paths that git prints as `C:/…` | If a window asks you for something at every round, or `fetch failed` lines keep coming: `/crew fetch off`. The numbers then go by your own `git fetch` ("Fetching") |
| Long paths | Keep the office near the drive's root (`/crew init shop C:\crew\shop`): every copy is a full checkout under it |
| The bar's block characters (`█`, `░`) and the colour of `cold` (`#5f87af`) in the pane | Nothing to set: the word `warm` or `cold` and the percentage are always written beside them, so nothing is lost when a terminal draws them badly |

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
- A member cannot change the git settings a fetch runs by, whatever its `push` setting says. A member's copy shares
  its repository's config with your own folder, and Crew fetches there unattended, as you. Refused, with `These git
  settings are the boss's: remotes, and what a fetch runs by.`: a `git config` command that sets, adds, unsets or
  edits a key under `remote.`, `protocol.`, `http.`, `credential.`, `include.`, `includeif.` or `ssh.`, the keys
  `core.gitproxy`, `core.sshcommand`, `core.hookspath` and `core.alternaterefscommand`, and any key that ends in
  `insteadof`; `git config --edit` whole; and `git remote` with `add`, `set-url`, `rename`, `remove`, `rm` or
  `set-branches`. Reading a setting passes (`git config --get remote.origin.url`, `git remote -v`), and so do `git
  fetch`, `git pull` and a setting for one command alone (`git -c http.proxy=… fetch`). This too is a seat belt: a
  script, or an editor on the config file, gets past it. What holds behind it is Crew's fetch itself: its command
  switches off the repository's hooks and the settings a word can switch off, and Crew does not fetch at all where
  the repository's config names a helper program for the remote (a proxy program for a `git://` address among
  them), a credential helper, or an ssh command that is more than a program and its key (an ssh command in your
  own global config is yours and is kept as it is). "What the repository's own settings cannot start through Crew's fetch", under
  Fetching, lists what is closed and what is not.
- Only you hire, fire, change models, set limits, raise budgets, give instructions and set hooks. The manager's
  model cannot, and cannot edit the team file or the launcher, nor read or change your `harness.json`, the office's
  copy of it, or the lines your hooks left.
- A sync of a member's core is ordered by you alone, with the button or the command: the manager's model has no
  tool for it. Nothing of a sync starts a run unless you answered `now`, and Crew changes no file, no branch and no
  commit of your own folder for it ("A sync of a member's core").
- A guard hook of yours refuses a tool call when its command says no and when its command fails, for every seat you
  named, the manager too ("Your harness: hooks").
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
an idle team runs no session at all. What the office itself starts while the team is idle is git, not a model:
about four short processes for each member's base every 10 minutes ("Fetching"; `/crew fetch off` ends it), and
a handful more for a member whose base got new commits ("A sync of a member's core"). A sync of a core starts a
run only when you order it with `now`.

## Where things are

| | |
|---|---|
| The office | `C:\Users\you\crew\<product>\` (see the folder drawing above) |
| A member's notes | `members\<name>\SERVICE.md` (a custom member: `JOB.md`) |
| The spend log | `.crew\spend\<YYYY-MM>.jsonl` |
| Your instructions and hooks (yours to edit) | `harness.json` |
| The office's checked copy of them (not to edit) | `.crew\harness.json` |
| The lines your hooks left in a member's runs | `.crew\harness\<name>.jsonl` |
| A member's window script | `.crew\open\<name>.cmd` |
| The switch of Crew's fetching, when each base was fetched, each member's number, what was last found about each member's core (the office's, not to edit) | `.crew\sync.json` |
| The exact rules: mail, budgets, wakes, books, limits, copies, windows, the fetch | `docs/PROTOCOL.md` |
| Every module's contract | `docs/MODULES.md` |
| How the office is put together | `docs/HOST.md` |

Comments cite design decisions by an id (`E22`, `D25`, `R11`). The ids are labels only: the rule itself is stated in
the comment or in `docs/PROTOCOL.md`.

## Develop

```
git clone https://github.com/batucodein/claude-crew.git
cd claude-crew
claude --plugin-dir .           # once, then leave the session again
npm run gates                   # claude plugin validate . && tsc -p . && claude plugin test .   (3733 tests)
python3 -I tests/e2e/run.py     # real sessions on three tiny services (they cost real tokens); rewritten for the current build, not run since
```

The one session started with `--plugin-dir` is there for the typecheck: Claude Code writes its type declarations into
`.claude-plugin/types/` when an interactive session loads the mod from the folder, and `tsc` reads them there. They
are not part of the repository. The mod has no dependencies: the typecheck fetches TypeScript 5.6.3 through `npx`,
so there is nothing to `npm install`, and installing the mod downloads nothing but the mod.
