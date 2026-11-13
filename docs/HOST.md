# The office (`src/host/host.ts`) — builder notes

How the office is put together. Behaviour is `docs/PROTOCOL.md` (5, 6 and 12 to 14); the API is `docs/MODULES.md`
("Roles"). This file adds the parts a builder would otherwise have to invent. Where this file and PROTOCOL disagree,
PROTOCOL wins — and say so.

Three words used throughout. The **books** are `host.json` (queues, open items, each seat's figures, the month's
spend) and `crew.json` (the roster). A **window** is a member's own session that the boss opened in a terminal to
talk to it himself. A **copy** is a member's git worktree of the boss's repo, under `<office>/members/<name>/repo`.

## One mutex

Everything that reads-then-writes office state (`crew`, `host`, `runtime`) runs under one promise-chain mutex
(`serial(fn)`): the cycle, every tool handler (`send`, `card`, `work`, `spend`), every boss action (`hire`, `set`,
`limit`, `compact`, `clear`, `open`, …), the part of `turnStart` that follows a new session id, the booking of a
reading of the manager's session, the result of a hand-over to the manager, the `entered()` of `bossContext`.

Outside it, on purpose:
- `turnStart` and `turnEnd` set their flags at once (the guard reads them); `bossContext()` reads the manager's queue
  and marks what rides as `submitting`; `view()`, `input()`, `status()` and `guardCtx()` only read.
- A member run: `launch` reads the state as it stands to build the frame, and when the run ends it pushes a
  settlement onto a queue and calls `kick()`; the next cycle applies it.
- **Everything that can wait.** The office's heartbeat is written inside a cycle, and a second terminal takes an
  office whose beat is 45 s old, so nothing slow may hold the mutex: the engine's answer to a reading of the
  manager's session (`inTime`, ten seconds at most); every git command of a hire, a bring and `/crew run` (a checkout
  takes minutes); the look at the copies after an office's start (`checkCopies`); the start of a terminal for a
  window (`startTerminal`); the liveness check that `clear` makes (`claude agents`). Each of these does its slow part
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
`settled()`: resolves when no cycle is running or queued, no settlement waits, nothing is being handed to the manager
and no run is in progress.

Timer: unless `deps.autoTick === false` (tests), a loop of `await sys.sleep(nextLook())` then `kick()`. `nextLook()` is
2 s while anything moves — a run in progress, a hand-over under way, mail in `outgoing`, or a seat that could be
started (`schedule.startable`) — else 5 s, and 15 s once nothing has moved for two minutes. While any window is open
or opening (`runtime.windows` is not empty) it never slows below 5 s: a beat goes stale in 90 s, and what the boss
does in a window is booked while he does it. A wait the engine cancels (a hot reload) ends the loop.

`stop()`: ends the loop and every child (reason `stopped`). An office that holds the folder then takes its beat away
(`unbeat`, so the next office need not wait for it to go stale) and ends what its members' runs left running (`sweep`
of every member's session id, see Leftovers). An office that only watched does neither: the runs are the other
office's, and they carry the same marks.

Telling the boss, three ways:
- `tell(key, line)` shows a line once per `key` (toast, notification, transcript; the keys are kept in `host.told` and
  taken away by `untell` when the reason is gone). Keys: `pause:<scope>`, `fail:<seat>`, `hold:<seat>`,
  `elsewhere:<seat>`, `stuck:<id>`, `kept:<name>`, `limit:<seat>`, `nocost:<seat>`, `window:<seat>`, `live`,
  `handover`, `loop`.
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
3. **host.json.** While the office does not hold the books (`hostLoaded` is false: at start, and in every cycle of an
   office that only watches): `loadHost`. `broken` → halted as above, stop here. `none` → `newHost()`. `hostRead` is
   set: from here on `host` is at least what the file said, which is what a watching office judges the manager's
   limit by.
4. **Heartbeat.** `beat(sys, office, nonce, now)`; `other` → end every child (`stopped`), forget the settlements, the
   spend lines that wait for the log (`unlogged`: they go with the books this office gives up), the `running` marks
   of runs that have no child (they are the other office's to settle: it finds them in `inflight`) and the windows it
   knew (`runtime.windows = {}`); `hostLoaded = false`, `runtime.halted = OFFICE_ELSEWHERE` ("the office is running
   in another terminal"), stop here. (`beat` writes this office's own beat at most every 10 s; another office's beat
   counts for 45 s.) Otherwise, when `hostLoaded` was false, the office takes the folder: `hostLoaded = true`,
   `retryAt` and `compactAsked` are emptied, every `host.inflight` entry is a failed run (`failed(seat, "the office
   stopped during its run", ids)`, see Settlement) and `inflight` is emptied, `host.compacting` is emptied (a
   compaction that was cut off failed nothing and is not tried again), `windowSeen` is emptied, the scripts are due
   (`scriptsDue`), and the copies are due for a look (`copiesDue`, when any member works in a copy); with
   `deps.briefed` the current session id is added to `host.briefed`. The host counts as changed, so the first cycle
   that runs to its end saves. A takeover thus starts from the files as they are, like a start.
5. **The month's turn-over** (`turnMonth(now)`). The spend record `host.spend` belongs to one calendar month of the
   machine's own clock and zone (`localMonth(now, zone(now))`; `deps.offsetMin` lets a test name the zone). When the
   month differs from the record's, the record of the month that is entered is summed from that month's log
   (`readSpend` → `monthTotals`), together with the lines of that month still on the `unlogged` list. A log file that
   is there and cannot be read keeps the record as it is and is told once (`trouble`); the next cycle tries again. It
   runs before any run is settled and before anything is judged, and also before every booking made outside a cycle
   (`bookReading`, `limit`). Never throws.
6. **Reconcile**, only in a cycle that read `crew.json`: the books against the roster it holds. While the office runs
   nobody goes missing (`keep`), so this is for the office's start — the file was changed while no office ran — and
   for a work item the boss marked closed in the file. The run of a seat that is not on the roster is stopped
   (`stopped`). For every seat that an open item names and that is neither a member nor `manager` or `office`:
   `letGo` writes the notices fire writes (to each seat with an open ask to it; an urgent one to the manager that
   names its open orders), then its queue is dropped and `ledger.dropSeat`. Every work of an open item that is no
   longer open (`onboard` aside) → `ledger.dropWork` and that work's mail out of `pending` and `outgoing`.
   `onboardPending` keeps only members; a seat that left → `host.directory += 1`. One log line names what was closed.
7. **Executable.** Once, and again after `crew.json` was read: `resolveClaude(sys, crew)`. Then
   `runtime.halted = "claude not found — set claudePath in crew.json"` when there is none, else no halt (this is what
   clears the halt of step 4). Halted here, ingest still runs and nothing is planned.
8. **Scripts and the launcher.** When `scriptsDue` is set (the office took the folder, `crew.json` was read again, the
   manager's conversation id changed) or the layout of the manager's terminal became known or changed
   (`deps.fullscreen()` against the layout the scripts were last written for), and `claude` is resolved:
   `syncScripts()` writes every member's window script whose text differs (`windowArgv` → `scriptText` →
   `writeScript`, plus `window.json` for a fullscreen layout), then `launcher(team)` does the same for the office's
   launcher (`syncLauncher`; only an office whose `manager` folder is on disk has one). The kind of machine is asked
   here at the first need (`platformOf`: one `uname -sr` unless the home folder has a Windows shape) and kept. A
   script that cannot be written is logged and passed; nothing here throws.
9. **Settlements** of runs that ended (below), one at a time; each leaves the list only once it was applied, so one
   that throws does not take the others with it.
10. **The windows look** (`windowsLook`). One store read per member and one folder listing; no process. First the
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
12. **Ingest** every owner (the members, `manager`, `office`) with `scanOutbox(…, cursor = host.ledger.seq[owner] ?? 0,
    host.sizes)`; the sizes it answers go to `host.sizes`. Per envelope (`take`): `admissible` → reason → log it and
    only advance `seq[owner]`; else `fold`, then
    - append a `MailLine` to `host.mail` (keep 40);
    - a `done` report that closed its order (the id is now in `ledger.doneOrders`) → `seats[from].doneOrder = <order id>`;
    - `order` → write `officePaths.order(work, to, id)`, and with attachments record what the frame will hold of them
      (`host.sizes["att:<id>"]` = their text length after the cut, which `batchFor` counts); `report` → write
      `officePaths.report(work, from, id)`. These writes are best effort: a failure is told (`trouble`) and the
      envelope is queued all the same;
    - a scope that just became paused → tell the boss once (`told` key `pause:<scope>`):
      `<work|today>: message budget used up (<budget>) — /crew budget <work|today> +20`;
    - route: a `report` on `onboard` → remove `from` from `onboardPending` (one that is not `done` is also a transcript
      line, `<seat>: onboarding <status> — <first line>`), not routed. A `ride` notice of the office's own → the older
      note about the same member that still waits in `pending.manager` (and is not being handed over) is taken out.
      Then `outgoing[owner]` when the owner is a member with a run in progress, is `manager` while
      `runtime.managerBusy`, or still has mail in `outgoing` (a run's last sends are often taken in by the cycle that
      settles it: they go behind its earlier mail), else `pending[to]`.
13. **Cards.** List `cards/`; a `.json` whose size plus mtime differs from `host.sizes["card:<file>"]` (no entry =
    changed, so a card the office has never seen counts) → record it there and `host.directory += 1`.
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
17. **Plan and apply** (`apply`: `plan(input)`; skipped while halted):
    - `drop` → remove those ids from `pending[seat]`.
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
      `manager`, every member's card at hand, no directory), `deps.submit(frame)`; when that settles, under the mutex:
      clear `submitting`; resolved → remove the batch from `pending.manager`, `ledger.deliver(…, 'manager', now)`,
      save, `kick()`; rejected → log, count it (`handFails`) and set `handAt = now + retryDelay(handFails)`; at the
      third in a row tell the boss (`handover`). The mail stays pending.
    - `run` / `compact` → skipped when the seat is already running. Held back (`heldBack`) while the seat's copy has
      not been looked at since the office's start (`copiesDue`) or git is making it (`making`), and while a cold start
      holds it (`cold`, below). Else set `runtime.running[seat]` = `{ startedAt: now, activity: 'starting', compact,
      batch: ids, asked? }` now (before any await); a run records `host.inflight[seat]` = batch ids, a compaction adds
      the seat to `host.compacting`; remember them as launches.
    - **Save** (`save()`): `saveCrew` when the crew changed (its stamp for step 2 is taken again), `saveHost` when
      anything else changed, and then — only then — `logSpend()` appends the spend lines that wait (below, "The
      books").
    When `apply` throws, the seats this cycle marked as running are unmarked and taken out of `inflight` and
    `compacting` again, and a compaction the boss asked for gets its mark back: nothing was started, and without this
    they would read "working" for good.
18. **Launch** the remembered runs (not awaited).
19. **The copies check**, once per office that took the folder: when `copiesDue` and not yet asked, `checkCopies()` is
    started and not awaited (below, "Copies").

`cold(team)`: no member's `lastRunAt` lies within `WARM_MS` (55 min), and no mail run in progress has begun to be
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
| Queues, open items, seat figures, the month's spend, cursors, what the boss was told | `host.json`, `host.bak.json`, then `ledger.json` | In `save()` at the end of `apply` (every cycle that changed anything), and at the end of every action, booking and hand-over that changed something. Always before a child is spawned |
| Spend lines | `.crew/spend/<YYYY-MM>.jsonl` | In `save()`, right after the books. A line that cannot be written stays on the `unlogged` list (the newest 1000) and is tried again after every save |
| Order and report texts | `work/<W>/orders/…`, `work/<W>/reports/…` | At ingest, once, best effort |
| The office's own mail | `.crew/outbox/office/…` | When a `write` step, a notice or a window note is made; the cycle that follows takes it in |
| Window scripts, `window.json`, the launcher | `.crew/open/…`, `<office>/open-<product>.*` | Cycle step 8, and at hire, `set`, `clear`, and before `open` starts one; only when the text differs |
| The heartbeat | store `office:<office>` | In a cycle, at most every 10 s |
| Seat rows | store `seat:<id>` | At hire, clear, a followed `/clear`, fire, and when the manager's id changed |

New fields of `host.json` (each is read field by field in `hostOf`, `src/io/office.ts`; a field that is written and
not read there is gone at the next load): `spend` (`{ month, seats }`), `windows` (seat → the highest `n` of its
window lines that is booked), `compacting` (seats a compaction runs for), and in a seat's stats `contextWindow`,
`sessionUsd`, `sessionId` (the manager's seat only: which conversation `sessionUsd` is of), `cut`, `cleared`. Gone:
`bossLog`, `lastAnswer`, and every open item, queued envelope and mail line of the kinds `say` and `answer` (dropped
at the load). Memory only (`Runtime`, lost at a restart): `windows`, `opening`, `compactAsked`.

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
  `nocost:manager`; one with a cost takes the key away. It saves, then `ui.changed()`.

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
  live check again (liveSessions): failed, or the member's id is listed → settle as "elsewhere" (nothing delivered, no
      attempt counted, runtime.elsewhere gets the seat)
  fresh = !member.started || seats[seat].fresh
  a mail run:
    lost  = (member.started && seats[seat].fresh) || seats[seat].cleared
            → FrameCtx.lost.orders = openOrders(seat): the member's open orders (onboard aside) as envelopes — text
              read back from officePaths.order(work, seat, id), attach and with from the manager's outbox line of that
              day — and behind them the asks it had read and not answered, each as its asker's outbox line has it
    cut   = seats[seat].cut === 'limit' and the batch holds an id of seats[seat].lastBatch → FrameCtx.cut
    directory = lost, or seats[seat].directorySeen !== host.directory (never for a batch that is only the onboarding order)
    cards = loadCards(every member when the directory goes along, else the members named in any `with`)
    files = every `attach` of the batch and of the lost orders, read through `attachment`
    input = stdinLine(renderBatch(batch, ctx))
  a compaction run: input = stdinLine(COMPACT_PROMPT), no batch
  { argv, env } = launchArgv({ claude, crew, member, pluginRoot, office, fresh })
  another office took the folder meanwhile (`hostLoaded` is false) → failed end "stopped": the run is that office's
  sys.log("run <seat> " + argv.join(" "))            ← the end-to-end test reads this line from the debug log
  handle = startRun(sys, { argv, env, cwd: member.root, input, pluginName: 'crew',
                           onActivity: line → runtime.running[seat].activity = line; ui.changed(),
                           onToolResult: () → kick() one second later (one such wait at a time),
                           onAnswer: () → answered.add(seat); kick() })
  end = await handle.done   → push { seat, batch, end, compact, directory, elsewhere, asked } to settlements; kick()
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

The live check before the spawn said no (`elsewhere`): add the seat to `runtime.elsewhere` and count the check as made
now; a compaction the boss asked for is said as `<seat>: not compacted: open elsewhere`. Nothing else.

Then the spend, once (`book`, above), and `stats.contextWindow` = the end's window when it names one. For a mail run:
`costless` (above).

Compaction: it has no batch, so its seat alone is charged. Success → `contextTokens = min(compacted.pre,
compacted.post + baseline)` (without the `min` when `pre` is 0), else, when the end names no `compacted`, the end's
`contextTokens` when it is above 0. The engine's `post_tokens` is of the kept messages alone, without the system
prompt and the tools (measured: 1,568 to 6,821 counted where the next request weighed 11,982 to 21,592), so the
baseline, what the conversation weighed at its first request, is added; a seat whose baseline is 0 (cleared, or
compacted, and not run since) keeps the engine's count. Then `baseline = 0`, so the next run's first request sets it
(the engine's own count of what it kept leaves out what it puts back afterwards). The test doubles follow:
`tests/helpers/world.ts` settles a compaction the same way, and a conversation of `tests/helpers/sim.ts` weighs the
kept count plus its head after one. Failure → log only. Never touches `attempts`. One the boss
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
  the directory value the frame was written from, when it held the directory; `member.started = true` (crew changed);
  `end.denials` not empty → `ui.line("<seat>: denied — " + denials)`; the keys `hold:<seat>` and `fail:<seat>` leave
  `told`.
A run's final text is read for nothing else: nobody is shown it.

Failure of a mail run, nothing is delivered:
- `ledger.handed(batch, seat, readAt)` first, whatever the failure.
- `stopped` (the boss's halt, a fire, a seat cut from `crew.json`, another office) → nothing more.
- `failureMove(end)` is `fresh` or `resume`, and it is at most the third such move in a row for the seat (counted in
  memory; a success or the boss's `run` sets the count back): `fresh` → `seats[seat].fresh = true`, and a compaction
  the boss had asked for is given up (`<seat>: not compacted: <error>`: there is nothing left to compact); `resume` →
  `seats[seat].fresh = false` and `member.started = true` (the conversation is there, also for a seat that was marked
  for a new start). No attempt is counted and no wait is set, so the plan of this same cycle runs it again.
- `hold` → `seats[seat].hold` = the error as one line (at most 200 chars); tell the boss (`hold:<seat>`):
  `<seat> cannot run: <error>`; write one urgent `notice` to the manager:
  `<seat> cannot run: <error>. Waiting on it: <open items addressed to it>.`; ask for one more cycle.
- anything else (`retry`, or a fourth `fresh`/`resume` in a row) → `failed(seat, error, batch ids)`: `attempts += 1`,
  `lastError`, `lastBatch` = the ids (the scheduler marks a batch "sent again" only when it holds one of them),
  `retryAt[seat] = now + retryDelay(attempts, policy)`; at 3 tell the boss (`fail:<seat>`):
  `<seat> failed 3 times: <error>`; at `MAX_ATTEMPTS` (6) the seat goes into hold (`seats[seat].hold` = the error,
  tell `hold:<seat>`: `<seat> cannot run: <error>`) until the boss presses run.
The cycle that settles a run then flushes `outgoing[seat]` (step 14).

At office start every `host.inflight` entry goes through `failed` (move `retry`). It is not `handed`.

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
  (when above 0) and `member.started = true`; one of another conversation (a `/clear` typed there that the office has
  not followed yet, or the conversation before one) is booked without its total and sets no figure. `closed` is the
  beat of a window that is not open now, handed over by the windows look alone: when the last line taken is of a
  conversation that is not the member's and `closed.sessionId` names that same conversation, `follow` gives the seat
  that conversation, and when it did (no run to settle, not another seat's id) the seat takes that line's `context`,
  `window` and `total` (as `sessionUsd`) and `member.started = true`. Lines with `changed` make one note:
  `appendOutbox(office, 'office', 'o',
  { to: 'manager', kind: 'notice', ride: true, text: noteText(name, turns, last line) })`, where `turns` counts the
  changed turns just taken plus those of the note it replaces (`noteOf` reads both from the waiting note's own text);
  the replaced note is taken out of `pending.manager` unless it is being handed over. The note is written before the
  books are saved: an office that dies in between writes it again at its next start with every turn since, and `take`
  keeps one per seat.
- `reseat(team, member, sessionId, typed)` is what `clear` and `follow` share: the roster gets the new id and
  `started: false`; `registerSeat` for the new id; the seat's figures become those of an empty conversation
  (`contextTokens`, `baseline`, `directorySeen` = 0; `sessionUsd` = 0, or absent when `typed`: a turn may already have
  ended in a conversation started in the window); `fresh = false`, `cleared = true`; `attempts`, `lastError`, `hold`,
  `doneOrder`, `compactedFor`, `retryAt`, `compactAsked` and the flips go, and the keys `hold:` and `fail:`; save;
  only then `forgetSeat` of the old id (an office that starts from a file that still names the old id finds its row);
  `syncScripts(name)`; `sweep` of the old id.

## Copies

Git is asked through `src/io/git.ts`, always outside the mutex.

- `hireService`: resolve the typed path (`sys.real`), `locate` it; under `act`, try `addMember` once with no branch
  to see whether the roster would take it, and put the name into `making` (a second try for that name answers
  `<name> is being hired`); outside: `uncommitted`, `branchOf`, `makeCopy`, `lacking`; under `act` again, `addMember`
  with the branch and `seated(made, lacksText(…))`; when that refuses, `dropCopy`. `making` is cleared in a `finally`.
- `seated(made, tail)` is the books of any hire, under the mutex: the roster, `registerSeat`, a zero `SeatStats` with
  `sessionUsd: 0`, `onboardPending += name`, `directory += 1`, `hiredSinceSync = true`, the onboarding `order`
  (`onboardText`), save, `syncScripts(name)`. Answers `hired <name> · <model>·<effort><tail>`.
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

## Leftovers (`src/io/procs.ts`)

`launchArgv` puts `CREW_RUN=<session id>` in every run's environment; whatever the run starts inherits it.
`sweep(sessionIds)` = `endLeftovers`: one `ps axeww -o pid=,command=`, every line that holds ` CREW_RUN=<id>` followed
by a space or the line's end is a process of that seat, and those pids get one `kill` (never pid 0 or 1). It never
rejects and is never awaited by its caller. Called with: every member's id at `stop()` (an office that holds the
folder); the seat's id at `halt` and `fire`; the old id at `clear` and at a followed `/clear`; and at `close` of a
work item the ids of the members that have no run in progress and no open order left (`onboard` aside) — a run in
progress carries the mark too, so its seat is left out. Where `ps` cannot show environments (Windows) nothing is
found. A window's script sets no mark: what a member starts in its window is not found.

## Tools and actions (each through `act` unless it says otherwise: under the mutex, then `kick()`)

- `send(input)` — `validate(draftOf('manager', input), { from: 'manager', crew, ledger, recent:
  readOutbox(manager, [yesterday, today]), now, bossTurn: runtime.turnOrigin === 'boss' })` → refused:
  `NOT_SENT + reason`; else `appendOutbox(office, 'manager', 'm', ready)` → `receipt(envelope)`. An `appendOutbox`
  rejection is answered as `NOT_SENT + message`.
- `card(input)` — read only for the manager: `of` → `renderCard`, `<of> has no card yet` or `no member <of>`; nothing →
  `directoryText`.
- `work(input)` — `open`: only when `runtime.turnOrigin === 'boss'` (`Work items are opened only in a turn the boss
  started. Tell him what you would open.`); a title is needed; `openWork` (the title cut at 80 chars), save; answers
  `W-3 opened. Write PLAN.md and contracts/<provider>.md in <abs work folder>, then send kind=order to each member
  (attach the contract files; name counterparties in with).` `close`: `closeWork`, `ledger.dropWork`, drop that work's
  mail from `pending` and `outgoing`, save → `W-3 closed`. `list`, and any other action: one line per open work, or
  `No open work.`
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
- `reading(taken)` — `booked('compact', taken)`: after a compaction of the manager's conversation.
- `limitDrop()`, `left(usd)` — not through `act`; see Limits. Neither rejects.
- `bossContext(fresh?)` — not through `act`. Nothing while the office does not hold the books. `fresh` = the
  conversation has made no request yet (the wiring asks `$.session.turns()`): its system prompt carries the manager
  rules, so its id goes into `host.briefed` (the newest 50). Blocks: `managerRules(crew, office)` when the current
  session id is not in `host.briefed` (a conversation that had already talked when it became the manager's: the
  engine does not send it the section); then `frames.bossContext(riding, owed, ctx)` with riding =
  `rideAlong(pending.manager)` — reports, replies and the notes about windows; nothing while something is
  `submitting` or the manager is at its limit — and owed = the open items addressed to the manager that were
  delivered to it. No block → nothing is marked. `runtime.submitting` = the ids that ride, set before anything is
  awaited and only when something rides (a prompt nothing rides on must not clear the mark of a hand-over that is
  under way). `entered()`, under the mutex: clear `submitting` when it was set here, remove the ridden mail from
  `pending.manager`, `deliver`, add the session id to `briefed` when the rules rode, save. `dropped()`: clear
  `submitting` when it was set here; the mail stays pending.
- `mailContext(fresh?)` — the same for a prompt the office hands over: the manager rules as one block when this
  conversation does not have them yet, and `entered()` records that it has.
- `hire({ path, name, custom, job, cwd })` — a service: `unlocked(hireService)`, see Copies. Custom (through `act`):
  `name` and `job` required (`usage: /crew hire --custom <name> <job>`); root = `officePaths.member(name)`;
  `addMember({ kind: 'custom', job, … })`; write `<desk>/JOB.md`; `seated(made)`. `protect = [pluginRoot,
  <home>/.claude]` and `home = sys.home` for `addMember` in both.
- `fire(name)` — end its run (`stopped`). From the open items addressed to it (`letGo`): one `notice` to every seat
  with an open ask (`<name> was let go; decide without it.`; never to `office`) and, when it has open orders other
  than `onboard`, one urgent `notice` to the manager (`<name> was let go. Its open orders: <work> #<id>, ….`). Then
  delete `pending[name]`, `inflight[name]`, its entry in `compacting` and its compact mark — not `outgoing[name]`:
  what it had already sent leaves with the flush once the stopped run has settled —; `ledger.dropSeat`; take it out
  of `onboardPending`; `directory += 1`; `removeMember`; `forgetSeat`; save; `sweep` its session id. Nothing on disk
  is removed. Answers `<name> was let go`, for a member with a copy `<name> was let go · its copy stays: git -C
  <source> worktree remove <path>`.
- `bring(name, file)` — `unlocked`; see Copies.
- `set(name, words)` — `parseSet` → `setMember` → save → `syncScripts(name)` (a window starts with the flags of the
  runs). Answers `<name>: <model>·<effort> from its next wake`, `<name>: compact at 40%` when only `compactat` was
  set, both joined with ` · ` when both were. A `compactAt` at or below the seat's current percentage calls
  `askCompact` once (its answer is not shown). `set manager compactat=…` alone goes to `setCompactAt` and answers
  `manager: compact at 60%` / `manager: compact at default`.
- `pause(name|all, on)` — `setMember({ paused: on })` for the seat or for every member → `<name>: paused` / `resumed`.
  A resume of one seat that is at its limit answers `limitRefusal`.
- `run(name)` — `unlocked`: a member at its limit is answered `limitRefusal` before anything is made (a copy made
  for a seat that is not started would cost minutes of git and leave its hold and the files not brought unsaid).
  Then `recopy(name)` (Copies; a refusal is the answer). Then under `act`: at its limit →
  `limitRefusal`; else clear `hold`, `attempts`, `lastError`, `retryAt`, the count of fresh/resume moves and `paused`;
  the keys `hold:<name>` and `fail:<name>` leave `told`; a window that was asked for and never came is no longer
  waited for → `<name>: running` or `<name>: nothing waiting`, with the tail of `recopy`.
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
- `close(work)` — as the tool's `close`. Either way, `sweep` the members that have no run in progress and no open
  order left (Leftovers).
- `guardCtx(cwd)` — `{ role: 'manager', seat: 'manager', cwd, office, home: sys.home, pluginRoot, roots: for every
  service its member folder (`officePaths.member(name)`) when it works in a copy, else its root, sources: every
  member's `source` and `tree`, sealed: the three launcher names, `manager/.mcp.json`, and `CLAUDE.md`,
  `CLAUDE.local.md` and `.claude` at the office, `manager` and `members`, readRepos: crew.manager.readRepos,
  mailTurn: managerBusy && turnOrigin === 'office', sessionNames: every member's <product>-<name> }`.
- `view()` — `buildView(input(), office, script)`; before `crew.json` is read, an empty view whose `halted` says why
  (`starting` at first). `script` is the path of a member's window script with `{name}` where the member's name goes
  (`<office>/.crew/open/{name}.command`), empty until the kind of machine is known. While the office only watches
  (`halted` is `OFFICE_ELSEWHERE`), `buildView` draws as working whoever the books name (`inflight`, `compacting`).
- `input()` — `{ now, crew, host, runtime }` as they stand (an empty crew before the file is read).

Every answer is one short line: these are shown to the boss as-is.
