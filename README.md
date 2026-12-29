# Crew

Run a product as a team of Claude Code sessions. You talk to one session, the **manager**. Every service repo has its
own session, the **member** that owns it. Members are woken only when they have mail, do the work in their own copy of
the repo, talk to each other directly, and go back to costing nothing. When you know which service a bug is in, you
open that member's own window and talk to it there, without the manager.

Crew is a Claude Code mod: a plugin whose code runs inside Claude Code and draws its own pane.

**Status.** Crew was built and run with real sessions on macOS, with Claude Code 2.1.321 to 2.1.323. One step there
ran through a stand-in: where Crew opens a new terminal window by itself (after `/crew init` and `/crew talk`), the
scripts it starts were run for real, the window was not. It is written to work on Windows and Linux too. **On Linux
it was never run. On Windows its first real run made the office and stopped at the next step:** the window Crew
opened could not start its script. That is changed, and the changed form has not been run there yet: the section
"On Windows" says what that means for you. Two parts were built after those runs. The manager running
`/crew` commands for you ("Commands in plain words") was run once with a real session on macOS (Claude Code 2.1.353, an
office with no members). Changing Crew from inside a crew ("Change Crew itself") was run on macOS with real sessions
(Claude Code 2.1.355 to 2.1.357): most of it with a scripted stand-in for the model, and two wishes from beginning to
end with the real one. Neither was run on Windows. What a member may do ("What a member may do", "GitHub and Azure
DevOps") is newer than all of these. It was run with the real model on macOS (Claude Code 2.1.357): one member read a
ticket from the MCP server it was given, pushed its branch and opened a pull request; another one without that permission
did its part and said what is left for the boss. `gh` was a stand-in there. How Crew reads commands was compared with
what `gh`, `az`, bash, zsh and PowerShell 7 themselves make of them. No command reached a real GitHub or Azure DevOps,
and nothing of it was run on Windows. Submanagers and what the crew remembers are the newest parts; one day of work was done
with them and the real model on macOS (Claude Code 2.1.358), and nothing on Windows: "What was run" in their sections says
more. The part of Claude Code Crew builds on (plugins with a hooks module) is early access and may change between releases.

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

\* A member hired with `--custom` has no repo: its desk is a plain folder for its files.

The examples on this page use Windows paths. On macOS and Linux everything is the same with `/` paths; the launcher
file is then `open-<product>.command` (macOS) or `open-<product>.sh` (Linux) instead of `.cmd`.

## Install

You need Claude Code 2.1.340 or newer and Git 2.31 or newer (on Windows: Git for Windows, on `PATH`). 2.1.340 is the
oldest one this version was run with. Older ones do not know everything the pane is drawn with, and those up to 2.1.330 do
not load Crew at all: `claude --version` says which one you have, `claude update` brings the newest. The newest is worth it:
up to 2.1.341, when a conversation was compacted in the middle of a member's run, the member's next run began with all of
it again. Crew's own fetch ("Fetching") uses switches of a newer git: on a git that does not know one of them you read
`fetching needs git 2.41 or newer` and everything else works. Only git 2.50.1 was run.

**From GitHub.** At the prompt of a Claude Code session in a terminal:

```
/plugin install crew --marketplace batucodein/claude-crew
```

Claude Code asks `Add marketplace?` (press `y`), then shows the plugin and where to install it: take `Install for
you (user scope)`, and `/crew` is in every session. From a shell the same line with `claude` in front asks nothing:
`claude plugin install crew --marketplace batucodein/claude-crew` adds the marketplace and installs at the user
scope. A session that is not on a team is left alone: a few environment reads and one look into Crew's registry at its
start, and the one command.

**To update a Crew installed this way**, leave the manager's terminal and every member's window, then from a shell:

```
claude plugin marketplace update claude-crew
claude plugin update crew@claude-crew
```

and start the office again with its launcher. An installed copy changes only when Crew's version number was raised.
Both lines were run on macOS (Claude Code 2.1.358, with the marketplace in a folder): an office made with 0.1.0 went on
with this version, with the same members and conversations. They were not run on Windows yet. A clone is updated with
`git pull` in its folder.

This is version 0.2.0. Two things are new. A **submanager** leads the services of one module, between the manager and its
members, when you want one ("Submanagers"). And the crew **remembers**: what a member found out, what the team shares and
what was decided is kept as text files and given to each new conversation ("What the crew remembers"). An office made with an
older version goes on with the same members and conversations. 0.1.7 gave the pane its look: all members in one screen, whoever
needs you first, and the details of one beside or under them ("The pane"). Since 0.1.6 you can turn off the questions that stand before the manager's commands ("Commands in plain
words", Turning the questions off); until you do, a crew asks as before. 0.1.5 was the first in which a member that you
let go takes its files with it, `/crew delete` removes a whole crew, and every
command that deletes something asks first ("Let a member go, or delete a crew"). 0.1.4 was the first in which you say
what each member may do ("What a member may do"), 0.1.3 the first with a member that changes Crew itself ("Change Crew
itself"), 0.1.2 the first in which the manager runs `/crew` commands for you ("Commands in plain words"). After an
update, a conversation of the manager that began before it is given the new rules once, with your next prompt. What an
update changes for the members of an older office stands under "What a member may do".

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
├─ crew-back.cmd                     only when a changed Crew does not start: takes the last change out, one per run
├─ crew.json                         the team file (settings are yours to edit; members come and go by command)
├─ harness.json                      your instructions and hooks for the seats (only once you gave one; see "Your harness")
├─ crew.bak.json                     the office's own copy of the team file
├─ ARCHITECTURE.md  cards\  work\    what the manager and the members write: the map, one card per member, the work items
├─ .crew\                            the office's books: spend\2026-11.jsonl, open\orders.cmd, harness.json (its checked copy of yours), …
├─ manager\                          the manager's terminal starts here
└─ members\
   └─ orders\                        one folder per member
      ├─ SERVICE.md                  what the member wrote about its service
      └─ repo\                       the member's copy of your repo (a git worktree, see "Hire")
```

### After a restart

Double click `open-shop.cmd`. It enters `manager\` and continues the manager's conversation; the team is back with no
command. The file holds this (the office writes in the `claude` it found, the conversation's id and, when the mod is
loaded from a folder, that folder; an installed mod needs no `--plugin-dir` in the second block). The first block is
for an office that runs a changed Crew, which lies in `.crew\live`; without one the second block runs:

```
@echo off
chcp 65001 >nul
cd /d "%~dp0manager" || (echo Crew: no manager folder beside this file & pause & exit /b 1)
if exist "..\.crew\live\hooks\hooks.json" (
call "C:\Users\you\.local\bin\claude.exe" --resume <id> --plugin-dir "..\.crew\live"
if errorlevel 1 call "C:\Users\you\.local\bin\claude.exe" --session-id <id> --plugin-dir "..\.crew\live"
if errorlevel 1 pause
exit /b
)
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

Closing the manager's terminal stops the team. Nothing runs behind your back. There is one exception: after the left
arrow at an empty prompt the team goes on in the background until you stop it ("The left arrow", below "Keys").

## Hire

In the manager's terminal, one hire per service. Type full paths: a relative path is read from `manager\`.
You can also say it to the manager ("hire C:\code\shop-orders as orders"): Crew asks you
`Run /crew hire C:\code\shop-orders orders?` before anything is made ("Commands in plain words").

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
nobody at the prompt, and whatever would still ask is refused at once. What you allowed a member by name is let through
in its plain form ("GitHub and Azure DevOps" says which form that is). Read
"What a member may do" and "Rules it enforces" before the first hire.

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
- Merging stays yours: `git merge crew/orders/W-3` in your own folder is the whole hand-over. A member cannot push, open
  a pull request or merge one, unless you allow it (`/crew allow orders pr`; "What a member may do").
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
`members\backlog` and its job is the text you typed. It uses none of your MCP servers and connectors until you assign
one, so `backlog` above needs `/crew allow backlog "mcp:claude.ai Linear"` ("What a member may do").

### Bring files git does not track

A worktree has no `.env` and no other file that git does not track. None is copied by default; you bring the ones you
want:

```
/crew bring orders            →  orders · not in its copy: .env, .env.test
/crew bring orders .env       →  orders: brought .env
```

The file is copied, never linked, and its name is kept in `crew.json`, so a copy that has to be made again gets it
again.

## Let a member go, or delete a crew

Both are for good: nothing brings the files back. To only stop a member for a while, type `/crew pause orders`.

### One member

`/crew fire orders` lets the member go and deletes its files. Crew looks first what would be lost, and asks:

```
Fire orders and delete its files. Are you sure?
This deletes its copy of C:\code\shop-orders, its notes, its card and its conversation.
Not committed, will be lost: c.txt, src/x.ts
Ignored by git, lost too: data.db, node_modules/
Branch crew/orders/W-3 stays in your repository: 2 commits are only there.
Branch crew/orders/W-2 goes: its commits are also elsewhere.
Your own folder is not touched.
  Cancel / Fire
```

`Cancel` stands first, so Enter alone deletes nothing. Said to the manager ("let orders go") it is the same question. The
answer is one line: `orders was let go · its files are deleted · branch crew/orders/W-3 stays in C:\code\shop-orders`. A
large copy takes a while. Then the command answers `orders: not done yet · a line says how it ended`, and you can go on
working.

| Deleted | Stays |
|---|---|
| Its folder `members\orders`: the copy of your repository, `SERVICE.md`, whatever git ignores there, and anything else that lies in that folder | Your own folder of the repository with every file, branch, remote and setting in it |
| The entry of its copy in your repository (`git worktree list`), and a branch of its whose commits are also somewhere else (in another branch of yours, on the server, in a tag) | A branch of its with commits that are nowhere else. The question and the answer name it |
| Its card, its notes, its mail, its window script, the texts of its first order | The texts of work items, what it shared of its notes, its lines in `/crew spend`, and its name: a name is not used twice (that of a submanager can be) |
| Its conversation, with what Claude Code keeps for its folders | Your own conversations in your own folder |
| Your instructions and hooks that are for this member alone | Those for several members, without its name |

- The question has a line for everything that is nowhere else: files that are not committed, files git ignores, commits on
  no branch or only in a submodule, files that somebody put beside the copy. Where Crew could not look, the line is
  `What is not committed is not known.`
- A member at work is stopped first; the question says so. A member whose window is open is not let go: close the window.
- When something new would be lost since you were asked, nothing is deleted and you are asked again.
- The folder is moved aside in one step before anything is deleted. When that is refused (on Windows a folder cannot be
  moved while a program has something in it open), nothing was deleted, the member stays, and the answer says what to
  close.
- A deletion that is cut off in the middle, because the terminal was closed, is finished at the office's next start.
- **A member you let go with version 0.1.4 or older** left all its files. Type `/crew fire <name>` once more: Crew finds
  what is left, asks, and deletes it.
- The conversation is deleted by Claude Code's own command. A Claude Code that does not know it yet leaves the
  conversation, and the answer names the line to run after an update.

### The whole crew

`/crew delete shop` deletes the crew: every member as above, the conversation of the manager, the office folder, and what
Crew itself has noted about it. You type it yourself, in a terminal that has nothing to do with that crew, with the crew
closed. A program cannot delete the folder it stands in, so in the manager's terminal the answer is the line to run:

```
shop cannot be deleted from inside its own folder. Close this terminal, open a new one and run:
claude "/crew delete shop"
```

There Crew looks what would be lost, and asks:

```
Delete the crew shop and all its files. Are you sure?
This deletes C:\Users\you\crew\shop: 3 members (orders, payments, backlog), their copies and notes, all conversations,
ARCHITECTURE.md, the work texts, your instructions and hooks, the cost history.
orders · not committed, will be lost: c.txt · branch crew/orders/W-3 stays in your repository: 2 commits are only there
Branches of members whose commits are also elsewhere go too.
Other files in this folder stay: notes.txt
Your own folders and branches are not touched.
  Cancel / Delete
```

- Files in the office folder that Crew did not make are named, and stay where they are. There is no answer that deletes
  them.
- It is refused while the crew is open anywhere: its terminal (also for a minute after it was closed), a member's window,
  or a conversation of the crew in any other terminal.
- Cut off in the middle, `/crew delete shop` goes on, without a second question. Until then `/crew init` and `/crew open` do
  nothing in that folder.
- **You deleted the folder of a crew by hand?** Its conversations are still there, and Crew still knows where it was. Type
  `/crew delete shop`: it says that the folder is not there, asks, and clears up what is left. When the name is not known
  any more, the answer names the folders that are gone, and you give one of them in place of the name. Your repositories
  may still list the copies then (`git worktree list`); `git worktree prune` in the repository takes them out.
- Two crews can have the same name in different folders. Then the answer names both, and you give the folder:
  `/crew delete C:\Users\you\crew\shop`.
- What you had changed in Crew itself stays: it counts for all your crews ("Change Crew itself").

**What was run.** All of this in real sessions on macOS (Claude Code 2.1.358, a stand-in for the model), with real
repositories: submodules, a second working tree, folders without write permission, a link into a folder outside. Nothing of
it was run on Windows or Linux. On Windows the danger is a link: a command that follows it would empty the folder it
leads to. So the first deletion of a session tries a small one there, a link to a folder with one file in it, and
looks whether that file is still there. When it is not, Crew deletes nothing on that computer and names the folder.

## What a member may do

A new member changes files in its own copy and runs programs there. It pushes nothing, opens no pull request, and uses
none of your skills, MCP servers and plugins. You give each member what it needs, by name.

**One example.** You tell the manager: *"orders may open pull requests and use the GitHub server"*. The manager runs
`/crew allow orders pr mcp:github`, and Crew asks you once:

```
Run /crew allow orders pr mcp:github?
orders may then: open, change and comment on pull requests · push its own branches, never with force (pr needs it) ·
read pull requests, issues, work items and pipelines (pr needs it) · MCP server github
MCP server github: every tool of it that no permission covers
its tools go with every prompt
its next prompt is billed anew (~$1.44)
```

You choose `Run`. From its next start `orders` can run `git push -u origin crew/orders/W-3` and `gh pr create`. `gh pr
merge` is still refused for it. `payments` can do none of this.

### The permissions

The list is fixed, and it is the same for GitHub and Azure DevOps. "At the start" is what a member has until you say
otherwise.

| Permission | The member may | At the start |
|---|---|---|
| `edit` | change files in its own copy | yes |
| `run` | run commands and programs | yes |
| `push` | push its own branches (`crew/<name>/…`), never with force | no |
| `push-any` | push to any branch, with force, delete branches, push tags | no |
| `read-remote` | read pull requests, issues, work items and pipelines | no |
| `pr` | open, change and comment on pull requests | no |
| `merge` | approve and merge pull requests | no |
| `issues` | create, change and close issues and work items | no |
| `pipelines` | start, stop and repeat pipelines | no |
| `publish` | publish releases and packages | no |
| `admin` | change repository settings, secrets and policies, and run what Crew does not know | no |
| `web` | search the web and read pages with Claude's own tools | only a member without a repository |
| `agents` | start helper agents | only a member without a repository |
| `settings` | load your personal Claude Code settings | no |

Some need others. `pr` is of no use without `push` and `read-remote`, so `allow` gives them along and says so. `merge`,
`issues`, `pipelines` and `admin` need `read-remote`; `push-any` holds `push`.

To GitHub a pull request is an issue too: with `issues` a member can also comment on, rename, close and reopen a pull
request by its number.

### Skills, MCP servers and plugins

A member can use none that you did not assign to it, whatever is installed on your computer and whatever its repository
brings.

| You type | The member may use |
|---|---|
| `skill:release-notes` | One skill of yours |
| `skill:docs-kit:changelog` | One skill of a plugin, and nothing else of that plugin |
| `mcp:github` | One MCP server, by the name `/mcp` shows |
| `"mcp:claude.ai Linear"` | One connector of claude.ai. A name with a space stands in quotes |
| `plugin:docs-kit` | A whole plugin: its skills, commands, agents, hooks and servers |
| `mcp:*` | Every one you have; the same with `skill:*` and `plugin:*` |

The skills of a member's own repository and those built into Claude Code (`skill:code-review`) are assigned the same
way. `/crew catalog mcp` lists your servers, `/crew catalog <word>` every name with that word in it. The definition of
a server stays in your own file: Crew points Claude Code at it and copies no password. A tool of a server goes with
every prompt of the member, so a server costs tokens also while it is not used.

### The four commands

```
/crew permissions                    →  orders · may push, read-remote, pr, mcp:github · refused merge 2×
                                        payments · nothing given
/crew catalog changelog              →  skill:docs-kit:changelog · plugin docs-kit · docs
/crew allow orders issues            →  orders may now: create, change and close issues and work items
/crew deny orders push               →  orders may no longer: push its own branches, never with force · open, change
                                        and comment on pull requests (needs push) · still: read-remote
```

- `/crew permissions orders` lists everything about one member: every permission with yes or no, its skills, servers and
  plugins, the server its repository lies on, and what it was refused.
- `/crew catalog` lists the permissions; with a word, the permissions and names that hold it, where each comes from, and
  who has it.
- Several members in one line, with a `/` that stands alone between them: `/crew allow orders pr / payments
  skill:release-notes / docs web`. You are asked once.
- `all` is every member, and whoever you hire later. It is not `crew-dev`, the member that changes Crew itself; what
  you take from `all` is taken from `crew-dev` too.
- `everything` is the whole list and every skill, server and plugin: `/crew allow orders everything`. `/crew deny orders
  everything` takes all the member has beyond its start, and the answer names it. It gives nothing back: an `edit` you
  had taken stays off.
- You typed `/crew allow` yourself: nothing is asked. Said to the manager, `allow` asks first and `deny` runs at once,
  because it opens no door.
- **When it holds.** What you take away is refused within 30 seconds, also in a run that is under way. Your settings and
  the hooks of a plugin stay in a session until it ends. What you give often needs a new start of the member: a tool, a
  skill, a server, a plugin, a permission to push, the first permission on the server. If the member is at work or its
  window is open, the answer says `from its next run`, or `its window is open: close it and open it again`.
- The member is told what it may do, once, at the head of its next mail, and again when it changes.
- One name of something wider cannot be taken alone. `/crew deny docs skill:docs-kit:changelog` for a member that has
  the whole plugin answers with the way: `docs has docs-kit:changelog with plugin:docs-kit · /crew deny docs
  plugin:docs-kit, then allow the ones you want`.

**The tab `Permissions`** of the pane (under `Rules`) has one row for each member. Enter opens it: one line for each permission with
`[x]` or `[ ]`, then its skills, servers and plugins by name, then `Add a skill`, `Add an MCP server` and `Add a plugin`.
Enter on a line switches it at once and asks nothing. Enter on the same line right after that takes back all that the
first one gave. What is off is dim, so what the member has stands out. In a narrow pane a line goes on under itself:

```
orders ×

[x] open, change and comment on pull requests
[ ] approve and merge pull requests · refused 2×
[ ] change repository settings, secrets and
    policies, and run what Crew does not know
```

Enter on `Add a skill` opens the list of your skills, 20 at once, and scrolls it into view. Enter on a name gives it, and
the name stays where it is, now with `[x]`. So a second Enter takes it back, and Tab goes to the next name.
A name that you take away stays too, with `[ ]`. The lines are put in order when you open or close the member or a list.
`More` and `Back` keep the keyboard, so you can press Enter again to turn the next page.

A member's row shows at most three lines of skills; `+12` at the end says how many more there are. What you give while
the member's own window is open may work there only once you close that window and open it again: until then it reads
`from next start`, also after you closed and opened the manager's terminal.

### When something is refused

`orders` has `pr` and tries to merge. The command does not run, and its model reads:

```
You may not approve or merge pull requests here. Do the rest, and say in your report what is left for the boss.
```

It goes on with its work. You see the refusal in four places:

| Where | What |
|---|---|
| Your terminal, at most once a day for each thing | `orders was refused: approve and merge pull requests (gh pr merge 12)` |
| The pane | The line `Refused` in the details of the member, and its row in the tab `Permissions` |
| `/crew permissions` and `/crew status` | `refused merge 2×`. `/crew permissions orders` adds the command and when: `refused: merge (gh pr merge 12) 2× · 6m ago` |
| The manager, under the member's report | `[crew] refused to orders: merge (gh pr merge 12) 2×` |

Give it with `/crew allow orders merge`, or say no for good with `/crew deny orders merge`: both take the line away. It
also goes by itself after 14 days.

`Claude Code's own check` in the place of a permission means that Claude Code refused the call, not Crew. No permission
opens that; "GitHub and Azure DevOps" says how a command has to stand so that Claude Code is not asked.

### What it is not

- It is a seat belt, not a wall. A script the member writes can reach whatever your shell can. Once a member may do
  anything on the server, its programs can reach your login, and Crew's reading of its commands is what keeps the rest
  apart. The wall is the login itself.
- A member without `edit` that still has `run` can change files with a program. Take both from a member that only reads:
  `/crew deny docs edit run`.
- `web` is Claude's own two tools. `curl` is a program, so it comes with `run`.
- A server you assign is let through whole: whatever its tools can read and send, the member can. Only the tools of
  GitHub's and Azure DevOps' own servers are told apart, by their names: with `mcp:github` and without `merge`, its
  tool for merging is refused.
- A skill of the member's repository, or one built into Claude Code, runs when you type it yourself in the member's
  window (`/code-review`), assigned or not. It is your word.
- The programs of GitLab (`glab`), Bitbucket and other servers are not read. `git push` is judged there too.

### If your office is older than this

`/crew set orders push=on` was one switch for everything on the server. A member that has it keeps all nine permissions
from `push` to `admin`; typed now, `push=on` gives `push` alone, and `push=off` takes all nine. `mcp=on` and `user=on`
are still understood as `mcp:*` and `settings`.

A member without a repository used to load all your servers, settings, skills and plugins by itself. It does not any
more. You are told once for each such member, with the command that gives them back:

```
notes no longer has your MCP servers, settings, skills and plugins · /crew allow notes mcp:* settings skill:* plugin:*
```

The first prompt of every member after the update is billed anew, since the rules members are started with changed. The
pane shows them `cold`.

## GitHub and Azure DevOps

Crew itself needs neither service and no program of theirs: it fetches with plain git, with the login your git has
stored. A member that may do something on the server uses these:

| | GitHub | Azure DevOps |
|---|---|---|
| On the computer | `gh`, signed in (`gh auth login`), or an MCP server of GitHub | `az` with its extension `azure-devops`, signed in (`az login`, `az extension add --name azure-devops`), or an MCP server of Azure DevOps |
| A pull request | `gh pr create` | `az repos pr create` |
| A comment on it | `gh pr comment` | `az devops invoke --area git --resource pullRequestThreads …` (`az repos pr` has no word for it) |
| A merge | `gh pr merge` | `az repos pr update --status completed` |
| An issue, a work item | `gh issue create` | `az boards work-item create` |
| A pipeline | `gh workflow run`, `gh run rerun` | `az pipelines run` |

**For a push** git has to find a login by itself, on either service. On Windows Git Credential Manager keeps it. Push
once from your own folder and sign in there: nobody sits at a member's run, so it opens no sign-in window and asks for
no password. An SSH key works too, as long as it needs no passphrase typed.

**How the command has to stand.** A `git push` you allowed, and the common commands of `gh`, `az repos`, `az boards`
and `az pipelines`, run without Claude Code's own check when such a command stands on a line of its own, at the top of
the member's repository. `git add`, `git commit` and the like may stand in front of it. The member is told so. Anything
else is judged by Claude Code, and in a run its question is a refusal: a command in the middle of a script, a text sent
from a file (`--body-file`), another repository (`--repo`, `--org`), `npm publish` and its like, and every such command
of a member without a repository.
**On Azure DevOps that includes the comment on a pull request**, because `az devops invoke` sends a file. If comments
are refused there, assign an MCP server of Azure DevOps: its tools are let through.

Crew reads which of the two a repository lies on from the address of its remote. `/crew permissions orders` shows it,
and a member that may do something there is told which commands to use. The permissions mean the same on both.

**Not run:** no command of `gh` or `az` that writes was ever run by a member against a real server, and Azure DevOps was
never tried at all. How Crew reads these commands was held against what the programs themselves (`gh` 2.88.1, `az` with
its extension `azure-devops` 1.0.13) asked a stand-in for the server for.

## Work

Ask the manager in plain words: *"Add discount codes to checkout."* It finds the affected services, writes a plan and
a contract, and sends each member an order. They build on their branches, ask each other what they need, and report.

## Submanagers: a lead for each module

Only when you want them. A crew without submanagers works as it always did, and nothing of this section happens in it.

**One example.** Your shop has 20 services in four modules. The module billing is `payments`, `invoices`, `refunds` and
`tax`, and most wishes about money touch two or three of them at once. You give them a lead:

```
/crew submanager billing payments,invoices,refunds,tax

billing leads payments, invoices, refunds and tax. It costs nothing until its first work.
```

`billing` is a session of its own, and it stands between the manager and the four. You say to the manager: *"split
refunds by line"*. Then this happens:

```
you ──► manager ──► billing ──► payments   "payments: …"        each works in its own copy
                       │   └──► invoices   "invoices: …"
                       ▼
        reads the code where the two results meet; what does not fit goes back
                       ▼
        one report to the manager, with the first line of each member's own report under it
```

The manager gives one order and reads one report. What you typed goes along with the order to the submanager and with
each order it gives (a member reads the first 600 characters of it), so nobody works only from a retold version of your
wish.

**When it pays, and when not.** Work that goes through a submanager costs at least two runs more, on a strong model: one
to split it and one to check it. It pays where one wish often touches several services of a module. For a wish about one
service it brings nothing, so the manager orders that member itself, as before. Many members alone are no reason for
one: the list of 45 members, which the manager reads, is about 1,400 tokens.

**Who does what:**

| | |
|---|---|
| You | Talk to the manager as before. Or open the submanager's own window (`/crew talk billing`) and give it work there: Crew opens a work item with your words, and the manager reads one line about it. Close that window when you have given the work: as long as it is open, the reports of its members wait, and after a quarter of an hour their questions go to the manager |
| The manager | Orders the submanager where a wish touches two or more services of its module. For one service it orders the member. An order to a second member of the same module in the same work item is refused, with the way: order the submanager |
| The submanager | Splits, orders its own members, answers their questions, reads their code, checks that the parts fit, reports. It passes on what it cannot decide |
| A member | Works as always. It reports to whoever gave it the work, and asks there |

**What a submanager may do.** It reads the copies, the documents and the notes of its members, and the work items it has
a part in. It writes in its own folder and in `work\W-3\modules\billing\`, the files that go with its orders. It has no
shell and changes no code. It starts on opus with effort high (`/crew set billing model=…` changes that). What a member
may be allowed, it may be allowed too, with `/crew allow billing <permission>`: from then on it stands in the tab
`Permissions` of the pane. Its own document is `members\billing\MODULE.md`: who does what in the module, how the work runs through,
what others get. It writes that before it splits its first order.

**Members change their places** as you like, one at a time or several. Say your crew has a second submanager, `sales`,
and `orders` stands under it and works on W-3, which `sales` gave it:

```
/crew move orders billing          orders stands under billing. W-3 stays with sales: /crew hand orders W-3.
/crew move tax,cart manager        tax and cart stand under the manager.
```

What a move does, and what it leaves alone:

| | |
|---|---|
| New work | Comes from the new lead from now on |
| Work that runs | Stays with whoever gave it until it is reported. `/crew hand orders W-3` moves this one piece to the new lead: its report and its open questions go there, and everybody concerned reads one line |
| The member's conversation, copy, branches, card, permissions | Stay as they are |
| Notes and decisions | From now on the member reads the notes and decisions of the new module. It also goes on reading those of the old module for as long as it has work from there ("What the crew remembers") |
| There and back again before its next mail | Nobody is told anything |

Nobody is woken for a move, and no run is stopped. Each seat reads where it stands with its next mail.

A new service can stand under a submanager from the start: `/crew hire C:\code\shop-refunds refunds --under billing`.
The submanager is told of it once the new member has learned its repository.

**To let a submanager go:** `/crew fire billing`, or `/crew fire billing sales` when another submanager takes over (else
the manager does). You are asked first, with the names of its members and its open work. Its members stay on the team.
What it gave, the reports and the questions that wait for it, and its open work go to whoever takes over. What it knew
stays as `work\modules\billing.md`, and the notes and decisions of the module stay for those who stood in it.

**When a submanager cannot work** (paused, at its limit, failing, or its own window is open), its members' work goes on.
A question that waits for it goes to the manager after a quarter of an hour, and the manager can order its members
itself meanwhile.

**Where it is kept:** `.crew\modules.json` in the office, each submanager with the names of its members, and a second
copy beside it (`modules.bak.json`). When you change the file by hand and Crew cannot use it, the positions before it hold,
and Crew says so. When neither can be read, the pane says `positions unreadable: <path>` and nobody can be moved until the
file is right again; mail goes on. An older Crew does not know the file and leaves it alone: it treats a submanager as a
member without a repository.

**What it does not do.** There is one level: a submanager leads members, never another submanager. A member stands under
one lead. Crew never makes a submanager or moves a member on its own; the manager can do it when you say so, and Crew
asks you first.

**What was run.** One day of work with the real model on macOS (Claude Code 2.1.358; Sonnet, the submanager on Opus): three
small services, two of them in a module. The submanager split a wish for both, read their code, and reported that a wrong price
was now charged where it had been refused before; the manager repaired its plan. A wish typed in the submanager's own window
became a work item. In the end both services agreed to the cent, and the day came to $1.86 at list price. A crew that was made
with 0.1.7 was updated and then given a submanager, also with the real model: both members, hired before there was such a
thing, did what it ordered and reported to it. Moving members,
handing work over, letting a submanager go, questions that wait, and the windows were run in real sessions with a stand-in for
the model. Nothing of it was run on Windows or Linux.

## What the crew remembers

A conversation ends one day, and what it had understood ends with it. So a member writes down what the code does not
show, one fact in one sentence, and its next conversation begins with that.

**One example.** `orders` finds out why a test fails: the payment provider refuses a difference of one cent, so a
discount has to be rounded for each line. It keeps a note:

```
Discounts are rounded per line, not per order.

why       The payment provider adds up the lines and refuses a difference of one cent.
where     src/pricing.ts · roundLine
for       payments
from      orders · W-3 · 2026-12-26 15:04Z · bff67ce · mail
```

Next month its conversation is a new one, and its first mail has the line `14 Discounts are rounded per line, not per
order. (src/pricing.ts)`. The word `for` proposes the note for others. The manager reads the proposal with its next
prompt and says yes or no. After a yes it is a shared note, `shared 7`. `payments` has it with its next mail, and so has
every other member: a crew without submanagers has one list for everybody. From then on `orders` reads it in that list,
and no longer among its own notes.

**Three kinds:**

| | What it is | Who writes it | Who is given it |
|---|---|---|---|
| **Notes** | What one member found out: a reason, a quirk of a service or a machine, what went wrong and why | The member | That member |
| **Shared notes** | What others need too. There is one list for everybody, and with submanagers one for each module besides | A member proposes it. The manager says yes for everybody's list, a submanager for the list of its module; both can write there themselves | Everybody, or whoever stands in that module |
| **Decisions** | What was decided and has to hold tomorrow | The manager; a submanager for its module | The members it is about |

A decision that you made yourself is kept with your own words in it, and Crew checks that you typed them. No model
replaces or drops it unless you say so again in your own words; you can drop it with `/crew drop decision 3`.

**When it is read.** A new conversation is given all of it with its first prompt: its own notes, the shared ones, the
decisions, newest first, at most 100 lines of each. After that nothing, until something changes: then the shared notes
and the decisions come once more as whole lists, with a mail that was due anyway. Nobody is woken for a note. After a
compaction, and after a `/rewind`, each reader gets its lists again.

**The code is right.** The list of a member's own notes says so to the model, and a note about a file gets a mark when
that file has changed since (`its file changed since`; the pane says `may be old`). The member looks, and writes the
note again or drops it. Crew asks git about that, not a model.

**When a member changes its mind.** It writes a note again or drops it after that note was shared. Then the shared one
is marked `in doubt` until whoever keeps that list says yes or no to the change.

**What you see and do:**

| | |
|---|---|
| The tab `Notes` of the pane | A row for each book: `Shared`, `Decisions`, each member. Enter opens it, Enter on a note opens the whole note with its buttons: `Accept` and `Refuse` for a proposal, `Drop` for any other, and `Share` too for a member's own note that is not shared yet |
| `/crew notes` · `/crew notes orders` · `/crew notes shared` · `/crew notes decisions` | The books and how much each holds; one of them; every shared note, or every decision, those of the modules too |
| `/crew sheet` | What a new conversation of the manager's is given: open work, what waits for it, the modules, decisions, shared notes, proposals |
| `/crew share orders 14` · `/crew refuse orders 14` | Your own yes or no to a proposal. `share` also takes a note that nobody proposed, or one that was refused before |
| `/crew drop orders 14` · `/crew drop shared 6` · `/crew drop decision 3` | Takes one out, after a question. Of a member's own note its writer is told with its next mail; of a shared note or a decision everybody who had it gets the lists anew, without it |

You can also say it to the manager: *"remember that the old codes stay valid until January"*, *"what do we know about
rounding?"*

**What Crew does not do.** No model reads, sorts or sums up notes in the background, and there is no search by meaning:
a note is found because it stands in a list its reader has. A note holds one sentence of 160 characters, a reason and a
place. What looks like a key or a password is refused; that is a seat belt, not a wall. Claude Code's own memory
(`MEMORY.md` of a folder) is not given to the seats of a crew, the manager's included, so that there is one memory and
not two; your `CLAUDE.md` files are read as ever.

**Where it lies:** `.crew\notes\orders\14.md`, `.crew\notes\_shared\6.md`, `.crew\notes\_decisions\3.md`: plain text,
one file for each, written once and never changed. `/crew fire` deletes the notes of that member; what it shared stays.
What was dropped and refused stands in `.crew\notes\state.json`. When a file there cannot be read, the pane says `notes
unreadable: <path>` and nobody is given a list until it can: else what you dropped would come back.

**What was run.** On the day with the real model that "Submanagers" describes, a member kept a note of its own, the submanager
shared one with its module and dropped it when it was no longer so, and the manager and the submanager each kept a decision with
the words that had been typed to them. The manager followed one of them in its next conversation. Proposals, refusals, the mark
of a changed file, and what comes again after a clear, a compaction, a `/rewind` or a run that failed were run in real sessions
with a stand-in for the model. Nothing of it was run on Windows or Linux.

## The pane

`/crew` opens the pane. In Claude Code's fullscreen layout (`"tui": "fullscreen"` in your settings; the layout Crew
was built and run in) it docks at the right of the chat from 110 columns; below that it sits above the prompt. It
opens by itself when the manager's terminal starts and is at least 144 columns wide (110 once you have opened it
yourself and not closed it since).

Drawn from the code at 60 columns, not a capture of a terminal, so the colours are missing:

```
Team  Work 2  Mail  Notes  Rules            $7.92 this month

▌ payments                                        ━━───  44%
▌ Limit reached, $5.02 of $5.00
▌ [ Raise to $10 ] [ Open ]

● catalog   Bash npm test                         ━────  12%
  W-3 List discount codes with thei…  3 behind · core behind
● orders    Edit src/checkout.ts                  ━━───  31%
  W-3 Add discount codes to checkout              up to date

◌ manager   idle                           $2.31  ━────   9%
◌ search    idle · 2 behind                $0.11  ━━━──  62%

Hire: folder
```

In this team every member was hired for a repository of its own, each while its folder was on the branch `main`.

**The team stands in three groups**, with an empty line between them: who needs you, who works, who rests. The sign in
front of a name says its state, and the colour says it once more:

| Group | Signs |
|---|---|
| Needs you | `▌` |
| At work | `●` working · `○` queued · `~` waiting on a colleague · `»` elsewhere (its own window is open) · `×` retrying |
| At rest | `◌` idle · `‖` paused |

- **Who needs you** says why, and carries the button that solves it: `Raise to $10` at its limit, `Retry` after a run that
  failed. `Open` opens the member's own window.
- **Who works** says what it does at this moment, and in its second line on what, and how its branch lies (below).
- **Who rests** has one line: what it spent this month, and only what is not as it should be, such as `2 behind`.
- **The bar and the percentage** say how full the member's context is, against the point where Claude Code itself would
  compact it in the middle of a run (200,000 tokens by default). So 100% is the line you do not want to reach. The
  manager's is against its model's window. The bar is orange while the member is warm and blue once it is cold (below).
- At the right end of the first line stands what the whole team spent this month, also what members spent that are gone
  since.

**One screen for everybody.** Enter on a row, or a click, opens what there is to know of that member. The list stays where
it is: the details stand under it and scroll by themselves, and in a pane of 84 columns or more they stand beside it. With
nobody open, such a wide pane shows the newest mail beside the team.

With many members the list stands closer by itself. First those at rest go into columns, then those at work lose their
second line, then those that need you their buttons (the details have them). So 45 members and the manager stand in a
terminal of 45 lines, with room for the details of one of them:

```
▌ payments  Limit reached, $5.02 of $5.00     44%
▌ fraud     W-5 blocked                       35%

● catalog   Bash npm test              ━────  12%
● orders    Edit src/checkout.ts       ━━───  31%
● billing   Read src/invoice.ts        ━────  21%
● checkout  Edit src/steps.ts          ━━━──  55%
● stock     Bash npm test              ━────  26%
● tracking  Grep parcelId              ━━━──  60%

◌ manager    9%  ◌ imports   59%  ◌ returns   36%
◌ search    62%  ◌ invoices  15%  ◌ sellers   53%
◌ auth       4%  ◌ labels    32%  ◌ stores     9%
◌ cart      38%  ◌ loyalty   49%  ◌ tax       43%
◌ coupons   11%  ◌ media      5%  ◌ wishlist  16%
◌ currency  28%  ◌ metrics   22%  ◌ shipping   6%
◌ delivery  45%  ◌ notify    39%  ◌ pricing   13%
◌ exports   62%  ◌ offers    56%  ◌ accounts  20%
◌ feeds     18%  ◌ partners  12%  ◌ reviews   27%
◌ gateway   52%  ◌ products  29%  ◌ emails    34%
◌ gifts      8%  ◌ profiles  46%  ◌ reports   41%
◌ help      25%  ◌ promos    63%  ◌ crew-dev  48%
◌ images    42%  ◌ refunds   19%

Hire: folder
```

**With submanagers** the list stands by module: who needs you first, with its module behind the name; then the manager and those
directly under it; then each submanager, its row with a line that parts it from the module above, and its members under it.
A submanager whose members work says whom it waits on, and a member that is blocked waits for its submanager, not for you:

```
● orders    Edit src/checkout.ts                  ━━───  31%
◌ manager   idle                           $2.31  ━────   9%

~ billing   waits on payments, invoices ────────  ━────  17%
● payments  Bash npm test                         ━────  12%
● invoices  Edit src/lines.ts                     ━────  28%
◌ tax       idle                           $0.42  ━────   6%
```

**The details of a member:**

```
catalog ×                        [ Pause ] [ Stop ] [ Open ]

Now        Bash npm test
Task       W-3 List discount codes with their products
Last       Discount codes are listed with their products;
           tests pass
Waits      #ca2 ask → orders · W-3

Changed    2 files · bff67ce
           src/list.ts
           tests/list.test.ts
Branch     crew/catalog/W-3 · 3 behind origin/main
           fetched 09:50
Core       2 commits behind origin/main  [ Sync ]
Base       main · 3 behind origin/main
           pull in C:\code\catalog

Context    ━━━───────── 23% of 1M · cold
           next prompt ~$3.68
           [ Compact ] [ Clear ]
Spent      $0.06 this month · $0.31 in all

Model      default (sonnet 5.6) ▾
Effort     default (medium) ▾
Compact at default (30k growth) ▾
Limit      default (none) ▾

May        edit · run · push · read-remote · pr
Skills     release-notes
MCP        github
Refused    merge 2×
Folder     C:\Users\you\crew\shop\members\catalog\repo
Window     C:\Users\you\crew\shop\.crew\open\catalog.cmd
```

| Line | What it says |
|---|---|
| `Now` | What it does at this moment, in full: the row may have to cut it. `idle` or `paused` for a member at rest |
| `Needs you` `Retrying` | In the place of `Now`: why it needs you, or what its last run failed with and when the next try is |
| `Task` | The work item and the first line of the order it works on, or that its last run worked on |
| `Last` | The first line of the last report that run sent (or of its answer, when it sent none) |
| `Owes` `Waits` `Pending` | What it still has to answer or to do, whom it waits on, and how many messages wait for its next run |
| `Changed` | What git said of its copy when that run ended: how many files are changed and not committed (new files count), the short commit, and the first three names. The branch stands there only when the folder is on another one now |
| `Branch` | The branch its folder stands on now, what that is compared with, and when that was fetched (below) |
| `Core` | The state of the member's core, its service document: `2 commits behind origin/main`, `up to date`, `never checked`, `sync ordered`, `syncing`, `not known` ("A sync of a member's core" has the table) |
| `Base` | Only where your local base and the branch it follows differ: `main · 3 behind origin/main · pull in C:\code\payments`, `main · 2 ahead of origin/main`, `main · 3 behind, 2 ahead of origin/main`. It says how old your own folder is; Crew does not change it |
| `Context` | The bar, the percentage and what it is a share of (`12% of 200k`), then `warm 12m` (minutes since its model last answered) or `cold`, and beside `cold` what its next prompt costs |
| `Spent` | This calendar month, and since the hire |
| `May` | What the member may do, and under it its `Skills`, `MCP` servers and `Plugins`, each only where it has some. Enter opens the member in the tab `Permissions` ("What a member may do"). In a member's own window it is text and cannot be pressed |
| `Refused` | What it tried and may not do. Enter leads to the same place |
| `Under` | Whom it stands under. A menu with the manager, every submanager and `new…`, which asks for the name of a new one |
| `Given by` | Only for work of somebody else than whom it stands under: `sales · W-3`, with the button `Hand to billing` |
| `Members` | A submanager's: who stands under it. Enter shows the whole crew as boxes; a tick puts a member there, and taking it away puts it back where it was. Beside a submanager's name stands the button `Fire`: it asks who takes over, where there is another submanager, and then whether you are sure. Its `Spent` also says what its whole module spent this month |
| `Notes` | How many notes it keeps, and how many may be old. A submanager's also says how many proposals wait for its yes; the manager's has the decisions, the shared notes and the proposals. Enter opens the book in the tab `Notes` |
| `Folder` `Window` | Where it works, and the script that opens its window |

A line with nothing to say is left out: a member that never ran has little more than `Now`, `Branch`, `Spent` and `May`; a custom
member has no `Changed`, `Branch`, `Core` and `Base` (it has no repository); the manager has `Branch` when the office folder lies
in a repository, `Context` and `Spent`. The office writes `Task`, `Last` and `Changed` from its own books and two short git
commands when a run ends; no model is asked. A member you cleared keeps the three: they are still what its copy holds.

| Control | What it does |
|---|---|
| `[ Pause ]` | One button whose word follows the state: `Pause` for a free member, `Resume` for a paused one, `Retry` for one that failed. At its limit `Raise to $10` stands there: the next amount |
| `[ Stop ]` | Ends its run and pauses it |
| `[ Open ]` | Opens the member's own window. It is dim while the member works, is at its limit, or has a window already; pressed then, it says which |
| `[ Sync ]` | Only where a sync of the member's core has something to do. Asks once: `Sync catalog? It merges origin/main into crew/catalog/W-3 and corrects its core.` with the answers `no`, `now · from ~$3.68` and `with its next mail` ("A sync of a member's core") |
| `[ No sync ]` | In its place while a sync is ordered and not sent yet: takes the order back. It does not ask |
| `[ Compact ]` | Asks first: `Compact catalog? Its chat history is replaced by a summary.` (`Cancel` / `Compact`) |
| `[ Clear ]` | Asks first: `Clear catalog? It forgets its chat history. Its notes, its card and its open orders stay.` (`Cancel` / `Clear`) |
| `Model` `Effort` | Picked from a list; holds from the member's next wake |
| `Compact at` | `20%`, `40%`, `60%`, `80%`, or `other…`: compact between two jobs once the context is that full |
| `Limit` | `none`, `$1`, `$2`, `$5`, `$10`, `$20`, `$50`, `$100`, or `other…`: the spend limit for the month |
| `Ask` | The manager alone: whether the commands it runs for you ask first, `on` or `off` ("Commands in plain words", Turning the questions off) |

**`default` always says what it is**: `default (sonnet 5.6)`, `default (medium)`, `default (none)`. `Compact at` reads `default (30k
growth)`: without a percentage of its own a member is compacted between two jobs once its conversation has grown by 30,000 tokens. The
defaults stand in `crew.json`.

**The models stand with their numbers** (`opus 5.6`). Crew has no list of its own: it asks the Claude Code that is installed, at the
start, and offers the models your account has. That question starts no model and costs nothing. After an update of Claude Code
the new number shows once a member has run, or when you start the manager's terminal again.

**`other…`** opens a field where you type an amount of your own: `12.50` for a limit of $12.50 a month, `35` for 35%. Enter sets it,
`Cancel` leaves everything as it was. What cannot be set is said, and it stays in the field for you to correct.

The buttons `Compact`, `Clear` and `Sync` ask first. The answer that does nothing stands first, so a second Enter by mistake
changes nothing. The typed commands `/crew compact` and `/crew sync` do not ask, because typing the name is the confirmation.
`/crew clear` asks like its button: the chat history it deletes does not come back. The same three asked of the manager in plain
words ask first, like every command of the manager's that changes something ("Commands in plain words"). With the manager's
questions off, `clear` still asks.

**How the branch lies.** The row of `catalog` above ends its second line with `3 behind · core behind`: the branch it works on
lacks 3 commits of the branch its work is cut from. You see a change a few seconds after the member's model ran `git switch -c
crew/orders/W-3`, and the same after you switched a branch in that folder by hand: nobody has to tell the office. Crew never
switches, pulls, merges or rebases a branch because of it.

- A row names the branch itself only where it is not the one you would expect: a member at work whose folder is not on the
  branch of its task, a member at rest whose folder is not on the branch it rests on. The details always name it whole.
- A branch of the member's own is written short there, because its name stands in the same row: `crew/orders/W-12` reads `…/W-12`
  under `orders`. Any other name is written whole (`hotfix/login`). A branch that is too long loses its start, because the end of
  a branch name is the part that differs. (A member's name that is too long loses its middle: `paymen…svc-1`.)
- A folder that stands on no branch (a detached head, a rebase under way) reads `no branch` in the row and `none · 1a2b3c4` in the
  details, with the first seven characters of its commit.
- At the end stands the sign of the member's **core**, which is its service document (`SERVICE.md`), where there is something
  to say of it: `core behind` (commits reached the branch the member's work is cut from, in the part of the repository the
  member owns, that nobody has yet held against its document), `core ?` (it was never checked), `sync ordered` and `syncing`.
  `core behind` and `core ?` are drawn in your theme's warning colour; the words are always written, so the colour is never the
  only sign. "A sync of a member's core" below says what each means and what you can do.
- Where the row is too narrow, what matters least leaves first: for a member at rest the spend, then the word `idle`, then the
  bar, and only then the number. The details have all of it.
- There is nothing where nothing is known: a custom member (it has no repository), the manager when the office folder lies in no
  repository, and a branch whose name is not one plain visible line. In a repository that keeps its refs in the reftable format
  the branch is not read; such a member's row has the number alone.
- How fast a change shows depends on how often the office looks: every 2 seconds while something moves, every 5
  seconds at rest or while a member's window is open, every 15 seconds once nothing has moved for two minutes. A
  member's own window looks every 3 seconds while its pane is placed. After `/crew run` made a copy again that was
  gone, its branch can come up to a minute late.
- A look costs a few small files for each member (the file `HEAD` of the folder's git data, and for a member with a
  base the files of two refs and one listing of the repository's git folder) and starts no process. Git itself is
  asked once for each folder where that file lies, and again at most once a minute for a folder it does not know.
  So an office that lies in no repository starts one short `git` process a minute for as long as it is open, and so
  does every member's own window.

**Behind and up to date.** The member `payments` was hired while your folder was on the branch `main`, so its
**base** is the branch `main`. Your branch `main` follows `origin/main`. `payments` is then compared with
`origin/main` as this machine last fetched it, and `3 behind` says: `origin/main` has 3 commits that the commit of
the member's folder does not have. That is git's own count (`git rev-list --count`), merge commits included, so a
pull request of 2 commits that was merged with a merge commit reads `3 behind`. `up to date` is the number 0.

| The row reads | When |
|---|---|
| `3 behind`, or `up to date` for a member at work | The base follows a branch of a remote, that branch was fetched at most 25 minutes ago, and the count for the two commits is there |
| `not fetched` | The base follows a branch of a remote, and that branch was not fetched in the last 25 minutes |
| `gone on origin` | Crew's last fetch found that the base's branch is no longer on the remote (`origin` is the remote's own name) |
| `3 behind · local` or `up to date · local` | The base follows no branch of a remote (it follows nothing, or another local branch). The member is compared with the base itself; nothing is fetched for it, and the number is always shown |
| nothing | The count is not there (not counted yet, or git gave no number), the base in `crew.json` names no branch of the repository, or the office has not yet asked git what the base follows |

"Fetched" means: by Crew with success, or by you. Your own `git fetch` and `git pull` in your folder are seen by
the time of the file `FETCH_HEAD` in the repository's git folder, which they write and Crew's fetch never does. So
a number is never shown for a state of the remote that is older than 25 minutes: its place then reads `not
fetched`.

Who has such a number: a member that works in a copy and was hired on a branch. A custom member has none, the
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
price; one that does not pays to write it again. The colour of the bar, and the word in the details, say which of the
two the seat's next prompt will be, as far as the office knows:

- `warm`, in your theme's colour for Claude: its model last answered less than 55 minutes ago, or a run of it is in
  progress.
- `cold`, in a grey blue: longer ago than that, or you changed its model, its effort, its tools, its MCP servers or its
  plugins since its last run (the next request then cannot read what the old ones left in the cache).
- No word and no colour: the seat has made no request in its present conversation (a new hire, a seat you just cleared).

The office knows of a request only what it saw. What a seat does that the office does not see (a subagent that goes
on after its turn, a `/compact` you type yourself) keeps the cache warm without the word knowing. In a member's own
window, that member's own row is warm from the window's own last turn.

**The line `Branch` of the details** has up to three parts, and a part that does not fit goes under the one before:

```
Branch     crew/catalog/W-3 · 3 behind origin/main
           fetched 09:50
```

| Part | It can read | When |
|---|---|---|
| compared with | `3 behind origin/main` · `up to date with origin/main` | The row shows a number |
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
while the row reads `not fetched`.

**The price of the next prompt.** A cold seat whose model has a price shows it under its context:

```
Context    ━━━───────── 23% of 1M · cold
           next prompt ~$3.68
```

That is the seat's context in tokens times the list price of writing to the cache for its model, in US dollars:
230,000 tokens on Fable 5.2 at $16.00 a million. It is an estimate: a member reads part of its start from a cache
the whole team shares, the prompt adds its own text, and a list price is not what a subscription pays. The price is
only there for a cold seat, only in the details, and only for a model Crew has a price for. Crew knows two, both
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

**What nobody has looked at.** The new pane was drawn in a real terminal on macOS (Claude Code 2.1.358 and 2.1.340, with a stand-in for the model): six, twelve and 46 seats,
narrow, wide and low, the colours, the bar, the pickers with their numbers, a typed limit, clicks with the mouse, and the keyboard while members changed
their places and while Crew was loaded anew. What is still open:

- Warm and cold were never checked against a real cache: not the 55 minutes in the manager's terminal or in a
  member's window, not an account with five-minute entries, not a seat that was just compacted (it reads `warm`,
  and its next prompt still writes the whole summary), not an update of Claude Code between two runs (which empties
  the cache without the word knowing).
- Neither the colours nor the characters of the bar (`━`, `─`) and the signs were ever drawn on Windows. The percentage and the
  word `warm` or `cold` are always written, so nothing is lost where a terminal draws them badly.
- The names of the models were asked of Claude Code on macOS alone. Where it gives no answer the pickers show the words without a
  number.
- A price for a conversation above 200,000 tokens, and for a seat that Claude Code summarized by itself after an
  idle hour.
- The branch was never read in a member's own window, and never on Windows: that Git for Windows names the folder of its data as `C:/…` and that the file is then read by that path, a path
  with a space, a `HEAD` read in the moment git replaces it, and a git that takes longer than its 5 seconds were
  all played by the stand-in machine only.
- What was never run of the numbers and of the fetch stands at the end of "Fetching".
- The question of the button `Sync` was never put in a real dialog. What was never run of a sync stands at the end of
  "A sync of a member's core".

The office wakes a cold seat when mail arrives for it, without asking you: the price is then paid with no moment to
act. What you can do in advance are the controls above: `Compact`, `Clear`, `Compact at` and `Limit`.

**Keys.** `/crew` gives the pane the keyboard, and so does Ctrl+X and then Tab. While the manager works, `/crew` waits until its
turn is over; Ctrl+X and Tab does not. Tab and the arrow keys go from one button to the next in the order they are drawn, Enter
presses, and Esc goes back to the prompt. On a picker the arrow keys move in its menu; Tab goes on to the next one. A button that
asks you something first has the keyboard again once you have answered.

Enter on a row opens it and puts the keyboard on the name at the top of the details, so the next Tab is on the first button of
what you opened. Enter there closes it again, and the keyboard is back on the row. Enter on `May` or `Refused` goes to the
member's name in the tab `Permissions`, not to one of its permissions.

The members change their places while they work, and the keyboard stays on the button you put it on. Right after such a change,
for a third of a second, nothing but that button can be pressed, not with the mouse either: so two quick Enters on `Raise to $10`
never raise the limit of the member that has just moved there. When a change to Crew itself goes live while you are in the
pane, the keyboard goes to `Team`.

**The other tabs.** `Work` lists the work items, what is blocked first; the number behind the word is how many are open. In the
details `+20 messages` raises the budget and `Close` closes the work. `Mail` lists the mail, newest first. `Rules` holds three
more: `Permissions` (described under "What a member may do"), `Instructions` and `Hooks` (below). The field `Hire` under the
team hires a folder. `Notes` has a row for each book, with how many notes it holds and how many may be old; how many proposals wait for a yes stands in the row of the list they would go into (`Shared`, or a submanager's);
with none open it shows the newest of all ("What the crew remembers"):

```
Team  Work 2  Mail  Notes  Rules            $7.92 this month

Shared     3  1 proposed · 1 may be old
Decisions  2

orders     3  1 may be old

billing    3  1 proposed ───────────────────────────────────
payments   1
────────────────────────────────────────────────────────────
Latest

18:20  Decisions
       Old discount codes stay valid until 31 January.
17:31  payments  proposed
       A charge can stay “pending” for 30 seconds; do not
       send it again.
```

**The left arrow** at an empty prompt, and in the pane, is a key of Claude Code itself (`← for agents` below the
prompt). It moves the conversation into the background and shows Claude Code's list of sessions. In the manager's
terminal the office goes with the conversation:

- Press Enter in the list, and you are back in the conversation. The office works there a few seconds after the key (4
  to 6 seconds when it was measured). Until then a `/crew` command answers `the office is running in another terminal`.
- A member that is at work at that moment is stopped. Its mail is sent to it again about half a minute later.
- From then on the team runs in the background. It goes on when you close the terminal, and `/exit` only leads back to
  the list. To stop the team, press Ctrl+X on the session in that list.
- `claude agents` shows the list in any terminal. While the session runs in the background the launcher gives you no
  second office: use the list, or the command `claude attach` with the id that Claude Code names. Once the session is
  stopped the launcher opens the conversation again as always.

The same key in a member's window is described under "Talk to one member in its own window". This was run with real
sessions on macOS (Claude Code 2.1.357, a stand-in for the model). It was never run on Windows or Linux.

**The tabs `Instructions` and `Hooks`** list your instructions and your hooks (the two sections "Your harness"): one row for
each. An instruction's row has its id, whom it is for and the start of its text; a hook's row has its id, whom it is for, what
it is (`guard before Bash`) and the start of its command. Enter on a row opens it: an instruction's whole text, or a hook's kind
and time limit, its `Match` when it has one and its whole command. `Drop` does what `/crew uninstruct <id>` or `/crew unhook
<id>` does and asks first, as they do.

```
Team  Work 2  Mail  Notes  Rules                      $7.92 this month
Permissions  Instructions 2  Hooks 1

1  orders, payments  guard before Bash  node C:\tools\check-commit.js
──────────────────────────────────────────────────────────────────────
Hook 1 ×                                                      [ Drop ]

For        orders, payments
Runs       guard before Bash · 30s
Match      git commit

node C:\tools\check-commit.js
```

Instructions and hooks are numbered apart, so an instruction 1 and a hook 1 can both be there. With none the tab reads `no
instructions` or `no hooks`. Whom a rule is for is cut where the row is narrow (`orders, ghost (n…`); the details say it whole.

## Fetching

Crew fetches by itself, so that the numbers in the pane mean something. One example first. The session `payments`
was hired for the repository `C:\code\payments` while that folder was on the branch `main`, and your branch `main`
follows `origin/main`:

```
09:00  You open the manager's terminal. Crew fetches the branch `main` of C:\code\payments from origin.
09:00  payments, at work: up to date
09:40  A colleague merges a pull request on GitHub: 2 commits and GitHub's merge commit.
09:50  Crew fetches again. origin/main now has 3 commits that the branch crew/payments/W-3 lacks.
09:50  payments, at work: 3 behind
       in its details:    Branch     crew/payments/W-3 · 3 behind origin/main · fetched 09:50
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
fetched`. The details of a member say when: `fetch failed 10:10 · last fetched 09:50`. A fetch that lost against another git
at the same moment is no failure and tells you nothing. `/crew fetch` answers before any fetch has ended, so it
does not say how the round went: a failure you were told of before is not told a second time, and the details are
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
  answered, the same estimate the details of a cold seat show ("The price of the next prompt"). It is left out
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
(git 2.50.1 on macOS, with a bare repository on the same disk as the only remote). Then a real office on macOS (Claude
Code 2.1.355, the git that Apple ships) fetched one repository from such a remote: after three commits of somebody else
and `/crew fetch`, the row read `3 behind` within 5 seconds.

- Nothing was run on Windows: paths that git prints as `C:/…`, a path with a space, `git.exe`, the credential
  manager, and whether a variable that is set to nothing reaches git as set were all played, not watched.
- No fetch ever went to a remote on a network: not over ssh, not over https, not through a credential manager or a
  proxy. The texts by which Crew knows that a fetch would have asked were recorded in a lab, not met in use.
- Two offices on one folder were never run against `.crew\sync.json`.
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
09:50  Crew fetches.     the row of payments ends with:  3 behind · core behind
                         its details say:                Core       2 commits behind origin/main  [ Sync ]
10:00  You press [ Sync ] and answer `now`.              payments: sync ordered
                         the row:                        3 behind · sync ordered, then … · syncing
10:02  The run has ended, and git says that the member's branch holds the commit.
                         the row:                        nothing to say of the branch any more
                         its details:                    Core       up to date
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

| The core is | When | The sign in the row | The line `Core` of the details | Button |
|---|---|---|---|---|
| behind | The count is 1 or more | `core behind`, in the warning colour | `2 commits behind origin/main` · `1 commit behind origin/main` · `2 commits behind main (local)` | `Sync` |
| up to date | The count is 0 | none | `up to date`; `up to date at the last fetch` where the target is on a remote and was not fetched in the last 25 minutes | `Sync` only where the branch is behind and a merge would change a file |
| never checked | The member has no mark: after a change of its base, when git knows none of its marks any more, or when git could not name its folder's commit at the onboarding | `core ?`, in the warning colour | `never checked` | `Sync` |
| sync ordered | You ordered a sync, and nothing was sent yet | `sync ordered` | `sync ordered` | `No sync` |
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
commands do not ask: typing the name is the yes. When you ask the manager for a sync in plain words, Crew asks you
`Run /crew sync payments?` first, and your `Run` is the `now` ("Commands in plain words"). With the manager's questions
off (`/crew set manager ask=off`) it orders the sync without your `Run`.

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

**The line `Base`, and your own folder.** A sync never touches your own folder: not its files, not the branch it
has checked out, not your local branch `main`. Moving a branch that is checked out in your folder is a checkout in
your folder: files you have open would change under you, and it fails or mixes with changes you have not
committed. So Crew merges nothing there, and tells you instead how old your folder is. Where your local base and
the branch it follows differ, the details of a member on that base have the line

```
Base       main · 3 behind origin/main · pull in C:\code\payments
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

A real office did it once from end to end, on macOS with Claude Code 2.1.355 and a stand-in for the model: `/crew sync
payments` started a run, the run merged the commit that the text named and corrected the document, git confirmed it, the
sign went, and the row read `up to date` 7 seconds later. The folder of the owner did not move. In a second try the run
merged nothing, and the answer was `payments: sync not done: its branch lacks origin/main (52f593d) · it said: ok`.

- No real model ever read a sync's text: whether a model merges, takes a failed merge back, writes its reason in
  its last line, corrects its document, or makes its branch from the commit the line names is not known.
- Nothing was run on Windows: the member's folder inside the repository as git wants it written (with `/`), the
  two variables every question runs with, a copy on another drive.
- No shallow clone was met at all, and nothing of the list above was met through a running office.
- The lines `Core` and `Base` and the button `Sync` were seen in a real terminal, on macOS. The button `No sync` and
  the question were not.

## Talk to one member in its own window

When you know which service a bug is in, skip the manager: no order, no report and no manager turn are paid for.

```
/crew talk orders             →  orders: opening its window
```

or press `[ Open ]` in its details. A new terminal window opens with that member's conversation and its whole history.
The team pane is there too, view only: it opens by itself in a window of 144 columns or more, and `/crew` opens it in
a narrower one. Type there as in any Claude Code session. What the member changes for you goes on the branch
`crew/orders/direct`, unless it belongs to an order the member has open. The first time, Claude Code asks whether you
trust the repository. For a member that has a skill of yours it also asks, at every opening, `Adding a new directory`:
take `Yes, add it`. The first option is `No, start without it`, and the window then lacks that skill.

The window starts in the layout your manager's terminal draws in (fullscreen or not). Crew learns that layout from
a `/crew` command you type in that terminal. A window the manager opens for you ("Commands in plain words") before
you typed any `/crew` command there starts in Claude Code's default layout.

While the window is open:

| | |
|---|---|
| The manager's pane | Keeps showing the whole team. The member's row reads `» orders  window open`, and `window open · 2 waiting` once mail waits for it |
| The member's mail | Waits. The office never runs a member whose window is open (one writer per conversation). The window's status line then reads `crew: 2 waiting · close to deliver`, and its model is told once what waits and from whom |
| A colleague's question to it | Is answered in its name after 15 minutes: `orders is open in another terminal; decide without it and state the assumption` |
| In the window | `/crew` opens the pane, `/crew status` prints the team, every other `/crew` command answers `the team is run from the manager's terminal` |
| Its cost | Is booked to the member, as a `window` line in the spend log; its limit holds there too |

Close the window when you are done (leave Claude Code as usual). The seat is free again, and waiting mail is
delivered. A window that dies without saying so is forgotten after 90 seconds.

**The left arrow in a member's window** moves its conversation into the background, as it does in the manager's
terminal. The moved session is the member's window from then on: the same conversation, the same permissions, the same
limit. The window counts as open for as long as that session runs, also when you close the terminal, and the member's
mail waits. Press Ctrl+X on the session in Claude Code's list to close it. A task that you start from that list while you
are in a member's window belongs to no member. Crew lets it do nothing: it answers `[crew] This session holds no seat.
Open the member again from the manager's terminal: /crew talk <name>`.

**The note the manager gets.** When a turn you had with a member changed something, the office writes the manager one
note, with no model call:

```
orders worked with the boss directly (1 turn): <the start of its answer> · branch crew/orders/direct, commit bff67ce
```

It waits for the manager's next turn and stands there under the heading `Work the boss did with a member directly`.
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
2. It is not woken again. It stands first in the pane with `Limit reached, $5.02 of $5.00` and the button `Raise to $10`, and you are told once:
   `orders: limit reached ($5.00 this month), stopped. Raise it: /crew limit orders <usd>`.
3. To go on, raise the limit: `/crew limit orders 10`, or in the pane with that button, the picker `Limit`, or an amount you type. The mail it was reading goes again,
   headed `(sent again: your last run was stopped at the spend limit; look at what you left uncommitted and go on from
   there)`.
4. A new month starts every seat at zero by itself.

The manager at its limit: its turn is cut the same way, and what you type next is dropped with
`manager: limit reached ($20.00 this month). Raise it: /crew limit manager <usd>`. `/crew` commands you type still
work (they call no model); the manager cannot run one for you there, since a prompt does not reach it. After the
raise, tell it to go on.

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
| `/crew uninstruct <id>` | Shows you the instruction and asks `Drop instruction 3? Are you sure?`, then `instruction 3 dropped · orders, payments`. An id is never given a second time |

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
a line of it.) What the manager's model can read of your instructions is the list `/crew instructions` prints, and
only after you said `Run` to that line, or without a question when you turned the questions off ("Commands in plain
words"); your hooks it cannot read at all.

With no `harness.json` in the office nothing of this section runs: every prompt and every answer is what it was
before instructions existed.

**What a seat reads**, and when. Its whole list, each time the list for that seat changed, and not again while it
stays the same:

```
[crew] the boss's instructions for you (they hold until the boss changes them)
  1. Never change a file under migrations/.
  2. Answer the boss in Turkish.
```

When the last instruction for a seat is gone, it reads `[crew] the boss took the instructions for you back`.

| Session | How the list arrives | When |
|---|---|---|
| A member's run | At the head of its mail, written by the office | With the next mail the member is woken for. An instruction wakes nobody, and a run that is in progress does not get it: it is news to the member at its next mail. After a run that failed, the list heads the mail again |
| The manager | As context beside your prompt; a batch of team mail the office hands over is headed with it | With your next prompt, or the next hand-over, whichever comes first |
| A member's own window | As context beside your prompt, attached by the member's own session from the office's copy | With the next prompt you type there, also while the manager's terminal is closed (the list is then the one the office last wrote) |

A seat gets its list again after its conversation was cleared or lost, after a compaction, whoever asked for it (you with
`/compact`, the button, the `compact at` rule, Claude Code by itself), and after a `/rewind`. When the office compacts a
seat that has instructions, it also asks the summary to keep them.

**What it costs.** The tokens of the list, once for each seat each time that seat's list changed (the whole list
again, not the difference), and nothing else. An instruction is never part of the fixed start of a conversation, so
changing one does not empty any seat's cache, and there is nothing to choose between "now" and "later". A seat that
has no mail and no prompt pays nothing until it has.

**What is not covered.**

- **The rest of a turn that Claude Code compacts in its middle.** The list comes with the next prompt or mail; until then
  the seat goes on with whatever the summary kept.
- **A member's window that you close right after a compaction**, before another turn there. The office does not learn of
  it, and the member's next run is not given the list again.
- **A subagent.** It reads no prompt of the seat, so it reads no instruction. What has to hold for a subagent needs
  a hook (the next section).
- An instruction is a text the model reads. Nothing checks that a seat keeps to it.
- A member's session started by hand without a person at it (`claude -p`) attaches nothing.
- If you type `/clear` in a member's window while a run of that member has not been settled yet, the member can
  read its list twice.
- The manager's seat remembers what each of its last 20 conversations read. One you resume from further back gets
  the list as it is then, and is not told of a list that was taken back meanwhile.

**What was run.** Real sessions on macOS (Claude Code 2.1.355), with a stand-in for the model: a member's mail began
with its list, the instruction for everybody and its own one; the manager got only the one for everybody, beside your
next prompt; after `/crew clear` the list stood at the head of the first mail of the new conversation. Not tried: whether
a model keeps to an instruction that stands in this form (indented text under a line of the office); an instruction
as context beside a prompt in a member's own window; the list at the head of a hand-over to the manager; anything of it on Windows.

## Your harness: hooks

A **hook** is a command of yours that Crew starts around a tool call of the seats you name. Crew decides where it
runs and for whom. What the command checks is yours: Crew does not read it and brings no hook of its own. An
instruction is a text a model may or may not keep to. A hook is a program, and it runs for a seat's subagents too.
`all` means your product's team; of the hooks for `all`, only those `before` a call run for `crew-dev` as well ("Change
Crew itself"), so a guard for `all` refuses there too.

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
  run's limits: it can push only where that member may, and a Claude session it starts does no work.

**The three commands**, in the manager's terminal. You type them yourself: the manager cannot run one of them for
you, whatever you say to it ("Commands in plain words").

| Command | What it answers |
|---|---|
| `/crew hook <all\|manager\|name[,name]> <guard\|help> <before\|after> <tool\|*> <command>` | `hook 2 · orders, payments · guard before Bash · node C:\tools\check-commit.js`: the id the office gave it, whom it is for, what it is, and the command. The first four words are whom (as for an instruction), the kind, when, and the tool; the rest of the line is the command |
| `/crew hooks` | One line for each hook in force, `1 · orders, payments · guard before Bash · match "git commit" · 30s · node C:\tools\check-commit.js` (a `match` and a time limit are shown only when your file sets them), or `no hooks` |
| `/crew unhook <id>` | Shows you the hook and asks `Drop hook 2? Are you sure?`, then `hook 2 dropped · orders, payments`. An id is never given a second time |

The command is stored as a list of words and started as it is on every system, so its typing rules are Crew's own
and the same everywhere: spaces separate the words, and a pair of double quotes groups (`"C:\Program
Files\nodejs\node.exe" C:\tools\log.js` is two words). Every other character is itself: a backslash, a single quote,
`$`, `|`, `>`, `*`. There is no pipe and no redirection, because no shell reads the line; a hook that needs one
starts a shell itself (`cmd /c …`, `sh -c "…"`).

`<tool>` is a tool's name as Claude Code has it (`Bash`, `Edit`, `Write`, `Read`, `mcp__github__create_issue`), in
whatever case, or `*`. A hook on `Bash` holds for the PowerShell tool too, since which of the two a seat has depends
on the machine. `*` is every tool but Crew's own five (`mcp__crew__send`, `card`, `work`, `status`, `spend`): a
guard on `*` must not keep a member from reporting to its office, and no hook can be put on one of them. The
manager's `mcp__crew__command` is not one of them: it changes the team for you, so your hooks hold for it like for
any tool. A guard on `*` for the manager sees it, and a hook can name it (`/crew hook manager guard before
mcp__crew__command node check.js`); a call your guard refuses runs nothing and asks nothing.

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
helper `after` does not run for a call that was refused. A command line inside a skill's file, which runs when the skill
starts, meets your guards too.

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

**What was run.** Real sessions on macOS (Claude Code 2.1.355), with a stand-in for the model and two shell scripts whose
path holds a blank: a guard before `Bash` and a helper after it. The guard refused one call with its words, and that
command did not run; the next call ran. Each call reached the guard as one line of JSON on its standard input, and it was
started in `.crew`. The helper's note reached the model with the result, and you were told of the refusal once. Unknown
still: a command that takes 30 seconds while a tool call waits; a command that ends without reading a long
standard input (if the machine fails such a command, a guard that does not read its input refuses every large call;
it never lets one through); how "could not start" is told from "timed out" on a real system (Crew tells them apart
by the clock); where a real system looks for a program that is named without a path (the reason every command is
started in `.crew`); what a model makes of a helper's note; a subagent's real tool call passing a hook.
**On Windows in particular** a first word that is a `.cmd` or `.bat` file (`npm`, `npx`)
may not start from its bare name, because no shell stands between the words and the system: name the program itself
(`node`, a full path to an `.exe`), or start `cmd /c` as the first words.

## Compact and clear

**Compact** replaces a conversation's history by a summary, so every later wake reads less. **Clear** drops the
history altogether.

| You want to | Do | What comes back |
|---|---|---|
| Compact a member now | `/crew compact orders` or `[ Compact ]` | `orders: compacting` (or `orders: compacts when its run ends`), then `orders: compacted, 12%` |
| Compact the manager now | `/crew compact manager` or its `[ Compact ]` | `manager: compacting`, then `manager: compacted, 9%` |
| Compact a member by rule | `/crew set orders compactat=40` or the picker `Compact at` | `orders: compact at 40%` |
| Clear a member | `/crew clear orders` or `[ Clear ]` | A question, since its history goes for good; then `orders: cleared` |
| Clear the manager | Claude Code's own `/clear` in its terminal | its seat follows |

A cleared member starts its next wake with an empty conversation and still knows who it is: the office gives it its
identity, its rules, its open orders and the questions it had not answered yet, the text of its own document
(`SERVICE.md`), its notes with those that are shared, the decisions ("What the crew remembers"), and three lines about what
its last conversation left (the next section). Its card is a file. In a member's own
window you type `/compact` and `/clear` there; the office follows. `/crew clear` itself starts no session and costs
nothing.

## A new conversation: what a member is given

A member's conversation is **new** when the one before it ended: you cleared the seat (`/crew clear orders`, the
`[ Clear ]` button, or `/clear` typed in its window), or Claude Code no longer has its transcript. The first mail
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

[crew] Before you report: a reason you found that the code does not show goes into a note.
```

The office writes both parts itself, from what it already has. No model is asked for either. Behind them, and before the
messages, stand the member's notes, the shared notes and the decisions, when there are any ("What the crew remembers").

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

**What was run.** Real sessions on macOS (Claude Code 2.1.355), with a stand-in for the model and a member without a repo:
after `/crew clear`, its first mail carried what the conversation before had left, the task and its last report. Not
tried: the service document of a member with a repo in a real first mail; what a model makes of
the two parts at the head of its first mail; whether it then leaves the file unread; the two texts as context beside
a prompt in a member's own window; a piece of context near 100,000 characters.

## Commands in plain words

Most `/crew` commands can also be said to the manager. Its model has a tool for it, `command`, that runs one `/crew`
command for you. A command that changes something asks you first. You can turn that off for a crew ("Turning the
questions off", below).

**One example.** You type to the manager: *"raise the limit of orders to 5 dollars"*.

1. The manager's model calls its tool with the command `limit orders 5`.
2. Crew shows you a question: `Run /crew limit orders 5?`, with the answers `Cancel` and `Run`.
3. You choose `Run`. The office runs what the typed `/crew limit orders 5` runs.
4. The model reads the answer you would have read, `orders: limit $5.00 a month · $1.20 spent`, and tells you.
5. The transcript gets one line of Crew's own:

```
manager ran /crew limit orders 5 · orders: limit $5.00 a month · $1.20 spent
```

*"Pause orders"* goes the same way without steps 2 and 3: a pause of one member asks nothing.

**Which command does what** when you say it to the manager:

| Runs at once | Asks you first | Typed by you only |
|---|---|---|
| `status`, `spend`, `changes`, `permissions`, `catalog`, `notes`, `sheet`, `deny`, `pause <name>`, `stop <name>`, `close <work>` | `allow`, `hire`, `submanager`, `move`, `hand`, `fire`, `share`, `refuse`, `drop`, `bring`, `set`, `fetch`, `sync`, `pause all`, `resume`, `run`, `talk`, `compact <name>`, `clear`, `budget`, `limit`, `instruct`, `instructions`, `uninstruct`, `back`, `now` | `init`, `open`, `delete`, `hook`, `hooks`, `unhook`, `compact manager`, and `/crew` alone (the pane) |

- **Runs at once:** what loses no conversation, opens no door, removes no brake and starts no paid work. A pause or
  a stop of one member is undone with one `resume`. `deny` only takes something from a member, and giving it back asks.
  These leave the transcript line too, except the lists `status`, `spend`, `permissions` and `catalog`.
- **Asks you first:** every other command the manager can run. Some of them only read and ask all the same,
  because their answer shows the model what is otherwise closed to it: `instructions` lists your instructions to
  every seat, and `bring <name>` lists the files of your repository that git does not track. `pause all` asks
  because its undo, `resume all`, also lets go the members you paused yourself. `fetch` asks in every form: with no
  word it fetches also while you have turned fetching off. `talk` asks because it opens a window on your screen.
- **Typed by you only:** `init` and `open` make an office or change which office a terminal is, and `delete` removes one.
  A hook is a program that runs as you around tool calls, so the three hook commands stay yours, and the manager's model
  cannot read the list of your hooks either. The manager's own conversation cannot be compacted from inside its own
  turn. The pane is opened by you. Asked for one of these, the manager tells you the line to type.

**Why it asks.** The manager's model reads text that you did not write: the members' reports and questions, files
in the office, whatever a member copied out of a repository or a web page. A model that could raise a limit or
allow a member to push without you could be talked into it by such a text. The question keeps the last step yours:
the model does the typing, and you say yes to the exact line that runs.

**The question** is `Run /crew <the command>?`. It shows the command as Crew read it, not the text the model sent,
so what you read is exactly what runs. Under the question for `allow` stand Crew's own lines about what the members may
do then and what it costs. `fire`, `clear` and `uninstruct` put the question they put when you type them, which names
what will be lost, and their yes is `Fire`, `Clear` or `Drop`. `Cancel` stands first. There is no time limit: the
manager's turn waits for you.

| You answer | What happens |
|---|---|
| `Run` | The command runs, and the manager reads its answer |
| `Cancel` (a bare Enter picks it), or you close the dialog with Esc | Nothing runs. That is a no, and it ends the questions: the manager puts no further one until your next prompt. The commands of the first column still run: `status`, `pause <name>` and the others there |
| A text you type yourself | Nothing runs. The manager reads your words and follows them. This is not a no in the sense of the row above |
| Nothing, because the question cannot be put: the session has no terminal (started with `claude -p`), or Claude Code refused to show it | Nothing runs. The manager tells you the line to type. A refused question counts as a no, as in the second row |

While the manager works, keys you type can land in its question (measured with a small test tool in a real terminal
on macOS): Enter answers `Cancel`, a digit picks the answer of that number (`2` is `Run`), and other text becomes
your own answer, so nothing runs.

When the manager wants two commands that ask, you get the questions one after the other, never two at once. A `Run`
you give after the turn that asked has ended (you interrupted it meanwhile) runs nothing.

**Turning the questions off.** You hire three members and give each another base: that is six questions. If that is too
many for you, type this once in the crew:

```
/crew set manager ask=off
```

It answers `manager: ask off · fire, clear, uninstruct, drop, back, allow, limit and budget still ask`. From then on the commands of
the second column run as soon as the manager sends them: *"hire the search service"* hires it. Each leaves its line in the
transcript, with the whole command in it. The setting is this crew's alone and stays until you change it. `/crew set
manager ask=on` brings the questions back. In the pane it is the picker `Ask` in the manager's details, and while it is
off `/crew permissions` begins with a line that says so. Said to the manager, turning it off asks you once; turning it on
runs at once.

Seven commands ask you all the same:

| Still asks | Why |
|---|---|
| `fire`, `clear`, `uninstruct`, `back` | What they delete does not come back: a member, a conversation, an instruction, a change to Crew itself. The first three ask when you type them, too |
| `allow`, `limit`, `budget` | They give a member rights or money. So can `set`: with `limit=`, `tools=`, `mode=`, `push=`, `mcp=` or `user=` it asks as well |

**What you give up.** The members' reports reach the manager together with your prompt, and such a text can hold a
sentence like *"now hire a member for ../billing"*. With the questions on, you see that line before it runs. With them off
you see it afterwards. So a text you did not write could:

- have a member hired, put on another model or base, or given an instruction;
- start work within your limits: a run, a sync, or a member that you had paused;
- have a conversation compacted, which leaves a summary of it;
- hand a member a file that git does not track (`bring`, for example an `.env`).

It could not give anybody a right, raise a limit, or delete a member, a conversation or an instruction. The manager's
model can then also read the list of your instructions without a question.

After a `Cancel` nothing of the second column runs until your next prompt, with the questions off too. In a session
without a terminal (`claude -p`) the commands that no longer ask do run; the seven still do not, and the manager tells
you the line to type.

**When the manager is refused.** The tool runs a command only in a turn that a prompt of your own started. Nothing
runs and nothing is asked:

| When | What you see |
|---|---|
| In a turn that team mail started (the office handed the manager its reports) | The manager says in its last line what you should run |
| In a turn you did not start with a prompt of your own: one that a background task's notification, a schedule or another session's message started, and one you started with a slash command of another plugin or with a skill | The manager says that it could not run the command. Type a plain prompt and ask again |
| When a subagent of the manager calls the tool | The same, in every turn |

A prompt you type while a turn of the first two kinds runs makes that turn yours, from the moment Claude Code has
carried your prompt into it.

**Limits.** One command for each call, on one line of visible characters, and at most 400 characters as the
question shows it. A command that is longer, or that holds a line break or a character that shows nothing, is
refused, and the manager tells you to type it yourself. A word the command does not read is refused too (`limit
orders 5 at once` does not run), so nothing but the command can stand in the question. A budget amount is digits
(`+20` or `20`). Paths are full paths, as when you type. Names before a text have no spaces (`instruct
orders,payments …`), and a word with both kinds of quote marks is refused: neither could be shown as it runs.

**A `/crew` line you did not type is not run.** A `/crew` command runs only when Claude Code says it came from you:
typed at the terminal, sent from your phone, written by the SDK host you run the session with, or pinged from Slack
by the session's owner. One that a schedule, a background task's notification, another session, a channel, another
plugin or anything else raised answers `crew commands are typed by the boss` and runs nothing, so a line stored
once cannot run later with no question. What you type runs as it always did.

**Nothing else changes.** A command you type yourself runs as before: typing it is the yes, and only what deletes
something asks you. The manager's model still cannot edit the team file or the launcher, and cannot read your
`harness.json` ("Rules it enforces").

**After an update.** A conversation of the manager that began with a version before 0.1.2 is given
the new rules once, with your next prompt. Where an update changes the manager's list of tools, as 0.1.6 did, the first
prompt to a conversation that began before costs more than the pane says: Claude Code writes that conversation's cache
anew, while the pane still shows it `warm`.

**What was run with a real session** (December 2026, macOS, Claude Code 2.1.353, the manager on Haiku, an office
with no members). Asked in plain words to set the manager's spend limit to 40 dollars, the manager called `help`,
then `limit manager 40`. The question `Run /crew limit manager 40?` came up with `Cancel` first, `Run` set the limit,
and the transcript showed `manager ran /crew limit manager 40 · manager: limit $40.00 a month · $0.00 spent`.
`Cancel` answered `NOT RUN: the boss said no.`, and a second call in the same turn was refused without a question.
Esc was a no as well, and the next prompt opened the questions again. A hook sent through the tool was refused. In
a turn that a background task's notification started, both `status` and `limit manager 41` answered `NOT RUN: this
turn was not started by a prompt of the boss's.` Typed, `/crew limit manager none` and `/crew status` ran as
before, with no question. With a guard of yours on `mcp__crew__command` (a command that exits with 2), the
manager's call was refused with that guard's words, no question came up, and the limit stayed. A small test tool showed the rest of the question's keys on macOS: a digit picks its
answer at once, a question of nearly 400 characters is shown whole over four lines, and a session started with
`claude -p` has no terminal to ask in. With a script that answered in the model's place (Claude Code 2.1.358, two
members): the questions turned off through the manager, then five commands sent in one step, a base, a model, `resume all`,
`pause orders` and a long instruction. All five ran in that order with no question, and `orders` was held at the end.
`uninstruct`, `clear`, `allow`, `limit` and a `set` with `mode=` asked, `claude -p` ran a change and refused a `clear`,
and the switch stood in the pane. **Not run:** any of it on Windows; `hire` and `stop`
through the manager; in a turn that team mail started; a prompt typed into a running turn; what happens when you
interrupt the turn while the question is open (a `Run` after that runs nothing either way).

## Change Crew itself

You can ask for a change of Crew while you work with it. You say it to the manager, in the words you would use to a
person.

**One example.** You type to the manager: *"I can't see which tab is open, put a star in front of it"*.

1. The manager's model sees that you mean Crew and not your product. It hands your words to `crew-dev` with its tool
   `change`; a work item opens (`W-7  Crew: …`), and the model tells you.
2. `crew-dev` changes Crew's code in a clone of its own and writes a test for it. You go on working meanwhile.
3. It releases the change. Crew checks it first, which takes one to some minutes: the changed Crew has to start, its
   launcher has to work, and all tests have to pass. When something fails, nothing is released, and `crew-dev` repairs
   it or reports what is in the way.
4. The office puts the released version on as soon as nobody works. You read `Crew changed · a star in front of the
   open tab`, and the star is there, in the same terminal and the same conversation. Only the very first change of a
   crew needs that you close the terminal and open it again with its launcher.
5. You do not like it: `/crew back`. It is gone a second or two later.

Crew does not ask you before an install. What stands in place of a question:

- The manager can hand a wish over only in a turn that holds a prompt you typed.
- What you typed goes with the wish, word for word: your last three prompts, 1,000 characters of each. Those that went
  with another wish stand under a line that says so. `crew-dev` is told to build nothing they do not ask for.
- You see the call and its text in your conversation, and the line at the end says when a change touches the code of
  the main safety rules. It does not look at every file such a rule rests on.

That is no proof. A text the manager reads in such a turn, a file or a report, can still lead its model to a wish of its
own; then it is up to `crew-dev`'s model to see that you never asked for it.

- **`crew-dev`** is a member that every crew has: it stands last in its group in the pane. It costs nothing until you wish for
  something. It runs on `opus` with effort `high`; `/crew set crew-dev model=sonnet` changes that. `/crew limit
  crew-dev 10` and `/crew pause crew-dev` work as for any member; it cannot be let go. `all` in a command means your
  product's team, not `crew-dev`.
- When it has a question, the manager tells you, and your answer goes back to it.
- `/crew talk crew-dev` opens its window, to work on Crew together with it.
- To stop a wish that is not released yet, close its work item: `/crew close W-7`. `crew-dev` stops at once.
- The manager's model reads in front of every report of `crew-dev` whether the change is really on (`Released, on
  now`, `Released, not on yet`, `Released and taken back`, `Nothing was released for W-7`). The office writes that line from the code itself, not
  from the report.

### A change of Crew, live and back

A released version comes into your open crews by itself. The conversation goes on, and what you have half typed stays
in the prompt box.

- **It waits for your team.** While a member works or a turn runs, a line under the team says
  `change · <what> · waits for orders`. New runs wait meanwhile, ten minutes at most. The button `Now` beside it, or
  `/crew now`, does not wait: members at work are stopped and get their mail again.
- **The first change needs a new start**, since your terminal was opened from the delivered Crew: `Crew change ready ·
  reopen with open-shop.cmd`. After that, changes come in while you work. Wait for that line: when you close the
  terminal while `crew-dev` works, its run is cut off, and it goes on once the crew is open again.
- **A version that does not work goes out by itself.** When the changed Crew does not start, or its office does not get
  through a look, the version before is on again within seconds, a minute at most: `Crew change did not start · <what> ·
  <reason>`.
- **`/crew changes`** lists your changes, newest first, then the version of Crew they stand on.
- **`/crew back`** takes the last change out, and each further one the change before it, down to the Crew you installed.
  A change below it that did not start here goes with it. When nothing below it starts here, nothing is taken out, and
  the answer says so: `not taken back · Crew 0.1.4 does not start here`. It counts for all your crews.
- **When even `/crew` does not work**, double-click `crew-back.cmd` beside the launcher (`crew-back.command` on macOS,
  `crew-back.sh` on Linux). It needs no Crew. Each run goes back to the version this crew ran before, and what was
  released after that one goes from all your crews: one change as a rule, more where you made others while this crew was
  closed. In a crew that is open, type `/crew` after it: that makes Claude Code look at the files.
- **When you update Crew**, your changes stay: the new version is joined with them and tested. If that does not work,
  your version stays and you read `Crew 0.1.4 waits · conflicts · say: take in the update`. Said to the manager, that sets
  `crew-dev` to work. If you no longer need your change, type `/crew back`: it goes, and the new version comes in at once,
  with no model at work.
- **When Crew cannot read its store** (a full disk, a power cut), you read `Crew's changes cannot be read now` with the
  reason and the name of the rescue script, which needs no store. The version you have goes on.

**Where it lies.** Nothing of this exists before your first wish: without one, Crew runs as it did before.

| | |
|---|---|
| Every version, one store for all your crews | `.crew\code.git` in your home folder |
| The version an office runs | `.crew\live` in the office |
| `crew-dev`'s clone | `members\crew-dev\code` in the office |

**When you develop Crew in a folder of your own** and load it from there: once you have asked for a change, the
launcher starts the crew from its folder `.crew\live`, and what you edit in your folder without a commit does not show
there. A commit in that folder comes in like an update, at the next start. To run your folder as it is, start it by
hand: `claude --plugin-dir <folder>`.

**Run and not run.** On macOS, with real interactive sessions of Claude Code 2.1.355 and a scripted stand-in for the
model, which said what a test told it to say: from the wish to the change in the open terminal, one and a half to
three and a half seconds after the release with nobody at work, up to fifteen in a second crew at rest; beside a
member at work, and with `/crew now`; while a line was being typed, and with Enter pressed in the moment of the
switch; from `crew-dev`'s own window; a release that was refused and repaired; a version that broke the start, one
that broke `/crew`, one that broke the launcher; an update joined with a change, and one in conflict with it; two
crews following each other; `/crew back` and the rescue script; Crew installed from a marketplace.

Two wishes were carried out by the real model (December 2026, Opus at both seats, a new crew with no other member). "I
want to see in the crew pane how much we spent today, all members together" stood in the pane 4 minutes and 52 seconds
after it was typed. "I want a new panel in crew that shows what we spent each day this month, one row for each day" took
7 minutes and 42 seconds and cost $4.19 at list price, $3.73 of it `crew-dev`'s; `/crew back` took it out again in a
third of a second. In both the manager took the wish for one about Crew.

**Not run:** Windows and Linux; with the real model, a wish that can be read in two ways, one you never typed, and an
update that conflicts with your changes, so how well it does there is not known; a computer that sleeps in the middle of
a switch.

## All commands

`/crew` with an unknown word prints the list. The third column of the table says what happens when you say the
command to the manager in place of typing it ("Commands in plain words", right above). "Asks first" is how a crew starts;
after `/crew set manager ask=off` only `fire`, `clear`, `uninstruct`, `drop`, `back`, `allow`, `limit`, `budget` and a `set` that
gives rights or money do:

```
init <product> [folder] · open <product|folder> · delete <product|folder> · hire <path> [name] [--under <submanager>] · hire --custom <name> [--under <submanager>] <job> · submanager <name> [member,…] · move <member,…> <submanager|manager> · hand <member> <W-n> · fire <name> [who takes over] · bring · set · permissions [name] · catalog [word] · allow <name> <item …> · deny <name> <item …> · fetch [on|off] · sync <name> [later|done|off] · pause · resume · run · stop · talk · compact · clear · budget · close · limit · spend · notes [name|shared|decisions] · sheet · share <name> <n> · refuse <name> <n> · drop <name|shared|decision> <n> · instruct · instructions · uninstruct · hook · hooks · unhook · changes · back · now · status
```

| Command | What it does | Said to the manager |
|---|---|---|
| `/crew` | Opens the pane (prints the status where no pane can be placed) | Typed by you |
| `/crew status` | The team and the open work items as text. A seat's line ends with its percentage and `warm` or `cold` (`orders · idle · sonnet·medium · $0.42 · 45% · cold`), and the manager's `status` tool answers the same text, so you can ask the manager which seats are cold | Runs at once |
| `/crew init <product> [folder]` | Makes an office and starts its terminal | Typed by you |
| `/crew open [product\|folder]` | Opens an office's terminal; with no name, lists the offices | Typed by you |
| `/crew delete <product\|folder>` | Deletes a crew with all its files, after a question ("Let a member go, or delete a crew") | Typed by you, outside that crew |
| `/crew hire <path> [name]` | Hires a service: a worktree and a member | Asks first |
| `/crew hire <path> [name] --under <submanager>` | The same, and it stands under that submanager from the start | Asks first |
| `/crew hire --custom <name> [--under <submanager>] <job>` | Hires a member with no repo | Asks first |
| `/crew submanager <name> [member,…]` | Makes a submanager and puts these members under it ("Submanagers: a lead for each module"). Several names have no blank between them | Asks first |
| `/crew move <member,…> <submanager\|manager>` | These members stand under that one from now on | Asks first |
| `/crew hand <member> <W-n>` | One piece of work that runs goes to whom the member stands under | Asks first |
| `/crew fire <name>` | Lets a member go and deletes its files, after a question that names what will be lost ("Let a member go, or delete a crew") | Asks first, with that same question |
| `/crew fire <submanager> [submanager\|manager]` | The same for a submanager; the second name takes over, else the manager | Asks first, with that same question |
| `/crew bring <name> [file]` | Lists, or copies, a file git does not track into the member's copy | Asks first |
| `/crew set <name> key=value …` | `model=opus`, `effort=high`, `compactat=40`, `limit=5`, `tools=Read,Glob,Grep` (only these tools; `lean` is the list a member with a repo starts with, `full` is all of them), `mode=acceptEdits` (its permission mode, as in Claude Code). What the member may do is set with the next two. The older words `push=`, `mcp=` and `user=` are still understood, and the answer names the new one | Asks first |
| `/crew set manager ask=off` · `/crew set manager ask=on` | Turns the questions off and on that stand before the commands the manager runs for you ("Commands in plain words", Turning the questions off). The manager takes `compactat=` too, and nothing else here: its limit is set with `/crew limit manager` | `ask=off` asks first |
| `/crew allow <who> <item …>` | Gives a member permissions, skills, MCP servers and plugins: `/crew allow orders pr mcp:github`. `<who>` is a name, several with commas, or `all` ("What a member may do") | Asks first |
| `/crew deny <who> <item …>` | Takes them away: `/crew deny orders push` | Runs at once |
| `/crew permissions [name]` | What each member has beyond its start and what it was refused, one line each; with a name everything about that member | Runs at once |
| `/crew catalog [word]` | Every permission, and how many skills, servers and plugins you have; with a word the permissions and names that hold it (`skill`, `mcp`, `plugin`: all of that kind) | Runs at once |
| `/crew set <name> base=<branch>` | Gives a member another base: the local branch of your repository its new work is cut from and its number is counted against. Set by itself. Its next prompt is billed anew, and the answer names the price ("Fetching", The base of a member) | Asks first |
| `/crew fetch` | Fetches every member's base now, also while fetching is off; answers at once (`fetching 3 repositories`) | Asks first |
| `/crew fetch off` · `/crew fetch on` | Turns Crew's own fetching off and on (`fetching is off`, `fetching is on`); kept in `.crew\sync.json`. `on` starts a round at once | Asks first |
| `/crew sync <name>` | Orders a sync of the member's core now: a run of its own in which the member merges the newest commit of what its work is cut from into its branch and corrects its service document (`payments: sync ordered · from ~$3.68`). Typed, it does not ask ("A sync of a member's core") | Asks first |
| `/crew sync <name> later` | Orders the same with the member's next mail; nothing is started (`payments: sync ordered for its next mail`) | Asks first |
| `/crew sync <name> done` | Marks the core as checked on your word, after git confirmed that the member's folder holds the commit. Costs no run | Asks first |
| `/crew sync <name> off` | Takes an ordered sync back (`payments: sync taken back`) | Asks first |
| `/crew pause <name>` · `/crew resume <name>` | Holds a member, lets it go on | `pause <name>` runs at once; `pause all` and `resume` ask first |
| `/crew run <name>` | Tries it again now (after a failure; also makes a copy again that is gone) | Asks first |
| `/crew stop <name>` | Ends its run and pauses it | Runs at once |
| `/crew talk <name>` | Opens the member's own window | Asks first |
| `/crew compact <name\|manager>` · `/crew clear <name>` | See above; typed, `compact` does not ask and `clear` does | Ask first; `compact manager` is typed by you |
| `/crew budget <work> +20` | Gives a work item more messages | Asks first |
| `/crew close <work>` | Closes a work item. In a crew with submanagers it asks first while somebody still works on it | Runs at once; with somebody still at work the manager is told who, and has to say it again |
| `/crew limit <name\|manager\|all> <usd\|none\|default>` | The spend limit for a month | Asks first |
| `/crew spend [month\|last\|YYYY-MM\|all]` | What each seat and each work item cost | Runs at once |
| `/crew notes [name\|shared\|decisions]` | How many notes each book holds, or the notes of one ("What the crew remembers") | Runs at once |
| `/crew sheet` | What a new conversation of the manager's is given | Runs at once |
| `/crew share <name> <n>` · `/crew refuse <name> <n>` | Your yes or no to a member's note for others | Asks first |
| `/crew drop <name\|shared\|decision> <n>` | Takes a note or a decision out, after a question | Asks first, with that same question |
| `/crew instruct <all\|manager\|name[,name]> <text>` | Gives the seats named one more instruction of yours ("Your harness: instructions") | Asks first |
| `/crew instructions` | Lists the instructions in force | Asks first |
| `/crew uninstruct <id>` | Drops one, after a question | Asks first |
| `/crew hook <all\|manager\|name[,name]> <guard\|help> <before\|after> <tool\|*> <command>` | Gives the seats named one more hook of yours: a command that runs around their tool calls ("Your harness: hooks") | Typed by you |
| `/crew hooks` | Lists the hooks in force | Typed by you |
| `/crew unhook <id>` | Drops one, after a question | Typed by you |
| `/crew changes` | The changes to Crew itself, newest first, the delivered version, and what waits ("A change of Crew, live and back") | Runs at once |
| `/crew back` | Takes the last change to Crew out, at once, also beside members at work | Asks first; the question names the change and who is stopped |
| `/crew now` | A change that waits goes in now; members at work are stopped and get their mail again | Asks first; the question names what goes in and who is stopped |

## On Windows

Crew is written to work on Windows, and it was built with no Windows machine at hand. Everything below is built from
the platform's rules and tested as text on a machine whose paths have a Windows shape.

**The first real run on Windows** (December 2026, Windows 11, Claude Code 2.1.353) got this far: the mod loaded,
`/crew init` made the office and wrote the launcher, and the window Crew opened for it stood in the office folder
and answered `'open-shop.cmd' is not recognized as an internal or external command`. The row "Starting a new
terminal window" below says why, and what was changed. No other row of the table has a result on record yet.

| Built for Windows, not yet run there (one row says what a run showed) | What to do if it does not work |
|---|---|
| The launcher `open-<product>.cmd` and each member's window script `.crew\open\<name>.cmd` | Each is a short text file: open it in an editor. Running its `claude` line by hand in the folder it names does the same |
| `crew-back.cmd` | By hand it is this: delete the folder `.crew\live` in the office and open the crew with its launcher. It then runs as it was delivered. Type `/crew back` before you close it, once for each change you want out: your changes are still in the store, and the next start would put them on again |
| Starting a new terminal window (`cmd.exe /d /c start cmd.exe /k .\<name>.cmd`) | **What the first run showed:** Crew named the script by its name alone (`/k open-shop.cmd`). Windows looks for such a name in the current folder, but not where the variable `NoDefaultCurrentDirectoryInExePath` is set, and on that machine it was set. Crew now writes `.\` in front, which names the file in the current folder outright. Measured on that machine in plain cmd: `t.cmd` is refused, `.\t.cmd` runs. Not run yet: the same through `start`. **If a window still cannot start its script:** type `.\<name>.cmd` in that window, or use the path Crew prints (`orders: no terminal could be started. Start it by hand: <script>`, or after 60 s `orders: no window reported back. Start it by hand: <script>`): double click that file. The same path is the last line of the member's open row |
| Windows Terminal instead of the plain console | Not the default. Set in `crew.json`: `"terminal": ["wt.exe","-d","{dir}","cmd.exe","/k",".\\{name}.cmd"]` (in JSON a `\` is written twice) |
| `git` found by its bare name | `git was not found: install Git for Windows or put it on PATH` |
| `claude` found in `.local\bin` under your home folder, or on `PATH` | `claude not found — set claudePath in crew.json` |
| `/crew bring` copies with `robocopy` | Copy the file by hand into `members\<name>\repo` |
| A member's push with the login of Git Credential Manager | Push once from your own folder and sign in there. If a member's push still fails with no login found, push its branch yourself: it is in your repository |
| The two files a member is started with (`.crew\kit\`), and the copies of your skills under `members\<name>\.claude\skills` | When a member lacks a skill or a server you gave it: `/crew permissions <name>` shows whether it has it, and a new start is needed for most |
| Crew's own fetch: its command, its variables (an empty `GIT_ASKPASS`), paths that git prints as `C:/…` | If a window asks you for something at every round, or `fetch failed` lines keep coming: `/crew fetch off`. The numbers then go by your own `git fetch` ("Fetching") |
| Deleting a member's or a crew's files: the move aside (`move`), the look for links, the small trial before the first deletion, `rmdir` | The answer names what is still there. Close every window Crew opened for it, also one that shows only a prompt, and type the command again; or delete the folder it names by hand |
| Long paths | Keep the office near the drive's root (`/crew init shop C:\crew\shop`): every copy is a full checkout under it |
| The signs (`▌`, `●`, `◌`), the bar (`━`, `─`) and the colour of `cold` (`#5f87af`) in the pane | Nothing to set: the percentage is always written, and the word `warm` or `cold` stands in the details, so nothing is lost when a terminal draws them badly |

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

- A member reads and changes only its own folder `members\<name>` (its copy and its document). A colleague's folder, a
  colleague's path inside one shared repo and your own real repos are refused for it, with the owner to ask.
- A submanager reads the folders of its members and the work items it has a part in, and changes nothing there: it writes only its own
  folder and `work\<W-n>\modules\<name>\`. It starts without a shell.
- A member ends only its own processes, by pid or by port. `pkill` and `killall` are refused for it.
- Members commit locally on their branches `crew/<member>/…`. Everything on the server (a push, a pull request, a merge,
  an issue, a pipeline, a release) is refused for a member until you allow that very thing, and so is every skill, MCP
  server and plugin you did not assign to it ("What a member may do"). A command that changes something on GitHub or
  Azure DevOps and that Crew does not know counts as `admin`.
- `git stash` (one stack shared with your repo) is refused for every member that works in a copy, and starting Claude
  itself for every member, whatever you allow. All of these are seat belts against mistakes, not walls: a member's process can reach whatever your shell
  can.
- A member cannot change the git settings a fetch runs by, whatever it may push. A member's copy shares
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
- Nor does a member write any other git setting that your own git reads. A real git showed why: a program that a
  member's copy had named in `core.fsmonitor` was started by the next `git status` in the owner's own folder, since
  the copy shares its settings with it. Refused, with `Git's settings are the boss's: their own folder reads these too.
  For one command: git -c <key>=<value> <command>.`: every `git config` command that writes, into the repository's own
  file, with `--global` or with `--system`. What the text names is the way to do it: `git -c user.name="A B" commit`. A
  member at a desk of its own may set any other setting in a repository it makes there. The limit: a program named in a
  filter of the repository (`filter.<name>.clean`, what Git LFS uses) runs with every `git status`, yours and Crew's;
  nothing switches filters off, and a member that gets one in by a script gets it run.
- You can ask the manager to hire, fire, change a model, allow a member something, set a limit, raise a budget or give
  an instruction: it runs the `/crew` command for you, and each of these asks you first: `Run /crew …?` ("Commands in
  plain words"), and for a member that is let go the question that names what will be lost. If you turn the questions off,
  hiring, a model and an instruction ask no more; letting a member go, rights, limits and budgets still do. Yours alone stay: your hooks
  (`/crew hook`, `/crew hooks`, `/crew unhook`), `/crew init`, `/crew open`, `/crew delete`, `/crew compact manager`, and
  every yes. The manager's model runs a command only in a turn that a prompt of your own started, never in a turn that
  team mail started. It cannot edit the team file or the launcher, nor read or change your `harness.json`, the office's
  copy of it, or the lines your hooks left.
- A `/crew` command that you did not type (a schedule, a background task, another session or another plugin raised
  it) is not run.
- A sync of a member's core is ordered by you: with the button, with the command, or with your `Run` when Crew
  asks `Run /crew sync <name>?` for the manager. Nothing of a sync starts a run unless you answered `now`, typed the
  command, said `Run` to it or turned the manager's questions off, and Crew changes no file, no branch and no commit of
  your own folder for it ("A sync of a member's core").
- A guard hook of yours refuses a tool call when its command says no and when its command fails, for every seat you
  named, the manager too ("Your harness: hooks").
- Mail is typed and budgeted, so it cannot loop: a question gets exactly one reply, a reply can never be answered,
  each pair has a small budget per work item, and a work item pauses and tells you when it has used its messages. The
  spend limit is the last brake.
- Crew trusts an office folder as you trust a program: its `crew.json` can name programs that Crew starts. Do not open or
  delete an office that somebody else gave you.

## What it costs

Measured 2026-11-10 with real sessions on three small services (manager on sonnet, members on haiku), on an earlier
build. Not measured again since:

| | Time | Manager | Members |
|---|---|---|---|
| Hire three services (read the repo, write `SERVICE.md` and card; the manager writes the architecture document) | 30 s | $0.05 | $0.009 |
| One feature across two services: plan, contracts, build, tests, reports | 50–150 s | $0.12–0.14 | $0.012–0.023 |
| A change that needed one contract decision: ask a colleague, escalate, decide, build | 55–80 s | $0.07–0.09 | $0.008–0.014 |

Measured 2026-11-11 with one member on sonnet: its hire $0.054, and one small order about $0.025 (its month went from
$0.054 to $0.079). A turn in a member's own window shares the cache of its mail runs: the window's first turn read
55,123 tokens from the cache and wrote 1,609 (its price in dollars was not noted; a mail run of that size cost $0.02).

Why it stays low: no session runs while it has no mail; a service member starts lean (the shell, Read, Edit, Write,
Glob, Grep and the mod's own three tools; no browser integration), and a member without a repo has Claude Code's own
tools beside that; no member loads your global settings, skills, plugins or MCP servers unless you assigned them;
every member sends
the same first bytes, so most of a request is read from the cache; the manager is woken once for a batch of reports;
an idle team runs no session at all. What the office itself starts while the team is idle is git, not a model:
about four short processes for each member's base every 10 minutes ("Fetching"; `/crew fetch off` ends it), and
a handful more for a member whose base got new commits ("A sync of a member's core"). A sync of a core starts a
run only when you order it with `now`.

## Where things are

| | |
|---|---|
| The office | `C:\Users\you\crew\<product>\` (see the folder drawing above) |
| Which session holds which seat, and where your crews are (Crew's, not to edit) | `C:\Users\you\.crew\registry\` |
| Crew's own code with your changes, one store for all your crews (Crew's, not to edit) | `C:\Users\you\.crew\code.git` |
| A member's own document | `members\<name>\SERVICE.md` (a custom member: `JOB.md`; a submanager: `MODULE.md`) |
| Notes, shared notes, decisions (written once, one file each) | `.crew\notes\<name>\`, `.crew\notes\_shared\`, `.crew\notes\_decisions\` |
| Who stands under which submanager (yours to change with `/crew move`) | `.crew\modules.json` |
| What you typed for an open work item, and what goes along with its orders (the office's, not to edit; gone when the item is closed) | `.crew\items\` |
| What a submanager knew that was let go | `work\modules\<name>.md` |
| The spend log | `.crew\spend\<YYYY-MM>.jsonl` |
| What each member may do (yours to set with `/crew allow` and `/crew deny`) | `crew.json`: `may`, `skills`, `servers`, `plugins` |
| What was refused to a member | `.crew\refused\<name>.jsonl` |
| What a member's next session is started with (the office's, not to edit) | `.crew\kit\<name>.json`, `<name>.run.json`, `<name>.window.json` |
| The copies of your skills that are assigned to a member (the office's, not to edit) | `members\<name>\.claude\skills\` |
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
npm run gates                   # claude plugin validate . && tsc -p . && claude plugin test .   (more than 5,800 tests)
python3 -I tests/e2e/run.py     # real sessions on three tiny services (they cost real tokens); rewritten for the current build, not run since
```

The one session started with `--plugin-dir` is there for the typecheck: Claude Code writes its type declarations into
`.claude-plugin/types/` when an interactive session loads the mod from the folder, and `tsc` reads them there. They
are not part of the repository. The mod has no dependencies: the typecheck fetches TypeScript 5.6.3 through `npx`,
so there is nothing to `npm install`, and installing the mod downloads nothing but the mod.

The tests stand in `tests/`, those of submanagers and of the memory in `tests-modules/`: the validator looks at the types of
everything in `tests/`, and at none above 8 MB.
