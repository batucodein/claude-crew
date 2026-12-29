# The office (`src/host/host.ts`) — builder notes

How the office is put together. Behaviour is `docs/PROTOCOL.md` (5, 6, 12 to 16, 19, 21 and 22); the API is
`docs/MODULES.md` ("Roles"). This file adds the parts a builder would otherwise have to invent. Where this file and
PROTOCOL disagree, PROTOCOL wins — and say so.

Four words used throughout. The **books** are `host.json` (queues, open items, each seat's figures, the month's
spend) and `crew.json` (the roster). Who stands under which submanager is a second file beside the roster,
`.crew/modules.json` (the **positions**), read with it and kept as `crew.modules`. A **window** is a member's own
session that the boss opened in a terminal to talk to it himself. A **copy** is a member's git worktree of the boss's
repo, under `<office>/members/<name>/repo`.

## One mutex

Everything that reads-then-writes office state (`crew`, `host`, `runtime`) runs under one promise-chain mutex
(`serial(fn)`): the cycle, every tool handler (`send`, `card`, `work`, `spend`, `note`, `decide`), every boss action
(`hire`, `set`, `limit`, `compact`, `clear`, `open`, …), the part of `turnStart` that follows a new session id, the
booking of a reading of the manager's session, the result of a hand-over to the manager, the `entered()` of
`bossContext`. The manager's sixth tool, `command`, has no handler here: the wiring (`hooks/register.tsx`) runs the
command it is given through the same function as the typed `/crew`, so it reaches the same boss actions, each under the
mutex as it does when typed. Its question to the boss is put before any action is called, so nothing waits on his answer
under the mutex.

Outside it, on purpose:
- Everything that asks git how far a seat is behind, and every fetch (cycle step 4a): the look at each seat's two
  commits, a round of fetches, the write of `.crew/sync.json`, and the question to git in the middle of `set <name>
  base=<branch>`. A fetch may run for 60 s, or for 10 minutes. Only what a fetch brought enters the books under the
  mutex (`applyFetched`).
- Every question to git about a member's core (cycle step 4b): a look, the question behind a sync that ended, the
  commit of an onboarding that was reported done, what a mail with an order needs, and the questions of `sync
  <name> done`. Each may take 5 s. What they found enters the books under the mutex: in the cycle (`applyCore`),
  and for `done` in the second half of the command's own action.
- What a prompt carries of the memory (`forRun` in `launch`, `forManager` in `handOver` and `bossContext`, `compacted`),
  the lists of `/crew notes`, `/crew sheet` and the open book, and git's questions about the files that notes name
  (`marks`). They read; what follows from them for the books is written under the mutex ("The memory", below).
- `turnStart` and `turnEnd` set their flags at once (the guard reads them); `bossContext()` reads the manager's queue
  and marks what rides as `submitting`; `view()`, `input()`, `status()` and `guardCtx()` only read.
- A member run: `launch` reads the state as it stands to build the frame, and when the run ends it pushes a
  settlement onto a queue and calls `kick()`; the next cycle applies it.
- **Everything that can wait.** The office's heartbeat is written inside a cycle, and a second terminal takes an
  office whose beat is 45 s old, so nothing slow may hold the mutex: the engine's answer to a reading of the
  manager's session (`inTime`, ten seconds at most); every git command of a hire, a bring and `/crew run` (a checkout
  takes minutes); the look at the copies after an office's start (`checkCopies`); the two git questions about what
  a settled run left (`gitWords`, below, "The record"); the start of a terminal for a window (`startTerminal`); the liveness check that `clear` makes (`claude agents`). Each of these does its slow part
  first and then enters the mutex to change the books (`act`, or `serial` directly), where it checks again what it
  found before it left: the roster, whether the office still holds the folder (`hostLoaded`), whether it was stopped.

Tools and boss actions go through `act(fn)`: under the mutex, then `kick()`. It first looks at `crew.json` as it is on
disk (`readCrew`): most actions write that file, and one that started from the copy of the last cycle would undo what
the boss edited by hand since. It never rejects: a throw is answered as `failed: <message>`. While the office does not
hold the books — `crew.json` or `host.json` is not loaded, another office holds the folder (`hostLoaded` is false:
PROTOCOL 1, view only), or the office was stopped — it does nothing and answers `the office is not ready: <halted>`
(`send`: `NOT SENT: the office is not ready: …`). The "stopped" case matters for the actions that leave the mutex: a
hire whose git call comes back minutes later, to an office the wiring has stopped and replaced, must not write its old
books over those of the office that holds the folder now. Actions whose slow part runs outside the mutex (`hire` of a
service, `bring`, `run`, `clear`) are wrapped in `unlocked(fn)`, which answers a throw as `failed: <message>` too.

`kick()`: if a cycle is running or already queued, set `again`; else start one. After a cycle, `again` → one more
pass. Passes in a row that each wrote mail of the office's own (`wrote`: a `write` step, a notice) are counted; at
`MAX_PASSES` (16) the rest is left to the timer, logged, and the boss is told once (`loop`). A pass that a run's event
or a tool call asked for is not counted: a busy crew kicks often. The loop of passes also ends, without a word, after
16 passes of any kind and whenever somebody waits for the mutex (`queued`, counted by `serial`): the office then
kicks again, which queues the next round behind whoever waited. A cycle that throws is logged and shown to the boss
once per reason (`trouble`). `ui.changed()` follows every round of cycles.
`settled()`: resolves when no cycle is running or queued, no settlement waits, nothing is being handed to the manager,
no run is in progress and no git question about a record or about the files of notes and no reading of the branches is
out (`asking`): a test that awaits it sees a run's whole record, the branches and the marks of the last look. A round of
cycles that has more to look at kicks before it tells anybody that it is over.

Timer: unless `deps.autoTick === false` (tests), a loop of `await sys.sleep(nextLook())` then `kick()`. `nextLook()` is
2 s while anything moves — a run in progress, a hand-over under way, mail in `outgoing`, or a seat that could be
started (`schedule.startable`) — else 5 s, and 15 s once nothing has moved for two minutes. While any window is open
or opening (`runtime.windows` is not empty) it never slows below 5 s: a beat goes stale in 90 s, and what the boss
does in a window is booked while he does it. An office whose conversation was moved here (`deps.movedFrom`) and that
looks on is at 2 s for its first minute. A wait the engine cancels (a hot reload) ends the loop.

With `deps.hidden` (PROTOCOL 1 A conversation that moves) the loop sleeps at most 3 s at a time and asks it after each
sleep: one question inside this process, no file. When it answers true the look comes at once in an office that holds
the folder, and does not come at all in one that does not.

`stop()`: ends the loop and every child (reason `stopped`), and waits for a beat that is on its way (`beating`), which
would take the folder back. An office that holds the folder then ends what its members' runs left running (`sweep` of
every member's session id, see Leftovers; nobody waits for it) and takes its beat away (`unbeat`, so the next office
need not wait for it to go stale). `stop` resolves when that is written, and never rejects: the wiring lets the end of
the session wait for it, a second at most. An office that only watched does neither: the runs are the other office's,
and they carry the same marks.

`retire()`: the end of an office whose place a newer load of the mod's code has taken, in the same process (PROTOCOL 1
One office; `deps.load`). It is found in two places: by the beat of a cycle (`replaced`), and by `outdated()`, one read
of the row before anything runs under the mutex, before `save()` and `saveSync()` write, before a run is started and
before mail is handed to the manager: a hook of the old code can bring an action seconds before the next cycle. From then on `retired`, `stopped` and
`hostLoaded = false` hold for good (`start` does nothing), settlements and lines that wait are dropped, and everything
for the screen goes through one object, `ui`, that is silent. What was in the middle of its steps goes on to its end and
changes nothing: the `Sys` the office works with is one of its own, whose writes (files and registry) are refused from
then on. Its children are ended. No beat, no `unbeat`, no `sweep`,
no write. One line in the debug log says so. An office without `deps.load` never retires.

Telling the boss, three ways:
- `tell(key, line)` shows a line once per `key` (toast, notification, transcript; the keys are kept in `host.told` and
  taken away by `untell` when the reason is gone). Keys: `pause:<scope>`, `fail:<seat>`, `hold:<seat>`,
  `elsewhere:<seat>`, `stuck:<id>`, `kept:<name>`, `limit:<seat>`, `nocost:<seat>`, `window:<seat>`, `live`,
  `handover`, `loop`, `harness:<stamp>:<error>` and `hook:<id>:<seat>:<reason>` ("The harness" below).
- `trouble(what, error)` is for something the office goes on without (a file that could not be written): logged every
  time, shown once per distinct reason. `warn` is `trouble` for the places that must not throw (a settlement, a
  booking).
- `say(line)` is for how something the boss asked for himself ended (a compaction, a `/clear` he typed in a window):
  a toast and a transcript line, each time.

## A cycle

1. `now = await sys.now()`.
2. **crew.json** (`readCrew`). At start, and when the file changed on disk since the office last read or wrote it (the
   size and mtime of its `DirEntry` in the office folder listing; not while the office holds a crew change it has yet
   to save): `loadCrew`. `broken` → `runtime.halted = "<path> cannot be read"`, `none` → `"no crew.json in <office>"`;
   stop here (no ingest, no run, no write). A file that was read makes the office resolve `claude` again (step 7),
   reconcile (step 6) and look at the window scripts and the launcher again (step 8). When the office holds the
   books, `keep(before, read)` runs first: a member or work item the office knew that the file no longer holds is put
   back (the crew counts as changed, so it is written back) and the boss is told once per name (`kept:<name>`); the
   key leaves `told` when the name is in the file again.
   **The positions** come with it: `loadCrew` reads `.crew/modules.json` too, and either file's stamp (`crewStamp`,
   `modulesStamp`) makes the office read both. `unplaced` is the path of the file of positions while it is there and
   neither it nor its `.bak` can be read: the crew then has no `modules`, and the file is looked at again in every
   cycle, without a step 6 or 8 for it. `keep` reads the positions again for the members it put back. `unused` is that
   path while the `.bak` stands in for the file, which is looked at again in the same way. Before step 6 `placedLook`
   writes the `.bak` after a file that was read (else one slip in a second edit by hand would bring the positions of
   before the first one back, and step 6 would hand work over by them), and says at the second look that finds it so
   that the file cannot be used (`told`: `positions`).
   **2a. The branches** (`headsLook(team)`, PROTOCOL 10 The branch a seat stands on). Example: the model of `orders`
   ran `git switch -c crew/orders/W-3` in its copy; this step of the next cycle is what brings the new name to the
   row. It stands here, before anything can end the look, so an office that only watches (step 4) and one that is
   halted in step 3 or 7 show the branches too; a cycle that step 2 stopped does not get here. Two things happen.
   First `heads.only(<the folders of headFolders(team, office)>)`: the manager with the office folder and every
   service with its `root`; what was learnt of any other folder is forgotten. That is done at every look. Then,
   unless a reading is still out (`headsOut`), `readHeads(seats)` is started and **not awaited**: the cycle is not
   made longer by a file for each seat, and the one question to git about a folder is too slow to stand under the
   mutex. (Awaited, the reads also moved the moment at which step 9 applies a settlement.)
   `readHeads` (`headsOut = true`, `asking += 1`, so `settled()` waits for it): for each seat `heads.peek(folder)`,
   one `sys.read` of `<git folder>/HEAD` and no process, and `heads.due(folder, at)` notes the folders git may be
   asked about now; `show()`; then for each due folder `heads.find` (one `git rev-parse --absolute-git-dir`, 5 s at
   most) and `peek` again, where a seat whose file now says nothing is taken out of what was seen; `show()` once
   more when anything was asked. `show()` puts what was seen into `runtime.heads` in the seats' own order (so the
   same branches are the same JSON text, whichever order they were read in) and calls `deps.ui.changed()`, only
   when that text differs from what was there and the office is not stopped. That call is how a branch that
   changed in a look where nothing else did reaches the pane: the look's own `ui.changed()` may be over by then.
   The first `show()` stands before git is asked, so what the files said is on the screen while a slow git has yet
   to answer. Nothing is written, in the books or anywhere else. Never throws: an error is logged (`the branches
   could not be read: …`), and `finally` clears `headsOut`, takes `asking` back and calls `release()`.
   What the office keeps in memory for this step, and loses at a restart: `heads` (one `headsOf(sys)` for the
   office's life: for each folder the git folder git named, when git was last asked, and whether its file was
   missed since git last answered; `src/io/git.ts`), `headsOut` (a reading is out), and `runtime.heads` (seat →
   `{ branch, commit }`, what `seatRow` copies into `SeatRow.head`; a seat that is not named has no repository or
   nothing is known of it; absent until the first reading came back).
   Not run: never on a real system, and never on Windows. A reading that is out when the office is stopped still
   asks git about the folders that were due; nothing is drawn and nothing is written then. A `HEAD` whose read
   never returns (a file that is no plain file) would leave `headsOut` set for good, and the pane would keep the
   last branches; whether the engine's read can hang so is not known.
   Before all of this the cycle asks `deps.hidden`. An office that nobody sees and that does not hold the folder ends its
   cycle there, with `runtime.halted = OFFICE_ELSEWHERE`. One that holds it goes on to step 4 and calls `giveUp` in place
   of the beat: `watchOnly` (what `other` does below), a wait for the ended children (3 s at most), `sweep`, `unbeat`. The
   beat is taken away last, since the next office starts the same conversations at its first look.
3. **host.json.** While the office does not hold the books (`hostLoaded` is false: at start, and in every cycle of an
   office that only watches): `loadHost`. `broken` → halted as above, stop here. `none` → `newHost()`. `hostRead` is
   set: from here on `host` is at least what the file said, which is what a watching office judges the manager's
   limit by.
4. **Heartbeat.** `beat(sys, office, nonce, now, load)`, where `load` says which load of the code asks and what this
   office is to the folder so far (`new`, `view`, `holds`); `replaced` → `retire()` (above), nothing more; `other` → end every child (`stopped`), forget the settlements, the
   spend lines that wait for the log (`unlogged`: they go with the books this office gives up), the `running` marks
   of runs that have no child (they are the other office's to settle: it finds them in `inflight`) and the windows it
   knew (`runtime.windows = {}`); the office's copy of the harness is read from disk for the pane's tab (`loadHarness`:
   `ok` → shown, `none` → an empty one, anything else leaves what was last shown) and `harnessLoaded = false`;
   the notes are read for its tab `Notes` (`crewNotes.look`);
   `hostLoaded = false`, `runtime.halted = OFFICE_ELSEWHERE` ("the office is running
   in another terminal"), stop here. (`beat` writes this office's own beat at most every 10 s; another office's beat
   counts for 45 s.) Otherwise, when `hostLoaded` was false, the office takes the folder: `hostLoaded = true`,
   `retryAt` and `compactAsked` are emptied, every `host.inflight` entry is a failed run (`failed(seat, "the office
   stopped during its run", ids)`, see Settlement), what the conversations of those seats and of the ones in
   `compacting` had read of the memory is forgotten, and `inflight` is emptied, `host.compacting` is emptied (a
   compaction that was cut off failed nothing and is not tried again), `windowSeen` and `hookSeen` are emptied, the scripts are due
   (`scriptsDue`), the harness is to be read anew (`harnessLoaded = false`: another office may have written its copy
   since), and the copies are due for a look (`copiesDue`, when any member works in a copy); with
   `deps.briefed` the current session's entry is added to `host.briefed`. The host counts as changed, so the first cycle
   that runs to its end saves. With `deps.movedFrom`, what the books hold by that id (`briefed`, `harnessSeen`,
   `notesSeen`, the kept total) is put under the session's own (`movedHere`); `crew.json` follows with a turn
   (`followManager`). A takeover thus starts from the files as they are, like a start. Last, `registerTeam(sys, office,
   team)` puts the registry right for everybody in `crew.json` (PROTOCOL 2 The registry); it writes only the rows whose
   files are missing or wrong, and one that cannot be written is logged and passed. Behind it two things that an earlier
   office left are deleted: the notes of members an older Crew let go (`dropFormerNotes`: only names in `retired`), and
   the files in `.crew/items` of work items that are closed (`modules.closed()`).
   **4a. Behind, and the fetches** (PROTOCOL 10 How far a seat is behind). Example: the member `payments` works in
   a copy of the repository `payments`, and its base is the branch `main`, which follows `origin/main`. Crew starts.
   This step of the first cycle that holds the folder reads `.crew/sync.json` and starts one round: one `fetchBase`
   for the one base. The cycle does not wait. When the fetch has ended, its result lies in the list `fetched` and a
   cycle was asked for (`kick()`); this step of that cycle takes the result into the office's copy of the file,
   starts a look, the look counts once for the seat's two commits, and the row reads `…/W-3 · 3 behind`.
   The step is two calls, right behind the take-over of step 4 and before step 5:
   - `applyFetched(team)`, plain work under the cycle's mutex, no file read and no process. For each entry of
     `fetched` (emptied here): an entry whose base no member has any more is dropped and nobody is told. Else the
     base's row in `sync.bases` is found (`baseRow`, by the folder however it is spelled) or made. `retargeted(row,
     follows)` writes down what the base follows; when that is another ref than before, `fetchedAt` and `last` are
     dropped, what was told of the base is forgotten (`untell('fetch:<source>|<base>')`) and the base leaves
     `stoppedAt`. An entry of a round that only asked (`only`) ends here. An entry with no `end` (no fetch is made
     for the base: it follows no branch of a remote) drops `fetchedAt` and `last` and forgets what was told, when
     git did answer. `raced` changes nothing. `ok`: `fetchedAt = at`, `last = { end: 'ok', at }`, `untell`, out of
     `stoppedAt`. Every other end: `last = { end, at, line }`, into `stoppedAt` when the end is `time` (out of it
     otherwise), and `tell('fetch:<source>|<base>:<end>', line)`: a toast, a notification and a transcript line,
     once, because the key is kept in `host.told`. For a fetch that is not made the key is
     `fetch:<source>|<base>:skip:<line>`: it has four reasons (a helper program reaches the remote, the
     repository's own config names a credential helper, the repository's own config names an ssh command that is
     not a plain one, his ssh program is not OpenSSH), each asks something else of the boss, and the next one is
     told once the first is put right; `untell` forgets all of them with the others. Then `saveSync()` is
     started, not awaited.
   - `behindLook(team, true)`: `refs.only(<the folders of behindSeats(team)>)` and `counts.only(<their names>)` at
     every look (what was kept of a seat that left the team is forgotten); then, unless a look is still out
     (`behindOut`; `behindAgain` is then set and one more look follows it), `readBehind(team, seats, true)` is
     started and **not awaited**.
   In step 4, where another office holds the folder, the same look is started as `behindLook(team, false)` and
   `fetched` is emptied: such an office draws what the other one stored (`lookOn`, `src/io/behind.ts`) and starts
   no process.
   `readBehind` of the office that holds the folder (`behindOut = true`, `asking += 1`, so `settled()` waits):
   1. `loadSync()` while `syncState` is not `ok`: one read of `.crew/sync.json` (`readSync`, without its retries: a
      file that cannot be read is read again at the next look). `read` or `none` → `sync` is the file's content,
      `syncState = 'ok'`, and every number that is written down goes to `counts.put`, so an office that starts
      does not count again. `broken` → `syncState = 'broken'`, `syncThere = true`, and once for the office's life
      `trouble('fetching waits', '.crew/sync.json cannot be read; /crew fetch on writes it anew')`: the switch
      is not known, so nothing is fetched by itself and nothing is written. The line names the file without the
      office's folder: `trouble` cuts a reason at 160 chars, and behind a long folder the words that say what to
      do would be what is cut.
   2. `roundDue(team, at)`, only with `syncState === 'ok'`. The first time: `firstRound = true` and
      `startRound(team, sync.fetch ? 'regular' : 'follows', at)`. Later, while `sync.fetch` is true and no round is
      out (`roundsOut === 0`): a `regular` round when `at - roundAt >= ROUND_MS` (10 minutes), or when the clock
      was set back (`at < roundAt`). Else, with no round out: the bases that have no row in `sync.bases`, are not
      in `metAt` and not in `flying` (a hire since the last round) are noted in `metAt` and started as
      `startRound(…, only)`, which is no round: `roundAt` is not moved. Two actions of the boss start fetches
      too, without a look: `fetch on` a regular round, and `set <name> base=<branch>` the one new base (Tools
      and actions).
   3. For each seat `refs.peek` (files only; the time of the owner's `FETCH_HEAD` goes into `hisFetch` by the
      repository), then `show(facts())`: what the files said is on the screen before git is asked.
   4. For each seat whose reading was `due`: `refs.ask` (one `git rev-parse`, 5 s) and `peek` again. Then for all
      seats side by side `counts.count` (one `git rev-list --count` where a count is due; `refs` and `counts` hold
      the limits themselves, so a look where nothing moved starts nothing).
   5. When the office is stopped, no longer holds the folder, or `crew` is another object than this look started
      with (a hire, a new base), the look ends here and stores nothing. Else `show(facts())` again, `sync.seats`
      is built anew (for each seat the target with its commit, the folder's commit, the number, `from`, `shallow`,
      and `rest` copied from the entry before; a seat of which nothing could be read keeps its entry while its
      target is the same), `sync.bases` loses every base no member has, and `saveSync()` is awaited.
   `facts()` is `storedFacts(sync, seat)` for each seat (the base, what it follows, `crewAt`, `last`) with what
   this look read added: `shallow`, `hisAt`, and `count` from `counts.get` for the two commits, only when the
   reading's target is the ref the books name now. `show` puts them into `runtime.behind` and calls
   `deps.ui.changed()` only when their JSON text differs. Nothing in the facts depends on the clock; the view works
   the 25 minutes out (`behindRow`). `finally`: `behindOut = false`, `asking -= 1`, `kick()` when `behindAgain`,
   `release()`. Never throws: an error is logged (`how far the seats are behind could not be read: …`).
   `startRound(team, mode, at, only?)`: the bases are `only ?? basesOf(team)` (each base of each repository once),
   and in a `regular` round without the ones in `stoppedAt`, unless `hisFetch` of the repository is later than the
   stop and not ahead of the clock. None due: `roundAt = at` for a round. Else `roundsOut += 1`, `asking += 1`, and
   every base goes to `fetchOne(base, mode)`, all at once and not awaited; when all have ended, `roundAt =
   sys.now()` for a round. `fetchOne`: a base that is in `flying` answers that promise (whoever asks meanwhile takes
   the fetch under way), unless what is under way only asks what the base follows (the base is in `questions`) and a
   fetch is wanted: that is no fetch, and one is chained behind it. Else its work is chained behind `repoBusy` of its
   repository (one fetch for a repository at a time): `followsOf` in the mode `follows`, else `fetchBase` with
   `FETCH_MS` (60 s) or, in the mode `asked`, `FETCH_ASKED_MS` (10 minutes); the result is pushed to `fetched` with
   `sys.now()`, and `kick()`. Never rejects. What a `fetchBase` asks git before it fetches is three short
   questions: what the base follows, the remote's address, and the settings through which a fetch starts a
   program that no word of its command switches off (`git config --show-scope -z --get-regexp …`: a remote's
   `vcs`, a credential helper, the proxy program of a `git://` address, the ssh command and the kind of ssh, each
   value with the place it comes from; the ssh command is judged by that place as the helper and the proxy
   program are). The
   fetch is the fourth process, and it is not started where one of the answers says so (`skip`) or is no answer
   (`failed`; an answer about the settings of which the engine handed on only the first part is none).
   `saveSync()`: one write after the other on the chain `syncWrites`; nothing while the office is stopped, does
   not hold the folder or `syncState` is not `ok`; nothing either while no file is there and the copy is the
   empty one (a team without a copy never gets the file); else `writeSync`, which writes only when the text
   differs. A write that fails is a `trouble` (`.crew/sync.json could not be written`).
   Where the office takes the folder (step 4): `syncState = 'unread'`, `firstRound = false`, `roundAt =
   undefined`, `stoppedAt`, `metAt` and `fetched` are emptied. So a take-over reads the file anew (the other
   office may have written `"fetch": false`), fetches as at a start, and tries a base again that was stopped at
   its time.
   What the office keeps in memory for this step, and loses at a restart:

   | Name | What it holds |
   |---|---|
   | `refs` | One `refsOf(sys)`: git's answers for packed refs and for a reftable repository, by the state they were asked in; whether a question is out for a seat, and when one last failed |
   | `counts` | One `countsOf(sys)`: for each seat one pair of commits and its number; whether a count is out, when one last failed, when one was last made |
   | `sync`, `syncState`, `syncThere`, `syncLoading`, `syncWrites` | The office's copy of `.crew/sync.json`; `unread`, `ok` or `broken`; whether a file is on the disk; the read that is out; the chain of writes |
   | `behindOut`, `behindAgain` | A look is out; one more is wanted when it is back |
   | `firstRound`, `roundAt`, `roundsOut` | The round of this office's start was started; when the last round ended; rounds under way |
   | `flying`, `questions`, `repoBusy` | The fetch under way for a base; the bases for which what is under way only asks what the base follows; the last fetch queued for a repository |
   | `stoppedAt` | Bases whose fetch was stopped at its time, and when |
   | `metAt` | Bases that came to the team after the first round and were fetched once for it |
   | `hisFetch` | The time of the owner's `FETCH_HEAD`, by repository, as the looks read it |
   | `fetched` | Fetches that ended and are not in the books yet |
   | `runtime.behind` | Seat → `BehindFacts`, what `seatRow` hands to `behindRow` for `SeatRow.behind`; absent until the first look came back |

   On the disk: `.crew/sync.json` (the switch, each base's `follows`, `fetchedAt` and `last`, each seat's entry)
   and, in `host.told`, the keys of the lines that were told. So an office that starts later does not tell a
   failure again, and a base stopped at its time is tried again by it.
   Not run: never with a real git or a real session, and nothing on Windows. Not watched: whether the engine's
   time limit ends git's own helpers with git (a fetch that is stopped may leave ssh or the https helper at work,
   and the next fetch of that repository is then started beside it); what two offices on one folder do to
   `.crew/sync.json` in the moment one takes over from the other (each write is the whole file); a look that
   never comes back, which would leave `behindOut` set for good.
   **4b. The core of each seat, and a sync of it** (PROTOCOL 10 A sync of a member's core). Example: the
   onboarding of `payments` was reported done at commit F of its folder, so the books hold `coreMarks: { seen: [F]
   }` for the seat. Two commits of a colleague reach `origin/main`. The fetch of step 4a moves the ref, the look
   reads another target commit, and this step starts a look at the core beside the cycle: git counts 2. The next
   cycle takes the count into the office's copy of `.crew/sync.json`, and the row reads `core behind`. The boss
   answers `now`: the books hold `coreSync: { state: 'ordered', how: 'now' }`, the plan of that cycle starts a run
   with an empty batch, and applying it makes the record `sent`.
   No call of its own stands at this place of the cycle; the step is five places:
   - *In `readBehind`* (step 4a, outside the mutex). Beside each seat's two commits the look reads the commit of
     the seat's **local base** where its target is a branch of a remote (`baseRefs`, a second `refsOf` over
     `coreSys(sys)`: files, and one `git rev-parse` where that ref is packed), and the branch the owner's own
     folder stands on (`hisBranchOf`, the file `HEAD` of `<source>/.git`, no process). The facts of a seat get
     `commits` (folder, target, base), `core` (the answers `sync.seats[seat].core` holds, only while they name
     these very two commits) and `hisBranch`. When the look has shown its facts, and the team is still the one it
     started with, `coreLookAt(team, seat, commits, remote, behind, at)` is called for every seat whose two
     commits are known.
   - *`coreLookAt`*, plain work, nothing awaited. Nothing for a seat whose onboarding is not reported
     (`onboardedOf`, and the mark `hired`). A seat with no `coreMarks` in the books: once for the seat and the
     folder's commit (`seeded`), and only with `syncState === 'ok'`, `{ kind: 'seed', commit }` is pushed to
     `coreFound` and a cycle is asked for. Else, when `cores.due(seat, <the kept answers>, input)` says so,
     `cores.look` is started and not awaited (`asking += 1`, so `settled()` waits); `input.busy` is true while a
     run of the seat is in progress or not settled yet, or its sync is `sent` or `ended`. What the look found is
     pushed to `coreFound` as `{ kind: 'look', base, asked: marksKey(<the marks it was asked with>), record:
     recordKey(<the record then>), marks, answers }`, and `kick()`.
   - *`applyCore(team)`*, in the cycle, right behind the settlements of step 9 and before `coreSweep`. First a
     member with a copy that has no `coreMarks` in the books takes `sync.seats[name].marks` (a build that does
     not know the marks dropped them from the books and carried the file's along). Then every entry of
     `coreFound` (emptied here); an entry of a seat that left the team or has no copy is dropped:

     | `kind` | What is done |
     |---|---|
     | `seed` | Only where neither the books nor the file hold marks, the base is the one the look read, and the onboarding is reported: `coreMarks = { seen: [commit] }` |
     | `onboard` | `coreMarks = onboardedMarks(coreMarks, commit)`: `hired` goes, and the commit joins `seen` where git named one |
     | `look` | Only while the seat has marks and its base, `marksKey(coreMarks)` and `recordKey(coreSync)` are the ones the look was asked for; else the entry leaves nothing, and the next look is asked for what is there now. The marks become `found.marks` where they differ; `sync.seats[seat].core = found.answers`; and `runtime.behind[seat].core` gets them at once where the last look read these very commits |
     | `confirm` | Only while the record is `ended` with `found.commit`. No answer: `confirmMissAt[seat] = now`, the record stays. `yes`: only while `coreMarks.synced` is the one the question was asked with (else it is asked again by `coreSweep`); `moveSynced(coreMarks, commit)` where `found.forward`; the record goes. `no`: `say(notDoneLine(seat, record))`, a toast and a transcript line; the record goes |

     Last, where the books' marks of a member with a copy differ from `sync.seats[name].marks`, the copy is written
     (`marksOut`); `saveSync()` is started when the file's content changed, `deps.ui.changed()` when a row did.
   - *`coreSweep(team)`*, right behind it, at every cycle and so at every start of the office. A record that is
     `sent` while no run of the member is in `runtime.running` and none waits in `settlements`: `againSync(record,
     true)`, so it rides the next mail (nobody knows how far the lost run came). A
     record that is `ended` while no question about it is out (`confirming`): `coreConfirm(name)`, not awaited,
     unless the last one got no answer less than a minute ago (`confirmMissAt`; a clock that was set back does
     not hold it off).
   - *`coreConfirm(name)`*, outside the mutex, every question through `cores.ask` in the member's copy. `git
     merge-base --is-ancestor <commit> HEAD`; where that says no (or names a commit git does not know), the same
     for `refs/heads/<the branch the record names>`. One yes is `yes`; two answers that are no yes are `no`; a
     question that did not end is no answer. With `yes`, where the books hold a `synced` that is another commit:
     whether the sync's commit holds it. Yes, or a mark git does not know (it holds nothing back): `forward`. No: whether today's target (`runtime.behind[name]
     .commits.target`) holds it, asked only where that is neither the sync's commit (then the target was
     rewritten: `forward`) nor the mark itself (then not `forward`): no → `forward`, yes → not `forward` (the
     mark is the newer one and stays), no answer or no target known → no answer. The result is pushed to
     `coreFound` as `{ kind: 'confirm', commit, synced, answer, forward }`, and `kick()`.
   What the office keeps in memory for this step, and loses at a restart:

   | Name | What it holds |
   |---|---|
   | `cores` | One `coresOf(sys)`: for each seat the line its questions stand in, when it was last looked at, whether a look is out |
   | `baseRefs` | A `refsOf(coreSys(sys))` of its own for the local bases (`refs` keeps one target for each folder) |
   | `coreFound` | What the questions found and the cycle has not taken yet |
   | `confirming`, `confirmMissAt` | Seats whose ended sync is being asked about; when that question last got no answer |
   | `seeded` | The commit that was handed to the cycle as a seat's first mark, by seat: handed over once |

   On the disk: the marks and the record in `host.json` (`seats.<name>.coreMarks`, `.coreSync`), the copy of the
   marks and the answers of the last look in `.crew/sync.json` (`seats.<name>.marks`, `.core`). An office that
   starts therefore asks nothing again for commits it has answers for, finds a `sent` record with no run and makes
   it `ordered`, and asks at once about an `ended` one. An office that loses the folder to another one forgets
   what its questions found (`coreFound` is emptied with `fetched`), and one that only looks runs none of this.
   Not run: never with a real git through Crew, never with a real session, and nothing on Windows.
5. **The month's turn-over** (`turnMonth(now)`). The spend record `host.spend` belongs to one calendar month of the
   machine's own clock and zone (`localMonth(now, zone(now))`; `deps.offsetMin` lets a test name the zone). When the
   month differs from the record's, the record of the month that is entered is summed from that month's log
   (`readSpend` → `monthTotals`), together with the lines of that month still on the `unlogged` list. A log file that
   is there and cannot be read keeps the record as it is and is told once (`trouble`); the next cycle tries again. It
   runs before any run is settled and before anything is judged, and also before every booking made outside a cycle
   (`bookReading`, `limit`). Never throws.
   **5a. The harness** (`readHarness()`, PROTOCOL 15; "The harness" below). The boss's `harness.json` is looked at:
   one listing of the office folder, and a read only when the file's size or mtime differs from the last look. It
   runs before anything is planned, so a run this cycle starts is headed with the list as his file has it now.
   Never throws. Right behind it `restoreCopy()`: while the harness has `hooks`, one listing of `.crew`, and the
   copy is written again when it is gone ("The hooks" below). Never throws.
6. **Reconcile**, only in a cycle that read `crew.json`: the books against the roster it holds. While the office runs
   nobody goes missing (`keep`), so this is for the office's start — the file was changed while no office ran — and
   for a work item the boss marked closed in the file. First `modules.strays()`: what a submanager gave that is gone is
   led by whom each member stands under, before the books forget the seat. The run of a seat that is not on the roster
   is stopped (`stopped`). For every seat that an open item names and that is neither a member nor `manager` or
   `office`: `letGo` writes the notices fire writes (to each seat with an open ask to it; an urgent one to whoever gave
   it work, with those orders), then its queue is dropped and `ledger.dropSeat`. Every work of an open item that is no
   longer open (`onboard` aside) → `ledger.dropWork` and that work's mail out of `pending` and `outgoing`.
   `onboardPending` keeps only members; a seat that left → `host.directory += 1`. One log line names what was closed.
7. **Executable.** Once, and again after `crew.json` was read: `resolveClaude(sys, crew)`. Then
   `runtime.halted = "claude not found — set claudePath in crew.json"` when there is none, else no halt (this is what
   clears the halt of step 4). Halted here, ingest still runs and nothing is planned.
8. **Scripts and the launcher.** When `scriptsDue` is set (the office took the folder, `crew.json` was read again, the
   manager's conversation id changed) or the layout of the manager's terminal became known or changed
   (`deps.fullscreen()` against the layout the scripts were last written for), and `claude` is resolved:
   `syncScripts()` writes every member's window script whose text differs (`windowArgv` → `scriptText` →
   `writeScript`, with the member's kit laid ready before it, the window's own settings file among it, which says the
   layout; "What a member may do" below), then `launcher(team)` does the same for the office's
   launcher (`syncLauncher`; only an office whose `manager` folder is on disk has one) and for the rescue script beside
   it, which is written anew only while the code at work is the delivered Crew. The same is done when what `deps.source`
   or `deps.delivered` answers has changed since (`originNow`; both are asked in every cycle). The kind of machine is asked
   here at the first need (`platformOf`: one `uname -sr` unless the home folder has a Windows shape) and kept. A
   script that cannot be written is logged and passed; nothing here throws.
9. **Settlements** of runs that ended (below), one at a time; each leaves the list only once it was applied, so one
   that throws does not take the others with it.
   **9a. The hooks' lines** (`hookNotices(team)`, PROTOCOL 16; "The hooks" below). What the boss's hooks left in
   the members' runs is read and told. After the settlements, so a run that just ended is in it; in every cycle,
   not only when a run ends, because a guard that cannot start refuses a whole run and the boss should hear of it
   while it goes on. Nothing is looked at while no hook is in force. Never throws.
10. **The windows look** (`windowsLook`). One registry read per member and one folder listing; no process. First the
    beats: `readBeat` for each member → `runtime.windows[seat]` = `open` for a fresh beat, `opening` for a window that
    was asked for (`runtime.opening[seat]`) and has not reported; an asked-for window ends its wait at a beat, after
    `OPENING_MAX_MS` (10 min), or at `/crew run`; after `OPENING_TOLD_MS` (60 s) without a beat the boss is told once
    (`window:<seat>`). A fresh beat whose `sessionId` is not the member's is a `/clear` typed there: `follow` gives the
    seat that conversation (`reseat(…, typed = true)`) and says `<name>: cleared in its window`. Then the lines: the
    folder `.crew/window/` is listed, and a member's file is read only when its size or mtime differs from
    `windowSeen[seat]`; `takeWindow` takes the lines above the cursor `host.windows[seat]` and, for a seat whose
    window is neither open nor opening, the beat that was read (`closed`): by the two together a `/clear` typed
    while no office looked is followed (below, "Windows"). It runs
    after the settlements because a conversation's running total has to be booked in order: a run ended before the
    window's turns began. An office that only watches never gets here. Never throws.
11. **The limits told** (`tellLimits`). For the manager and every member: at its limit (`atLimit`) → `tell('limit:<seat>',
    "<seat>: limit reached ($5.00 this month), stopped. Raise it: /crew limit <seat> <usd>")`; not at it → `untell`.
    By state, not by event: a raise, a hand edit, a new month and a fire all end up here. Keys of seats that left are
    forgotten. It stands after the settlements and the windows look, so a run or a window turn that reached the limit
    is told of in the cycle that books it.
    **11a. Positions, before the mail** (`modules.parts()`). What a change of position, a hand in a file, an older Crew
    or an office that ended left to be done, worked out from the books (`strays`, then `giveParts`; "Positions and
    submanagers" below). It stands before the ingest, since a report that is on its way closes a piece, and then nothing
    in the books says any more who led it.
12. **Ingest** every owner (the members, `manager`, and last `office`) with `scanOutbox(…, cursor =
    host.ledger.seq[owner] ?? 0, host.sizes)`; the sizes it answers go to `host.sizes`. Right before the outbox of
    `office` is read, `modules.parts()` runs a second time: an order out of a talk that was taken in a moment ago can
    need a part, and the line the office writes for it is then read in this same look. Per envelope (`take`): a line of
    the kind `keep` is a submanager's request about the memory and no mail: `crewNotes.keep` carries it out,
    `seq[owner]` moves on, and nothing else happens. For every other, `modules.arriving` says what it is by now (whom a
    report or a question goes to, the work item of an order out of a talk) and which team it is judged by; `admissible`
    → reason → log it and only advance `seq[owner]`; else what `arriving` kept is done (`good()`: a work item is
    opened), `modules.raised` adds 20 messages to the item where the order gives a submanager its first part in it,
    `fold`, then
    - append a `MailLine` to `host.mail` (keep 40);
    - a `done` report that closed its order (the id is now in `ledger.doneOrders`) → `seats[from].doneOrder = <order id>`;
    - `order` → write `officePaths.order(work, to, id)`, and with attachments record what the frame will hold of them
      (`host.sizes["att:<id>"]` = their text length after the cut, which `batchFor` counts); `report` → write
      `officePaths.report(work, from, id)`. These writes are best effort: a failure is told (`trouble`) and the
      envelope is queued all the same;
    - `modules.carried`: the boss's words go under an order to or from a submanager, the members' reports under a
      submanager's (`said`, `below`), and the files in `.crew/items` are written;
    - a scope that just became paused → tell the boss once (`told` key `pause:<scope>`):
      `<work|today>: message budget used up (<budget>) — /crew budget <work|today> +20`;
    - route: a `report` on `onboard` → remove `from` from `onboardPending` (one that is not `done` is also a transcript
      line, `<seat>: onboarding <status> — <first line>`), not routed. A `ride` notice of the office's own → the older
      note about the same member that still waits in `pending.manager` (and is not being handed over) is taken out.
      Then `outgoing[owner]` when the owner is a member with a run in progress, is `manager` while
      `runtime.managerBusy`, or still has mail in `outgoing` (a run's last sends are often taken in by the cycle that
      settles it: they go behind its earlier mail), else `pending[to]`. Last `modules.taken`: whoever has to know what
      the envelope changed (a piece has another giver now, the manager stepped in, an item was opened) is told.

    Behind the last owner `modules.look()` brings `host.stood` in line with the positions and forgets the talks whose
    item is closed.
13. **Cards.** List `cards/`; a `.json` whose size plus mtime differs from `host.sizes["card:<file>"]` (no entry =
    changed, so a card the office has never seen counts) → record it there and `host.directory += 1`.
    **13a. The memory.** `crewNotes.look(team)`: the notes as they lie on the disk now, for the pane and for whatever
    asks next; one listing for the folder, one for each seat's, and a read only for a file that is new or changed. Then
    `crewNotes.marks(team)`, not awaited: git is asked about the files that notes name, where that is due ("The memory"
    below), but not while a change of Crew waits for nothing else than such readings (as for steps 2a and 4a).
14. **Flush** `outgoing[x]` to `pending[to]` for every sender x that is no longer running / busy. The manager's turns
    can follow one another without a pause (a prompt the boss had queued): `send` records the highest `n` the manager
    wrote (`lastN`), `turnEnd` copies it to `freeN`, and what the manager wrote up to `freeN` leaves even while the
    next turn runs.
15. **Time limit.** A run that started more than `policy.runTimeoutMs` ago is stopped with reason `timeout`; it settles
    as a failed run. (`startRun` has no time limit of its own.)
16. **Liveness** (`look`), only when `claude` is resolved, the office is not halted, the last check is 5 s old and
    some seat could be started (`schedule.startable(input)` is not empty: a tell parked for a seat with no order, or
    mail for a paused seat, can wait for days, and no `claude` process is started every few seconds for it):
    `liveSessions` → `runtime.elsewhere` = members whose session id is listed and that have no run of ours in progress
    (undefined when the check failed; three failures in a row → tell the boss once, `live`). A seat with pending mail
    that is elsewhere on two checks in a row → tell the boss once (`elsewhere:<seat>`):
    `<seat> is open in a terminal: <n> waiting`; the key is removed from `told` when the seat is no longer elsewhere.
    The liveness list and `runtime.windows` are kept apart: neither touches the other.
17. **Plan and apply** (`apply`: `plan(input)`; skipped while halted), with the crew as it is by now: what was taken in
    may have opened a work item or given one more messages:
    - `drop` → remove those ids from `pending[seat]`.
    - `pass` → `modules.pass`: what a submanager did not answer, or cannot, goes to the manager with that seat's name
      (`passed`); one more cycle.
    - `remind` → `ledger.remind`.
    - `tell` → `tell(key, text)`.
    - `synced` → `archSynced = directory`, `hiredSinceSync = false`.
    - `compacted` → `seats[seat].compactedFor = doneOrder`, and the boss's own request (`runtime.compactAsked[seat]`)
      leaves. Skipped for a seat this pass held back (below): its compaction has not started.
    - `write` → `appendOutbox(office, 'office', 'o', draft)`; ask for one more cycle. The `write` that stands right
      before `synced` is the sync notice, and its text is made here (the scheduler has no files): `syncText` over the
      members whose card stamp (`sizes["card:<name>.json"]`) differs from the stamp at the last notice
      (`sizes["synced:<name>.json"]`), with those cards loaded; the stamps are then recorded as synced.
    - `manager` → skipped while the manager is busy, something is `submitting`, or a refused hand-over waits out its
      delay (`handAt`). Also skipped while a reading of the manager's session has yet to be booked (`unbooked > 0`):
      whether mail is handed over is judged by the books, and they lack the manager's last turn until then;
      `handWaits` is set, and the booking of the last reading kicks. Else put the ids in `runtime.submitting` and hand
      the batch over **without holding up the cycle** (`handOver`): render the frame (`renderBatch` for seat
      `manager`, every member's card at hand, no directory; headed with the boss's instructions for the manager when
      its conversation has not read them as they are now, "The harness" below; with what of the memory is new to it,
      `forManager`), `deps.submit(frame)`; when that
      settles, under the mutex:
      clear `submitting`; resolved → remove the batch from `pending.manager`, `ledger.deliver(…, 'manager', now)`,
      `noteSeen` for what headed the frame, `crewNotes.entered` for what it held of the memory, save, `kick()`; rejected
      → log, count it (`handFails`) and set `handAt = now + retryDelay(handFails)`; at the third in a row tell the boss
      (`handover`). The mail stays pending.
    - `run` / `compact` → skipped when the seat is already running. Held back (`heldBack`) while the seat's copy has
      not been looked at since the office's start (`copiesDue`) or git is making it (`making`), while its files are being
      deleted (`going`) or a folder may still have to come back from the trash (`trashDue`), and while a cold start
      holds it (`cold`, below). Else set `runtime.running[seat]` = `{ startedAt: now, activity: 'starting', compact,
      batch: ids, asked? }` now (before any await); a run records `host.inflight[seat]` = batch ids, a compaction adds
      the seat to `host.compacting`; remember them as launches.
    - **Save** (`save()`): `saveCrew` when the crew changed (its stamp for step 2 is taken again), `saveHost` when
      anything else changed, and then — only then — `logSpend()` appends the spend lines that wait (below, "The
      books").
    When `apply` throws, the seats this cycle marked as running are unmarked and taken out of `inflight` and
    `compacting` again, a compaction the boss asked for gets its mark back, and a sync of a core that this step
    made `sent` for one of those runs is `ordered` again (`againSync`): nothing was started, and without this they
    would read "working" for good, and the sync `syncing` with no run at work and `off` refused.
18. **Launch** the remembered runs (not awaited).
19. **The trash**, when `.crew/gone` held something as the office took the folder (`trashDue`): `finishWaiting()` is
    started once and not awaited (below, `fire`). **The copies check**, once per office that took the folder, behind it:
    when `copiesDue` and not yet asked, `checkCopies()` is started and not awaited (below, "Copies").

`cold(team)`: no member's `lastRunAt` lies within `WARM_MS` (55 min; the constant lives in `src/core/books.ts`, where
a seat's own word `warm` or `cold` is judged by it too, from `lastRequestAt`), and no mail run in progress has begun to be
answered (`answered`, the set of seats whose `onAnswer` fired) or is older than `STAGGER_MS` (10 s); compaction runs
do not count either way. While it holds, a `run` or `compact` step is skipped when a mail run was already remembered
in this cycle or is in progress: one run goes ahead and writes the shared prefix to the provider's cache; `onAnswer`
kicks, and the next cycle starts the others. A seat that is held back goes into `heldBack` for the pass: the
`compacted` step that the plan pairs with a `compact` is skipped for it, or the compaction would be noted as done and
never run. `wakeAtCap()` sets one look (`sys.sleep`, one at a time) for the moment the first run is 10 s old: the
timer may be in the middle of a 15 s sleep, and a first run that gets no answer raises no event.

## What is saved, and when

| What | Where | When |
|---|---|---|
| The roster and settings | `crew.json`, then `crew.bak.json` | In `save()`, when an action or a settlement changed the crew |
| The positions | `.crew/modules.json`, then `modules.bak.json` | At once, by `place()`: at `submanager`, `move`, a hire into a module and a submanager's end. Always before the change of the roster that goes with it, so a cut between the two leaves a module without a seat and never a submanager nobody knows as one |
| Queues, open items, seat figures, the month's spend, cursors, what the boss was told | `host.json`, `host.bak.json`, then `ledger.json` | In `save()` at the end of `apply` (every cycle that changed anything), and at the end of every action, booking and hand-over that changed something. Always before a child is spawned |
| Spend lines | `.crew/spend/<YYYY-MM>.jsonl` | In `save()`, right after the books. A line that cannot be written stays on the `unlogged` list (the newest 1000) and is tried again after every save |
| Order and report texts | `work/<W>/orders/…`, `work/<W>/reports/…` | At ingest, once, best effort |
| What the boss typed for a work item, what goes along with an order to or from a submanager, whom a report went to | `.crew/items/<W>.boss.json`, `.order.<seat>-<id>.json`, `.report.<seat>-<id>.json` | The first at `work open` and at `send`, and with an order out of a talk; the others at ingest. Best effort. They go when the item is closed, else at the next start |
| A shared note, a decision | `.crew/notes/_shared/<n>.md`, `_decisions/<n>.md` | At once, when the manager's tool, a `keep` line or the boss's command asks for it. A file is made once and never written again |
| What was dropped, what was refused, who was told of which proposal | `.crew/notes/state.json`, then `state.bak.json` | Right behind the file of the note, and where a prompt that told of proposals was read. Not in `save()` |
| The marks of changed files | `.crew/notes/git.json` | After a look at the files of notes. No `.bak`: git is asked again |
| A seat's own notes, what it dropped, what a compaction gave back | `.crew/notes/<seat>/<n>.md`, `gone.json`, `given.json` | Never by the office: by that seat's own process. The office deletes the folder when the seat goes |
| The office's own mail | `.crew/outbox/office/…` | When a `write` step, a notice or a window note is made; the cycle that follows takes it in |
| The boss's harness | `harness.json` (his file), then `.crew/harness.json` (the copy) | His file: by `instruct`, `uninstruct`, `hook` and `unhook`, and when an entry he wrote without an id got one (an instruction or a hook). The copy: whenever what is in force differs from what its file holds, and again when it is gone while the harness has `hooks`. Neither in `save()`, neither with a `.bak` |
| The lines the boss's hooks left in a member's runs | `.crew/harness/<seat>.jsonl` | Never by the office: by that member's own session. The office only reads them (step 9a) |
| What each member's next session is started with | `.crew/kit/<seat>.json`, `.run.json`, `.window.json`, and the copies of skills under `members/<seat>/.claude/skills` | Before every run, and wherever a window script is written. Not in `save()`, no `.bak`: a kit is made anew from `crew.json` |
| What was refused to a member | `.crew/refused/<seat>.jsonl` | Never by the office: by that member's own session. What the office took of it is in the books (`seats.<name>.refused`), in `save()` |
| The marks of each member's core and the record of an open sync | `host.json` (`seats.<name>.coreMarks`, `.coreSync`) | With the books, in `save()`: at the end of the cycle whose `applyCore`, `coreSweep`, settlement or `apply` changed them, and at the end of `sync <name>`, `sync <name> off`, `sync <name> done`, `set <name> base=` and `fire` |
| The switch of the office's fetches, what each base follows and when it was fetched, each seat's number, the copy of each member's marks and the answers of the last look at its core | `.crew/sync.json` | By `saveSync()` (cycle step 4a): after a look that changed something, after a fetch was taken in, at `fetch on`, `fetch off` and `set <name> base=`. Whole, and only when its text differs. Not in `save()`, no `.bak`. Only by the office that holds the folder |
| Window scripts, the launcher, the rescue script | `.crew/open/…`, `<office>/open-<product>.*`, `<office>/crew-back.*` | Cycle step 8, and at hire, `set`, `clear`, and before `open` starts one; only when the text differs |
| The heartbeat | registry `office:<office>` | In a cycle, at most every 10 s; at once by an office that begins; by `stop()` |
| Seat rows | registry `seat:<id>` (one that ends loses its file) | At hire, clear, a followed `/clear`, fire, and when the manager's id changed; when the office takes the folder, the ones that are missing or wrong, with `crew:<product>` and the product in `crews` |

New fields of `host.json` (each is read field by field in `hostOf`, `src/io/office.ts`; a field that is written and
not read there is gone at the next load): `spend` (`{ month, seats }`), `windows` (seat → the highest `n` of its
window lines that is booked), `compacting` (seats a compaction runs for), and in a seat's stats `contextWindow`,
`sessionUsd`, `sessionId` (the manager's seat only: which conversation `sessionUsd` is of), `cut`, `cleared`, the
stamp `lastRequestAt`, `model`, `cacheShort`, `launchKey` (required; `zeroStats()` gives 0, `''`, false, `''`),
`launchBase` (the base the seat's last run was started with; a text of at most 512 chars, absent in books written
before it and for a seat that never ran) and
`record` (`seatRecordOf`), and `harnessSeen` and `harnessBefore` (`seenOf`: a conversation's id and a digest, both
or nothing; absent in books written before them, and in every office without a harness), `refused` (the rows of what was
refused to a member; absent for none), and `arrival`
(`arrivalOf`: a conversation's id, and the record the one before it left when there was one; "A new conversation"
below), `notesSeen` and, of the manager's seat, `notesBefore` (`givenOf`: a conversation's id, a digest and a time, all
three or nothing). Beside the seats: `stood` (member → `{ lead, was }`) and `talks` (`<seat>:<mark>` → a work id), both
absent where there are none. A queued envelope has `quiet`, `said`, `below` and `passed`. A window's line has `harness`,
`arrival`, `notes`, `notesAt` and `asked` (`windowLineOf`). `crew.json` has `prices` (`pricesOf` in
`src/core/config.ts`; `storedCrew` writes it back). Gone:
`bossLog`, `lastAnswer`, and every open item, queued envelope and mail line of the kinds `say` and `answer` (dropped
at the load). Memory only (`Runtime`, lost at a restart): `windows`, `opening`, `compactAsked`, `heads`, `behind`,
`hosts`, `later`.

## A change of Crew (PROTOCOL 18, `src/host/change.ts`)

Example: `live` in the store names a new version while `orders` works. The cycle runs as always up to its step 17, then
asks `changer.look(inTheWay(), save)`. The answer `{ starts: false, hands: true }` keeps every start and compaction of
`apply` back, and hands mail over; `{ starts: false, hands: false }` does neither: the live folder names another
version, or will at the next look. The next cycle after the run of `orders` has ended switches.

- `inTheWay()` is what a load of new code would run into. `runs`: `runtime.running`. `turn`: `managerBusy`, or a hand-over
  on its way. `busy`: the wiring's `idle()` says no, a line not yet booked, a copy being made, a fetch round out or
  waiting to be taken in. `brief`: `asking`, a process the office waits for (`processes`: `sys.exec` is wrapped for
  the count), a queued action, a settlement or a record not yet written.
- `pass()` is one cycle and what belongs around it: when the cycle did not get to its `look` because the office stands
  still, and no other office holds the folder, `look` is called behind it; then `changer.ended(<why it stopped>)`, in
  every case, also when the cycle threw. Three of those in a row take a version on trial off again.
- A look that was put off (`putOff()`) is made up when the last process and the last question have ended (`cleared()`).
  Only then: a look starts readings of its own, and their end would start the next one without a pause.
- `headsLook` and `behindLook` are left out while a change could go in but for something brief (`clear()`): they start a
  process at nearly every look.
- `nextLook()` is 2 s while a change waits.
- What the runs of the member that changes Crew work on goes into `runtime.running[<seat>].works`: `/crew now` waits for
  a run that has itself released what waits.

The office saves nothing for this in its books: what outlives a load is in the live folder's state.json and tried.json.
`shut()` ends the run of the member that changes Crew when the wish it works on is closed; a run that is still being made
ready ends before its process starts. Neither counts as a failure, and the member is not paused.

## The books (spend)

`book(seat, kind, spent)` is the one place where money enters the books. It never throws. It adds the amount to the
seat's all-time `costUsd` and tokens, splits a run's cost evenly over its works (`host.works[w].costUsd`; `onboard`
counts as a work), adds to the month's record when the amount's month is the record's, and leaves its line on the
`unlogged` list. When `spent.total` (the conversation's running total after this spend) is given, `unseenOf(total,
kept, own)` is what the total holds beyond the kept total `seats[seat].sessionUsd` and beyond this amount: it is
booked with it as a second line of kind `unseen` (also to the all-time figure), and the total becomes the kept one —
also when it is lower than the one before, in which case nothing of it is booked. With no kept total, the total is
kept and nothing of its past is booked. A line is written when the amount is above zero or `spent.count` is set (a
run that succeeded, a turn, a window turn: counted at $0 too).

Who calls it:
- `settle`, once per run (`done.booked` on the settlement: a settlement that throws is applied again and must not book
  twice): kind `run` or `compact`, `usd = end.costUsd`, `total = end.sessionUsd` when above 0, `count = end.ok`.
  Before it, a seat marked `fresh` whose run shows that the new conversation started (a result total, or a model from
  `system/init`) gets `sessionUsd = 0`.
- `takeWindow`, once per window line: kind `window`, `total = line.total` only when the line is of the member's
  current conversation.
- `bookReading(kind, reading, cut)` for the manager, under the mutex, after `turnMonth`: kind `unseen` at a turn's
  start, `turn` at its end, `compact` after a compaction the wiring made. A reading whose `sessionId` differs from
  `seats.manager.sessionId` is another conversation: the kept total is dropped and the reading's becomes the first
  one. A `turn` adds 1 to `seats.manager.runs`. `cut` sets `seats.manager.cut = 'limit'`; the next `unseen` reading
  (the next turn's start) removes it. A reading with `usd: null` or no session id books nothing and tells
  `nocost:manager`; one with a cost takes the key away. It saves, then `ui.changed()`. The stamp: a reading of
  another conversation calls `unstamp`; every reading then sets `seats.manager.lastRequestAt` to the time of the
  booking and `model` when the reading names one. That is done behind the comparison that sets `dirty`, on purpose:
  a reading that found nothing new does not write the books for the stamp alone (`save()` writes only what is
  dirty); the view reads memory, and the stamp reaches the disk with the next save. The manager's `launchKey` stays
  `''` and its `cacheShort` false. A `compact` reading also forgets what the conversation had read of the memory, unless
  the lists were put back in the compaction itself (`putBack`).

`booked(kind, reading, cut)` queues a reading behind the ones before it (`readings`, a promise chain) and counts it in
`unbooked` until it is booked or passed. The reading may still be a promise: `inTime` waits for the engine outside the
mutex, for `READING_MS` (10 s) at most; one that does not come is passed like one that failed (a debug line), and the
next reading books what it would have. When `unbooked` falls to 0 and a hand-over waited (`handWaits`), it kicks.
`turnEnd(reading)` frees the manager at once and starts its cycle only after the booking (`booked(…).then(kick)`).

`save()` writes the log last (`logSpend`): the books first, the line second, on disk too. An office that dies in
between loses lines and keeps totals. The other order would leave a line the books on disk do not cover, and the
conversation's next total would book the same money again as `unseen`.

## Limits

`atLimit(crew, host, seat)` (`src/core/books.ts`) is asked by the scheduler (`unable` → reason `limit`), the view
(`needs you`, `limit reached ($5.00)`), `tellLimits`, and the actions `run`, `pause(name, false)`, `open` and
`askCompact`, which answer `limitRefusal` and change nothing. `limit(who, word)` turns the month over first, sets the
limit (`setLimit`), notes when it was set (`limitSetAt[seat]`), saves, and answers `limitLine` — for the manager with
`· its last turn was cut: tell it to go on` when `seats.manager.cut` is set and it is no longer at its limit.

The cut itself is made in the session that spends, by the wiring's `turn.step` hook (`docs/MODULES.md`,
`hooks/register.tsx`). The office's part:
- `left(usd)` tells the manager's own session what its seat has left: it waits for `readings`, then
  `leftOf(crew, host, 'manager', thisMonth, unbooked)` with `unbooked` = what the session's total `usd` holds beyond
  the kept total. `limitDrop()` answers the line a typed prompt is dropped with, after the same wait. Both answer by
  `hostRead`, not `hostLoaded`: an office that only watches judges by the books it last read, so a second terminal
  cannot pass the manager's limit.
- `settle` knows a member's run that was cut by its final text (`LIMIT_CUT`) for a seat that has a limit (below).
- `costless(team, seat, since)` reads the mark `.crew/nocost/<seat>` where a mail run of a seat with a limit is
  settled: a mark made during that run is told once (`nocost:<seat>`), and forgotten after a run that made none.

## A run

```
launch({ seat, batch, again, compact, asked }):
  the member or `claude` is gone → failed end "cannot start: the seat or claude is gone"
  a mail run: cored = coreMailFor(team, member, batch)   ← step 4b; git is asked here, before the live check, which
      stays the last thing before the start. One `git rev-parse --verify --quiet refs/heads/crew/<seat>/<work>` in
      the copy for each order of `branchOrders(batch)` (exit code 1 = not there, any other end but 0 = not known);
      where one is missing, the base follows a branch of a remote and that is not gone: the commits of the local
      base and of the target from their files, and their pair (the one the last look kept for these two commits,
      else `git rev-list --left-right --count`, asked now and not written down); then `coreMail`.
      → FrameCtx.sync = cored.text, FrameCtx.after = cored.after; core = { commit, written } where the seat's
        record is `sent` (written = the text stands in this mail)
      an empty batch and no text → failed end "the sync could not be written into a mail"
  a mail run: noted = crewNotes.forRun(member)   ← what of the memory is new to its conversation, read here for the same
      reason ("The memory"); undefined when nothing is → FrameCtx.memory = noted.text
  live check again (liveSessions): failed, or the member's id is listed → settle as "elsewhere" (nothing delivered, no
      attempt counted, runtime.elsewhere gets the seat)
  fresh = !member.started || seats[seat].fresh
  a mail run:
    lost  = (member.started && seats[seat].fresh) || seats[seat].cleared
            → FrameCtx.lost.orders = openOrders(seat): the member's open orders (onboard aside) as envelopes — text
              read back from officePaths.order(work, seat, id); attach, with and the boss's words from the file the
              office keeps where a submanager has to do with the order (`modules.beside`: its giver may be gone, with its
              outbox), else from the manager's outbox line of that day — and behind them the asks it had read and not
              answered, for a submanager its members' questions too, each as its asker's outbox line has it
    cut   = seats[seat].cut === 'limit' and the batch holds an id of seats[seat].lastBatch → FrameCtx.cut
    directory = lost, or seats[seat].directorySeen !== host.directory (never for a batch that is only the onboarding order)
    cards = loadCards(every member when the directory goes along, else the members named in any `with`)
    files = every `attach` of the batch and of the lost orders, read through `attachment`
    due   = harnessLoaded ? harnessDelivery(harness, seat, seenBy(seats[seat], member.sessionId), rightsText(<its rights>, …)) : undefined
            → FrameCtx.harness = due.text; delivered = { sessionId: member.sessionId, digest: due.digest }
    first = arriving(seats[seat], member)       ← { left } when the conversation is new, else undefined ("A new conversation")
            → FrameCtx.left = first.left ? leftText(first.left, zone(first.left.at)) : ''
              FrameCtx.doc  = serviceDocPath(office, member) is a path
                                ? docSection(await readServiceDoc(sys, office, member), policy.maxAttachChars, that path) : ''
              arrival = { sessionId: member.sessionId }      ← also when both texts are ''
    input = stdinLine(renderBatch(batch, ctx))
  a compaction run: input = stdinLine(compactPrompt(instructionsFor(harness, seat).length > 0)), no batch
  kit = the member's two files and the copies of its skills, laid ready (src/io/kit.ts; "What a member may do")
  { argv, env } = launchArgv({ claude, crew, member, pluginRoot, office, fresh, kit })
  another office took the folder meanwhile (`hostLoaded` is false) → failed end "stopped": the run is that office's
  the member was let go meanwhile, or what it may do is not what the start was made ready with → failed end "stopped":
      the next look starts it anew, with the kit and the login of now; the kit of one that was let go is taken away.
      The same for one that is being let go right now (`going`)
  sys.log("run <seat> " + argv.join(" "))            ← the end-to-end test reads this line from the debug log
  handle = startRun(sys, { argv, env, cwd: member.root, input, pluginName: 'crew',
                           onActivity: line → runtime.running[seat].activity = line; ui.changed(),
                           onToolResult: () → kick() one second later (one such wait at a time),
                           onAnswer: () → answered.add(seat); kick() })
  end = await handle.done   → push { seat, batch, end, compact, directory, elsewhere, asked, launchKey, launchBase, harness: delivered, arrival, core, notes: noted } to settlements; kick()
```
Any throw inside `launch` becomes a failed end (`error` = the message) so the seat is never left "running".
`member.root` is inside the copy for a service that works in one (`<office>/members/<name>/repo`, joined with the path
it owns); `launchArgv` then adds `--add-dir <office>/members/<name>`.
`directory` in a frame: for a member, when its conversation is new to it or `seats[seat].directorySeen !==
host.directory`, but never in a frame that holds only the onboarding order (a new hire reading its own repo has no
use for a list of colleagues without cards). The settlement carries the value of `host.directory` the frame was
written from, not the one of the moment the run is settled: a card that changed while the member ran is news to it
afterwards.
`attachment(rel, work, max)`: the file's real place has to be a file under `work/<work>/` of the office's real path;
the text is read from that real path and cut at `max` (`policy.maxAttachChars`). Otherwise undefined, and the frame
says the file could not be read. So a link planted in a work folder pulls no file from elsewhere into a prompt.

## Settlement (applied in the next cycle, step 9)

Always: remove `runtime.running[seat]`, `host.inflight[seat]` and the seat from `host.compacting`. `readAt` = the
run's `startedAt`: the batch was the run's prompt, so the member's model read it when the run started. `asked` (a
compaction the boss asked for) is copied from the running entry to the settlement first: the settlement outlives the
entry when it is applied again.

A mail run moves the record of a sync that was sent with it, before anything else (`settleCore(done, result)`,
step 4b): only a record that is `sent`. `result` is: not `elsewhere`, the run ended well, and its final text is not
`LIMIT_CUT` for a seat with a limit. With a result, and where the launch wrote the text for the record's commit
(`done.core`): `endedSync(record, end.text)`, `confirmMissAt` forgets the seat, and `coreConfirm` is started, not
awaited. Every other end: `againSync(record, spent)`, where `spent` is: not `elsewhere`, the launch wrote the text,
and the run ended well or its model answered (`end.answeredAt > 0`). A spent order for now becomes one for the next
mail: one yes buys one run. A settlement that is applied a second time finds no `sent` record and moves nothing.

The live check before the spawn said no (`elsewhere`): add the seat to `runtime.elsewhere` and count the check as made
now; a compaction the boss asked for is said as `<seat>: not compacted: open elsewhere`. Nothing else.

Then the spend, once (`book`, above), and `stats.contextWindow` = the end's window when it names one. For a mail run:
`costless` (above).

**The stamp** (PROTOCOL 12), for every settlement that got this far, a failed one too. `answeredAt` is the run's
`end.answeredAt` (the runner read the clock at the arrival of each answer of the run's own model: `RunState.answers`
grew), and for a compaction, whose stream shows no answer, `now` when it ended well and 0 when not. When it is above
0: `stats.lastRequestAt = answeredAt`; `stats.model = end.model` unless that is `''`; `stats.launchKey` = the
settlement's `launchKey`, which `launch` took from `launchKey(effective(team, member))` where it built the argv, so
it is the key of the run that answered and not of what the boss set meanwhile (undefined, and then left, for a run
that never got as far as its start); `stats.launchBase` = the settlement's `launchBase`, which `launch` took at
the same place from the member's `base` (`''` for none; undefined, and then left, for a member without a copy), so
a base the boss sets while the run goes on is not that run's; and `stats.cacheShort = end.cacheWrite.long === 0` only when
`end.cacheWrite.short + end.cacheWrite.long` is above 0: a result that names no cache write (a compaction, a run
without a result) says nothing of the account. A run that reached no model (`answeredAt` 0) changes none of the
four. This is not `lastRunAt`, which stays the time of a settlement that ended well: a run that hangs in a command
is settled up to 45 minutes after its model last answered.

**A record is due** for a mail run (not a compaction) that ended well or whose `answeredAt` is above 0: in the same
block that books the spend, so once per settlement, `recordsDue` gets `{ seat, batch, text, since: readAt, at: now
}`, with `text` = the run's final text when it ended well and `''` when it failed (a failed result's text is the
engine's error). What becomes of it: "The record", below.

**What the conversation holds of the memory** is booked for every settlement that got this far, a compaction's too, by
`crewNotes.ended`, before the books of a lost conversation are emptied: "The memory", below.

Compaction: it has no batch, so its seat alone is charged. Success → `contextTokens = min(compacted.pre,
compacted.post + baseline)` (without the `min` when `pre` is 0), else, when the end names no `compacted`, the end's
`contextTokens` when it is above 0. The engine's `post_tokens` is of the kept messages alone, without the system
prompt and the tools (measured: 1,568 to 6,821 counted where the next request weighed 11,982 to 21,592), so the
baseline, what the conversation weighed at its first request, is added; a seat whose baseline is 0 (cleared, or
compacted, and not run since) keeps the engine's count. Then `baseline = 0`, so the next run's first request sets it
(the engine's own count of what it kept leaves out what it puts back afterwards). The test doubles follow:
`tests/helpers/world.ts` settles a compaction the same way, and a conversation of `tests/helpers/sim.ts` weighs the
kept count plus its head after one. A compaction that ended well also blurs what the conversation read of the
boss's instructions (`blurSeen`: the digest becomes `?`; "The harness" below). Failure → log only. Never touches `attempts`. One the boss
asked for is said last: `<seat>: compacted, 12%` (no percentage while no window is known) or `<seat>: not compacted:
<error>`.

A mail run that ended with a result (`end.ok`):
- **Cut at the limit** — the seat has a limit and the run's final text is exactly `LIMIT_CUT`: `ledger.handed(batch,
  seat, readAt)` (the batch stays pending, read once), `stats.cut = 'limit'`, `stats.lastBatch` = the batch ids, and
  the month's record of the seat is raised to the limit when it is below it — unless the boss set the limit after
  this run began (`limitSetAt[seat] > readAt`): that cut was by the limit before it.
- **Otherwise**: `pending[seat]` minus the batch; `ledger.deliver(batch, seat, readAt)`; `cut` and `lastBatch` leave.
- Either way: `runs += 1`, `lastRunAt = now`, `attempts = 0`, `fresh = false`, `cleared`, `lastError` and `hold`
  cleared, `retryAt[seat]` removed, the seat's count of fresh/resume moves back to 0, `contextTokens` = the end's
  (keep the old value when it reports 0), `baseline` = `firstContext` when the baseline is still 0, `directorySeen` =
  the directory value the frame was written from, when it held the directory; `noteSeen(stats, done.harness.sessionId,
  done.harness.digest)` when the frame was headed with the boss's instructions, and then `blurSeen(stats)` when the
  engine compacted the conversation in the middle of this run (`end.compacted`); `arrived(stats,
  done.arrival.sessionId)` when the frame was the first mail of a new conversation: the mark leaves the books (a
  run the limit cut has read the frame too; a compaction in the middle of the run changes nothing of it);
  `member.started = true` (crew changed);
  `end.denials` not empty → `ui.line("<seat>: denied — " + denials)`; the keys `hold:<seat>` and `fail:<seat>` leave
  `told`.
Beyond that a run's final text is read once more, for the `last` of the seat's record when the run sent no report
("The record"); nobody is shown it.

Failure of a mail run, nothing is delivered:
- `ledger.handed(batch, seat, readAt)` first, whatever the failure. Nothing of the harness is booked (the list
  heads the mail again), and the mark of a new conversation stays (its next frame carries both parts again), but a run that failed after the engine compacted its conversation leaves a summary behind:
  `blurSeen(stats)`.
- `stopped` (the boss's halt, a fire, a seat cut from `crew.json`, another office) → nothing more.
- `failureMove(end)` is `fresh` or `resume`, and it is at most the third such move in a row for the seat (counted in
  memory; a success or the boss's `run` sets the count back): `fresh` → `seats[seat].fresh = true`, `unstamp`
  (the conversation is gone, and the one that starts in its place has made no request), `unseen` (nor has it
  read the boss's instructions) and `crewNotes.forget` (nor anything of the memory), and, for a member that had started
  and whose mark does not already name its id, `arrive(stats, member.sessionId, stats.record)`: the conversation that
  starts in its place is a new one and is told what the lost one left (a run that reached no model wrote no record, so
  the record is still the lost conversation's); and a compaction
  the boss had asked for is given up (`<seat>: not compacted: <error>`: there is nothing left to compact); `resume` →
  `seats[seat].fresh = false` and `member.started = true` (the conversation is there, also for a seat that was marked
  for a new start); before `started` is set, a new hire with no mark gets one, `arrive(stats, member.sessionId,
  undefined)`: its first run was cut off after it had made the conversation, it stops being known as a new hire
  here, and its first mail was not read. No attempt is counted and no wait is set, so the plan of this same cycle runs it again.
- `hold` → `seats[seat].hold` = the error as one line (at most 200 chars); tell the boss (`hold:<seat>`):
  `<seat> cannot run: <error>`; write one urgent `notice` to whoever gave it the orders that are open (`owedBy`: each
  submanager and the manager; with none, the manager):
  `<seat> cannot run: <error>. Waiting on it: <open items addressed to it>.`; ask for one more cycle.
- anything else (`retry`, or a fourth `fresh`/`resume` in a row) → `failed(seat, error, batch ids)`: `attempts += 1`,
  `lastError`, `lastBatch` = the ids (the scheduler marks a batch "sent again" only when it holds one of them),
  `retryAt[seat] = now + retryDelay(attempts, policy)`; at 3 tell the boss (`fail:<seat>`):
  `<seat> failed 3 times: <error>`; at `MAX_ATTEMPTS` (6) the seat goes into hold (`seats[seat].hold` = the error,
  tell `hold:<seat>`: `<seat> cannot run: <error>`) until the boss presses run.
The cycle that settles a run then flushes `outgoing[seat]` (step 14).

At office start every `host.inflight` entry goes through `failed` (move `retry`). It is not `handed`.

### The record (what a seat last did, PROTOCOL 12)

Three things are kept in memory for it: `recordsDue` (the settled mail runs whose record is still to be written),
`reported` (seat → the last report it sent in its run in progress, or in the run whose record is due) and `asking`
(how many git questions are out).

- **Which report is the run's.** `take` (ingest) sets `reported[owner]` for an envelope of kind `report` that the
  member itself wrote (`owner === env.from` and the owner is a member: one the office wrote in a member's name is
  not the member's words), while a run of that seat is in progress or its record is due. `apply` deletes the entry
  where a mail run of the seat is marked running, so a report of an earlier run is never this run's.
- **Why the record is not written in `settle`.** A run's last sends are often taken in by the same cycle that
  settles it, and the settlements stand before the ingest (steps 9 and 12). So the cycle writes the records right
  behind the ingest of every owner and before the cards: `noteRecord(team, due)` for each entry of `recordsDue`,
  under the mutex. An office that gives the folder up empties `recordsDue` with its settlements.
- **`noteRecord`.** Takes `reported[seat]` and deletes it; a report older than the run's start (`report.ts <
  due.since`) is not counted. The order behind `task`, first match: the order the report answers (`re`): its text
  from the batch, else from the office's own copy `work/<W>/orders/<seat>-<id>.md` (a `done` report has closed the
  item by then), else the first line the ledger still holds; the newest order in the batch; the newest open order
  addressed to the seat that it has read (`deliveredAt` set). Then `stats.record = { at: due.at, task:
  taskOf(order), last: lastOf(report text, due.text), branch: '', commit: '', files: null, names: [] }` and `dirty`.
  The save is the cycle's own. Never throws (`warn`). Two things of step 4b stand in it: where the run's report
  is the onboarding's with the status `done` and the member is a service with a copy, `coreOnboarded(seat,
  worktree)` is started and not awaited (one `git rev-parse HEAD` in the copy; the cycle takes the commit as the
  seat's first mark, and `hired` goes also where git named none); and a run whose mail was a sync alone
  (`RecordDue.syncAlone`: an empty batch and a sync's text) writes no record, since it worked on no order.
- **`gitWords(name, record, folder)`**, started by `noteRecord` and not awaited, for every member that is not
  custom, with `folder` = the member's root. Outside the mutex: `stateOf` (two git commands, 5 s each at most,
  without the optional locks). Then under the mutex (`serial`): nothing is written when git did not answer, when
  the office was stopped or no longer holds the folder, or when `stats.record` is no longer that very object (a
  later run was settled, or a turn of its window was booked: an answer that comes late never lands on a newer
  record). Else `stats.record = { ...record, ...words }`, and when `stats.arrival.left` is that very object too (the
  conversation ended in this moment and left this record), it gets the same words; `save()`, `ui.changed()`. `asking` is raised before and
  lowered after, and `quiet()` is false while it is above 0. Never rejects.
- A custom member has no repository: git is not asked and its record keeps `files: null`.

Two helpers of this part change the stats object they are handed, as the office changes its own state in place
everywhere: `unstamp(stats)` (the four fields of the stamp back to 0, `''`, false, `''`, and `launchBase` dropped) and `stampTurn` (below,
"Windows").

## Windows

The office's side of a member's own window (PROTOCOL 14); the session's side is `src/member/member.ts` and the
wiring.

- `open(name)`: under the mutex (`act`) it refuses (no member, working, at its limit, a fresh beat read at that
  moment, already opening), writes the script again (`syncScript`), works out the terminal command (`terminalArgv`
  with `crew.terminal`), sets `runtime.opening[name] = now` and `runtime.windows[name] = 'opening'`, and answers
  `<name>: opening its window`. Under WSL with no `crew.terminal` there is no command: the script's path is the
  answer and nothing is waited for. After the mutex: `startTerminal` runs the command with `cwd` = the scripts'
  folder and a 5 s limit (`TERMINAL_MS`, `src/core/window.ts`) and asks `terminalStarted(code, how long the call
  lasted, TERMINAL_MS)`: a start that failed (an exit code other than 0 and other than -1, or -1 before nine tenths
  of the limit) ends the wait (under the mutex) and prints `<name>: no terminal could be started. Start it by hand:
  <script>` — unless the window's beat came meanwhile. A -1 at the limit is a command that did not come back by
  itself (on Windows `cmd /c start` hands the call's pipes on to the window): nothing is said, `opening` stays to the
  window's beat and to the line after 60 s.
- `takeWindow(name, lines, closed?)`: for each line above the cursor, in order: `host.windows[name] = line.n`;
  `book(name, 'window', …)`. A line whose `sessionId` is the member's also sets `contextTokens` and `contextWindow`
  (when above 0) and `member.started = true`, and stamps the seat (`stampTurn`: `lastRequestAt` = the later of the
  one in the books and `line.ts`, `model` = the line's unless `''`, `launchKey` = the key of the member's settings
  as they are now, since the line does not say what its window was started with; `cacheShort` is not touched); one
  of another conversation (a `/clear` typed there that the office has
  not followed yet, or the conversation before one) is booked without its total and sets no figure. `closed` is the
  beat of a window that is not open now, handed over by the windows look alone: when the last line taken is of a
  conversation that is not the member's and `closed.sessionId` names that same conversation, `follow` gives the seat
  that conversation, and when it did (no run to settle, not another seat's id) the seat takes that line's `context`,
  `window` and `total` (as `sessionUsd`) and `member.started = true`, and is stamped by that line (`follow` has just
  taken the old conversation's stamp away). Every line, of whichever conversation, also writes the seat's record
  (`turnRecord` of `src/core/books.ts`, which the member's own session uses too): `at` = the line's time, no task, `last` = `lastOf(undefined, line.text)`, and git's words from
  the line when the turn changed something (`branch`, `commit`, `files`; no names, the line carries the count
  alone); a turn that changed nothing keeps git's words, the names too, as the record had them. A line that has
  `harness` says what its conversation read of the boss's instructions in that turn; the newest such line of each
  conversation counts, and the one of the conversation the seat holds in `crew.json` after the lines were taken is
  booked (`noteSeen`), so a run of the office does not head its mail with a list the member has just read. (A line
  of a conversation the seat does not hold, a `/clear` in the window that is not followed yet, is booked for
  nobody: that conversation can read its list twice.) What a line says with `notes` is booked for that same conversation
  (`crewNotes.windowed`: the digest, when it was read, and the proposals it told of). What a line says with `arrival`,
  and what the lines do to the mark of a new conversation: "A new conversation" below. Lines with `changed` make one note:
  `appendOutbox(office, 'office', 'o',
  { to: 'manager', kind: 'notice', ride: true, text: noteText(name, turns, last line) })`, where `turns` counts the
  changed turns just taken plus those of the note it replaces (`noteOf` reads both from the waiting note's own text);
  the replaced note is taken out of `pending.manager` unless it is being handed over. The note is written before the
  books are saved: an office that dies in between writes it again at its next start with every turn since, and `take`
  keeps one per seat.
- `reseat(team, member, sessionId, typed, left?)` is what `clear` and `follow` share: the roster gets the new id and
  `started: false`; `registerSeat` for the new id; the seat's figures become those of an empty conversation
  (`contextTokens`, `baseline`, `directorySeen` = 0; `sessionUsd` = 0, or absent when `typed`: a turn may already have
  ended in a conversation started in the window; `unstamp`: no word of warm or cold and no model until the new
  conversation has made a request; `unseen` and `crewNotes.forget`: it has read nothing of the boss's instructions and
  nothing of the memory, and its first mail has both; `record` stays, since it says what the seat's folder holds;
  `arrive(stats, sessionId, left === undefined ? stats.record : left.record, typed)`: the conversation is a new one, and
  its first prompt carries the service document and what the one before left); `fresh = false`, `cleared = true`;
  `attempts`, `lastError`, `hold`, `doneOrder`, `compactedFor`, `retryAt`, `compactAsked` and the flips go, and the keys
  `hold:` and `fail:`; save; only then `forgetSeat` of the old id (an office that starts from a file that still names
  the old id finds its row); `syncScripts(name)`; `sweep` of the old id.

## The harness (PROTOCOL 15, 16)

Instructions and hooks. The office reads and checks the boss's file, keeps the copy, takes the commands and tells
him of what his hooks left. It never starts a hook's command: that is done by each seat's own session, the
manager's terminal included (`src/io/hooks.ts`, wired in `hooks/register.tsx`), from the copy the office wrote.

**What the office keeps in memory.** `harness`: the copy in force (`emptyHarness()` until it was read).
`harnessLoaded`: the copy's file was read since this office took the folder. `harnessStamp`: what his file looked
like when the office last read or wrote it (`size:mtime`; `''` = no file; undefined = read it at the next look
whatever it looks like). `harnessKept`: the copy's file as it was last read or written, as text (`''` = there is
none, `'broken'` = one is there and is no copy).
`harnessError`: what is wrong with his file now. `harnessGoneAt`: when his file was first found gone while the copy
still held something. `hookSeen`: what each seat's file of hook lines looked like when it was last read
(`size:mtime` by seat).

**In a cycle** (step 5a), `readHarness()`, under the mutex, by the office that holds the folder; it never throws
(a failure is logged and answered as `could not be looked at`):

1. Not loaded yet: `loadHarness` → `ok`: the copy, with its counter; else an empty one (`none` → `harnessKept =
   ''`, a damaged file → `'broken'`, so whatever is kept next is written). The stamp and the error are
   forgotten. A copy that is `ok` may still hold `hooks` nobody can read (`Harness.hooks` is `null`, PROTOCOL 16):
   his file is read next in any case, and a valid one writes the copy anew.
2. `stampOf('harness.json')` from the office folder's listing. The same as `harnessStamp` → done; the answer is the
   error that stands.
3. `readHarnessFile`:
   - `none`: while the copy holds an instruction or `hooks`, the first look sets `harnessGoneAt` and nothing else
     happens until 10 s later (`HARNESS_GONE_MS`: an editor that saves by renaming leaves no file for a moment);
     a file that is there again ends the wait. Then, or at once when the copy holds nothing:
     `keepHarness(emptied(harness))` (no instruction, no `hooks`, both counters as they stood) when the copy held
     something or its file is damaged; `harnessStamp = ''`; the telling of an error is forgotten.
   - not valid (`checkHarness` answers an error, or the file does not parse or cannot be read): `harnessBroken`
     tells the boss `harness.json: <error>` under the key `harness:<stamp>:<error>` (once for each state of the
     file; an older key of the kind leaves `told`). The copy stays as it is. The stamp is kept, so the file is not
     read again until it changes; only for `cannot be read` it is left undefined, and the next look reads again.
   - valid: when an entry got an id (`numbered`: an instruction or a hook), his file is written again
     (`ownerFile(checked.harness)`, `saveHarnessFile`: the instructions and the checked hooks, each with its id) and
     the stamp taken anew; `keepHarness(checked.harness)`; the stamp; the error and its telling go.
4. `keepHarness(next)` sets `harness` and writes the copy (`saveHarness`) only when its text differs from
   `harnessKept`, and never for a blank one where no copy stands: an office without a harness writes no file.

Nothing is pushed to a seat here. The change reaches each seat with its next prompt, because every delivery
compares the list as it is now with what the seat's conversation has read. A cycle makes no run, no hand-over and
no notice over an instruction.

**A command** (`instruct`, `uninstruct`; through `act`): `readHarness(true)` first (`sure`: a missing file is gone at
once), and an error is the answer (`fileError`). Then `addInstruction` / `dropInstruction` on the copy in force and
`writeHarness(next)`: his file first (`ownerFile(next)`: the instructions and the hooks as they stand), the stamp,
then `keepHarness`, then `ui.changed()`. `instruct` refuses a name that is no seat before anything is read (`no
member <names>`). `instructions()` is `instructionsText(harness, seats, await readHarness())`.

### The hooks (PROTOCOL 16)

**The file's `hooks`.** `checkHarness` checks them with the rest of his file, entry by entry and with nothing
repaired; one entry that is wrong is an error of the whole file, so the copy stays as it is and he is told
`harness.json: entry 1 of "hooks": …` by the mechanism above. A valid list goes into the copy with ids from the
copy's own counter (`nextHook`), and when a hook got its id here, his file is written again with it. The office holds
what it checked, so `harness.hooks` is a list or absent; only a copy read from disk can hold `null` (step 1), and
the office reads it through `hooksOf` like every other reader.

**The commands** (`hook`, `unhook`; through `act`, so an office that only looks on answers `the office is not
ready: …`). `hook(typed)`: `hookTyped(typed)` reads the line (its error is the answer: the usage line, Crew's own
tool, a word or a count over its limit); a typed name that is no seat → `no member <names>`; `readHarness(true)`,
whose error is the answer; `addHook(harness, typed)` (`hooks cannot be read`, `hooks: 20 of 20. …`);
`writeHarness`; the answer is `hookedLine`. `unhook(word)`: anything but 1 to 9 digits → `UNHOOK_USAGE`;
`readHarness(true)`; `dropHook` (`hooks cannot be read`, `no hook <id>`); `writeHarness`; `unhookedLine`. `hooks()`
is `hooksText(harness, seats, await readHarness())`. None of the three starts a command: a hook's words are stored.

**The copy is never taken away.** An emptied copy stays a file. `restoreCopy()` (cycle step 5a): when the harness
was read, has the key `hooks`, and a copy was written or read before (`harnessKept` is neither `''` nor
`'broken'`), one listing of `.crew` (`harnessStamp` of `src/io/office.ts`); a copy that is not there is written
again as it is in force. Why: a session that read hooks from the copy takes its absence for "not known", and a
member then refuses every tool call until a copy is there.

**The members' line files** (`hookNotices(team)`, cycle step 9a). A member's run has no screen, so its session
writes what a hook left to `.crew/harness/<seat>.jsonl`; the office is the reader that tells the boss.

```
list = harnessLoaded ? hooksOf(harness) : undefined      → undefined (not read, or cannot be read): nothing is done
every key of host.told that is a hook's (`hookOfToldKey`) and whose hook is not in the list → untell
list is empty → done                                      ← an office without hooks lists nothing
readHookLines(sys, office, the members' names, hookSeen)  ← one listing of `.crew/harness`, one read for each file
                                                             whose size or mtime changed; `hookSeen` is replaced
for each line of a hook that is in the list:
  tell(hookToldKey(seat, line), text)                     ← `hook:<id>:<seat>:<reason>`: once, kept in host.told
```

The text the boss is told (a toast, a notification and a transcript line, as every `tell`) is not the file's line
as it stands, because the file is another session's: `hookLineOf` takes a line only with a reason of Crew's own
shapes; a failure is written anew from its fields (`<seat>: hook <id> failed: <reason>`); of a refusal only a line
that begins `<seat>: hook <id> refused: ` is kept, as one safe line cut at 240 characters, and any other is told as
`<seat>: hook <id> refused`. A file larger than 200,000 bytes, and one that is no plain file at its real place, is
not read. Only the files of members on the roster are looked at. A key leaves `told` when its hook is dropped, and
only then: ids are never given twice, so a hook the boss repairs under its id and that fails again with the same
reason is not told a second time. The manager's own hooks, and those of a member's own window, leave their lines in
that terminal's transcript themselves (the wiring); the office has no part in them.

Not run: no real session ever wrote such a file, and no real hook ever left a line.

**Which list a conversation has read**, four moves on a seat's stats:

- `seenBy(stats, sessionId)`: the digest `harnessSeen` holds when it names that conversation, else the one
  `harnessBefore` holds for it, else `''`.
- `noteSeen(stats, sessionId, digest, former?)`: the conversation has read the list (`''` = it was told that the
  list was taken back, and its entry goes). With `former` (the manager's seat) the conversation that `harnessSeen`
  named before stays known in `harnessBefore`, the newest `MAX_BEFORE`.
- `blurSeen(stats, sessionId?)`: the conversation was compacted; its digest becomes `harnessForgotten` of it: `?` for
  each half it had read.
- `unseen(stats)`: both fields go.

**At a member's run** (`launch`): `harnessDelivery(harness, seat, seenBy(…))` as the frame is written, and only
once the copy was read (`harnessLoaded`): an empty list that only means "not read yet" would tell the seat that the
instructions were taken back. The text is `FrameCtx.harness`; the conversation and the digest ride on the
settlement and are booked where the run ended well ("Settlement"). What the boss changes while the run goes on is
found at the next launch.

**At a hand-over** (`handOver`, outside the cycle). The frame for the manager is headed the same way:

```
ctx = frameCtx(manager, batch)
id  = instructionsFor(harness, manager) is not empty, or the manager's stats hold harnessSeen or harnessBefore
        ? await deps.sessionId() : ''          ← an office without a harness asks for no id: it hands over as ever
due = instructed(id)                            ← undefined for '' and while the copy is not read
deps.submit(renderBatch(batch, due ? { ...ctx, harness: due.text } : ctx))
resolved, under the mutex → … noteSeen(manager, id, due.digest, former = true)
rejected                  → nothing is booked: the next hand-over is headed again
```

It is the head of the frame and not context beside it, as it is for a prompt the boss types (`bossContext`): the
engine sends a prompt a mod submits past every hook except that mod's own, so a block that `mailContext` put
beside the hand-over might never arrive. In the frame's own text it arrives either way, and once. Not run: which of
the two happens in a real session, and a manager's model reading the block at the head of a hand-over. The manager
rules still go through `mailContext`, as before.

`instructed(id)` is `harnessDelivery(harness, manager, seenBy(seats.manager, id))`, the one function behind both
of the manager's carriers.

## What a member may do (PROTOCOL 19)

Example: `/crew allow orders pr mcp:github` writes four values into the settings of `orders` in `crew.json`. Nothing is
pushed to the member. Its next run gets another kit, and the head of its next mail says what it may do now.

**What the office does.**
- *A change* (`allow`, `deny`, the pane's press; through `act`): the typed names are looked up in what the boss has,
  outside the mutex, since Claude Code may be asked for its plugins and that takes seconds. Then `changeRights` on the
  crew, the rows of refusals that are answered go, `save()`, and the window scripts of the members that changed are
  written again. A name that was not found is looked up once more in a list that is read anew.
- *What the boss has* (`gearNow`): `readGear` of `src/io/gear.ts`, kept for five minutes. Read when a
  command, the pane or a kit needs it, outside the mutex. (One case is inside: a window's script for which a name was
  not found.) It never fails as a whole: what could not be read is named in `missing`.
- *The kit*: made before every run and with every window script from the crew as it is then. Something that is
  assigned and is not there any more is left out, and the boss is told once: `orders starts without skill
  release-notes: not found any more`. So is a skill of theirs that the member's repository has too:
  `… : its repository has a skill of that name`.
- *The server of a repository*: `hostOf` of the address of a remote of its repository, asked of git beside the
  cycle, or before a start that does not know it yet, kept for ten minutes and shown from `runtime.hosts`.
- *The names of the models* (`readModels`, PROTOCOL 10 The pickers): `askModels` of `src/io/models.ts`, beside the cycle, once `claude` is
  found and the office holds its folder; in the office's own folder, which is there from the first moment, while `.crew` in it
  may not be written yet. With an answer `runtime.models = { at, names }` and `ui.changed()`; without one twice more, three minutes apart. Asked
  anew after `crew.json` was read again, which may name another `claude`. In memory only. Never throws; `asking` counts it, so
  `settled()` waits.
- *Refusals*, in every cycle: `readRefused` lists one folder and reads the files that changed; `foldRefused` takes the
  new lines into `seats.<name>.refused`. The boss is told `orders was refused: …` once for each member and need, until
  it is given or a day has passed. What is new since the manager was last told stands under the member's report in the
  frame.
- *The first start on a file from before the catalog*: `lostRights` of the file as it parses; one line for each member
  that lost something, and one for the team: `members use skills, MCP servers and plugins only when assigned · /crew
  permissions`.

**What it uses of the engine.** Each was tried in real sessions of Claude Code 2.1.357 on macOS, with a scripted
stand-in for the model. A later release may do otherwise.

| Event | Used for | Seen |
|---|---|---|
| `mcp.connect` | A server that is not assigned is answered `{ value: { isConnected: false, reason: 'policy', message } }` | The server is never started. A hook that throws lets every server start, so the hook has a `.catch` that answers the same. A server that an agent file of the repository starts does not raise the event. In a window, not in a run, the server of the mod's own tools raises it, provider `crew@inline` or `crew@<marketplace>`: held back, its tools answer "switched off" |
| `plugin.register` | A plugin nobody assigned is refused; one that is there for one skill or one server is handed on with everything else taken out of `provides` | What is taken out does not load: the plugin's hooks and its other servers do not run |
| `prompt.attachment`, type `skill_listing` | The list of skills the model sees is cut to the assigned ones | The model reads the cut list. A skill more changes the message at the end and no byte before it |
| `tool.check` | The guard for shell commands inside a skill's file; letting a granted call through | A line `` !`command` `` of a skill raises it and raises no `tool.call`; a `deny` stops the line. An `allow` of the mod's own wins over a `deny` rule and over a hook of the repository's, so the mod asks `next(e)` first and turns only a plain `ask`. It loosens in the modes `auto`, `acceptEdits`, `manual` and `dontAsk`, and not in `plan` |

| Flag | Used for | Seen |
|---|---|---|
| `--mcp-config <file>` | The boss's own `.claude.json` is named, and no copy of a definition is made | The engine takes the servers from the key `mcpServers` of that file. One of them wins over a server of the same name in the repository |
| `--strict-mcp-config` | A member with no server, or with the boss's own ones only. Left out when one of the repository, of a plugin or a connector is assigned; the two locks hold the others back then | Only the servers of the file named by `--mcp-config` are looked at; with no such file, none |
| `--settings <file>` | `env`, `enabledPlugins`, `allowedMcpServers`, `deniedMcpServers`, `disableClaudeAiConnectors`, `tui` | Of two such flags the last alone counts. Its `env` wins over the `env` of the repository's own settings, which wins over the environment the program was started with. `allowedMcpServers` holds when the mod did not load; it takes no name of a plugin's server and none with a space, so `deniedMcpServers` stands in for it then |
| `--add-dir <folder>` | The folder that holds `.claude/skills` with the copies | The skills there are found, and are called by their folder's name. In a window the engine asks at every start whether that folder is trusted, "no" first; `permissions.additionalDirectories` in the settings file asks nothing, and the model reads the same line, but the skills below the folder are not loaded |

**Not run:** any of these on Windows; `disableClaudeAiConnectors` and `mcp.connect` with a real connector; a server
that asks for a sign-in; a real model that reads a refusal; `gh` and `az` with the token that is none in their
environment. An `az` that was signed in with `az login` is not stopped by `AZURE_DEVOPS_EXT_PAT`.

## A new conversation (PROTOCOL 7 What a new conversation is given, 14)

What the office does so that the first prompt of a member's new conversation carries the member's service document
and what the conversation before it left. No model is asked anywhere here, and nothing of it reaches `launchArgv`,
`windowArgv`, a section of a system prompt or a tool list.

**The mark.** `SeatStats.arrival = { sessionId, left? }`: that conversation is new and its first prompt has not
been read. `left` is a copy of `stats.record` taken when the conversation before ended; a copy, because the record
is overwritten by the next thing the seat does (a first run that fails after its model answered writes one of its
own). The books hold the mark of the new conversation and not a list of conversations that were told: a lost
transcript starts a new conversation under the same id, and every conversation that exists when this version is
installed would otherwise count as untold.

Three moves, each changing the stats object it is handed:

- `arrive(stats, sessionId, left, typed = false)`: sets the mark. With `typed` (the office follows a conversation
  that was started in the member's window) and the id in `toldInWindows`, it deletes the mark instead: the window
  has told that conversation. Without `typed` the mark is always set and the id leaves `toldInWindows`.
- `arrived(stats, sessionId)`: deletes the mark when it names that conversation.
- `arriving(stats, member)`: `{ left: stats.arrival.left }` when the mark names `member.sessionId`; `{ left:
  undefined }` for a new hire (`!member.started` and `stats.cleared` is not true); else undefined.

`toldInWindows` is a set in memory: the conversations of which a window's line that this office took said
`arrival`. It is not saved. An office that was started between such a line and the follow of a `/clear` marks the
conversation, and it is given both parts once more.

**For a new conversation in a run** (`launch`, a mail run only, never a compaction): `arriving`; when it answers,
`leftText` of its `left` with the zone of the record's own time, and `docSection` of `readServiceDoc` at
`policy.maxAttachChars` with the document's path for the cut line. `serviceDocPath` is undefined for a custom
member and for a service that works in the boss's own folder: no file is looked at for those. The two texts go into
the frame as `FrameCtx.left` and `.doc`, and the settlement gets `arrival = { sessionId }`, also when both texts
are `''`: a first mail that was read ends "new" whether or not it carried anything, else a document the member
writes in its first run would be handed to it with its second mail. A new hire's start is a few steps longer by
this (two `sys.real` and a read), so of two runs started in one cycle the new hire's may be spawned second.

**At its settlement.** A mail run that ended with a result: `arrived`. A run that failed: the mark stays. `fresh`
(the transcript is lost) and `resume` (`already in use`) set a mark as written under "Settlement". A compaction
touches nothing: a compacted conversation is not a new one.

**When the office takes a window's lines** (`takeWindow`), beside what "Windows" says:

- `before` is the seat's record as it was before the first of these lines that is of the newest line's
  conversation. When the lines show a `/clear` typed in the window, `follow(name, newest.sessionId, { record:
  before })` hands it on to `reseat`, so `left` is what the old conversation left and not the new conversation's
  own first turn. (`follow` from a fresh beat names no record: `reseat` takes `stats.record` as it is.)
- A line of another conversation than the marked one the seat holds is a turn of the conversation before, read
  only now: `stats.arrival.left` becomes the record with that turn.
- A line with `arrival` puts its conversation into `told` (for this call) and into `toldInWindows`.
- A new hire whose first turn ended in its window on a line that does not say `arrival` (`talked`, the member not
  started, `arriving` answers, no mark): `arrive(stats, member.sessionId, undefined)` before `started` is set.
- After the lines, and after a follow: when `told` holds the conversation the seat holds in `crew.json` now,
  `arrived` for it. A line of a conversation the seat does not hold books nothing, as for the instructions.

**A clear** (`reseat`): `arrive(stats, new id, the record, typed)`. `/crew clear` books the window's lines first
(Tools and actions), so the record it copies holds the last turn of the window too.

Known, and left: a `/clear` typed in the window that the office can follow only after it took a line of the new
conversation without `arrival` (a run of the seat was still to be settled) copies a record that is by then that
conversation's own turn. The wiring does not get there (a prompt in the window is dropped while the seat runs).

Not run: no frame with these parts was ever read by a real model.

## The memory (PROTOCOL 22, `src/host/notes.ts`)

Example: `orders` ran and kept note 14, with `for: payments`. The cycle that settles the run looks at the notes (step
13a); the pane shows the proposal. The boss types a prompt: `bossContext` asks `forManager`, and a block tells of the
proposal. The prompt enters: `entered` books the digest and writes into `state.json` that the manager was told. The
manager calls `note(accept="orders 14")`: `_shared/7.md` is made. The next mail to `payments` holds the list with it.

`crewNotes` is `createNotes(…)`. Its rules are `src/core/notes.ts`, its files `src/io/notes.ts`. Nothing in it may stop
mail: what fails is logged, or is the answer of whoever asked, and the next prompt carries what this one could not. It
starts no run and writes no mail but one line: a submanager's request that came to nothing (`Not done: …`, `quiet`).

**What a prompt carries.** `delivery(seat, sessionId, seen)` reads the notes anew (`readNotes`, with the last look at
hand), takes the clock before that, and asks `deliveryOf`. `undefined` = nothing is new, or it could not be made. Its
`text` may be `''`: a new conversation with nothing to be told is booked all the same, or it would be asked about with
every prompt. `seen` is the entry of the books for that very conversation (`notesSeen`, for the manager also
`notesBefore`); for a member's run a `given.json` of that conversation that is later than the entry takes its place, and
one that says nothing was put back makes the conversation new.

**When it is booked.** Only once a prompt was read, so a cut anywhere before it gives the same text again:

| What ended | What the books hold then |
|---|---|
| A run or a compaction, and `given.json` of its conversation is from after its start | What that file says: the member's own process put the lists back after a compaction in the run. A digest of `''`: nothing |
| A run with a compaction and no such file; a compaction that ended well and no such file | Nothing: what a summary kept is not known, and the next mail has all of it |
| A mail run that ended well | What its mail carried |
| One that failed after its model had answered | Nothing: all of it comes again |
| One that failed before that, or was stopped before its start | What they held before |
| A run that an office's end cut off | Nothing (step 4) |
| A prompt of the manager's | What it carried, at `entered()`. The conversation before stays in `notesBefore`, at most 20, since the boss can go back to it |
| A turn in a member's window | What its line says (`WindowLine.notes`) |
| A `/rewind` of the manager's conversation, or a summary of a part of it (`rewound(id)`); either in a member's window (a `given.json` with a digest of `''`) | Nothing: what went with the rows is not known |

With it goes the mark in `state.json` that a leader was told of a proposal (`askedNotes`). A request of a submanager's
own that was carried out while its run went on changes its lists; `steps` keeps from which digest to which, and `ended`
lets the booked one follow, so that a seat does not read its own doing as news. For the manager `stepped` does it at
once. A clear, a followed `/clear` and a lost transcript forget the entry; a conversation that was moved takes it along
(`moved`).

**A compaction of the manager's conversation.** The wiring's hook on `session.compact` asks `compacted(later)`. `later`,
for one that was typed or asked for by a button: the conversation counts as one that has read nothing, and the next
prompt has all of it. Else, where the engine compacts by itself: the delivery for a conversation that has read nothing,
booked at once under the mutex, and put back behind the summary. Where nothing could be made the entry is forgotten, and
the next prompt has all of it; an office that does not hold the folder answers `undefined`, writes nothing, and
remembers the conversation (`bare`) for the time when it does. The reading of the spend that follows a compaction of
Crew's own says `putBack`, so that it does not forget what was just booked. The boss's instructions are blurred there
too (`blurManager`: the digest becomes `?`) and come with the next prompt. `rewound(id)` does the same to both, books
nothing, and takes the conversation's entry out of `briefed` when it ends in ` beside`: rules that stood beside a prompt
go with it.

**What is asked for.** The manager's tools (`note`, `decide`) go through `act` to `callNotes`; the boss's commands and
buttons (`shareNote`, `refuseNote`, `dropNote`) and a submanager's `keep` line in the ingest go to `keepNotes`. All of
them are judged by `checkKeep` on the files as they are then, under one lock of this process. The note's file is made
first, then `state.json` is written. An office that ends between the note and its cursor reads the `keep` line again:
the request is then refused as a repeat, `isDone` sees that it was done, and nobody is told anything.

**The marks** (`marks`, beside the cycle, one round at a time). For each service whose commit is known
(`runtime.behind`, else its record), `marksDue` says whether git has to be asked: a note without an id at a look at
which its member rests, another commit, other notes, or a run that ended since (`over`) where the last answer left
something open. `markNotes` asks up to three short questions for a seat, `git.json` is written once for the round, and
the notes are looked at again for the pane. Git that does not answer leaves the marks as they were and is asked again
after the seat's next run.

Lost at a restart: `last` (the last look, so every note is read once more), `rows` (what the pane draws, made anew only
when `rowsMark` differs), `steps`, `over`, and `born` (below, `began`).

## Positions and submanagers (PROTOCOL 21, `src/host/modules.ts`)

Example: the boss types `/crew hand payments W-3` while `payments` stands under `billing` and works for the manager.
`hand` gives the open order `billing` as its giver and `changedHands` moves a report of it that waits in the manager's
queue; the books are saved; the manager and `payments` get a quiet line each. The next look finds that `billing` leads
work in W-3 and has no part there: `parts` writes one, an order in the manager's name.

`modules` is `createModules(…)`; every call of it is made under the mutex. Three rules hold for each step:

- **The positions are written before what follows from them** (`place`: `modules.json`, its `.bak`, `crew.modules`, the
  stamp).
- **Nothing half done is noted anywhere.** It is found from the books at the next look: `strays` (an order or a question
  whose giver leads no module any more goes to whom the member stands under) and `giveParts` (a submanager that gave
  work in an open item and has no order there gets one). So what an office left that ended between any two writes, what
  an older Crew left and what a hand changed in the file is put right by the same two steps. The price: a line can be
  written twice, and an item can get its 20 messages twice.
- **A write that fails is told (`trouble`) and passed.** While the file of positions cannot be read (`unplaced`)
  `strays`, `giveParts` and `look` do nothing, the commands answer `positions unreadable: <path>`, and mail is judged by
  the positions known last (`known`, after a restart those of `host.stood`): an order that was good a moment ago must
  not be lost.

**`changedHands(before)`**, after every change of who gave what, with the open items as they were: the questions about
each piece go into the queue of its new giver (one that was read is fetched from its asker's outbox and is new again),
then the reports nobody has read, in `pending` and in `outgoing`; then, for `hand`, the books are saved; then the one
that gave it, the member and the one that leads it now are told, each with a `quiet` notice. Whoever leads it now, the
manager too, is woken only where the member had said that it is stuck and that report was read already.

**An envelope** goes through `arriving`, `raised`, `carried` and `taken` (step 12). An order with the work `talk-<mark>`
is one a submanager gave out of the boss's talk in its window: `ofTalk` opens the item with the first line of their
words, once for a mark (`host.talks`, and by title and time where an office ended before it saved the books).

**A submanager is made** (`submanager`): refused while files of whoever had the name are there; `seatAgain` clears the
books of the old seat, `continueOutbox` lets the new outbox count on from the cursor; save; `JOB.md`; the module
(`place`); the roster; save; its members (`place`); the registry's row and the window script. Cut off before the roster
is written, the same command does the rest; after it, the submanager is there with nobody under it.

**A submanager goes** (`fire`, in `offTheTeam`): its folder is out of the way by then, `MODULE.md` kept first as
`work/modules/<name>.md` (without that the fire is refused). `leaves(name, to)`:

1. In the books: every order it gave has `to` as its giver; its members' questions and unread reports go to `to` (a
   question of `to` itself to the manager); a submanager that takes over gets its part of an item nobody works on yet,
   and for one with somebody at work `parts` writes it later; the seat leaves the ledger. Save.
2. Whoever has to know of a piece is told, and a submanager that takes over by which order the one before it led the
   item; the positions (`ended`: its members stand under `to`, its name keeps the list).

Then the caller writes the roster, `letGo` tells whoever waits for the seat, and the answer's `tell()` writes one line
to `to` and one to the manager, with the notes and decisions nobody is given any more. Cut off before the roster is
written, the submanager is still on the team and none of the work is its own: the next `/crew fire` does the rest.

**What the wiring asks**: `mayClose` (a crew with submanagers, somebody still at work: the first call answers their
names, a second one within ten minutes closes), `closeAsk` (the same as a question), `facts` (the lines under the
question of the manager's tool, or the refusal), `under` (whose refusals stand under a submanager's report), `able`
(whether the manager may step in for it).

Lost at a restart: `known`, `asked` (when a close was answered with names), `parted` (parts that were written and are
not in the books yet).

## Copies

Git is asked through `src/io/git.ts`, always outside the mutex.

- `hireService`: resolve the typed path (`sys.real`), `locate` it; under `act`, try `addMember` once with no branch
  to see whether the roster would take it, and put the name into `making` (a second try for that name answers
  `<name> is being hired`); outside: `uncommitted`, `branchOf`, `makeCopy`, `lacking`; under `act` again, `addMember`
  with the branch and `seated(made, lacksText(…))`; when that refuses, `dropCopy`. `making` is cleared in a `finally`.
- `seated(made, tail, under?)` is the books of any hire, under the mutex: the position first where it is not directly
  under the manager (`modules.hired`), the roster, `registerSeat`, a zero `SeatStats` with
  `sessionUsd: 0` (and, for a service with a copy, `coreMarks: hiredMarks()`: no mark, and no service document to
  judge until the onboarding is reported done), `onboardPending += name`, `directory += 1`, `hiredSinceSync = true`, the onboarding `order`
  (`onboardText`), save, `syncScripts(name)`. Answers `hired <name> · <model>·<effort>[ · under <submanager>]<tail>`.
  That submanager is asked for before git is, before the copy is made and once more after it (`underError`).
- `bring(name, file)`: the roster under `act`; outside, `fromOf(member)` (the folder the hire was typed in while it is
  on disk, else the same path of `source`), then either the list (`untrackedIn`, less `member.bring`) or, with the
  name as the disk spells it (`spelled(sys, from, rel)`: git is asked by it, the file is copied under it, and it is
  the name kept and answered), `carry`:
  the file has to exist, be a file, not be tracked (`isTracked`), and land inside the worktree's real path
  (`realOf`); `copyFile`; under `act` again, `addBring` and save.
- `checkCopies()`, started by the first cycle of an office that took the folder (step 19): per distinct `source` one
  `treesOf`; for a copy that is on disk and not listed, `relink` (`git worktree repair`) and one more list; then
  `copyListed`. Under the mutex afterwards: `copiesDue = false`; a member whose copy is missing gets
  `stats.hold = "copy gone: <path>"` or `"repo moved or gone: <source>"` and is told (`hold:<name>`, `<name> cannot
  run: <hold>`); one that was held for it and has its copy back is let go. Skipped for a member that was fired, whose
  copy is being made (`making`) or was made again since the look began (`remade`), and entirely when the office was
  stopped or lost the folder meanwhile. When git itself did not run (`{ unrun }`) nobody is held. Then `kick()`.
- `recopy(name)`, the part of `run` that follows the limit question (a member at its limit never gets here): for a
  member whose copy folder is missing or that is held for it, `treesOf`
  and `relink`; when the copy is still not listed, `makeCopy({ again: true })` and `carry` for every file of
  `member.bring`. `refused` (the hold stays) or a `tail` for the answer (` · not brought: …`).

## The member that changes Crew (PROTOCOL 17)

`changer` is `createChanger(…)` of `src/host/change.ts` when the wiring hands in `HostDeps.change` and its `interactive`
is true, else undefined: then nothing of this section happens.

- *Added*: a cycle that holds the folder and finds no `devOf(team)` calls `devAdded`: `addDev`, its `JOB.md`, the
  registry's row, zero stats. The cycle ends there and is made again, so that one look works with one roster.
- *A run*: `plan` hands `launch` the mail of one wish (`wishMail`). Outside the mutex, before the live check,
  `readied(team, member, wish)`: `changer.ready()`, then `code.clone(<desk>/code, { wish: wishName(team, wish), types })`;
  a reason is thrown and settles as a failed run. Its answer is `FrameCtx.notes`: the branch of work left from
  another wish, and `changer.told()`. `launchArgv` gets `change: wish` (`CREW_CHANGE`). `types` is the folder the
  engine writes its declarations to, below the folder this session was loaded from.
- *Its harness*: `harnessFor(member)` = `byName(harness)`; the member's own session does the same (`src/io/hooks.ts`
  `apart`, `instructed`).
- *Its reports*: `frameCtx` for the manager asks `changer.about(work)` for each report of it in the batch and puts what
  it says in front of that message (`FrameCtx.before`): the office's line, and the notes of the changes under it, set
  in. That starts git, outside the mutex. When it throws, `unknownLine` says that it cannot be read right now: the
  report alone would pass for the truth.
- *The delivered folder*: `deliveredFrom` = `deliveredAt(sys)?.folder`, read in the first cycle and again after a
  wish; it stands in `guardCtx().delivered` and in `protect` of the hires.

## Leftovers (`src/io/procs.ts`)

`launchArgv` puts `CREW_RUN=<session id>` in every run's environment; whatever the run starts inherits it.
`sweep(sessionIds)` = `endLeftovers`: one `ps axeww -o pid=,command=`, every line that holds ` CREW_RUN=<id>` followed
by a space or the line's end is a process of that seat, and those pids get one `kill` (never pid 0 or 1). It never
rejects, and only a fire waits for it: what still runs in a folder can stop its move. Called with: every member's id at
`stop()` (an office that holds the folder); the seat's id at `halt` and `fire`; the old id at `clear` and at a followed
`/clear`; and at `close` of a work item the ids of the members that have no run in progress and no open order left
(`onboard` aside) — a run in progress carries the mark too, so its seat is left out. Where `ps` cannot show environments
(Windows) nothing is found. A window's script sets no mark: what a member starts in its window is not found.

## Tools and actions (each through `act` unless it says otherwise: under the mutex, then `kick()`)

- `send(input, his?, typed?)` — for a draft to `crew-dev` that is no `reply` and no `bounce`: `NOT SENT: a wish about
  Crew goes through the tool change.` Then `posted(team, draft, his)`, which `change` below uses too:
  `validate(draftOf('manager', input), { from: 'manager', crew, ledger, recent: readOutbox(manager, [yesterday, today]),
  now, bossTurn: runtime.turnOrigin === 'boss', able: modules.able })` → refused: `NOT_SENT + reason`; a recipient that
  is `crew-dev` while `his` is not true (the wiring's `hisTurn`): refused, the boss answers its question; else
  `appendOutbox(office, 'manager', 'm', ready)` → `receipt(envelope)`. An `appendOutbox` rejection is answered as
  `NOT_SENT + message`. With `his`, the prompts of the turn (`typed`) are noted for the work item of an order
  (`addWords`), before the office takes that order in.
- `change(input, typed)` — PROTOCOL 17. `text` empty or over 4,000 characters: refused. Outside the mutex, since the
  first wish on a computer takes seconds: `changer.ready()`; without a changer (`HostDeps.change` left out, or nobody
  sits in front of the session) or with its reason: `NOT SENT: Crew cannot be changed here: <reason>`. Under `act`: the
  work item (`openWork` with `Crew: <first line>`, or the open wish `input.change` names), `posted` with the text of
  `wishText(typedOf(typed, id), text, maxOrderChars)`, then `HostDeps.change.ordered(words, id)` with the prompts that
  were new to this wish, and only then `setCrew` and `save`: an order that was refused leaves no work item and marks no
  prompt. The answer adds what the wish waits for: reopening the crew (`changer.fromLive` false), its window, a pause,
  its limit. `scriptsDue` is set and the delivered folder is read again, since the live folder may just have come to be.
- `card(input)` — read only for the manager: `of` → `renderCard`, `<of> has no card yet` or `no member <of>`; nothing →
  `directoryText`.
- `work(input, typed?)` — `open`: only when `runtime.turnOrigin === 'boss'` (`Work items are opened only in a turn the
  boss started. Tell them what you would open.`); a title is needed; `openWork` (the title cut at 80 chars), save,
  `addWords` of `typed`; answers `W-3 opened. Write PLAN.md and contracts/<provider>.md in <abs work folder>, then send
  kind=order to each member (attach the contract files; name counterparties in with).` (With submanagers, in place of
  `to each member`: one service of a module to that member, two or more to its submanager.) `close`: `mayClose` may
  answer first with who still works on it; then `closeWork`, `ledger.dropWork`, drop that work's mail from `pending` and
  `outgoing`, save, the item's files in `.crew/items` → `W-3 closed`. `list`, and any other action: one line per open
  work, or `No open work.`
- `spend(period?)` — `periodOf(period, this month)` (an error is the usage line), `readSpend(office, month)`,
  `spendText(label, lines, limits)`; `limits` = each seat's limit as it is set now, for a period of one month only.
  An unreadable log file answers `<file> cannot be read`.
- `status()` — `statusText(view())`. Not through `act`.
- `turnStart(origin, reading?)` — at once: `managerBusy = true`, `turnOrigin = origin`. Then under the mutex: when
  `deps.sessionId()` is not empty and differs from `crew.manager.sessionId` (after `/clear`, or a session that took
  the seat by its folder while another office beat), write the new id to `crew.json`, `registerSeat`, save, and set
  `scriptsDue` (the launcher names the conversation). With a reading: `booked('unseen', reading)`. No `kick()`. The
  wiring also calls it with `boss` and no reading in the middle of a turn the office started: at the first request
  after a prompt of the boss entered that turn (PROTOCOL 6 Manager delivery).
- `turnEnd(reading?, cut?)` — `managerBusy = false`; `freeN = lastN` (cycle step 14); with a reading
  `booked('turn', reading, cut)` and then `kick()`, else `kick()` at once.
- `reading(taken, putBack?)` — `booked('compact', taken)`: after a compaction of the manager's conversation. The booking
  also blurs what that conversation read of the boss's instructions (`blurSeen(stats, reading.sessionId)`) and, without
  `putBack`, forgets what it read of the memory.
- `compacted()`, `rewound(id)`, `note(input, by)`, `decide(input, by)`, `notes(book?)`, `sheet()`, `shareNote`, `refuseNote`,
  `dropNote`, `book(name)` — "The memory". `dropNote` only looks and answers the question with `go`, or `{ said }`;
  `notes`, `sheet` and `book` only read, and not under the mutex.
- `began(id)` — the wiring says that a conversation began in this process while its session is the manager's (a typed
  `/clear`). Its system prompt has the manager rules, though the engine counts a turn in it before its first prompt: the
  entry goes into `briefed` and is saved at once, and until its first prompt the id stands in `born`, which counts as
  `fresh` below.
- `limitDrop()`, `left(usd)` — not through `act`; see Limits. Neither rejects.
- `bossContext(fresh?)` — not through `act`. Nothing while the office does not hold the books. `fresh` = the
  conversation has made no request yet (the wiring asks `$.session.turns()`): its system prompt carries the manager
  rules, so its entry goes into `host.briefed` (the newest 50; `briefedAs(id, rules, beside?)` = the id, `hash16` of the
  rules' text, and ` beside` for rules that rode with a prompt; one entry for a conversation). Blocks: `managerRules(crew, office)` when `host.briefed` does not hold
  that entry (a conversation that had already talked when it became the manager's: the engine does not send it the
  section; or one that read other rules); then the boss's instructions for the manager, one block, when
  `instructed(id)` answers ("The harness" below); then what of the memory is new to it (`forManager`; not at its limit);
  then `frames.bossContext(riding, owed, ctx)` with riding =
  `rideAlong(pending.manager)` — reports, replies, the notes about windows and what wakes nobody (`quiet`); nothing
  while something is `submitting` or the manager is at its limit — and owed = the open items addressed to the manager
  that were delivered to it. No block → nothing is marked; a new conversation with nothing to be told of the memory has
  no block and is booked by `entered()` all the same. `runtime.submitting` = the ids that ride, set before anything is
  awaited and only when something rides (a prompt nothing rides on must not clear the mark of a hand-over that is
  under way). `entered()`, under the mutex: clear `submitting` when it was set here, remove the ridden mail from
  `pending.manager`, `deliver`, note the entry in `briefed` when the rules rode, `noteSeen(manager, id, digest,
  former = true)` when the instructions rode, `crewNotes.entered` for the memory, save. `dropped()`: clear
  `submitting` when it was set here; the mail stays pending.
- `mailContext(fresh?)` — the same for a prompt the office hands over: the manager rules as one block when this
  conversation does not have them yet, and `entered()` records that it has. It carries nothing of the harness or of the
  memory: the frame of a hand-over does.
- `instruct(whom, text)`, `uninstruct(id)`, `instructions()` — PROTOCOL 15 Commands; "The harness" below.
- `hook(typed)`, `unhook(id)`, `hooks()` — PROTOCOL 16 Commands; "The hooks" above. `typed` is everything after the
  word `hook`, as the boss typed it. Nothing is started.
- `harness()` — the copy in force, as it is in memory. Not through `act`.
- `submanager(name, members)`, `move(members, to)`, `hand(member, work)` — through `act`; "Positions and submanagers".
  `placeFacts(sub, rest)`, not through `act`: what stands under the question before one of these, or before a hire.
- `hire({ path, name, custom, job, cwd, under })` — a service: `unlocked(hireService)`, see Copies. Custom (through
  `act`): `name` and `job` required (`usage: /crew hire --custom <name> [--under <submanager>] <job>`); root = `officePaths.member(name)`;
  `addMember({ kind: 'custom', job, … })`; write `<desk>/JOB.md`; `seated(made)`. `protect = [pluginRoot,
  <home>/.claude]` and `home = sys.home` for `addMember` in both.
- `fire(name, to?)` — PROTOCOL 20, for a submanager 21 too (`to` takes over, else the manager); the files are
  `src/host/remove.ts`'s. It only looks, and answers either `{ said }` or `go`, the work after a yes, with the question
  (`ask`). An office that only looks on, or does not hold the folder yet, answers as every action does then.
  - *Without a question.* The name is off the team and lies in the trash since an earlier try, to which he said yes: `go`
    finishes it (`gone`, below), and nothing is asked.
  - *The look* (`fireLook`), before the question and again in `go`. Refused: `no member <name>`, the member with the mark
    `dev` (`crew-dev comes with Crew · /crew pause crew-dev`), a copy that is being made, a window that is open or
    opening (from the window's own beat too), a conversation another process holds, or that nobody could say of; `to`
    for a member that is no submanager, or one that cannot take over (`fireRefusal`); and a submanager by the positions
    known last while the file cannot be read. Then
    `lossOf`, and for a submanager `handedOn`: what changes hands. A name that is off the team and has files in the
    office is a former member (`formerOf`); so is one that only `harness.json` still names, since that file could not be
    written at the time.
  - *After the yes* (`fired`), in the loop `deps.loop`. `going` holds the name from the first moment: no run of it is
    started (`heldBack`; a start that is still being prepared ends as `stopped`), no window opened, no copy made again,
    no second fire begun (`<name>: its files are being deleted already`), and new code waits (`inTheWay().busy`). The
    look again; its run ended (`endedRun`: `stop`, then a cycle, every 100 ms and 15 s at most (`END_LOOKS`), until the
    run is settled and its last mail taken in; then `sweep`); what is lost compared with what he was told
    (`lostMore`). Under the mutex: `asideMember`, then off the team (`offTheTeam`, below). Outside it: `gone`. A
    refused move leaves everything as it was. When a newer load of the code took the office over between the two
    (`outdated`), the folder goes back: the member is on that office's team.
  - *`gone(trash, who)`*, for every member that is off the team, now or at a later start: his instructions and hooks for
    it (`outOfHarness`, under the mutex), then `finishMember`. Where `harness.json` still names it afterwards, because an
    editor held the file or it could not be read, the file is among what is left, and `/crew fire <name>` tries again.
  - *The trash at the office's start* (`finishWaiting`): `trashDue` is set in the cycle that takes the folder when
    `.crew/gone` holds something. Until every member of the team has its folder back (`givenBack`, then `allHome`) nobody
    is started and the copies are not looked at. Then the rest is finished with `gone`, but for a name in `going`, and
    what is still in use is said in a line. A trash without a note that can be one goes as it is.
- `offTheTeam` — in this order, each step for the case that the session ends behind it. For a submanager
  `modules.leaves` ("Positions and submanagers"). `removeMember` and `saveCrew`,
  the roster first and alone: cut off before it, nobody was told anything and the folder goes back; cut off behind it,
  the next start finds a seat that is gone and tells whoever waits for it (`reconcile`). When the disk refuses that
  write, the member stays on the team in memory too. Then the notices, from the open items addressed to the member
  (`letGo`): one `notice` to every seat with an open ask (`<name> was let go; decide without it.`; never to `office`)
  and, when it has open orders other than `onboard`, one urgent `notice` to each that gave some (`<name> was let go. Its
  open orders: <work> #<id>, ….`; of a submanager only the parts nobody took over). Then the books: `pending[name]`,
  `inflight[name]`, its entry in `compacting` and its compact mark go — not `outgoing[name]`: what it had already sent
  was taken in when its run was settled —; `ledger.dropSeat`; out of `onboardPending`; `directory += 1`; `forgetSeat`;
  save. The marks of its core and an open sync leave the books with it (`coreMarks`, `coreSync`, `confirmMissAt`,
  `seeded`), and so do what was refused to it and `notesSeen`;
  the copy in `.crew/sync.json` goes at the next look.
- `bring(name, file)` — `unlocked`; see Copies.
- `set(name, words)` — `parseSet` → `setMember` → save → `syncScripts(name)` (a window starts with the flags of the
  runs). Answers `<name>: <model>·<effort> from its next wake`, `<name>: compact at 40%` when only `compactat` was
  set, both joined with ` · ` when both were. The three words from before the catalog (`push=`, `mcp=`, `user=`) are
  answered as `allow` and `deny` answer, with the command they are called by now behind it. A `compactAt` at or below
  the seat's current percentage calls
  `askCompact` once (its answer is not shown). `set manager compactat=…` goes to `setCompactAt` and answers
  `manager: compact at 60%` / `manager: compact at default`; `set manager ask=on|off` goes to `setAsk` and answers
  `manager: ask on` / `manager: ask off · <STILL_ASK>`; both in one line are joined with ` · `. Any other setting for
  the manager's seat sets nothing and says what it takes, and `ask` for a member answers whose it is.
  `set(name, ['base=<branch>'])` (also `base <branch>` and `--base=<branch>`; `baseWords`) does not go this way: it
  is `unlocked(() => rebase(name, base))`, in three steps. Under the mutex: `manager` → `manager has no copy`; an
  unknown name → `No member named <name>.`; no copy → `<name> has no copy`; `baseRefusal(base)`. Outside the
  mutex: `followsOf(sys, source, base)`, one process; no answer → `noAnswer`; `missing` → `git remote`, then one
  `git for-each-ref --format=%(refname)` for `refs/remotes/<remote>/<base>` of every remote, and `noBranch` with
  the first remote by name that has it. Under the mutex again: where the books name no `launchBase` and the seat
  has made a request, the base it had until now is written there first, so that the change is seen; `setBase`,
  `save()`; the base's row of `sync.bases` is made with what git just said, or `retargeted`; `saveSync()` is
  started. Then, where the base is another one than before, `syncState` is `ok`, `sync.fetch` is true and the
  base follows a branch of a remote: `startRound(team, 'regular', sys.now(), [that base])`, not awaited. That is
  the fetch of one base and no round: 60 s, `roundAt` is not moved, a base in `stoppedAt` is left out, and a
  fetch of that base that is under way is shared (`fetchOne`). With fetching off, or with a file that cannot be
  read, no fetch is started. The answer is `baseAnswer`: `anew` when the base is another one than `launchBase`,
  the member is started and its stats are neither `fresh` nor `cleared`; the price is `nextPromptUsd(stats,
  cold)`. A base named with another setting answers `BASE_ALONE` before anything is read. For the member's core
  (step 4b), in the same step under the mutex and only where the base is another one than before: an open sync
  goes with nothing marked, and where the member had a base before, its marks become `noMarks({ branch: <the
  branch its folder stands on now>, base: <the old base> })`, with `hired` kept for a member whose onboarding is
  not reported. A first base keeps the marks.
- `allow(words)`, `deny(words)` — "What a member may do". Not by `act` alone: the names are looked up first, outside the
  mutex. The answer is one line for each member that changed or was named.
- `allowFacts(words)` — the same up to the change, which is not made: the lines under the question of the manager's
  tool, or the error the command would answer.
- `permissions(name)`, `catalog(word)` — only read. While `crew.manager.ask` is false the first line of `permissions('')`
  is `manager · ask off · <STILL_ASK>`, and `permissions('manager')` ends with the same words. `gear()` — what the boss has, for the pane's lists.
- `coreSync(name, words)` — `coreCommand` (cycle step 4b). An empty name, more than one word, or a word other than
  none, `later`, `done`, `off` (case and blanks aside) → `SYNC_USAGE`, without the mutex. An unknown name → `no
  member <name>`. `off`, through `act`: `offAnswer(name, record)`; where it says so the record and
  `confirmMissAt[name]` go, save. No word (`how` = `now`) and `later` (`mail`), through `act`: the clock is read,
  `coreCaseOf(team, member)` (`coreCase` with the price the seat's row shows, and with a run that ended and is
  not settled yet counted as work), `coreRefusal(c, how)`; else `coreSync = orderedSync(how, now)`, save,
  `orderedAnswer(c, how)`. The `kick()` of `act` is what starts the run of a sync for now: the plan of the next
  cycle finds the seat runnable (`coreNow`). `done` is `unlocked(() => coreDone(name))`, in three steps. Under
  the mutex: `doneRefusal(c)`; a record that `ended` goes (saved at once); the folder, the target's commit and
  name, `synced` and the base are noted. Outside it, through `cores.ask` in the copy: `merge-base --is-ancestor
  <target's commit> HEAD` (no answer → `noAnswerLine`; not yes → `lacksAnswer`), and, where there is a `synced`
  that is another commit, whether the target's commit holds it (only no answer stops: yes moves the mark
  forward, no says the target was rewritten and moves it too). Under the mutex again: only while the base and
  `synced` are the ones git was asked for (else `noAnswerLine`), and not while a record is `sent`;
  `moveSynced(coreMarks, commit)`, the record goes, save, `doneAnswer`. A typed `done` asks git when it is typed,
  also within the minute after a question that failed.
- `fetch(word)` — `fetchNow`. A word other than `''`, `on`, `off` → `FETCH_USAGE`, without the mutex. Else `act`:
  `loadSync()` while the file is unread. `''`: `firstRound = true`, `startRound(team, 'asked', now)`, and the
  answer `fetchingText(n)` at once, where `n` counts the repositories with a base that follows a remote or of
  which that is not known yet. `on` / `off`: `syncState = 'ok'` (he names the switch himself, so a file that
  could not be read is written anew), `sync.fetch`, `await saveSync()`, `FETCH_ON` / `FETCH_OFF`. `on` where
  fetching was off or `syncState` was not `ok` before: `firstRound = true` and `startRound(team, 'regular',
  sys.now())`, not awaited, so the first fetch is not up to 10 minutes away (the start's round that only asked
  what each base follows moved `roundAt` too); the next round follows 10 minutes after this one ended. `on`
  while fetching is on starts nothing.
- `pause(name|all, on)` — `setMember({ paused: on })` for the seat or for every member → `<name>: paused` / `resumed`.
  A resume of one seat that is at its limit answers `limitRefusal`.
- `run(name)` — `unlocked`: a member at its limit is answered `limitRefusal` before anything is made (a copy made
  for a seat that is not started would cost minutes of git and leave its hold and the files not brought unsaid).
  Then `recopy(name)` (Copies; a refusal is the answer). Then under `act`: at its limit →
  `limitRefusal`; else clear `hold`, `attempts`, `lastError`, `retryAt`, the count of fresh/resume moves and `paused`;
  the keys `hold:<name>` and `fail:<name>` leave `told`; a window that was asked for and never came is no longer
  waited for → `<name>: running` (mail waits for it, or a sync of its core that is ordered for now can go:
  `coreNow`) or `<name>: nothing waiting`, with the tail of `recopy`.
- `compact(name)` — `askCompact`: the answers of PROTOCOL 6 "Compact now"; it sets `runtime.compactAsked[name]`, or
  marks a compaction of the seat that already runs as asked for.
- `clear(name)` — `unlocked`: one `liveSessions` outside the mutex; under `act` the refusals of PROTOCOL 6 "Clear"
  (the window's beat is read again at that moment), then the lines the window left above the cursor are booked
  (`readWindow`, `takeWindow` with no `closed`: found by a later look, a line of the conversation the seat has left
  would be followed back to), then `reseat(team, member, uuid())` → `<name>: cleared`.
- `open(name)` — see Windows.
- `halt(name)` — `paused = true`, stop its child with reason `stopped`, forget its compact mark, save, `sweep` its
  session id → `<name>: stopped and paused`, or `<name>: paused; its window stays open`.
- `budget(scope, extra)` — `extra` is a whole number above 0. `scope` is a work id or `today` (= `day:<today>`):
  `raiseBudget` (a work's `extraBudget`; for a day scope the crew's `dayExtra`), `ledger.unpause(scope)`, the key
  `pause:<scope>` leaves `told`, save. The count of what was sent stays as it is. Answers `<scope>: budget <n>`.
- `limit(who, word)` — see Limits.
- `close(work, sure?)` — as the tool's `close`; `sure`: the boss was asked (`closeAsk(work)`: the question, undefined
  where nobody works on it) and it closes at once. Either way, `sweep` the members that have no run in progress and no
  open order left (Leftovers).
- `guardCtx(cwd)` — `{ role: 'manager', seat: 'manager', cwd, office, home: sys.home, pluginRoot, roots: for every
  service its member folder (`officePaths.member(name)`) when it works in a copy, else its root, sources: every
  member's `source` and `tree`, sealed: the three launcher names and the three of the rescue script, `manager/.mcp.json`, and `CLAUDE.md`,
  `CLAUDE.local.md` and `.claude` at the office, `manager` and `members`, readRepos: crew.manager.readRepos,
  mailTurn: managerBusy && turnOrigin === 'office', sessionNames: every member's <product>-<name> }`.
- `view()` — `buildView(input(), office, script, harness, memory)`, `memory` = the rows of the last look at the notes
  with the line about unreadable positions (`memoryWith`); before `crew.json` is read, an empty view (with
  `models: []`, `rights: []`, `instructions: []`, `hooks: []`, `books: []` and `latest: []`) whose `halted` says why
  (`starting` at first). `script` is the path of a member's window script with `{name}` where the member's name goes
  (`<office>/.crew/open/{name}.command`), empty until the kind of machine is known. While the office only watches
  (`halted` is `OFFICE_ELSEWHERE`), `buildView` draws as working whoever the books name (`inflight`, `compacting`).
- `input()` — `{ now, crew, host, runtime }` as they stand (an empty crew before the file is read).

Every answer is one short line: these are shown to the boss as-is. A boss action that the manager's tool `command`
ran gives the same line to the manager's model as the tool's result (PROTOCOL 10 Commands through the manager);
nothing here tells the two apart.
