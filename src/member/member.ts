// The member's side of the mod: what runs inside a member's own session (a run the office started, or the member's
// session opened by hand). It gives the model its two tools, guards every tool call, and supplies the rules the model
// reads. It never schedules anything: mail leaves through the member's outbox file and the office does the rest.

import { leftOf } from '../core/books'
import { cardLine, directoryText, normalizeCard, renderCard } from '../core/cards'
import { effective, findMember, limitOf } from '../core/config'
import { copyDoc } from '../core/copies'
import { draftOf } from '../core/draft'
import { MEMBER_RULES, NOT_SENT, memberIdentity, receipt } from '../core/frames'
import { guardTool } from '../core/guard'
import type { GuardCtx } from '../core/guard'
import { openTo } from '../core/ledger'
import { dirname, join, key } from '../core/paths'
import { NO_CARD_REFUSAL, TRIAGE_LABELS, TRIAGE_REFUSAL, needsTriage, validate } from '../core/policy'
import { dayBefore, localMonth, utcDay } from '../core/text'
import { ONBOARD } from '../core/types'
import type { CrewFile, Member, Sys, View, WindowLine } from '../core/types'
import { waitingLine, windowView } from '../core/view'
import { isOpen, officeUse, unbookedUsd } from '../core/window'
import { wordsOf } from '../io/git'
import { appendOutbox, loadCards, loadCrew, loadHost, loadLedger, newHost, officeAlive, officePaths, readOutbox, saveCard } from '../io/office'
import { realPaths } from '../io/real'
import { localOffset } from '../io/sys'
import { appendWindow, readBeat, readWindow, writeBeat } from '../io/window'

export type MemberDeps = {
  sys: Sys
  office: string
  seat: string
  cwd: string
  pluginRoot: string
  sessionId: string
  /** A run the office started (CREW_SEAT was set), not a session the boss opened by hand. */
  hosted: boolean
  /** Minutes east of UTC at a moment: the zone the month of a spend limit is counted in. Left out, the machine's own; a test names one. */
  offsetMin?: (ts: number) => number
}

export type MemberSide = {
  start: () => Promise<boolean>
  send: (input: Record<string, unknown>) => Promise<string>
  card: (input: Record<string, unknown>) => Promise<string>
  /** Deny reason for a tool call, or undefined. `cwd`: the session's working folder now, when the caller knows it. */
  guard: (tool: string, input: Record<string, unknown>, cwd?: string) => Promise<string | undefined>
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
   * A member's own window: its beat in the store (design E20), `open: false` when it leaves the seat or ends, and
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
   * window's status line (mail that waits for this seat). `own`: the session's context as the engine reads it now.
   * Undefined when the team file cannot be read. Never rejects.
   */
  view: (own?: { tokens: number; window: number }) => Promise<{ view: View; waiting: string | undefined } | undefined>
}

/** What a member's own window knows of a turn that ended: its cost and the session's, the engine's figures, whether it changed files, the member's answer. */
export type WindowTurn = Pick<WindowLine, 'usd' | 'total' | 'in' | 'out' | 'model' | 'context' | 'window' | 'changed' | 'text'>

const CANNOT = 'The crew guard could not read the team file; nothing was run.'

// The team file is read again for the guard at most this often: a hire during a long run is rare, a file read on
// every tool call is not free.
const ROSTER_MS = 30_000

export function createMember(deps: MemberDeps): MemberSide {
  const { sys, office, seat } = deps
  let crew: CrewFile | undefined
  let me: Member | undefined
  let loadedAt = 0
  // The conversations this session has held the seat under: the one it took it with, and each one a `/clear` typed
  // in the member's own window started. The last is the one it holds now.
  const held = [deps.sessionId]
  // Kept from the first successful read: a later read of crew.json that fails must not change the system prompt (a
  // changed section re-bills the whole conversation).
  let identity: string | undefined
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
    loadedAt = await sys.now()
    // Who this session is does not change while it lives; the text is part of every request's cached prefix.
    identity ??= memberIdentity(found, got.crew)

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

  async function send(input: Record<string, unknown>): Promise<string> {
    try {
      const loaded = await load()

      if (loaded === 'unreadable') return `${NOT_SENT}the team file cannot be read right now; send it again.`
      if (crew === undefined || me === undefined) return `${NOT_SENT}this session is not on the team any more.`

      const now = await sys.now()
      const today = utcDay(now)
      const ledger = await loadLedger(sys, office)
      const recent = await readOutbox(sys, office, seat, [dayBefore(today), today])
      const draft = draftOf(seat, input)
      // PROTOCOL 3 Reports: the tool fills `re` with the order this run read, so it has to know the run's batch.
      const batch = draft.kind === 'report' ? await batchOf() : undefined
      const verdict = validate(draft, { from: seat, crew, ledger, recent, now, ...(batch === undefined ? {} : { batch }) })

      if (!verdict.ok) return NOT_SENT + verdict.reason

      // A hire is done when colleagues can read what it does. A model that calls the card tool and this one in the
      // same step does not see that the card was refused (measured: two of three hires reported "card saved" with
      // no card): the report waits for the card.
      if (verdict.draft.kind === 'report' && verdict.draft.work === ONBOARD && verdict.draft.status === 'done' && (await loadCards(sys, office, [seat]))[seat] === undefined) return NOT_SENT + NO_CARD_REFUSAL

      // A cheap look before the manager is woken: implementation questions go to the colleague who owns them.
      if (needsTriage(verdict.draft, crew) && (await sys.classify(verdict.draft.text, [...TRIAGE_LABELS])) === TRIAGE_LABELS[1]) return NOT_SENT + TRIAGE_REFUSAL

      const sent = await appendOutbox(sys, office, seat, me.tag, verdict.draft)
      // A report that leaves the member no other order to work on ends its turn: the receipt says so.
      const last = sent.kind === 'report' && !openTo(ledger, seat).some(item => item.kind === 'order' && item.id !== sent.re && item.state === undefined)

      endNow = last && deps.hosted && batch !== undefined

      return receipt(sent, last)
    } catch (error) {
      return NOT_SENT + (error instanceof Error ? error.message : String(error))
    }
  }

  async function card(input: Record<string, unknown>): Promise<string> {
    try {
      const loaded = await load()

      if (loaded === 'unreadable') return 'The team file cannot be read right now; try again.'
      if (crew === undefined || me === undefined) return 'This session is not on the team any more.'

      const names = crew.members.map(one => one.name)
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

  async function guard(tool: string, input: Record<string, unknown>, cwd?: string): Promise<string | undefined> {
    try {
      // Fails closed (PROTOCOL 9): when the team file cannot be read again, `load` leaves no roster to judge by.
      if (crew === undefined || me === undefined || (await sys.now()) - loadedAt > ROSTER_MS) await load()
      if (crew === undefined || me === undefined) return CANNOT

      const team = crew
      const mine = me
      const at = cwd ?? deps.cwd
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
      const ctx: GuardCtx = {
        role: 'member',
        seat,
        cwd: at,
        office,
        ...(sys.home === undefined ? {} : { home: sys.home }),
        pluginRoot: deps.pluginRoot,
        // In a copy the member reads all of its folder in the office and changes the copy and the document beside it.
        ownRoot: mine.worktree === undefined ? mine.root : dirname(mine.worktree),
        ...(mine.worktree === undefined ? {} : { writes: [mine.worktree, copyDoc(mine.worktree)] }),
        roots: team.members.filter(one => one.name !== seat).flatMap(theirs),
        ...(sources.length === 0 ? {} : { sources }),
        readRepos: false,
        mailTurn: false,
        sessionNames: team.members.map(one => `${team.product}-${one.name}`),
        // A member the boss lets push is not told "local commits only" (its launch environment lets a push through too).
        push: effective(team, mine).push,
      }
      // A link inside the member's own repo may lead into a colleague's: check where each path really ends
      // (PROTOCOL 9). Where a path leads must be known before it is touched: one that cannot be resolved is refused.
      const { real, unresolved } = await realPaths(sys, tool, input, at)

      if (unresolved !== undefined) return `The crew guard could not resolve ${unresolved}; nothing was run.`

      return guardTool(ctx, tool, input, real)
    } catch {
      return 'The crew guard could not check this call; nothing was run.'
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

      // The store has one row per seat. A beat of a conversation this session never held is another window's (the
      // seat was given that conversation and the boss opened it): it is not this session's to close.
      if (!says) {
        const there = await readBeat(sys, office, seat)

        if (there !== undefined && !held.includes(there.sessionId)) return
      }

      await writeBeat(sys, office, seat, { sessionId: held[held.length - 1] ?? deps.sessionId, at: await sys.now(), open: says })
    } catch (error) {
      sys.log(`the beat of ${seat}'s window was not written: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  async function turn(input: WindowTurn): Promise<void> {
    try {
      const words = input.changed && me !== undefined ? await wordsOf(sys, me.root) : undefined

      await appendWindow(sys, office, seat, { ...input, ts: await sys.now(), sessionId: held[held.length - 1] ?? deps.sessionId, branch: words?.branch ?? '', commit: words?.commit ?? '', files: words?.files ?? null })
    } catch (error) {
      sys.log(`the line of a turn in ${seat}'s window was not written: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  async function view(own?: { tokens: number; window: number }): Promise<{ view: View; waiting: string | undefined } | undefined> {
    try {
      const got = await loadCrew(sys, office)

      if (got.state !== 'ok') return undefined

      const books = await loadHost(sys, office)
      const host = books.state === 'ok' ? books.host : newHost()
      const now = await sys.now()
      // This window is open by being here; a colleague's is open by its beat.
      const open = [seat]

      for (const one of got.crew.members) if (one.name !== seat && isOpen(await readBeat(sys, office, one.name), now)) open.push(one.name)

      const closed = !(await officeAlive(sys, office, now))
      const use = officeUse(closed || books.state !== 'ok' ? undefined : books.host)

      return { view: windowView({ now, crew: got.crew, host, ...use, open, closed, ...(own === undefined ? {} : { own: { seat, ...own } }) }, office), waiting: waitingLine(host, seat) }
    } catch {
      return undefined
    }
  }

  return {
    start: async () => (await load()) === 'ok',
    adopt: sessionId => {
      if (sessionId !== '' && held[held.length - 1] !== sessionId) held.push(sessionId)
    },
    beat,
    turn,
    view,
    send,
    card,
    guard,
    left,
    costless,
    sections: () => ({ rules: MEMBER_RULES, identity: identity ?? '' }),
    busyElsewhere,
    ending: () => {
      const now = endNow

      endNow = false

      return now
    },
  }
}
