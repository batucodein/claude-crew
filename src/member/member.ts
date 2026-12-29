// The member's side of the mod: what runs inside a member's own session (a run the office started, or the member's
// session opened by hand). It gives the model its tools, guards every tool call, and supplies the rules the model
// reads. It never schedules anything: mail leaves through the member's outbox file and the office does the rest.

import { CONTEXT_DOC_CHARS, CONTEXT_SECTION_CHARS, arrivalContext, docSection, leftText } from '../core/arrival'
import { leftOf, turnRecord } from '../core/books'
import { cardLine, directoryText, normalizeCard, renderCard } from '../core/cards'
import { isSub } from '../core/circles'
import { effective, findMember, leadPlaces, limitOf, rightsKind, rightsOf, teamOf } from '../core/config'
import { branchPrefix, copyDoc } from '../core/copies'
import { draftOf } from '../core/draft'
import { DEV_TOOLS, MANAGER_TOOLS, MEMBER_RULES, MEMBER_TOOLS, NOT_SENT, OFFICE_LINE, SUB_RULES, SUB_TOOLS, devClone, memberIdentity, receipt, waitsText } from '../core/frames'
import { granted, judgeTool } from '../core/guard'
import { byName, emptyHarness, harnessDelivery, harnessForgotten } from '../core/harness'
import { headFolders } from '../core/head'
import type { Head } from '../core/head'
import type { GuardCtx, Refusal } from '../core/guard'
import { SHUT, heldTo, laterItems, readKit, withSaid } from '../core/kit'
import type { KitFile } from '../core/kit'
import { openTo } from '../core/ledger'
import { dirname, join, key } from '../core/paths'
import { PERMISSION_IDS, itemWord, mayUseServer, needLabel, rightsText } from '../core/permissions'
import type { Item, Rights } from '../core/permissions'
import { hasNeed } from '../core/refused'
import { NO_CARD_REFUSAL, TRIAGE_LABELS, TRIAGE_REFUSAL, needsTriage, validate } from '../core/policy'
import { dayBefore, firstLine, localMonth, stopped, utcDay } from '../core/text'
import { ONBOARD, PLUGIN } from '../core/types'
import type { CrewFile, Member, OpenBook, Sys, View, WindowLine } from '../core/types'
import { mailOf, waitingLine, windowView } from '../core/view'
import { arrivedInWindow, isOpen, officeUse, toldInWindow, unbookedUsd } from '../core/window'
import { lookOn } from '../io/behind'
import { checksOf } from '../io/checks'
import { codeOf, deliveredAt } from '../io/code'
import { headsOf, wordsOf } from '../io/git'
import { appendOutbox, loadCards, loadCrew, loadHarness, loadHost, loadLedger, newHost, officeAlive, officePaths, readOutbox, readServiceDoc, registerSeat, saveCard, serviceDocPath } from '../io/office'
import { appendRefused } from '../io/refused'
import { refsOf } from '../io/refs'
import { claudePlaces, realPaths } from '../io/real'
import { localOffset } from '../io/sys'
import { appendWindow, readBeat, readWindow, writeBeat } from '../io/window'
import { createMemberNotes } from './notes'
import type { MemberNotes, NoteBy } from './notes'
import { createReleaser } from './release'
import type { Releaser, ReleaserDeps } from './release'
import { asTalk, createTalk, saidIn } from './talk'
import type { Talk } from './talk'

export type MemberDeps = {
  sys: Sys
  office: string
  seat: string
  cwd: string
  pluginRoot: string
  sessionId: string
  /**
   * The conversations this session's window held the seat under before a `/clear` typed there started `sessionId`,
   * as the registry's row of the new one has them (`cleared`): the mod was loaded anew before the office followed the
   * clear, and crew.json still names one of these.
   */
  from?: string[]
  /** The conversation this session's own was moved from (PROTOCOL 14): one of `from`, and the same conversation, so what it was told this one was told. */
  moved?: string
  /** A run the office started (CREW_SEAT was set), not a session the boss opened by hand. */
  hosted: boolean
  /**
   * What the session was started with (PROTOCOL 19), as it holds itself to it. Absent: a session of the member's opened
   * without Crew's own script. Nothing is held back in it, and what the boss gives works at once.
   */
  kit?: KitFile
  /** The member that changes Crew itself: the wish this run works on (`CREW_CHANGE`). */
  change?: string
  /** What that member releases with. Left out, the store and the checks of this computer; a test names its own. */
  crewCode?: Pick<ReleaserDeps, 'code' | 'checks'>
  /** Minutes east of UTC at a moment: the zone the month of a spend limit is counted in. Left out, the machine's own; a test names one. */
  offsetMin?: (ts: number) => number
}

export type MemberSide = {
  start: () => Promise<boolean>
  /** The tool `send`. `agent`: a subagent made the call, or another plugin in the model's name. What the boss typed is not theirs: such an order opens no work item and carries none of it. */
  send: (input: Record<string, unknown>, agent?: boolean) => Promise<string>
  card: (input: Record<string, unknown>) => Promise<string>
  /** This session holds the seat of the member that changes Crew itself: it has the tool `release` in place of `card`. */
  isDev: () => boolean
  /** This session leads a module (PROTOCOL 21): it has the rules and the tools of a submanager. As it was when the session began, for as long as it lives. */
  isSub: () => boolean
  /**
   * A member's own window: the boss typed this prompt there, and it is on its way in. An order a submanager gives out in
   * the turn that holds it, without a work item, is then work of theirs. Answers how to take that back, for a prompt that
   * was dropped.
   */
  spoken: Talk['spoken']
  /** The engine stored this prompt for the turn that comes; a turn of the main loop begins there with this text; the engine stored this row in it; it is over (src/member/talk.ts). */
  stored: Talk['stored']
  begins: Talk['begins']
  joined: Talk['joined']
  ends: Talk['ends']
  /** What the boss typed in this window that is in the turn that runs, oldest first. */
  words: () => string[]
  /** The tool `release` (src/member/release.ts). Never rejects. */
  release: (input: Record<string, unknown>, agent: boolean) => Promise<string>
  /** The boss typed a prompt in the member's own window: what the one that changes Crew has to know of its clone before it reads the first. Undefined for every other member. Never rejects. */
  typed: () => Promise<string | undefined>
  /**
   * Deny reason for a tool call, or undefined. `cwd`: the session's working folder now, when the caller knows it. A
   * refusal that a permission or a name would have lifted is written down for the office (PROTOCOL 19); that this could
   * not be written is logged and changes nothing.
   */
  guard: (tool: string, input: Record<string, unknown>, cwd?: string) => Promise<string | undefined>
  /** The boss gave this member exactly this call (PROTOCOL 19), so Claude Code's own question about it is answered with yes. Asked only of a call that `guard` let pass. False whenever that cannot be told. */
  granted: (tool: string, input: Record<string, unknown>, cwd?: string) => Promise<boolean>
  sections: () => { rules: string; identity: string }
  /**
   * A session the boss opened by hand: the office is using this seat right now (a run, or a compaction), by its books
   * on disk. Such a session takes no prompt meanwhile: one writer per session. Never true in a run the office
   * started, nor while no office is alive (what its books still name then is a run that was cut off).
   */
  busyElsewhere: () => Promise<boolean>
  /**
   * True once after a report that ended this run's work: a run the office started, with no other order left to work
   * on. The wiring then ends the turn itself: the model's closing request would read the whole conversation again to
   * write a line nobody reads.
   */
  ending: () => boolean
  /**
   * What this seat has left of its spend limit this month, by the office's books as they are on disk (crew.json and
   * host.json): the limit, less the month's record (one of another month counts as nothing), less `unbooked`, what
   * this session knows it spent in turns of its own the office has not booked yet. In the member's own window the
   * lines it wrote for the office and that are above the office's cursor come off too. Undefined: the seat has no
   * limit, or the books cannot be read (a limit that cannot be judged stops nothing). Never rejects.
   */
  left: (unbooked?: number) => Promise<number | undefined>
  /**
   * The engine gave this session no cost to hold its limit by. The mark the office reads is written, once per
   * process; the answer is the line that says so. Never rejects.
   */
  costless: () => Promise<string>
  /**
   * The boss typed `/clear` in the member's own window: the session holds the seat under its new conversation too.
   * Its beat and its lines carry that id from here on, and the seat stays this session's whichever of its
   * conversations crew.json names (the office follows the new one when it sees the beat).
   */
  adopt: (sessionId: string) => void
  /**
   * The same moment as `adopt`, for the registry: the new conversation gets a row for the seat, with the
   * conversations before it, so that the mod finds the seat again when it is loaded anew before the office has
   * followed the clear. No row for a seat that was let go. Never rejects.
   */
  cleared: (sessionId: string) => Promise<void>
  /**
   * A member's own window: its beat in the registry (design E20), `open: false` when it leaves the seat or ends, and
   * when the team file no longer names one of this session's conversations for the seat. After a beat that said
   * closed on leaving, none says open; a beat of a conversation this session never held is left as it is. Never rejects.
   */
  beat: (open: boolean) => Promise<void>
  /**
   * A member's own window: one line for a turn that ended there (design E21), for the office to book. Git is asked
   * for its words only when the turn changed something, in the folder the member's runs start in; when git does not
   * answer they are left out. Never rejects: a line that cannot be written is logged.
   */
  turn: (turn: WindowTurn) => Promise<void>
  /**
   * A member's own window: the team as its pane shows it, read from crew.json, host.json and the beats, and the
   * window's status line (mail that waits for this seat). `own`: the session's context as the engine reads it now
   * (`tokens` 0 = no reading), and whether a turn of it is in progress. Its own row is warm from the last turn that
   * `turn` was told of in the conversation it holds now (G2), not from the books. Its instructions are those of the
   * office's copy of the harness. Undefined when the team file cannot be read. Never rejects.
   */
  view: (own?: { tokens: number; window: number; busy?: boolean }) => Promise<{ view: View; waiting: string | undefined } | undefined>
  /**
   * A member's own window (G7): what the boss's next prompt carries of his instructions for this seat, as context
   * beside it. `text`: the seat's whole list as the office's copy of the harness holds it (never his own file), or
   * the line that says they took it back; and the same way what the member may do beyond its own folder (PROTOCOL 19),
   * as it is in this session: what works from its next start only is told as that. Each of the two only when it changed. Undefined when the conversation this session holds now has read the list as
   * it is, and when that cannot be told (the copy or the books cannot be read: the next prompt asks again).
   *
   * What the conversation has read: the digest a prompt of this session delivered and no line has carried yet; else
   * the newest line of that conversation in the window's file that the office has not taken and that names one; else
   * what the books hold for that conversation. So a seat is told once with the office closed, too.
   *
   * `entered`: the prompt went in. The line of the next turn that ends carries the digest (`turn`), and the office
   * books it from there. Never called for a prompt that was dropped: such a one told the conversation nothing.
   *
   * Always undefined in a run the office started: there the office heads the mail with the list. Never rejects.
   *
   * After a compaction there, whoever asked for it, and after a `/rewind` the next prompt carries the list again.
   */
  instructed: () => Promise<{ text: string; entered: () => void } | undefined>
  /**
   * A member's own window (G9, G10): what the boss's next prompt carries because it is the first of a new
   * conversation, as one block of context beside it: what the conversation before left, then the member's service
   * document (`arrivalContext`), each as far as there is one. `text` is '' when there is neither; `entered` is to be
   * called all the same, so that the conversation counts as begun.
   *
   * The conversation this session holds now is new when the books mark it so (the office cleared the seat, or its
   * transcript was lost, and no mail came first), when the boss typed `/clear` in this window and the office has not
   * followed it yet, or when it is a new hire's first and no turn of it has ended. What the one before left: the
   * record the books kept for it, and after it every turn of an earlier conversation that this window wrote and the
   * office has not taken.
   *
   * Undefined when the conversation is not new, when a prompt of this session or a line the office has not taken
   * says that it was told already, and when that cannot be told (the team file or the books cannot be read: the
   * next prompt asks again). So a seat is told once with the office closed, too.
   *
   * `entered`: the prompt went in. The line of the next turn that ends says so (`turn`), and the office then gives
   * that conversation neither part with its next mail. Never called for a prompt that was dropped.
   *
   * Always undefined in a run the office started: there the office heads the mail with both. Never rejects.
   *
   * A compaction is not a new conversation, and a `/rewind` makes none: nothing is given after one, here or by the office.
   */
  arriving: () => Promise<{ text: string; entered: () => void } | undefined>
  /** The tool `note`, and a submanager's tool `decide` (PROTOCOL 22). Neither rejects. */
  note: (input: Record<string, unknown>, by: NoteBy) => Promise<string>
  decide: (input: Record<string, unknown>, by: NoteBy) => Promise<string>
  /**
   * A member's own window (PROTOCOL 22): what the boss's next prompt carries of the memory, as entries of context beside
   * it, with the rules of `instructed`: undefined when nothing is new to this conversation, `entered` once the prompt
   * went in (also where there is no text), and nothing in a run the office started. Never rejects.
   */
  noted: MemberNotes['due']
  /** This conversation was compacted, in a run or in the window: the text that is put back into it. '' or undefined: nothing is. `later`: no turn goes on behind it, and the next prompt brings it. Never rejects. */
  compacted: (later?: boolean) => Promise<string | undefined>
  /** Rows were taken off the end of this conversation: its next prompt carries all of the memory again. Never rejects. */
  rewound: () => Promise<void>
  /** One book of notes whole, for the pane of the member's own window. */
  book: (name: string) => Promise<OpenBook | undefined>
}

/** What a member's own window knows of a turn that ended: its cost and the session's, the engine's figures, whether it changed files, the member's answer. */
export type WindowTurn = Pick<WindowLine, 'usd' | 'total' | 'in' | 'out' | 'model' | 'context' | 'window' | 'changed' | 'text'>

/** The tools Crew itself registers, in any session of its: its own hooks answer each of them before anything else can. */
const CREW_NAMES: ReadonlySet<string> = new Set([...MANAGER_TOOLS, ...MEMBER_TOOLS, ...SUB_TOOLS, ...DEV_TOOLS].map(one => `mcp__${PLUGIN}__${one.name}`))

const CANNOT = 'The crew guard could not read the team file; nothing was run.'

// The team file is read again for the guard at most this often: a hire during a long run is rare, a file read on
// every tool call is not free.
const ROSTER_MS = 30_000

export function createMember(deps: MemberDeps): MemberSide {
  const { sys, office, seat } = deps
  let crew: CrewFile | undefined
  let me: Member | undefined
  // The file of positions, while it is there and cannot be read.
  let unplaced: string | undefined
  // A session that was started without a kit: the one the office laid last says what the servers are, not what the
  // session was started with.
  let laid: KitFile | undefined
  /** Where Claude Code keeps what is the boss's own: looked up once. */
  let claudes: string[] | undefined
  // What a kit that could not be read says is only what this session holds back: names. Its tools and its login came with
  // the flags and the environment of the same start.
  const startedWith = deps.kit === SHUT ? { ...SHUT, may: [...PERMISSION_IDS] } : deps.kit
  let delivered: string | undefined
  let loadedAt = 0
  // The conversations this session has held the seat under: the one it took it with, and each one a `/clear` typed
  // in the member's own window started. The last is the one it holds now.
  const held = [...(deps.from ?? []), deps.sessionId]
  // A member's own window: when the last turn of the conversation it holds now ended, and which model answered it.
  let answered = { at: 0, model: '' }
  // A member's own window (G7): what a prompt gave a conversation of the boss's instructions, until a line carries it.
  let told: { sessionId: string; digest: string } | undefined
  // What its conversation held of them after its last prompt, and the conversations that were compacted or rewound since:
  // what is left of them there is not known until a prompt has brought them again.
  let holds: { sessionId: string; digest: string } | undefined
  const unsure = new Set<string>()
  // The mail that waits for the seat which this conversation was told of.
  const named = new Set<string>()
  // A member's own window (G9, G10): the conversations a prompt of this session gave what a new one is given, for as
  // long as the session lives, and the one of them whose next line has yet to say so.
  const greeted = new Set<string>()
  let greeting: string | undefined
  // A member's own window (G11): where the git folder of each seat's folder lies, as this session has learnt it.
  const heads = headsOf(sys)
  // A member's own window (step 7): what this session has read of each seat's two commits. It only looks: it never
  // asks git about them and counts nothing (`lookOn`).
  const refs = refsOf(sys)
  // The member that changes Crew itself: made when the team file has said that this seat is its.
  let releaser: Releaser | undefined
  // Kept from the first successful read: a later read of crew.json that fails must not change the system prompt (a
  // changed section re-bills the whole conversation).
  let identity: string | undefined
  // Whether this session leads a module, kept for the same reason.
  let leads: boolean | undefined
  const talk = createTalk()
  // The talks an order was given out of whose work item the model has not been told the id of.
  let unnamed: { mark: string; first: string }[] = []
  let endNow = false
  let marked = false
  // The window's beat has said closed (the session left the seat): no beat of this side says open after that.
  let shut = false

  /**
   * Reads crew.json and finds this seat in it. The session id must be the seat's: a stray CREW_SEAT proves nothing.
   * `gone`: the file was read and this session has no seat in it. `unreadable`: there is no file that can be read.
   * Either way nothing read earlier is kept: a guard never judges by a roster it could not read again (PROTOCOL 9).
   */
  async function load(): Promise<'ok' | 'gone' | 'unreadable'> {
    const got = await loadCrew(sys, office)
    const found = got.state === 'ok' ? findMember(got.crew, seat) : undefined

    if (got.state !== 'ok' || found === undefined || !held.includes(found.sessionId)) {
      crew = undefined
      me = undefined

      return got.state === 'ok' ? 'gone' : 'unreadable'
    }

    crew = got.crew
    me = found
    unplaced = got.unplaced
    // Read as often as the roster: the first wish on this computer writes it while other members are at work.
    delivered = (await deliveredAt(sys))?.folder
    claudes ??= await claudePlaces(sys, deps.cwd)
    if (deps.kit === undefined) laid = readKit(await sys.read(officePaths(office).kit(seat)).catch(() => undefined))
    loadedAt = await sys.now()
    // Who this session is does not change while it lives; the text is part of every request's cached prefix.
    identity ??= memberIdentity(found, got.crew)
    leads ??= isSub(got.crew, seat)

    if (found.dev === true && releaser === undefined) {
      releaser = createReleaser({ sys, office, seat, pluginRoot: deps.pluginRoot, hosted: deps.hosted, ...(deps.change === undefined ? {} : { change: deps.change }), ...(deps.crewCode ?? { code: codeOf(sys), checks: claude => checksOf(sys, claude) }) })

      if (deps.hosted && deps.change !== undefined) releaser.begin()
    }

    return 'ok'
  }

  /**
   * The ids of the batch this run was started with: the office records them in host.json before it starts a run
   * (`inflight`). Undefined when this is no run of the office's or the file cannot be read.
   */
  async function batchOf(): Promise<string[] | undefined> {
    if (!deps.hosted) return undefined

    const got = await loadHost(sys, office)

    return got.state === 'ok' && Object.hasOwn(got.host.inflight, seat) ? got.host.inflight[seat] : undefined
  }

  async function send(input: Record<string, unknown>, agent = false): Promise<string> {
    try {
      const loaded = await load()

      if (loaded === 'unreadable') return `${NOT_SENT}the team file cannot be read right now; send it again.`
      if (crew === undefined || me === undefined) return `${NOT_SENT}this session is not on the team any more.`

      const now = await sys.now()
      const today = utcDay(now)
      const ledger = await loadLedger(sys, office)
      const recent = await readOutbox(sys, office, seat, [dayBefore(today), today])
      const plain = draftOf(seat, input)
      // A run of the member that changes Crew is about one wish. What it says is about that one, however many are open.
      const draft = deps.change === undefined || plain.work !== undefined || plain.re !== undefined ? plain : { ...plain, work: deps.change }
      // PROTOCOL 3 Reports: the tool fills `re` with the order this run read, so it has to know the run's batch.
      const batch = draft.kind === 'report' ? await batchOf() : undefined
      // PROTOCOL 21: the boss gave a submanager work in its own window, and the order it gives out names no work item. The
      // office opens one: until then the order is judged as if it were open already.
      const spoken = !deps.hosted && !agent && draft.kind === 'order' && isSub(crew, seat) ? talk.now() : undefined
      const opens = spoken !== undefined && draft.work === undefined

      if (opens && !(await officeAlive(sys, office, now))) return `${NOT_SENT}no office is running, and only the office opens a work item for what the boss gave you here. Tell them to open the manager's terminal, then send it again.`
      // The folder the files would have to lie in is named by the item's id, and nobody knows that one yet.
      if (opens && (draft.attach?.length ?? 0) > 0) return `${NOT_SENT}attach: the office opens the work item with this order, so it has no folder yet. Put what has to go along into the text.`

      const as = opens ? asTalk(seat, spoken.mark, crew, ledger, now) : { work: draft.work, crew, ledger }
      const verdict = validate({ ...draft, ...(as.work === undefined ? {} : { work: as.work }), ...(spoken === undefined ? {} : { said: saidIn(spoken.words) }) }, { from: seat, crew: as.crew, ledger: as.ledger, recent, now, ...(batch === undefined ? {} : { batch }) })

      if (!verdict.ok) return `${NOT_SENT}${verdict.reason}${!deps.hosted && isSub(crew, seat) && spoken === undefined && draft.kind === 'order' && draft.work === undefined ? ' For something new the boss has to type it here.' : ''}`

      // A hire is done when colleagues can read what it does. A model that calls the card tool and this one in the
      // same step does not see that the card was refused (measured: two of three hires reported "card saved" with
      // no card): the report waits for the card.
      if (verdict.draft.kind === 'report' && verdict.draft.work === ONBOARD && verdict.draft.status === 'done' && (await loadCards(sys, office, [seat]))[seat] === undefined) return NOT_SENT + NO_CARD_REFUSAL

      // A cheap look before the manager is woken: implementation questions go to the colleague who owns them.
      if (needsTriage(verdict.draft, crew) && (await sys.classify(verdict.draft.text, [...TRIAGE_LABELS])) === TRIAGE_LABELS[1]) return NOT_SENT + TRIAGE_REFUSAL

      const sent = await appendOutbox(sys, office, seat, me.tag, verdict.draft)
      // A report that leaves the member no other order to work on ends its turn: the receipt says so.
      const last = sent.kind === 'report' && !openTo(ledger, seat).some(item => item.kind === 'order' && item.id !== sent.re && item.state === undefined && (deps.change === undefined || item.work === deps.change))

      endNow = last && deps.hosted && batch !== undefined

      if (opens && !unnamed.some(one => one.mark === spoken.mark)) unnamed = [...unnamed, { mark: spoken.mark, first: firstLine(saidIn(spoken.words)) }]

      return opens ? `${receipt(sent)}, in the work item the office opens for what the boss typed; you lead it` : receipt(sent, last)
    } catch (error) {
      return NOT_SENT + (error instanceof Error ? error.message : String(error))
    }
  }

  async function card(input: Record<string, unknown>): Promise<string> {
    try {
      const loaded = await load()

      if (loaded === 'unreadable') return 'The team file cannot be read right now; try again.'
      if (crew === undefined || me === undefined) return 'This session is not on the team any more.'

      const names = teamOf(crew).map(one => one.name)
      const of = typeof input.of === 'string' && input.of.trim() !== '' ? input.of.trim() : undefined
      const writes = ['purpose', 'stack', 'owns', 'provides', 'consumes', 'ask_me'].some(key => input[key] !== undefined)

      if (of !== undefined && of !== seat) {
        if (!names.includes(of)) return `No member ${of}. The team: ${names.join(', ')}.`

        const theirs = (await loadCards(sys, office, [of]))[of]

        return theirs === undefined ? cardLine(of, undefined) : renderCard(theirs)
      }

      if (!writes) {
        if (of === seat) {
          const mine = (await loadCards(sys, office, [seat]))[seat]

          return mine === undefined ? cardLine(seat, undefined) : renderCard(mine)
        }

        return directoryText(crew, await loadCards(sys, office, names))
      }

      const made = normalizeCard(input, { name: seat, kind: me.kind }, await sys.now())

      if ('error' in made) return `Card not saved: ${made.error}`

      await saveCard(sys, office, made.card)

      return 'Card saved.'
    } catch (error) {
      return `Card not saved: ${error instanceof Error ? error.message : String(error)}`
    }
  }

  /** The conversation held now is the one of this id: by its own id, or by the one it had before it was moved here. */
  const isHeld = (id: string | undefined): boolean => {
    const now = held[held.length - 1]

    return id !== undefined && (id === now || (now === deps.sessionId && id === deps.moved))
  }

  // The memory (src/member/notes.ts), for whatever seat this session holds.
  const memory = createMemberNotes({
    sys,
    office,
    seat,
    hosted: deps.hosted,
    load: async () => ((await load()) === 'ok' && crew !== undefined && me !== undefined ? { crew, me, unplaced } : undefined),
    sessionId: () => held[held.length - 1] ?? deps.sessionId,
    isHeld,
    batch: batchOf,
    change: deps.change,
    offsetMin: deps.offsetMin ?? localOffset,
  })

  /** Of what the member may do now that which this session was started with. A session that was opened without a kit holds nothing back. */
  const started = (rights: Rights): Rights => (deps.kit === undefined ? rights : heldTo(rights, deps.kit))

  /**
   * What the memory has for the next prompt, and before it two things the model reads nowhere else: the ids of the work
   * items the office opened for what was typed here, since a further order for one of them has to name it, and what waits
   * for this seat until the window is closed, each message once.
   */
  async function noted(): ReturnType<MemberNotes['due']> {
    const due = await memory.due()
    const got = await loadHost(sys, office).catch(() => undefined)
    const host = got?.state === 'ok' ? got.host : undefined
    const opened = unnamed.flatMap(({ mark, first }) => {
      const work = host?.talks?.[`${seat}:${mark}`]

      return work === undefined ? [] : [{ mark, line: `${OFFICE_LINE}${stopped(`What you gave out here is ${work}, "${first}"`)} A further order for it names work=${work}.` }]
    })
    const waits = host === undefined ? [] : mailOf(host, seat).filter(env => !named.has(env.id))
    const lines = [...opened.map(one => one.line), ...(waits.length === 0 ? [] : [waitsText(waits, crew !== undefined && isSub(crew, seat))])]

    if (lines.length === 0) return due

    return {
      texts: [lines.join('\n'), ...(due?.texts ?? [])],
      entered: () => {
        unnamed = unnamed.filter(one => !opened.some(({ mark }) => mark === one.mark))
        for (const env of waits) named.add(env.id)
        due?.entered()
      },
    }
  }

  /** What the names of this member's own branches start with. */
  const ownBranches = (mine: Member): string => (mine.kind === 'service' && mine.worktree === undefined ? 'crew/' : branchPrefix(seat))

  /** What the guard judges a call by; undefined when there is no team file to judge by. */
  async function judged(at: string): Promise<(GuardCtx & { rights: Rights }) | undefined> {
    // Fails closed (PROTOCOL 9): when the team file cannot be read again, `load` leaves no roster to judge by.
    if (crew === undefined || me === undefined || (await sys.now()) - loadedAt > ROSTER_MS) await load()
    if (crew === undefined || me === undefined) return undefined

    const team = crew
    const mine = me
    // A submanager opens what the work in the books opens to it, and an order that came a moment ago counts: read at each call.
    const lead = isSub(team, seat) ? leadPlaces(team, await loadLedger(sys, office), office, seat) : undefined
    // The boss's own folders: every repo a copy is made of, and the working tree a hire was typed in when that is
    // another one of his.
    const sources = [...new Set(team.members.flatMap(one => (one.source === undefined ? [] : [one.source, ...(one.tree === undefined ? [] : [one.tree])])))]
    // A colleague's own place: its repo or desk, or its whole folder in the office when it works in a copy. Where
    // both work in copies of one repo, the colleague's path lies in this member's own copy too, and is the
    // colleague's there. (The roster refuses two members of one repo whose paths overlap, so that path never covers
    // this member's own.)
    const theirs = (one: Member): { name: string; root: string }[] => {
      const shared = mine.worktree !== undefined && mine.source !== undefined && one.source !== undefined && key(one.source) === key(mine.source)

      return [{ name: one.name, root: one.worktree === undefined ? one.root : dirname(one.worktree) }, ...(shared && mine.worktree !== undefined ? [{ name: one.name, root: join(mine.worktree, one.owns ?? '') }] : [])]
    }

    return {
      role: 'member',
      seat,
      cwd: at,
      office,
      ...(sys.home === undefined ? {} : { home: sys.home }),
      ...(claudes === undefined ? {} : { claude: claudes }),
      pluginRoot: deps.pluginRoot,
      ...(delivered === undefined ? {} : { delivered }),
      ...(mine.dev === true ? { clone: devClone(mine) } : {}),
      // In a copy the member reads all of its folder in the office and changes the copy and the document beside it.
      ownRoot: mine.worktree === undefined ? mine.root : dirname(mine.worktree),
      ...(mine.worktree === undefined ? {} : { writes: [mine.worktree, copyDoc(mine.worktree)] }),
      roots: team.members.filter(one => one.name !== seat).flatMap(theirs),
      ...(sources.length === 0 ? {} : { sources }),
      readRepos: false,
      mailTurn: false,
      sessionNames: team.members.map(one => `${team.product}-${one.name}`),
      rights: started(rightsOf(team, mine)),
      start: rightsKind(mine),
      own: ownBranches(mine),
      hosts: (deps.kit ?? laid)?.hosts ?? {},
      ...(lead === undefined ? {} : { lead }),
    }
  }

  /** One line for the office. Waited for, so that a run that ends right after a refusal has written it; never rejects. */
  async function refused(refusal: Refusal): Promise<void> {
    if (refusal.need === undefined) return

    try {
      await appendRefused(sys, office, seat, { at: await sys.now(), need: refusal.need, what: refusal.what ?? '' })
    } catch (error) {
      sys.log(`a refusal to ${seat} was not written down: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  async function guard(tool: string, input: Record<string, unknown>, cwd?: string): Promise<string | undefined> {
    try {
      const at = cwd ?? deps.cwd
      const ctx = await judged(at)

      if (ctx === undefined) return CANNOT

      // A server that calls itself like Crew: the guard takes every tool with that name for Crew's own.
      if (tool.startsWith(`mcp__${PLUGIN}__`) && !CREW_NAMES.has(tool) && !mayUseServer(ctx.rights, PLUGIN)) {
        const refusal: Refusal = { deny: `The MCP server "${PLUGIN}" is not assigned to you. Go on without it, and say in your report that you need it.`, need: `mcp:${PLUGIN}` }

        await refused(refusal)

        return refusal.deny
      }

      // A link inside the member's own repo may lead into a colleague's: check where each path really ends
      // (PROTOCOL 9). Where a path leads must be known before it is touched: one that cannot be resolved is refused.
      const { real, unresolved } = await realPaths(sys, tool, input, at)

      if (unresolved !== undefined) return `The crew guard could not resolve ${unresolved}; nothing was run.`

      const refusal = judgeTool(ctx, tool, input, real)

      if (refusal === undefined) return undefined

      // A name that is the member's by now, and not in this session yet: no refusal the boss could do anything about.
      if (refusal.need !== undefined && crew !== undefined && me !== undefined && hasNeed(rightsOf(crew, me), refusal.need)) return `The ${needLabel(refusal.need)} is yours from your next start. Go on without it until then.`

      await refused(refusal)

      return refusal.deny
    } catch {
      return 'The crew guard could not check this call; nothing was run.'
    }
  }

  async function given(tool: string, input: Record<string, unknown>, cwd?: string): Promise<boolean> {
    try {
      const ctx = await judged(cwd ?? deps.cwd)

      return ctx !== undefined && granted(ctx, tool, input)
    } catch {
      return false
    }
  }

  async function busyElsewhere(): Promise<boolean> {
    if (deps.hosted) return false

    try {
      const books = await loadHost(sys, office)
      const use = officeUse(books.state === 'ok' ? books.host : undefined)

      if (!use.running.includes(seat) && !use.compacting.includes(seat)) return false

      // The books of an office that is gone still name the run it was cut off in: nobody is running it.
      return await officeAlive(sys, office, await sys.now())
    } catch {
      return false
    }
  }

  async function left(unbooked = 0): Promise<number | undefined> {
    try {
      // The limit as it is set now: the boss may have raised it since this session last read the team file.
      if ((await load()) !== 'ok' || crew === undefined || limitOf(crew, seat) === null) return undefined

      const got = await loadHost(sys, office)

      if (got.state === 'broken') return undefined

      const at = await sys.now()
      const host = got.state === 'ok' ? got.host : newHost()
      const offset = deps.offsetMin ?? localOffset
      const month = localMonth(at, offset(at))
      // The boss's own window: the turns he had here that the office has not booked yet are spent all the same.
      // This month's only: the office books a line of another month to that month (the office was closed while the
      // month turned), and it never counted against this one.
      const lines = deps.hosted ? [] : ((await readWindow(sys, office, seat)) ?? []).filter(line => localMonth(line.ts, offset(line.ts)) === month)

      return leftOf(crew, host, seat, month, unbooked + unbookedUsd(lines, host.windows[seat] ?? 0))
    } catch {
      return undefined
    }
  }

  async function costless(): Promise<string> {
    if (!marked) {
      marked = true

      try {
        await sys.write(officePaths(office).costless(seat), String(await sys.now()))
      } catch {
        // The office is not told this time; the limit still holds between runs, by what each run's result names.
      }
    }

    return `${seat}: the engine reports no cost, its limit cannot be held`
  }

  /** What the member was given that this session was not started with. */
  function laterHere(team: CrewFile | undefined, member: Member | undefined): Item[] {
    return team === undefined || member === undefined || startedWith === undefined ? [] : laterItems(rightsOf(team, member), startedWith)
  }

  async function beat(open: boolean): Promise<void> {
    try {
      // The seat has to be this session's still. One that was let go, or whose seat the office gave another
      // conversation, says closed: the office takes a fresh beat with another id for a `/clear` typed in the window
      // and would follow it. A team file that cannot be read for a moment writes nothing: the last beat stands 90 s.
      // The closing beat is the last word: a tick that was reading the team file when the session left must not
      // land after it and keep a closed window open for 90 s.
      if (!open) shut = true

      const seated = open ? await load() : 'ok'

      if (seated === 'unreadable') return

      const says = open && !shut && seated === 'ok'

      // The registry has one row per seat. A beat of a conversation this session never held is another window's (the
      // seat was given that conversation and the boss opened it): it is not this session's to close. Nor to write over,
      // while it is an open window's that this very conversation was moved to.
      const at = await sys.now()
      const there = await readBeat(sys, office, seat)
      const another = there !== undefined && !held.includes(there.sessionId)

      if (another && (!says || (isOpen(there, at) && there.from !== undefined && held.includes(there.from)))) return

      const later = says ? laterHere(crew, me).map(itemWord) : []
      const sessionId = held[held.length - 1] ?? deps.sessionId

      await writeBeat(sys, office, seat, { sessionId, at, open: says, ...(later.length === 0 ? {} : { later }), ...(deps.moved === undefined || sessionId !== deps.sessionId ? {} : { from: deps.moved }) })
    } catch (error) {
      sys.log(`the beat of ${seat}'s window was not written: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  async function turn(input: WindowTurn): Promise<void> {
    try {
      const words = input.changed && me !== undefined ? await wordsOf(sys, me.root) : undefined
      const ts = await sys.now()

      const sessionId = held[held.length - 1] ?? deps.sessionId
      // G7: what a prompt of this conversation delivered since its last line. Kept until a line is on disk: one that
      // cannot be written leaves it for the next.
      const given = told !== undefined && told.sessionId === sessionId ? told : undefined
      // Compacted since that prompt: the office is told that what is left of it is not known.
      const harness = unsure.has(sessionId) && holds?.sessionId === sessionId && holds.digest !== '' ? harnessForgotten(holds.digest) : given?.digest
      // G9, G10: the first prompt of this conversation was given what a new one is given. Kept the same way.
      const first = greeting === sessionId
      const noted = memory.line(sessionId)

      // Kept before the line is written: the turn happened whether or not the office will read of it.
      answered = { at: ts, model: input.model }
      await appendWindow(sys, office, seat, { ...input, ts, sessionId, branch: words?.branch ?? '', commit: words?.commit ?? '', files: words?.files ?? null, ...(harness === undefined ? {} : { harness }), ...(first ? { arrival: true as const } : {}), ...noted?.fields })
      noted?.written()

      if (given !== undefined && told === given) told = undefined
      if (first && greeting === sessionId) greeting = undefined
    } catch (error) {
      sys.log(`the line of a turn in ${seat}'s window was not written: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  async function view(own?: { tokens: number; window: number; busy?: boolean }): Promise<{ view: View; waiting: string | undefined } | undefined> {
    try {
      const got = await loadCrew(sys, office)

      if (got.state !== 'ok') return undefined

      const books = await loadHost(sys, office)
      const host = books.state === 'ok' ? books.host : newHost()
      const now = await sys.now()
      // This window is open by being here; a colleague's is open by its beat.
      const open = [seat]
      const later: Record<string, string[]> = {}

      for (const one of got.crew.members) {
        const beat = one.name === seat ? undefined : await readBeat(sys, office, one.name)
        const there = isOpen(beat, now)
        const items = one.name === seat ? laterHere(got.crew, one) : there ? withSaid([], beat?.later ?? [], rightsOf(got.crew, one)) : []

        if (there) open.push(one.name)
        if (items.length > 0) later[one.name] = items.map(itemWord)
      }

      const closed = !(await officeAlive(sys, office, now))
      const use = officeUse(closed || books.state !== 'ok' ? undefined : books.host)
      // The pane's `harness` tab: the office's copy. One that cannot be read shows no rows.
      const copy = await loadHarness(sys, office)
      // G11: the branch each seat's folder stands on now. This session reads them itself, with the office's own
      // code and its rule for the cost (`headsOf`): it shares no memory with the office, and none may be there.
      const branches: Record<string, Head> = {}
      const folders = headFolders(got.crew, office)

      // A member that left the team and comes back at the same place is asked about anew (`headsOf` says why).
      heads.only(folders.map(one => one.folder))

      for (const { seat: name, folder } of folders) {
        const head = await heads.look(folder, now)

        if (head !== null) branches[name] = head
      }

      // Step 7: how far each seat is behind, as the office stored it, for as long as this session reads the same
      // commits from the same files. No process.
      const behind = await lookOn(sys, got.crew, office, heads, refs, now)

      const rows = await memory.rows(got.crew, got.unplaced)

      return { view: windowView({ ...(rows === undefined ? {} : { memory: rows }), now, crew: got.crew, host, ...use, open, closed, heads: branches, behind, later, ...(own === undefined ? {} : { own: { seat, ...own, turnAt: answered.at, model: answered.model } }), ...(copy.state === 'ok' ? { harness: copy.harness } : {}) }, office), waiting: waitingLine(host, seat) }
    } catch {
      return undefined
    }
  }

  async function instructed(): Promise<{ text: string; entered: () => void } | undefined> {
    if (deps.hosted) return undefined

    try {
      const copy = await loadHarness(sys, office)

      // Not known what is in force: nothing is said, and nothing is taken back.
      if (copy.state === 'broken') return undefined
      // Nor is it known what the member may do when the team file cannot be read.
      if ((await load()) !== 'ok' || crew === undefined || me === undefined) return undefined

      const rights = rightsOf(crew, me)
      const host = (deps.kit ?? laid)?.host
      // True of this session: it has the tools, the servers and the login it was started with.
      const may = rightsText(rights, { own: ownBranches(me), ...(host === undefined ? {} : { host }), ...(me.kind === 'custom' ? { desk: true } : {}), later: laterHere(crew, me) })
      const sessionId = held[held.length - 1] ?? deps.sessionId
      let seen = told !== undefined && told.sessionId === sessionId ? told.digest : undefined

      if (seen === undefined) {
        const books = await loadHost(sys, office)
        const lines = await readWindow(sys, office, seat)

        if (books.state === 'broken' || lines === undefined) return undefined

        const host = books.state === 'ok' ? books.host : newHost()
        const kept = host.seats[seat]?.harnessSeen

        const cursor = host.windows[seat] ?? 0

        seen = toldInWindow(lines, cursor, sessionId) ?? (deps.moved !== undefined && isHeld(deps.moved) ? toldInWindow(lines, cursor, deps.moved) : undefined) ?? (kept !== undefined && isHeld(kept.sessionId) ? kept.digest : '')
      }

      if (unsure.has(sessionId)) seen = harnessForgotten(seen)

      // No copy is an office without a harness: nothing to read, and a list this conversation still holds is taken back.
      const due = harnessDelivery(copy.state !== 'ok' ? emptyHarness() : me.dev === true ? byName(copy.harness) : copy.harness, seat, seen, may)

      holds = { sessionId, digest: seen }

      if (due === undefined) return undefined

      return {
        text: due.text,
        entered: () => {
          told = holds = { sessionId, digest: due.digest }
          unsure.delete(sessionId)
        },
      }
    } catch {
      return undefined
    }
  }

  async function arriving(): Promise<{ text: string; entered: () => void } | undefined> {
    if (deps.hosted) return undefined

    try {
      const sessionId = held[held.length - 1] ?? deps.sessionId

      if (greeted.has(sessionId)) return undefined
      if ((await load()) !== 'ok' || crew === undefined || me === undefined) return undefined

      const books = await loadHost(sys, office)
      const lines = await readWindow(sys, office, seat)

      // Not known whether it was told: nothing is said, and the next prompt asks again.
      if (books.state === 'broken' || lines === undefined) return undefined

      const host = books.state === 'ok' ? books.host : newHost()
      const cursor = host.windows[seat] ?? 0

      if (arrivedInWindow(lines, cursor, sessionId) || (deps.moved !== undefined && isHeld(deps.moved) && arrivedInWindow(lines, cursor, deps.moved))) return undefined

      const stats = host.seats[seat]
      const untaken = lines.filter(line => line.n > cursor)
      // The three ways this conversation is a new one. The books' mark: the office cleared the seat, followed a
      // clear typed here, or lost the transcript. A clear typed here that the office has not followed: the team
      // file still names the conversation before it. A new hire: it never ran, its seat was not cleared, and no turn
      // of it has ended (after its first turn the document may be one it has just written itself).
      const marked = isHeld(stats?.arrival?.sessionId) ? stats?.arrival : undefined
      const typed = held.length > 1 && !isHeld(me.sessionId)
      const hired = isHeld(me.sessionId) && !me.started && stats?.cleared !== true && stats?.arrival === undefined && !untaken.some(line => isHeld(line.sessionId))

      if (marked === undefined && !typed && !hired) return undefined

      // What the conversation before left: the books' record of it, and then every turn of an earlier conversation
      // that this window wrote and the office has yet to take (the office adds those the same way when it takes them).
      let left = hired ? undefined : marked !== undefined ? marked.left : stats?.record

      for (const line of untaken) if (!isHeld(line.sessionId) && !hired) left = turnRecord(left, line)

      const offset = deps.offsetMin ?? localOffset
      const path = me.dev === true ? undefined : serviceDocPath(office, me)
      // Two bounds a mail does not have: the document is cut at 90,000 characters at most, and the section it makes
      // (two more characters for every line) stays within what the engine reads whole of one entry of context.
      const doc = path === undefined ? '' : docSection(await readServiceDoc(sys, office, me), Math.min(crew.policy.maxAttachChars, CONTEXT_DOC_CHARS), path, CONTEXT_SECTION_CHARS)

      return {
        text: arrivalContext(left === undefined ? '' : leftText(left, offset(left.at)), doc),
        entered: () => {
          greeted.add(sessionId)
          greeting = sessionId
        },
      }
    } catch {
      return undefined
    }
  }

  async function cleared(sessionId: string): Promise<void> {
    try {
      if (sessionId === '' || (await load()) === 'gone') return

      await registerSeat(sys, sessionId, office, seat, held.filter(id => id !== sessionId))
    } catch (error) {
      sys.log(`the new conversation of ${seat} was not registered: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  return {
    start: async () => (await load()) === 'ok',
    instructed,
    arriving,
    note: memory.note,
    decide: memory.decide,
    noted,
    compacted: async later => {
      unsure.add(held[held.length - 1] ?? deps.sessionId)
      named.clear()
      if (later !== true) return memory.compacted()

      await memory.rewound()

      return undefined
    },
    rewound: async () => {
      unsure.add(held[held.length - 1] ?? deps.sessionId)
      named.clear()
      await memory.rewound()
    },
    book: memory.book,
    adopt: sessionId => {
      if (sessionId === '' || held[held.length - 1] === sessionId) return

      held.push(sessionId)
      // Another conversation (a `/clear` typed in the window): no turn of it has ended yet.
      answered = { at: 0, model: '' }
      // Nor has it read anything of the boss's instructions, or of what waits for the seat.
      told = undefined
      named.clear()
    },
    cleared,
    beat,
    turn,
    view,
    send,
    card,
    isDev: () => releaser !== undefined,
    isSub: () => leads === true,
    spoken: talk.spoken,
    stored: talk.stored,
    begins: talk.begins,
    joined: talk.joined,
    ends: talk.ends,
    words: () => talk.now()?.words ?? [],
    release: async (input, agent) => (releaser === undefined ? 'NOT RELEASED: this member changes nothing of Crew.' : releaser.release(input, agent)),
    typed: async () => releaser?.typed(held[held.length - 1] ?? deps.sessionId),
    guard,
    granted: given,
    left,
    costless,
    sections: () => ({ rules: leads === true ? SUB_RULES : MEMBER_RULES, identity: identity ?? '' }),
    busyElsewhere,
    ending: () => {
      const now = endNow

      endNow = false

      return now
    },
  }
}
