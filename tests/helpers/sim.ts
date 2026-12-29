// A whole crew on one machine in memory, for tests/office-sim.test.ts. The office is the real one (`createOffice`) on a
// fake `Sys`. Every child it starts is played here the way `claude -p` behaves: it keeps one conversation per session
// id and refuses the two ways the CLI refuses, loads the real member side of the mod (`createMember`), and writes the
// stream a run writes, tool call by tool call. What a member's model does in a run is a script the test gives; what
// the manager's model does in a turn is one too.
//
// Nothing waits on real time. The clock is the fake's: a run and a tool call move it a little (a model takes its
// time), the office's own waits move it, and the test moves it the rest of the way.

import { test } from 'claude-code/testing'

import { addMember, addSub, newCrew } from '../../src/core/config'
import { isUnder } from '../../src/core/paths'
import type { CrewFile, Envelope, ExecOpts, HostFile, Member, Modules, OpenItem, Policy, Reading, SeatRow, Sys } from '../../src/core/types'
import { createOffice } from '../../src/host/host'
import type { Gear } from '../../src/core/gear'
import type { Office } from '../../src/host/host'
import { loadHost, officePaths, readOutbox, saveCrew, saveModules } from '../../src/io/office'
import { createMember } from '../../src/member/member'
import type { CheckEnd, CheckInput, Checks } from '../../src/io/checks'
import { codeOf } from '../../src/io/code'
import type { SessionGear } from '../../src/io/gear'
import { liveOf } from '../../src/io/live'
import { fakeGit } from './fakegit'
import type { FakeGit } from './fakegit'
import { fakeStore } from './fakestore'
import type { FakeStore } from './fakestore'
import { fakeSys } from './fakesys'
import type { FakeSys } from './fakesys'

export const OFFICE = '/Users/b/crew/shop'
export const PLUGIN_ROOT = '/Users/b/tools/crew'
export const HOME = '/Users/b'
/** 2026-11-10 12:00 UTC, the fake's own start: far from midnight, so no scenario crosses a day by accident. */
export const NOON = Date.UTC(2026, 10, 10, 12, 0, 0)
export const DAY = '2026-11-10'
export const SECOND = 1000
export const MINUTE = 60_000
export const MANAGER_SESSION = 'mmmmmmmm-0000-4000-8000-000000000000'

/** Folders on the fake disk a hire can name. */
const REPOS = ['orders', 'payments', 'inventory', 'shipping']

/** What a run costs in time before its model has read the prompt, and what one tool call takes. */
const BOOT_MS = 2000
const TOOL_MS = 500

/**
 * A lean member's conversation right after it starts (measured 9.4k), and what the engine counts as kept
 * by a `/compact` (`post_tokens`): the messages alone. The system prompt and the tools are not in that count, so the
 * conversation's next request weighs both together (measured: 1,568 to 6,821 counted, 11,982 to 21,592 weighed).
 */
const FRESH_TOKENS = 9400
const COMPACTED_TOKENS = 3000
const REPLY_TOKENS = 40

/**
 * How many turns of the event loop pass with no call to the machine before a wait gives up (`until`), and before the
 * crew counts as at rest (`rest`): the second is the longer one, so a wait that fails is known before the rest ends.
 */
const GIVE_UP = 400
const AT_REST = 600

/**
 * Where a test is stopped. Everything here runs between two turns of the event loop, so an office that never comes to
 * rest (a child started again and again, a cycle that asks for one more for ever) would not fail a test: it would
 * hang the runner. Far above what any scenario needs.
 */
const MAX_CHILDREN = 300
const MAX_TURNS = 3_000_000

const MODEL = 'claude-sonnet-5'
const LEAN = ['Bash', 'Edit', 'Glob', 'Grep', 'Read', 'Write']

/** The manager's own model and its window, and what the engine counts for one of its turns. */
const MANAGER_MODEL = 'claude-fable-5'
const MANAGER_WINDOW = 200_000
const TURN_TOKENS = { in: 9000, out: 200 }

// What unwinds a script whose child the office has ended: a killed process does nothing more.
const KILLED = new Error('the child was ended')

type Json = Record<string, unknown>

/**
 * The office's two tools of a member, as its model calls them. `late`: the call's lines reach the office only with the
 * last lines of the run (a stream comes in pieces of any size), so the office takes nothing in before the run is over.
 */
export type MemberTools = {
  send: (input: Json, when?: 'late') => Promise<string>
  card: (input: Json, when?: 'late') => Promise<string>
  /** The tools of the memory; `agent`: a subagent of the member calls. (`decide` is there for every seat here: who may is the tool's own to say.) */
  note: (input: Json, agent?: 'agent') => Promise<string>
  decide: (input: Json, agent?: 'agent') => Promise<string>
}

/** With `changes`: the store of Crew's code on this machine, and what the checks of a release answer. */
export type Changing = {
  git: FakeStore
  /** Undefined: every check passes. */
  checked: (() => CheckEnd | Promise<CheckEnd>) | undefined
  /** What was asked of the checks, in order. */
  checks: CheckInput[]
  /** How often the tests of the released version were run ahead. */
  baselines: number
}

/** One message of a frame, from its header line (`#or1 ask from orders · W-1 …`). */
export type Mail = { id: string; kind: string; from: string }

/** One run of a member, as its script sees it. */
export type MemberRun = MemberTools & {
  seat: string
  /** Which run of the crew this is, and which run of this seat: both count from 1. */
  n: number
  nth: number
  /** The prompt the office wrote. */
  frame: string
  /** The messages of the batch, in frame order. */
  mail: Mail[]
  /** The batch ids the office recorded before it started the run (host.json `inflight`). */
  batch: string[]
  /** Started with `--session-id` (a new conversation), not `--resume`. */
  fresh: boolean
  /** The tool `release` of the member that changes Crew. */
  release: (input: Json) => Promise<string>
  /** Its model writes a file of its clone. */
  edit: (name: string, text: string) => Promise<void>
  /** The environment the child was started with. */
  env: Record<string, string>
  /** The model works for a while: the clock moves, the conversation grows, and what it has cost so far (`usd`) is in the conversation's total at once, as each answer of a real run is. */
  work: (cost: { ms?: number; tokens?: number; usd?: number }) => void
  /** Resolves once the office has taken in everything this run has sent so far (a tool result makes it look). */
  seen: () => Promise<void>
  /**
   * The engine compacts the conversation in the middle of the run (its own autocompact): the stream shows the boundary
   * and the run goes on from the summary. The boundary's fields are those of the recorded `/compact` run
   * (tests/fixtures/stream.ts); a compaction the engine made by itself was never recorded, and its `trigger` word
   * here is the sim's own.
   */
  compacts: () => void
  /** The same with the mod's own hook on the compaction, as the engine calls it: what it put back into the conversation, once that is done. */
  compactsWell: () => Promise<string | undefined>
  /** Settles when the office ends the child. A script that awaits it is a run that never ends by itself. */
  stopped: Promise<void>
}

/** How a run ends. Nothing given: it ends well with the text `ok`. */
export type Ending = {
  /** The run's final text. */
  text?: string
  /** What this run cost (not the conversation's running total). */
  costUsd?: number
  /** Commands the permission mode refused in this run, as the result event lists them. */
  denied?: string[]
  /**
   * The run fails: with a `result` event that carries this error, or by dying with this on stderr and no result.
   * `costUsd`: what the result names as the wake's own cost (the engine counted the failed turn). `spent`: what the
   * conversation's total grew by without any result naming it (a turn that was cut, a child that died).
   *
   * Two things here are the sim's own assumption, not recorded from the CLI (the real-session driver is to measure
   * them): that what a child spent before it died or was stopped is in the total its conversation's next run
   * reports (`spent`, and `work({ usd })` of a run that is ended), and that a failed result can name a cost of its
   * own (`costUsd`; the two failed results on record name none). A third: `text`, a failed result that carries a
   * text of its own (an error of the provider that the engine writes as the turn's answer); the two on record
   * carry none.
   */
  fail?: { result: string; costUsd?: number; spent?: number; text?: string } | { stderr: string; code?: number; spent?: number }
}

export type Script = (run: MemberRun) => Promise<Ending | void> | Ending | void

/** The manager's tools, as its model calls them in a turn. */
export type ManagerTools = {
  send: (input: Json) => Promise<string>
  card: (input: Json) => Promise<string>
  work: (input: Json) => Promise<string>
  status: () => string
  /** `typed`: what the boss typed that counts in this turn; without it, a turn no prompt of theirs is in. */
  note: (input: Json, typed?: string[], agent?: 'agent') => Promise<string>
  decide: (input: Json, typed?: string[], agent?: 'agent') => Promise<string>
}

/** A turn of the manager's model that the office started with team mail. */
export type MailScript = (turn: ManagerTools & { frame: string; mail: Mail[] }) => Promise<void> | void

export type RunRecord = {
  n: number
  seat: string
  nth: number
  batch: string[]
  frame: string
  fresh: boolean
  argv: string[]
  startedAt: number
  /** Seats whose child was alive when this one got its prompt, itself included. */
  beside: string[]
  /** Every answer its tools gave, in order. */
  answers: string[]
  /** `running` until the child is gone. */
  ended: 'running' | 'ok' | 'failed' | 'stopped'
}

export type Handed = {
  frame: string
  /** The ids of the messages in the prompt. */
  ids: string[]
  at: number
  /** What was open in the books when the prompt was handed over. */
  open: OpenItem[]
  /** What each seat had spent this month by the books when the prompt was handed over. */
  spent: Record<string, number>
}

/** What one office showed the boss. */
export type Shown = { toasts: string[]; notified: string[]; lines: string[] }

export type Sim = {
  /** The machine: files, store, clock, logs, every spawn request. */
  sys: FakeSys
  /** Git on that machine: every folder a hire can name is a repo with one commit, on `main`. */
  git: FakeGit
  /** What Crew's own code has here (`changes`); it throws where the sim was made without. */
  changing: Changing
  /** The office that runs now; `restart` puts a new one here. */
  office: Office
  paths: ReturnType<typeof officePaths>
  /** Every run in which a member's model got a prompt, oldest first. Compaction runs are in `compactions`. */
  runs: RunRecord[]
  /** Seats that were compacted, in order. */
  compactions: string[]
  /** Every prompt the office handed the manager's model. */
  handed: Handed[]
  /** Who was woken with what, in order: `run orders m1`, `end orders`, `manager pa1 in1`, `compact orders`, `refused orders: …`. */
  trace: string[]
  /** What the boss was shown by the office that runs now. */
  shown: Shown
  /** How often this terminal's office asked for the pane to be drawn. */
  redraws: number
  /** The most member children alive at one time. */
  peak: number
  /** Processes that members' runs left running (a server for a colleague's check): pid → the session id whose mark they carry. */
  left: Map<number, string>
  /** The pids the office asked to end, in order. */
  ended: number[]
  /** What a member's model does in a run. A seat with no script ends every run with `ok` and does nothing. */
  script: (seat: string, script: Script) => void
  /** What the manager's model does in a turn the office starts. Without one the prompt is only recorded. */
  onMail: (script: MailScript | undefined) => void
  /** Session ids `claude agents --json` lists besides the crew's own children: sessions open in another terminal. */
  elsewhere: Set<string>
  /** Knobs of the machine. */
  knobs: {
    /** `claude agents --json` fails. */
    agentsDown: boolean
    /** Called before each `claude agents --json` is answered, with how many were asked so far (this one included). */
    onAgents: ((asked: number) => void) | undefined
    /** Seats whose runs load without the mod (`system/init` lists no crew tool). */
    noMod: Set<string>
    /** Seats whose child cannot be started, with the reason. */
    cannotStart: Map<string, string>
    /** Seats whose conversation can neither be resumed ("No conversation found") nor started ("already in use"). */
    unreadable: Set<string>
    /** The engine refuses the office's prompts to the manager, with this reason. */
    refuseMail: string | undefined
    /** The engine is slow to take the office's prompts: a hand-over resolves only when this does. */
    mailGate: Promise<void> | undefined
    /** `/compact` runs fail. */
    compactFails: boolean
    /** The mod's hook on a compaction does not run in a `/compact` run: nothing is put back into the conversation. */
    noHook: boolean
    /** A compaction takes its time: it ends only when this resolves. */
    compactGate: Promise<void> | undefined
    /** Seats whose model takes its time: the answer to a run's first request begins only when this resolves. */
    slowAnswer: Map<string, Promise<void>>
    /** Seats whose last run left a background task behind: the engine opens their next wake with the task's notification and closes it with a `result` of its own, before the run's prompt has its turn. */
    staleTask: Set<string>
    /** What the triage classifier answers; undefined = it cannot decide. */
    triage: ((text: string) => string | undefined) | undefined
    /** The manager's session id (it changes after `/clear`). */
    managerSession: string
    /** The disk refuses to write the paths this names (a full disk, a locked file): the write rejects. */
    diskFull: ((path: string) => boolean) | undefined
    /** The context window a run's result reports for its model (1,000,000 in every recording); 0 = it names none. */
    window: number
    /** What a turn of the manager's model costs: its session's running total grows by it when the turn ends. 0 unless a test says so. */
    turnUsd: number
    /** A git command takes its time (a checkout of a big repo), or one of the programs that copy a file does: the command, its words joined by spaces, is answered only when what this returns for it resolves. */
    gitGate: ((command: string) => Promise<void> | undefined) | undefined
    /** Commands of the machine a test plays itself (`uname`, `chmod`, a terminal's start); undefined = not this one. */
    exec: ((argv: string[], opts?: { cwd?: string; timeoutMs?: number }) => { code: number; stdout: string; stderr: string } | undefined) | undefined
    /** The manager's own session draws in the fullscreen layout. */
    fullscreen: boolean
    /** What the manager's own session says it has: the built-in skills, and the connectors. Undefined: it does not say. */
    session: SessionGear | undefined
    /**
     * How long the cache entries live that a run's own conversation writes, as its result's usage splits them
     * (recorded: `usage.cache_creation`, one-hour entries for a member's run on a subscription; a run whose own
     * entries live five minutes was never recorded, `'5m'` is the same result with the figure in the other field).
     * Undefined: the result does not split them.
     */
    cache: '5m' | '1h' | undefined
  }
  /** A conversation costs this much more without the office seeing it happen (a compaction typed by hand, a turn in the seat's own window). */
  spendUnseen: (seat: string, usd: number) => void
  /** A conversation's transcript is gone: its next `--resume` is refused. */
  forget: (seat: string) => void
  /**
   * A conversation exists that no run made: the boss had a turn with a member in its own window, and that session
   * wrote the transcript. A run can resume it, and `--session-id` is refused for it. (A test that only writes a
   * window's line has made no conversation: the run after it finds none.)
   */
  talked: (sessionId: string) => void
  /** A prompt the boss types that goes to the manager's model: held mail rides it (as the wiring does), then the turn. Answers the context blocks. */
  boss: (turn?: (tools: ManagerTools) => Promise<void> | void) => Promise<string[]>
  /** Waits until nothing moves any more, checks that the office says the same (unless a run was left hanging), and throws what a script threw. */
  settle: () => Promise<void>
  /** Waits until nothing moves any more, and throws what a script threw. For an office that was stopped. */
  rest: () => Promise<void>
  /** Waits for a condition; fails when the crew came to rest without it. */
  until: (holds: () => boolean, what: string) => Promise<void>
  /** Moves the clock and lets the office look once (its timer's kick). */
  tick: (ms: number) => Promise<void>
  /** Lets time pass the way the office's timer would see it: a look every 5 s. */
  pass: (ms: number) => Promise<void>
  /**
   * The manager's session goes away and one starts on the same folder: the running office is stopped (its children end
   * with it) and a new one is started. `nonce`: the new session's, when it is another session and not a reload of the
   * same one. `died`: the old session did not end, it was killed, so it handed nothing over: its beat stays as it was.
   */
  restart: (nonce?: string, died?: 'died') => Promise<void>
  /** One more office on the same folder (another terminal, or with `load` a later load of the code in this one); it does not replace the running one. */
  another: (nonce: string, load?: string) => Promise<{ office: Office; shown: Shown; handed: Handed[] }>
  // ---- Readers
  host: () => HostFile
  crew: () => CrewFile
  member: (name: string) => Member
  row: (name: string) => SeatRow
  /** Ids of what is open in the books, oldest first. */
  open: () => string[]
  /** Ids queued for a seat. */
  pending: (seat: string) => string[]
  /** Everything an owner wrote to its outbox today. */
  sent: (owner: string) => Promise<Envelope[]>
  /** The runs of one seat, as `ids of the batch` joined by a space. */
  woke: (seat: string) => string[]
}

/** Crew as it is delivered here: a few files, the ones the store asks for among them. */
const CREW_FILES: Record<string, string> = {
  '.claude-plugin/plugin.json': '{"name":"crew","version":"0.1.0"}',
  'hooks/hooks.json': '{"modules":["./register.tsx"]}',
  'hooks/register.tsx': 'one\n',
  'src/a.ts': 'a\n',
}

/** The checks of a release as a test has them: no process, its own answer. */
function checks(changing: Changing): Checks {
  return {
    check: async input => {
      changing.checks.push(input)

      return (await changing.checked?.()) ?? { removed: 0, known: 0 }
    },
    baseline: async () => {
      changing.baselines += 1
    },
  }
}

const line = (event: Json): string => JSON.stringify(event) + '\n'

const tokensOf = (text: string): number => Math.ceil(text.length / 4)

const HEADER = /^#([A-Za-z]+\d+) ([a-z]+)(?: \(forced past triage\))? from (the boss|[a-z][a-z0-9-]*)/

/** The messages of a frame's batch. (The open orders that head a frame after a lost conversation are not the batch.) */
export function mailOf(frame: string): Mail[] {
  const lines = frame.split('\n')
  const start = lines.findIndex(one => /^\[crew\] \d+ messages?/.test(one))

  return lines.slice(start + 1).flatMap(one => {
    const found = HEADER.exec(one)

    return found === null ? [] : [{ id: found[1] ?? '', kind: found[2] ?? '', from: found[3] === 'the boss' ? 'boss' : (found[3] ?? '') }]
  })
}

/** The session id of the nth seeded member: `11111111-1111-4111-8111-111111111111`, `2222…`, … */
function seededSession(at: number): string {
  const d = (at + 1).toString(16)

  return `${d.repeat(8)}-${d.repeat(4)}-4${d.repeat(3)}-8${d.repeat(3)}-${d.repeat(12)}`
}

/** A gate a script can wait at until the test opens it. */
export function latch(): { opened: Promise<void>; open: () => void } {
  let open = (): void => {}
  const opened = new Promise<void>(resolve => {
    open = resolve
  })

  return { opened, open }
}

/**
 * A claim the code does not keep yet, because of a defect in a module this test file does not own (the kit has no
 * `test.todo`). The body sets the scene, which has to work, and returns the claim. The test passes while the claim
 * fails, and fails the day the claim holds: then the `todo` comes off and it is a test like the others.
 */
export function todo(name: string, body: () => Promise<() => void | Promise<void>>): void {
  test(`TODO ${name}`, async () => {
    const claim = await body()
    let kept = true

    try {
      await claim()
    } catch {
      kept = false
    }

    if (kept) throw new Error(`this holds now: make the todo "${name}" a test`)
  })
}

/** `/crew fire <name>` and a yes to its question: the answer of the work, or of the command where there was nothing to ask. */
export async function fire(office: Pick<Office, 'fire'>, name: string): Promise<string> {
  const asked = await office.fire(name)

  return 'said' in asked ? asked.said : asked.go()
}

/**
 * A crew on a fake machine with its office started. `members`: service members that were hired and onboarded before
 * (each has a conversation and `started`); none = an empty crew, for hiring. `policy` overrides the defaults.
 * `claude`: the one path a working `claude` is at (by default it is found wherever the office looks). `offsetMin`: the
 * boss's time zone, in minutes east of UTC (UTC unless given: no scenario depends on where the tests are run).
 * `readings`: false = the manager's turns reach the office without a reading of its session. By default every turn
 * the sim plays (`boss`, a mail turn) hands one over where it starts and where it ends, as the wiring does
 * (hooks/register.tsx `turn.start`, `turn.complete`). `load`: the load of the mod's code the office belongs to; none
 * unless given, as for an office that is not told. `gear`: what the boss has that can be assigned, in place of the look
 * at the machine. `modules`: each submanager with its members; it is on the team behind them, and has had a conversation.
 */
export async function simOf(init: { members?: string[]; policy?: Partial<Policy>; claude?: string; offsetMin?: number; readings?: boolean; load?: string; changes?: boolean; gear?: (fresh: boolean) => Promise<Gear>; modules?: Modules } = {}): Promise<Sim> {
  const fake = fakeSys({ home: HOME, files: Object.fromEntries(REPOS.map(name => [`/code/${name}/go.mod`, `module ${name}\n`])) })
  const changing: Changing | undefined = init.changes === true ? { git: fakeStore(fake), checked: undefined, checks: [], baselines: 0 } : undefined

  if (changing !== undefined) {
    for (const [name, text] of Object.entries(CREW_FILES)) fake.files.set(`${PLUGIN_ROOT}/${name}`, text)

    changing.git.commit(PLUGIN_ROOT, 'one')
  }
  const paths = officePaths(OFFICE)
  const git = fakeGit(fake)

  for (const name of REPOS) git.repo(`/code/${name}`)

  // Calls to the machine are counted: while anything is under way they keep coming, so a stretch without one means
  // every part of the crew waits on something outside it (`rest`, `until`).
  let ops = 0
  const counted = <A extends unknown[], R>(call: (...args: A) => R): ((...args: A) => R) => {
    return (...args) => {
      ops += 1

      return call(...args)
    }
  }
  // A wait of five seconds or more is a timer the office set for later (the end of a cold start's hold), not a pause
  // in its work: it rings when the clock has passed its time, however the clock got there.
  const timers: { at: number; ring: () => void }[] = []
  const ringDue = (): void => {
    for (const timer of timers.filter(one => one.at <= fake.clock.now).sort((a, b) => a.at - b.at)) {
      timers.splice(timers.indexOf(timer), 1)
      timer.ring()
    }
  }
  const sleep = (ms: number): Promise<void> => (ms < 5 * SECOND ? fake.sleep(ms).then(ringDue) : new Promise<void>(ring => void timers.push({ at: fake.clock.now + ms, ring })))
  const sys: Sys = {
    now: counted(fake.now),
    read: counted(fake.read),
    write: counted(async (path: string, text: string) => {
      if (sim.knobs.diskFull?.(path) === true) throw new Error('ENOSPC: no space left on device')

      return fake.write(path, text)
    }),
    create: counted(async (path: string, text: string) => {
      if (sim.knobs.diskFull?.(path) === true) throw new Error('ENOSPC: no space left on device')

      return fake.create(path, text)
    }),
    list: counted(fake.list),
    look: counted(fake.look),
    there: counted(fake.there),
    remove: counted(fake.remove),
    rename: counted(fake.rename),
    real: counted(fake.real),
    exec: counted(async (argv: string[], opts?: ExecOpts) => {
      const wait = ['git', 'mkdir', 'cp', 'robocopy'].includes(argv[0] ?? '') ? sim.knobs.gitGate?.(argv.join(' ')) : undefined

      if (wait !== undefined) await wait

      return fake.exec(argv, opts)
    }),
    spawn: counted(fake.spawn),
    storeGet: counted(fake.storeGet),
    storeSet: counted(fake.storeSet),
    storeEnsure: counted(fake.storeEnsure),
    storeKeys: counted(fake.storeKeys),
    storeDrop: counted(fake.storeDrop),
    classify: counted(fake.classify),
    log: fake.log,
    sleep: counted(sleep),
    home: fake.home,
    claude: fake.claude,
    sshEnv: fake.sshEnv,
  }

  // ---- The crew file, as `/crew init` and earlier hires left it.
  let crew: CrewFile = { ...newCrew('shop', MANAGER_SESSION, NOON), policy: { ...newCrew('shop', MANAGER_SESSION, NOON).policy, ...init.policy } }
  // Conversations the CLI knows, by session id: how big each is and what it has cost so far.
  const talks = new Map<string, { tokens: number; costUsd: number }>()
  // The manager's own conversations, by session id: what the engine says each has cost so far (`$.session.usage()`).
  const managed = new Map<string, number>()
  /**
   * A reading of the manager's session as the wiring takes one (hooks/register.tsx `readingOf`): still on its way from
   * the engine when the office is told of the turn. `ended`: the turn that just ended is in the total, and the
   * reading carries what the engine counted for it. Undefined when this sim hands none.
   */
  const taken = (ended: boolean): Promise<Reading> | undefined => {
    if (init.readings === false) return undefined

    const sessionId = sim.knobs.managerSession
    const usd = (managed.get(sessionId) ?? 0) + (ended ? sim.knobs.turnUsd : 0)

    managed.set(sessionId, usd)

    return Promise.resolve({ sessionId, usd, contextTokens: 0, contextWindow: MANAGER_WINDOW, model: ended ? MANAGER_MODEL : '', ...(ended ? { tokensIn: TURN_TOKENS.in, tokensOut: TURN_TOKENS.out } : {}) })
  }

  for (const [at, name] of (init.members ?? []).entries()) {
    const made = addMember(crew, { name, kind: 'service', root: `/code/${name}`, office: OFFICE, protect: [PLUGIN_ROOT], home: HOME, sessionId: seededSession(at), now: NOON })

    if ('error' in made) throw new Error(made.error)

    crew = { ...made.crew, members: made.crew.members.map(member => ({ ...member, started: true })) }
    talks.set(made.member.sessionId, { tokens: FRESH_TOKENS, costUsd: 0 })
  }

  for (const [at, name] of Object.keys(init.modules ?? {}).entries()) {
    const made = addSub(crew, { name, office: OFFICE, sessionId: seededSession(9 + at), now: NOON })

    if ('error' in made) throw new Error(made.error)

    crew = { ...made.crew, members: made.crew.members.map(member => ({ ...member, started: true })) }
    fake.files.set(`${made.member.root}/JOB.md`, 'Leads its module.\n')
    talks.set(made.member.sessionId, { tokens: FRESH_TOKENS, costUsd: 0 })
  }

  if (init.modules !== undefined) {
    crew = { ...crew, modules: init.modules }
    await saveModules(fake, OFFICE, init.modules)
  }

  await saveCrew(fake, OFFICE, crew)

  // ---- State of the play
  const scripts = new Map<string, Script>()
  const errors: unknown[] = []
  // Session ids of the crew's own children that are alive: `claude agents --json` lists those too.
  const alive = new Map<string, string>()
  let mailScript: MailScript | undefined
  let agentsAsked = 0
  let nonce = `${MANAGER_SESSION}:${NOON}`

  const turn = (): Promise<void> => Promise.resolve()

  async function until(holds: () => boolean, what: string): Promise<void> {
    let seen = ops
    let turns = 0

    for (let still = 0; !holds(); still++) {
      if (still > GIVE_UP || ++turns > MAX_TURNS) throw new Error(`never happened: ${what}`)

      await turn()

      if (ops !== seen) {
        seen = ops
        still = 0
      }
    }
  }

  async function rest(): Promise<void> {
    let seen = ops
    let turns = 0

    for (let still = 0; still <= AT_REST; still++) {
      if (++turns > MAX_TURNS) throw new Error('the crew does not come to rest')

      await turn()

      if (ops !== seen) {
        seen = ops
        still = 0
      }
    }

    if (errors.length > 0) throw errors[0]
  }

  // ---- `claude --version`, `claude agents --json`
  fake.onExec((argv, opts) => {
    // Crew's own code lies in repositories of its own: the store, the clone and the folder it was delivered from.
    const ofCrew = changing !== undefined && argv[0] === 'git' && [...argv, opts?.cwd ?? ''].some(word => /\/code\.git|\/crew-dev\/code/.test(word) || word.includes(PLUGIN_ROOT))
    const played = sim.knobs.exec?.(argv, opts) ?? (ofCrew ? changing.git.exec(argv, opts) : git.exec(argv, opts))

    if (played !== undefined) return played

    if (argv.includes('--version')) return init.claude === undefined || argv[0] === init.claude ? { code: 0, stdout: '2.1.321 (Claude Code)\n', stderr: '' } : { code: 127, stdout: '', stderr: `${argv[0] ?? ''}: command not found` }

    if (argv.slice(1).join(' ') === 'plugin list --json') return { code: 0, stdout: '[]', stderr: '' }

    // `claude project purge <folder>`: Claude Code holds no conversation of a folder, unless a test says otherwise.
    if (argv.includes('purge')) return { code: 1, stdout: '', stderr: `No Claude Code project data found for ${argv[argv.indexOf('purge') + 1] ?? ''} under /.claude.\n` }

    if (argv.includes('agents')) {
      agentsAsked += 1
      sim.knobs.onAgents?.(agentsAsked)

      if (sim.knobs.agentsDown) return { code: 1, stdout: '', stderr: 'agents: the daemon does not answer' }

      const rows = [...alive.keys(), ...sim.elsewhere].map((sessionId, at) => ({ sessionId, kind: 'interactive', pid: 4000 + at, status: 'idle' }))

      return { code: 0, stdout: JSON.stringify(rows), stderr: '' }
    }

    // `ps axeww -o pid=,command=`: every process with its environment. A run in progress carries its seat's mark too.
    if (argv[0] === 'ps') {
      const rows = [...[...sim.left].map(([pid, id]) => `${pid} node server.js PATH=/usr/bin CREW_RUN=${id} LANG=C`), ...[...alive.keys()].map((id, at) => ` ${4000 + at} claude -p --resume ${id} CREW_RUN=${id}`)]

      return { code: 0, stdout: rows.map(row => `${row}\n`).join(''), stderr: '' }
    }

    if (argv[0] === 'kill') {
      for (const pid of argv.slice(1).map(Number)) {
        sim.ended.push(pid)
        sim.left.delete(pid)
      }

      return { code: 0, stdout: '', stderr: '' }
    }

    return { code: -1, stdout: '', stderr: `no such command: ${argv.join(' ')}` }
  })

  fake.onClassify(text => sim.knobs.triage?.(text))

  // How many children there were when the office was last at rest (`settle`).
  let rested = 0

  // ---- `claude -p`: one child per run
  fake.onSpawn(async (req, child) => {
    const seat = req.env.CREW_SEAT ?? ''
    const flag = req.argv.findIndex(arg => arg === '--session-id' || arg === '--resume')
    const fresh = req.argv[flag] === '--session-id'
    const sessionId = req.argv[flag + 1] ?? ''
    const prompt = (JSON.parse(req.input) as { message: { content: string } }).message.content
    const cannot = sim.knobs.cannotStart.get(seat)

    if (fake.spawned.length - rested > MAX_CHILDREN) {
      errors.push(new Error(`more than ${MAX_CHILDREN} children were started since it was last at rest: the office does not come to rest`))

      // Never ends: the office is left with a run it cannot repeat, and the test fails with the error above.
      return new Promise(() => undefined)
    }

    // A child cannot start in a folder that is not there (a member's copy that was deleted): the spawn is refused.
    if (![...fake.files.keys()].some(name => isUnder(req.cwd, name))) {
      sim.trace.push(`refused ${seat}: no such folder`)

      throw new Error('spawn claude ENOENT')
    }

    // A handler that throws is a command that could not be started.
    if (cannot !== undefined) {
      sim.trace.push(`refused ${seat}: cannot start`)

      throw new Error(cannot)
    }

    // The CLI's own two rules about conversations (recorded: tests/fixtures/stream.ts).
    const unreadable = sim.knobs.unreadable.has(seat)

    if (fresh && (talks.has(sessionId) || unreadable)) {
      sim.trace.push(`refused ${seat}: already in use`)

      return { stdout: [], stderr: `Error: Session ID ${sessionId} is already in use.\n`, code: 1 }
    }

    if (!fresh && (!talks.has(sessionId) || unreadable)) {
      const error = `No conversation found with session ID: ${sessionId}`

      sim.trace.push(`refused ${seat}: no conversation`)

      return { stdout: [line({ type: 'result', subtype: 'error_during_execution', is_error: true, num_turns: 0, session_id: sessionId, total_cost_usd: 0, errors: [error] })], stderr: `${error}\n`, code: 1 }
    }

    let dead = false

    alive.set(sessionId, seat)
    void child.stopped.then(() => {
      dead = true
      alive.delete(sessionId)
    })

    try {
      // The mod in the child: the member side loads when crew.json names this seat with this session id.
      const side = createMember({ sys, office: OFFICE, seat, cwd: req.cwd, pluginRoot: PLUGIN_ROOT, sessionId, hosted: true, ...(req.env.CREW_CHANGE === undefined ? {} : { change: req.env.CREW_CHANGE }), ...(changing === undefined ? {} : { crewCode: { code: codeOf(sys), checks: () => checks(changing) } }) })
      const loaded = !sim.knobs.noMod.has(seat) && (await side.start())

      child.emit(
        line({
          type: 'system',
          subtype: 'init',
          cwd: req.cwd,
          session_id: sessionId,
          tools: [...LEAN, ...(loaded ? ['mcp__crew__send', 'mcp__crew__card'] : [])],
          mcp_servers: loaded ? [{ name: 'crew', status: 'connected', source: 'plugin' }] : [],
          model: MODEL,
          permissionMode: 'auto',
          plugins: [{ name: 'crew', path: PLUGIN_ROOT }],
        }),
      )

      // Without the mod the model would run with no guard: such a child goes on until somebody ends it.
      if (!loaded) {
        sim.trace.push(`no mod ${seat}`)
        await child.stopped

        return { stdout: [], code: null }
      }

      const talk = talks.get(sessionId) ?? { tokens: FRESH_TOKENS, costUsd: 0 }
      const usage = (): Json => ({ input_tokens: 2, cache_creation_input_tokens: 0, cache_read_input_tokens: Math.max(0, talk.tokens - 2 - REPLY_TOKENS), output_tokens: REPLY_TOKENS })
      // What the result says the run's own conversation wrote to the cache, when the machine splits it by lifetime.
      const written = (): Json => (sim.knobs.cache === undefined ? {} : { cache_creation: { ephemeral_5m_input_tokens: sim.knobs.cache === '5m' ? REPLY_TOKENS : 0, ephemeral_1h_input_tokens: sim.knobs.cache === '1h' ? REPLY_TOKENS : 0 } })
      const since = (costUsd: number): Json => ({ [MODEL]: { inputTokens: 2, outputTokens: REPLY_TOKENS, cacheReadInputTokens: talk.tokens, cacheCreationInputTokens: 0, costUSD: costUsd, ...(sim.knobs.window > 0 ? { contextWindow: sim.knobs.window } : {}) } })
      // What the run has spent so far (`work`): in the conversation's total already, and part of what the run cost.
      let spentSoFar = 0

      talks.set(sessionId, talk)

      if (prompt.startsWith('/compact')) {
        const pre = talk.tokens

        sim.trace.push(`compact ${seat}`)
        sim.compactions.push(seat)
        fake.clock.now += BOOT_MS
        child.emit(line({ type: 'system', subtype: 'status', status: 'compacting', session_id: sessionId }))

        if (sim.knobs.compactGate !== undefined) await Promise.race([sim.knobs.compactGate, child.stopped])

        if (sim.knobs.compactFails) return { stdout: [line({ type: 'result', subtype: 'error_during_execution', is_error: true, session_id: sessionId, total_cost_usd: talk.costUsd, model_usage_since_last_result: {}, errors: ['Compaction failed: the summary request was refused'] })], code: 1 }

        talk.tokens = COMPACTED_TOKENS + FRESH_TOKENS
        talk.costUsd += 0.02
        if (!sim.knobs.noHook) await side.compacted()

        return {
          stdout: [
            line({ type: 'system', subtype: 'compact_boundary', session_id: sessionId, compact_metadata: { trigger: 'manual', pre_tokens: pre, post_tokens: COMPACTED_TOKENS } }),
            // A `/compact` wake reports no usage of its own; what it spent is in the per-model figures.
            line({ type: 'result', subtype: 'success', is_error: false, num_turns: 0, result: '', local_command: 'compact', session_id: sessionId, total_cost_usd: talk.costUsd, usage: { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0 }, model_usage_since_last_result: since(0.02), permission_denials: [] }),
          ],
          code: 0,
        }
      }

      const found = await loadHost(fake, OFFICE)
      const record: RunRecord = {
        n: sim.runs.length + 1,
        seat,
        nth: sim.runs.filter(run => run.seat === seat).length + 1,
        batch: found.state === 'ok' ? (found.host.inflight[seat] ?? []) : [],
        frame: prompt,
        fresh,
        argv: req.argv,
        startedAt: fake.clock.now,
        beside: [...alive.values()],
        answers: [],
        ended: 'running',
      }
      let calls = 0

      sim.runs.push(record)
      sim.peak = Math.max(sim.peak, alive.size)
      sim.trace.push(`run ${seat} ${record.batch.join(' ')}`)
      // As recorded (tests/fixtures/stream.ts STALE_TASK_RUN): the notification, and the result that closes it.
      if (sim.knobs.staleTask.delete(seat)) {
        child.emit(line({ type: 'system', subtype: 'task_notification', task_id: 'b1', status: 'stopped', summary: "Background shell command didn't finish before the previous session ended", session_id: sessionId }))
        child.emit(line({ type: 'result', subtype: 'success', is_error: false, num_turns: 0, result: '', origin: { kind: 'task-notification' }, session_id: sessionId, total_cost_usd: talk.costUsd, usage: { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0 }, model_usage_since_last_result: {}, result_index: 0 }))
      }

      // The model reads the prompt: the first request of the run.
      const slow = sim.knobs.slowAnswer.get(seat)

      if (slow !== undefined) await Promise.race([slow, child.stopped])

      if (dead) {
        record.ended = 'stopped'
        sim.trace.push(`stopped ${seat}`)

        return { stdout: [], code: null }
      }

      fake.clock.now += BOOT_MS
      talk.tokens += tokensOf(prompt)
      child.emit(line({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'thinking', thinking: '' }], usage: usage() }, parent_tool_use_id: null, session_id: sessionId }))

      // Lines of the stream that are written with the run's last ones.
      const tail: string[] = []
      const call = async (tool: 'send' | 'card', input: Json, when?: 'late'): Promise<string> => {
        if (dead) throw KILLED

        const id = `toolu_${record.n}_${++calls}`
        const write = (text: string): void => (when === 'late' ? void tail.push(text) : child.emit(text))

        fake.clock.now += TOOL_MS
        write(line({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name: `mcp__crew__${tool}`, input }], usage: usage() }, parent_tool_use_id: null, session_id: sessionId }))

        const answer = tool === 'send' ? await side.send(input) : await side.card(input)

        if (dead) throw KILLED

        talk.tokens += tokensOf(JSON.stringify(input) + answer)
        record.answers.push(answer)
        write(line({ type: 'user', message: { role: 'user', content: [{ tool_use_id: id, type: 'tool_result', content: answer }] }, parent_tool_use_id: null, session_id: sessionId }))

        return answer
      }
      const noted = async (tool: 'note' | 'decide', input: Json, agent?: 'agent'): Promise<string> => {
        if (dead) throw KILLED

        const id = `toolu_${record.n}_${++calls}`

        fake.clock.now += TOOL_MS
        child.emit(line({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name: `mcp__crew__${tool}`, input }], usage: usage() }, parent_tool_use_id: null, session_id: sessionId }))

        const answer = await side[tool](input, { typed: [], agent: agent !== undefined })

        if (dead) throw KILLED

        record.answers.push(answer)
        child.emit(line({ type: 'user', message: { role: 'user', content: [{ tool_use_id: id, type: 'tool_result', content: answer }] }, parent_tool_use_id: null, session_id: sessionId }))

        return answer
      }
      const compacts = (): void => {
        if (dead) throw KILLED

        child.emit(line({ type: 'system', subtype: 'compact_boundary', session_id: sessionId, compact_metadata: { trigger: 'auto', pre_tokens: talk.tokens, post_tokens: COMPACTED_TOKENS } }))
        talk.tokens = COMPACTED_TOKENS + FRESH_TOKENS
      }
      const run: MemberRun = {
        seat,
        n: record.n,
        nth: record.nth,
        frame: prompt,
        mail: mailOf(prompt),
        batch: record.batch,
        fresh,
        send: (input, when) => call('send', input, when),
        card: (input, when) => call('card', input, when),
        work: cost => {
          if (dead) throw KILLED

          fake.clock.now += cost.ms ?? 0
          talk.tokens += cost.tokens ?? 0
          talk.costUsd += cost.usd ?? 0
          spentSoFar += cost.usd ?? 0
        },
        note: (input, agent) => noted('note', input, agent),
        decide: (input, agent) => noted('decide', input, agent),
        compacts,
        compactsWell: () => {
          compacts()

          return side.compacted()
        },
        seen: async () => {
          if (dead) throw KILLED

          const written = (JSON.parse(fake.files.get(paths.seq(seat)) ?? '{"n":0}') as { n: number }).n

          await until(() => dead || (sim.office.input().host.ledger.seq[seat] ?? 0) >= written, `the office takes in what ${seat} sent`)
        },
        stopped: child.stopped,
        release: async input => side.release(input, false),
        edit: (name, text) => fake.write(`${req.cwd}/code/${name}`, text),
        env: req.env,
      }
      let ending: Ending = {}

      try {
        ending = (await (scripts.get(seat) ?? (() => undefined))(run)) ?? {}
      } catch (error) {
        // A check that failed inside a script fails the test (at `settle`), not the member's run.
        if (error !== KILLED) errors.push(error)
      }

      if (dead) {
        record.ended = 'stopped'
        sim.trace.push(`stopped ${seat}`)

        return { stdout: [], code: null }
      }

      const fail = ending.fail

      if (fail !== undefined) {
        record.ended = 'failed'
        sim.trace.push(`failed ${seat}`)

        if ('stderr' in fail) {
          talk.costUsd += fail.spent ?? 0

          return { stdout: tail, stderr: fail.stderr, code: fail.code ?? 1 }
        }

        // As recorded for a turn that was cut (tests/fixtures/stream.ts INTERRUPTED_RESULT): the result names what
        // the engine counted for the wake, which is nothing for a turn it cut; the conversation's total has it all.
        const counted = fail.costUsd ?? 0

        talk.costUsd += counted + (fail.spent ?? 0)

        return { stdout: [...tail, line({ type: 'result', subtype: 'error_during_execution', is_error: true, session_id: sessionId, total_cost_usd: talk.costUsd, model_usage_since_last_result: counted > 0 ? since(counted) : {}, errors: [fail.result], ...(fail.text === undefined ? {} : { result: fail.text }) })], code: 1 }
      }

      const text = ending.text ?? 'ok'
      const costUsd = Math.max(ending.costUsd ?? 0.01, spentSoFar)

      talk.tokens += REPLY_TOKENS
      talk.costUsd += costUsd - spentSoFar
      record.ended = 'ok'
      sim.trace.push(`end ${seat}`)

      return {
        stdout: [
          ...tail,
          line({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }], usage: usage() }, parent_tool_use_id: null, session_id: sessionId }),
          line({
            type: 'result',
            subtype: 'success',
            is_error: false,
            result: text,
            session_id: sessionId,
            // The whole conversation's cost; what this wake spent is `model_usage_since_last_result`.
            total_cost_usd: talk.costUsd,
            usage: { ...usage(), ...written() },
            model_usage_since_last_result: since(costUsd),
            permission_denials: (ending.denied ?? []).map(command => ({ tool_name: 'Bash', tool_use_id: 'toolu_denied', tool_input: { command } })),
          }),
        ],
        code: 0,
      }
    } finally {
      alive.delete(sessionId)
    }
  })

  // ---- The office, and the manager's model beside it
  const code = codeOf(sys)
  const managerTools = (office: Office): ManagerTools => ({ send: input => office.send(input), card: input => office.card(input), work: input => office.work(input), status: () => office.status(), note: (input, typed = [], agent) => office.note(input, { typed, turn: typed.length === 0 ? 'mail' : 'boss', agent: agent !== undefined }), decide: (input, typed = [], agent) => office.decide(input, { typed, turn: typed.length === 0 ? 'mail' : 'boss', agent: agent !== undefined }) })

  function open(officeNonce: string, shown: Shown, handed: Handed[], main: boolean, load: string | undefined = init.load): Office {
    const office: Office = createOffice({
      sys,
      office: OFFICE,
      pluginRoot: PLUGIN_ROOT,
      nonce: officeNonce,
      ...(changing === undefined || code === undefined ? {} : { change: { code, live: liveOf(sys, OFFICE), checks: () => checks(changing), interactive: true, fromLive: false, idle: () => true, nudge: async () => undefined, reload: async () => undefined } }),
      ...(load === undefined ? {} : { load }),
      ...(init.gear === undefined ? {} : { have: init.gear }),
      // As in the wiring (hooks/register.tsx): the manager rules are a section of the system prompt.
      briefed: true,
      sessionId: async () => sim.knobs.managerSession,
      offsetMin: () => init.offsetMin ?? 0,
      fullscreen: () => sim.knobs.fullscreen,
      gear: async () => sim.knobs.session,
      submit: async text => {
        if (sim.knobs.refuseMail !== undefined) throw new Error(sim.knobs.refuseMail)

        const mail = mailOf(text)

        handed.push({ frame: text, ids: mail.map(one => one.id), at: fake.clock.now, open: JSON.parse(JSON.stringify(office.input().host.ledger.open)) as OpenItem[], spent: { ...office.input().host.spend.seats } })

        if (sim.knobs.mailGate !== undefined) await sim.knobs.mailGate
        if (!main) return

        sim.trace.push(`manager ${mail.map(one => one.id).join(' ')}`)

        const script = mailScript

        // The prompt is in: the turn it starts begins a moment later, as the engine starts one.
        if (script !== undefined) {
          void turn().then(async () => {
            office.turnStart('office', taken(false))

            try {
              await script({ ...managerTools(office), frame: text, mail })
            } catch (error) {
              errors.push(error)
            } finally {
              office.turnEnd(taken(true))
            }
          })
        }
      },
      ui: { changed: () => void (main && (sim.redraws += 1)), toast: text => void shown.toasts.push(text), notify: text => void shown.notified.push(text), line: text => void shown.lines.push(text) },
      autoTick: false,
    })

    return office
  }

  async function settle(): Promise<void> {
    await rest()

    // A run that does not end by itself keeps the office busy, and so does a hand-over the test holds back: that is
    // the test's doing. Otherwise the office has to say so itself (`settled`): one that does not has lost track of a
    // run or a hand-over.
    if (alive.size > 0 || sim.knobs.mailGate !== undefined) return

    let settled = false

    void sim.office.settled().then(() => {
      settled = true
    })

    for (let tries = 0; tries < 50 && !settled; tries++) await turn()

    if (!settled) throw new Error('the office does not settle though nothing is running')

    rested = fake.spawned.length
  }

  const shown: Shown = { toasts: [], notified: [], lines: [] }
  const handed: Handed[] = []

  const sim: Sim = {
    sys: fake,
    git,
    get changing() {
      if (changing === undefined) throw new Error('made without `changes`')

      return changing
    },
    office: open(nonce, shown, handed, true),
    paths,
    runs: [],
    compactions: [],
    handed,
    trace: [],
    redraws: 0,
    shown,
    peak: 0,
    left: new Map(),
    ended: [],
    script: (seat, script) => void scripts.set(seat, script),
    onMail: script => {
      mailScript = script
    },
    elsewhere: new Set(),
    knobs: { agentsDown: false, onAgents: undefined, noMod: new Set(), cannotStart: new Map(), unreadable: new Set(), refuseMail: undefined, mailGate: undefined, compactFails: false, noHook: false, compactGate: undefined, slowAnswer: new Map(), staleTask: new Set(), triage: undefined, managerSession: MANAGER_SESSION, diskFull: undefined, window: 1_000_000, turnUsd: 0, gitGate: undefined, exec: undefined, fullscreen: false, session: { skills: [], connectors: [] }, cache: undefined },
    spendUnseen: (seat, usd) => {
      const talk = talks.get(sim.member(seat).sessionId)

      if (talk === undefined) throw new Error(`${seat} has no conversation`)

      talk.costUsd += usd
    },
    forget: seat => void talks.delete(sim.member(seat).sessionId),
    talked: sessionId => {
      if (!talks.has(sessionId)) talks.set(sessionId, { tokens: FRESH_TOKENS, costUsd: 0 })
    },
    boss: async body => {
      const office = sim.office
      // As the wiring does at `prompt.submit`: mail the office holds for the manager rides the boss's own prompt.
      const riding = await office.bossContext()

      riding.entered()

      office.turnStart('boss', taken(false))

      try {
        await body?.(managerTools(office))
      } finally {
        office.turnEnd(taken(true))
      }

      await settle()

      return riding.blocks
    },
    settle,
    rest,
    until,
    tick: async ms => {
      fake.clock.now += ms
      ringDue()
      sim.office.kick()
      await settle()
    },
    pass: async ms => {
      for (let left = ms; left > 0; left -= 5 * SECOND) {
        fake.clock.now += Math.min(left, 5 * SECOND)
        ringDue()
        sim.office.kick()
        await settle()
      }
    },
    restart: async (next, died) => {
      const beatKey = [...fake.store.keys()].find(name => name.startsWith('office:'))
      const beat = beatKey === undefined ? undefined : fake.store.get(beatKey)

      // Any `session.end` but `/clear` ends the office and its children (PROTOCOL 1 Lifecycle). A process that is
      // killed takes its children with it too, but writes nothing on its way out.
      sim.office.stop()
      await rest()

      if (died === 'died' && beatKey !== undefined) fake.store.set(beatKey, beat)

      nonce = next ?? nonce
      sim.shown = { toasts: [], notified: [], lines: [] }
      sim.office = open(nonce, sim.shown, handed, true)
      await sim.office.start()
      await settle()
    },
    another: async (other, load) => {
      const desk = { shown: { toasts: [], notified: [], lines: [] } as Shown, handed: [] as Handed[] }
      const office = open(other, desk.shown, desk.handed, false, load)

      await office.start()
      await rest()

      return { office, ...desk }
    },
    host: () => sim.office.input().host,
    crew: () => sim.office.input().crew,
    member: name => {
      const found = sim.office.input().crew.members.find(one => one.name === name)

      if (found === undefined) throw new Error(`no member ${name}`)

      return found
    },
    row: name => {
      const found = sim.office.view().rows.find(one => one.name === name)

      if (found === undefined) throw new Error(`no row ${name}`)

      return found
    },
    open: () => sim.office.input().host.ledger.open.map(item => item.id),
    pending: seat => (sim.office.input().host.pending[seat] ?? []).map(env => env.id),
    sent: owner => readOutbox(fake, OFFICE, owner, [DAY]),
    woke: seat => sim.runs.filter(run => run.seat === seat).map(run => run.batch.join(' ')),
  }

  await sim.office.start()
  await settle()

  return sim
}
