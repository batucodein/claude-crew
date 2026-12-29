// The office: the part of the mod that runs in the manager's session and routes mail, wakes members and keeps the books.
// It spends no model tokens. Behaviour: docs/PROTOCOL.md 5-6. How it is put together: docs/HOST.md.
//
// One rule holds the state together: everything that reads-then-writes `crew`, `host` or `runtime` runs under one mutex
// (`serial`). A member run is outside it; when it ends it leaves a settlement on a queue and the next cycle applies it.

import { docSection, leftText } from '../core/arrival'
import { FETCH_OFF, FETCH_ON, FETCH_USAGE, ROUND_MS, baseAnswer, baseRefusal, baseWords, behindSeats, fetchingText, noAnswer, noBranch, noCopy, onRemotesWords, parseRemotes, remoteWith, REMOTES_WORDS } from '../core/behind'
import type { Ask } from '../core/asks'
import type { BehindFacts, BehindSeat } from '../core/behind'
import { DUST, WARM_MS, atLimit, contextPercent, lastOf, leftOf, limitLine, limitNote, monthTotals, nextPromptUsd, periodOf, spendText, taskOf, turnRecord, unseenOf, wishOf } from '../core/books'
import { directoryText, renderCard } from '../core/cards'
import { isSub, readModules, subsOf } from '../core/circles'
import { HIRE_USAGE, STILL_ASK, fireRefusal } from '../core/commands'
import type { NoteBook } from '../core/commands'
import { draftOf } from '../core/draft'
import { DEV_JOB, WISH_TITLE, addBring, addDev, addMember, budgetOf, changeRights, closeWork, devOf, effective, findMember, isOpenWork, launchArgv, launchKey, limitOf, listedOff, newCrew, openWork, parseSet, raiseBudget, relPath, removeMember, rightsOf, setAsk, setBase, setCompactAt, setLimit, setMember, teamOf, windowArgv, wishName, workOf, worktreeOf } from '../core/config'
import type { Kit } from '../core/config'
import { COPY_GONE, REPO_GONE, branchPrefix, copyDoc, lacksText, sortUntracked } from '../core/copies'
import {
  HEAD_WORDS,
  SYNC_USAGE,
  againSync,
  branchOrders,
  branchWords,
  coreCase,
  coreMail,
  coreNow,
  coreRefusal,
  coreSendable,
  doneAnswer,
  doneRefusal,
  endedSync,
  holdsWords,
  lacksAnswer,
  marksKey,
  moveSynced,
  noAnswerLine,
  hiredMarks,
  noMarks,
  notDoneLine,
  objectOf,
  offAnswer,
  onboardedMarks,
  onboardedOf,
  orderBranch,
  orderedAnswer,
  orderedSync,
  pairOf,
  pairWords,
  sentSync,
  yesNoOf,
} from '../core/coresync'
import type { CoreAnswers, CoreCase, CoreLookInput, CoreMarks, CoreSync } from '../core/coresync'
import type { Tree } from '../core/copies'
import { LIMIT_CUT, NOT_SENT, bossContext as bossBlocks, compactPrompt, devClone, leftNote, managerRules, onboardText, receipt, refusedNote, renderBatch, stdinLine, syncText, wishText } from '../core/frames'
import type { FrameCtx } from '../core/frames'
import { FETCH_ASKED_MS, FETCH_MS, ahead, targetOf } from '../core/fetch'
import type { FetchEnd, Follows } from '../core/fetch'
import { ALLOW_USAGE, ASK_AGAIN, DENY_USAGE, NO_GEAR, askLines, catalogNames, catalogText, changeText, findGrants, fromTheirs, gainsOf, hiredRights, memberText, plainName, plainRow, rightsBetween, rowsLeft, stepLine, switchedTo, teamText, typedItem } from '../core/gear'
import type { AllowAsked, Gear, Named, StepFacts } from '../core/gear'
import { claudeClosed } from '../core/guard'
import type { GuardCtx } from '../core/guard'
import { INSTRUCT_USAGE, MAX_BEFORE, UNHOOK_USAGE, withoutSeat, UNINSTRUCT_USAGE, addHook, addInstruction, byName, checkHarness, dropHook, dropInstruction, droppedLine, emptied, emptyHarness, fileError, harnessDelivery, harnessForgotten, hookedLine, hooksOf, hooksText, hookTyped, instructedLine, instructionsFor, instructionsText, isBlank, noSuchSeats, ownerFile, safeText, unhookedLine, whomOf } from '../core/harness'
import type { Harness } from '../core/harness'
import { headFolders } from '../core/head'
import type { Head } from '../core/head'
import { isWish, typedOf, unknownLine } from '../core/golive'
import { hookOfToldKey, hookToldKey } from '../core/hooks'
import type { OwnLoop } from '../core/loop'
import { kitFile, laterItems, leftLine, readKit, withSaid } from '../core/kit'
import type { KitFile, Left } from '../core/kit'
import { admissible, deliver, dropSeat, dropWork, fold, handed, openTo, remind, scopeOf, statsOf, unpause } from '../core/ledger'
import { isLiveFolder, rescueFile } from '../core/live'
import { basename, dirname, expandHome, isUnder, join, key, resolve } from '../core/paths'
import { EVERY, PERMISSION_IDS, differs, hostOf, isPermission, itemWord, needLabel, permissionOf, reachesRemote, readGrants, rightsText, serverKey } from '../core/permissions'
import type { Grant, Item, RemoteHost, Rights } from '../core/permissions'
import { validate } from '../core/policy'
import { isCommit } from '../core/refs'
import { foldRefused, hasNeed } from '../core/refused'
import { endText, fireAsk, firedText, handedOn, lostMore, noEnd } from '../core/remove'
import type { Ended, HandedOn, Loss } from '../core/remove'
import type { RefusedLine } from '../core/refused'
import { plan, retryDelay, rideAlong, startable } from '../core/schedule'
import { failureMove } from '../core/stream'
import { isKeep } from '../core/notes'
import { emptySync, marksOut, syncText as syncFileText } from '../core/sync'
import type { SyncFile, SyncSeat } from '../core/sync'
import { clip, dayBefore, firstLine, hash16, localMonth, oneLine, usd, utcDay, uuid } from '../core/text'
import { MANAGER, OFFICE, ONBOARD, PLUGIN } from '../core/types'
import type { CrewFile, Draft, Envelope, GearRow, HostFile, Member, Modules, OpenBook, OpenItem, PlanInput, Platform, Reading, Runtime, RefusedRow, RightsRow, SeatRecord, SeatStats, SpendKind, SpendLine, Sys, TypedPrompt, View, WindowBeat, WindowLine } from '../core/types'
import { OFFICE_ELSEWHERE, buildView, rightsRow, statusText } from '../core/view'
import { isOpen, launcherFile, noteOf, noteText, scriptFile, scriptText, TERMINAL_MS, terminalArgv, terminalStarted } from '../core/window'
import { baseRow, hisBranchOf, lookOn, storedFacts } from '../io/behind'
import { liveSessions, resolveClaude } from '../io/claude'
import { deliveredAt } from '../io/code'
import { coreSys, coresOf } from '../io/coresync'
import { fetchBase, followsOf } from '../io/fetch'
import { readGear } from '../io/gear'
import type { SessionGear } from '../io/gear'
import { branchOf, copyFile, copyListed, dropCopy, headsOf, isTracked, lacking, locate, makeCopy, relink, remoteOf, spelled, stateOf, treesOf, uncommitted, untrackedIn } from '../io/git'
import { dropKit, layKit } from '../io/kit'
import { askModels } from '../io/models'
import type { Laid } from '../io/kit'
import { endLeftovers } from '../io/procs'
import { appendOutbox, appendSpend, beat, forgetSeat, harnessStamp as copyStamp, held, keepCrew, keepModules, loadCards, loadCrew, loadHarness, loadHost, newHost, officePaths, readHarnessFile, readHookLines, readOutbox, readServiceDoc, readSpend, registerSeat, registerTeam, replaced, saveCrew, saveHarness, saveHarnessFile, saveHost, saveModules, scanOutbox, serviceDocPath, unbeat } from '../io/office'
import type { Load } from '../io/office'
import { localOffset } from '../io/sys'
import { claudePlaces, realOf } from '../io/real'
import { countsOf, readSync, refsOf, writeSync } from '../io/refs'
import type { Seen } from '../io/refs'
import { readRefused } from '../io/refused'
import { moveBack, removeTree } from '../io/remove'
import { platformOf, pluginFlag, readBeat, readWindow, syncLauncher, writeScript } from '../io/window'
import { createChanger } from './change'
import type { ChangeDeps, Facts, Look } from './change'
import { createModules } from './modules'
import { createNotes } from './notes'
import type { NoteDrop, NoteTurn, Noted } from './notes'
import { asideMember, dropFormerNotes, finishMember, formerOf, lossOf, waiting, whoOf } from './remove'
import type { Who } from './remove'
import { startRun } from './runner'
import type { RunEnd, RunHandle } from './runner'

export type HostDeps = {
  sys: Sys
  office: string
  pluginRoot: string
  /** One random id per process (the wiring keeps it in the session's state): the same across a hot reload, different in another terminal. */
  nonce: string
  /**
   * Which load of the mod's code this office belongs to (`newLoad`, made once each time the code is loaded). After a
   * hot reload the office of the new code has the same nonce and another load: the office of the old code, should it
   * still be going, ends without a word when it finds that (PROTOCOL 1). Left out, it cannot tell and goes on.
   */
  load?: string
  sessionId: () => Promise<string>
  /**
   * Nobody can see this session any more, though it had a terminal: its conversation went on in another process
   * (PROTOCOL 1 A conversation that moves). The office then gives its folder up, and takes none while it lasts. Asked
   * every three seconds, so it has to be an answer of this process alone. Left out, nobody can tell, and nothing of
   * that happens.
   */
  hidden?: () => Promise<boolean>
  /** The conversation this session's own was moved from: what the books hold of that one is this one's. */
  movedFrom?: string
  /** Hands a prompt to the manager's model; resolves when it entered or was queued; rejects when it could not. */
  submit: (text: string) => Promise<void>
  ui: { changed: () => void; toast: (text: string) => void; notify: (text: string) => void; line: (text: string) => void }
  /** The manager's conversation had made no request when the office started: its system prompt carries the manager rules. */
  briefed?: boolean
  /** A turn of the manager's main loop runs already: this load of the code began in the middle of it. Who started that turn, as far as the wiring can tell. */
  busy?: 'boss' | 'office'
  /** False in tests: no timer; the test calls `kick()` and awaits `settled()`. */
  autoTick?: boolean
  /** Minutes east of UTC at a moment: the zone the calendar month of the spend record is counted in. Left out, the machine's own; a test names one. */
  offsetMin?: (ts: number) => number
  /** The manager's own session draws in the fullscreen layout, as far as the wiring has seen: a member's window is then started in it too. */
  fullscreen?: () => boolean
  /**
   * The folder Crew is delivered from, for the launcher of an office whose session was loaded from its live folder
   * (`pluginRoot` then names the live folder); '' for an installed Crew. Undefined while it is not known: the folder
   * the launcher names already stays then. Asked in every cycle, so the launcher is written again when it becomes known.
   */
  source?: () => string | undefined
  /**
   * Whether the code of this session is the delivered Crew, which alone may write the rescue script anew. Left out, it
   * is when the session was not loaded from a live folder. Asked in every cycle, as `source` is.
   */
  delivered?: () => boolean
  /**
   * What the boss has that can be assigned, in place of the look at this computer: a test names it. `fresh`: asked
   * again because a name was not found. Left out, the office reads it itself.
   */
  have?: (fresh: boolean) => Promise<Gear>
  /** What only the manager's own session knows of what can be assigned (PROTOCOL 19); undefined while it cannot say. Asked when the rest is read. */
  gear?: () => Promise<SessionGear | undefined>
  /** Where work goes on that Esc must not cut off (src/core/loop.ts). Left out, it runs where it was asked for. */
  loop?: OwnLoop
  /** What it takes for a changed Crew to go live in this crew. Left out, or with nobody in front of the session, nothing of that happens, and the office adds no member for it. */
  change?: ChangeDeps
}

/** A reading of the manager's session as the wiring hands it over: taken, or still on its way from the engine. */
export type Taken = Reading | Promise<Reading>

export type Office = {
  start: () => Promise<void>
  /** Ends the office and its children. Resolves when the folder is given up: the beat that says so is written. Never rejects. */
  stop: () => Promise<void>
  kick: () => void
  settled: () => Promise<void>
  input: () => PlanInput
  view: () => View
  guardCtx: (cwd: string) => GuardCtx
  /** `his`: the call is on the boss's word (`hisTurn` in the wiring). Only then the manager's model answers the member that changes Crew. `typed`: the prompts of theirs that are in this turn: an order keeps them with its work item (PROTOCOL 21). */
  send: (input: Record<string, unknown>, his?: boolean, typed?: readonly string[]) => Promise<string>
  card: (input: Record<string, unknown>) => Promise<string>
  /** `typed`: as for `send`; an item that is opened keeps them. */
  work: (input: Record<string, unknown>, typed?: readonly string[]) => Promise<string>
  /**
   * The manager's tool `change`: a wish of the boss's about Crew itself becomes a work item and an order to the member
   * that changes Crew. `typed`: what he typed last in this conversation; the caller has made sure that a prompt of his
   * is in the turn. The answer is for the model and says when he sees the change.
   */
  change: (input: Record<string, unknown>, typed: readonly TypedPrompt[]) => Promise<string>
  /** The manager's tool `status`, and `/crew status` as its tool `command` runs it: the text of the view with nothing in it that another model wrote as the name of what it was refused. */
  status: () => string
  /**
   * A main-loop turn of the manager begins and ends. With a reading of its session (the wiring takes one where a turn
   * starts and where it ends) the manager's own spend and context are booked: what the session cost since the books
   * last looked, as `unseen` at the start and as the `turn` at the end.
   */
  turnStart: (origin: 'boss' | 'office', reading?: Taken) => void
  /** `cut`: the mod ended the turn itself, between two steps, because the manager's spend limit was reached. */
  turnEnd: (reading?: Taken, cut?: boolean) => void
  /** A reading taken after a compaction of the manager's conversation: what that cost is booked as `compact`. `putBack`: `compacted` was asked in it, so the conversation has the crew's lists again. */
  reading: (reading: Taken, putBack?: boolean) => void
  /** `/crew spend` and the manager's `spend` tool: what each seat and work cost in a period (`month`, `last`, `YYYY-MM`, `all`). */
  spend: (period?: string) => Promise<string>
  /** `/crew limit <name|manager|all> <usd|none|default>`: sets a spend limit and answers where the seat stands against it. */
  limit: (who: string, word: string) => Promise<string>
  /**
   * What a prompt the boss types is dropped with while the manager is at its spend limit; undefined while it is not.
   * Asked before anything is attached to the prompt. It waits for the readings that are not booked yet, so a turn
   * that has just ended counts. Never rejects.
   */
  limitDrop: () => Promise<string | undefined>
  /**
   * What the manager's seat has left this month while its session's running total is `usd`: its limit, less the
   * month's record, less what the session holds beyond the total the books cover (the turn in progress, a turn that
   * is not booked yet). Undefined without a limit, and before this office has read the books. Never rejects.
   */
  left: (usd: number | null) => Promise<number | undefined>
  /**
   * What rides a prompt the boss typed: held mail, what waits on the manager, the manager rules when this
   * conversation has not read them, and the boss's instructions for the manager when it has not read them as they
   * are now (G7). `fresh`: the conversation has made no request yet, so its system prompt will carry the rules (a
   * section added later does not reach a conversation that has already sent one).
   */
  bossContext: (fresh?: boolean) => Promise<{ blocks: string[]; entered: () => void; dropped: () => void }>
  /** The same for a prompt the office hands over itself: the rules, when this conversation has not read them. */
  mailContext: (fresh?: boolean) => Promise<{ blocks: string[]; entered: () => void }>
  /**
   * A conversation began in this process while its session is the manager's (a typed `/clear`): its system prompt has
   * the manager rules, though the engine counts a turn in it before its first prompt. So they do not ride it.
   */
  began: (sessionId: string) => void
  /**
   * The manager's conversation was compacted (PROTOCOL 22): what of the memory is put back into it, kept in the books as
   * read. '' or undefined: nothing is. `later`: no turn goes on behind it, so the next prompt brings it, as it does the
   * boss's instructions. Never rejects.
   */
  compacted: (later?: boolean) => Promise<string | undefined>
  /** The manager's conversation `id` was rewound, or summed up in part: what it still holds of the memory, of the boss's instructions and of rules that stood beside a prompt is not known, so its next prompt carries all of it. */
  rewound: (id: string) => void
  /** The manager's tool `note`, and its tool `decide`. */
  note: (input: Record<string, unknown>, by: NoteTurn) => Promise<string>
  decide: (input: Record<string, unknown>, by: NoteTurn) => Promise<string>
  /** `/crew notes`: the books with how much each holds, or the notes of one. */
  notes: (book?: NoteBook) => Promise<string>
  /** `/crew sheet`: what a new conversation of the manager's is given. */
  sheet: () => Promise<string>
  /** `/crew share <name> <n>` and `/crew refuse <name> <n>`: the boss's yes or no to what a member proposed. `share` also takes a note nobody proposed, or one that was refused. */
  shareNote: (name: string, n: number) => Promise<string>
  refuseNote: (name: string, n: number) => Promise<string>
  /** `/crew drop <name|shared|decision> <n>`: the question before it and `go`, the work after a yes; `said`: there is nothing to drop, and why. */
  dropNote: (book: NoteBook, n: number) => Promise<NoteDrop>
  /** One book of notes whole, for the pane that has it open. Never rejects. */
  book: (name: string) => Promise<OpenBook | undefined>
  /**
   * `/crew instruct <all|manager|name[,name]> <text>` (G7): one more instruction of the boss's for the seats named,
   * written to his `harness.json` and to the office's copy. Each of those seats reads its whole list with its next
   * prompt. `whom` is the first word as he typed it, `text` the rest of the line.
   */
  instruct: (whom: string, text: string) => Promise<string>
  /** `/crew instructions`: one line for each instruction in force. */
  instructions: () => Promise<string>
  /** `/crew uninstruct <id>`: that instruction is dropped; a seat whose list is then empty is told that he took it back. */
  uninstruct: (id: string) => Promise<string>
  /**
   * `/crew hook <all|manager|name[,name]> <guard|help> <before|after> <tool|*> <command>` (G8): one more hook of the
   * boss's, written to his `harness.json` and to the office's copy. `typed` is everything after `hook`, as he typed
   * it. Nothing is started here: the command is stored as words.
   */
  hook: (typed: string) => Promise<string>
  /** `/crew hooks`: one line for each hook in force. */
  hooks: () => Promise<string>
  /** `/crew unhook <id>`: that hook is dropped. */
  unhook: (id: string) => Promise<string>
  /** The boss's harness as it is in force: the office's copy of his `harness.json`. */
  harness: () => Harness
  /**
   * `/crew allow <who> <item …>` and `/crew deny <who> <item …>` (PROTOCOL 19): `words` is what stands behind the
   * command, split, each name whole. Answers the lines the boss reads.
   */
  allow: (words: string[]) => Promise<string>
  deny: (words: string[]) => Promise<string>
  /** A press in the pane's tab `permissions`: these items of one member, never read as words. A repository names its skills as it likes (`ux,everything`), and a press gives the one that was pressed. */
  press: (verb: 'allow' | 'deny', name: string, items: readonly Item[]) => Promise<string>
  /** The lines under the question before `/crew allow` when the manager's model runs it: what each member may do then, and what it costs; `asked`: what a yes is about. An error is the answer the command would give. Never rejects. */
  allowFacts: (words: string[]) => Promise<{ lines: string[]; asked: AllowAsked } | { error: string }>
  /** What stands under the question before `/crew set` when the manager's model runs it: what the member may do then that it may not now (`push=on`, `tools=full`). Empty where it opens nothing, and where the command would be refused. Changes nothing. Never rejects. */
  setFacts: (name: string, words: string[]) => Promise<string[]>
  /** The boss said yes to that question: exactly what stood there, by the full names that were found. Nothing where it would give something else by now, or the same name from another place. */
  allowAsked: (asked: AllowAsked) => Promise<string>
  /** `/crew permissions` (`name` ''): one line for each member; with a name: the whole catalog for it. `model`: the manager's model reads the answer, as it does `status`. */
  permissions: (name: string, model?: boolean) => Promise<string>
  /** `/crew catalog`: what can be given; with a word, the skills, servers and plugins whose names hold it. */
  catalog: (word: string) => Promise<string>
  /** What the boss has that can be assigned, for the pane: read when it was never read or is older than a few minutes. Never rejects. */
  gear: () => Promise<GearRow[]>
  /** `under`: the submanager the new member stands under from its first moment (PROTOCOL 21). */
  hire: (input: { path?: string; name?: string; custom?: boolean; job?: string; cwd: string; under?: string }) => Promise<string>
  /** `/crew submanager <name> [member,…]`: a new submanager, with these members under it. No order and no run. */
  submanager: (name: string, members: readonly string[]) => Promise<string>
  /** `/crew move <member,…> <submanager|manager>`: whom they stand under from now on. Work that runs stays with whoever gave it. */
  move: (members: readonly string[], to: string) => Promise<string>
  /** `/crew hand <member> <W>`: that piece of work goes to whom the member stands under. */
  hand: (member: string, work: string) => Promise<string>
  /** What stands under the question before one of those three, or before a hire, when the manager's model runs it; `error`: why it would do nothing. Never rejects. */
  placeFacts: (sub: string, rest: readonly string[]) => Promise<{ error: string } | { lines: string[] }>
  /**
   * `/crew fire <name>` (PROTOCOL 20): what the boss is asked before a member goes with its files, and `go`, the work after his
   * yes. No `ask`: he said yes to it before, and it is only finished. `said`: nothing is to be done, and this is why. Looks only;
   * `go` looks again and does nothing when more would be lost than the question named. Neither rejects. `to`: who takes over
   * from a submanager, the manager where nobody is named.
   */
  fire: (name: string, to?: string) => Promise<{ ask?: Ask; go: () => Promise<string> } | { said: string }>
  /** `file` empty: lists what is not in the member's copy. Else copies that one file into it, for good. */
  bring: (name: string, file: string) => Promise<string>
  /**
   * `/crew set <name> <setting>=<value> …`. `base=<branch>` is set by itself: the member's new work is cut from that
   * branch from its next wake on. It must be a local branch of the owner's repository; git is asked outside the mutex.
   */
  set: (name: string, words: string[]) => Promise<string>
  /**
   * `/crew fetch` (`word` ''): a round of fetches now, also while fetching is off; the answer comes at once and waits
   * for no fetch. `/crew fetch off` and `/crew fetch on`: the switch of the office's own fetches, kept in
   * `.crew/sync.json`.
   */
  fetch: (word: string) => Promise<string>
  /**
   * `/crew sync <name>` (`words` empty): a sync of the member's core now, a run that is started for it.
   * `/crew sync <name> later`: the sync rides the member's next mail and starts no run. `/crew sync <name> off`:
   * a sync that is ordered is taken back. `/crew sync <name> done`: the owner says the core is in order; git is
   * asked whether the member's folder holds the target's commit, and no run is started. Any other words: the usage.
   * The answer is the line the owner reads, word for word as the rules have it (src/core/coresync.ts); every
   * refusal is one too.
   */
  coreSync: (name: string, words: string[]) => Promise<string>
  pause: (name: string, on: boolean) => Promise<string>
  run: (name: string) => Promise<string>
  /**
   * `/crew compact <name>` and the pane's `compact`: the member's conversation is compacted before anything else is
   * run for it, as soon as it is not at work. The answer says which; the outcome is told when the compaction ends.
   */
  compact: (name: string) => Promise<string>
  /** `/crew clear <name>` and the pane's `clear`: the member goes on in a new conversation; its notes, its card and its open orders stay. */
  clear: (name: string) => Promise<string>
  /** `/crew talk <name>` and the pane's `open`: a terminal with the member's own session, for the boss to talk in. */
  open: (name: string) => Promise<string>
  halt: (name: string) => Promise<string>
  budget: (scope: string, extra: number) => Promise<string>
  /** `sure`: the boss was asked about those who still work on it, and said yes. Without it a crew with submanagers answers their names first, and a second call closes. */
  close: (work: string, sure?: boolean) => Promise<string>
  /** The question before a work item is closed that somebody still works on; undefined where nobody does, and in a crew without submanagers. */
  closeAsk: (work: string) => Ask | undefined
  /** `/crew changes`: the boss's changes to Crew, newest first, and the delivered version. No model. */
  changes: () => Promise<string>
  /** `/crew back`: takes the last change to Crew out, and has the office load the version before at once. */
  back: () => Promise<string>
  /** `/crew now`: the change that waits goes in without waiting for the members at work; their mail is sent again. */
  changeNow: () => Promise<string>
  /** A change waits that this session can take. */
  changing: () => boolean
  /** What the question before `/crew back` (`back`) and `/crew now` (`now`) says under it. Never rejects. */
  changeFacts: (sub: string) => Promise<string[]>
}

/**
 * `directory`: the value of `HostFile.directory` the frame's directory was written from; undefined when it had none.
 * `booked`: its spend is in the books. A settlement that throws is applied again, and must not book a second time.
 * `asked`: a compaction the boss asked for himself: he is told how it ended.
 * `launchKey`: `launchKey` of the settings the run was started with; undefined when it never got as far as its start.
 * `launchBase`: the base the run's member had then, for a member that works in a copy.
 * `harness`: the run's frame was headed with the boss's instructions (or the line that takes them back): the
 * conversation it was written for and the digest of the list (G7); undefined when the frame carried nothing of them.
 * `arrival`: the run's frame was the first mail of a new conversation, this one (G9, G10): whatever a new one is
 * given stood in it; undefined for every other frame.
 * `notes`: what of the memory the run's frame carried (PROTOCOL 22); undefined when nothing was new.
 */
type Settlement = { seat: string; batch: Envelope[]; end: RunEnd; compact: boolean; directory: number | undefined; elsewhere: boolean; booked?: boolean; asked?: boolean; launchKey?: string; launchBase?: string; harness?: { sessionId: string; digest: string }; arrival?: { sessionId: string }; core?: { commit: string; written: boolean }; notes?: Noted }

/**
 * What a question about a seat's core found, beside the cycle; the cycle takes it into the books (`applyCore`).
 * - `seed`: the first look at a seat that has no marks: the commit its folder stands on.
 * - `look`: one look, with the base, the marks and the record of an open sync it was asked for.
 * - `onboard`: the commit the seat's folder stood on when its onboarding run was settled.
 * - `confirm`: whether the seat's branch holds the commit of a sync that ended. `answer` undefined: git did not say.
 *   `forward`: that commit may become `synced`: it holds the one the core was checked against before, there was
 *   none, or today's target no longer holds that one (the target was rewritten).
 */
type CoreFound =
  | { kind: 'seed'; seat: string; base: string; commit: string }
  | { kind: 'look'; seat: string; base: string; asked: string; record: string; marks: CoreMarks; answers: CoreAnswers }
  | { kind: 'onboard'; seat: string; commit: string }
  | { kind: 'confirm'; seat: string; commit: string; synced: string | undefined; answer: 'yes' | 'no' | undefined; forward: boolean }

/** A mail run that was settled, whose record (G6) is written once the cycle has read what the run sent. `since`: when the run started. */
type RecordDue = { seat: string; batch: Envelope[]; text: string; since: number; at: number; syncAlone?: boolean }

/** What is booked for a seat in one go (`book`). */
type Spent = {
  /** When it was spent: the month it counts in. */
  at: number
  usd: number
  /** The conversation's running total after it, when one is known: what it holds beyond the books is booked as `unseen`, and it is the total the books cover from here on. */
  total?: number
  /** The works a run's cost is split over. */
  works?: string[]
  model?: string
  tokensIn?: number
  tokensOut?: number
  /** The line is written at $0 too: it counts a run or a turn. */
  count?: boolean
}

type Launch = { seat: string; batch: Envelope[]; again: boolean; compact: boolean; asked?: boolean }

/** Failed runs in a row after which a seat is held for the boss. */
const MAX_ATTEMPTS = 6
/** The longest wish about Crew the manager may hand over; what the boss typed comes on top of it. */
const WISH_MAX = 4000
/** How often an office at rest asks its own process whether anybody still sees the session (`ticking`). */
const HIDDEN_LOOK_MS = 3000
/** How long an office whose conversation was moved here looks often for the folder to be free. */
const MOVED_MS = 60_000
/** How long an office that gives its folder up waits for its runs to be gone. */
const ENDING_MS = 3000
/** A member that is let go: how often it is looked whether its run is over, and how long between two looks. A run that is still being prepared asks the machine a few things first. */
const END_LOOKS = 150
const END_LOOK_MS = 100
/** What an office says that a newer load of the code took the place of. */
const REPLACED = 'a newer load of the mod runs this office'
/** Ends the entry of a conversation that read the manager's rules beside a prompt (`host.briefed`). */
const BESIDE = ' beside'
/** A conversation id as the engine makes them (a UUID). */
const SESSION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
/** Passes one kick may make in a row before it leaves the rest to the timer. */
const MAX_PASSES = 16
/** The longest a cold start holds the other runs back for the first one's answer. */
const STAGGER_MS = 10_000
/** The longest the books wait for the engine to answer one reading of the manager's session. */
const READING_MS = 10_000
/** The most spend lines kept for a log that cannot be written; past it the oldest go (their amounts stand in the books). */
const MAX_UNLOGGED = 1000
/** A terminal start that has not come back by then counts as "could not start"; the office never waits for it. */
/** A window that was asked for and has not reported back after this long: the boss is told once how to start it by hand. */
const OPENING_TOLD_MS = 60_000
/** After this long a window that never reported is no longer waited for (the first start of a member's folder asks the boss whether he trusts it). */
const OPENING_MAX_MS = 10 * 60_000
/** How soon a `claude` that was not found is looked for again. */
const CLAUDE_AGAIN_MS = 60_000
/**
 * How long the boss's `harness.json` has to be gone before the office takes his instructions back (G7). An editor
 * that saves a file by writing another one and renaming it leaves no file for a moment: a look that falls into that
 * moment must not tell every seat that its instructions are gone.
 */
const HARNESS_GONE_MS = 10_000
/** How long what the boss has that can be assigned counts as read (PROTOCOL 19): reading it starts `claude` once. A name that was not found has it read again, not more often than every minute. */
const GEAR_MS = 5 * 60_000
const GEAR_AGAIN_MS = 60_000
/** When the script of a member's window that could not be written is tried again. */
const SCRIPT_AGAIN_MS = 60_000
/** How long the server a repository lies on is taken as known: it changes about never. */
const HOSTS_MS = 10 * 60_000
/** The installed Claude Code is asked for its models this often at most until it answers, and not again before this time is over. */
const MODELS_TRIES = 3
const MODELS_MS = 3 * 60_000
/** How long a refusal that was said in the transcript is not said again. */
const REFUSED_TOLD_MS = 24 * 60 * 60_000
/** What an older Crew gave a custom member by default, as the line at the first start names it. */
const LOST_WORDS: Readonly<Record<string, string>> = { 'mcp:*': 'MCP servers', settings: 'settings', 'skill:*': 'skills', 'plugin:*': 'plugins' }

/** A refusal that was said in the transcript, as `HostFile.told` holds it: `refused:<seat>:<when>:<need>`. Undefined for a key of something else. */
function refusedTold(key: string): { seat: string; at: number; need: string } | undefined {
  const read = /^refused:([^:]+):(\d+):(.+)$/.exec(key)

  return read === null ? undefined : { seat: read[1] ?? '', at: Number(read[2]), need: read[3] ?? '' }
}

function zeroStats(): SeatStats {
  return { runs: 0, costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: 0, baseline: 0, lastRunAt: 0, attempts: 0, directorySeen: 0, lastRequestAt: 0, model: '', cacheShort: false, launchKey: '' }
}

function failedEnd(error: string): RunEnd {
  return { ok: false, text: '', error, costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: 0, denials: [], modLoaded: false, sessionUsd: 0, model: '', contextWindow: 0, cacheWrite: { short: 0, long: 0 }, firstContext: 0, answeredAt: 0 }
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

export function createOffice(deps: HostDeps): Office {
  const { office, pluginRoot } = deps
  // A newer load of the mod's code runs this office: this one has ended for good (`retire`).
  let retired = false
  const ended = (): Promise<never> => Promise.reject(new Error(REPLACED))
  // The machine as this office may use it. An office that a newer one took the place of may find that out in the
  // middle of a look or of an action, whose next steps write: one gate for all of them, as `ui` is for the screen.
  // The processes it waits for are counted: a load of new code would end them in the middle. A member's run is none of
  // them (`startRun`), the books name those.
  let processes = 0
  const sys: Sys = {
    ...deps.sys,
    exec: async (argv, opts) => {
      processes += 1

      try {
        return await deps.sys.exec(argv, opts)
      } finally {
        processes -= 1
        cleared()
      }
    },
    write: (path, text) => (retired ? ended() : deps.sys.write(path, text)),
    remove: path => (retired ? Promise.resolve(false) : deps.sys.remove(path)),
    rename: (from, to) => (retired ? ended() : deps.sys.rename(from, to)),
    storeSet: (name, value) => (retired ? ended() : deps.sys.storeSet(name, value)),
    storeEnsure: (name, value) => (retired ? ended() : deps.sys.storeEnsure(name, value)),
    storeDrop: name => (retired ? Promise.resolve(false) : deps.sys.storeDrop(name)),
  }
  const paths = officePaths(office)

  function originNow(): { source: string | undefined; delivered: boolean } {
    return { source: deps.source?.(), delivered: deps.delivered?.() ?? !isLiveFolder(pluginRoot) }
  }

  let crew: CrewFile | undefined
  let host: HostFile = newHost()
  const runtime: Runtime = { running: {}, elsewhere: [], managerBusy: deps.busy !== undefined, turnOrigin: deps.busy ?? 'boss', submitting: [], retryAt: {}, windows: {}, opening: {}, compactAsked: {} }
  let now = 0
  let hostLoaded = false
  // `host` is what host.json said when this office last read it, or its own books: also true for an office that only
  // watches (another one holds the folder). A limit is judged by such books too.
  let hostRead = false
  let claude: string[] | undefined
  let claudeTried = false
  // When it was looked for last: a program that did not answer in time (a busy computer) is asked again.
  let claudeAt = 0
  // What the words for the models stand for is to be asked of the installed Claude Code (`readModels`): at the start, and
  // after crew.json was read anew, which may name another one. `asked`: how often since then; `next`: not before.
  const models = { due: true, out: false, asked: 0, next: 0 }
  let stopped = false
  // Nobody sees this session any more (`HostDeps.hidden`), as the last cycle found it.
  let hidden = false
  // When this office looked at its files first: one whose conversation was moved here looks often for a while (`nextLook`).
  let begunAt: number | undefined
  // A turn of the manager's has ended in this session.
  let turned = false
  // This office has looked at the folder's beat before (it began, or it looks on while another one holds the folder).
  let looked = false
  // The beat being asked for and written, and whether the last one said that the folder is this office's.
  let beating: Promise<unknown> = Promise.resolve()
  let beats = false
  // The boss's screen. An office that a newer one took the place of shows nothing on it any more: one gate for all of it.
  const ui: HostDeps['ui'] = {
    changed: () => (retired ? undefined : deps.ui.changed()),
    toast: line => (retired ? undefined : deps.ui.toast(line)),
    notify: line => (retired ? undefined : deps.ui.notify(line)),
    line: line => (retired ? undefined : deps.ui.line(line)),
  }
  let dirty = false
  let crewDirty = false
  // What crew.json looked like on disk when the office last read or wrote it (size:mtime).
  let crewStamp = ''
  // The same of the file of positions (PROTOCOL 21), and its path while it is there and cannot be read.
  let modulesStamp = ''
  let unplaced: string | undefined
  // The same path while the file's second copy stands in for it, and whether a look before this one found that too. `placedDue`:
  // the file was read, and its second copy has to follow it.
  let unused: string | undefined
  let unusedSeen = false
  // The same three of crew.json.
  let spare: string | undefined
  let spareSeen = false
  let crewDue = false
  let placedDue = false
  let liveAt = -1
  // The counter of the manager's newest envelope, and the newest one written in a turn that has ended.
  let lastN = 0
  let freeN = 0
  // Session checks that failed in a row, and hand-overs the engine refused in a row (with the time of the next try).
  let liveFails = 0
  let handFails = 0
  let handAt = 0
  // When something last moved (a run, mail on its way, a seat that could start): the timer slows down after a while.
  let movedAt = 0
  // crew.json was read (again) in this cycle: the books are checked against the roster it holds.
  let reloaded = false
  let toolKick = false
  /** A look is set for the moment a cold start's hold runs out (`wakeAtCap`). */
  let capWake = false
  let chain: Promise<unknown> = Promise.resolve()
  /** How many callers wait for the mutex (`serial`): a tool call, a command of the boss, the next round of cycles. */
  let queued = 0
  let cycling = false
  let again = false
  /** The pass in progress wrote mail of the office's own, which the next pass reads. */
  let wrote = false
  const children = new Map<string, RunHandle>()
  /** Seats whose run in progress has begun to answer its first request (see `cold`). */
  const answered = new Set<string>()
  const settlements: Settlement[] = []
  const waiters: Array<() => void> = []
  // Runs in a row that ended with "start it the other way" (fresh / resume), by seat: three and it is an ordinary failure.
  const flips: Record<string, number> = {}
  // G9, G10: conversations whose own window said, on a line this office took, that it gave them what a new
  // conversation is given. The office may follow such a conversation only afterwards (`arrive`). In memory alone:
  // an office that was started in between gives the two parts once more. An id leaves when the conversation under
  // it ends: one that starts again under the same id (a lost transcript) has read nothing.
  const toldInWindows = new Set<string>()
  // The folder of somebody's own the store takes Crew from: it stays closed to every model while the session runs from
  // the live folder.
  let deliveredFrom: string | undefined
  let deliveredRead = false
  // Reasons of failures already said on screen (see `trouble`).
  const troubles = new Set<string>()
  // Seats seen live elsewhere on the last check: the boss is told on the second sighting, not on a process still exiting.
  let sighted: string[] = []
  // The boss's own time zone at a moment: the spend record's month is his calendar's.
  const zone = deps.offsetMin ?? localOffset
  // The readings of the manager's session, booked one at a time in the order the wiring took them: the books count
  // by differences of a running total, so a reading booked out of turn would be booked wrong.
  let readings: Promise<void> = Promise.resolve()
  /** How many of them have yet to be booked. */
  let unbooked = 0
  /** A hand-over to the manager was held back for one of them: the look it waits for comes when all are booked. */
  let handWaits = false
  // Spend lines that are in the books and not in the log, oldest first, each with the month whose file it goes to.
  // A booking leaves its lines here; they are written where the books were just saved (`logSpend`). Written before
  // that, an office that died in between would leave a line the books on disk do not cover, and the conversation's
  // next total would book the same money a second time, as unseen. A line that could not be written stays here: it
  // is tried again, and it counts when its month is entered (`turnMonth`).
  let unlogged: { month: string; line: SpendLine }[] = []
  // The members' copies have not been looked at since this office took the folder, and whether the look is under
  // way (`checkCopies`). Until it is back no member that works in a copy is started: its folder may be gone.
  let copiesDue = false
  let copiesAsked = false
  // Names whose copy git is making right now (a hire, `/crew run` on a copy that is gone). A second try for the same
  // name would fail at the folder the first one is filling, and its clean-up would take the first one's copy away;
  // and no run of that member is started into a folder git is still filling.
  const making = new Set<string>()
  // Members whose files are being taken away right now (PROTOCOL 20): nothing is started for them. In memory alone: one that
  // was cut off is known by its folder in the trash.
  const going = new Set<string>()
  const own: OwnLoop = deps.loop ?? (work => work())
  // Something lies in the trash since before this office began, and whether it was asked for: until a member that is on the
  // team has its folder back nobody is started, and no copy is called gone.
  let trashDue = false
  let trashAsked = false
  // Names whose copy was made again while the look at the copies was out: what that look saw of them is old.
  const remade = new Set<string>()
  // When the boss last set a limit that holds for a seat, by seat: a run that was cut by the limit before it is not
  // stopped at the one he has just set.
  const limitSetAt: Record<string, number> = {}
  // Which kind of machine this is, once it was asked (one `uname`, at the first script that is written).
  let platform: Platform | undefined
  /** The members' window scripts are looked at again: at the office's start and when crew.json was read again. */
  let scriptsDue = false
  // The layout the scripts were last written for. The wiring learns it at the session's first command, after the office's start.
  let scriptLayout = false
  // Where Crew is delivered from, and whether that is what runs here, as they were when the launcher was last written.
  let origin: { source: string | undefined; delivered: boolean } = originNow()
  // Each member's window file as it was when its lines were last taken (size:mtime): an unchanged file is not read again.
  let windowSeen: Record<string, string> = {}
  // G8: what each seat's file of hook lines looked like when the office last read it (size:mtime).
  let hookSeen: Record<string, string> = {}
  // PROTOCOL 19. `gear`: what the boss has that can be assigned, as last read, and the reading under way. `hosts`: the
  // server each member's repository lies on, by the folder it was asked for. `refusedSeen`: what each seat's file of
  // refusals looked like when the office last read it. `lost`: what members of a crew.json from before the catalog had
  // by default, to be said once.
  let gear: Gear | undefined
  let gearOut: Promise<Gear> | undefined
  // The members it was read for, each with its folder: a new one's repository has yet to be looked through.
  let gearFor = ''
  const hosts = new Map<string, { folder: string; at: number; host: RemoteHost | undefined }>()
  let hostsOut = false
  let refusedSeen: Record<string, string> = {}
  let lost: { name: string; words: string[] }[] | undefined
  // What each open session of a member was started with, for what it has from its next start only: `ran` for its run in
  // progress, `opened` for its window. A window reads what is laid at its own start, which the office does not see: it
  // is taken for what lay there (`laid`) when the office first finds the window open, and for a window that was open
  // before this office began, for what lay there before this office wrote anything (`found`).
  const ran: Record<string, KitFile> = {}
  const opened: Record<string, KitFile> = {}
  const laid: Record<string, KitFile> = {}
  const found: Record<string, KitFile> = {}
  let windowsKnown = false
  // What each open window says of itself in its beat: what it has from its next start only.
  let saidLater: Record<string, string[]> = {}
  // The rights each member's window script was last written for; and when one that could not be written is tried again.
  const scriptRights: Record<string, string> = {}
  const scriptAgain: Record<string, number> = {}
  // What a seat last did (G6). A run's last sends are often taken in by the cycle that settles it, after the
  // settlement: the record is written behind the ingest of that cycle, from the last report the run sent.
  const recordsDue: RecordDue[] = []
  /** The last report each seat sent in its run in progress, or in the run whose record is due. */
  const reported = new Map<string, Envelope>()
  /** How many questions to git about a record are out (`gitWords`), and readings of the branches (`readHeads`): the office is not at rest before they are back. */
  let asking = 0
  // The branch each seat's folder stands on now (G11): what this office has learnt of where each folder's git folder
  // lies, and whether a reading of the branches is out (`readHeads`). Memory only: an office that starts asks anew.
  const heads = headsOf(sys)
  let headsOut = false
  // How far each seat is behind (step 7). `refs` and `counts`: what this office has read of each seat's two commits
  // and counted for them (src/io/refs.ts has their rules for the cost). `sync`: the office's own copy of
  // `.crew/sync.json`, the file's only writer while this office holds the folder; `syncState`: not read yet since
  // this office took the folder, read (or not there), or there and not readable (`broken`: the switch is not known,
  // so nothing is fetched by itself and nothing is written until it reads again or he sets the switch).
  const refs = refsOf(sys)
  const counts = countsOf(sys)
  let sync: SyncFile = emptySync()
  let syncState: 'unread' | 'ok' | 'broken' = 'unread'
  let syncLoading: Promise<void> | undefined
  // The file is on the disk (it was read, or this office wrote it): an office with nothing to say writes none.
  let syncThere = false
  let syncWrites: Promise<void> = Promise.resolve()
  // A sync of a seat's core (step 7, part B). `baseRefs`: the commit of each seat's local base, read as `refs` reads
  // the other two (a reader of its own: `refs` keeps one target for each folder). `cores`: the questions to git
  // under their limits (src/io/coresync.ts). `coreFound`: what those questions found, for the cycle to take into the
  // books. `confirming`: seats whose ended sync is being asked about; `confirmMissAt`: when that question last got no
  // answer.
  const baseRefs = refsOf(coreSys(sys))
  const cores = coresOf(sys)
  const coreFound: CoreFound[] = []
  const confirming = new Set<string>()
  const confirmMissAt: Record<string, number> = {}
  // The commit that was handed to the cycle as a seat's first mark: handed over once, whatever the cycle does with it.
  const seeded = new Map<string, string>()
  let behindOut = false
  // A look came while one was out (a fetch ended meanwhile): one more follows when that one is back.
  let behindAgain = false
  // The rounds of fetches. `firstRound`: the round of this office's start was started. `roundAt`: when the last
  // round ended. `roundsOut`: rounds under way. `flying`: the fetch under way for a base (whoever asks meanwhile
  // takes its result); `questions`: the bases for which what is under way only asks what the base follows and
  // fetches nothing; `repoBusy`: the last fetch that was queued for a repository (one at a time for each).
  // `stoppedAt`: bases whose fetch was stopped at its time, and when: no regular round tries those again.
  // `hisFetch`: the owner's own last fetch of each repository, as the looks read it. `fetched`: fetches that ended
  // and are not in the books yet; the next cycle applies them under the mutex.
  let firstRound = false
  let roundAt: number | undefined
  let roundsOut = 0
  const flying = new Map<string, Promise<void>>()
  const questions = new Set<string>()
  const repoBusy = new Map<string, Promise<void>>()
  const stoppedAt = new Map<string, number>()
  // Bases that came to the team after the round of the office's start (a hire, a base set by hand in crew.json) and
  // were fetched once for it, without waiting for the next round.
  const metAt = new Map<string, number>()
  const hisFetch = new Map<string, number>()
  const fetched: { source: string; base: string; follows: Follows | undefined; end: FetchEnd | undefined; at: number; only: boolean }[] = []
  // The boss's harness (G7). `harness`: the office's copy as it is in force, read from its file once this office
  // holds the folder (`harnessLoaded`). `harnessStamp`: what his file looked like on disk when the office last read
  // or wrote it (size:mtime, '' = no file); undefined = it is read at the next look whatever it looks like.
  // `harnessKept`: the copy's file as it was last read or written ('' = there is none). `harnessError`: what is wrong
  // with his file now.
  // `harnessGoneAt`: when his file was first found gone while the copy still held something.
  let harness: Harness = emptyHarness()
  let harnessLoaded = false
  let harnessStamp: string | undefined
  let harnessKept = ''
  let harnessError: string | undefined
  let harnessGoneAt: number | undefined
  // The memory (src/host/notes.ts). `born`: the conversations that began in this process while its session was the
  // manager's (`began`).
  const born = new Set<string>()
  const crewNotes = createNotes({
    sys,
    office,
    team: () => crew,
    unplaced: () => unplaced,
    host: () => host,
    stats: seat,
    runtime: () => runtime,
    sessionId: () => deps.sessionId(),
    offsetMin: zone,
    touched: () => {
      dirty = true
    },
    holds: () => hostLoaded && !stopped,
    book: fn =>
      serial(async () => {
        // Another office took the folder meanwhile: the books are not this one's to write.
        if (!hostLoaded || stopped) return

        await fn()
        await save()
      }),
    act,
    beside: async work => {
      asking += 1

      try {
        await work()
      } catch (error) {
        sys.log(`beside the cycle: ${String(error)}`)
      } finally {
        asking -= 1
        cleared()
        release()
      }
    },
    tell: async (name, line) => {
      await appendOutbox(sys, office, OFFICE, 'o', { from: OFFICE, to: name, kind: 'notice', quiet: true, text: line })
      again = wrote = true
    },
    changed: () => ui.changed(),
  })
  // A changed Crew goes live (src/host/change.ts); undefined where this office has no part in that. `changeSeen`: it
  // was asked in this pass.
  let changeSeen = false
  const changer =
    deps.change?.interactive !== true
      ? undefined
      : createChanger(deps.change, {
          sys,
          root: pluginRoot,
          claude: async () => claude ?? (crew === undefined ? undefined : await resolveClaude(sys, crew)),
          team: () => crew,
          books: async () => (crew === undefined ? undefined : { crew, ...(await booksOnDisk()) }),
          dev: () => (crew === undefined ? undefined : devOf(crew)?.name) ?? '',
          launcher: () => (platform === undefined || crew === undefined ? "the crew's launcher" : launcherFile(crew.product, platform)),
          script: () => rescueFile(platform ?? 'linux'),
          say: (line, quiet) => (quiet === true ? ui.line(line) : say(line)),
          working: () => Object.keys(runtime.running),
          turn: () => runtime.managerBusy || runtime.submitting.length > 0,
          halted: () => runtime.halted,
          elsewhere: async () => held(sys, office, deps.nonce, await sys.now()),
          orderedAt: async work => [...host.mail].reverse().find(one => one.kind === 'order' && one.work === work)?.ts,
          over: () => stopped,
          kick,
          changed: () => ui.changed(),
        })

  // Positions and submanagers (src/host/modules.ts). Every call is made under the mutex.
  const modules = createModules({
    sys,
    office,
    input: () => input(),
    setCrew,
    change: patch => {
      Object.assign(host, patch)
      dirty = true
    },
    save,
    place,
    unplaced: () => unplaced,
    again: mail => {
      again = true
      if (mail) wrote = true
    },
    zero: zeroStats,
    unread: module => crewNotes.unread(module),
    settled: async member => {
      await registerSeat(sys, member.sessionId, office, member.name)
      await syncScripts(member.name)
    },
    trouble,
  })

  // -------------------------------------------------------------------------------------------------------------
  // The mutex and the cycle's pacing
  // -------------------------------------------------------------------------------------------------------------

  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const start = async (): Promise<T> => {
      queued -= 1
      await outdated()

      return fn()
    }
    const run = chain.then(start, start)

    queued += 1
    chain = run.catch(() => undefined)

    return run
  }

  /** This office as the folder's beat names it; undefined when it was not told its load. */
  function loadNow(): Load | undefined {
    return deps.load === undefined ? undefined : { id: deps.load, state: hostLoaded ? 'holds' : looked ? 'view' : 'new' }
  }

  /**
   * Looked at before anything runs under the mutex, where the books are changed: a hook of the old code that was under
   * way at a hot reload may still bring an action or a turn's end here, seconds before this office's next cycle, and
   * would write its old books over those of the office that took its place. One small read; none for an office that
   * does not hold the folder, which writes nothing.
   */
  async function outdated(): Promise<void> {
    const load = loadNow()

    if (!retired && !stopped && hostLoaded && load !== undefined && (await replaced(sys, office, deps.nonce, load))) retire()
  }

  /**
   * The office of a newer load of the mod's code runs this folder, in this same process: this one ends for good, and
   * silently. It draws nothing and says nothing (`ui`), gives nothing up (the beat is the new office's), sweeps
   * nothing (what carries the members' marks is the new office's by now) and writes no book: whatever is under way
   * looks at `stopped` and `hostLoaded` first, and what has passed that look finds the disk closed (`sys`). Its own
   * children end with it, as at every reload: the new office counts their runs as cut off and starts them again, and
   * two processes on one conversation would fork it.
   */
  function retire(): void {
    if (retired) return

    sys.log(`${REPLACED}: this one ends`)
    retired = true
    stopped = true
    beats = false
    hostLoaded = false
    settlements.length = 0
    recordsDue.length = 0
    unlogged = []

    for (const child of children.values()) child.stop('stopped')
  }

  function quiet(): boolean {
    return !cycling && settlements.length === 0 && runtime.submitting.length === 0 && Object.keys(runtime.running).length === 0 && unbooked === 0 && asking === 0
  }

  function release(): void {
    if (!quiet()) return

    for (const waiter of waiters.splice(0)) waiter()
  }

  function kick(): void {
    if (stopped) return

    if (cycling) {
      again = true

      return
    }

    cycling = true
    void serial(async () => {
      let more = false

      try {
        let passes = 0
        let writing = 0

        do {
          again = false
          wrote = false
          await pass()
          passes += 1
          // Passes in a row that each wrote mail of the office's own. A pass that a run's event or a tool call asked
          // for is not one of them: a busy crew kicks often, and that ends when the work does.
          writing = wrote ? writing + 1 : 0
        } while (again && !stopped && writing < MAX_PASSES && passes < MAX_PASSES && queued === 0)

        if (again && !stopped) {
          if (writing >= MAX_PASSES) {
            // A cycle that keeps writing mail on every pass would never end. The timer goes on at its own pace, and
            // the boss is told once.
            sys.log(`${writing} passes in one go that each wrote mail: the rest is left to the timer`)
            tell('loop', 'the office keeps writing mail in a loop; see the debug log')
          } else {
            // A busy crew: every pass was asked for by something that happened. The office goes on, but behind
            // whoever waits for the mutex: a command of the boss (stop!) is not kept waiting through a long exchange.
            more = true
          }
        }
      } catch (error) {
        trouble('the office could not finish a look at its files', error)
      } finally {
        cycling = false
        ui.changed()
        // Before anybody is told that the office is at rest: with more to look at it is not.
        if (more) kick()
        release()
      }
    })
  }

  /** One look, and what it says of a version of Crew that was just switched on: whether it got to its end. */
  async function pass(): Promise<void> {
    changeSeen = false

    let threw: unknown

    try {
      await cycle()
    } catch (error) {
      threw = error ?? new Error('unknown')
    }

    if (changer !== undefined && !stopped) {
      const stop = threw === undefined ? runtime.halted : oneLine(threw instanceof Error ? threw.message : String(threw), 160)

      // An office that stands still takes a change too: it may be what repairs it. The books are left as they are.
      if (!changeSeen && !hidden && stop !== undefined && (hostLoaded || !(await held(sys, office, deps.nonce, await sys.now())))) await changer.look(inTheWay(), async () => undefined)

      await changer.ended(stop)
    }

    if (threw !== undefined) throw threw
  }

  /** What a load of new code would run into now. */
  function inTheWay(): Facts {
    return {
      runs: Object.entries(runtime.running).map(([seat, run]) => ({ seat, works: run.works ?? [] })),
      turn: runtime.managerBusy || runtime.submitting.length > 0,
      busy: deps.change?.idle() === false || unbooked > 0 || making.size > 0 || going.size > 0 || roundsOut > 0 || flying.size > 0 || fetched.length > 0,
      brief: asking > 0 || processes > 0 || queued > 0 || settlements.length > 0 || recordsDue.length > 0,
    }
  }

  /** Something that is over in a moment is over: a change that waited for it goes in. */
  function cleared(): void {
    if (asking === 0 && processes === 0 && changer?.putOff() === true) kick()
  }

  /** The office's own books as they are on disk, for the checks of an update. */
  async function booksOnDisk(): Promise<{ host?: string; ledger?: string }> {
    const [books, ledger] = [await sys.read(paths.hostFile), await sys.read(paths.ledger)]

    return { ...(books === undefined ? {} : { host: books }), ...(ledger === undefined ? {} : { ledger }) }
  }

  /**
   * A boss action or a tool call: under the mutex, then one more cycle. Never rejects. While the office does not hold
   * the books (they are not read yet, or another office holds the folder: PROTOCOL 1, view only) nothing is done and
   * the answer says so. `refused` goes before an answer that is not the action's own (the send tool's `NOT SENT: `).
   */
  function act(fn: (team: CrewFile) => Promise<string>, refused = ''): Promise<string> {
    return serial(async () => {
      // Most actions write crew.json. One that started from the copy of the last cycle would undo what the boss
      // edited by hand since then, so the file is looked at first (PROTOCOL 2). An office that was stopped has given
      // the folder up: an action that comes back to it late (git worked for minutes outside the mutex) changes nothing,
      // or it would write its old books over those of the office that holds the folder now.
      const read = !stopped && (await readCrew())

      if (!read || crew === undefined || !hostLoaded) return `${refused}the office is not ready${runtime.halted === undefined ? '' : `: ${runtime.halted}`}`

      return fn(crew)
    })
      .catch(error => `${refused}failed: ${error instanceof Error ? error.message : String(error)}`)
      .then(answer => {
        kick()

        return answer
      })
  }

  // -------------------------------------------------------------------------------------------------------------
  // Small helpers on the state
  // -------------------------------------------------------------------------------------------------------------

  function seat(name: string): SeatStats {
    const have = host.seats[name]

    if (have !== undefined) return have

    const made = zeroStats()

    host.seats[name] = made

    return made
  }

  /** A seat's conversation is another one from here on: what the books knew of the old one's requests goes (G1). */
  function unstamp(stats: SeatStats): void {
    stats.lastRequestAt = 0
    stats.model = ''
    stats.cacheShort = false
    stats.launchKey = ''
    delete stats.launchBase
  }

  /**
   * G7: the digest of the boss's instructions that a conversation holds, by the books: '' when that conversation has
   * read none (a new one after a clear, one the books do not name). The conversation the seat read them in last, or,
   * in the manager's seat, one it held before that.
   */
  function seenBy(stats: SeatStats | undefined, sessionId: string): string {
    if (stats?.harnessSeen?.sessionId === sessionId) return stats.harnessSeen.digest

    return stats?.harnessBefore?.find(one => one.sessionId === sessionId)?.digest ?? ''
  }

  /** G7: the books hold something of the boss's instructions for some conversation of the seat. */
  function seenAny(stats: SeatStats | undefined): boolean {
    return stats?.harnessSeen !== undefined || (stats?.harnessBefore?.length ?? 0) > 0
  }

  /**
   * G7: a conversation has read the boss's instructions as they are now; '' = it was told that he took them back.
   * `former`: the seat's conversations change without the office and may come back (the manager's: `/clear`, then a
   * resume of the one before), so the conversation this one takes the place of stays known by what it read. A
   * member's seat holds one conversation, and the one it left never runs again.
   */
  function noteSeen(stats: SeatStats, sessionId: string, digest: string, former = false): void {
    if (seenBy(stats, sessionId) === digest) return

    const last = stats.harnessSeen
    const left = former && digest !== '' && last !== undefined && last.sessionId !== sessionId ? [last] : []
    const before = [...(stats.harnessBefore ?? []), ...left].filter(one => one.sessionId !== sessionId).slice(-MAX_BEFORE)

    if (digest !== '') stats.harnessSeen = { sessionId, digest }
    else if (last?.sessionId === sessionId) delete stats.harnessSeen

    if (before.length > 0) stats.harnessBefore = before
    else delete stats.harnessBefore

    dirty = true
  }

  /**
   * G7: a conversation of the seat was compacted. What its summary kept of the boss's instructions is not known: it
   * gets its list again with its next prompt, and is told so should the list be empty by then. `sessionId`: which
   * conversation, where the seat may be in another than the books name last (the manager's); absent = that one.
   */
  function blurSeen(stats: SeatStats, sessionId?: string): void {
    const last = stats.harnessSeen

    if (last !== undefined && (sessionId === undefined || last.sessionId === sessionId)) {
      const digest = harnessForgotten(last.digest)

      if (last.digest === digest) return

      stats.harnessSeen = { ...last, digest }
      dirty = true

      return
    }

    const before = stats.harnessBefore

    if (before === undefined || !before.some(one => one.sessionId === sessionId && one.digest !== harnessForgotten(one.digest))) return

    stats.harnessBefore = before.map(one => (one.sessionId === sessionId ? { ...one, digest: harnessForgotten(one.digest) } : one))
    dirty = true
  }

  /** G7: the same for the manager's conversation `id`, once it was compacted or rewound in its own terminal. Books this office has not read, or gave up, are not its own to change. */
  function blurManager(id: string): void {
    const stats = host.seats[MANAGER]

    if (hostLoaded && !stopped && stats !== undefined) blurSeen(stats, id)
  }

  /** G7: the seat's conversation is a new one, or its transcript is gone: it holds nothing of the boss's instructions. */
  function unseen(stats: SeatStats): void {
    if (!seenAny(stats)) return

    delete stats.harnessSeen
    delete stats.harnessBefore
    dirty = true
  }

  /**
   * G9, G10: a member's conversation is a new one from here on, in place of one that ended (a clear, a clear typed
   * in its window, a lost transcript). Its first prompt is given the seat's service document and `left`, the seat's
   * record as the conversation before left it.
   *
   * `typed`: the conversation was started in the member's own window and the office follows it now. Such a one is
   * not marked when its window has told it already (its lines were taken before the clear was followed). Every other
   * conversation is marked whatever was told under its id before: after a lost transcript the id is the old one,
   * and what its window once told the conversation that is gone says nothing of the one that starts in its place.
   */
  function arrive(stats: SeatStats, sessionId: string, left: SeatRecord | undefined, typed = false): void {
    if (typed && toldInWindows.has(sessionId)) delete stats.arrival
    else stats.arrival = { sessionId, ...(left === undefined ? {} : { left }) }

    if (!typed) toldInWindows.delete(sessionId)

    dirty = true
  }

  /**
   * G9, G10: the first prompt of a new conversation was read (a run that ended well, a turn in the member's own
   * window): that conversation is given neither part again.
   */
  function arrived(stats: SeatStats, sessionId: string): void {
    if (stats.arrival?.sessionId !== sessionId) return

    delete stats.arrival
    dirty = true
  }

  /**
   * G9, G10: whether a member's conversation is one whose first prompt is still to come, and what the conversation
   * before it left. A conversation that took the place of one that ended is marked in the books (`arrival`); a new
   * hire's first conversation has no mark and nothing left: it is known by never having run, in a seat that was not
   * cleared. Undefined for every other conversation: a second mail, and a compaction, give nothing.
   */
  function arriving(stats: SeatStats | undefined, member: Member): { left: SeatRecord | undefined } | undefined {
    if (stats?.arrival?.sessionId === member.sessionId) return { left: stats.arrival.left }

    return !member.started && stats?.cleared !== true ? { left: undefined } : undefined
  }

  function push(box: Record<string, Envelope[]>, key: string, env: Envelope): void {
    box[key] = [...(box[key] ?? []), env]
  }

  function tell(key: string, line: string): void {
    if (host.told.includes(key)) return

    host.told = [...host.told, key]
    dirty = true
    ui.toast(line)
    ui.notify(line)
    ui.line(line)
  }

  /**
   * Something failed that the office goes on without (a file that could not be written). Logged every time; said on
   * the boss's screen once per distinct reason, because the next look most likely fails the same way.
   */
  function trouble(what: string, error: unknown): void {
    const reason = oneLine(error instanceof Error ? error.message : String(error), 160)

    sys.log(`${what}: ${reason}`)

    if (troubles.has(reason)) return

    troubles.add(reason)
    ui.toast(`${what}: ${reason}`)
    ui.line(`crew: ${what}: ${reason}`)
  }

  function untell(prefix: string): void {
    const kept = host.told.filter(key => key !== prefix && !key.startsWith(`${prefix}:`))

    if (kept.length !== host.told.length) {
      host.told = kept
      dirty = true
    }
  }

  /**
   * How something the boss asked for himself ended (a compaction, a clear he typed in a member's window): a toast and
   * a transcript line, each time. Never throws: a settlement that throws is applied again.
   */
  function say(line: string): void {
    try {
      ui.toast(line)
      ui.line(line)
    } catch (error) {
      sys.log(`could not say "${line}": ${String(error)}`)
    }
  }

  /** How full a member's conversation is by the books, as its row shows it; null when no window is known. */
  function percentOf(team: CrewFile, name: string): number | null {
    const member = findMember(team, name)
    const stats = host.seats[name]

    return member === undefined ? null : contextPercent(stats?.contextTokens ?? 0, stats?.contextWindow ?? 0, effective(team, member).autocompact)
  }

  function block(reason: string): void {
    if (runtime.halted !== reason) sys.log(`halted: ${reason}`)

    runtime.halted = reason
  }

  // -------------------------------------------------------------------------------------------------------------
  // Spend (PROTOCOL 10): the month's record in the books, the log under `.crew/spend/`
  // -------------------------------------------------------------------------------------------------------------

  /** `trouble` for the places that must not throw (a settlement that throws is applied again): a screen that is gone has nothing to say it on. */
  function warn(what: string, error: unknown): void {
    try {
      trouble(what, error)
    } catch {
      // Logged by `trouble` before it reached for the screen.
    }
  }

  /**
   * The month's record follows the boss's calendar. It is turned over at the top of every cycle and before a booking
   * made outside one, never only when something is booked: a seat that is stopped at its limit books nothing, and
   * would stay stopped into the next month. The record of the month that is entered is summed from that month's log
   * (empty when it has none), so a clock that steps back into a month finds what was spent in it; lines of that month
   * that have yet to reach the log count with it (what was booked while the month could not be entered is not lost
   * to it). A log that is there and cannot be read keeps the record as it is, and the next cycle tries again: its
   * figures are not known, which is not the same as nothing spent. Never throws.
   */
  async function turnMonth(at: number): Promise<void> {
    const month = localMonth(at, zone(at))

    if (month === '' || host.spend.month === month) return

    try {
      const log = await readSpend(sys, office, month)

      if ('unreadable' in log) throw new Error(`${log.unreadable} cannot be read`)

      host.spend = { month, seats: monthTotals([...log.lines, ...unlogged.filter(one => one.month === month).map(one => one.line)]) }
      dirty = true
    } catch (error) {
      warn('the spend of this month could not be read', error)
    }
  }

  /**
   * Writes the lines that wait for the log, a month at a time. Called where the books were just saved (`save`): the
   * books first, the line second, on disk too. A line that cannot be written is said once and stays for the next
   * try; the totals stand either way (they are what a limit is judged by, the log is the record). Never throws.
   */
  async function logSpend(): Promise<void> {
    for (const month of [...new Set(unlogged.map(one => one.month))]) {
      const waiting = unlogged.filter(one => one.month === month)

      try {
        await appendSpend(sys, office, month, waiting.map(one => one.line))
        unlogged = unlogged.filter(one => !waiting.includes(one))
      } catch (error) {
        warn('a spend line could not be written', error)
      }
    }
  }

  /**
   * Books what a seat spent, as a line of any kind: its all-time figures, the month's record and (a run) its works'
   * shares in the books, and its line on the list for the log (`logSpend` writes it once the books are saved). With
   * the conversation's running total, what that holds beyond this spend and beyond what the books cover is booked
   * with it as `unseen` (a run that ended without a result, a compaction typed by hand, an agent that ended after
   * its turn), and the total is the one the books cover from here on, also when it is lower than the one before
   * (another count of the conversation: nothing of it is booked). Spend of another month than the record's goes to
   * that month's log alone. Never throws.
   */
  function book(name: string, kind: SpendKind, spent: Spent): void {
    const month = localMonth(spent.at, zone(spent.at))
    const lines: SpendLine[] = []

    try {
      const stats = seat(name)
      const kept = stats.sessionUsd
      const own = Number.isFinite(spent.usd) && spent.usd > 0 ? spent.usd : 0
      const unseen = spent.total === undefined ? 0 : unseenOf(spent.total, kept, own)
      const works = spent.works ?? []

      stats.costUsd += own + unseen
      stats.tokensIn += spent.tokensIn ?? 0
      stats.tokensOut += spent.tokensOut ?? 0

      if (spent.total !== undefined) stats.sessionUsd = spent.total

      for (const work of works) host.works = { ...host.works, [work]: { costUsd: (host.works[work]?.costUsd ?? 0) + own / works.length } }

      if (own + unseen > 0 && host.spend.month === month) host.spend = { month, seats: { ...host.spend.seats, [name]: (host.spend.seats[name] ?? 0) + own + unseen } }

      // A reading that found nothing new changes nothing: the books are not written for it.
      if (own + unseen > 0 || (spent.tokensIn ?? 0) + (spent.tokensOut ?? 0) > 0 || stats.sessionUsd !== kept) dirty = true

      if (own > 0 || spent.count === true) lines.push({ ts: spent.at, seat: name, kind, works, model: spent.model ?? '', in: spent.tokensIn ?? 0, out: spent.tokensOut ?? 0, usd: own })
      if (unseen > 0) lines.push({ ts: spent.at, seat: name, kind: 'unseen', works: [], model: '', in: 0, out: 0, usd: unseen })
    } catch (error) {
      warn(`the spend of ${name} could not be booked`, error)
    }

    // The list has a bound: a log that cannot be written for weeks must not grow the office without end.
    if (month !== '') unlogged = [...unlogged, ...lines.map(line => ({ month, line }))].slice(-MAX_UNLOGGED)
  }

  /**
   * A seat at its limit is told of once, and the notice is forgotten when it is no longer at it. By state, at the top
   * of every cycle, not by event: a raise, a hand edit of crew.json, a new month and a fire all end up here, and a
   * seat that reaches its limit a second time is told of again.
   */
  function tellLimits(team: CrewFile): void {
    const seats = [MANAGER, ...team.members.map(one => one.name)]

    for (const name of seats) {
      const limit = limitOf(team, name)

      if (limit !== null && atLimit(team, host, name)) tell(`limit:${name}`, `${name}: limit reached (${usd(limit)} this month), stopped. Raise it: /crew limit ${name} <usd>`)
      else untell(`limit:${name}`)
    }

    for (const key of host.told) if (key.startsWith('limit:') && !seats.includes(key.slice('limit:'.length))) untell(key)
  }

  /**
   * A member's side of the mod leaves a mark when the engine gave it no cost to hold the seat's limit by
   * (src/member/member.ts `costless`). Looked at where a run of a seat with a limit is settled: a mark made during
   * that run is told once, and the notice is forgotten after a run that made none. Never throws.
   */
  async function costless(team: CrewFile, name: string, since: number): Promise<void> {
    try {
      const at = limitOf(team, name) === null ? Number.NaN : Number(await sys.read(paths.costless(name)))

      if (at >= since) tell(`nocost:${name}`, `${name}: the engine reports no cost, its limit cannot be held`)
      else untell(`nocost:${name}`)
    } catch (error) {
      warn(`the cost mark of ${name} could not be read`, error)
    }
  }

  /** What the boss has that can be assigned (PROTOCOL 19), as last read. `fresh`: read again now, because a name was not found. Never rejects. */
  async function gearNow(fresh = false): Promise<Gear> {
    try {
      // A reading that is under way may have passed the place where the new thing lies: a fresh one follows it.
      if (gearOut !== undefined) {
        const last = await gearOut

        if (!fresh) return last
      }

      const at = await sys.now()

      if (gear !== undefined && gearFor === foldersOf() && at >= gear.at && at - gear.at < (fresh ? 0 : GEAR_MS)) return gear
      if (crew === undefined) return gear ?? NO_GEAR

      gearOut ??= readAll(crew)

      return await gearOut
    } catch (error) {
      sys.log(`what can be assigned could not be read: ${String(error)}`)

      return gear ?? NO_GEAR
    }
  }

  function foldersOf(): string {
    return JSON.stringify((crew?.members ?? []).map(member => [member.name, member.root]))
  }

  /** The reading behind `gearNow`. Where one of its sources gives no answer now and did before, what it had then stays. */
  async function readAll(team: CrewFile): Promise<Gear> {
    try {
      gearFor = foldersOf()

      const session = await deps.gear?.().catch(() => undefined)
      const next = await readGear(sys, { claude: claude ?? (await resolveClaude(sys, team)) ?? [], crew: team, office, ...(session === undefined ? {} : { session }) })
      const before = gear

      if (before !== undefined && next.unread !== undefined) {
        const silent = next.unread.filter(source => before.unread?.includes(source) !== true)
        const kept = before.items.filter(item => (silent.includes('plugin') && item.from === 'plugin') || (silent.includes('yours') && item.from === 'yours' && item.kind === 'mcp') || (silent.includes('session') && (item.from === 'built-in' || item.from === 'connector')))
        const unread = next.unread.filter(source => !silent.includes(source))

        gear = { at: next.at, missing: next.missing, items: [...next.items, ...kept], ...(unread.length === 0 ? {} : { unread }) }
      } else {
        gear = next
      }

      return gear
    } finally {
      gearOut = undefined
    }
  }

  /** What lies ready for a member. Nothing at all does in an office of before the catalog: its window was opened with what the member had there, and that is what it has now. */
  async function kitThere(team: CrewFile, member: Member): Promise<KitFile> {
    const path = paths.kit(member.name)
    const text = await sys.read(path)

    return text === undefined && (await sys.real(path)) === undefined ? kitFile(rightsOf(team, member), {}) : readKit(text)
  }

  /** What a start of this member is laid ready with (src/io/kit.ts); the boss is told once of each thing that is assigned and left out of it. Never rejects. */
  async function kitOf(team: CrewFile, member: Member, start: 'run' | 'window', env: (kit: Kit) => Record<string, string>): Promise<Laid | { error: string }> {
    const name = member.name

    // What lies there from before this office is what a window that is open already was started with.
    found[name] ??= await kitThere(team, member)

    const done = await layKit(sys, {
      office,
      crew: team,
      member,
      start,
      env,
      host: await hostFor(member),
      // A script is written under the mutex: what was read last does, however old it is. A run asks for what is new.
      gear: async fresh => {
        if (gear !== undefined && fresh === true && gearFor === foldersOf() && (await sys.now()) - gear.at < GEAR_AGAIN_MS) return gear

        return start === 'window' && fresh !== true && gear !== undefined ? gear : gearNow(fresh)
      },
      ...(start === 'window' && deps.fullscreen?.() === true ? { fullscreen: true } : {}),
    })

    if ('error' in done || !hostLoaded || stopped) return done

    const keyOf = (left: Left): string => `kit:${name}:${itemWord(left.item)}:${left.why}`
    const said = done.left.map(keyOf)

    for (const one of host.told) if (one.startsWith(`kit:${name}:`) && !said.includes(one)) untell(one)
    for (const left of done.left) tell(keyOf(left), leftLine(name, left))

    // What the member may do now, whole: a thing that is left out is no thing it gets at its next start.
    laid[name] = kitFile(rightsOf(team, member), done.file.hosts, { host: done.file.host, also: done.file.also, loads: done.file.loads })

    return done
  }

  /** A member with something assigned by name: what is laid ready for it has to be looked up. */
  function hasNames(team: CrewFile, member: Member): boolean {
    const { skills, servers, plugins } = effective(team, member)

    return skills.length + servers.length + plugins.length > 0
  }

  /** The server a member's repository lies on: asked of git when it is not known, or was asked long ago. Never rejects. */
  async function hostFor(member: Member): Promise<RemoteHost | undefined> {
    // A custom member has no repository; the one that changes Crew works in a clone of the store on this computer.
    if (member.kind === 'custom') return undefined

    const known = hosts.get(member.name)
    const at = await sys.now()

    if (known !== undefined && known.folder === member.root && at - known.at < HOSTS_MS) return known.host

    const host = hostOf((await remoteOf(sys, member.root)) ?? '')

    hosts.set(member.name, { folder: member.root, at, host })
    showHosts()

    return host
  }

  function showHosts(): void {
    const next = Object.fromEntries((crew?.members ?? []).flatMap(({ name }): [string, RemoteHost][] => {
      const host = hosts.get(name)?.host

      return host === undefined ? [] : [[name, host]]
    }))

    if (stopped || JSON.stringify(next) === JSON.stringify(runtime.hosts ?? {})) return

    runtime.hosts = next
    ui.changed()
  }

  /** Each repository whose server is not known yet, or was asked for ten minutes ago, beside the cycle and one after the other: a look never waits for git. */
  function hostsLook(team: CrewFile): void {
    const due = team.members.filter(member => {
      const known = hosts.get(member.name)

      return member.kind !== 'custom' && (known === undefined || known.folder !== member.root || now - known.at >= HOSTS_MS)
    })

    for (const name of [...hosts.keys()]) if (findMember(team, name) === undefined) hosts.delete(name)
    if (runtime.hosts !== undefined) showHosts()
    if (hostsOut || due.length === 0) return

    hostsOut = true
    asking += 1
    void (async () => {
      for (const member of due) if (!stopped) await hostFor(member)
    })()
      .catch(error => sys.log(`the servers of the repositories could not be asked for: ${String(error)}`))
      .finally(() => {
        hostsOut = false
        asking -= 1
        cleared()
        release()
      })
  }

  /**
   * What the words for the models stand for in the installed Claude Code (src/io/models.ts), beside the cycle: the pickers
   * show the words alone until it is there. Without an answer it is asked twice more, some minutes apart; with one it is not
   * asked again by the clock, since a run that got another version than was said shows it by itself (`modelNames`). Never rejects.
   */
  async function readModels(program: string[]): Promise<void> {
    models.out = true
    models.asked += 1
    models.next = now + MODELS_MS
    asking += 1

    try {
      // The office's own folder: it is there from the first moment, while `.crew` in it may not be written yet.
      const names = await askModels(sys, program, office)

      if (names === undefined || stopped) return

      models.due = false
      runtime.models = { at: await sys.now(), names }
      ui.changed()
    } catch (error) {
      sys.log(`the models could not be asked for: ${String(error)}`)
    } finally {
      models.out = false
      asking -= 1
      cleared()
      release()
    }
  }

  /** What a member has that works only from the next start of the session it has open now; nothing with none open. The kit on disk is the next start's: every change of its rights writes it anew. */
  function laterOf(member: Member, rights: Rights): Item[] {
    const window = runtime.windows[member.name] === 'open'
    const kit = window ? opened[member.name] : runtime.running[member.name] !== undefined ? ran[member.name] : undefined
    const items = kit === undefined ? [] : laterItems(rights, kit)

    return window ? withSaid(items, saidLater[member.name] ?? [], rights) : items
  }

  /** What each member with an open session has from its next start only: said beside it, and gone when that session is. */
  function laterLook(team: CrewFile): void {
    const next: Record<string, string[]> = {}

    for (const member of team.members) {
      const later = laterOf(member, rightsOf(team, member)).map(itemWord)

      if (later.length > 0) next[member.name] = later
    }

    if (Object.keys(next).length === 0) delete runtime.later
    else runtime.later = next
  }

  /** Which kit each window that is open now was started with. */
  async function windowKits(team: CrewFile): Promise<void> {
    for (const name of Object.keys(opened)) if (runtime.windows[name] !== 'open') delete opened[name]

    for (const member of team.members) {
      const { name } = member

      if (runtime.windows[name] !== 'open' || opened[name] !== undefined) continue

      opened[name] = (windowsKnown ? laid[name] : found[name]) ?? (await kitThere(team, member))
    }

    windowsKnown = true
  }

  /**
   * What was refused in the members' sessions (`.crew/refused/<seat>.jsonl`), into the books: one row for each permission
   * or name of a seat (`foldRefused`). The boss reads one transcript line for each, until it is given or a day has
   * passed. One listing of a folder each look, and one read for each file that changed. Never throws.
   */
  async function refusedLook(team: CrewFile): Promise<void> {
    try {
      const got = await readRefused(
        sys,
        office,
        team.members.map(one => one.name),
        refusedSeen,
      )

      refusedSeen = got.seen

      // Asked for behind the reading: a line may be younger than this look, and one that counted as of the future would
      // be taken in a second time with the next one.
      const at = await sys.now()

      for (const member of team.members) {
        const stats = host.seats[member.name]
        const since = stats?.refusedAt ?? 0
        const lines = (got.lines[member.name] ?? []).filter(line => line.at > since)

        if (lines.length > 0) {
          // A clock that was set forward for a while must not close the books to every line that comes after.
          seat(member.name).refusedAt = Math.min(at, Math.max(...lines.map(line => line.at)))
          dirty = true
        }

        if (lines.length > 0 || (stats?.refused?.length ?? 0) > 0) noteRefused(team, member, lines)
      }

      // A line that was said is forgotten after a day, and when what it named was given.
      for (const key of host.told) {
        const said = refusedTold(key)

        if (said === undefined) continue

        const member = findMember(team, said.seat)

        if (member === undefined || now < said.at || now - said.at >= REFUSED_TOLD_MS || hasNeed(rightsOf(team, member), said.need)) untell(key)
      }
    } catch (error) {
      warn('what was refused to the members could not be read', error)
    }
  }

  /** These refusals into a member's row of the books, and into the transcript where they are news. */
  function noteRefused(team: CrewFile, member: Member, lines: readonly RefusedLine[]): void {
    const { name } = member
    const rights = rightsOf(team, member)
    const stats = seat(name)
    const before = stats.refused ?? []
    const rows = foldRefused(before, lines, rights, now)

    if (JSON.stringify(rows) !== JSON.stringify(before)) {
      if (rows.length === 0) delete stats.refused
      else stats.refused = rows

      dirty = true
    }

    for (const line of lines) {
      // What Claude Code itself refused in a run is said with its commands where the run is settled.
      if (line.need === 'claude' || hasNeed(rights, line.need)) continue
      if (host.told.map(refusedTold).some(said => said?.seat === name && said.need === line.need)) continue

      host.told = [...host.told, `refused:${name}:${now}:${line.need}`]
      dirty = true
      ui.line(`${name} was refused: ${isPermission(line.need) ? needLabel(line.need) : plainName(needLabel(line.need))}${line.what === '' ? '' : ` (${line.what})`}`)
    }
  }

  /**
   * The first start with a crew.json from before the catalog: a custom member had the boss's servers, settings, skills
   * and plugins by default, and nobody has a skill, a server or a plugin now that was not assigned to it. Said once,
   * with the words that bring it back.
   *
   * Such a file may also be one that an older Crew wrote since: the boss went back to it and is here again. That Crew
   * keeps nothing of what they had allowed. What lay ready for each member still names it, until it is written anew.
   */
  async function sayLost(team: CrewFile): Promise<void> {
    const was = lost

    lost = undefined

    if (was === undefined) return

    for (const member of team.members) {
      const kit = await kitThere(team, member)
      const had = Object.fromEntries(PERMISSION_IDS.map(id => [id, kit.may.includes(id)])) as Rights['may']
      const gone = rightsBetween({ ...kit, may: had }, rightsOf(team, member)).lost

      if (gone.length > 0) ui.line(`${member.name} no longer has what you allowed it: an older Crew wrote the team file · /crew allow ${member.name} ${gone.map(typedItem).join(' ')}`)
    }

    if (team.members.every(one => one.dev === true)) return

    const once = (key: string, line: string): void => {
      if (host.told.includes(key)) return

      host.told = [...host.told, key]
      dirty = true
      ui.line(line)
    }

    for (const { name, words } of was) {
      const had = words.flatMap(word => LOST_WORDS[word] ?? [])

      if (findMember(team, name) !== undefined && had.length > 0) once(`lost:${name}`, `${name} no longer has your ${had.length === 1 ? had[0] : `${had.slice(0, -1).join(', ')} and ${had[had.length - 1]}`} · /crew allow ${name} ${words.join(' ')}`)
    }

    once('lost', 'members use skills, MCP servers and plugins only when assigned · /crew permissions')
  }

  /**
   * G8: what the boss's hooks left in the members' runs (`.crew/harness/<seat>.jsonl`, written by the member's own
   * session, which has no screen). He is told once for each hook and reason of a seat, the way he is told once of a
   * file that is not valid; a hook that is dropped takes what was told of it along, so its id's lines are not said
   * again and a line of a hook that is gone is not said at all. Looked at only while there is a hook: one listing of
   * a folder each look, and one read for each file that changed. Nothing while the hooks cannot be read. Never throws.
   *
   * The manager's own hooks leave their lines in his transcript themselves (the wiring), as a member's own window does.
   */
  async function hookNotices(team: CrewFile): Promise<void> {
    try {
      const list = harnessLoaded ? hooksOf(harness) : undefined

      if (list === undefined) return

      const ids = list.map(hook => hook.id)

      for (const key of host.told) {
        const id = hookOfToldKey(key)

        if (id !== undefined && !ids.includes(id)) untell(key)
      }

      if (list.length === 0) return

      const got = await readHookLines(
        sys,
        office,
        team.members.map(one => one.name),
        hookSeen,
      )

      hookSeen = got.seen

      for (const [seat, lines] of Object.entries(got.lines)) {
        for (const line of lines) {
          if (!ids.includes(line.hook)) continue

          // The file is another session's. A failure's line is written anew from its fields, which are Crew's own
          // words (`hookLineOf`); of a refusal's line only what stands behind the office's own head is the file's:
          // the first line the command wrote, one safe line, and none when the line does not begin as it must.
          const head = `${seat}: hook ${line.hook} ${line.about}`

          tell(hookToldKey(seat, line), line.about === 'failed' ? `${head}: ${line.reason}` : line.line.startsWith(`${head}: `) ? line.line : head)
        }
      }
    } catch (error) {
      warn('the lines of the hooks could not be read', error)
    }
  }

  /** What a file of the office folder looks like on disk: its size and time; '' when the folder's listing shows none. */
  async function stampOf(name: string, folder = office): Promise<string> {
    const entry = (await sys.list(folder)).find(one => one.name === name)

    return entry === undefined ? '' : `${entry.size}:${entry.mtimeMs}`
  }

  function stampOfCrew(): Promise<string> {
    return stampOf('crew.json')
  }

  function stampOfModules(): Promise<string> {
    return stampOf(basename(paths.modules), dirname(paths.modules))
  }

  /** The positions are these from now on: their own file first, then the team as this office has it. */
  async function place(next: Modules): Promise<void> {
    await outdated()

    if (retired) throw new Error(REPLACED)

    await saveModules(sys, office, next)
    if (crew !== undefined) crew = { ...crew, modules: next }
    modulesStamp = await stampOfModules()
    unused = undefined
  }

  /**
   * What follows from crew.json and the file of positions as they were read last, for the office that holds the folder: the
   * second copy of each is the last file that could be used, and a file that cannot be is said to the boss. Not at the first
   * look that finds it so: another program may hold it for a moment. Never throws.
   */
  async function placedLook(): Promise<void> {
    if (placedDue && crew?.modules !== undefined) {
      try {
        await keepModules(sys, office, crew.modules)
      } catch (error) {
        trouble('the second copy of the positions could not be written', error)
      }
    }

    if (crewDue && crew !== undefined && !crewDirty) {
      try {
        await keepCrew(sys, office, crew)
      } catch (error) {
        trouble('the second copy of crew.json could not be written', error)
      }
    }

    placedDue = crewDue = false

    if (spare === undefined) untell('crewfile')
    else if (spareSeen) tell('crewfile', `${spare} cannot be used: the settings before it hold, and the next change of one writes over it.`)

    spareSeen = spare !== undefined

    if (unused === undefined) untell('positions')
    else if (unusedSeen) tell('positions', `${unused} cannot be used: the positions before it hold, and the next change of one writes over it.`)

    unusedSeen = unused !== undefined
  }

  /**
   * crew.json as it is on disk: read at start, and again when it changed there since the office last read or wrote it
   * (the boss may edit it by hand, PROTOCOL 2). Not while the office holds a change of its own it has yet to save.
   * The file of positions is read with it, and either of the two is looked at again each time while it cannot be used.
   * False, with the reason as the halt, when there is no crew file that can be read.
   */
  async function readCrew(): Promise<boolean> {
    const same = crew !== undefined && (crewDirty || ((await stampOfCrew()) === crewStamp && (await stampOfModules()) === modulesStamp))

    if (same && (crewDirty || (unplaced ?? unused ?? spare) === undefined)) return true

    const got = await loadCrew(sys, office)

    if (same && got.state === 'ok' && got.unplaced === unplaced && got.unused === unused && got.spare === spare) return true

    if (got.state !== 'ok') {
      block(got.state === 'broken' ? `${got.path} cannot be read` : `no crew.json in ${office}`)

      return false
    }

    const before = crew

    crew = got.crew
    unplaced = got.unplaced
    unused = got.unused
    spare = got.spare
    crewDue = spare === undefined
    placedDue = (unplaced ?? unused) === undefined
    lost = got.lost ?? lost
    crewStamp = await stampOfCrew()
    modulesStamp = await stampOfModules()
    // The file may name another `claude`, and the books are checked against the roster it holds (the next cycle).
    claudeTried = false
    Object.assign(models, { due: true, asked: 0, next: 0 })
    reloaded = true
    scriptsDue = true

    if (before !== undefined && hostLoaded) keep(before, got.crew)

    return true
  }

  /**
   * A hand edit changes settings, never who is on the team or which work is open. A member or work item that the
   * office knows and the file no longer holds (a save from an older copy in an editor, a typo that makes an entry
   * unusable) is kept and the boss is told how to let it go: closing its run and its open items on a guess would
   * lose work without a word (found by the correctness review).
   */
  function keep(before: CrewFile, read: CrewFile): void {
    const members = before.members.filter(one => findMember(read, one.name) === undefined)
    const works = before.works.filter(one => !read.works.some(other => other.id === one.id))

    for (const one of read.members) untell(`kept:${one.name}`)
    for (const one of read.works) untell(`kept:${one.id}`)

    if (members.length === 0 && works.length === 0) return

    const whole = { ...read, members: [...read.members, ...members], works: [...read.works, ...works], nextWork: Math.max(read.nextWork, before.nextWork) }
    // Who stands where was read for the members the file names.
    const placed = read.modules === undefined ? undefined : readModules(read.modules, whole)

    setCrew(placed === undefined ? whole : { ...whole, modules: placed })

    for (const one of members) tell(`kept:${one.name}`, `${one.name} is missing from crew.json, or its entry there is not valid: kept. /crew fire ${one.name} lets it go and deletes its files.`)
    for (const one of works) tell(`kept:${one.id}`, `${one.id} is missing from crew.json: kept. /crew close ${one.id} closes it.`)
  }

  async function save(): Promise<void> {
    if (crewDirty || dirty) await outdated()
    // The books are the new office's by now.
    if (retired) return

    if (crewDirty && crew !== undefined) {
      await saveCrew(sys, office, crew)
      crewStamp = await stampOfCrew()
      crewDirty = false
      spare = undefined
    }

    if (dirty) {
      await saveHost(sys, office, host)
      dirty = false
    }

    // The books are on disk: what they booked can go to the log.
    if (unlogged.length > 0) await logSpend()
  }

  function setCrew(next: CrewFile): void {
    crew = next
    crewDirty = true
  }

  // -------------------------------------------------------------------------------------------------------------
  // The boss's harness (G7): his harness.json, and the office's copy of it under .crew
  // -------------------------------------------------------------------------------------------------------------

  /**
   * `next` is the copy in force from here on: kept in memory, and written when its file does not hold it already.
   * An office that never had a harness writes no file for an empty one.
   */
  async function keepHarness(next: Harness): Promise<void> {
    const text = JSON.stringify(next)

    harness = next

    if (text === harnessKept || (harnessKept === '' && isBlank(next))) return

    await saveHarness(sys, office, next)
    harnessKept = text
  }

  /** His file does not count: the copy stays in force, and he is told once for each state of the file what is wrong. */
  function harnessBroken(stamp: string, error: string): void {
    const told = `harness:${stamp}:${error}`

    harnessError = error

    if (host.told.includes(told)) return

    untell('harness')
    tell(told, fileError(error))
  }

  /**
   * The boss's harness.json as it is on disk (G7). The office is its one reader: at its start, again when the file's
   * size or time changed, and before every command that changes it. A file that is valid becomes the office's copy,
   * which every session reads; an entry he wrote without an id gets one, in his file too. A file that is not valid
   * changes nothing: the copy stays in force and he is told once what is wrong. A file that is gone takes his
   * instructions back, once it has been gone for ten seconds (see `HARNESS_GONE_MS`); `sure`: at once, because a
   * command is about to write the file. An office that has neither file writes neither.
   *
   * Answers what keeps his file from counting now, as `fileError` takes it (what is wrong with it, or that it could
   * not be looked at); undefined when it counts, or when there is none. Under the mutex, by the office that holds
   * the folder. Never throws.
   */
  async function readHarness(sure = false): Promise<string | undefined> {
    try {
      if (!harnessLoaded) {
        // The copy holds the counter of the ids and what was last valid: an office that starts goes on from it.
        const copy = await loadHarness(sys, office)

        harness = copy.state === 'ok' ? copy.harness : emptyHarness()
        // A file that is there and is no copy is written anew by whatever is kept next.
        harnessKept = copy.state === 'ok' ? JSON.stringify(copy.harness) : copy.state === 'none' ? '' : 'broken'
        harnessStamp = undefined
        harnessError = undefined
        harnessGoneAt = undefined
        harnessLoaded = true
      }

      const stamp = await stampOf('harness.json')

      // It is there (again): a moment in which it was gone is over.
      if (stamp !== '') harnessGoneAt = undefined
      if (stamp === harnessStamp) return harnessError

      const file = await readHarnessFile(sys, office)

      if (file.state === 'none') {
        const holds = harness.instructions.length > 0 || harness.hooks !== undefined
        const at = holds && !sure ? await sys.now() : 0

        // Gone for a moment only (an editor that saves by renaming): looked at again at the next look.
        if (holds && !sure && at - (harnessGoneAt ??= at) < HARNESS_GONE_MS) return undefined

        // A file under `.crew` that is there and is no copy is written anew as well: a member's own window cannot
        // tell "nothing is in force" from "not known" while it stands.
        // His hooks go with his instructions, at the same moment and by the same rule (G8).
        if (holds || harnessKept === 'broken') await keepHarness(emptied(harness))

        harnessStamp = ''
        harnessError = undefined
        harnessGoneAt = undefined
        untell('harness')

        return undefined
      }

      harnessGoneAt = undefined

      const checked = file.state === 'ok' ? checkHarness(file.value, harness) : { error: file.why }

      if ('error' in checked) {
        harnessBroken(stamp, checked.error)
        // A file that cannot be read may be held by another program for a moment: looked at again at the next look.
        harnessStamp = file.state === 'broken' && file.why === 'cannot be read' ? undefined : stamp

        return checked.error
      }

      let seen = stamp

      // An entry he wrote without an id has one now: it is in his file too, or the next read would give it another.
      if (checked.numbered) {
        await saveHarnessFile(sys, office, ownerFile(checked.harness))
        seen = await stampOf('harness.json')
      }

      await keepHarness(checked.harness)
      harnessStamp = seen
      harnessError = undefined
      untell('harness')

      return undefined
    } catch (error) {
      warn('harness.json could not be looked at', error)

      return 'could not be looked at'
    }
  }

  /**
   * G8: the office's copy is the office's alone, and the office never takes it away. One that is gone while it should
   * hold hooks is written again as it is in force: a session that read hooks from it takes its absence for "not
   * known", and a member refuses every tool call until a copy is there (src/io/hooks.ts). Looked at only while the
   * harness has hooks: one listing of `.crew` each look. Never throws.
   */
  async function restoreCopy(): Promise<void> {
    try {
      if (!harnessLoaded || harness.hooks === undefined || harnessKept === '' || harnessKept === 'broken') return
      if ((await copyStamp(sys, office)) !== '') return

      await saveHarness(sys, office, harness)
      harnessKept = JSON.stringify(harness)
    } catch (error) {
      warn('the copy of the harness could not be written again', error)
    }
  }

  /**
   * A command changed the harness: his file is written first and the office's copy second, so a writer that dies in
   * between leaves a file the next look reads.
   */
  async function writeHarness(next: Harness): Promise<void> {
    await saveHarnessFile(sys, office, ownerFile(next))
    harnessStamp = await stampOf('harness.json')
    await keepHarness(next)
    ui.changed()
  }

  /** `/crew instruct`. */
  function instruct(who: string, typed: string): Promise<string> {
    return act(async team => {
      const whom = whomOf(who.trim())

      if (whom === undefined || safeText(typed) === '') return INSTRUCT_USAGE

      // A typed name is checked like every command's: a name that is no seat stays only where he wrote it by hand.
      const strangers = noSuchSeats(whom, [MANAGER, ...team.members.map(one => one.name)])

      if (strangers.length > 0) return `no member ${strangers.join(', ')}`

      // His file as it is now: a command that started from the copy would undo what he edited by hand since.
      const wrong = await readHarness(true)

      if (wrong !== undefined) return fileError(wrong)

      const added = addInstruction(harness, whom, typed)

      if ('error' in added) return added.error

      await writeHarness(added.harness)

      return instructedLine(added.instruction)
    })
  }

  /** `/crew uninstruct <id>`. */
  function uninstruct(word: string): Promise<string> {
    return act(async () => {
      if (!/^\d{1,9}$/.test(word.trim())) return UNINSTRUCT_USAGE

      const wrong = await readHarness(true)

      if (wrong !== undefined) return fileError(wrong)

      const dropped = dropInstruction(harness, Number(word.trim()))

      if ('error' in dropped) return dropped.error

      await writeHarness(dropped.harness)

      return droppedLine(dropped.instruction)
    })
  }

  /** `/crew instructions`. */
  function instructions(): Promise<string> {
    return act(async team => instructionsText(harness, [MANAGER, ...team.members.map(one => one.name)], await readHarness()))
  }

  /** `/crew hook` (G8). The words of the command are stored; nothing is started. */
  function hook(text: string): Promise<string> {
    return act(async team => {
      const typed = hookTyped(text)

      if ('error' in typed) return typed.error

      // As for an instruction: a typed name that is no seat is refused.
      const strangers = noSuchSeats(typed.whom, [MANAGER, ...team.members.map(one => one.name)])

      if (strangers.length > 0) return `no member ${strangers.join(', ')}`

      const wrong = await readHarness(true)

      if (wrong !== undefined) return fileError(wrong)

      const added = addHook(harness, typed)

      if ('error' in added) return added.error

      await writeHarness(added.harness)

      return hookedLine(added.hook)
    })
  }

  /** `/crew unhook <id>`. */
  function unhook(word: string): Promise<string> {
    return act(async () => {
      if (!/^\d{1,9}$/.test(word.trim())) return UNHOOK_USAGE

      const wrong = await readHarness(true)

      if (wrong !== undefined) return fileError(wrong)

      const dropped = dropHook(harness, Number(word.trim()))

      if ('error' in dropped) return dropped.error

      await writeHarness(dropped.harness)

      return unhookedLine(dropped.hook)
    })
  }

  /** `/crew hooks`. */
  function hooks(): Promise<string> {
    return act(async team => hooksText(harness, [MANAGER, ...team.members.map(one => one.name)], await readHarness()))
  }

  // -------------------------------------------------------------------------------------------------------------
  // The cycle (PROTOCOL 5-6, docs/HOST.md)
  // -------------------------------------------------------------------------------------------------------------

  /** Another office holds the folder, or is about to: this one ends its children, gives its books up and shows what is on disk. */
  async function watchOnly(team: CrewFile): Promise<void> {
    for (const child of children.values()) child.stop('stopped')

    // The runs it ended are the other office's to settle (it finds them in `inflight`), not this one's.
    settlements.length = 0
    recordsDue.length = 0
    // Nor is the log this one's to write: its lines go with the books it gives up. What they were of and the other
    // office's books lack, that office finds in the conversations' totals.
    unlogged = []
    for (const name of Object.keys(runtime.running)) if (!children.has(name)) delete runtime.running[name]
    // Which windows are open is the other office's to know: this one shows the books, and looks at its slow pace.
    runtime.windows = {}

    // The instructions it shows are those of the other office's copy as it is on disk now (the pane's `harness`
    // tab, view only). A copy that cannot be read leaves what was last shown. Read anew when this office takes over.
    const copy = await loadHarness(sys, office).catch(() => undefined)

    if (copy?.state === 'ok') harness = copy.harness
    else if (copy?.state === 'none') harness = emptyHarness()

    harnessLoaded = false
    hostLoaded = false
    // What a fetch of this office brought is the other office's to know by its own fetches.
    fetched.length = 0
    // And what git said of a seat's core is the other office's to ask.
    coreFound.length = 0
    // It draws what the other office stored, and starts no process for it.
    behindLook(team, false)
    await crewNotes.look(team)

    return block(OFFICE_ELSEWHERE)
  }

  /**
   * Nobody sees this session any more: the office goes with the conversation, to the session that one was moved to. What
   * `stop` does, with the difference that the next office waits at the door: it starts the same members' conversations
   * at its first look. So the folder is given up last, when this office's runs and what they left running are gone.
   */
  async function giveUp(team: CrewFile): Promise<void> {
    sys.log('nobody sees this session any more: its office gives the folder up')

    const ended = Promise.all([...children.values()].map(child => child.done))

    await watchOnly(team)
    await Promise.race([ended, sys.sleep(ENDING_MS).catch(() => undefined)])
    await sweep(team.members.map(one => one.sessionId))

    beats = false
    await unbeat(sys, office, deps.nonce, loadNow())
  }

  /**
   * The manager's conversation was moved to this session, with everything it has read and cost (measured: the engine's
   * running total goes on from the old one's). What the books keep by its id goes on under the new one: it is not
   * briefed again, and its spend is counted on. The seat in crew.json follows with its first turn, as after a `/clear`
   * (`followManager`), and not before: until then the engine keeps the new conversation nowhere on disk (measured), and a
   * launcher that named it would find nothing.
   */
  async function movedHere(): Promise<void> {
    const from = deps.movedFrom
    const id = from === undefined ? '' : await deps.sessionId()

    if (from === undefined || id === '' || id === from) return

    const stats = seat(MANAGER)

    if (stats.sessionId === from) stats.sessionId = id
    if (stats.harnessSeen?.sessionId === from) stats.harnessSeen = { ...stats.harnessSeen, sessionId: id }
    crewNotes.moved(MANAGER, from, id)
    host.briefed = host.briefed.map(one => (one.startsWith(`${from} `) ? `${id}${one.slice(from.length)}` : one))
    if (turned) followManager()
  }

  async function cycle(): Promise<void> {
    // A cycle that was in line when the office stopped: the folder is given up.
    if (stopped) return

    hidden = (await deps.hidden?.()) === true

    // It gave the folder up, or never had it: it looks at nothing and takes no folder that is free, until somebody sees
    // it again. (A run it ended may have left its settlement after the books were given up.)
    if (hidden && !hostLoaded) {
      settlements.length = 0

      return block(OFFICE_ELSEWHERE)
    }

    now = await sys.now()
    begunAt ??= now

    // Files. crew.json is re-read when it changed on disk under us: the boss may edit it by hand.
    if (!(await readCrew())) return

    const team = crew

    if (team === undefined) return

    if (!deliveredRead) {
      deliveredFrom = (await deliveredAt(sys))?.folder
      deliveredRead = true
    }

    // Before the books are read and before another office can end the look: an office that is only a view shows the
    // branches too. A look that ended above (crew.json is missing or cannot be read) reads none: it draws its reason alone.
    // Not while a change to Crew waits for nothing else than such readings: each look would start the next one.
    const clear = changer?.clear(inTheWay()) === true

    if (!clear) headsLook(team)

    // host.json is read at start, and again by every cycle of an office that does not hold the folder (below).
    if (!hostLoaded) {
      const got = await loadHost(sys, office)

      if (got.state === 'broken') return block(`${got.path} cannot be read`)

      host = got.state === 'ok' ? got.host : newHost()
      hostRead = true
    }

    // One office per folder (PROTOCOL 1). While another office holds it this one is a view: it starts nothing, its
    // tools and actions answer "not ready" (`act`), and the books it shows are the other office's to write, so they
    // are read again each cycle. The cycle that takes over then starts from the files as they are, like a start:
    // with the copy read when this office first looked, everything taken in since would be routed a second time.
    // (Not asked by an office that was stopped on the way here: its beat would take back what `stop` gives up.)
    if (stopped) return
    if (hidden) return giveUp(team)

    const asked = beat(sys, office, deps.nonce, now, loadNow())

    beating = asked

    const holder = await asked

    looked = true
    beats = holder === 'mine'

    if (holder === 'replaced') return retire()
    // Stopped meanwhile: `stop` waits for this beat and takes it away.
    if (stopped) return

    if (holder === 'other') return watchOnly(team)

    // The office holds the folder: at its start, and when it takes over from one that went away.
    if (!hostLoaded) {
      hostLoaded = true
      dirty = true
      // A wait that was set before another office held the folder is not in the books: it does not hold a seat back.
      runtime.retryAt = {}
      // Nor is a compaction he asked this office for before another one held the folder: that office ran the seat since.
      runtime.compactAsked = {}
      copiesDue = team.members.some(one => one.worktree !== undefined)
      copiesAsked = false
      trashDue = (await waiting(sys, office)).length > 0
      trashAsked = false
      // `.crew/sync.json` is read anew, a round of fetches follows as at a start, and a base whose fetch was stopped
      // at its time is tried again.
      syncState = 'unread'
      firstRound = false
      roundAt = undefined
      stoppedAt.clear()
      metAt.clear()
      fetched.length = 0
      coreFound.length = 0
      seeded.clear()
      // The window lines are taken against the books as they were just read, and the scripts are this office's to write.
      windowSeen = {}
      hookSeen = {}
      refusedSeen = {}
      windowsKnown = false
      scriptsDue = true
      // The harness is read anew: another office may have written its copy since this one last looked.
      harnessLoaded = false

      // A run that was in flight when the office last stopped was cut off with it.
      for (const [name, ids] of Object.entries(host.inflight)) failed(name, 'the office stopped during its run', ids)
      // What such a run, or a compaction, left its conversation of the memory is not known: it is given all of it again.
      for (const name of [...Object.keys(host.inflight), ...host.compacting]) crewNotes.forget(name)

      host.inflight = {}
      // So was a compaction: nothing failed, and it is not tried again.
      host.compacting = []

      await movedHere()

      if (deps.briefed === true) {
        const id = await deps.sessionId()

        inPrompt(id, managerRules(team, office))
      }

      // The registry has a right row for everybody on the team, whatever Crew this computer was used with before.
      await registerTeam(sys, office, team)
      // An older Crew that let a member go does not know its notes and left them.
      await dropFormerNotes(sys, office, team)
      // And what an office that ended while it closed a work item left of that.
      await modules.closed()

      if (changer !== undefined && devOf(team) === undefined && (await devAdded(team))) {
        // The look is made anew with the roster as it is now: everything below works with one roster from end to end.
        again = true

        return
      }
    }

    // Step 7: fetches that ended are taken into the books, then every seat's two commits are looked at. The look is
    // started and not awaited, and so is any fetch it finds due.
    applyFetched(team)
    if (!clear) behindLook(team, true)

    // Before a run is settled into it and before anything is judged by it, the spend record is this month's.
    await turnMonth(now)
    // The boss's harness: his file is read again when it changed on disk under us (G7).
    await readHarness()
    await restoreCopy()

    await placedLook()

    if (reloaded) {
      reloaded = false
      await reconcile(team)
    }

    if (!claudeTried || (claude === undefined && now - claudeAt >= CLAUDE_AGAIN_MS)) {
      claude = await resolveClaude(sys, team)
      claudeTried = true
      claudeAt = now
    }

    runtime.halted = claude === undefined ? 'claude not found — set claudePath in crew.json' : undefined

    if (claude !== undefined && models.due && !models.out && models.asked < MODELS_TRIES && now >= models.next) void readModels(claude)

    // The layout of the manager's session became known or changed: a window the boss starts by double click opens in it too.
    if ((deps.fullscreen?.() === true) !== scriptLayout) scriptsDue = true
    if (originNow().source !== origin.source || originNow().delivered !== origin.delivered) scriptsDue = true

    await sayLost(team)

    if (scriptsDue && claude !== undefined) {
      scriptsDue = false
      scriptLayout = deps.fullscreen?.() === true
      await syncScripts()
      origin = originNow()
      await launcher(team)
    } else if (claude !== undefined) {
      // What a member may do changed, whoever wrote it: its window is started with other flags.
      for (const member of team.members) if (scriptRights[member.name] !== JSON.stringify(rightsOf(team, member)) && now >= (scriptAgain[member.name] ?? 0)) await syncScripts(member.name)
    }

    // One at a time, and off the list only once it was applied: a settlement that throws must not take the others
    // with it (their seats would read "working" for good).
    while (settlements.length > 0) {
      const done = settlements[0]

      if (done !== undefined) await settle(done)

      settlements.shift()
    }

    // Step 7, part B: what git said of the seats' cores is taken into the books, and each record of an open sync is
    // held against what is in flight. After the settlements: a run that just ended has moved its record.
    applyCore(team)
    coreSweep(team)

    // What the boss's hooks left in the members' runs (G8): after the settlements, so a run that just ended is in it.
    await hookNotices(team)
    // And what was refused in them, and in the members' own windows (PROTOCOL 19).
    await refusedLook(team)

    // The members' own windows: which are open (nobody is run in one the boss holds), and what the boss did in them.
    // After the settlements: a run ended before the window's turns, and a conversation's total is booked in order.
    await windowsLook()
    await windowKits(team)
    laterLook(team)
    // Before anything is planned: who is at its limit now, by books that hold every run that has ended.
    tellLimits(team)

    // Positions (PROTOCOL 21): what is left to be done of a change, before a report that is on its way closes what it is about.
    await modules.parts()

    // Ingest.
    for (const owner of [...team.members.map(one => one.name), MANAGER, OFFICE]) {
      // And what the mail that was just read brought: the office's own lines about it are read right behind, before anybody is started.
      if (owner === OFFICE) await modules.parts()

      const scan = await scanOutbox(sys, office, owner, host.ledger.seq[owner] ?? 0, host.sizes)

      for (const [key, size] of Object.entries(scan.sizes)) {
        if (host.sizes[key] !== size) {
          host.sizes = { ...host.sizes, [key]: size }
          dirty = true
        }
      }

      for (const env of scan.envelopes) await take(owner, env)
    }

    modules.look()

    // What each run that was settled above last did (G6): now that its last sends are in the books.
    while (recordsDue.length > 0) {
      const due = recordsDue.shift()

      if (due !== undefined) await noteRecord(team, due)
    }

    // Cards: a card file that changed means the directory did.
    for (const entry of await sys.list(join(office, 'cards'))) {
      if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue

      const key = `card:${entry.name}`
      const stamp = entry.size + entry.mtimeMs

      if (host.sizes[key] !== stamp) {
        host.sizes = { ...host.sizes, [key]: stamp }
        host.directory += 1
        dirty = true
      }
    }

    // The memory as the pane shows it, with what was asked for in this look; what git says of its files comes beside it.
    await crewNotes.look(team)
    if (!clear) crewNotes.marks(team)

    // Mail a seat sent while it was at work leaves when its run or turn has ended. The manager's turns can follow one
    // another without a pause (a prompt the boss queued): what the turn that ended wrote leaves all the same (`freeN`).
    for (const owner of Object.keys(host.outgoing)) {
      const queue = host.outgoing[owner] ?? []
      const busy = owner === MANAGER ? runtime.managerBusy : runtime.running[owner] !== undefined
      const leaving = !busy ? queue : owner === MANAGER ? queue.filter(env => env.n <= freeN) : []

      if (leaving.length === 0) continue

      for (const env of leaving) push(host.pending, env.to, env)

      const staying = queue.filter(env => !leaving.includes(env))
      const rest = { ...host.outgoing }

      if (staying.length === 0) delete rest[owner]
      else rest[owner] = staying

      host.outgoing = rest
      dirty = true
    }

    // A run past its time limit is ended; it settles as a failed run.
    for (const [name, running] of Object.entries(runtime.running)) {
      if (now - running.startedAt > team.policy.runTimeoutMs) children.get(name)?.stop('timeout')
    }

    // Which sessions are open elsewhere matters only while some seat could be started (a tell parked for a seat with
    // no order, or mail for a paused seat, can wait for days: no `claude` process is started every few seconds for it).
    if (claude !== undefined && runtime.halted === undefined && now - liveAt >= 5000 && startable({ now, crew: crew ?? team, host, runtime }).length > 0) await look(team, claude)

    // A changed Crew goes live before this look starts or hands over anything (src/host/change.ts).
    changeSeen = true

    const may = changer === undefined ? { starts: true, hands: true } : await changer.look(inTheWay(), save)
    const launches: Launch[] = []

    try {
      // With the team as it is by now: what was taken in may have opened a work item, or given one more messages.
      await apply(crew ?? team, launches, may)
    } catch (error) {
      // Nothing was started: the seats this cycle marked as running are not. Without this they would read "working"
      // for good, with no process to end and no time limit to hit.
      if (launches.length > 0) {
        const inflight = { ...host.inflight }

        for (const one of launches) {
          delete runtime.running[one.seat]
          delete inflight[one.seat]

          // Step 7, part B: a sync that was to go with that run was not sent. Ordered again here and not at the
          // next cycle's sweep: until then the row would read `syncing` with no run at work, and `off` be refused.
          const order = one.compact ? undefined : host.seats[one.seat]?.coreSync

          if (order?.state === 'sent') seat(one.seat).coreSync = againSync(order)
          // A compaction the boss asked for has not started either: his request stands for the next look.
          if (one.asked === true) runtime.compactAsked[one.seat] = true
        }

        host.inflight = inflight
        host.compacting = host.compacting.filter(name => !launches.some(one => one.seat === name))
        dirty = true
      }

      throw error
    }

    for (const one of launches) void launch(one)

    // Last, and beside the cycle: which server the repositories lie on is asked for once in a long while (PROTOCOL 19).
    if (!clear) hostsLook(team)

    if (trashDue) {
      if (!trashAsked) {
        trashAsked = true
        void own(finishWaiting)
          .catch(error => sys.log(`the trash was not emptied: ${String(error)}`))
          .then(allHome)
      }
    } else if (copiesDue && !copiesAsked) {
      copiesAsked = true
      void checkCopies()
    }
  }

  /**
   * The branch each seat's folder stands on now (G11), read at every look, of an office that is only a view too.
   * The look only starts the reading and does not wait for it: the cycle is not made longer by a file for each seat,
   * and a process (the one question to git about a folder, `headsOf`) is not fast enough to stand under the mutex.
   * A reading that is still out when the next look comes is not started a second time.
   *
   * At every look, a reading out or not, the team's folders are named to `heads`: what it knew of a folder that left
   * the team is forgotten there, and a member that comes back at the same place (crew.json edited by hand) is asked
   * about anew (`headsOf` says why: its old git folder may be a colleague's by then).
   */
  function headsLook(team: CrewFile): void {
    const seats = headFolders(team, office)

    heads.only(seats.map(one => one.folder))

    if (!headsOut) void readHeads(seats)
  }

  /**
   * Reads every seat's `HEAD` file, then asks git about the folders that are due for the question (`headsOf` has the
   * rule) and reads those again. What was read is kept in memory for the view, and the pane is drawn when it differs from what was there:
   * a branch that changed where nothing else did reaches the screen by this call, not by the look's own. Nothing is
   * written, in the books or anywhere else. Never rejects.
   */
  async function readHeads(seats: { seat: string; folder: string }[]): Promise<void> {
    headsOut = true
    asking += 1

    try {
      const seen: Record<string, Head> = {}
      const show = (): void => {
        // In the seats' own order, whichever order they were read in (a seat that git was asked about is read last):
        // the same branches are then the same text, and a look that found nothing new asks for no drawing.
        const next: Record<string, Head> = {}

        for (const one of seats) {
          const head = seen[one.seat]

          if (head !== undefined) next[one.seat] = head
        }

        if (stopped || JSON.stringify(runtime.heads ?? {}) === JSON.stringify(next)) return

        runtime.heads = next
        ui.changed()
      }
      const at = await sys.now()
      const ask: { seat: string; folder: string }[] = []

      for (const one of seats) {
        const head = await heads.peek(one.folder)

        if (head !== null) seen[one.seat] = head
        // Also where the file could be read: one that was missed at an earlier look is asked about once more.
        if (heads.due(one.folder, at)) ask.push(one)
      }

      // Before git is asked: what the files said is on the screen while a slow git has yet to answer.
      show()

      for (const one of ask) {
        await heads.find(one.folder, at)

        const head = await heads.peek(one.folder)

        if (head !== null) seen[one.seat] = head
        else delete seen[one.seat]
      }

      if (ask.length > 0) show()
    } catch (error) {
      sys.log(`the branches could not be read: ${String(error)}`)
    } finally {
      headsOut = false
      asking -= 1
      cleared()
      release()
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // How far each seat is behind, and the office's own fetch (step 7)
  // -------------------------------------------------------------------------------------------------------------
  //
  // Three things run here beside the cycle and never inside it: the look at each seat's two commits (`readBehind`),
  // a round of fetches (`startRound`), and the write of `.crew/sync.json` (`saveSync`). What a fetch brought enters
  // the books in the cycle, under the mutex (`applyFetched`), because a line for the owner is kept in host.json.
  //
  // not run: never with a real git or a real session, and nothing on Windows. Not watched: whether the engine's time
  // limit ends git's own helpers with git (a fetch that is stopped may leave ssh or `git-remote-https` at work for a
  // while, and the next fetch of that repository is then started beside it), and what two offices on one folder do
  // to `.crew/sync.json` in the moment one takes over from the other (each writes the whole file).

  const baseId = (one: { source: string; base: string }): string => `${key(one.source)}\n${one.base}`

  /** Each base of each repository once, however many members share it. */
  function basesOf(team: CrewFile): { source: string; base: string }[] {
    const seen = new Set<string>()

    return behindSeats(team).flatMap(one => {
      if (seen.has(baseId(one))) return []

      seen.add(baseId(one))

      return [{ source: one.source, base: one.base }]
    })
  }

  /**
   * Reads `.crew/sync.json` into this office's copy, once since it took the folder (and again at each look while the
   * file is there and cannot be read). Numbers that are written down are handed to `counts`, so an office that starts
   * does not count again what nothing moved since. One file read, no process. Never rejects.
   */
  function loadSync(): Promise<void> {
    syncLoading ??= (async () => {
      const got = await readSync(sys, office)

      if (syncState === 'ok') return

      if (got.state === 'broken') {
        // The switch is not known: a file that cannot be read must not turn fetching back on. The line names the
        // file without the office's folder: `trouble` cuts a reason at 160 characters, and behind a long folder
        // (a user's folder on Windows) the words that say what to do would be what is cut.
        if (syncState !== 'broken') trouble('fetching waits', '.crew/sync.json cannot be read; /crew fetch on writes it anew')

        syncState = 'broken'
        // A file is there: `/crew fetch on` writes it anew also where the office has nothing else to say.
        syncThere = true

        return
      }

      sync = got.file
      syncState = 'ok'
      syncThere = got.state === 'read'

      for (const [name, seat] of Object.entries(sync.seats)) {
        if (seat.behind !== undefined && seat.commit !== undefined && seat.target !== undefined) counts.put(name, seat.commit, seat.target.commit, seat.behind)
      }
    })()
      .catch(error => sys.log(`.crew/sync.json could not be read: ${String(error)}`))
      .finally(() => {
        syncLoading = undefined
      })

    return syncLoading
  }

  /**
   * Writes this office's copy to `.crew/sync.json`, when its text differs from the file's. One write after the other.
   * Only while this office holds the folder and knows what the file said. Never rejects.
   */
  function saveSync(): Promise<void> {
    asking += 1
    syncWrites = syncWrites
      .then(async () => {
        await outdated()

        if (stopped || !hostLoaded || syncState !== 'ok') return
        // Nothing known and nothing switched: no file is made for it (a team without a copy never gets one).
        if (!syncThere && syncFileText(sync) === syncFileText(emptySync())) return

        await writeSync(sys, office, sync)
        syncThere = true
      })
      .catch(error => trouble('.crew/sync.json could not be written', error))
      .finally(() => {
        asking -= 1
        cleared()
        release()
      })

    return syncWrites
  }

  /**
   * The look at how far each seat is behind, of an office that only looks too. Like the look at the branches it is
   * started and not awaited, and one that is still out is not started a second time (one more look follows it). At
   * every look the team's seats are named to `refs` and `counts`: what they kept of a seat that left the team is
   * forgotten.
   */
  function behindLook(team: CrewFile, holding: boolean): void {
    const seats = behindSeats(team)

    refs.only(seats.map(one => one.folder))
    baseRefs.only(seats.map(one => one.folder))
    counts.only(seats.map(one => one.seat))
    cores.only(team.members.map(one => one.name))

    if (behindOut) behindAgain = true
    else void readBehind(team, seats, holding)
  }

  /**
   * One look. An office that only looks draws what is stored (`lookOn`): no process. The office that holds the folder:
   *
   * 1. reads `.crew/sync.json` if it has not yet, and starts a round of fetches when one is due (`roundDue`);
   * 2. reads each seat's two commits from files and shows what is known;
   * 3. asks git where the files cannot say it (a packed ref, the reftable format), and counts for each seat whose pair
   *    of commits has no number; `refs` and `counts` hold the limits, so a look where nothing moved starts nothing;
   * 4. shows again, and writes `.crew/sync.json` when its text changed.
   *
   * Never rejects.
   */
  async function readBehind(team: CrewFile, seats: BehindSeat[], holding: boolean): Promise<void> {
    behindOut = true
    asking += 1

    try {
      const at = await sys.now()
      const show = (next: Record<string, BehindFacts>): void => {
        if (stopped || JSON.stringify(runtime.behind ?? {}) === JSON.stringify(next)) return

        runtime.behind = next
        ui.changed()
      }

      if (!holding) return show(await lookOn(sys, team, office, heads, refs, at))

      if (syncState !== 'ok') await loadSync()
      if (stopped || !hostLoaded) return

      roundDue(team, at)

      const seenBy = new Map<string, Seen>()
      const lookOf = (seat: BehindSeat): { folder: string; dir: string; target: string } | undefined => {
        const follows = baseRow(sync, seat.source, seat.base)?.follows
        const target = follows === undefined ? undefined : targetOf(seat.base, follows)
        const dir = heads.dir(seat.folder)

        return dir === undefined || target === undefined ? undefined : { folder: seat.folder, dir, target: target.ref }
      }
      const peek = async (seat: BehindSeat): Promise<Seen | undefined> => {
        const look = lookOf(seat)
        const seen = look === undefined ? undefined : await refs.peek(look, at)

        if (seen === undefined) seenBy.delete(seat.seat)
        else seenBy.set(seat.seat, seen)

        if (seen?.hisFetchAt !== undefined) hisFetch.set(key(seat.source), seen.hisFetchAt)

        return seen
      }
      // What was read of a seat counts only for the target the books name now: a fetch that ended meanwhile, or a
      // new base, may have given the seat another one.
      const usable = (seat: BehindSeat): Seen | undefined => {
        const seen = seenBy.get(seat.seat)

        return seen?.target !== undefined && seen.target.ref === lookOf(seat)?.target ? seen : undefined
      }
      // Part B. The commit of each seat's local base where its target is a branch of a remote (for a local target
      // the base is the target itself), read from files as the other two are; and the branch the owner's own
      // folder stands on, from its `HEAD` file. No process.
      const baseBy = new Map<string, string>()
      const hisBy = new Map<string, string>()
      const remote = (seat: BehindSeat): boolean => baseRow(sync, seat.source, seat.base)?.follows?.kind === 'remote'
      const baseLook = (seat: BehindSeat): { folder: string; dir: string; target: string } | undefined => {
        const dir = heads.dir(seat.folder)

        return dir === undefined || !remote(seat) ? undefined : { folder: seat.folder, dir, target: `refs/heads/${seat.base}` }
      }
      const peekBase = async (seat: BehindSeat): Promise<boolean> => {
        const look = baseLook(seat)
        const seen = look === undefined ? undefined : await baseRefs.peek(look, at)

        if (seen?.target !== undefined && isCommit(seen.target.commit)) baseBy.set(seat.seat, seen.target.commit)
        else baseBy.delete(seat.seat)

        if (look !== undefined) {
          const his = await hisBranchOf(sys, seat.source)

          if (his === undefined) hisBy.delete(seat.seat)
          else hisBy.set(seat.seat, his)
        }

        return seen?.due === true
      }
      // The commits of a seat as this look read them, when the folder's and the target's are both known.
      const commitsOf = (seat: BehindSeat): { folder: string; target: string; base?: string } | undefined => {
        const seen = usable(seat)

        if (seen?.target === undefined || !isCommit(seen.folder.commit) || !isCommit(seen.target.commit)) return undefined

        const base = remote(seat) ? baseBy.get(seat.seat) : seen.target.commit

        return { folder: seen.folder.commit, target: seen.target.commit, ...(base === undefined ? {} : { base }) }
      }
      const facts = (): Record<string, BehindFacts> => {
        const next: Record<string, BehindFacts> = {}

        for (const seat of seats) {
          const one = storedFacts(sync, seat)
          const seen = usable(seat)
          const count = seen?.target === undefined ? undefined : counts.get(seat.seat, seen.folder.commit, seen.target.commit)
          const commits = commitsOf(seat)
          const core = sync.seats[seat.seat]?.core
          const his = hisBy.get(seat.seat)

          if (seen !== undefined) one.shallow = seen.shallow
          if (seen?.hisFetchAt !== undefined) one.hisAt = seen.hisFetchAt
          if (count !== undefined) one.count = count
          if (commits !== undefined) one.commits = commits
          // What the last look at its core found, while it is of these very commits.
          if (commits !== undefined && core !== undefined && core.target === commits.target && core.folder === commits.folder) one.core = core
          if (his !== undefined) one.hisBranch = his

          next[seat.seat] = one
        }

        return next
      }

      const asks: BehindSeat[] = []
      const baseAsks: BehindSeat[] = []

      for (const seat of seats) {
        if ((await peek(seat))?.due === true) asks.push(seat)
        if (await peekBase(seat)) baseAsks.push(seat)
      }

      // Before git is asked: what the files said is on the screen while a slow git has yet to answer.
      show(facts())

      for (const seat of asks) {
        const look = lookOf(seat)

        if (look === undefined) continue

        await refs.ask(look, at)
        await peek(seat)
      }

      // A local base whose ref is packed: git names its commit, once for that state of the file, as it does the others'.
      for (const seat of baseAsks) {
        const look = baseLook(seat)

        if (look === undefined) continue

        await baseRefs.ask(look, at)
        await peekBase(seat)
      }

      await Promise.all(
        seats.map(async seat => {
          const seen = usable(seat)

          if (seen?.target !== undefined) await counts.count(seat.seat, seat.source, seen.folder.commit, seen.target.commit, at)
        }),
      )

      // The team is another one than this look started with (a hire, a let-go, a new base): what it read is of seats
      // as they were, and the look that follows reads them as they are.
      if (stopped || !hostLoaded || crew !== team) return

      show(facts())

      // Part B: the look at each seat's core, where its commits or its marks are other than at the last look. It is
      // started and not awaited; what it finds enters the books in the cycle (`applyCore`).
      for (const seat of seats) {
        const commits = commitsOf(seat)

        if (commits !== undefined) coreLookAt(team, seat, commits, remote(seat), counts.get(seat.seat, commits.folder, commits.target), at)
      }

      // What a session that only looks needs: for each seat the target, both commits, the number, and what the two
      // commits were read from. A seat of which nothing could be read at this look keeps what was written of it.
      const stored: Record<string, SyncSeat> = {}

      for (const seat of seats) {
        const old = sync.seats[seat.seat]
        const seen = usable(seat)
        const follows = baseRow(sync, seat.source, seat.base)?.follows
        const target = follows === undefined ? undefined : targetOf(seat.base, follows)
        // What a later build keeps of a seat beside these fields is carried along, and so are the copy of the seat's
        // marks and what the last look at its core found (part B): both are written by the cycle, not by this look.
        const rest = { ...(old?.rest === undefined ? {} : { rest: old.rest }), ...(old?.marks === undefined ? {} : { marks: old.marks }), ...(old?.core === undefined ? {} : { core: old.core }) }

        if (seen?.target === undefined || target === undefined) {
          if (old !== undefined) stored[seat.seat] = old.target === undefined || old.target.ref === target?.ref ? old : rest

          continue
        }

        const both = isCommit(seen.folder.commit) && isCommit(seen.target.commit)
        const count = both ? counts.get(seat.seat, seen.folder.commit, seen.target.commit) : undefined

        stored[seat.seat] = {
          ...rest,
          ...(isCommit(seen.target.commit) ? { target: { ...target, commit: seen.target.commit } } : {}),
          ...(isCommit(seen.folder.commit) ? { commit: seen.folder.commit } : {}),
          ...(count === undefined ? {} : { behind: count }),
          from: { folder: seen.folder.source, target: seen.target.source },
          ...(seen.shallow ? { shallow: true } : {}),
        }
      }

      // A member that works in a copy and has no base is compared with nothing: only the copy of its marks is kept.
      for (const member of team.members) {
        const marks = sync.seats[member.name]?.marks

        if (stored[member.name] === undefined && marks !== undefined && member.worktree !== undefined) stored[member.name] = { marks }
      }

      sync.seats = stored
      // A base no member has any more is forgotten with it.
      sync.bases = sync.bases.filter(row => seats.some(seat => seat.base === row.base && key(seat.source) === key(row.source)))
      await saveSync()
    } catch (error) {
      sys.log(`how far the seats are behind could not be read: ${String(error)}`)
    } finally {
      behindOut = false
      asking -= 1
      cleared()

      if (behindAgain) {
        behindAgain = false
        kick()
      }

      release()
    }
  }

  /**
   * Starts a round when one is due: the first one at the first look in which this office holds the folder and knows
   * the switch, then one 10 minutes after the last round ended, while fetching is on. With fetching off the first
   * round only asks what each base follows (one short question for each), so that a number can still be shown by the
   * owner's own fetches. A base that joins the team between two rounds is asked about, and fetched, once at the look
   * that first finds it.
   */
  function roundDue(team: CrewFile, at: number): void {
    if (syncState !== 'ok') return

    if (!firstRound) {
      firstRound = true
      startRound(team, sync.fetch ? 'regular' : 'follows', at)

      return
    }

    // A clock that was set back does not hold the rounds off for good.
    if (sync.fetch && roundsOut === 0 && roundAt !== undefined && (at - roundAt >= ROUND_MS || at < roundAt)) return startRound(team, 'regular', at)

    // A base the office has never asked about (a member hired since the last round): once now, not at the next
    // round, or its seat would show nothing for up to 10 minutes.
    const met = basesOf(team).filter(one => baseRow(sync, one.source, one.base) === undefined && !metAt.has(baseId(one)) && !flying.has(baseId(one)))

    if (met.length === 0 || roundsOut > 0) return

    for (const one of met) metAt.set(baseId(one), at)

    startRound(team, sync.fetch ? 'regular' : 'follows', at, met)
  }

  /**
   * One round: every base of every repository, the repositories side by side, the bases of one repository one after
   * the other. Started and never awaited: neither the cycle nor an action of the owner waits for a fetch. `regular`:
   * the office's own round (60 s for each fetch); a base whose fetch was stopped at its time is left out until the
   * owner has fetched it himself. `asked`: `/crew fetch` (10 minutes, every base). `follows`: no fetch, only the
   * question what each base follows. `only`: these bases and no round (a base that is new to the office, or that
   * a member was just given by command): the 10 minutes to the next round go on as they were.
   */
  function startRound(team: CrewFile, mode: 'regular' | 'asked' | 'follows', at: number, only?: { source: string; base: string }[]): void {
    const due = (only ?? basesOf(team)).filter(one => {
      const cut = stoppedAt.get(baseId(one))
      const his = hisFetch.get(key(one.source))

      // His own fetch after the stop lets the base be tried again. A file time ahead of the clock is no such fetch:
      // it would be "later than the stop" at every round, and the base would be tried every 10 minutes after all.
      return mode !== 'regular' || cut === undefined || (his !== undefined && his > cut && !ahead(his, at))
    })

    if (due.length === 0) {
      if (only === undefined) roundAt = at

      return
    }

    roundsOut += 1
    asking += 1
    void Promise.all(due.map(one => fetchOne(one, mode)))
      .then(async () => {
        // The fetch of a base that is new is no round: the next round comes when it was due anyway.
        if (only === undefined) roundAt = await sys.now()
      })
      .catch(error => sys.log(`a round of fetches could not finish: ${String(error)}`))
      .finally(() => {
        roundsOut -= 1
        asking -= 1
        cleared()
        release()
      })
  }

  /**
   * The fetch of one base, behind whatever fetch of the same repository is under way or queued. A base whose fetch
   * is under way is not fetched a second time: the caller takes that one's result. A question that is under way
   * (`follows`: what the base follows, asked with fetching off) is no fetch: whoever wants one gets a fetch of its
   * own behind the question. What it brought is left for the next cycle (`applyFetched`), which is asked for. Never
   * rejects.
   */
  function fetchOne(one: { source: string; base: string }, mode: 'regular' | 'asked' | 'follows'): Promise<void> {
    const id = baseId(one)
    const under = flying.get(id)

    if (under !== undefined && (mode === 'follows' || !questions.has(id))) return under

    const run: Promise<void> = (repoBusy.get(key(one.source)) ?? Promise.resolve())
      .then(async () => {
        if (stopped) return

        const got = mode === 'follows' ? { follows: await followsOf(sys, one.source, one.base), end: undefined } : await fetchBase(sys, { ...one, timeoutMs: mode === 'asked' ? FETCH_ASKED_MS : FETCH_MS })

        if (stopped) return

        fetched.push({ ...one, follows: got.follows, end: got.end, at: await sys.now(), only: mode === 'follows' })
        kick()
      })
      .catch(error => sys.log(`a fetch of ${one.source} could not be made: ${String(error)}`))
      .finally(() => {
        // A fetch that was queued behind this base's question holds the base's place now.
        if (flying.get(id) === run) {
          flying.delete(id)
          questions.delete(id)
        }

        if (repoBusy.get(key(one.source)) === run) repoBusy.delete(key(one.source))
      })

    flying.set(id, run)
    repoBusy.set(key(one.source), run)

    if (mode === 'follows') questions.add(id)
    else questions.delete(id)

    return run
  }

  /**
   * Writes down what a base follows now. True when that is another ref than the one written before: when that one
   * was fetched, and how its fetch ended, says nothing of this one (a number beside it would read as fetched when
   * nothing of it ever was), so both are dropped with it.
   */
  function retargeted(row: SyncFile['bases'][number], follows: Follows): boolean {
    const before = row.follows === undefined ? undefined : targetOf(row.base, row.follows)?.ref
    const other = row.follows !== undefined && before !== targetOf(row.base, follows)?.ref

    row.follows = follows

    if (other) {
      delete row.fetchedAt
      delete row.last
    }

    return other
  }

  /**
   * Takes the fetches that ended into the office's copy of `.crew/sync.json`, under the mutex: what the base
   * follows, when it was fetched with success, how the last fetch ended. A line for the owner is told once for each
   * repository, base and reason, and forgotten when that base is fetched with success again. A fetch that lost
   * against another git at the same moment changes nothing and is told to nobody.
   */
  function applyFetched(team: CrewFile): void {
    if (fetched.length === 0) return

    const bases = basesOf(team)

    for (const one of fetched.splice(0)) {
      const id = baseId(one)

      // A base no member has any more: nothing is kept of it, and nobody is told.
      if (!bases.some(base => baseId(base) === id)) continue

      let row = baseRow(sync, one.source, one.base)

      if (row === undefined) {
        row = { source: one.source, base: one.base }
        sync.bases.push(row)
      }

      const told = `fetch:${one.source}|${one.base}`

      if (one.follows !== undefined && retargeted(row, one.follows)) {
        untell(told)
        stoppedAt.delete(id)
      }

      if (one.only) continue

      if (one.end === undefined) {
        // No fetch is made for it: it follows no branch of a remote (any more). Git did answer the question.
        if (one.follows !== undefined) {
          delete row.fetchedAt
          delete row.last
          untell(told)
          stoppedAt.delete(id)
        }

        continue
      }

      if (one.end.end === 'raced') continue

      if (one.end.end === 'ok') {
        row.fetchedAt = one.at
        row.last = { end: 'ok', at: one.at }
        untell(told)
        stoppedAt.delete(id)

        continue
      }

      row.last = { end: one.end.end, at: one.at, line: one.end.line }

      // Stopped at its time: it started from nothing and would again. Not tried by a regular round until the
      // office starts anew, he types `/crew fetch`, or he fetches there himself.
      if (one.end.end === 'time') stoppedAt.set(id, one.at)
      else stoppedAt.delete(id)

      // A fetch that is not made has several reasons, and each asks something else of him: the line itself is the
      // reason then, so that the next one is told once the first is put right.
      tell(one.end.end === 'skip' ? `${told}:skip:${one.end.line}` : `${told}:${one.end.end}`, one.end.line)
    }

    void saveSync()
  }

  /**
   * `/crew fetch`, `/crew fetch off`, `/crew fetch on`. The first starts a round with the long time limit whatever
   * the switch says. `on` starts a regular round at once where fetching was off or the switch was not known, and
   * nothing where it was on. No round is waited for: the answer comes at once.
   */
  function fetchNow(word: string): Promise<string> {
    const what = word.trim().toLowerCase()

    if (what !== '' && what !== 'on' && what !== 'off') return Promise.resolve(FETCH_USAGE)

    return act(async team => {
      if (syncState === 'unread') await loadSync()

      if (what === '') {
        // What is known to follow nothing is asked about again, and is no repository that is fetched.
        const repos = new Set(
          basesOf(team)
            .filter(one => {
              const follows = baseRow(sync, one.source, one.base)?.follows

              return follows === undefined || follows.kind === 'remote'
            })
            .map(one => key(one.source)),
        )

        firstRound = true
        startRound(team, 'asked', now)

        return fetchingText(repos.size)
      }

      // He names the switch himself: a file that could not be read is written anew with it.
      const wasOn = syncState === 'ok' && sync.fetch

      syncState = 'ok'
      sync.fetch = what === 'on'
      await saveSync()

      // Turned on where it was off, or where the file could not be read: a regular round starts now and is not
      // waited for. Without it the first fetch would come when 10 minutes have passed since the last round, and the
      // start's round that only asked what each base follows counts as one. The next round follows 10 minutes after
      // this one ended. Typed while fetching is on, the command starts nothing.
      if (what === 'on' && !wasOn) {
        firstRound = true
        startRound(team, 'regular', await sys.now())
      }

      return what === 'on' ? FETCH_ON : FETCH_OFF
    })
  }

  /**
   * `/crew set <name> base=<branch>`: the branch the member's work is cut from, from its next wake on. In three
   * steps, the middle one outside the mutex: who the member is and whether the name can be a base; what git says of
   * the name in the owner's repository (one short question, two more where it is no local branch); the roster.
   * Where the base changed, fetching is on and the new base follows a branch of a remote, the fetch of that one
   * base is started and not waited for. Crew makes no branch. A session keeps what it was told about itself while
   * it lives, so a run in progress and an open window go on with the old base; branches that exist stay where they
   * are.
   */
  async function rebase(name: string, base: string): Promise<string> {
    let source: string | undefined

    const refused = await act(async team => {
      const member = findMember(team, name)

      if (name === MANAGER) return noCopy(name)
      if (member === undefined) return `No member named ${name}.`
      if (member.source === undefined || member.worktree === undefined) return noCopy(name)

      const wrong = baseRefusal(base)

      if (wrong !== undefined) return wrong

      source = member.source

      return ''
    })

    if (source === undefined) return refused

    const repo = source
    const follows = await followsOf(sys, repo, base)

    if (follows === undefined) return noAnswer(repo)

    if (follows.kind === 'missing') {
      const ask = (words: string[]): Promise<{ code: number; stdout: string }> => sys.exec(['git', '-C', repo, ...words], { timeoutMs: 5000 }).catch(() => ({ code: -1, stdout: '' }))
      const listed = await ask(REMOTES_WORDS)
      const remotes = listed.code === 0 ? parseRemotes(listed.stdout) : []
      const found = remotes.length === 0 ? undefined : await ask(onRemotesWords(remotes, base))

      return noBranch(base, repo, found?.code === 0 ? remoteWith(found.stdout, remotes, base) : undefined)
    }

    return act(async team => {
      const member = findMember(team, name)

      if (member === undefined) return `No member named ${name}.`

      const was = member.base ?? ''
      const changed = setBase(team, name, base)

      if ('error' in changed) return changed.error

      const stats = host.seats[name]

      // The base of its last run was the one it had until now, where the books do not name one yet.
      if (was !== base && stats !== undefined && stats.launchBase === undefined && stats.lastRequestAt > 0) {
        stats.launchBase = was
        dirty = true
      }

      // A conversation that exists was told the base of its last run: with another one its next prompt reads nothing
      // of what was cached. (Set back to that base, it reads it again.)
      const anew = base !== (stats?.launchBase ?? was) && member.started && stats?.fresh !== true && stats?.cleared !== true

      // Step 7, part B: a change of the base ends an open sync with nothing marked, and drops the marks where the
      // member had a base before (a first base keeps them: its core was checked at the commits they name). The
      // record stays, empty, with the branch the folder stands on now: no sync is offered while it still stands there.
      if (was !== base) {
        const cored = seat(name)

        if (cored.coreSync !== undefined) {
          delete cored.coreSync
          delete confirmMissAt[name]
          dirty = true
        }

        if (was !== '') {
          // (A hire whose onboarding is not reported done stays one.)
          cored.coreMarks = { ...noMarks({ branch: runtime.heads?.[name]?.branch ?? '', base: was }), ...(cored.coreMarks?.hired === true ? { hired: true as const } : {}) }
          dirty = true
        }
      }

      setCrew(changed)
      await save()

      // What the new base follows was asked just now, not at the next round.
      if (syncState === 'unread') await loadSync()

      const row = baseRow(sync, repo, base)

      if (row === undefined) sync.bases.push({ source: repo, base, follows })
      else retargeted(row, follows)

      void saveSync()

      // The new base is fetched now, like a base that is new to the office: this one base, 60 s, no round, and not
      // waited for. Otherwise its target would read `not fetched` until the next round. Not with fetching off, and
      // not while the switch is not known.
      if (was !== base && syncState === 'ok' && sync.fetch && follows.kind === 'remote') startRound(changed, 'regular', await sys.now(), [{ source: repo, base }])

      const price = anew ? nextPromptUsd(stats, { word: 'cold', ageMs: 0 }, team.prices === undefined ? {} : { own: team.prices }) : undefined

      return baseAnswer(name, base, anew, price === undefined ? undefined : usd(price))
    })
  }

  // -------------------------------------------------------------------------------------------------------------
  // A sync of a seat's core (step 7, part B)
  // -------------------------------------------------------------------------------------------------------------
  //
  // The rules it holds to: every question to git runs beside the cycle and through one place (`cores`,
  // src/io/coresync.ts); an answer changes the books only in the cycle (`applyCore`), and only while the base, the
  // marks and the record of an open sync are the ones it was asked for; nothing here starts a run (the one clause
  // that does is in the scheduler, `coreNow`), and a sync that was taken back or ended is not born again.
  //
  // not run: never with a real git through Crew, never with a real session, and nothing on Windows.

  /** A run of the seat is in progress, or one that ended is not in the books yet. */
  const working = (name: string): boolean => runtime.running[name] !== undefined || host.inflight[name] !== undefined || settlements.some(one => one.seat === name)
  /** The record of an open sync as one word: a settlement and an answer of git belong to a record only while it reads the same. */
  const recordKey = (order: CoreSync | undefined): string => (order === undefined ? '' : `${order.state}|${order.commit ?? ''}`)
  const sameMarks = (a: CoreMarks | undefined, b: CoreMarks | undefined): boolean => JSON.stringify(a === undefined ? null : marksOut(a)) === JSON.stringify(b === undefined ? null : marksOut(b))

  /** What a decision about one member's core is made from (`coreCase`), with the price its row shows and with a run that is not settled yet counted as work. */
  function coreCaseOf(team: CrewFile, member: Member): CoreCase {
    const priced = view().rows.find(one => one.name === member.name)?.nextUsd ?? null

    return { ...coreCase({ now, crew: team, host, runtime }, member, priced), working: working(member.name) }
  }

  /**
   * The look at one seat's core, from a look at how far the seats are behind (`readBehind`), which read its commits.
   * A seat whose onboarding is not reported has no core yet. A seat that has no marks (it was onboarded before there
   * were any) gets the commit its folder stands on, in the cycle. Else the look is made when it is due (`cores`):
   * started here, not awaited, and what it found is handed to the cycle.
   */
  function coreLookAt(team: CrewFile, seat: BehindSeat, commits: { folder: string; target: string; base?: string }, remote: boolean, behind: number | undefined, at: number): void {
    const member = findMember(team, seat.seat)
    const stats = host.seats[seat.seat]
    const marks = stats?.coreMarks

    // A hire whose onboarding is not reported done has no service document to look at.
    if (stopped || !hostLoaded || member === undefined || !onboardedOf(host, member) || marks?.hired === true) return

    if (marks === undefined) {
      // Only where the file was read: one that cannot be read may hold the copy of this seat's marks.
      if (syncState === 'ok' && seeded.get(seat.seat) !== commits.folder) {
        seeded.set(seat.seat, commits.folder)
        coreFound.push({ kind: 'seed', seat: seat.seat, base: seat.base, commit: commits.folder })
        kick()
      }

      return
    }

    const order = stats?.coreSync
    const input: CoreLookInput = { source: seat.source, owns: member.owns ?? '', ...commits, remote, marks, busy: working(seat.seat) || order?.state === 'sent' || order?.state === 'ended', ...(behind === undefined ? {} : { behind }), now: at }
    const kept = sync.seats[seat.seat]?.core

    if (!cores.due(seat.seat, kept, input)) return

    asking += 1
    void cores
      .look(seat.seat, kept, input)
      .then(found => {
        if (found === undefined || stopped || !hostLoaded) return

        coreFound.push({ kind: 'look', seat: seat.seat, base: seat.base, asked: marksKey(marks), record: recordKey(order), ...found })
        kick()
      })
      .catch(error => sys.log(`the look at the core of ${seat.seat} failed: ${String(error)}`))
      .finally(() => {
        asking -= 1
        cleared()
        release()
      })
  }

  /**
   * What the questions about the seats' cores found is taken into the books, under the mutex (the cycle). First a
   * seat that has no marks in the books takes the copy `.crew/sync.json` holds (a build that does not know the marks
   * dropped them from the books and carried the file's along). Last, the copy is written where the books' marks are
   * other than it.
   */
  function applyCore(team: CrewFile): void {
    const copies = team.members.filter(one => one.kind === 'service' && one.worktree !== undefined)
    let written = false
    let drawn = false

    if (syncState === 'ok') {
      for (const member of copies) {
        const copy = sync.seats[member.name]?.marks

        if (copy !== undefined && host.seats[member.name]?.coreMarks === undefined) {
          seat(member.name).coreMarks = copy
          dirty = drawn = true
        }
      }
    }

    for (const found of coreFound.splice(0)) {
      const member = findMember(team, found.seat)

      // A seat that left the team: nothing is kept of it.
      if (member === undefined || member.worktree === undefined) continue

      const stats = seat(found.seat)

      if (found.kind === 'seed') {
        if (stats.coreMarks === undefined && sync.seats[found.seat]?.marks === undefined && (member.base ?? '') === found.base && onboardedOf(host, member)) {
          stats.coreMarks = { seen: [found.commit] }
          dirty = drawn = true
        }

        continue
      }

      if (found.kind === 'onboard') {
        stats.coreMarks = onboardedMarks(stats.coreMarks, found.commit === '' ? undefined : found.commit)
        dirty = drawn = true

        continue
      }

      if (found.kind === 'look') {
        // Only while the base, the marks and the record are the ones the look was asked for. A look that comes too
        // late leaves nothing: the next one is asked for what is there now.
        if (stats.coreMarks === undefined || (member.base ?? '') !== found.base || marksKey(stats.coreMarks) !== found.asked || recordKey(stats.coreSync) !== found.record) continue

        if (!sameMarks(stats.coreMarks, found.marks)) {
          stats.coreMarks = found.marks
          dirty = true
        }

        sync.seats[found.seat] = { ...(sync.seats[found.seat] ?? {}), core: found.answers }
        written = drawn = true

        // On the screen at once, where the last look read these very commits.
        const facts = runtime.behind?.[found.seat]

        if (facts?.commits !== undefined && facts.commits.target === found.answers.target && facts.commits.folder === found.answers.folder) runtime.behind = { ...runtime.behind, [found.seat]: { ...facts, core: found.answers } }

        continue
      }

      const order = stats.coreSync

      // The answer belongs to the record that ended with that commit, and to no other: a sync that was taken back
      // or ended by a change of the base is not born again.
      if (order?.state !== 'ended' || order.commit !== found.commit) continue

      if (found.answer === undefined) {
        confirmMissAt[found.seat] = now

        continue
      }

      if (found.answer === 'yes') {
        // Asked while the core was checked against another commit than it is now: asked again (`coreSweep`).
        if (stats.coreMarks?.synced !== found.synced) continue
        // Not where today's target holds the commit the core is checked against and the sync's commit does not:
        // that mark is the newer one, and a late answer does not move it back.
        if (found.forward) stats.coreMarks = moveSynced(stats.coreMarks ?? noMarks(), found.commit)
      } else {
        say(notDoneLine(found.seat, order))
      }

      delete stats.coreSync
      delete confirmMissAt[found.seat]
      dirty = drawn = true
    }

    if (syncState === 'ok') {
      for (const member of copies) {
        const marks = host.seats[member.name]?.coreMarks
        const row = sync.seats[member.name]

        if (marks !== undefined && !sameMarks(row?.marks, marks)) {
          sync.seats[member.name] = { ...(row ?? {}), marks: marksOut(marks) }
          written = true
        }
      }
    }

    if (written) void saveSync()
    if (drawn) ui.changed()
  }

  /**
   * The records of open syncs against what is in flight, at every look and so at every start of the office: a record
   * that is `sent` while no run of its member is in flight or waits to be settled is `ordered` again (the next mail
   * gets the text anew, and no run is started for it: nobody knows how far the lost run came, and one yes to `now`
   * buys one run); one that `ended` is asked about again when the last question got no answer and a minute has
   * passed.
   */
  function coreSweep(team: CrewFile): void {
    for (const member of team.members) {
      const stats = host.seats[member.name]
      const order = stats?.coreSync

      if (stats === undefined || order === undefined) continue

      if (order.state === 'sent' && runtime.running[member.name] === undefined && !settlements.some(one => one.seat === member.name)) {
        stats.coreSync = againSync(order, true)
        dirty = true
      } else if (order.state === 'ended' && !confirming.has(member.name)) {
        const missed = confirmMissAt[member.name]

        // A clock that was set back does not hold the question off for good.
        if (missed === undefined || now - missed >= 60_000 || now < missed) void coreConfirm(member.name)
      }
    }
  }

  /**
   * A sync ended with a result: git is asked, in the member's copy and beside the cycle, whether the commit the
   * text named is held by what the folder stands on, and if not, by the branch the folder stood on when the sync was
   * sent. One yes is a yes. Two times no, or a name git does not know, is a no. Where it is a yes, whether that
   * commit holds the one the core was checked against before, and if not, whether today's target still holds that
   * one: only where it does, the mark stays. The cycle takes the answer (`applyCore`). Never rejects.
   */
  async function coreConfirm(name: string): Promise<void> {
    const member = crew === undefined ? undefined : findMember(crew, name)
    const order = host.seats[name]?.coreSync

    if (member?.worktree === undefined || order?.state !== 'ended' || order.commit === undefined || confirming.has(name)) return

    const folder = member.worktree
    const commit = order.commit
    const branch = order.branch ?? ''
    const synced = host.seats[name]?.coreMarks?.synced
    let answer: 'yes' | 'no' | undefined
    let forward = true

    confirming.add(name)
    asking += 1

    try {
      const here = yesNoOf(await cores.ask(name, folder, holdsWords(commit, 'HEAD')))

      if (here === 'yes') {
        answer = 'yes'
      } else if (here !== undefined) {
        const there = branch === '' ? 'unknown' : yesNoOf(await cores.ask(name, folder, holdsWords(commit, `refs/heads/${branch}`)))

        answer = there === 'yes' ? 'yes' : there === undefined ? undefined : 'no'
      }

      if (answer === 'yes' && synced !== undefined && synced !== commit) {
        const moves = yesNoOf(await cores.ask(name, folder, holdsWords(synced, commit)))

        // A commit git does not know is held by nothing, and holds nothing back.
        if (moves === undefined) {
          answer = undefined
        } else if (moves === 'no') {
          // The sync's commit does not hold the mark. Where today's target does not hold it either, the target was
          // rewritten and the mark moves; where it does, the mark stays. Without an answer nothing changes.
          const today = runtime.behind?.[name]?.commits?.target
          const still = today === commit ? 'no' : today === synced ? 'yes' : today === undefined ? undefined : yesNoOf(await cores.ask(name, folder, holdsWords(synced, today)))

          if (still === 'yes') forward = false
          else if (still !== 'no') answer = undefined
        }
      }
    } catch (error) {
      answer = undefined
      sys.log(`git could not be asked about the sync of ${name}: ${String(error)}`)
    } finally {
      confirming.delete(name)
      asking -= 1
      cleared()

      if (!stopped && hostLoaded) {
        coreFound.push({ kind: 'confirm', seat: name, commit, synced, answer, forward })
        kick()
      }

      release()
    }
  }

  /**
   * The onboarding run of a member was settled and its report says done: the commit its folder stands on, as git
   * names it now, becomes a mark (`seen`), for every member that works in a copy, with or without a base. Git is
   * asked beside the cycle; the cycle takes the answer. Where git names none, the member has no mark. Never rejects.
   */
  async function coreOnboarded(name: string, folder: string): Promise<void> {
    asking += 1

    try {
      const commit = objectOf(await cores.ask(name, folder, HEAD_WORDS))

      // Where git did not name the commit the member has no mark, and its core reads as never checked.
      if (!stopped && hostLoaded) {
        coreFound.push({ kind: 'onboard', seat: name, commit: commit ?? '' })
        kick()
      }
    } catch (error) {
      sys.log(`git could not be asked where ${name} stands: ${String(error)}`)
    } finally {
      asking -= 1
      cleared()
      release()
    }
  }

  /**
   * What the office writes into one mail of a member for a sync and for its orders' branches (`coreMail`), with the
   * questions to git that needs. For each order of a work item: whether its branch exists in the member's copy.
   * Where one does not and the base follows a branch of a remote that is not gone there: the commits of the local
   * base and of the target, read from their files, and git's answer for that pair (the one the last look kept, or
   * asked now). All of it before the office checks which sessions are open, which stays the last thing before a
   * start. `sync`: the record this mail carries, with whether its text could be written. Never rejects.
   */
  async function coreMailFor(team: CrewFile, member: Member, batch: Envelope[]): Promise<{ after: Record<string, string>; text?: string; sync?: { commit: string; written: boolean } }> {
    const name = member.name
    const order = host.seats[name]?.coreSync
    const sent = order?.state === 'sent' && order.commit !== undefined ? order : undefined
    const orders = branchOrders(batch)

    if (member.worktree === undefined || member.source === undefined || (sent === undefined && orders.length === 0)) return { after: {} }

    try {
      const facts = runtime.behind?.[name]
      const follows = facts !== undefined && facts.base === (member.base ?? '') ? facts.follows : undefined
      const target = follows === undefined ? undefined : targetOf(member.base ?? '', follows)
      const local = target?.local === true
      const gone = follows?.kind === 'remote' && facts?.last?.end === 'gone'
      const there: Record<string, boolean | undefined> = {}
      let commit: string | undefined
      let pair: [number, number] | undefined

      for (const env of orders) {
        const end = await cores.ask(name, member.worktree, branchWords(orderBranch(name, env.work ?? '')))

        // Exit code 1 says the branch is not there; any other end but 0 says nothing.
        there[env.id] = end === undefined || end.failed !== undefined ? undefined : end.code === 0 ? true : end.code === 1 ? false : undefined
      }

      if (target !== undefined && !local && !gone && (member.base ?? '') !== '' && orders.some(env => there[env.id] === false)) {
        const at = await sys.now()
        const dir = heads.dir(member.root)
        const seen = dir === undefined ? undefined : await refs.peek({ folder: member.root, dir, target: target.ref }, at)
        const based = dir === undefined ? undefined : await baseRefs.peek({ folder: member.root, dir, target: `refs/heads/${member.base ?? ''}` }, at)
        const base = based?.target?.commit ?? ''

        if (seen?.target !== undefined && isCommit(seen.target.commit) && isCommit(base)) {
          const kept = sync.seats[name]?.core

          commit = seen.target.commit
          pair = base === commit ? [0, 0] : kept?.pair !== undefined && kept.base === base && kept.target === commit ? kept.pair : pairOf(await cores.ask(name, member.source, pairWords(base, commit)))
        }
      }

      const made = coreMail({ name, base: member.base ?? '', doc: copyDoc(member.worktree), orders, there, local, gone, ...(commit === undefined ? {} : { target: commit }), ...(pair === undefined ? {} : { pair }), ...(sent === undefined ? {} : { sync: sent }), marks: host.seats[name]?.coreMarks })

      return { ...made, ...(sent?.commit === undefined ? {} : { sync: { commit: sent.commit, written: made.text !== undefined } }) }
    } catch (error) {
      sys.log(`the sync of ${name} could not be written into its mail: ${String(error)}`)

      return { after: {}, ...(sent?.commit === undefined ? {} : { sync: { commit: sent.commit, written: false } }) }
    }
  }

  /**
   * A run of the seat was settled (rule: every settlement moves the record of a sync that was sent with it). With a
   * result, and with the text in its mail: the record has `ended`, and git is asked. Every other end (it never
   * started, it failed, it was cut at the spend limit, he stopped it, the conversation was lost, the mail was built
   * without the text): `ordered` again. One yes to `now` buys one run: where the run carried the text and the model
   * answered, the order is not started a second time and rides the member's next mail; a run that ended before the
   * model answered is tried again as a run with mail is. A record that is not `sent` with this run's commit is left
   * as it is, so a settlement that is applied twice moves it once.
   */
  function settleCore(done: Settlement, result: boolean): void {
    const stats = host.seats[done.seat]
    const order = stats?.coreSync

    if (stats === undefined || order?.state !== 'sent') return

    if (result && done.core?.written === true && done.core.commit === order.commit) {
      stats.coreSync = endedSync(order, done.end.text)
      delete confirmMissAt[done.seat]
      void coreConfirm(done.seat)
    } else {
      stats.coreSync = againSync(order, !done.elsewhere && done.core?.written === true && (done.end.ok || done.end.answeredAt > 0))
    }

    dirty = true
  }

  /** `/crew sync <name> done`: under the mutex what is refused, beside it the questions to git, under it again what the answer changes. */
  async function coreDone(name: string): Promise<string> {
    let asked: { folder: string; commit: string; target: string; synced: string | undefined; base: string } | undefined

    const refused = await act(async team => {
      const member = findMember(team, name)

      if (member === undefined) return `no member ${name}`

      const c = coreCaseOf(team, member)
      const no = doneRefusal(c)

      if (no !== undefined) return no
      if (member.worktree === undefined || c.commit === undefined || c.behind === null) return noAnswerLine(name)

      const stats = seat(name)

      // A sync that ended and waits for git: the record goes, and git is asked on his word.
      if (stats.coreSync?.state === 'ended') {
        delete stats.coreSync
        delete confirmMissAt[name]
        dirty = true
        await save()
      }

      asked = { folder: member.worktree, commit: c.commit, target: c.behind.target, synced: stats.coreMarks?.synced, base: member.base ?? '' }

      return ''
    })

    if (asked === undefined) return refused

    const { folder, commit, target, synced, base } = asked
    const held = yesNoOf(await cores.ask(name, folder, holdsWords(commit, 'HEAD')))

    if (held === undefined) return noAnswerLine(name)
    if (held !== 'yes') return lacksAnswer(name, target, commit)

    // Whether the target's commit holds the one the core was checked against before. Yes: the mark moves forward.
    // No: the target was rewritten, and the mark moves to it. Without an answer nothing changes.
    if (synced !== undefined && synced !== commit && yesNoOf(await cores.ask(name, folder, holdsWords(synced, commit))) === undefined) return noAnswerLine(name)

    return act(async team => {
      const member = findMember(team, name)

      if (member === undefined) return `no member ${name}`

      const stats = seat(name)

      // Only while the base and the mark are the ones git was asked for.
      if ((member.base ?? '') !== base || stats.coreMarks?.synced !== synced) return noAnswerLine(name)
      if (stats.coreSync?.state === 'sent') return `${name} is syncing now`

      stats.coreMarks = moveSynced(stats.coreMarks ?? noMarks(), commit)
      // A sync that was ordered goes too: there is nothing left for it to do.
      delete stats.coreSync
      delete confirmMissAt[name]
      dirty = true
      await save()

      return doneAnswer(name, target, commit)
    })
  }

  /** `/crew sync <name>`, `later`, `off`, `done` (the `Office` type says what each does). */
  function coreCommand(name: string, words: string[]): Promise<string> {
    const word = (words[0] ?? '').trim().toLowerCase()

    if (name.trim() === '' || words.length > 1 || !['', 'later', 'done', 'off'].includes(word)) return Promise.resolve(SYNC_USAGE)
    if (word === 'done') return unlocked(() => coreDone(name))

    return act(async team => {
      const member = findMember(team, name)

      if (member === undefined) return `no member ${name}`

      if (word === 'off') {
        const stats = host.seats[name]
        const answer = offAnswer(name, stats?.coreSync)

        if (answer.goes && stats !== undefined) {
          delete stats.coreSync
          delete confirmMissAt[name]
          dirty = true
          await save()
        }

        return answer.text
      }

      const how = word === 'later' ? 'mail' : 'now'

      now = await sys.now()

      const c = coreCaseOf(team, member)
      const refused = coreRefusal(c, how)

      if (refused !== undefined) return refused

      seat(name).coreSync = orderedSync(how, now)
      dirty = true
      await save()

      return orderedAnswer(c, how)
    })
  }

  /** The scheduler's steps applied, and the books saved. What it decided to start is added to `launches`. */
  async function apply(team: CrewFile, launches: Launch[], may: Look): Promise<void> {
    // Seats whose run or compaction a cold start, or a changed Crew that waits (`may`), holds back in this pass.
    const heldBack = new Set<string>()

    if (runtime.halted === undefined) {
      const steps = plan({ now, crew: team, host, runtime })

      for (const [at, action] of steps.entries()) {
        switch (action.do) {
          case 'drop': {
            const ids = new Set(action.ids)

            host.pending = { ...host.pending, [action.seat]: (host.pending[action.seat] ?? []).filter(env => !ids.has(env.id)) }
            dirty = true
            break
          }

          case 'remind':
            host.ledger = remind(host.ledger, action.ids)
            dirty = true
            break

          case 'pass':
            await modules.pass(action.seat, action.ids)
            break

          case 'tell':
            tell(action.key, action.text)
            break

          case 'synced':
            host.archSynced = host.directory
            host.hiredSinceSync = false
            dirty = true
            break

          case 'compacted':
            // Noted when the compaction starts (PROTOCOL 6 Obligations 3). One that a cold start held back has not
            // started: noted now, it would never run.
            if (heldBack.has(action.seat)) break

            // The boss's own request (design E10) leaves here too: held back, it stays and is planned again.
            delete runtime.compactAsked[action.seat]
            seat(action.seat).compactedFor = seat(action.seat).doneOrder
            dirty = true
            break

          case 'write':
            // The notice that goes with `synced` carries the changed cards themselves (the scheduler has no files).
            await appendOutbox(sys, office, OFFICE, 'o', steps[at + 1]?.do === 'synced' ? { ...action.draft, text: await syncNotice(team) } : action.draft)
            again = wrote = true
            break

          case 'manager':
            // A hand-over the engine refused is tried again after a wait that grows, not on every look.
            if (!may.hands || runtime.managerBusy || runtime.submitting.length > 0 || action.batch.length === 0 || now < handAt) break

            // The books lack what the manager's last turn cost until its reading is booked, and whether mail is
            // handed over is judged by the books: the look that follows the booking hands over (`booked`).
            if (unbooked > 0) {
              handWaits = true
              break
            }

            runtime.submitting = action.batch.map(env => env.id)
            void handOver(action.batch).catch(error => trouble('what the manager has read could not be noted', error))
            break

          case 'run':
          case 'compact': {
            if (runtime.running[action.seat] !== undefined) break

            if (!may.starts) {
              heldBack.add(action.seat)
              break
            }

            // It is on its way out, or its folder may still have to come back from the trash.
            if (going.has(action.seat) || trashDue) {
              heldBack.add(action.seat)
              break
            }

            // Its copy has not been looked at yet (an office's start), or git is making it again right now: it runs
            // when the look is back, or the copy made. Held back like a cold start's, so a compaction that waits is
            // not noted as done.
            if ((copiesDue || making.has(action.seat)) && findMember(team, action.seat)?.worktree !== undefined) {
              heldBack.add(action.seat)
              break
            }

            // A cold start: the first run goes alone for a moment, the others read what it wrote (see `cold`). A
            // compaction is nobody's first run: it reads no mail and its stream shows no answer to wait for. The
            // member that changes Crew shares no start with the team: it waits for nobody, and nobody for it.
            const others = (name: string): boolean => name !== devOf(team)?.name

            if (others(action.seat) && cold(team) && (launches.some(one => !one.compact && others(one.seat)) || Object.entries(runtime.running).some(([name, run]) => !run.compact && others(name)))) {
              heldBack.add(action.seat)
              wakeAtCap()
              break
            }

            const batch = action.do === 'run' ? action.batch : []
            // The boss asked for this compaction (the mark is still there: `compacted` comes after `compact`).
            const asked = action.do === 'compact' && runtime.compactAsked[action.seat] === true
            // Step 7, part B: a sync that is ordered is sent with the run that is put in flight here, if its text can
            // be written now (the target's commit is known and not gone, the folder stands on a branch of the
            // member's own, no change of the base holds it back). Otherwise it stays ordered, and a run that was
            // planned for the sync alone is not started: it would carry nothing.
            const order = action.do === 'run' ? host.seats[action.seat]?.coreSync : undefined
            const sender = order?.state === 'ordered' ? findMember(team, action.seat) : undefined
            const sendable = sender === undefined ? undefined : coreSendable(coreCase({ now, crew: team, host, runtime }, sender))

            if (action.do === 'run' && batch.length === 0 && sendable === undefined) break
            if (order !== undefined && sendable !== undefined) seat(action.seat).coreSync = sentSync(order, sendable)

            runtime.running[action.seat] = { startedAt: now, activity: 'starting', compact: action.do === 'compact', batch: batch.map(env => env.id), ...(asked ? { asked } : {}), ...(devOf(team)?.name === action.seat ? { works: [...new Set(batch.flatMap(env => env.work ?? []))] } : {}) }
            answered.delete(action.seat)
            // What the seat reported before this run is not a report of this run (G6).
            if (action.do === 'run') reported.delete(action.seat)

            if (action.do === 'run') host.inflight = { ...host.inflight, [action.seat]: batch.map(env => env.id) }
            // In the books like a run's batch: a member's own window reads there that the office is using the seat.
            else host.compacting = [...host.compacting.filter(one => one !== action.seat), action.seat]

            dirty = true
            launches.push({ seat: action.seat, batch, again: action.do === 'run' && action.again, compact: action.do === 'compact', ...(asked ? { asked } : {}) })
            break
          }
        }
      }
    }

    // The state is on disk before anything is spawned: a run that is cut off is known to have been in flight.
    await save()
  }

  /**
   * The books against a roster that was just read from disk. While the office runs, a member or work item that goes
   * missing from the file is kept (`keep`); what is left for here is the office's start (the file was changed while
   * no office ran) and a work item the boss closed in the file. What was open to or from a seat that is not on the
   * team, or in a work item that is closed, is closed as `fire` and `close` do, with the same notices.
   */
  async function reconcile(team: CrewFile): Promise<void> {
    const seats = new Set([...team.members.map(one => one.name), MANAGER, OFFICE])

    // What a submanager gave that is gone is led by somebody else from now on: before the books forget the seat.
    await modules.strays()

    const gone = [...new Set(host.ledger.open.flatMap(item => [item.from, item.to]).filter(name => !seats.has(name)))]
    const shut = [...new Set(host.ledger.open.flatMap(item => (item.work === undefined || item.work === ONBOARD || isOpenWork(team, item.work) ? [] : [item.work])))]
    const waiting = host.onboardPending.filter(name => seats.has(name))

    for (const [name, child] of children) if (!seats.has(name)) child.stop('stopped')

    for (const name of gone) {
      // As when a member is fired: whoever waits on it is told, so nobody waits on a seat that is gone.
      try {
        await letGo(name, openTo(host.ledger, name), seats)
      } catch (error) {
        trouble(`the notices about ${name} could not be written`, error)
      }

      const pending = { ...host.pending }
      // What the members of a submanager had reported to it, and it had not read, is the manager's: the next plan passes it on.
      const reports = (pending[name] ?? []).filter(env => env.kind === 'report')

      if (reports.length > 0) pending[name] = reports
      else delete pending[name]

      host.pending = pending
      host.ledger = dropSeat(host.ledger, name)
    }

    for (const id of shut) {
      host.ledger = dropWork(host.ledger, id)
      host.pending = Object.fromEntries(Object.entries(host.pending).map(([key, queue]) => [key, queue.filter(env => env.work !== id)]))
      host.outgoing = Object.fromEntries(Object.entries(host.outgoing).map(([key, queue]) => [key, queue.filter(env => env.work !== id)]))
    }

    if (gone.length === 0 && shut.length === 0 && waiting.length === host.onboardPending.length) return

    sys.log(`crew.json changed: closed what was open for ${[...gone, ...shut].join(', ') || 'nobody'}`)
    host.onboardPending = waiting
    if (gone.length > 0) host.directory += 1
    dirty = true
  }

  /**
   * The text of the notice that tells the manager to bring ARCHITECTURE.md up to date: the cards that changed since
   * it was last told, in full, so it needs no tool call to read them. Which ones changed is kept beside the outbox
   * sizes (`synced:<file>` holds the card's stamp at the last notice).
   */
  async function syncNotice(team: CrewFile): Promise<string> {
    const names = team.members.map(one => one.name).filter(name => host.sizes[`card:${name}.json`] !== host.sizes[`synced:${name}.json`])
    const cards = await loadCards(sys, office, names)
    const sizes = { ...host.sizes }

    for (const name of names) {
      const stamp = host.sizes[`card:${name}.json`]

      if (stamp !== undefined) sizes[`synced:${name}.json`] = stamp
    }

    host.sizes = sizes
    dirty = true

    return syncText(names, cards, office, (await sys.real(join(office, 'ARCHITECTURE.md'))) !== undefined)
  }

  /** One envelope read from an outbox (PROTOCOL 5). */
  async function take(owner: string, written: Envelope): Promise<void> {
    // PROTOCOL 22: a submanager's request about the memory is a line of its outbox and no mail. It counts for the cursor alone.
    if (isKeep(written)) {
      if (crew !== undefined) await crewNotes.keep(owner, written, crew)
      host.ledger = { ...host.ledger, seq: { ...host.ledger.seq, [owner]: Math.max(host.ledger.seq[owner] ?? 0, written.n) } }
      dirty = true

      return
    }

    // PROTOCOL 21: whom a report goes to, and which work item an order out of a talk is about, are looked up here.
    const arriving = modules.arriving(owner, written)
    let env = arriving.env
    const refused = admissible(host.ledger, env, arriving.crew)

    dirty = true

    if (refused !== undefined) {
      sys.log(`skipped #${env.id} from ${owner}: ${refused}`)
      host.ledger = { ...host.ledger, seq: { ...host.ledger.seq, [owner]: Math.max(host.ledger.seq[owner] ?? 0, env.n) } }

      return
    }

    arriving.good()

    const team = modules.raised(env, arriving.crew)
    const scope = scopeOf(env)
    const wasPaused = statsOf(host.ledger, scope).paused
    const { open: before } = host.ledger

    host.ledger = fold(host.ledger, env, team, owner)
    host.mail = [...host.mail, { id: env.id, ts: env.ts, from: env.from, to: env.to, kind: env.kind, work: env.work ?? '', first: firstLine(env.text, 80) }].slice(-40)

    // G6: a member's own report, sent in a run that is in progress or was settled in this cycle. One the office wrote
    // in a member's name is not the member's words.
    if (env.kind === 'report' && owner === env.from && findMember(team, owner) !== undefined && (runtime.running[owner] !== undefined || recordsDue.some(one => one.seat === owner))) reported.set(owner, env)

    if (env.kind === 'report' && env.status === 'done' && env.re !== undefined && host.ledger.doneOrders.includes(env.re)) seat(env.from).doneOrder = env.re

    // What follows touches other files (the copy of an order or a report, an attachment's size). The envelope is
    // already in the books, so none of it may stop it from being queued below: a failed write is told and passed.
    try {
      if (env.kind === 'order' && (env.attach?.length ?? 0) > 0) {
        let chars = 0

        for (const rel of env.attach ?? []) chars += (await attachment(rel, env.work, team.policy.maxAttachChars))?.length ?? 0

        // What the frame will really hold: with the worst case an order with two contracts never shares a batch.
        host.sizes = { ...host.sizes, [`att:${env.id}`]: chars }
      }

      if (env.kind === 'order' && env.work !== undefined) await sys.write(paths.order(env.work, env.to, env.id), env.text)
      if (env.kind === 'report' && env.work !== undefined) await sys.write(paths.report(env.work, env.from, env.id), env.text)
    } catch (error) {
      trouble(`the copy of #${env.id} could not be written`, error)
    }

    env = await modules.carried(owner, env, team)

    if (!wasPaused && statsOf(host.ledger, scope).paused) {
      const name = scope.startsWith('day:') ? 'today' : scope

      tell(`pause:${scope}`, `${name}: message budget used up (${budgetOf(team, scope)}) — /crew budget ${name} +20`)
    }

    // Onboarding reports are the office's own business: hiring starts no manager turn by itself.
    if (env.kind === 'report' && env.work === ONBOARD) {
      host.onboardPending = host.onboardPending.filter(name => name !== env.from)

      if (env.status !== 'done') {
        ui.line(`${env.from}: onboarding ${env.status ?? 'ended'} — ${firstLine(env.text, 120)}`)
      }

      return
    }

    // One note about a member's window waits per seat (`takeWindow`). An office that died after it wrote one and before
    // it saved the books writes it again with every turn since: the newer one takes the place of the one before it.
    const about = owner === OFFICE && env.ride === true ? noteOf(env.text)?.seat : undefined

    if (about !== undefined) host.pending = { ...host.pending, [MANAGER]: (host.pending[MANAGER] ?? []).filter(one => one.ride !== true || runtime.submitting.includes(one.id) || noteOf(one.text)?.seat !== about) }

    const atWork = owner === MANAGER ? runtime.managerBusy : owner !== OFFICE && runtime.running[owner] !== undefined
    // A run's last sends are often taken in by the cycle that settles the run: the sender is no longer at work then,
    // but its earlier mail still waits in `outgoing` for the flush further down. What is taken in now goes behind it,
    // or the recipient would read a run's last message first.
    const held = atWork || (host.outgoing[owner]?.length ?? 0) > 0

    push(held ? host.outgoing : host.pending, held ? owner : env.to, env)
    await modules.taken(owner, arriving, env, before)
  }

  /** Which members' sessions are open in another process (PROTOCOL 6 Member runs). */
  async function look(team: CrewFile, exe: string[]): Promise<void> {
    const live = await liveSessions(sys, exe)

    liveAt = now

    if (live === undefined) {
      runtime.elsewhere = undefined
      liveFails += 1

      // Nobody is started while the check fails (two processes on one session fork its history): say so once.
      if (liveFails === 3) tell('live', 'cannot check which sessions are open (`claude agents` fails): no member is started')

      return
    }

    liveFails = 0
    untell('live')

    const elsewhere = team.members.filter(one => live.includes(one.sessionId) && runtime.running[one.name] === undefined).map(one => one.name)

    for (const name of elsewhere) {
      const waiting = host.pending[name]?.length ?? 0

      if (waiting > 0 && sighted.includes(name)) tell(`elsewhere:${name}`, `${name} is open in a terminal: ${waiting} waiting`)
    }

    for (const key of host.told.filter(one => one.startsWith('elsewhere:'))) {
      if (!elsewhere.includes(key.slice('elsewhere:'.length))) untell(key)
    }

    sighted = elsewhere
    runtime.elsewhere = elsewhere
  }

  // -------------------------------------------------------------------------------------------------------------
  // A member's own window (direct talk): its beat, its lines, its script
  // -------------------------------------------------------------------------------------------------------------

  /** A window that was asked for is no longer waited for: it reported, the boss pressed run, or ten minutes passed. */
  function endOpening(name: string): void {
    delete runtime.opening[name]
    untell(`window:${name}`)
  }

  /**
   * Reads each member's beat into `runtime.windows` (with the windows that were asked for and have yet to report),
   * and takes the lines their windows wrote since the last look. One registry read per member and one folder listing; no
   * process. The liveness list (`look`) is another matter and neither touches the other. Never throws.
   */
  async function windowsLook(): Promise<void> {
    try {
      const team = crew

      if (team === undefined) return

      const windows: Runtime['windows'] = {}
      const beats: Record<string, WindowBeat | undefined> = {}
      const said: Record<string, string[]> = {}

      for (const name of Object.keys(runtime.opening)) if (findMember(team, name) === undefined) endOpening(name)

      for (const { name } of team.members) {
        const asked = runtime.opening[name]

        const beat = await readBeat(sys, office, name)

        beats[name] = beat

        // A fresh beat is an open window whatever conversation it names: one the boss cleared there is his window still.
        if (isOpen(beat, now)) {
          windows[name] = 'open'
          if (beat?.later !== undefined) said[name] = beat.later
          if (asked !== undefined) endOpening(name)
          // One that was moved from another session is followed once a turn has ended there (`takeWindow`). Where that
          // other one is not the member's either, the boss cleared and moved it since the last look: the clear comes first.
          const holds = findMember(crew ?? team, name)?.sessionId

          if (beat !== undefined && beat.sessionId !== '' && beat.sessionId !== holds && beat.from !== holds) await follow(name, { sessionId: beat.from ?? beat.sessionId })
        } else if (asked !== undefined && (now - asked >= OPENING_MAX_MS || (beat !== undefined && beat.at >= asked))) {
          // Too long ago, or it came and has gone again between two looks: the seat's mail must not wait for it.
          endOpening(name)
        } else if (asked !== undefined) {
          windows[name] = 'opening'
          if (now - asked >= OPENING_TOLD_MS && platform !== undefined) tell(`window:${name}`, `${name}: no window reported back. Start it by hand: ${join(paths.openDir, scriptFile(name, platform))}`)
        }
      }

      runtime.windows = windows
      saidLater = said

      const files = await sys.list(paths.windowDir)

      for (const { name } of team.members) {
        const entry = files.find(one => one.kind === 'file' && one.name === basename(paths.windowFile(name)))
        const stamp = entry === undefined ? '' : `${entry.size}:${entry.mtimeMs}`

        if (entry === undefined || windowSeen[name] === stamp) continue

        const lines = await readWindow(sys, office, name)

        // There and not readable: not an empty file. The next look reads it again.
        if (lines === undefined) continue

        windowSeen[name] = stamp

        const beat = beats[name]

        await takeWindow(name, lines.filter(line => line.n > (host.windows[name] ?? 0)), windows[name] === undefined || beat?.from === findMember(crew ?? team, name)?.sessionId ? beat : undefined)
      }
    } catch (error) {
      warn('the members’ windows could not be looked at', error)
    }
  }

  /**
   * The boss typed `/clear` in a member's own window (design E20): that session keeps the member's role under a new
   * conversation id, and its beat carries it. The seat takes that id as `clear` gives one. Not while a run of the
   * seat is still to be settled into the old conversation's figures, and never an id another seat holds. What the
   * new conversation has cost so far is not known here (a turn may have ended there already), so the books keep no
   * total of it: its first line's total is the one they go on from. `left`: the seat's record as the conversation
   * before left it, where the books already hold a turn of the new one (G10). A beat that names the member's
   * conversation in `from` is of a window that was moved, and nothing was cleared (`movedWindow`). Never throws.
   */
  async function follow(name: string, { sessionId, from }: Pick<WindowBeat, 'sessionId' | 'from'>, left?: { record: SeatRecord | undefined }): Promise<void> {
    try {
      const team = crew
      const member = team === undefined ? undefined : findMember(team, name)

      if (team === undefined || member === undefined || member.sessionId === sessionId) return
      // Only an id of the shape the engine gives a conversation: the seat is started under it, and the roster keeps it.
      if (!SESSION_ID.test(sessionId)) return
      if (sessionId === team.manager.sessionId || team.members.some(one => one.sessionId === sessionId)) return
      if (runtime.running[name] !== undefined || host.inflight[name] !== undefined || settlements.some(one => one.seat === name)) return

      if (from === member.sessionId) return await movedWindow(team, member, from, sessionId)

      await reseat(team, member, sessionId, true, left)
      say(`${name}: cleared in its window`)
    } catch (error) {
      warn(`the clear in ${name}’s window could not be followed`, error)
    }
  }

  /**
   * A member's own window was moved to another session and a turn has ended there (PROTOCOL 14): it is the same
   * conversation under a new id, with all it has read and cost. The id alone changes in the books, and there is nothing
   * to tell the boss.
   */
  async function movedWindow(team: CrewFile, { name }: Member, from: string, sessionId: string): Promise<void> {
    const stats = seat(name)

    setCrew({ ...team, members: team.members.map(one => (one.name === name ? { ...one, sessionId } : one)) })
    await registerSeat(sys, sessionId, office, name)

    if (stats.harnessSeen?.sessionId === from) stats.harnessSeen = { ...stats.harnessSeen, sessionId }
    if (stats.arrival?.sessionId === from) stats.arrival = { ...stats.arrival, sessionId }
    crewNotes.moved(name, from, sessionId)
    if (toldInWindows.delete(from)) toldInWindows.add(sessionId)

    dirty = true
    await save()
    await forgetSeat(sys, from)
    await syncScripts(name)
  }

  /**
   * G1 for a turn in a member's own window: the turn's own time, and the model it names. The window is started with
   * the flags of the member's runs (`windowArgv`), so the key is the one of the settings as they are now: the line
   * does not say which settings its window was started with. (A window that stayed open across a change of the
   * member's settings is booked with the new key, though it still runs on the old ones.)
   */
  function stampTurn(stats: SeatStats, member: Member, line: WindowLine): void {
    if (!(line.ts > 0) || crew === undefined) return

    stats.lastRequestAt = Math.max(stats.lastRequestAt, line.ts)
    if (line.model !== '') stats.model = line.model
    stats.launchKey = launchKey(effective(crew, member))
  }

  /**
   * The turns the boss had with a member in its own window, in order: the cursor moves, the spend is booked (a line of
   * another month goes to that month's log alone), the conversation's figures are kept, and the conversation is known
   * to exist. Turns that changed files make one note for the manager, which waits for its next turn (`ride`).
   *
   * `closed`: the beat of a window that is not open now (it said that it left, or its beat grew old). A `/clear`
   * typed there while no office looked (the manager's terminal was closed, or the window was closed again inside one
   * look) is followed here: when the window's last line is of a conversation that is not the member's and the beat
   * it left names that same conversation, the seat takes it, with that line's figures. Else the member's next run
   * would resume the conversation he cleared, which holds nothing of what he did afterwards. Both have to say so: a
   * line alone may be one of a conversation the seat has left since (`clear` takes the window's lines first, so that
   * none is found later), a beat alone says nothing of a turn.
   *
   * `closed` is also the beat of an open window that was moved to another session (`from` names the member's
   * conversation). The engine writes the moved conversation to disk with its first turn (measured), so the seat goes
   * over to it with that turn's line and not with the beat: a run of the member could not resume it before.
   */
  async function takeWindow(name: string, left: WindowLine[], beat?: WindowBeat): Promise<void> {
    const member = crew === undefined ? undefined : findMember(crew, name)

    if (member === undefined || left.length === 0) return

    // One conversation under two ids: its lines are all of the one it has now, once a turn has ended under that; until
    // then it is the one before, which alone is on the disk.
    const from = beat?.from
    const under = beat !== undefined && left.some(line => line.sessionId === beat.sessionId)
    const lines = beat === undefined || from === undefined || !under ? left : left.map(line => (line.sessionId === from ? { ...line, sessionId: beat.sessionId } : line))
    const closed: WindowBeat | undefined = beat === undefined || from === undefined || under ? beat : { sessionId: from, at: beat.at, open: beat.open }

    let stats = seat(name)
    let turns = 0
    let last: WindowLine | undefined
    let talked = false
    // G7: what each conversation read of the boss's instructions in these turns, by its id: the latest line says it.
    const read = new Map<string, string>()
    // G9, G10: the conversations these turns say were given what a new one is given.
    const told = new Set<string>()
    // G10: the seat's record before the first of these turns that is of the newest line's conversation: what the
    // conversation before that one left, should the seat be found to have gone over to it (`follow` below).
    const newest = lines[lines.length - 1]
    let before = stats.record
    let into = false

    for (const line of lines) {
      // A conversation the boss started in the window with `/clear` is another one: its total is not this seat's
      // kept one, and only what the turn itself cost is booked.
      // One that was moved is the same conversation, and its total goes on.
      const own = line.sessionId === member.sessionId || (closed?.from === member.sessionId && line.sessionId === closed.sessionId)

      host.windows = { ...host.windows, [name]: line.n }
      book(name, 'window', { at: line.ts, usd: line.usd, ...(own && line.total > 0 ? { total: line.total } : {}), model: line.model, tokensIn: line.in, tokensOut: line.out, count: true })

      // The figures of the seat's own conversation only: a line of the one before a `/clear` typed there says
      // nothing of the one the row shows.
      if (own && line.context > 0) stats.contextTokens = line.context
      if (own && line.window > 0) stats.contextWindow = line.window
      if (own) talked = true
      if (own) stampTurn(stats, member, line)

      // G6: a turn in the window is what the seat last did, whichever conversation it was of.
      stats.record = turnRecord(stats.record, line)

      if (line.sessionId === newest?.sessionId) into = true
      if (!into) before = stats.record
      // G10: a turn of another conversation than the new one the seat holds is one of the conversation before it,
      // read only now: it is part of what that one left.
      if (stats.arrival !== undefined && stats.arrival.sessionId === member.sessionId && !own) stats.arrival = { ...stats.arrival, left: stats.record }

      if (line.harness !== undefined) read.set(line.sessionId, line.harness)
      if (line.arrival === true) {
        told.add(line.sessionId)
        toldInWindows.add(line.sessionId)
      }

      if (line.changed) {
        turns += 1
        last = line
      }
    }

    dirty = true

    if (newest !== undefined && closed !== undefined && newest.sessionId !== member.sessionId && closed.sessionId === newest.sessionId) {
      await follow(name, closed, { record: before })

      // Followed (not an id of another seat's, no run to settle): the books go on from that line's own figures.
      if (crew !== undefined && findMember(crew, name)?.sessionId === newest.sessionId) {
        stats = seat(name)
        if (newest.context > 0) stats.contextTokens = newest.context
        if (newest.window > 0) stats.contextWindow = newest.window
        if (newest.total > 0) stats.sessionUsd = newest.total
        stampTurn(stats, findMember(crew, name) ?? member, newest)
        setCrew({ ...crew, members: crew.members.map(one => (one.name === name ? { ...one, started: true } : one)) })
        dirty = true
      }
    } else if (talked && !member.started && crew !== undefined) {
      // G9: a new hire whose first turn was in its window, and whose window did not say that it handed the service
      // document over: the seat stops being a new hire here, so its first mail is marked to carry it.
      if (!told.has(member.sessionId) && arriving(stats, member) !== undefined && stats.arrival === undefined) arrive(stats, member.sessionId, undefined)

      // A turn ended there, so the conversation exists: its next run resumes it.
      setCrew({ ...crew, members: crew.members.map(one => (one.name === name ? { ...one, started: true } : one)) })
    }

    // G7: the window gave the seat's conversation the boss's instructions itself (no office stands between the boss
    // and his prompt there), and its line says which list. Booked for the conversation the seat holds now, so a run
    // of the office does not head its mail with a list the member has just read.
    const holder = crew === undefined ? undefined : findMember(crew, name)?.sessionId
    const given = holder === undefined ? undefined : read.get(holder)

    if (holder !== undefined && given !== undefined) noteSeen(seat(name), holder, given)
    // G9, G10: the window gave the seat's conversation what a new one is given, and its line says so: the office
    // does not put the two parts at the head of that conversation's next mail again.
    if (holder !== undefined && told.has(holder)) arrived(seat(name), holder)
    // And the same of the memory (PROTOCOL 22).
    if (holder !== undefined) await crewNotes.windowed(name, holder, lines)

    // What he did in the window of the member that changes Crew is not the product's business.
    if (last === undefined || (crew !== undefined && devOf(crew)?.name === name)) return

    try {
      // One note per seat waits: a newer one takes the place of one that has not been handed over, with its turns.
      const waiting = (host.pending[MANAGER] ?? []).filter(env => env.ride === true && !runtime.submitting.includes(env.id) && noteOf(env.text)?.seat === name)
      const before = waiting.reduce((sum, env) => sum + (noteOf(env.text)?.turns ?? 0), 0)

      await appendOutbox(sys, office, OFFICE, 'o', { from: OFFICE, to: MANAGER, kind: 'notice', ride: true, text: noteText(name, before + turns, last) })

      if (waiting.length > 0) host.pending = { ...host.pending, [MANAGER]: (host.pending[MANAGER] ?? []).filter(env => !waiting.includes(env)) }
    } catch (error) {
      warn(`the note about ${name}’s window could not be written`, error)
    }
  }

  /**
   * A member's window script as it should be now: where it lives and its text. `error` when there can be none (the
   * machine cannot be told, `claude` is not found, or a value cannot be written into a `.cmd` file).
   */
  async function scriptOf(team: CrewFile, member: Member): Promise<{ path: string; text: string; platform: Platform } | { error: string }> {
    platform ??= await platformOf(sys)

    if (platform === undefined) return { error: 'cannot tell which kind of machine this is (`uname` fails)' }
    if (claude === undefined) return { error: 'claude not found — set claudePath in crew.json' }

    const exe = claude
    // Laid ready here and not when the window starts: nobody of Crew is there when the boss clicks the script.
    const ready = await kitOf(team, member, 'window', kit => windowArgv({ claude: exe, crew: team, member, pluginRoot, office, kit }).env)

    if ('error' in ready) return ready

    const { argv, env } = windowArgv({ claude: exe, crew: team, member, pluginRoot, office, kit: ready.kit })
    const made = scriptText(platform, { root: member.root, argv, env, sessionId: member.sessionId })

    return 'error' in made ? made : { path: join(paths.openDir, scriptFile(member.name, platform)), text: made.text, platform }
  }

  /**
   * Writes a member's window script when its text is not the one on disk, with what the window is started with (its
   * lists, its settings file, the fullscreen layout in it). The boss can start the script by double click at any time,
   * so it is kept right: written at hire, at a changed setting or right, at the office's start, and before the office
   * starts it itself.
   */
  async function syncScript(team: CrewFile, member: Member): Promise<{ path: string; platform: Platform } | { error: string }> {
    // A script that cannot be written stays the one for the rights before, so it is tried again: in a minute, not at every look.
    scriptAgain[member.name] = (await sys.now()) + SCRIPT_AGAIN_MS

    const rights = JSON.stringify(rightsOf(team, member))
    const script = await scriptOf(team, member)

    if ('error' in script) return script

    await writeScript(sys, script.path, script.text, script.platform)
    scriptRights[member.name] = rights
    delete scriptAgain[member.name]

    return { path: script.path, platform: script.platform }
  }

  /**
   * The office's launcher (design E23), kept right like the members' scripts: at the office's start, when crew.json
   * was read again, and when the manager's conversation changed. An office without a `manager` folder has none: it
   * costs one look at the disk, and the kind of machine is not asked for it. Never throws.
   */
  async function launcher(team: CrewFile): Promise<void> {
    try {
      if (claude === undefined || (await sys.real(join(office, 'manager')))?.kind !== 'dir') return

      platform ??= await platformOf(sys)

      if (platform === undefined) return sys.log('no launcher: cannot tell which kind of machine this is (`uname` fails)')

      const done = await syncLauncher(sys, { office, product: team.product, sessionId: team.manager.sessionId, claude, platform, delivered: origin.delivered, ...pluginFlag(sys, { pluginRoot, ...(origin.source === undefined ? {} : { source: origin.source }) }) })

      if (done !== undefined && 'error' in done) sys.log(`no launcher: ${done.error}`)
    } catch (error) {
      warn('the launcher could not be written', error)
    }
  }

  /** The first reading of what can be assigned, for the scripts that wait for it. */
  function gearFirst(): void {
    if (gearOut !== undefined) return

    asking += 1
    void gearNow().finally(() => {
      // Read or not, the scripts wait no longer.
      gear ??= { ...NO_GEAR, at: now, unread: ['plugin', 'yours', 'session'] }
      scriptsDue = true
      asking -= 1
      cleared()
      kick()
      release()
    })
  }

  /** Every member's script, or the one named. Never throws: a script that cannot be written is said and passed. */
  async function syncScripts(only?: string): Promise<void> {
    for (const member of crew?.members ?? []) {
      if (crew === undefined || (only !== undefined && member.name !== only)) continue

      // What the boss has is read beside the cycle (it starts `claude` once); the scripts that need it follow then.
      if (gear === undefined && hasNames(crew, member)) {
        gearFirst()
        continue
      }

      try {
        const done = await syncScript(crew, member)

        if ('error' in done) sys.log(`no window script for ${member.name}: ${done.error}`)
      } catch (error) {
        warn(`the window script of ${member.name} could not be written`, error)
      }
    }
  }

  /**
   * Starts the terminal with a member's window. Outside the mutex and waited for by nobody: the answer comes from the
   * window itself (its beat). The time limit only tells a start that could not be made.
   */
  async function startTerminal(name: string, argv: string[], script: string): Promise<void> {
    let started = false

    try {
      const before = await sys.now()
      const ran = await sys.exec(argv, { cwd: paths.openDir, timeoutMs: TERMINAL_MS })

      // A call the time limit ended is a terminal that did not come back by itself (Windows: `start` hands the
      // call's pipes on to the window), not one that did not start: the window's beat says whether it came, and the
      // line after 60 s says when it did not.
      started = terminalStarted(ran.code, (await sys.now()) - before, TERMINAL_MS)

      if (!started) sys.log(`no terminal for ${name} (${argv[0] ?? ''}): ${oneLine(ran.stderr, 200) || `exit ${ran.code}`}`)
    } catch (error) {
      sys.log(`no terminal for ${name}: ${String(error)}`)
    }

    if (started) return

    await serial(async () => {
      // The window reported all the same (a terminal program that does not come back by itself), or the wait ended.
      if (runtime.opening[name] === undefined) return

      endOpening(name)

      if (runtime.windows[name] === 'opening') delete runtime.windows[name]

      // A transcript line: a toast and the pane clip, and the path has to be whole.
      ui.line(`${name}: no terminal could be started. Start it by hand: ${script}`)
    }).catch(() => undefined)
    ui.changed()
  }

  /** `/crew talk <name>` and the pane's `open`. */
  function open(name: string): Promise<string> {
    let start: { argv: string[]; script: string } | undefined

    return act(async team => {
      const member = findMember(team, name)

      if (member === undefined) return `no member ${name}`
      if (going.has(name)) return `${name}: its files are being deleted`
      // A run, or one that ended and is not in the books yet: two writers on one conversation fork its history.
      if (runtime.running[name] !== undefined || host.inflight[name] !== undefined || settlements.some(one => one.seat === name)) return `${name} is working: wait, or stop it`

      // At its spend limit a turn in its window would be cut at its first step: raising the limit is the first move.
      if (atLimit(team, host, name)) return limitRefusal(team, name)

      const at = await sys.now()

      if (isOpen(await readBeat(sys, office, name), at)) return `${name}: its window is open`
      if (runtime.opening[name] !== undefined && at - runtime.opening[name] < OPENING_MAX_MS) return `${name}: its window is opening`

      const script = await syncScript(team, member)

      if ('error' in script) return `${name}: no window script: ${script.error}`

      const argv = terminalArgv({ platform: script.platform, name, dir: paths.openDir, script: script.path, custom: team.terminal ?? null })

      // No terminal can be started from here (Linux under Windows): the script's path is the answer.
      if (argv === undefined) return script.path

      untell(`window:${name}`)
      runtime.opening[name] = at
      runtime.windows = { ...runtime.windows, [name]: 'opening' }
      start = { argv, script: script.path }

      return `${name}: opening its window`
    }).then(answer => {
      if (start !== undefined && !retired) void startTerminal(name, start.argv, start.script)

      return answer
    })
  }

  // -------------------------------------------------------------------------------------------------------------
  // Frames
  // -------------------------------------------------------------------------------------------------------------

  /**
   * An attached file's text. Validation already keeps `attach` under `work/<W>/` as written; here the file's real place
   * is checked too and the text is read from that real path, so a link planted in a work folder cannot pull a file from
   * elsewhere into a member's prompt. (The engine has no no-follow read: a link swapped into the real path itself
   * between the check and the read is not caught. It takes write access to the office, which members do not have.)
   */
  async function attachment(rel: string, work: string | undefined, max: number): Promise<string | undefined> {
    if (work === undefined || max <= 0) return undefined

    const home = (await sys.real(office))?.path ?? office
    const real = await sys.real(join(office, rel))

    if (real === undefined || real.kind !== 'file' || !isUnder(join(home, 'work', work), real.path)) return undefined

    const body = await sys.read(real.path)

    return body === undefined ? undefined : clip(body, max)
  }

  async function frameCtx(name: string, batch: Envelope[], team: CrewFile, flags: { again: boolean; cut?: boolean; lost?: { orders: Envelope[] } }): Promise<FrameCtx> {
    const all = [...batch, ...(flags.lost?.orders ?? [])]
    // PROTOCOL 6 Failures: a conversation that starts again has lost the directory with everything else.
    // A new hire reading its own repo has no use for a list of colleagues who have no cards yet: the directory comes
    // with its first real mail.
    const onboarding = batch.length > 0 && batch.every(env => env.kind === 'order' && env.work === ONBOARD)
    const directory = name !== MANAGER && name !== devOf(team)?.name && !onboarding && (flags.lost !== undefined || seat(name).directorySeen !== host.directory)
    const wanted = directory || name === MANAGER ? teamOf(team).map(one => one.name) : [...new Set(all.flatMap(env => env.with ?? []))]
    const cards = await loadCards(sys, office, wanted)
    const files: Record<string, string | undefined> = {}

    for (const env of all) {
      for (const rel of env.attach ?? []) files[rel] ??= await attachment(rel, env.work, team.policy.maxAttachChars)
    }

    return { seat: name, crew: team, ledger: host.ledger, cards, files, directory, again: flags.again, ...(flags.cut === true ? { cut: true } : {}), ...(flags.lost === undefined ? {} : { lost: flags.lost }), ...(name === MANAGER ? { before: await outcomes(team, batch) } : {}) }
  }

  /**
   * What each member whose report is in the batch was refused since the manager was last told (PROTOCOL 19): the lines
   * under its last report there, by the report's id, and what the books say of it once the batch is read. A row counts
   * what is new of it; one that went and came back is new as a whole.
   */
  function refusals(batch: Envelope[]): { after: Record<string, string>; told: Record<string, Record<string, number>> } {
    const reports = batch.filter(env => env.kind === 'report' && env.ride !== true)
    // What a submanager's members were refused stands under its report: the manager reads none of theirs, and only the boss can give what was missing.
    const last = new Map([...reports.flatMap(env => modules.under(env).map(name => [name, env.id] as const)), ...reports.map(env => [env.from, env.id] as const)])
    const after: Record<string, string> = {}
    const told: Record<string, Record<string, number>> = {}

    for (const [name, id] of last) {
      const stats = host.seats[name]
      const rows = stats?.refused ?? []

      if (rows.length === 0 && stats?.refusedTold === undefined) continue

      const fresh = rows.flatMap(row => {
        const before = stats?.refusedTold?.[row.need] ?? 0
        const n = row.n < before ? row.n : row.n - before

        return n > 0 ? [{ ...row, n }] : []
      })
      const line = refusedNote(name, fresh, isTheirs)

      if (line !== '') after[id] = after[id] === undefined ? line : `${after[id]}\n${line}`

      told[name] = Object.fromEntries(rows.map(row => [row.need, row.n]))
    }

    return { after, told }
  }

  /** The boss has a thing of that name: it may be said to the manager's model, whoever wrote the row it stands in. */
  function isTheirs(one: Named): boolean {
    return gear?.items.some(item => item.from !== 'repository' && item.kind === one.kind && (item.name === one.name || serverKey(item.name) === serverKey(one.name))) === true
  }

  /** The rows as the manager's model reads them: what a member was refused stands there in the office's words alone (`plainRow`). */
  function plainRights(rows: readonly RightsRow[]): RightsRow[] {
    return rows.map(row => ({ ...row, refused: row.refused.map(one => plainRow(one, isTheirs)) }))
  }

  /** The manager's conversation holds these lines now. The caller holds the mutex and saves. */
  function toldRefusals(told: Record<string, Record<string, number>>): void {
    for (const [name, rows] of Object.entries(told)) {
      const stats = host.seats[name]

      if (stats === undefined) continue

      // A row the boss answered while the prompt was on its way is new when it comes back.
      const kept = Object.entries(rows).filter(([need]) => stats.refused?.some(row => row.need === need) === true)

      if (kept.length > 0) stats.refusedTold = Object.fromEntries(kept)
      else delete stats.refusedTold

      dirty = true
    }
  }

  /**
   * What came of the wishes the member that changes Crew reports on, by the id of its report: from the store and the
   * live folder, never from the report. A model that believes its change is in would otherwise have the boss told so.
   */
  async function outcomes(team: CrewFile, batch: Envelope[]): Promise<Record<string, string>> {
    const dev = devOf(team)?.name
    const lines: Record<string, string> = {}

    for (const env of batch) {
      if (changer === undefined || env.kind !== 'report' || env.from !== dev || env.work === undefined) continue

      try {
        const line = await changer.about(env.work)

        if (line !== undefined) lines[env.id] = line
      } catch (error) {
        // Not knowing is said too: the report alone would pass for the truth.
        lines[env.id] = unknownLine(env.work)
        sys.log(`what came of ${env.work} could not be read: ${String(error)}`)
      }
    }

    return lines
  }

  /**
   * The member's open orders as envelopes (a conversation was lost, PROTOCOL 6 Failures; or the boss cleared it,
   * design E12): their texts read back from the office's copies, their attachments and cards from the order as the
   * manager wrote it (its outbox of that day). Behind them the asks the seat had read and not answered, each as its
   * asker wrote it: the new conversation has never seen the text of an id it would be nudged about.
   */
  async function openOrders(name: string): Promise<Envelope[]> {
    const orders: Envelope[] = []
    const asks: Envelope[] = []

    for (const item of openTo(host.ledger, name)) {
      if (item.kind !== 'order' || item.work === undefined || item.work === ONBOARD) continue

      const body = await sys.read(paths.order(item.work, name, item.id))
      // Kept by the office where a submanager has to do with it: the one who gave it may be gone, with its outbox.
      const beside = await modules.beside(item.work, name, item.id)
      const sent = (await readOutbox(sys, office, MANAGER, [utcDay(item.ts)])).find(env => env.id === item.id && env.kind === 'order')
      const written: Partial<Envelope> | undefined = beside === undefined ? sent : { ...sent, ...beside }

      orders.push({
        id: item.id,
        n: written?.n ?? 0,
        ts: item.ts,
        from: item.from,
        to: name,
        kind: 'order',
        work: item.work,
        text: body ?? written?.text ?? item.first,
        ...(written?.attach === undefined ? {} : { attach: written.attach }),
        ...(written?.with === undefined ? {} : { with: written.with }),
        ...(written?.said === undefined ? {} : { said: written.said }),
      })
    }

    for (const item of openTo(host.ledger, name)) {
      // A question of its members to a submanager is one too.
      if ((item.kind !== 'ask' && item.kind !== 'escalate') || item.deliveredAt === undefined) continue

      const written = (await readOutbox(sys, office, item.from, [utcDay(item.ts)])).find(env => env.id === item.id && env.kind === item.kind)

      asks.push({ id: item.id, n: written?.n ?? 0, ts: item.ts, from: item.from, to: name, kind: item.kind, ...(item.work === undefined ? {} : { work: item.work }), ...(written?.category === undefined ? {} : { category: written.category }), text: written?.text ?? item.first })
    }

    return [...orders, ...asks]
  }

  // -------------------------------------------------------------------------------------------------------------
  // Runs
  // -------------------------------------------------------------------------------------------------------------

  async function launch(one: Launch): Promise<void> {
    let end: RunEnd
    let directory: number | undefined
    let elsewhere = false
    let started: string | undefined
    let startedBase: string | undefined
    let delivered: { sessionId: string; digest: string } | undefined
    let arrival: { sessionId: string } | undefined
    let core: { commit: string; written: boolean } | undefined
    let noted: Noted | undefined

    try {
      const team = crew
      const member = team === undefined ? undefined : findMember(team, one.seat)

      if (team === undefined || member === undefined || claude === undefined) throw new Error('cannot start: the seat or claude is gone')

      // Step 7, part B: what this mail carries for a sync of the member's core and for the branches of its orders.
      // Git is asked here, before the office checks which sessions are open: that check stays the last thing
      // before the start.
      const cored = one.compact ? undefined : await coreMailFor(team, member, one.batch)

      if (cored?.sync !== undefined) core = cored.sync
      // A run that was planned for a sync alone carries nothing without the sync's text: it is not started, and
      // settles as a run that failed (a wait that grows, and after six tries the seat waits for the boss).
      if (!one.compact && one.batch.length === 0 && cored?.text === undefined) throw new Error('the sync could not be written into a mail')

      // What the seat is given of the memory, read here for the same reason (PROTOCOL 22).
      noted = one.compact ? undefined : await crewNotes.forRun(member)

      // A run of the member that changes Crew works on one wish, in a clone that stands ready for it. Git is asked here
      // too, for the same reason.
      const wish = member.dev === true ? one.batch.find(env => env.work !== undefined)?.work : undefined
      const notes = wish === undefined ? [] : await readied(team, member, wish)

      // PROTOCOL 19: what this start has of the boss's skills, servers and plugins, and its settings file. Before the
      // check of the open sessions too: it may copy files and start `claude` once. Without it the member is not started.
      const exe = claude
      const flags = { claude: exe, crew: team, member, pluginRoot, office, ...(wish === undefined ? {} : { change: wish }) }
      const ready = await kitOf(team, member, 'run', kit => launchArgv({ ...flags, fresh: false, kit }).env)

      if ('error' in ready) throw new Error(ready.error)

      const mine = reachesRemote(ready.rights) ? await hostFor(member) : undefined

      // Right before the spawn: two processes on one session id fork its history.
      const live = await liveSessions(sys, claude)

      if (live === undefined || live.includes(member.sessionId)) {
        elsewhere = true
        throw new Error('open elsewhere')
      }

      const stats = seat(one.seat)
      const fresh = !member.started || stats.fresh === true
      // G7: a seat the boss has instructions for is asked to keep them through the summary.
      let input = stdinLine(compactPrompt(instructionsFor(harnessFor(member), one.seat).length > 0))

      if (!one.compact) {
        // A conversation that starts again after its transcript was lost, or the first run after the boss cleared the
        // seat: neither has been told what is open to it.
        const lost = (member.started && stats.fresh === true) || stats.cleared === true ? { orders: (await openOrders(one.seat)).filter(env => wish === undefined || env.work === wish) } : undefined
        // The roster and the cards as this frame shows them. A card that changes while the member runs is news to it
        // afterwards: what it has seen is the directory of now, not the one of the moment its run is settled.
        const shown = host.directory
        // Its last run was stopped at the spend limit with this mail in it (the rule `again` follows for a failed run).
        const cut = stats.cut === 'limit' && one.batch.some(env => (stats.lastBatch ?? []).includes(env.id))
        const ctx = await frameCtx(one.seat, one.batch, team, { again: one.again, ...(cut ? { cut } : {}), ...(lost === undefined ? {} : { lost }) })
        // G7: the boss's instructions head the mail, whole, when this conversation has not read them as they are
        // now; a seat whose last one was dropped is told so. Taken as the frame is written: what he changes while
        // the run goes on is news to it afterwards.
        // Not before the office has read its copy: an empty list that only means "not read yet" would tell the seat
        // that he took them back.
        // And, the same way, what the boss lets it do beyond work in its own folder (PROTOCOL 19).
        const may = rightsText(ready.rights, { own: member.kind === 'service' && member.worktree === undefined ? 'crew/' : branchPrefix(one.seat), ...(mine === undefined ? {} : { host: mine }), ...(member.kind === 'custom' ? { desk: true } : {}) })
        const due = harnessLoaded ? harnessDelivery(harnessFor(member), one.seat, seenBy(stats, member.sessionId), may) : undefined

        if (due !== undefined) delivered = { sessionId: member.sessionId, digest: due.digest }

        // G9, G10: the first mail of a new conversation carries what the conversation before it left and the
        // seat's service document, each as far as there is one. Both are read here, from the books and from the
        // file, and no model is asked. The same mail again after a run that failed: the mark leaves the books only
        // where the run ended well. A compaction is no mail, and a conversation that is compacted is not new.
        //
        // not run: no first mail of a new conversation was ever read by a real model (the tests read the frame on
        // the machine in memory).
        const first = arriving(stats, member)
        // (A submanager's document, as every custom member's, is none of these: it stands in what it is given of the memory.)
        const path = member.dev === true ? undefined : serviceDocPath(office, member)
        const parts = first === undefined ? {} : { left: first.left === undefined ? '' : leftText(first.left, zone(first.left.at)), doc: path === undefined ? '' : docSection(await readServiceDoc(sys, office, member), team.policy.maxAttachChars, path) }

        if (first !== undefined) arrival = { sessionId: member.sessionId }

        directory = ctx.directory ? shown : undefined
        input = stdinLine(renderBatch(one.batch, { ...ctx, ...(due === undefined ? {} : { harness: due.text }), ...parts, ...(noted === undefined ? {} : { memory: noted.text }), ...(cored?.text === undefined ? {} : { sync: cored.text }), ...(cored === undefined || Object.keys(cored.after).length === 0 ? {} : { after: cored.after }), notes }))
      }

      const { argv, env } = launchArgv({ ...flags, fresh, kit: ready.kit })

      // The settings as this run takes them: the boss may change them while it runs, and the books keep the key of
      // the run that really answered (G1).
      started = launchKey(effective(team, member))
      // And the base it was told: a run with another base reads nothing of what this one caches.
      startedBase = member.worktree === undefined ? undefined : (member.base ?? '')

      // Another office took the folder while this run was being prepared (PROTOCOL 1), a newer load of the code
      // included: the run is that office's to start.
      await outdated()
      // The same end for a wish he took back meanwhile (`shut` found no process to stop yet).
      if (!hostLoaded || (wish !== undefined && crew !== undefined && workOf(crew, wish)?.closedAt !== null)) throw new Error('stopped')

      // Git, the look at what can be assigned and the copies of skills took their time, and the boss may have let the
      // member go or changed what it may do meanwhile. A start with the lists and the login of before is not made: the
      // next look starts it with those of now, which also lays the kit anew that this one may have written over.
      const still = crew === undefined ? undefined : findMember(crew, one.seat)

      if (still === undefined) await dropKit(sys, office, one.seat)
      if (crew === undefined || still === undefined || going.has(one.seat) || JSON.stringify(rightsOf(crew, still)) !== JSON.stringify(rightsOf(team, member))) throw new Error('stopped')

      sys.log(`run ${one.seat} ${argv.join(' ')}`)
      ran[one.seat] = kitFile(rightsOf(team, member), ready.file.hosts)

      const handle = startRun(sys, {
        argv,
        env,
        cwd: member.root,
        input,
        pluginName: PLUGIN,
        onActivity: line => {
          const running = runtime.running[one.seat]

          if (running !== undefined) {
            running.activity = line
            ui.changed()
          }
        },
        onAnswer: () => {
          // What this run's first request wrote can be read now: the runs a cold start held back may go (see `cold`).
          answered.add(one.seat)
          kick()
        },
        onToolResult: () => {
          // A tool result may be a send: look at the outboxes, at most once a second.
          if (toolKick) return

          toolKick = true
          // A wait the engine cancels (a hot reload) ends here: this office is being replaced.
          void sys.sleep(1000).then(
            () => {
              toolKick = false
              kick()
            },
            () => undefined,
          )
        },
      })

      children.set(one.seat, handle)
      end = await handle.done
    } catch (error) {
      end = failedEnd(error instanceof Error ? error.message : String(error))
    }

    children.delete(one.seat)
    settlements.push({ seat: one.seat, batch: one.batch, end, compact: one.compact, directory, elsewhere, ...(one.asked === true ? { asked: true } : {}), ...(started === undefined ? {} : { launchKey: started }), ...(startedBase === undefined ? {} : { launchBase: startedBase }), ...(delivered === undefined ? {} : { harness: delivered }), ...(arrival === undefined ? {} : { arrival }), ...(core === undefined ? {} : { core }), ...(noted === undefined ? {} : { notes: noted }) })
    kick()
  }

  /** The boss's harness as this member has it. */
  function harnessFor(member: Member): Harness {
    return member.dev === true ? byName(harness) : harness
  }

  /**
   * The clone of the member that changes Crew, made ready for a wish, and what it has to know about it before it
   * begins. Rejects with the reason when the clone cannot be had: the run then settles as one that failed.
   */
  async function readied(team: CrewFile, member: Member, wish: string): Promise<string[]> {
    if (changer === undefined || deps.change === undefined) throw new Error('Crew cannot be changed in this session')

    const unready = await changer.ready()

    if (unready !== undefined) throw new Error(`Crew cannot be changed here: ${unready}`)

    // The engine lays its declarations into the folder it loaded Crew from.
    const clone = await deps.change.code.clone(devClone(member), { wish: wishName(team, wish), types: join(pluginRoot, '.claude-plugin', 'types') })

    if ('error' in clone) throw new Error(clone.error)

    return [...(clone.left.length === 0 ? [] : [leftNote(clone.left)]), ...changer.told()]
  }

  /**
   * Nothing a member's first request could be read from is in the provider's cache: no run of the team ended within
   * the last 55 minutes (the cache lives an hour), and no run in progress has got an answer yet. Members started in
   * the same instant each write the same 5,900 tokens (measured: three members, 80 to 260 ms apart, none read a byte
   * of the others'); when one goes first, the rest read them at a twentieth of the price. The wait is the time to its
   * first answer, about two seconds, and never more than ten.
   */
  function cold(team: CrewFile): boolean {
    const dev = devOf(team)?.name
    const warm = teamOf(team).some(one => {
      const at = host.seats[one.name]?.lastRunAt ?? 0

      return at > 0 && now - at < WARM_MS
    })

    return !warm && Object.entries(runtime.running).every(([name, run]) => name === dev || run.compact || (!answered.has(name) && now - run.startedAt < STAGGER_MS))
  }

  /**
   * One look at the moment the hold of a cold start runs out. The timer alone may be in the middle of a 15 s sleep
   * (the office was idle), and a first run that gets no answer raises no event: without this the others started at
   * the timer's next look, up to 15 s later.
   */
  function wakeAtCap(): void {
    if (capWake) return

    const dev = crew === undefined ? undefined : devOf(crew)?.name
    const first = Math.min(...Object.entries(runtime.running).flatMap(([name, run]) => (run.compact || name === dev ? [] : [run.startedAt])), now)

    capWake = true
    // A wait the engine cancels (a hot reload) ends here: this office is being replaced.
    // Rung a moment early, the next pass holds again and sets it anew for what is left.
    void sys.sleep(Math.max(0, first + STAGGER_MS - now)).then(
      () => {
        capWake = false
        kick()
      },
      () => {
        capWake = false
      },
    )
  }

  /**
   * Ends what these seats' runs left running (a server started for a colleague's check). A seat with a run in
   * progress is the caller's to leave out. Never rejects.
   */
  async function sweep(sessionIds: string[]): Promise<void> {
    // The marks these carry are the new office's (`retire`).
    if (retired) return

    try {
      const ended = await endLeftovers(sys, sessionIds)

      if (ended > 0) sys.log(`ended ${ended} process(es) members left running`)
    } catch (error) {
      sys.log(`could not end leftover processes: ${String(error)}`)
    }
  }

  function failed(name: string, error: string, batch: string[]): void {
    const stats = seat(name)

    stats.attempts += 1
    stats.lastError = error
    // What that run carried goes again; mail that comes later is not "sent again".
    stats.lastBatch = batch
    runtime.retryAt[name] = now + retryDelay(stats.attempts, (crew as CrewFile).policy)
    dirty = true

    if (stats.attempts === 3) tell(`fail:${name}`, `${name} failed 3 times: ${error}`)

    // A run that fails after the model has worked costs tokens each time. Six in a row (about an hour and a half)
    // and the seat waits for the boss instead of trying every 30 minutes for as long as the terminal is open.
    if (stats.attempts >= MAX_ATTEMPTS && stats.hold === undefined) {
      stats.hold = error
      tell(`hold:${name}`, `${name} cannot run: ${error}`)
    }
  }

  /** What a run that ended changes (docs/HOST.md Settlement). */
  async function settle(done: Settlement): Promise<void> {
    const team = crew

    if (team === undefined) return

    const stats = seat(done.seat)
    const end = done.end
    const inflight = { ...host.inflight }
    // The batch was the run's prompt: the member's model read it when the run started (PROTOCOL 6 Obligations 1 asks
    // whether an ask of its own was sent after an item was delivered).
    const readAt = runtime.running[done.seat]?.startedAt ?? now

    // Asked for while it ran: noted on the settlement, which outlives the running entry when it is applied again.
    if (runtime.running[done.seat]?.asked === true) done.asked = true

    delete runtime.running[done.seat]
    delete inflight[done.seat]
    host.inflight = inflight
    host.compacting = host.compacting.filter(name => name !== done.seat)
    dirty = true

    // Step 7, part B: the record of a sync that was sent with this run. With a result only where the run ended well
    // and was not cut at the spend limit; at every other end the sync is ordered again. A compaction carries none.
    if (!done.compact) settleCore(done, !done.elsewhere && end.ok && !(limitOf(team, done.seat) !== null && end.text.trim() === LIMIT_CUT))

    if (done.elsewhere) {
      runtime.elsewhere = runtime.elsewhere === undefined ? undefined : [...new Set([...runtime.elsewhere, done.seat])]
      liveAt = now

      if (done.asked === true) say(`${done.seat}: not compacted: ${oneLine(end.error ?? 'open elsewhere', 120)}`)

      return
    }

    // PROTOCOL 10 Spend. What the run spent is booked whatever became of it: a failed run that reported a cost was
    // paid for too. A compaction is a run with a price of its own (one summarising call per finished order); it has
    // no batch, so its seat alone is charged. A mail run's cost is split evenly over the works of its batch. Booked
    // once: a settlement that throws further down is applied again, and must not add its cost a second time.
    if (done.booked !== true) {
      done.booked = true

      // A conversation this run started anew (its transcript was lost) counts from nothing. Only here, where the
      // run shows that it did start: by its result, or by the init of a run that was cut off later (the CLI took
      // `--session-id`, so the new conversation is there, and what the run spent in it is found by the next total).
      // A start that is refused prints nothing: a transcript that could not be read for a moment is the old
      // conversation still, and its whole history would be booked as unseen.
      if (stats.fresh === true && (end.sessionUsd > 0 || end.model !== '')) stats.sessionUsd = 0

      book(done.seat, done.compact ? 'compact' : 'run', {
        at: now,
        usd: end.costUsd,
        ...(end.sessionUsd > 0 ? { total: end.sessionUsd } : {}),
        works: done.compact ? [] : [...new Set(done.batch.map(env => env.work).filter((work): work is string => work !== undefined))],
        model: end.model,
        tokensIn: end.tokensIn,
        tokensOut: end.tokensOut,
        count: end.ok,
      })

      // What Claude Code itself refused in the run, by the tool's name alone: a command may hold what is nobody's to read.
      const denied = findMember(team, done.seat)

      if (denied !== undefined && end.denials.length > 0) noteRefused(team, denied, end.denials.map(one => ({ at: now, need: 'claude', what: oneLine(one.split(':')[0] ?? '', 60) })))

      // G6: what the seat last did is written behind this cycle's ingest (`noteRecord`), for a mail run that ended
      // well or whose model answered at all. A run that never reached its model did nothing. The text of a run
      // that failed is the engine's error, not the member's last words.
      // A run whose mail was a sync alone worked on no order: it is not written down as work on one.
      if (!done.compact && (end.ok || end.answeredAt > 0)) recordsDue.push({ seat: done.seat, batch: done.batch, text: end.ok ? end.text : '', since: readAt, at: now, ...(done.batch.length === 0 && done.core !== undefined ? { syncAlone: true } : {}) })
    }

    // The window is the model's, whatever became of the run. A result that names none leaves the one that is known.
    if (end.contextWindow > 0) stats.contextWindow = end.contextWindow

    // G1: when the seat's model last answered, and what that run was. A mail run: the arrival of its last own answer
    // in the stream, whatever became of the run afterwards (one that hangs in a command is settled up to 45 minutes
    // later). A compaction shows no answer in its stream: it made its request when it ended well. A run that reached
    // no model leaves every figure as it was.
    const answeredAt = done.compact ? (end.ok ? now : 0) : end.answeredAt

    if (answeredAt > 0) {
      stats.lastRequestAt = answeredAt
      if (end.model !== '') stats.model = end.model
      if (done.launchKey !== undefined) stats.launchKey = done.launchKey
      if (done.launchBase !== undefined) stats.launchBase = done.launchBase
      // Only a result that names what its own conversation wrote says which lifetime the account's entries get: a
      // compaction names nothing there (its own request wrote five-minute entries in the recorded compaction of an
      // account whose runs write one-hour ones, so it says nothing of the account).
      if (end.cacheWrite.short + end.cacheWrite.long > 0) stats.cacheShort = end.cacheWrite.long === 0
    }

    if (!done.compact) await costless(team, done.seat, readAt)

    if (done.compact) {
      if (end.ok) {
        // The engine's count of what a compaction kept (`post_tokens`) is of the messages alone: the system prompt and
        // the tools are not in it (measured, five compactions of members: 1,568 to 6,821 counted where the next
        // request weighed 11,982 to 21,592). What the conversation weighed at its first request is added, so the row
        // does not read 1% for a conversation that is at 5%; never more than it weighed before the compaction. A
        // seat the books have no first request of (cleared, or compacted, and not run since) keeps the engine's count.
        const kept = end.compacted === undefined ? undefined : end.compacted.post + stats.baseline

        if (kept !== undefined && end.compacted !== undefined) stats.contextTokens = end.compacted.pre > 0 ? Math.min(end.compacted.pre, kept) : kept
        else if (end.contextTokens > 0) stats.contextTokens = end.contextTokens
        // The engine's own count of what it kept leaves out what it puts back afterwards (the files last read): the
        // next run's first request says what the conversation really weighs, and growth is measured from there.
        stats.baseline = 0
        // G7: what the summary kept of the boss's instructions is not known: the seat reads them again with its next mail.
        blurSeen(stats)
      } else {
        sys.log(`compaction of ${done.seat} failed: ${end.error ?? 'no result'}`)
      }

      await crewNotes.ended({ seat: done.seat, sessionId: findMember(team, done.seat)?.sessionId ?? '', since: readAt, ok: end.ok, read: false, compacted: end.ok })

      // The boss asked for this one himself: he is told how it ended (design E10). Last, and nothing above throws
      // after it: a settlement that is applied again does not say it twice.
      if (done.asked === true) {
        const percent = percentOf(team, done.seat)

        say(end.ok ? `${done.seat}: compacted${percent === null ? '' : `, ${percent}%`}` : `${done.seat}: not compacted: ${oneLine(end.error ?? 'no result', 120)}`)
      }

      return
    }

    // What the run's conversation holds of the memory now (PROTOCOL 22). Before the books of a lost one are emptied below.
    await crewNotes.ended({ seat: done.seat, sessionId: findMember(team, done.seat)?.sessionId ?? '', since: readAt, ok: end.ok, read: end.answeredAt > 0, compacted: end.compacted !== undefined, ...(done.notes === undefined ? {} : { noted: done.notes }) })

    if (end.ok) {
      const ids = new Set(done.batch.map(env => env.id))
      const member = findMember(team, done.seat)
      // The mod ended this run between two steps: the seat's spend limit was reached, and its last words are the
      // office's. Only for a seat that has a limit: a model that repeats the line it finds in its own conversation
      // has finished a run like any other.
      const limit = limitOf(team, done.seat)
      const cut = limit !== null && end.text.trim() === LIMIT_CUT

      if (cut) {
        // The work is not finished: the batch stays and goes again, read once already (as after a failed run).
        host.ledger = handed(host.ledger, done.batch, done.seat, readAt)
        stats.cut = 'limit'
        stats.lastBatch = [...ids]

        // Cut means stopped, whatever the arithmetic says (and whoever wrote the text): a seat the books still
        // found below its limit would be started again at once, and cut again. Not when the boss set the limit
        // after this run began: the cut was by the one before it.
        if ((limitSetAt[done.seat] ?? -1) <= readAt && (host.spend.seats[done.seat] ?? 0) < limit) host.spend = { ...host.spend, seats: { ...host.spend.seats, [done.seat]: limit } }
      } else {
        host.pending = { ...host.pending, [done.seat]: (host.pending[done.seat] ?? []).filter(env => !ids.has(env.id)) }
        host.ledger = deliver(host.ledger, done.batch, done.seat, readAt)
        delete stats.cut
        delete stats.lastBatch
      }

      stats.runs += 1
      stats.lastRunAt = now
      stats.attempts = 0
      stats.fresh = false
      // The new conversation has read what is open to it: only here, where the run that told it succeeded.
      delete stats.cleared
      delete stats.lastError
      delete stats.hold
      delete runtime.retryAt[done.seat]
      flips[done.seat] = 0

      if (end.contextTokens > 0) stats.contextTokens = end.contextTokens
      if (stats.baseline === 0 && end.firstContext > 0) stats.baseline = end.firstContext
      if (done.directory !== undefined) stats.directorySeen = done.directory
      // G7: the conversation has read the boss's instructions that headed this run's mail: only here, where the run
      // that carried them ended well. (After a run that failed they head the mail again.)
      if (done.harness !== undefined) noteSeen(stats, done.harness.sessionId, done.harness.digest)
      // G9, G10: the same for what a new conversation is given: its first mail was read, it is new no longer.
      if (done.arrival !== undefined) arrived(stats, done.arrival.sessionId)
      // The engine compacted the conversation in the middle of this run: the rest of the run went on from a summary.
      if (end.compacted !== undefined) blurSeen(stats)
      if (member !== undefined && !member.started) setCrew({ ...team, members: team.members.map(one => (one.name === done.seat ? { ...one, started: true } : one)) })

      if (end.denials.length > 0) ui.line(`${done.seat}: denied — ${end.denials.join(', ')}`)

      untell(`hold:${done.seat}`)
      untell(`fail:${done.seat}`)

      return
    }

    // The batch goes again, but the member may have read it and written mail before the run failed.
    host.ledger = handed(host.ledger, done.batch, done.seat, readAt)
    // G7: the model answered before the run failed, so the conversation holds what headed the mail: it is read again,
    // and where the boss takes it back first, the member is told so.
    if (done.harness !== undefined && done.harness.digest !== '' && end.answeredAt > 0) noteSeen(stats, done.harness.sessionId, harnessForgotten(done.harness.digest))
    // G7: a run that failed after the engine compacted its conversation leaves a summary behind all the same.
    if (end.compacted !== undefined) blurSeen(stats)

    // The boss ended it himself (halt): the seat is already paused and nothing failed.
    if (end.error === 'stopped') return

    // One line: the tail of a child's stderr can span several.
    const error = oneLine(end.error ?? 'failed', 200)
    const move = failureMove(end)
    const flipped = (flips[done.seat] ?? 0) + 1

    if ((move === 'fresh' || move === 'resume') && flipped <= 3) {
      flips[done.seat] = flipped

      if (move === 'fresh') {
        stats.fresh = true
        // The conversation is gone: the one that starts in its place has made no request (G1), and has read nothing
        // of the boss's instructions (G7).
        unstamp(stats)
        unseen(stats)
        crewNotes.forget(done.seat)

        // G9, G10: the conversation that starts in its place is a new one, and is told what the lost one left. One
        // that was new already (its first run never got as far as a conversation) keeps what it is to be told, and
        // a new hire that never had a conversation has nothing left.
        const lost = findMember(team, done.seat)

        if (lost !== undefined && lost.started && stats.arrival?.sessionId !== lost.sessionId) arrive(stats, lost.sessionId, stats.record)

        // A compaction the boss asked for while this run was on its way has nothing left to compact.
        if (runtime.compactAsked[done.seat] === true) {
          delete runtime.compactAsked[done.seat]
          say(`${done.seat}: not compacted: ${oneLine(error, 120)}`)
        }
      } else {
        // "already in use": the conversation is there. A seat still marked for a new start (its conversation was
        // lost, and the run that started it again was cut off) would otherwise be started with --session-id for good.
        stats.fresh = false

        // G9: a new hire whose first run was cut off after it had made the conversation stops being known as a new
        // hire here, and its first mail has not been read: the mark keeps the service document due.
        const hired = findMember(team, done.seat)

        if (hired !== undefined && stats.arrival === undefined && arriving(stats, hired) !== undefined) arrive(stats, hired.sessionId, undefined)

        setCrew({ ...team, members: team.members.map(one => (one.name === done.seat ? { ...one, started: true } : one)) })
      }

      return
    }

    if (move === 'hold') {
      const owes = openTo(host.ledger, done.seat)
      const waiting = owes.map(item => `#${item.id} ${item.kind} from ${item.from}`)
      // Whoever gave it work: that is the manager, but for the work a submanager gave.
      const givers = modules.owedBy(owes.filter(item => item.kind === 'order')).map(one => one.giver)

      stats.hold = error
      tell(`hold:${done.seat}`, `${done.seat} cannot run: ${error}`)

      try {
        for (const to of givers.length === 0 ? [MANAGER] : givers) await appendOutbox(sys, office, OFFICE, 'o', {
          from: OFFICE,
          to,
          kind: 'notice',
          urgent: true,
          text: `${done.seat} cannot run: ${error}.${waiting.length === 0 ? '' : ` Waiting on it: ${waiting.join(', ')}.`}`,
        })
        again = wrote = true
      } catch (failure) {
        trouble(`the notice about ${done.seat} could not be written`, failure)
      }

      return
    }

    failed(done.seat, error, done.batch.map(env => env.id))
  }

  /**
   * G6: what a seat last did, written where its run was settled and with no model call. Under the mutex, behind the
   * ingest of the cycle that settled the run, so the run's last report is in the books.
   *
   * `task` is the order the run worked on: the one its last report answers; without a report, the newest order of
   * its batch; without that, the newest order the seat has read and that is still open (a run that was woken by a
   * colleague's reply works on the order it already had). `last`: `lastOf`. Git's words are asked for outside the
   * mutex (`gitWords`) and come a moment later; until then, and for a custom member, which has no repository, the
   * record has none. Never throws.
   */
  async function noteRecord(team: CrewFile, due: RecordDue): Promise<void> {
    try {
      const member = findMember(team, due.seat)
      const report = reported.get(due.seat)

      reported.delete(due.seat)

      if (member === undefined) return

      const sent = report !== undefined && report.ts >= due.since ? report : undefined

      // Step 7, part B: the onboarding run was settled and its report says done: the commit its folder stands on
      // becomes a mark of its core.
      if (sent?.work === ONBOARD && sent.status === 'done' && member.kind === 'service' && member.worktree !== undefined) void coreOnboarded(due.seat, member.worktree)
      if (due.syncAlone === true) return
      const read = openTo(host.ledger, due.seat)
        .filter(item => item.kind === 'order' && item.deliveredAt !== undefined)
        .sort((a, b) => b.ts - a.ts)[0]
      let order: Pick<Envelope, 'work' | 'text'> | undefined

      if (sent?.re !== undefined) {
        // The office's own copy of the order the report answers: by then a `done` report has closed the item.
        const copy = due.batch.find(env => env.kind === 'order' && env.id === sent.re)?.text ?? (sent.work === undefined || sent.work === ONBOARD ? undefined : await sys.read(paths.order(sent.work, due.seat, sent.re)))

        order = { ...(sent.work === undefined ? {} : { work: sent.work }), text: copy ?? host.ledger.open.find(item => item.id === sent.re)?.first ?? '' }
      }

      order ??= [...due.batch].reverse().find(env => env.kind === 'order') ?? (read === undefined ? undefined : { ...(read.work === undefined ? {} : { work: read.work }), text: read.first })

      const record: SeatRecord = { at: due.at, task: taskOf(order, wishOf(crew, due.seat, order)), last: lastOf(sent?.text, due.text), branch: '', commit: '', files: null, names: [] }

      seat(due.seat).record = record
      dirty = true

      if (member.kind !== 'custom') void gitWords(due.seat, record, member.root)
    } catch (error) {
      warn(`what ${due.seat} last did could not be noted`, error)
    }
  }

  /**
   * Git's words for a record (G6): asked outside the mutex (git is not fast enough to stand under it), written under
   * it. A record that is no longer the seat's by then (a second run was settled, a turn of its window was booked) is
   * left as it is: its own words are on their way, or were its line's. Never rejects.
   */
  async function gitWords(name: string, record: SeatRecord, folder: string): Promise<void> {
    asking += 1

    try {
      const words = await stateOf(sys, folder)

      await serial(async () => {
        const stats = host.seats[name]

        // Another office took the folder meanwhile, or this one was stopped: the books are not this one's to write.
        if (words === undefined || stopped || !hostLoaded || stats === undefined || stats.record !== record) return

        stats.record = { ...record, ...words }
        // G10: a conversation that ended in this moment left this record, and git's words belong to it.
        if (stats.arrival?.left === record) stats.arrival = { ...stats.arrival, left: stats.record }
        dirty = true
        await save()
        ui.changed()
      })
    } catch (error) {
      sys.log(`git's words about ${name} could not be noted: ${String(error)}`)
    } finally {
      asking -= 1
      cleared()
      release()
    }
  }

  /**
   * Hands the manager's batch to its model. Outside the cycle; its result is applied under the mutex.
   *
   * G7: the hand-over is headed with the boss's instructions for the manager when its conversation has not read them
   * as they are now, as a member's mail is. Not as context beside the prompt, the way they ride a prompt of the
   * boss's own: the engine sends a prompt a mod submits past every hook except that mod's own, so whether this
   * mod's own `prompt.submit` hook sees its hand-over depends on which hook the call was made from, and a block put
   * beside the prompt there may never arrive. In the frame's own text it arrives either way, and only once.
   *
   * not run: which of the two happens in a real session was never looked at, and neither was a manager's model
   * reading the block at the head of a hand-over.
   */
  async function handOver(batch: Envelope[]): Promise<void> {
    let entered = true
    let delivered: { sessionId: string; digest: string } | undefined
    let told: Record<string, Record<string, number>> = {}
    let noted: Noted | undefined

    try {
      const team = crew

      if (team === undefined) throw new Error('no crew')

      const refused = refusals(batch)
      const ctx: FrameCtx = { ...(await frameCtx(MANAGER, batch, team, { again: false })), after: refused.after }

      told = refused.told

      const id = await deps.sessionId()
      const due = instructed(id)

      if (due !== undefined) delivered = { sessionId: id, digest: due.digest }

      // And what the manager is given of the memory, in the frame for the same reason.
      noted = await crewNotes.forManager(id)

      // The folder went to another office while the mail was put together, a newer load of the code included: it is
      // that office's to hand over, and it would come twice. (The session may stand in another conversation by now,
      // too: an office that was stopped hands it nothing.)
      await outdated()

      if (stopped || !hostLoaded) entered = false
      else {
        await deps.submit(renderBatch(batch, { ...ctx, ...(due === undefined ? {} : { harness: due.text }), ...(noted === undefined ? {} : { memory: noted.text }) }))
        handFails = 0
        handAt = 0
        untell('handover')
      }
    } catch (error) {
      entered = false
      handFails += 1
      // The whole queue of the manager is behind one prompt: 30 s, 5 min, then every 30 min, and the boss is told.
      handAt = (await sys.now()) + retryDelay(handFails, (crew as CrewFile).policy)
      sys.log(`manager delivery failed: ${String(error)}`)

      if (handFails === 3) tell('handover', `mail for the manager cannot be handed over: ${oneLine(error instanceof Error ? error.message : String(error), 120)}`)
    }

    await serial(async () => {
      runtime.submitting = []

      // Another office took the folder while the prompt was on its way: the books are not this one's to write.
      if (!entered || !hostLoaded) return

      const ids = new Set(batch.map(env => env.id))

      host.pending = { ...host.pending, [MANAGER]: (host.pending[MANAGER] ?? []).filter(env => !ids.has(env.id)) }
      host.ledger = deliver(host.ledger, batch, MANAGER, await sys.now())
      // Only here, where the prompt entered: a hand-over the engine refused has told the conversation nothing.
      if (delivered !== undefined) noteSeen(seat(MANAGER), delivered.sessionId, delivered.digest, true)
      if (noted !== undefined) await crewNotes.entered(noted)
      toldRefusals(told)
      dirty = true
      await save()
    })
    ui.changed()
    release()

    // A failed hand-over is tried again by the timer, not at once.
    if (entered) kick()
  }

  // -------------------------------------------------------------------------------------------------------------
  // The manager model's tools
  // -------------------------------------------------------------------------------------------------------------

  function send(input: Record<string, unknown>, his = false, typed: readonly string[] = []): Promise<string> {
    return act(async team => {
      const draft = draftOf(MANAGER, input)

      // An answer to its own question needs no name. A wish has a tool of its own: that one makes sure the boss typed it.
      if (draft.to !== undefined && draft.to === devOf(team)?.name && draft.kind !== 'reply' && draft.kind !== 'bounce') return `${NOT_SENT}a wish about Crew goes through the tool change.`

      const sent = await posted(team, draft, his)

      // Before the office takes the order in: what they typed goes along with it to a submanager.
      if (his && typeof sent !== 'string' && sent.kind === 'order' && sent.work !== undefined) await modules.addWords(sent.work, typed, sent.ts)

      return typeof sent === 'string' ? NOT_SENT + sent : receipt(sent)
    }, NOT_SENT)
  }

  /** The manager's mail, checked and written: the envelope, or the reason it was not sent. `his`: on the boss's word. */
  async function posted(team: CrewFile, draft: Draft, his: boolean): Promise<Envelope | string> {
    const at = await sys.now()
    const today = utcDay(at)
    const recent = await readOutbox(sys, office, MANAGER, [dayBefore(today), today])
    const verdict = validate(draft, { from: MANAGER, crew: team, ledger: host.ledger, recent, now: at, bossTurn: runtime.turnOrigin === 'boss', able: modules.able })

    if (!verdict.ok) return verdict.reason
    // Only words the boss typed start a change of Crew, so only such words steer one. The recipient is looked at here,
    // where it is known: an answer names it by the question alone.
    if (!his && verdict.draft.to === devOf(team)?.name) return `${verdict.draft.to}'s question is the boss's to answer: tell them what it asks, and answer in the turn they do.`

    try {
      const sent = await appendOutbox(sys, office, MANAGER, 'm', verdict.draft)

      lastN = Math.max(lastN, sent.n)

      return sent
    } catch (error) {
      return error instanceof Error ? error.message : String(error)
    }
  }

  async function change(input: Record<string, unknown>, typed: readonly TypedPrompt[]): Promise<string> {
    const wanted = text(input.text)
    const on = text(input.change)

    if (wanted === undefined) return `${NOT_SENT}text is empty: write what the boss sees now and what they want to see.`
    if (wanted.length > WISH_MAX) return `${NOT_SENT}text has ${wanted.length} characters, ${WISH_MAX} are allowed. Write a shorter one.`

    // An office that does not hold the folder makes nothing: it says why.
    if (!hostLoaded) return act(async () => `${NOT_SENT}the office is not ready: call change again.`, NOT_SENT)

    // Seconds, at the first wish on this computer: outside the mutex.
    const unready = changer === undefined ? 'this session has no terminal, or no home folder' : await changer.ready()

    if (unready !== undefined) return `${NOT_SENT}Crew cannot be changed here: ${unready}`

    // The live folder may just have come to be: the launcher names it, and the delivered folder is known by now.
    scriptsDue = true
    deliveredRead = false

    return act(async team => {
      const dev = devOf(team)

      if (dev === undefined) return `${NOT_SENT}no member of this crew changes Crew. Tell the boss.`

      let wish = on === undefined ? undefined : workOf(team, on)

      if (on !== undefined && (wish === undefined || wish.closedAt !== null || !isWish(wish.title))) {
        return `${NOT_SENT}${on} is ${wish === undefined ? 'no work item' : wish.closedAt !== null ? 'closed' : 'no wish about Crew'}. Leave change out for a new wish.`
      }

      let next = team

      if (wish === undefined) {
        const opened = openWork(team, clip(`${WISH_TITLE}${firstLine(wanted)}`, 80), await sys.now())

        next = opened.crew
        wish = opened.work
      }

      const { id } = wish
      const words = typedOf(typed, id)
      const sent = await posted(next, { from: MANAGER, to: dev.name, kind: 'order', work: id, text: wishText(words, wanted, team.policy.maxOrderChars) }, true)

      // Nothing was sent: a work item that was opened for it is not kept.
      if (typeof sent === 'string') return NOT_SENT + sent

      await deps.change?.ordered?.(words.now, id)

      if (next !== team) {
        setCrew(next)
        await save()
      }

      const window = runtime.windows[dev.name]

      platform ??= await platformOf(sys)

      return [
        `${id}: ${dev.name} gets it when this turn ends. It builds, tests and releases it itself.`,
        ...(changer?.fromLive === true ? [] : [`The boss sees it once it is released and they have reopened this crew with ${platform === undefined ? 'its launcher' : launcherFile(team.product, platform)}: the pane says when. Reopening earlier cuts the work off; it goes on once the crew is open again.`]),
        ...(window === undefined ? [] : [`It waits until ${dev.name}'s window is closed.`]),
        ...(dev.paused ? [`${dev.name} is paused: /crew resume ${dev.name}.`] : []),
        ...(atLimit(team, host, dev.name) ? [`${limitRefusal(team, dev.name)}.`] : []),
      ].join(' ')
    }, NOT_SENT)
  }

  function card(input: Record<string, unknown>): Promise<string> {
    return act(async team => {
      const of = text(input.of)
      const names = teamOf(team).map(one => one.name)

      if (of !== undefined && of === devOf(team)?.name) return `${of} changes Crew itself and has no card`
      if (of === undefined) return directoryText(team, await loadCards(sys, office, names))
      if (!names.includes(of)) return `no member ${of}`

      const found = (await loadCards(sys, office, [of]))[of]

      return found === undefined ? `${of} has no card yet` : renderCard(found)
    })
  }

  async function shut(team: CrewFile, id: string): Promise<string> {
    const closed = closeWork(team, id, await sys.now())

    if ('error' in closed) return closed.error

    setCrew(closed)

    // A wish about Crew that is taken back: whoever works on it could release nothing any more, and would go on for up
    // to `runTimeoutMs`. What it began is kept in its clone for later (`left/`).
    const dev = devOf(closed)?.name
    const ended = dev !== undefined && runtime.running[dev]?.works?.includes(id) === true ? dev : undefined

    if (ended !== undefined) children.get(ended)?.stop('stopped')

    host.ledger = dropWork(host.ledger, id)
    host.pending = Object.fromEntries(Object.entries(host.pending).map(([key, queue]) => [key, queue.filter(env => env.work !== id)]))
    host.outgoing = Object.fromEntries(Object.entries(host.outgoing).map(([key, queue]) => [key, queue.filter(env => env.work !== id)]))
    dirty = true
    await save()
    await modules.closed(id)

    // A member may keep something running for a colleague's check while the work goes on. When the work is closed,
    // whatever a seat with no order left and no run in progress still has running is ended.
    const idle = closed.members.filter(one => (runtime.running[one.name] === undefined || one.name === ended) && !openTo(host.ledger, one.name).some(item => item.kind === 'order' && item.work !== ONBOARD))

    void sweep(idle.map(one => one.sessionId))

    return `${id} closed`
  }

  function work(input: Record<string, unknown>, typed: readonly string[] = []): Promise<string> {
    return act(async team => {
      const action = text(input.action) ?? 'list'

      if (action === 'open') {
        const title = text(input.title)

        // A work item is how the boss's wish becomes orders: mail must not be able to start one (PROTOCOL 3).
        if (runtime.turnOrigin !== 'boss') return 'Work items are opened only in a turn the boss started. Tell them what you would open.'
        if (title === undefined) return 'Give the work item a title.'

        const opened = openWork(team, clip(title, 80), await sys.now())

        setCrew(opened.crew)
        await save()
        await modules.addWords(opened.work.id, typed, opened.work.openedAt)

        // Whoever reads "each member" here passes the submanagers by.
        const whom = subsOf(opened.crew).length === 0 ? ' to each member (attach the contract files; name counterparties in with).' : ' (attach the contract files; name counterparties in with): one service of a module to that member, two or more to its submanager.'

        return `${opened.work.id} opened. Write PLAN.md and contracts/<provider>.md in ${paths.workDir(opened.work.id)}, then send kind=order${whom}`
      }

      if (action === 'close') {
        const id = text(input.work)

        return id === undefined ? 'Name the work item to close.' : ((await modules.mayClose(id)) ?? shut(team, id))
      }

      const rows = buildView({ now, crew: team, host, runtime }, office).works.filter(row => row.open)

      return rows.length === 0 ? 'No open work.' : rows.map(row => `${row.id} ${row.title} — ${row.reported}/${row.orders} reported, ${row.messages}/${row.budget} messages`).join('\n')
    })
  }

  // -------------------------------------------------------------------------------------------------------------
  // The boss's actions
  // -------------------------------------------------------------------------------------------------------------

  /**
   * An action of the boss whose slow part runs outside the mutex (git, a copy). Like `act` it never rejects: what
   * went wrong is the answer.
   */
  function unlocked(fn: () => Promise<string>): Promise<string> {
    return fn().catch(error => `failed: ${error instanceof Error ? error.message : String(error)}`)
  }

  /**
   * Adds the member that changes Crew itself, in every crew that has none: roster, registry, books, desk. No order, no
   * notice and no card, so no model works for it until there is a wish. Its window script comes with the others'.
   */
  async function devAdded(team: CrewFile): Promise<boolean> {
    const made = addDev(team, { office, sessionId: uuid(), now })

    if ('error' in made) {
      sys.log(`no member that changes Crew: ${made.error}`)

      return false
    }

    const { name, root, sessionId } = made.member

    // A folder is there once it holds a file, and its window starts in it.
    await sys.write(join(root, 'JOB.md'), `${DEV_JOB}\n`)
    setCrew(made.crew)
    await registerSeat(sys, sessionId, office, name)
    host.seats = { ...host.seats, [name]: { ...zeroStats(), sessionUsd: 0 } }
    dirty = true

    return true
  }

  /** What no member can own: the crew tool itself and Claude's own folder; and a repo lies inside the home folder, never around it. */
  async function keptOut(): Promise<{ protect: string[]; home?: string }> {
    return { protect: [pluginRoot, ...(deliveredFrom === undefined ? [] : [deliveredFrom]), ...claudeClosed(await claudePlaces(sys, office), office)], ...(sys.home === undefined ? {} : { home: sys.home }) }
  }

  /** The books of a hire, under the mutex: the roster, the registry, the seat, and the order that onboards it. */
  async function seated(made: { crew: CrewFile; member: Member }, tail = '', under?: string): Promise<string> {
    const name = made.member.name
    const settings = effective(made.crew, made.member)

    setCrew(await modules.hired(made.crew, name, under))
    await registerSeat(sys, made.member.sessionId, office, name)
    // Its conversation does not exist yet: whatever its total says later was spent by this seat's own runs, also
    // by one that ends without a result.
    // Its core has no mark yet (step 7, part B): the first comes when its onboarding run is settled.
    host.seats = { ...host.seats, [name]: { ...zeroStats(), sessionUsd: 0, ...(made.member.kind === 'service' && made.member.worktree !== undefined ? { coreMarks: hiredMarks() } : {}) } }
    host.onboardPending = [...host.onboardPending.filter(one => one !== name), name]
    host.directory += 1
    host.hiredSinceSync = true
    dirty = true
    await appendOutbox(sys, office, OFFICE, 'o', { from: OFFICE, to: name, kind: 'order', work: ONBOARD, text: onboardText(made.member, made.crew) })
    await save()
    // Its window script, so that the boss can open the member's own window from its first moment (design E19).
    await syncScripts(name)

    return `hired ${name} · ${settings.model ?? 'default'}·${settings.effort ?? 'default'}${under === undefined ? '' : ` · under ${under}`}${tail}`
  }

  /**
   * A service is hired into a copy of the boss's repo: a git worktree under `<office>/members/<name>/repo`, so that
   * his own folder is never touched and the member's commits are in his repo at once. Git is asked outside the mutex
   * (a checkout takes minutes, and the office's beat is written inside a cycle); the roster is checked before
   * anything is made and again when it is changed, and a copy the roster then refuses is taken away again.
   */
  async function hireService(input: { path?: string; name?: string; cwd: string; under?: string }): Promise<string> {
    const typed = (input.path ?? '').trim()

    if (typed === '') return HIRE_USAGE

    // Known before anything is looked at: under whom it would stand.
    const nobody = input.under === undefined ? '' : await act(async () => modules.underError(input.under) ?? '')

    if (nobody !== '') return nobody

    const full = resolve(input.cwd, expandHome(typed, sys.home))
    const real = await sys.real(full)

    if (real === undefined || real.kind !== 'dir') return `no such folder: ${full}${/[\\/]/.test(input.name ?? '') ? ' · a folder with a space goes in quotes' : ''}`

    const folder = real.path
    const at = await locate(sys, folder)

    if ('error' in at) return at.error

    const sessionId = uuid()
    const kept = await keptOut()
    const asked = (team: CrewFile, name: string | undefined, base: string, now: number): ReturnType<typeof addMember> =>
      addMember(team, { ...(name === undefined ? {} : { name }), kind: 'service', root: folder, office, ...kept, sessionId, now, source: at.source, owns: at.owns, base, tree: at.top })
    let name = ''
    // Nothing is made for a hire the roster would refuse: the folder, its repo, the name, what others own.
    const refused = await act(async team => {
      const place = modules.underError(input.under)

      if (place !== undefined) return place

      const tried = asked(team, input.name === undefined || input.name.trim() === '' ? undefined : input.name.trim(), '', 0)

      if ('error' in tried) return tried.error
      if (making.has(tried.member.name)) return `${tried.member.name} is being hired`

      name = tried.member.name
      making.add(name)

      return ''
    })

    if (refused !== '') return refused

    try {
      const missing = await uncommitted(sys, at.top, at.owns)

      if (typeof missing === 'object') return missing.error
      if (missing === 'none') return `${at.top} has no commit yet: commit once, then hire.`
      if (missing === 'path') return `${folder} is not committed yet: a worktree holds committed files only.`

      const base = await branchOf(sys, at.top)
      const path = worktreeOf(office, name)
      const copy = await makeCopy(sys, { top: at.top, name, path, root: join(path, at.owns) })

      if (copy === 'exists') return `${path} exists already: remove it, then hire`
      if (copy !== undefined) return copy.error

      const lacks = await lacking(sys, folder, at.top, name)
      let hired = false
      const answer = await act(async team => {
        const made = asked(team, name, base, await sys.now())

        if ('error' in made) return made.error

        // The submanager may have gone while git worked.
        const place = modules.underError(input.under)

        if (place !== undefined) return place

        hired = true

        return seated(made, lacksText(name, lacks), input.under)
      })

      // The name or the path was taken while git worked, or the office gave the folder up: the copy is nobody's.
      if (!hired) await dropCopy(sys, at.top, name, path)

      return answer
    } finally {
      making.delete(name)
    }
  }

  function hire(input: { path?: string; name?: string; custom?: boolean; job?: string; cwd: string; under?: string }): Promise<string> {
    if (input.custom !== true) return unlocked(() => hireService(input))

    return act(async team => {
      const name = (input.name ?? '').trim()
      const job = (input.job ?? '').trim()

      if (name === '' || job === '') return 'usage: /crew hire --custom <name> [--under <submanager>] <job>'

      const place = modules.underError(input.under)

      if (place !== undefined) return place

      const made = addMember(team, { name, kind: 'custom', root: paths.member(name), office, ...(await keptOut()), job, sessionId: uuid(), now: await sys.now() })

      if ('error' in made) return made.error

      await sys.write(join(made.member.root, 'JOB.md'), `${job}\n`)

      return seated(made, '', input.under)
    })
  }

  /**
   * The folder of the boss's that a member's untracked files are listed in and brought from: the one the hire was
   * typed in while it is on disk (what the hire named as not in the copy lies there), else the same path of his
   * repo's main folder.
   */
  async function fromOf(member: Member): Promise<string> {
    const hired = member.tree === undefined ? undefined : join(member.tree, member.owns ?? '')

    return hired !== undefined && (await sys.real(hired))?.kind === 'dir' ? hired : join(member.source ?? member.root, member.owns ?? '')
  }

  /**
   * One file git does not track, copied from the boss's folder `from` into a member's copy; `rel` is a path below what
   * the member owns. Answers why it was not copied, in a word, or nothing when the file is there.
   */
  async function carry(member: Member, from: string, rel: string): Promise<'missing' | 'folder' | 'unknown' | 'tracked' | 'outside' | 'failed' | undefined> {
    const source = join(from, rel)
    const target = join(member.root, rel)
    const there = await sys.real(source)

    if (there === undefined || there.kind === 'other') return 'missing'
    if (there.kind === 'dir') return 'folder'

    const tracked = await isTracked(sys, from, rel)

    if (tracked === undefined) return 'unknown'
    if (tracked) return 'tracked'

    // Where the file would really land. A link the repo tracks may lead out of the copy (`config -> ../shared`), and
    // so may a link that lies at the file's own place: the copy is written through it.
    const top = await realOf(sys, member.worktree ?? member.root)
    const into = await realOf(sys, target)

    if (top === undefined || into === undefined || !isUnder(top, into)) return 'outside'

    return (await copyFile(sys, source, target)) ? undefined : 'failed'
  }

  /**
   * `/crew bring <member>` lists what is not in the member's copy; `/crew bring <member> <file>` copies one file git
   * does not track from the boss's folder into the copy, byte for byte, and keeps its name for every later copy.
   * `file` is relative to what the member owns. The roster is read and written under the mutex; git and the copy run
   * outside it.
   */
  async function bring(name: string, typed: string): Promise<string> {
    if (name.trim() === '') return 'usage: /crew bring <member> [file]'

    let found: Member | undefined
    const refused = await act(async team => {
      found = findMember(team, name)

      return found === undefined ? `no member ${name}` : found.worktree === undefined ? `${name} has no copy` : ''
    })
    const member = found

    if (refused !== '' || member?.source === undefined || member.worktree === undefined) return refused

    const from = await fromOf(member)
    const file = typed.trim()

    if (file === '') {
      const untracked = await untrackedIn(sys, from)

      if (untracked === undefined) return `${name}: ${REPO_GONE}${member.source}`

      const names = sortUntracked(untracked.filter(one => !(member.bring ?? []).includes(one)))

      return `${name} · not in its copy: ${names.length === 0 ? 'nothing' : names.join(', ')}`
    }

    const typedRel = relPath(file)

    if (typedRel === undefined) return `${file} is outside what ${name} owns`
    // A copy that is gone is made again by `/crew run`: a file put where it was would stand in its way.
    if ((await sys.real(member.worktree))?.kind !== 'dir') return `${name}: ${COPY_GONE}${member.worktree}`

    // The name as the disk spells it: git is asked by it, the copy is written under it, and it is the one kept. A
    // disk that does not tell letter case apart finds `config/app.json` where the tracked `Config/App.json` lies,
    // and git would call the typed name untracked: his working file would be written over the copy's tracked one.
    const rel = await spelled(sys, from, typedRel)

    const not = await carry(member, from, rel)

    if (not !== undefined) {
      const source = join(from, rel)
      const why = { missing: `no such file: ${source}`, folder: `${source} is a folder`, unknown: `${name}: ${REPO_GONE}${member.source}`, tracked: 'the copy has it already', outside: `${rel} would land outside the copy`, failed: `${rel} could not be copied` }

      return why[not]
    }

    return act(async team => {
      const kept = addBring(team, name, rel)

      if ('error' in kept) return kept.error

      setCrew(kept)
      await save()

      return `${name}: brought ${rel}`
    })
  }

  /**
   * What a repo knows of its working trees, for the question whether `worktree` is a copy among them (`copyListed`).
   * A copy that is on disk and not among them may only have been moved with the office: git is then told where it
   * lies now (`relink`) and asked again.
   */
  async function known(source: string, worktree: string, trees: Tree[] | { unrun: string } | undefined): Promise<Tree[] | { unrun: string } | undefined> {
    return Array.isArray(trees) && !(await copyListed(sys, trees, worktree)) && (await relink(sys, source, worktree, trees)) ? treesOf(sys, source) : trees
  }

  /**
   * The check at an office's start: each repo is asked once which copies it knows. A member whose copy is not among
   * them or not on disk, or whose repo cannot be asked, is held for the boss (`/crew run` makes the copy again); one
   * that was held for it and has its copy back is let go. A copy that was moved with the office is made known to its
   * repo again. Outside the mutex: git takes its time.
   */
  async function checkCopies(): Promise<void> {
    const holds: Record<string, string | undefined> = {}

    remade.clear()

    try {
      const lists = new Map<string, Tree[] | { unrun: string } | undefined>()

      for (const one of crew?.members ?? []) {
        if (one.source === undefined || one.worktree === undefined) continue

        const repo = key(one.source)

        if (!lists.has(repo)) lists.set(repo, await treesOf(sys, one.source))

        const listed = await known(one.source, one.worktree, lists.get(repo))

        lists.set(repo, listed)

        // Git itself did not run (it is slow, or not on this session's PATH): nothing is known, and nobody is held
        // for a repo that is most likely where it was.
        if (listed !== undefined && !Array.isArray(listed)) {
          sys.log(`the copy of ${one.name} could not be checked: ${listed.unrun}`)
          continue
        }

        holds[one.name] = listed === undefined ? `${REPO_GONE}${one.source}` : (await copyListed(sys, listed, one.worktree)) ? undefined : `${COPY_GONE}${one.worktree}`
      }
    } catch (error) {
      sys.log(`the copies could not be checked: ${String(error)}`)
    }

    await serial(async () => {
      copiesDue = false

      // Another office took the folder meanwhile, or this one was stopped: the books are not this one's to write, and
      // the look is the next office's to make.
      if (stopped || !hostLoaded || crew === undefined) return

      for (const [name, hold] of Object.entries(holds)) {
        // Fired meanwhile. Or its copy is being made, or was made again, since the look began: the look saw the
        // folder as it was before.
        if (findMember(crew, name) === undefined || making.has(name) || remade.has(name)) continue

        const stats = seat(name)
        const was = stats.hold ?? ''

        if (hold !== undefined && was !== hold) {
          stats.hold = hold
          dirty = true
          untell(`hold:${name}`)
          tell(`hold:${name}`, `${name} cannot run: ${hold}`)
        } else if (hold === undefined && (was.startsWith(COPY_GONE) || was.startsWith(REPO_GONE))) {
          delete stats.hold
          dirty = true
          untell(`hold:${name}`)
        }
      }

      await save()
    }).catch(error => trouble('the copies could not be checked', error))
    kick()
  }

  /**
   * `/crew run` on a member whose copy is gone: when its repo answers, the copy is made again where it was, on the
   * member's own branch, with every file the boss had brought into it. A copy that is there and was only moved with
   * the office is made known to its repo again instead. `refused`: why not; the hold stays. `tail`: what ends the
   * answer of the run. Outside the mutex, like a hire.
   */
  async function recopy(name: string): Promise<{ refused?: string; tail: string }> {
    const member = crew === undefined ? undefined : findMember(crew, name)

    if (stopped || !hostLoaded || member?.source === undefined || member.worktree === undefined) return { tail: '' }
    // Asked before git is: what git lists of a copy it is still making must not be taken for a copy.
    if (making.has(name)) return { refused: `${name}: its copy is being made`, tail: '' }
    if (going.has(name)) return { refused: goes(name), tail: '' }

    const hold = host.seats[name]?.hold ?? ''
    const there = (await sys.real(member.worktree))?.kind === 'dir'

    if (there && !hold.startsWith(COPY_GONE) && !hold.startsWith(REPO_GONE)) return { tail: '' }

    const listed = await known(member.source, member.worktree, await treesOf(sys, member.source))

    if (listed === undefined) return { refused: `${name}: ${REPO_GONE}${member.source}`, tail: '' }
    if (!Array.isArray(listed)) return { refused: listed.unrun, tail: '' }
    // It is there after all: he repaired it himself, or it was only moved.
    if (await copyListed(sys, listed, member.worktree)) return { tail: '' }
    // Asked again: the first press may have begun while git answered this one.
    if (making.has(name)) return { refused: `${name}: its copy is being made`, tail: '' }

    making.add(name)

    try {
      const made = await makeCopy(sys, { top: member.source, name, path: member.worktree, root: member.root, again: true, trees: listed })

      if (made === 'exists') return { refused: `${member.worktree} exists already: remove it, then /crew run ${name}`, tail: '' }
      if (made !== undefined) return { refused: made.error, tail: '' }

      remade.add(name)

      const from = await fromOf(member)
      const missed: string[] = []

      // Each by the rules of a bring: a file git tracks by now, or one that would land outside the new copy, is left.
      for (const file of member.bring ?? []) {
        if ((await carry(member, from, file)) !== undefined) missed.push(file)
      }

      return { tail: missed.length === 0 ? '' : ` · not brought: ${missed.join(', ')}` }
    } finally {
      making.delete(name)
    }
  }

  /**
   * Tells whoever waits on a seat that is gone (PROTOCOL 6 Roster): each asker that is still on the team gets a
   * notice, and whoever gave it work an urgent one that names those orders.
   */
  async function letGo(name: string, owed: OpenItem[], seats: Set<string>): Promise<void> {
    const askers = [...new Set(owed.filter(item => item.kind === 'ask').map(item => item.from))].filter(one => one !== OFFICE && one !== name && seats.has(one))
    const orders = owed.filter(item => item.kind === 'order' && item.work !== ONBOARD)

    for (const asker of askers) await appendOutbox(sys, office, OFFICE, 'o', { from: OFFICE, to: asker, kind: 'notice', text: `${name} was let go; decide without it.` })

    // Whoever gave it work gives that anew: the manager, or a submanager.
    for (const { giver, orders: gave } of modules.owedBy(orders)) {
      await appendOutbox(sys, office, OFFICE, 'o', {
        from: OFFICE,
        to: giver,
        kind: 'notice',
        urgent: true,
        text: `${name} was let go. Give its open orders to somebody else: ${gave.map(item => `${item.work ?? ''} #${item.id}`).join(', ')}.`,
      })
    }

    if (askers.length > 0 || orders.length > 0) again = wrote = true
  }

  /** The books of a member that goes, under the mutex, once its run has ended and its folder is out of the way. */
  async function offTheTeam(before: CrewFile, member: Member, to: string): Promise<void> {
    const { name } = member
    // A submanager's work and members go to whoever takes over first: its books, then the positions (PROTOCOL 21).
    const left = isSub(before, name) ? await modules.leaves(name, to) : undefined
    const team = crew ?? before
    const owed = left?.owed ?? openTo(host.ledger, name)
    const removed = removeMember(team, name)

    if ('error' in removed) throw new Error(removed.error)

    // The roster first and alone, then the notices, then the books. Cut off before the first, nobody was told anything and
    // its folder goes back; cut off after it, the next start finds a seat that is gone and tells whoever waits on it
    // (`reconcile`). When the disk refuses the first, it stays on the team in memory too.
    await saveCrew(sys, office, removed)
    crew = removed
    crewStamp = await stampOfCrew()
    crewDirty = false
    await modules.unlisted(name)

    await letGo(name, owed, new Set([...removed.members.map(one => one.name), MANAGER]))
    await left?.tell()

    const pending = { ...host.pending }
    const inflight = { ...host.inflight }

    // The mail waiting for it is dropped. The mail it already sent is not: a colleague waits for that answer and
    // the manager for that report; the look that settled its run has taken it in.
    delete pending[name]
    delete inflight[name]
    delete runtime.compactAsked[name]

    // Step 7, part B: a let-go ends a sync with nothing marked, and the marks go with the seat. The copy in
    // `.crew/sync.json` goes at the next look, which keeps a row only for a member of the team.
    const stats = host.seats[name]

    if (stats !== undefined) {
      delete stats.coreMarks
      delete stats.coreSync
      // What was refused to it goes with the seat as well (PROTOCOL 19).
      delete stats.refused
      delete stats.refusedAt
      delete stats.refusedTold
      // And what its conversation read of the memory (PROTOCOL 22).
      delete stats.notesSeen
    }

    for (const kits of [ran, opened, laid, found]) delete kits[name]

    hosts.delete(name)
    delete confirmMissAt[name]
    seeded.delete(name)

    host.pending = pending
    host.inflight = inflight
    host.compacting = host.compacting.filter(one => one !== name)
    host.ledger = dropSeat(host.ledger, name)
    host.onboardPending = host.onboardPending.filter(one => one !== name)
    host.directory += 1
    dirty = true
    await forgetSeat(sys, member.sessionId)
    await save()
  }

  /** What the boss gave a member that is gone goes out of his harness: what was for it alone, and its name in the rest. A file of his that cannot be read stays as it is. */
  async function outOfHarness(name: string): Promise<void> {
    if (!withoutSeat(harness, name).changed || (await readHarness(true)) !== undefined) return

    await writeHarness(withoutSeat(harness, name).harness)
  }

  type FireLook = { who: Who; loss: Loss; working: boolean; former: boolean; handed?: HandedOn }

  const goes = (name: string): string => `${name}: its files are being deleted already`

  /** Who would go with `/crew fire <name>`, and what would be lost. `error`: why it cannot go now. Changes nothing. */
  async function fireLook(name: string, to?: string): Promise<FireLook | { error: string }> {
    let member: Member | undefined
    const refused = await act(async team => {
      member = findMember(team, name)

      if (member === undefined) return team.retired.some(one => one.name === name) ? '' : `no member ${name}`
      // Let go, it would be back at the next start.
      if (member.dev === true) return `${name} comes with Crew · /crew pause ${name}`

      // While nobody can say whether it leads a module, its members' work could be lost with it.
      const lost = modules.unread()

      if (lost !== undefined && modules.led(name)) return `${lost}: ${name} is not fired`

      const over = fireRefusal(team, name, to)

      if (over !== undefined) return over
      if (making.has(name)) return `${name}: its copy is being made`
      // From the window's own beat too: one that reported a moment ago is not in the office's last look yet.
      if (runtime.windows[name] === 'open' || isOpen(await readBeat(sys, office, name), await sys.now())) return `${name}: its window is open · close it first`

      return runtime.windows[name] === 'opening' ? `${name}: its window is opening` : ''
    })

    if (refused !== '') return { error: refused }

    if (member === undefined) {
      // His instructions for it alone may be all that is left: his file could not be written at the time.
      const who = (await formerOf(sys, office, name, crew?.modules)) ?? (withoutSeat(harness, name).changed ? { name, bring: [] } : undefined)

      return who === undefined ? { error: `no member ${name}` } : { who, loss: await lossOf(sys, office, who, { harness }), working: false, former: true }
    }

    // A session somebody opened by hand, without the mod, keeps no beat. The office's own run is one of them too.
    const live = claude === undefined ? [] : await liveSessions(sys, claude)

    if (live === undefined) return { error: `nobody could say whether the conversation of ${name} is open · type this again` }
    if (live.includes(member.sessionId) && runtime.running[name] === undefined) return { error: `${name} is open in a terminal · close it first` }

    const who = whoOf(member, office, crew)
    const handed = crew !== undefined && isSub(crew, name) ? handedOn(crew, host.ledger, name, to ?? MANAGER) : undefined

    return { who, loss: await lossOf(sys, office, who, { harness }), working: runtime.running[name] !== undefined, former: false, ...(handed === undefined ? {} : { handed }) }
  }

  /** Ends a member's run, and waits until the books have it: the same look takes in what it sent last. False when the run goes on. */
  async function endedRun(name: string, sessionId: string): Promise<boolean> {
    const over = (): boolean => !children.has(name) && runtime.running[name] === undefined && !settlements.some(one => one.seat === name)

    for (let left = END_LOOKS; left > 0 && !over() && !stopped; left--) {
      // At every look: a run that was still being prepared at the last one has a process by now.
      children.get(name)?.stop('stopped')
      kick()
      await sys.sleep(END_LOOK_MS)
    }

    if (!over()) return false

    kick()
    await serial(async () => undefined)
    await sweep([sessionId])

    return true
  }

  /** The boss said yes. The question may have stood for an hour, so everything is looked at once more: whether it may go, and, with its run ended, what is lost. */
  async function fired(name: string, before: FireLook, to?: string): Promise<string> {
    if (going.has(name)) return goes(name)

    // From here on nothing is started for it.
    going.add(name)

    return own(async () => {
      try {
        const now = await fireLook(name, to)

        if ('error' in now) return now.error

        const { who, former } = now
        const id = crew === undefined ? undefined : findMember(crew, name)?.sessionId

        if (id !== undefined && !(await endedRun(name, id))) return `${name} is not fired: its run could not be ended · type /crew fire ${name} again`
        // Of a member that was at work he was told that what it is doing will be lost.
        if (former !== before.former || (!before.working && lostMore(before.loss, await lossOf(sys, office, who, { harness })))) return `${name} changed since you were asked, and nothing was deleted · type /crew fire ${name} again`

        let trash = ''
        let handed: HandedOn | undefined
        const refused = await act(async team => {
          // Whoever takes over may have gone since.
          const over = former ? undefined : fireRefusal(team, name, to)

          if (over !== undefined) return over

          const aside = await asideMember(sys, office, who)

          if ('why' in aside) return `${name} is not ${former ? 'deleted' : 'fired'}: ${aside.why} · nothing was deleted`

          trash = aside.trash
          // A newer load of the mod may have taken the office over meanwhile. The member is on its team, with its folder.
          await outdated()

          if (retired) return REPLACED

          const member = findMember(team, name)

          if (isSub(team, name)) handed = handedOn(team, host.ledger, name, to ?? MANAGER)
          if (member !== undefined) await offTheTeam(team, member, to ?? MANAGER)

          return ''
        })

        if (refused !== '') {
          if (trash !== '') await (retired ? givenBack(name, trash) : finishWaiting())

          return refused
        }

        return firedText(name, await gone(trash, who), handed)
      } finally {
        going.delete(name)
        kick()
      }
    })
  }

  /** Finishes a member that is off the team: what the boss gave it, then its files. */
  async function gone(trash: string, who: Who): Promise<Ended> {
    await act(async () => {
      await outOfHarness(who.name)

      return ''
    })

    const end = await finishMember(sys, office, trash, who, claude)

    // His own file, which an editor may hold, or which cannot be read right now.
    if (withoutSeat(harness, who.name).changed) end.left.push(paths.harness)

    return end
  }

  async function fire(name: string, to?: string): ReturnType<Office['fire']> {
    const failure = (error: unknown): string => `failed: ${error instanceof Error ? error.message : String(error)}`

    try {
      if (going.has(name)) return { said: goes(name) }

      // He said yes to it before, and something was in use then: it is only finished. By the office that holds the folder.
      const not = await act(async () => '')

      if (not !== '') return { said: not }

      const waits = async (): Promise<{ trash: string; note: Omit<Who, 'bring'> }[]> => (crew === undefined || findMember(crew, name) !== undefined ? [] : (await waiting(sys, office)).flatMap(({ trash, note }) => (note?.name === name ? [{ trash, note }] : [])))

      if ((await waits()).length > 0) {
        const go = (): Promise<string> =>
          own(async () => {
            const end = noEnd()

            // Looked at again: the office's start may have been at it, and done.
            for (const { trash, note } of await waits()) {
              const one = await gone(trash, { ...note, bring: [] })

              for (const part of ['kept', 'left', 'unsafe', 'talks', 'away', 'unasked', 'late'] as const) (end[part] as unknown[]).push(...one[part])
            }

            return firedText(name, end)
          })

        return { go: () => go().catch(failure) }
      }

      const before = await fireLook(name, to)

      return 'error' in before ? { said: before.error } : { ask: fireAsk(before.loss, { working: before.working, former: before.former, ...(before.handed === undefined ? {} : { handed: before.handed }) }), go: () => fired(name, before, to).catch(failure) }
    } catch (error) {
      return { said: failure(error) }
    }
  }

  /** A member that was moved aside and is on the team still has its folder back. */
  async function givenBack(name: string, trash: string): Promise<void> {
    const at = join(office, ...trash.split('/'))

    if ((await moveBack(sys, office, trash, [`members/${name}`, `desks/${name}`])).length === 0) await removeTree(sys, office, at)
    else ui.line(`${name}: files of it are in ${at} and could not be moved back`)
  }

  /** Every member that is on the team has its folder: runs may start, and the copies be looked at. */
  function allHome(): void {
    if (!trashDue) return

    trashDue = false
    kick()
  }

  /**
   * What lies in the office's trash is finished: a session ended in the middle, or something was in use (PROTOCOL 20). A member
   * that is on the team was moved aside and not yet let go: its folder goes back, before anything is deleted.
   */
  async function finishWaiting(): Promise<void> {
    const rest: Awaited<ReturnType<typeof waiting>> = []

    for (const { trash, note } of await waiting(sys, office)) {
      if (stopped || crew === undefined) return
      if (note === undefined || findMember(crew, note.name) === undefined) rest.push({ trash, note })
      else
        await act(async () => {
          await givenBack(note.name, trash)

          return ''
        })
    }

    allHome()

    for (const { trash, note } of rest) {
      if (stopped) return
      // The one that is being let go right now is finished by whoever lets it go.
      if (note !== undefined && going.has(note.name)) continue

      if (note === undefined) await removeTree(sys, office, join(office, ...trash.split('/')))
      else {
        const end = await gone(trash, { ...note, bring: [] })

        if (end.left.length > 0 || end.unsafe.length > 0) ui.line(`${note.name}: ${endText(end, `/crew fire ${note.name}`).replace(/^ · /, '')}`)
      }
    }
  }

  function set(name: string, words: string[]): Promise<string> {
    const based = baseWords(words)

    if (based !== undefined) return 'error' in based ? Promise.resolve(based.error) : unlocked(() => rebase(name, based.base))

    return act(async team => {
      const parsed = parseSet(words)

      if ('error' in parsed) return parsed.error

      const { compactAt, ...rest } = parsed.patch
      const { ask } = parsed
      const others = Object.keys(rest).length > 0

      if (ask !== undefined && name !== MANAGER) return "ask is the manager's: /crew set manager ask=on|off"
      if (name === MANAGER && others) return 'nothing set: the manager takes compactat= and ask= · its spend limit: /crew limit manager <usd|none>'

      // The manager's seat has two settings here: when its own conversation is compacted (design E11), and whether the
      // commands it runs for the boss are put to him first.
      const compacted = name === MANAGER && compactAt !== undefined ? setCompactAt(team, MANAGER, compactAt === null ? 'none' : String(compactAt)) : team
      const changed = name !== MANAGER ? setMember(team, name, parsed.patch) : 'error' in compacted || ask === undefined ? compacted : setAsk(compacted, ask)

      if ('error' in changed) return changed.error

      // The three switches from before the catalog: what they changed is said as `/crew allow` says it, with its name
      // now. A new tool list changes what the member may do too (`toldByTools`), and says so the same way.
      const was = findMember(team, name)
      const is = findMember(changed, name)
      const switched = switchedTo(name, parsed.patch)
      const rights = was === undefined || is === undefined || (switched.length === 0 && parsed.patch.drop === undefined && parsed.patch.servers === undefined && parsed.patch.tools === undefined) ? [] : await switchLines(team, changed, was, switched)
      const only = rights.length > 0 && Object.keys(rest).every(key => key === 'may' || key === 'servers' || key === 'drop')
      const off = is === undefined || parsed.patch.tools === undefined ? [] : listedOff(changed, is)

      setCrew(changed)
      if (is !== undefined && rights.length > 0) clearRefused(name, rows => foldRefused(rowsLeft(rows, { items: switched.flatMap(one => (one.verb === 'deny' ? one.items : [])), everything: false }), [], rightsOf(changed, is), now))
      await save()

      if (name === MANAGER) {
        const at = compactAt === undefined ? [] : [`compact at ${changed.manager.compactAt === undefined ? 'default' : `${changed.manager.compactAt}%`}`]

        return `${name}: ${[...at, ...(ask === undefined ? [] : [ask ? 'ask on' : `ask off · ${STILL_ASK}`])].join(' · ')}`
      }

      // Its window starts with the same flags as its runs.
      await syncScripts(name)

      const member = findMember(changed, name)
      const settings = member === undefined ? undefined : effective(changed, member)
      const at = settings?.compactAt ?? null
      const percent = percentOf(changed, name)

      // A conversation that is already that full is not left waiting for its next finished order: asked for once,
      // as the button asks. Where the button would be refused (its window, its limit, a hold) nothing is asked.
      if (compactAt !== undefined && at !== null && percent !== null && percent >= at) askCompact(changed, name)

      const said = [...(!only && (others || compactAt === undefined) ? [`${settings?.model ?? 'default'}·${settings?.effort ?? 'default'} from its next wake`] : []), ...(compactAt === undefined ? [] : [`compact at ${at === null ? 'default' : `${at}%`}`])]

      return [
        ...(said.length === 0 ? [] : [`${name}: ${said.join(' · ')}`]),
        ...rights,
        ...(off.length === 0 ? [] : [`${name} still may not: ${off.map(id => permissionOf(id).label).join(' · ')} · taken from everybody · /crew allow ${name} ${off.join(' ')}`]),
      ].join('\n')
    })
  }

  // -------------------------------------------------------------------------------------------------------------
  // What a member may do (PROTOCOL 19): `/crew allow`, `/crew deny`, `/crew permissions`, `/crew catalog`
  // -------------------------------------------------------------------------------------------------------------

  /** What the boss has that can be assigned. Outside the mutex: Claude Code may be asked for the plugins, which takes seconds. */
  function assignable(fresh: boolean): Promise<Gear> {
    return deps.have === undefined ? gearNow(fresh) : deps.have(fresh)
  }

  /** A row of what was refused goes: the thing was given, or taken away once more. What the manager was told of it goes along. */
  function clearRefused(name: string, left: (rows: RefusedRow[]) => RefusedRow[]): void {
    const stats = host.seats[name]
    const rows = stats?.refused ?? []

    if (stats === undefined || rows.length === 0) return

    const kept = left(rows)

    if (kept.length === rows.length) return
    if (kept.length > 0) stats.refused = kept
    else delete stats.refused

    if (stats.refusedTold !== undefined) stats.refusedTold = Object.fromEntries(Object.entries(stats.refusedTold).filter(([need]) => kept.some(row => row.need === need)))

    dirty = true
  }

  /** What a change of a member's rights is told with beside the change itself. A window that is about to open starts with what lies ready now, so this comes before the member's scripts are written anew. */
  async function stepFacts(team: CrewFile, changed: CrewFile, name: string, cold: boolean, asked: { items: readonly Item[]; everything: boolean }, gear: Gear): Promise<StepFacts> {
    const member = findMember(changed, name) as Member
    const rights = rightsOf(changed, member)
    const stats = host.seats[name]
    const open = runtime.windows[name] !== undefined ? 'window' : runtime.running[name] !== undefined ? 'run' : undefined
    const started = open === undefined ? undefined : ((open === 'window' ? opened[name] : ran[name]) ?? (await kitThere(team, findMember(team, name) ?? member)))
    // As for a new base: only a conversation that exists has a next prompt to pay for, and one whose settings are back
    // to those of its last run reads what that one cached.
    const anew = cold && member.started && stats?.fresh !== true && stats?.cleared !== true && launchKey(effective(changed, member)) !== stats?.launchKey
    const price = anew ? nextPromptUsd(stats, { word: 'cold', ageMs: 0 }, team.prices === undefined ? {} : { own: team.prices }) : undefined

    return {
      asked: asked.items,
      ...(asked.everything ? { everything: true } : {}),
      ...(anew ? { anew: price === undefined ? {} : { price: usd(price) } } : {}),
      rights,
      later: started === undefined ? [] : withSaid(laterItems(rights, started), open === 'window' ? (saidLater[name] ?? []) : [], rights),
      ...(open === undefined ? {} : { open }),
      hosts: gear.items.filter(one => one.kind === 'mcp' && one.host !== undefined).map(one => one.name),
      theirs: fromTheirs(gear, asked.items, name),
    }
  }

  /**
   * `/crew allow` and `/crew deny`: the names are found, the crew is changed, the refusals that are answered go.
   * `does` false: nothing is changed, `lines` is what the question before `allow` says, and `asked` what a yes to it is
   * about. A name that is not found is looked for once more in a fresh look at what the boss has: it may have been
   * installed a minute ago. `gains`: the grants are the ones of such a question, with every name found, and this is what
   * they came to there (`gainsOf`); where they come to anything else by now nothing is given. `text`: the answer, or why
   * nothing was done; `lines` only where something would change.
   */
  async function regrant(verb: 'allow' | 'deny', grants: readonly Grant[], does: boolean, gains?: string): Promise<{ text: string; lines?: string[]; asked?: AllowAsked }> {
    const named = grants.some(grant => grant.items.some(item => item.kind !== 'may' && item.name !== EVERY))
    // After a yes the names are looked for once more: a repository may have got a skill of one of them since.
    let gear = named ? await assignable(gains !== undefined) : NO_GEAR

    for (let again = false; ; again = true) {
      let unknown = false
      let lines: string[] | undefined
      let asked: AllowAsked | undefined
      const text = await act(async team => {
        const found = findGrants({ gear, crew: team, verb, grants, refused: Object.fromEntries(Object.entries(host.seats).map(([name, stats]) => [name, stats.refused])) })

        if ('error' in found) {
          unknown = found.unknown

          return found.error
        }

        const done = changeRights(team, verb, found.grants)

        if ('error' in done) return done.error

        const about = (name: string): Grant[] => found.grants.filter(grant => grant.who[0] === name || grant.who[0] === 'all')
        const steps = []

        for (const step of done.steps) {
          const mine = about(step.name)
          const typed = { items: mine.flatMap(grant => grant.items), everything: mine.some(grant => grant.everything) }

          steps.push({ step, facts: await stepFacts(team, done.crew, step.name, step.cold, typed, gear), named: mine.some(grant => grant.who[0] !== 'all') })
        }

        const hired: Item[] = []

        for (const kind of ['service', 'custom'] as const) {
          const between = rightsBetween(hiredRights(team, kind), hiredRights(done.crew, kind))

          for (const item of verb === 'allow' ? between.gained : between.lost) if (!hired.some(one => itemWord(one) === itemWord(item))) hired.push(item)
        }

        // What had come along with something stays with whoever is hired later too: named, as it is for each member.
        const kept = verb === 'allow' ? [] : (['service', 'custom'] as const).flatMap(kind => differs(hiredRights(done.crew, kind), kind).more).filter((item, i, all) => all.findIndex(one => itemWord(one) === itemWord(item)) === i)
        const answer = changeText(verb, steps, hired, kept)
        const gained = gainsOf(gear, steps.map(({ step }) => step), hired)

        if (!does) {
          if (hired.length > 0 || steps.some(({ step }) => step.items.length > 0)) {
            lines = askLines(steps, hired)
            asked = { grants: found.grants, gains: gained }
          }

          return answer
        }

        if (gains !== undefined && gains !== gained) return ASK_AGAIN

        // Something may be out of a member's list though it still has it with something wider: that is kept too.
        if (JSON.stringify([done.crew.members, done.crew.defaults]) !== JSON.stringify([team.members, team.defaults])) {
          const owed = crewDirty

          setCrew(done.crew)

          try {
            await save()
          } catch (error) {
            // The answer is that it failed, so it must not be there a minute later, when the disk writes again.
            if (crewDirty) [crew, crewDirty] = [team, owed]

            throw error
          }
        }

        for (const { step } of steps) {
          const rights = rightsOf(done.crew, findMember(done.crew, step.name) as Member)

          clearRefused(step.name, rows => (verb === 'allow' ? foldRefused(rows, [], rights, now) : about(step.name).reduce<RefusedRow[]>((left, grant) => rowsLeft(left, grant), rows)))
        }

        await save()

        // A member's window starts with the same flags as its runs.
        for (const { step } of steps) if (step.items.length > 0) await syncScripts(step.name)

        return answer
      })

      if (!unknown || again || !named) return { text, ...(lines === undefined ? {} : { lines }), ...(asked === undefined ? {} : { asked }) }

      gear = await assignable(true)
    }
  }

  /** As `regrant`, for what the boss or the manager's model typed. */
  async function regrantWords(verb: 'allow' | 'deny', words: string[], does: boolean): ReturnType<typeof regrant> {
    const read = readGrants(words, verb === 'allow' ? ALLOW_USAGE : DENY_USAGE)

    return 'error' in read ? { text: read.error } : regrant(verb, read.grants, does)
  }

  async function allowFacts(words: string[]): Promise<{ lines: string[]; asked: AllowAsked } | { error: string }> {
    let facts: { lines: string[]; asked: AllowAsked } | undefined
    const error = await unlocked(async () => {
      const { text, lines, asked } = await regrantWords('allow', words, false)

      if (lines !== undefined && asked !== undefined) facts = { lines, asked }

      return text
    })

    return facts ?? { error }
  }

  async function setFacts(name: string, words: string[]): Promise<string[]> {
    let lines: string[] = []

    await act(async team => {
      const parsed = baseWords(words) === undefined ? parseSet(words) : { error: '' }

      // The one question in which he gives the others up says so.
      if (name === MANAGER && 'ask' in parsed && parsed.ask === false) lines = [`its commands then run without this question · ${STILL_ASK}`]

      const was = findMember(team, name)
      const changed = 'error' in parsed ? parsed : setMember(team, name, parsed.patch)
      const is = 'error' in changed ? undefined : findMember(changed, name)

      if ('error' in changed || was === undefined || is === undefined) return ''

      const items = rightsBetween(rightsOf(team, was), rightsOf(changed, is)).gained

      // The price of a cold prompt is the setting's own, whatever it opens, and the answer names it.
      if (items.length > 0) lines = askLines([{ step: { name, items, still: [], stuck: [], cold: false }, facts: await stepFacts(team, changed, name, false, { items: [], everything: false }, NO_GEAR) }], [])

      return ''
    })

    return lines
  }

  /** What `/crew set <name> push=on` and the like changed, a line for each switch, with the command it is called by now; and what a new tool list did. */
  async function switchLines(team: CrewFile, changed: CrewFile, was: Member, switched: ReturnType<typeof switchedTo>): Promise<string[]> {
    const name = was.name
    const { gained, lost } = rightsBetween(rightsOf(team, was), rightsOf(changed, findMember(changed, name) as Member))
    // By the switches alone: what else stood in the line has an answer of its own.
    const { may, skills, servers, plugins } = effective(changed, findMember(changed, name) as Member)
    const cold = launchKey(effective(team, was)) !== launchKey({ ...effective(team, was), may, skills, servers, plugins })
    const lines: string[] = []

    for (const verb of ['allow', 'deny'] as const) {
      const items = verb === 'allow' ? gained : lost
      const typed = switched.filter(one => one.verb === verb)

      if (items.length === 0 && typed.length === 0) continue

      const facts = await stepFacts(team, changed, name, cold, { items: items.length === 0 ? typed.flatMap(one => one.items) : [], everything: false }, NO_GEAR)

      lines.push([stepLine(verb, { name, items, still: [], stuck: [], cold }, facts), ...typed.map(one => one.line)].join(' · '))
    }

    return lines
  }

  /** `/crew permissions` and `/crew permissions <name>`. */
  function permissions(name: string, model = false): Promise<string> {
    return act(async team => {
      const rows = model ? plainRights(view().rights) : view().rights

      const unasked = team.manager.ask === false ? `ask off · ${STILL_ASK}` : ''

      if (name === '') return [...(unasked === '' ? [] : [`${MANAGER} · ${unasked}`]), teamText(rows, { service: hiredRights(team, 'service'), custom: hiredRights(team, 'custom') })].join('\n')
      if (name === MANAGER) return ['the manager is your own session: it has what you have', unasked].filter(part => part !== '').join(' · ')

      const member = findMember(team, name)

      if (member === undefined) return `No member named ${name}.`

      // A submanager is in no list of these rows, and may be given something all the same.
      const own = rightsRow(input(), member)
      const [row = own] = model ? plainRights([own]) : [own]

      return memberText({ ...row, later: laterOf(member, rightsOf(team, member)).map(itemWord) }, { mode: effective(team, member).permissionMode, now })
    })
  }

  /** `/crew catalog` and `/crew catalog <word>`. */
  function catalog(word: string): Promise<string> {
    return unlocked(async () => {
      const gear = await assignable(false)

      return act(async team => (word.trim() === '' ? catalogText(gear) : catalogNames(gear, word, team.members.map(member => ({ name: member.name, rights: rightsOf(team, member) })))))
    })
  }

  /**
   * The boss asks for a member's conversation to be compacted now (design E10): the mark is set, and the scheduler
   * compacts the seat before anything else is run for it. The answer says where that stands; an answer that names a
   * reason sets no mark. A pause does not stand in the way, and a wait after a failed run only delays it.
   */
  function askCompact(team: CrewFile, name: string): string {
    const member = findMember(team, name)
    const stats = host.seats[name]

    if (member === undefined) return `no member ${name}`
    // The conversation is the boss's while he has it open: a second writer would fork its history.
    if (runtime.windows[name] !== undefined) return `${name} is open in a window: type /compact there`
    // Never ran, lost its conversation, or was just cleared.
    if (!member.started || stats?.fresh === true || stats?.cleared === true) return `${name} has nothing to compact`
    if (atLimit(team, host, name)) return limitRefusal(team, name)
    if (stats?.hold !== undefined) return `${name} cannot run: ${firstLine(stats.hold)}`
    if (runtime.elsewhere?.includes(name) === true) return `${name} is open in a terminal`
    // Asked while a compaction of the seat runs (a second press, or one the office began by its own rule): that one
    // is the one he asked for, not one more behind it, and he is told how it ends.
    const under = runtime.running[name]

    if (under?.compact === true) {
      under.asked = true

      return `${name}: compacting`
    }

    runtime.compactAsked[name] = true

    // A run, or one that ended and is not in the books yet.
    return runtime.running[name] !== undefined || host.inflight[name] !== undefined || settlements.some(one => one.seat === name) ? `${name}: compacts when its run ends` : `${name}: compacting`
  }

  function compact(name: string): Promise<string> {
    return act(async team => askCompact(team, name))
  }

  /**
   * A seat goes on in another conversation (design E12): a new session id that has not run (`--session-id` refuses an
   * id that exists, so a new start under the old one cannot work), the registry row of the new id and none for the
   * old, a new window script, and the seat's figures as those of a conversation that is empty and has not been told
   * what is open to it (`cleared`: its first frame is headed like a lost conversation's). What held the seat back
   * goes with the old conversation, and so does what the compaction rules remember of it. A pause stays. Under the
   * mutex; it saves. `typed`: the conversation was started in the member's own window, and may have cost something
   * already: the books keep no total of it. `left`: what the old conversation left, where the seat's record is
   * already a later one (G10). The old id's registry row goes only when the roster that names the new
   * one is on disk: an office that starts from a file that still names the old id finds its row.
   */
  async function reseat(team: CrewFile, member: Member, sessionId: string, typed = false, left?: { record: SeatRecord | undefined }): Promise<void> {
    const name = member.name
    const stats = seat(name)

    setCrew({ ...team, members: team.members.map(one => (one.name === name ? { ...one, sessionId, started: false } : one)) })
    await registerSeat(sys, sessionId, office, name)

    stats.contextTokens = 0
    stats.baseline = 0
    stats.directorySeen = 0
    // The new conversation has made no request: no word of warm or cold, and no model, until it has (G1). What the
    // seat last did (`record`) stays: the new conversation is told of it.
    unstamp(stats)
    // Nor has it read the boss's instructions (G7), or anything of the memory: its first mail is headed with them.
    unseen(stats)
    crewNotes.forget(name)
    // And it is a new one (G9, G10): its first prompt carries the seat's service document and what the conversation
    // before it left, the record as it is now unless the caller knows an earlier one (`left`).
    arrive(stats, sessionId, left === undefined ? stats.record : left.record, typed)
    if (typed) delete stats.sessionUsd
    else stats.sessionUsd = 0
    stats.fresh = false
    stats.cleared = true
    stats.attempts = 0
    delete stats.lastError
    delete stats.hold
    delete stats.doneOrder
    delete stats.compactedFor
    delete runtime.retryAt[name]
    delete runtime.compactAsked[name]
    flips[name] = 0
    untell(`hold:${name}`)
    untell(`fail:${name}`)
    dirty = true
    await save()
    await forgetSeat(sys, member.sessionId)
    await syncScripts(name)
    // What the old conversation's runs left running. No run of the seat is in progress (the callers see to that).
    void sweep([member.sessionId])
  }

  /** `/crew clear <name>` and the pane's `clear`. */
  async function clear(name: string): Promise<string> {
    // Asked once, outside the mutex (a `claude` process): a session somebody opened by hand, without the mod, keeps
    // no beat, and would go on talking to a conversation the seat has left. A check that fails stops nothing.
    const before = crew === undefined ? undefined : findMember(crew, name)
    const live = before === undefined || claude === undefined ? undefined : await liveSessions(sys, claude)

    return act(async team => {
      const member = findMember(team, name)

      if (member === undefined) return `no member ${name}`
      // A run, a compaction, or one that ended and is not in the books yet: its figures are the old conversation's.
      if (runtime.running[name] !== undefined || host.inflight[name] !== undefined || settlements.some(one => one.seat === name)) return `${name} is working`

      const at = await sys.now()

      // From the window's own beat: one that reported a moment ago is not in the office's last look yet.
      if (runtime.windows[name] === 'open' || isOpen(await readBeat(sys, office, name), at)) return `${name}: its window is open`
      if (runtime.windows[name] === 'opening') return `${name}: its window is opening`
      if (live?.includes(member.sessionId) === true) return `${name} is open in a terminal`

      // What the window left and no look has taken yet is booked first, as the turns of the conversation it was: a
      // line found after the seat has left its conversation would read as one of a `/clear` typed in the window.
      const left = await readWindow(sys, office, name)

      if (left !== undefined) await takeWindow(name, left.filter(line => line.n > (host.windows[name] ?? 0)))

      await reseat(team, member, uuid())

      return `${name}: cleared`
    })
  }

  function pause(name: string, on: boolean): Promise<string> {
    return act(async team => {
      const names = name === 'all' ? teamOf(team).map(one => one.name) : [name]
      let next: CrewFile = team

      if (!on && name !== 'all' && atLimit(team, host, name)) return limitRefusal(team, name)

      for (const one of names) {
        const changed = setMember(next, one, { paused: on })

        if ('error' in changed) return changed.error

        next = changed
      }

      setCrew(next)
      await save()

      return `${name}: ${on ? 'paused' : 'resumed'}`
    })
  }

  /** What `run` and `resume` answer for a seat at its limit: neither can start it, and nothing is changed. */
  function limitRefusal(team: CrewFile, name: string): string {
    return `${name}: ${limitNote(limitOf(team, name) ?? 0)}. Raise it: /crew limit ${name} <usd>`
  }

  async function run(name: string): Promise<string> {
    // A seat at its limit is not started, so nothing is made for it either: a copy made here (minutes of git) would
    // be answered with the limit alone, its hold left standing and the files that could not be brought never named.
    if (hostLoaded && !stopped && crew !== undefined && findMember(crew, name) !== undefined && atLimit(crew, host, name)) return limitRefusal(crew, name)

    // A copy that is gone is made again first (design E24); when that cannot be done the seat stays held.
    const copy = await recopy(name)

    if (copy.refused !== undefined) return copy.refused

    return act(async team => {
      if (findMember(team, name) === undefined) return `no member ${name}`
      if (atLimit(team, host, name)) return limitRefusal(team, name)

      const stats = seat(name)
      const changed = setMember(team, name, { paused: false })

      stats.attempts = 0
      delete stats.hold
      delete stats.lastError
      delete runtime.retryAt[name]
      flips[name] = 0
      untell(`hold:${name}`)
      untell(`fail:${name}`)
      dirty = true

      // A window that was asked for and never came is not waited for any longer: the boss wants the seat run.
      if (runtime.opening[name] !== undefined) {
        endOpening(name)

        if (runtime.windows[name] === 'opening') delete runtime.windows[name]
      }

      if (!('error' in changed)) setCrew(changed)

      await save()

      // Step 7, part B: a sync that is ordered for now waited behind the hold too, and starts a run with no mail.
      const syncs = coreNow({ now, crew: crew ?? team, host, runtime }, name)

      return `${name}: ${(host.pending[name]?.length ?? 0) > 0 || syncs ? 'running' : 'nothing waiting'}${copy.tail}`
    })
  }

  function halt(name: string): Promise<string> {
    return act(async team => {
      const changed = setMember(team, name, { paused: true })

      if ('error' in changed) return changed.error

      setCrew(changed)
      children.get(name)?.stop('stopped')
      // A compaction he asked for and that has not started is not started after this.
      delete runtime.compactAsked[name]
      await save()

      // Stopped means stopped: what its runs left running goes too.
      const member = findMember(changed, name)

      if (member !== undefined) void sweep([member.sessionId])

      // A window is the boss's own to close: its runs are stopped, the seat is paused, the window is still there.
      return runtime.windows[name] === 'open' ? `${name}: paused; its window stays open` : `${name}: stopped and paused`
    })
  }

  function budget(scope: string, extra: number): Promise<string> {
    return act(async team => {
      if (!Number.isFinite(extra) || extra <= 0) return 'usage: /crew budget <work|today> +<n>'

      // `today` is the scope of mail that names no work: `day:<UTC-day>` (PROTOCOL 3 Scope). Its extra is the crew's
      // `dayExtra` (config `budgetOf`), so the count stays what was sent and the pane shows the budget that holds.
      const key = scope === 'today' ? `day:${utcDay(await sys.now())}` : scope
      const raised = raiseBudget(team, key, extra)

      if ('error' in raised) return raised.error

      setCrew(raised)
      host.ledger = unpause(host.ledger, key)
      untell(`pause:${key}`)
      dirty = true
      await save()

      return `${scope}: budget ${budgetOf(raised, key)}`
    })
  }

  function limit(who: string, word: string): Promise<string> {
    return act(async team => {
      const set = setLimit(team, who, word)

      if ('error' in set) return set.error

      const at = await sys.now()

      // The answer is by this month's record, and so is who it frees or stops.
      await turnMonth(at)
      setCrew(set.crew)

      for (const name of who === 'all' ? teamOf(set.crew).map(one => one.name) : [who]) limitSetAt[name] = at

      await save()

      if (who === 'all') {
        const value = set.crew.defaults.service.limit

        return [`all: ${value === null ? 'no limit' : `limit ${usd(value)} a month`}`, ...set.kept.map(name => `${name} keeps ${limitOf(set.crew, name) === null ? 'no limit' : usd(limitOf(set.crew, name) ?? 0)}`)].join(' · ')
      }

      // A manager whose last turn was cut does not go on by itself once it may: the mail it had read is in its conversation.
      return `${limitLine(set.crew, host, who)}${who === MANAGER && host.seats[MANAGER]?.cut === 'limit' && !atLimit(set.crew, host, MANAGER) ? ' · its last turn was cut: tell it to go on' : ''}`
    })
  }

  // -------------------------------------------------------------------------------------------------------------
  // The manager's turns and the boss's prompts
  // -------------------------------------------------------------------------------------------------------------

  /**
   * The manager's own spend and context, from a reading of its session. The session's cost is a running total, so
   * the books keep the last one they booked for this conversation and book what a reading holds beyond it: nothing is
   * lost between two readings, whatever the session spent in between (a compaction typed by hand, an agent that
   * ended after its turn). A conversation the books have no total of (a new one after `/clear`, one the seat moved
   * to, the first reading ever) starts the count at its reading: what it cost before the office looked is not this
   * month's. Under the mutex; it saves what it changed.
   */
  async function bookReading(kind: 'unseen' | 'turn' | 'compact', reading: Reading, cut = false, putBack = false): Promise<void> {
    // An office that only watches (another one holds the folder) writes nothing: the books are not its own. Nor
    // does one that was stopped: it gave the folder up, and what its last turn cost is found in the session's total
    // by whoever holds the books next.
    if (!hostLoaded || stopped) return

    const at = await sys.now()

    // A booking outside a cycle: the record is this month's first.
    await turnMonth(at)

    const stats = seat(MANAGER)
    const before = JSON.stringify(stats)
    const known = reading.sessionId !== ''

    // The manager's row counts its turns.
    if (kind === 'turn') stats.runs += 1
    // The mod ended the turn at the limit: kept until its next turn begins, so that a raise can say the manager has
    // to be told to go on. Both in the order the readings were taken: a turn's start is booked behind the end of the
    // turn before it.
    if (cut) stats.cut = 'limit'
    else if (kind === 'unseen') delete stats.cut
    if (reading.contextWindow > 0) stats.contextWindow = reading.contextWindow

    if (known && stats.sessionId !== reading.sessionId) {
      // Another conversation than the one the kept figures are of: it starts empty, and the books have no total of it.
      stats.sessionId = reading.sessionId
      stats.contextTokens = reading.contextTokens
      delete stats.sessionUsd
      unstamp(stats)
    } else if (reading.contextTokens > 0) {
      // The engine has no figure for a conversation that was just compacted until it answers again: the last one stays.
      stats.contextTokens = reading.contextTokens
    }

    // G7: a compaction the mod made of the manager's own conversation: what its summary kept of the boss's
    // instructions is not known, and they ride its next prompt again. (`compacted` hears of one he types himself.)
    if (kind === 'compact') blurSeen(stats, known ? reading.sessionId : undefined)
    // The lists of the memory were put back in the compaction itself, or ride the next prompt whole.
    if (kind === 'compact' && !putBack) crewNotes.forget(MANAGER, known ? reading.sessionId : undefined)

    if (reading.usd === null || !known) {
      tell(`nocost:${MANAGER}`, `${MANAGER}: the engine reports no cost, its limit cannot be held`)
    } else {
      // The engine names a cost (again): should it stop doing so, that is said anew.
      untell(`nocost:${MANAGER}`)

      const kept = stats.sessionUsd

      if (kept === undefined) {
        stats.sessionUsd = reading.usd
      } else {
        // A total below the kept one is another count of the same conversation: a second terminal that opened it
        // earlier and took the office over, a total the engine brought back from an earlier exit, a process that
        // counts from its own start. Which of them is not known, so nothing of it is booked and the count goes on
        // from it, as a member's does: taken as a count from zero, the first two would book the whole conversation
        // a second time.
        const spent = reading.usd - kept

        book(MANAGER, kind, {
          at,
          usd: spent > DUST ? spent : 0,
          total: reading.usd,
          model: reading.model,
          tokensIn: reading.tokensIn ?? 0,
          tokensOut: reading.tokensOut ?? 0,
          // A turn and a compaction happened whatever they cost; nothing unseen is nothing.
          count: kind !== 'unseen',
        })
      }
    }

    if (JSON.stringify(stats) !== before) dirty = true

    // G1: a reading is taken where a turn of the manager starts and where it ends, and after a compaction: each is a
    // moment its model was asked. The model is named by the reading of a turn that ended. Which lifetime its cache
    // entries get is not known here (`cacheShort` stays false), and it has no settings of the crew's (`launchKey`).
    // Behind the comparison above: a reading that found nothing new is no reason to write the books, and its stamp
    // goes to disk with whatever is saved next (a turn's end always is).
    stats.lastRequestAt = at
    if (reading.model !== '') stats.model = reading.model

    await save()
    ui.changed()
  }

  /**
   * A reading as the engine answers it, waited for from the moment the wiring handed it over and for ten seconds at
   * most. Every later reading is booked behind this one and a hand-over waits for the books, so an answer that never
   * comes must not hold them: it is passed like one that failed, and the next reading books what this one would have.
   */
  function inTime(reading: Taken): Promise<Reading> {
    if (!('then' in reading)) return Promise.resolve(reading)

    const late = (): never => {
      throw new Error('the engine did not answer what the session cost')
    }
    // A wait the engine cancels (a hot reload) ends the same way: this office is being replaced.
    const answer = Promise.race([reading, sys.sleep(READING_MS).then(late, late)])

    // Its turn to be booked may come after its answer has failed: that is not left unhandled meanwhile.
    void answer.catch(() => undefined)

    return answer
  }

  /** Books a reading behind the ones taken before it. The engine is waited for outside the mutex. Never rejects. */
  function booked(kind: 'unseen' | 'turn' | 'compact', reading: Taken, cut = false, putBack = false): Promise<void> {
    const answer = inTime(reading)
    // Whatever becomes of this one, the next reading is booked after it.
    const done = (): void => {
      unbooked -= 1
      release()

      // A hand-over that waited for the books (`apply`) has them now.
      if (unbooked === 0 && handWaits) {
        handWaits = false
        kick()
      }
    }

    unbooked += 1
    readings = readings
      .then(async () => {
        const taken = await answer

        await serial(() => bookReading(kind, taken, cut, putBack))
      })
      .catch(error => sys.log(`the manager's spend: ${String(error)}`))
      .then(done, done)

    return readings
  }

  /** The manager's seat goes to the conversation this session holds now, where that is another one than crew.json names. */
  function followManager(): void {
    void serial(async () => {
      const id = await deps.sessionId()
      // This writes crew.json too: from the file as it is (see `act`).
      const team = (await readCrew()) ? crew : undefined

      // After /clear the conversation has a new id: the seat follows it (PROTOCOL 1 Lifecycle).
      if (team === undefined || !hostLoaded || id === '' || id === team.manager.sessionId) return

      setCrew({ ...team, manager: { ...team.manager, sessionId: id } })
      await registerSeat(sys, id, office, MANAGER)
      await save()
      // The launcher names the conversation: the next look writes it again.
      scriptsDue = true
    }).catch(error => sys.log(`the manager's seat: ${String(error)}`))
  }

  function turnStart(origin: 'boss' | 'office', reading?: Taken): void {
    // Two flags the guard reads at once; the rest waits its turn under the mutex.
    runtime.managerBusy = true
    runtime.turnOrigin = origin
    followManager()

    // What the session spent since the books last looked was spent outside every turn the office saw.
    if (reading !== undefined) void booked('unseen', reading)
  }

  function turnEnd(reading?: Taken, cut = false): void {
    runtime.managerBusy = false
    // Everything the manager has written so far was written in a turn that has ended.
    freeN = lastN

    turned = true

    // A conversation that was moved here in the middle of a turn: nobody told of a start. (One that ends before this
    // office has the folder is followed when it has: `movedHere`.)
    if (deps.movedFrom !== undefined) followManager()

    // The turn is in the books before the cycle that follows judges anything by them. A look that comes in between
    // (the timer's, a member's tool result) hands the manager nothing (`apply`).
    if (reading === undefined) kick()
    else void booked('turn', reading, cut).then(kick)
  }

  /** The month's record as a judge outside a cycle may read it: this month's, or nothing when the office has yet to turn it over. */
  async function thisMonth(): Promise<string> {
    const at = await sys.now()

    return localMonth(at, zone(at))
  }

  async function limitDrop(): Promise<string | undefined> {
    try {
      // A manager with no limit keeps no prompt waiting.
      if (crew === undefined || limitOf(crew, MANAGER) === null) return undefined

      // What the manager's last turn cost is in the books first (every reading that was handed over is booked, or passed).
      await readings

      const team = crew
      const limit = team === undefined ? null : limitOf(team, MANAGER)

      // An office that only watches judges by the books it last read: a second terminal on the manager's
      // conversation spends the same seat's money.
      if (team === undefined || limit === null || !hostRead) return undefined

      return (leftOf(team, host, MANAGER, await thisMonth()) ?? 1) > DUST ? undefined : `${MANAGER}: limit reached (${usd(limit)} this month). Raise it: /crew limit ${MANAGER} <usd>`
    } catch {
      return undefined
    }
  }

  async function left(total: number | null): Promise<number | undefined> {
    try {
      // Every reading that was handed over is in the books first (or was passed), the one of the turn that is
      // starting too: the total they keep is then this conversation's. Judged before that, a conversation he has
      // just resumed in this terminal would be measured against the total of the one before it, and its whole past
      // would count as spent this month.
      await readings

      const month = await thisMonth()
      const team = crew
      // The books count this conversation by its running total: what the session holds beyond the total they cover
      // is not in the month's record yet. A total they have not seen, or one below theirs, says nothing of that.
      const kept = host.seats[MANAGER]?.sessionUsd
      const unbooked = total !== null && kept !== undefined && total > kept ? total - kept : 0

      // An office that only watches judges by the books it last read (see `limitDrop`).
      return team === undefined || !hostRead ? undefined : leftOf(team, host, MANAGER, month, unbooked)
    } catch {
      return undefined
    }
  }

  /**
   * The entry of a conversation that has read these rules: its id and what follows from every character of them. Rules that changed since give another one, and so does the id alone, which an older Crew wrote.
   * `beside`: they stood beside a prompt, not in its system prompt, and are gone when that prompt is (`/rewind`).
   */
  function briefedAs(id: string, rules: string, beside = false): string {
    return `${id} ${hash16(rules)}${beside ? BESIDE : ''}`
  }

  function isBriefed(id: string, rules: string): boolean {
    return host.briefed.includes(briefedAs(id, rules)) || host.briefed.includes(briefedAs(id, rules, true))
  }

  /** This conversation has read the manager's rules as they are in `rules`: they need not ride with a prompt. */
  function inPrompt(id: string, rules: string, beside = false): void {
    if (id === '' || isBriefed(id, rules)) return

    host.briefed = [...host.briefed.filter(one => one.split(' ')[0] !== id), briefedAs(id, rules, beside)].slice(-50)
    dirty = true
  }

  /** The manager's conversation `id` was rewound, or summed up in part: what went with the prompts that are gone comes again with the next one. */
  function rewound(id: string): void {
    blurManager(id)
    crewNotes.rewound(id)

    if (!hostLoaded || stopped || !host.briefed.some(one => one.startsWith(`${id} `) && one.endsWith(BESIDE))) return

    host.briefed = host.briefed.filter(one => !one.startsWith(`${id} `))
    dirty = true
  }

  function began(id: string): void {
    if (id === '') return

    born.add(id)
    // On disk at once: a load of new code before its first prompt knows nothing of `born`.
    void serial(async () => {
      if (crew === undefined || !hostLoaded || stopped) return

      inPrompt(id, managerRules(crew, office))
      await save()
    }).catch(error => sys.log(`the manager's new conversation: ${String(error)}`))
  }

  async function mailContext(fresh?: boolean): Promise<{ blocks: string[]; entered: () => void }> {
    const team = crew

    if (team === undefined || !hostLoaded) return { blocks: [], entered: () => undefined }

    const id = await deps.sessionId()
    const rules = managerRules(team, office)

    if (fresh === true || born.delete(id)) inPrompt(id, rules)
    if (isBriefed(id, rules)) return { blocks: [], entered: () => undefined }

    return { blocks: [rules], entered: () => void serial(async () => inPrompt(id, rules, true)).catch(() => undefined) }
  }

  /**
   * G7: what the manager's next prompt carries of the boss's instructions, by the conversation it goes into: the
   * whole list when that conversation has not read it as it is now, the line that takes it back when the list is
   * empty and the conversation still holds one; undefined when there is nothing to say. Never a section of the
   * system prompt: a section that changes does not reach a conversation that has made a request (measured for the
   * manager rules). Beside the boss's own prompt it is a block of context (`bossContext`); a hand-over of team mail
   * is headed with it (`handOver`).
   *
   * Nothing before the office has read its copy of the harness: the books are read first, and a prompt that falls
   * between the two would find an empty list that only means "not read yet", and take the instructions back.
   */
  function instructed(id: string): { text: string; digest: string } | undefined {
    return id === '' || !harnessLoaded ? undefined : harnessDelivery(harness, MANAGER, seenBy(host.seats[MANAGER], id))
  }

  async function bossContext(fresh?: boolean): Promise<{ blocks: string[]; entered: () => void; dropped: () => void }> {
    const none = { blocks: [], entered: () => undefined, dropped: () => undefined }
    const team = crew

    if (team === undefined || !hostLoaded) return none

    const id = await deps.sessionId()
    const rules = managerRules(team, office)

    if (fresh === true || born.delete(id)) inPrompt(id, rules)

    // A conversation that had sent a request before it became the manager's never gets the rules in its system
    // prompt (measured: a section added mid-conversation does not reach the model): they ride its next prompt, once. So do rules that changed since it read them.
    const brief = !isBriefed(id, rules)
    // Nothing rides for a manager at its spend limit: the wiring drops the prompt, and no mail is spent on one.
    const riding = runtime.submitting.length > 0 || atLimit(team, host, MANAGER) ? [] : rideAlong(host.pending[MANAGER] ?? [])
    // Until the prompt has entered (or was dropped) the mail that rides is spoken for: the scheduler must not hand it
    // over too. Marked before anything is awaited, so no cycle starts a hand-over of it in between. A prompt nothing
    // rides on marks nothing and clears nothing: a hand-over of the office may be under way, and its mark has to
    // stay, or the next cycle hands the same mail over a second time.
    const spoken = riding.length > 0

    if (spoken) runtime.submitting = riding.map(env => env.id)

    const owed = openTo(host.ledger, MANAGER).filter(item => item.deliveredAt !== undefined)
    // G7: the boss's instructions for the manager, when this conversation has not read them as they are now.
    const due = instructed(id)
    const blocks = [...(brief ? [rules] : []), ...(due === undefined ? [] : [due.text])]
    const refused = refusals(riding)
    // What the manager is given of the memory (PROTOCOL 22); nothing at its spend limit, where the prompt is dropped.
    const noted = atLimit(team, host, MANAGER) ? undefined : await crewNotes.forManager(id)

    if (noted !== undefined && noted.text !== '') blocks.push(noted.text)

    try {
      if (riding.length > 0 || owed.length > 0) blocks.push(...bossBlocks(riding, owed, { ...(await frameCtx(MANAGER, riding, team, { again: false })), after: refused.after }))
    } catch (error) {
      if (spoken) runtime.submitting = []

      throw error
    }

    if (blocks.length === 0 && noted === undefined) return none

    return {
      blocks,
      entered: () =>
        void serial(async () => {
          const ids = new Set(riding.map(env => env.id))

          if (spoken) runtime.submitting = []
          // Another office took the folder since the prompt was put together: the books are not this one's to write.
          if (!hostLoaded) return

          host.pending = { ...host.pending, [MANAGER]: (host.pending[MANAGER] ?? []).filter(env => !ids.has(env.id)) }
          host.ledger = deliver(host.ledger, riding, MANAGER, await sys.now())

          if (brief) inPrompt(id, rules, true)
          // Only here, where the prompt entered: one that was dropped has told the conversation nothing.
          if (due !== undefined) noteSeen(seat(MANAGER), id, due.digest, true)
          if (noted !== undefined) await crewNotes.entered(noted)
          toldRefusals(refused.told)

          dirty = true
          await save()
        })
          // A disk that refuses the books now has them with the next look.
          .catch(error => sys.log(`the books after a prompt of the boss: ${String(error)}`))
          .then(release),
      dropped: () => {
        if (spoken) runtime.submitting = []

        release()
      },
    }
  }

  function spend(period?: string): Promise<string> {
    return act(async team => {
      const at = await sys.now()
      const asked = periodOf(period ?? '', localMonth(at, zone(at)))

      if ('error' in asked) return asked.error

      const log = await readSpend(sys, office, asked.month)

      // A limit is a month's: it stands beside a month's figure, not beside the sum of every month.
      const limits = asked.month === undefined ? {} : Object.fromEntries([MANAGER, ...team.members.map(one => one.name)].map(name => [name, limitOf(team, name)]))

      return 'unreadable' in log ? `${log.unreadable} cannot be read` : spendText(asked.label, log.lines, limits)
    })
  }

  function guardCtx(cwd: string): GuardCtx {
    const team = crew
    // The boss's own folders: every repo a copy is made of, and the working tree a hire was typed in when that is
    // another one of his.
    const sources = [...new Set((team?.members ?? []).flatMap(one => (one.source === undefined ? [] : [one.source, ...(one.tree === undefined ? [] : [one.tree])])))]
    // What a session started in the office would load as its instructions, settings and servers.
    const loaded = [office, join(office, 'manager'), join(office, 'members')].flatMap(folder => [join(folder, 'CLAUDE.md'), join(folder, 'CLAUDE.local.md'), join(folder, '.claude')])
    // The files he double-clicks: what stands in them runs with his rights.
    const launchers = ['cmd', 'command', 'sh'].flatMap(ext => [...(team === undefined || team.product === '' ? [] : [join(office, `open-${team.product}.${ext}`)]), join(office, `crew-back.${ext}`)])

    return {
      role: 'manager',
      seat: MANAGER,
      cwd,
      office,
      ...(sys.home === undefined ? {} : { home: sys.home }),
      pluginRoot,
      ...(deliveredFrom === undefined ? {} : { delivered: deliveredFrom }),
      // A member that works in a copy: its whole folder in the office, the document beside the copy included.
      roots: (team?.members ?? []).filter(one => one.kind === 'service').map(one => ({ name: one.name, root: one.worktree === undefined ? one.root : paths.member(one.name) })),
      ...(sources.length === 0 ? {} : { sources }),
      sealed: [...launchers, join(office, 'manager', '.mcp.json'), ...loaded],
      readRepos: team?.manager.readRepos ?? false,
      mailTurn: runtime.managerBusy && runtime.turnOrigin === 'office',
      sessionNames: (team?.members ?? []).map(one => `${team?.product ?? ''}-${one.name}`),
    }
  }

  /** `/crew back` and `/crew now`: outside the mutex (git works), and only where this office holds the folder. */
  async function changeNow(does: () => Promise<string> | undefined): Promise<string> {
    if (changer !== undefined && runtime.halted === OFFICE_ELSEWHERE) return `the office is not ready: ${OFFICE_ELSEWHERE}`

    return unlocked(async () => (await does()) ?? 'Crew cannot be changed in this session')
  }

  function input(): PlanInput {
    return { now, crew: crew ?? newCrew('', '', 0), host, runtime }
  }

  function view(): View {
    // Where a member's window script lies (the pane fills in the name), once the kind of machine is known.
    const script = platform === undefined ? '' : join(paths.openDir, scriptFile('{name}', platform))

    if (crew === undefined) return { product: '', office, halted: runtime.halted ?? 'starting', script, rows: [], monthUsd: 0, models: [], works: [], mail: [], rights: [], instructions: [], hooks: [], books: [], latest: [] }

    const change = changer?.view(Object.keys(runtime.running))

    return { ...buildView({ now, crew, host, runtime }, office, script, harness, modules.memoryWith(crewNotes.rows())), ...(change === undefined ? {} : { change }) }
  }

  /**
   * How long until the next look when nothing announces itself. Everything that can be an event is one (a tool call,
   * a turn or run ending, a command each kick a cycle at once); the timer is for what nobody announces: a member's
   * session the boss opened by hand, a hand edit of crew.json, a wait that ran out. 2 s while something moves or
   * could start, 5 s at rest, 15 s once nothing has moved for two minutes.
   */
  function nextLook(): number {
    const moving =
      changer?.waits() === true ||
      Object.keys(runtime.running).length > 0 ||
      runtime.submitting.length > 0 ||
      Object.values(host.outgoing).some(queue => queue.length > 0) ||
      (crew !== undefined && hostLoaded && runtime.halted === undefined && startable({ now, crew, host, runtime }).length > 0)

    if (moving) {
      movedAt = now

      return 2000
    }

    // A window that is open or was asked for is watched at this pace however long nothing else moves: its beat goes
    // stale in 90 s, and what the boss does in it is booked while he does it.
    if (Object.keys(runtime.windows).length > 0) return 5000

    // Its conversation was moved here a moment ago, and the office it was moved from is about to give the folder up.
    if (deps.movedFrom !== undefined && !hostLoaded && begunAt !== undefined && now - begunAt < MOVED_MS) return 2000

    return now - movedAt > 120_000 ? 15_000 : 5000
  }

  /**
   * On the way to the next look it is asked every three seconds whether anybody still sees this session: that is one
   * question to the engine in this process, with no file and no process behind it. The answer brings the look forward
   * when the folder is to be given up, and keeps every look back in an office that nobody sees and that holds nothing.
   */
  async function ticking(): Promise<void> {
    while (!stopped) {
      let gone = false

      for (let left = nextLook(); left > 0 && !stopped && !gone; left -= HIDDEN_LOOK_MS) {
        await sys.sleep(deps.hidden === undefined ? left : Math.min(left, HIDDEN_LOOK_MS))

        if (deps.hidden === undefined) break

        gone = await deps.hidden()
      }

      if (!stopped && (!gone || hostLoaded)) kick()
    }
  }

  return {
    start: async () => {
      if (retired) return

      stopped = false
      kick()
      // The first cycle is queued ahead of this: when it resolves, the files are loaded.
      await serial(async () => undefined)

      // The timer ends when `stop()` is called, or when the engine cancels its wait (a hot reload).
      if (deps.autoTick !== false) void ticking().catch(() => undefined)
    },
    stop: async () => {
      const team = hostLoaded ? crew : undefined

      stopped = true

      for (const child of children.values()) child.stop('stopped')

      // A beat on its way lands first, or it would take the folder back.
      await beating.catch(() => undefined)

      // An office that only watched (another one holds the folder) has nothing to give up and nothing to end: the
      // members' runs are the other office's, and they carry the same marks. The same goes for one whose place a
      // newer load of the code has taken.
      const load = loadNow()

      if (!beats || (load !== undefined && (await replaced(sys, office, deps.nonce, load)))) return

      // Nothing a member started outlives the team: "close the terminal and the team stops". Nobody waits for it.
      if (team !== undefined) void sweep(team.members.map(one => one.sessionId))

      // The folder is given up at once: the next office need not wait for the beat to go stale.
      await unbeat(sys, office, deps.nonce, load)
    },
    kick,
    settled: () => (quiet() ? Promise.resolve() : new Promise<void>(done => waiters.push(done))),
    input,
    view,
    guardCtx,
    send,
    card,
    work,
    change,
    status: () => {
      const now = view()

      return statusText({ ...now, rights: plainRights(now.rights) })
    },
    turnStart,
    turnEnd,
    reading: (taken, putBack = false) => void booked('compact', taken, false, putBack),
    spend,
    limit,
    limitDrop,
    left,
    bossContext,
    mailContext,
    began,
    compacted: async later => {
      await deps.sessionId().then(blurManager, () => undefined)

      return crewNotes.compacted(later)
    },
    rewound,
    note: crewNotes.note,
    decide: crewNotes.decide,
    notes: crewNotes.text,
    sheet: crewNotes.sheet,
    shareNote: crewNotes.share,
    refuseNote: crewNotes.refuse,
    dropNote: crewNotes.drop,
    book: crewNotes.book,
    instruct,
    instructions,
    uninstruct,
    hook,
    hooks,
    unhook,
    harness: () => harness,
    allow: words => unlocked(async () => (await regrantWords('allow', words, true)).text),
    deny: words => unlocked(async () => (await regrantWords('deny', words, true)).text),
    press: (verb, name, items) => unlocked(async () => (items.length === 0 ? '' : (await regrant(verb, [{ who: [name], items: [...items], everything: false }], true)).text)),
    allowFacts,
    setFacts,
    allowAsked: asked => unlocked(async () => (await regrant('allow', asked.grants, true, asked.gains)).text),
    permissions,
    catalog,
    // Two members may have the same thing in their repositories: a row for each, with whose it is.
    gear: async () => [...new Map((await gearNow()).items.map(({ kind, name, from, of }) => [`${kind}|${name}|${from}|${from === 'repository' ? (of ?? '') : ''}`, { kind, name, from, ...(from === 'repository' && of !== undefined ? { of } : {}) }])).values()],
    hire,
    submanager: (name, members) => act(() => modules.submanager(name, members)),
    move: (members, to) => act(() => modules.move(members, to)),
    hand: (member, work) => act(() => modules.hand(member, work)),
    placeFacts: async (sub, rest) => (crew === undefined ? { lines: [] } : modules.facts(sub, rest)),
    fire,
    bring: (name, file) => unlocked(() => bring(name, file)),
    set,
    fetch: fetchNow,
    coreSync: coreCommand,
    pause,
    run: name => unlocked(() => run(name)),
    compact,
    clear: name => unlocked(() => clear(name)),
    open,
    halt,
    budget,
    close: (id, sure) => act(async team => (sure === true ? undefined : await modules.mayClose(id)) ?? shut(team, id)),
    closeAsk: id => (crew === undefined ? undefined : modules.closeAsk(id)),
    changes: () => (changer === undefined ? Promise.resolve('no changes') : unlocked(() => changer.changes(zone))),
    back: () => changeNow(() => changer?.back()),
    changeNow: () => changeNow(() => changer?.now()),
    changing: () => changer?.waits() === true,
    changeFacts: async sub => (hostLoaded ? ((await changer?.facts(sub)) ?? []) : []),
  }
}
