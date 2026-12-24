// A changed Crew goes live in this crew: the office's side of it (docs/PROTOCOL.md 18). The office looks at the store
// at each of its looks, gets the version that waits ready, switches the live folder when nothing is in the way, and the
// engine loads the new code into the open session. The new code then has to prove itself, or goes back by itself.
//
// One state (`stage`), and every load of the code begins anew: what one load has to tell the next stands in the live
// folder (`state.json`, src/io/live.ts), never in memory. When to switch and every line he reads: src/core/golive.ts.
//
// What may be awaited inside a look is a small file. Everything that starts git runs beside it, and asks for a look
// when it is done.
//
// not run: nothing of this ever ran on Windows. On macOS it was run with real sessions, most of them with a scripted
// model and two with the real one.

import { noteText } from '../core/change'
import type { Candidate, Change } from '../core/change'
import { backLine, commandFacts, changesText, deadEndLine, due, failedLine, holding, isWish, joiningFor, notTakenLine, notesOf, outcomeText, readyLine, stepText, switchedLines, toldLine, unknownLine, unreadLine, updateLine, waitLine, wayOut, whyOff, wishOf } from '../core/golive'
import type { Hold, Step, Until, Way } from '../core/golive'
import { BACKS, shortId } from '../core/live'
import type { LiveState } from '../core/live'
import { join as joinPath } from '../core/paths'
import { complaints } from '../core/suite'
import { oneLine, parseJson } from '../core/text'
import type { CrewFile, Sys, View } from '../core/types'
import { dropTrial, trialFolder } from '../io/checks'
import type { Checks } from '../io/checks'
import type { Code } from '../io/code'
import type { Live } from '../io/live'

/** The changes to Crew as the tools of the manager and the rest of the office see them. */
export interface Changer {
  /** The first wish: the store and the live folder are made when they are not there. undefined, or the reason it cannot be. */
  ready(): Promise<string | undefined>
  /** The session was loaded from the office's live folder: a change shows in it without a restart. */
  fromLive: boolean
  /**
   * What came of a wish, for the manager, from the store and the live folder, never from a report: a line of the office's
   * own, and under it the note of each change that was released for it. Undefined when `work` is no wish.
   */
  about(work: string): Promise<string | undefined>
  /** Lines for the head of the next order about Crew itself: a version that did not start here. */
  told(): string[]
}

/** What is in the way of a switch as the office sees it. `works`: what a run of the member that changes Crew works on. */
export type Facts = Omit<Way, 'runs'> & { runs: { seat: string; works: string[] }[] }

/** What a look may still do: start runs and compactions, hand mail to the manager. */
export type Look = { starts: boolean; hands: boolean }

/** The whole of it, as the office uses it. */
export type OfficeChanger = Changer & {
  /**
   * Asked at every look of the office that holds the folder, before anything is started or handed over. `save`: the
   * books are written, right before a switch. Rejects only with what `save` rejects with.
   */
  look(facts: Facts, save: () => Promise<void>): Promise<Look>
  /** A look has ended. `stop`: why it did not get to its end, or why the office stands still; undefined when it works. Never rejects. */
  ended(stop: string | undefined): Promise<void>
  /** A change waits that this session can take: the office looks again soon. */
  waits(): boolean
  /** The last look was put off for something that is over in a moment: the office looks again when that has ended, and only then, or each look's own reading would start the next one. */
  putOff(): boolean
  /** One waits, and nothing is in its way but what is over in a moment: this look starts no reading of the branches and no fetch, or there would always be one. */
  clear(facts: Facts): boolean
  /** The pane's line; `names`: the members at work now. */
  view(names: string[]): View['change']
  back(): Promise<string>
  now(): Promise<string>
  changes(zone: (at: number) => number): Promise<string>
  /** What the question before `/crew back` or `/crew now` says under it. */
  facts(sub: string): Promise<string[]>
}

/** What the wiring hands over (`HostDeps.change`). */
export type ChangeDeps = {
  code: Code
  live: Live
  checks: (claude: string[]) => Checks
  /** A person sits at the session. Where nobody does (`-p`), nothing of this happens. */
  interactive: boolean
  /** The session's code was loaded from the live folder of this very office. */
  fromLive: boolean
  /** The version this load of the code is: what the live folder named when the load began. Undefined where it was not loaded from there. */
  mine?: string
  /** No command, tool call, question or compaction of Crew's is under way, and no prompt of his is on its way in. */
  idle: () => boolean
  /** Calls a tool of Crew's own: the engine looks at the plugin's folder before it runs one, and loads what is new there. */
  nudge: () => Promise<unknown>
  /** Runs the engine's `/reload-plugins`: the way out where that does not help. */
  reload: () => Promise<unknown>
  /** The store has looked at the delivered Crew: where it comes from may be known now. */
  learned?: () => Promise<void>
  /** The order for a wish went out with these prompts of his: the next one for another wish says so of them (`withOrdered`). */
  ordered?: (texts: string[], wish: string) => Promise<void>
}

/** What it needs of the office it belongs to. */
export type Desk = {
  sys: Pick<Sys, 'now' | 'sleep' | 'log' | 'read' | 'write' | 'remove' | 'real' | 'exec'>
  /** The folder this session loaded Crew from. */
  root: string
  claude: () => Promise<string[] | undefined>
  team: () => CrewFile | undefined
  /** The office's own books as they are on disk, for the checks, and the member that changes Crew. */
  books: () => Promise<{ crew: CrewFile; host?: string; ledger?: string } | undefined>
  dev: () => string
  /** The name of the file that opens this crew. */
  launcher: () => string
  /** The name of the rescue script beside it. */
  script: () => string
  /** One line for him: a toast and a transcript line; `quiet`: the transcript alone. */
  say: (line: string, quiet?: boolean) => void
  /** Members at work now. */
  working: () => string[]
  /** A turn of the manager runs, or a prompt is on its way into one. */
  turn: () => boolean
  halted: () => string | undefined
  /** Another office holds the folder. */
  elsewhere: () => Promise<boolean>
  /** When the newest order about a work item was sent; undefined when that was long ago. */
  orderedAt: (work: string) => Promise<number | undefined>
  /** This office is over: it was stopped, or a newer load of the code took its place. */
  over: () => boolean
  kick: () => void
  changed: () => void
}

const GOES_ON: Look = { starts: true, hands: true }
const STILL: Look = { starts: false, hands: false }

/** Between two pushes; how many calls of a tool come before the engine's own command; and when the old code goes on. All in seconds without a turn. */
const PUSH_MS = 1000
const PUSHES = 10
const PATIENCE = 60
/** Looks in a row that did not get to their end, after which a version counts as one that does not start here. */
const MISSES = 3
/** The longest a look is put off for something that is over in a moment. */
const SOON_MS = 10_000
/** After a step that did not work (a full disk, a store that is locked) it is tried again this much later. */
const RETRY_MS = 60_000
/** Beside the rescue script's own run: it writes its mark first and switches right after. */
const SCRIPT_MS = 1000
/** For `claude plugin validate` on one version, which takes half a second. */
const VALIDATE_MS = 60_000
/** How long a version may take to its first look, in waits of this length. */
const WATCH_MS = 5000
const WATCHES = 12

function reasonOf(error: unknown): string {
  return oneLine(error instanceof Error ? error.message : String(error), 160)
}

/**
 * Gets the engine to load what hooks.json names now. It would find that by itself, but not dependably soon (0.5 to 70 s
 * were measured); called to run a tool of Crew's it looks first, loads the new code, and the call is lost with the old
 * code (0.03 to 1.2 s). Never while a turn runs: the load would land inside it. False when a minute without a turn went
 * by and the old code is still here. It ends with a rejection when the new code has come: the engine cancels the wait.
 */
export async function push(deps: Pick<ChangeDeps, 'nudge' | 'reload'>, at: { sleep: (ms: number) => Promise<void>; log: (text: string) => void; turn: () => boolean; over: () => boolean }): Promise<boolean> {
  const failed = (error: unknown): void => at.log(`push: ${reasonOf(error)}`)

  for (let n = 0; !at.over(); ) {
    if (!at.turn()) {
      if (n >= PATIENCE) return false
      if (n < PUSHES) void deps.nudge().catch(failed)
      else if (n === PUSHES) void deps.reload().catch(failed)

      n += 1
    }

    await at.sleep(PUSH_MS)
  }

  return true
}

/**
 * A version that was being tried does not start here: the one before it is switched on again, and what happened is noted
 * for it to say. Only the live folder of this office is touched, never the store. Undefined when no version is left to go
 * to. Rejects when the folder cannot be written.
 */
async function takeOff(live: Live, trying: NonNullable<LiveState['trying']>, reason: string, at: number): Promise<string | undefined> {
  const under = await live.before()

  await live.note(trying.to, 'failed')

  for (const to of [trying.from, ...under]) {
    if (to === undefined || !(await live.ready(to))) continue

    // What stands under a version that was skipped stands under the one that is left too. `trying` stays: stopped between
    // the state and hooks.json, the next load finds the version on trial still and judges it again.
    await live.point(to, { before: under.slice(under.indexOf(to) + 1), state: { trying, failed: { id: trying.to, note: notesOf(trying), reason, at } } })

    return to
  }

  return undefined
}

/**
 * The start of the manager's session threw before there was an office that could judge it. When the code that threw is a
 * version that is being tried, the one before it is switched on again: true, and the caller pushes the engine. Not when
 * another terminal holds the office: that one judges. Never rejects.
 */
export async function startFailed(live: Live, error: unknown, now: number, elsewhere: () => Promise<boolean>): Promise<boolean> {
  try {
    const { trying } = await live.state()

    if (trying === undefined || trying.to !== (await live.on()) || (await elsewhere())) return false

    return (await takeOff(live, trying, reasonOf(error), now)) !== undefined
  } catch {
    return false
  }
}

/** A change that was got ready. `on`: what hooks.json named then. `from`: the version it takes the place of when it does not start. `step`: what the switch brings; `seen`: what he would see that he does not see now. `trial`: what it is called while it has to prove itself; undefined for one that was at work here. */
type Next = { on: string | undefined; want: string; from: string | undefined; before: string[]; step: Step; seen: Step; trial: string | undefined }

const NOTHING: Step = { added: [], removed: [] }

const UNREAD = "the store of Crew's code cannot be read"

export function createChanger(deps: ChangeDeps, desk: Desk): OfficeChanger {
  const { code, live } = deps
  const joiningFile = joinPath(code.home, 'joining.json')
  /**
   * - `new`: no look yet. `proving`: the version this load runs was just switched on, and no look has got to its end.
   * - `opening`: what the rescue script did is entered into the store, and the delivered Crew is looked at.
   * - `open`: changes go live. `leaving`: hooks.json names another version, and the engine is to load it.
   * - `shut`: the store could not follow the rescue script: nothing is switched in this session.
   */
  let stage: 'new' | 'proving' | 'opening' | 'open' | 'leaving' | 'shut' = 'new'
  const { mine } = deps
  let state: LiveState = {}
  /** Looks of a version on trial that ended, and those in a row that did not get to their end. */
  let looks = 0
  let misses = 0
  /** The version the engine was asked to load, by this load of the code. */
  let asked: string | undefined
  let opened: Promise<void> | undefined
  let next: Next | undefined
  let getting = false
  let missAt: number | undefined
  let hold: Hold | undefined
  let soonAt: number | undefined
  let isPutOff = false
  /** The version he asked for at once (`/crew back`, `/crew now`). */
  let urgent: string | undefined
  /** The version the store wants on, as the last look read it. */
  let wanted: string | undefined
  /** The version he was told to open the crew again for. */
  let saidReady: string | undefined
  /** Commits he has read `Crew back` about as the answer to his command. */
  const told = new Set<string>()
  let notTaken = ''
  /** A version whose code the engine cannot load, as it was asked last. It is asked again: the reason may lie outside of it. */
  let unloads: { id: string; reason: string } | undefined
  /** Why the delivered version that waits is not in his changes, as this load found it; `version`: the one that was tried. */
  let updateWaits: { version: string; why: 'conflicts' | 'tests' } | undefined
  let joining = false
  /** That a look of this load's code got to its end here is noted. */
  let noted = false

  // -----------------------------------------------------------------------------------------------------------------
  // The first look of a load: the proof, the rescue script, the delivered Crew
  // -----------------------------------------------------------------------------------------------------------------

  async function begin(): Promise<void> {
    if (!deps.fromLive && !(await stored())) {
      stage = 'open'

      return
    }

    state = await live.state()

    // state.json is about the version that is on: a session that runs other code (opened by hand, an old terminal that
    // takes the office over) neither judges it nor says its lines.
    if (mine !== undefined && (await live.on()) === mine) {
      if (state.trying?.to === mine) {
        stage = 'proving'

        return
      }

      const { failed, say, trying } = state

      if (failed !== undefined && failed.told !== true) desk.say(failedLine(failed))
      for (const line of say ?? []) desk.say(line)

      if (say !== undefined || trying !== undefined || (failed !== undefined && failed.told !== true)) await settle(failed === undefined ? {} : { failed: { ...failed, told: true } })
    }

    open()
  }

  async function settle(to: LiveState): Promise<void> {
    state = to

    try {
      await live.settle(to)
    } catch (error) {
      desk.sys.log(`the live folder's state could not be written: ${reasonOf(error)}`)
    }
  }

  function open(proven = false): void {
    stage = 'opening'
    opened = (async () => {
      let shut = false

      try {
        if (await live.rescued()) {
          const why = await takeBack().catch(reasonOf)

          if (why !== undefined) {
            shut = true
            desk.say(`Crew back waits · ${why}`, true)
          }
        }

        if (!shut && (await stored())) await takeIn()
        if (proven) await live.tidy([])
      } catch (error) {
        desk.sys.log(`the store of Crew's code: ${reasonOf(error)}`)
      }

      stage = shut ? 'shut' : 'open'
      desk.kick()
    })()
  }

  /**
   * The rescue script went back in this office with no Crew at work: the store follows, so that what it took out is not
   * switched on again. The mark goes last. Answers why the store could not; the mark stays then.
   */
  async function takeBack(): Promise<string | undefined> {
    // A new store is made from what is on: there is nothing in it to take back.
    if (!(await stored())) {
      await live.rescued(true)

      return undefined
    }

    // A branch that cannot be read is repaired first, and with it what the script took out would be back.
    const why = (await isRead()) ? undefined : await repaired()

    if (why !== undefined) return why

    const on = await live.on()
    const up = await code.upstream()
    let got: Awaited<ReturnType<Code['backTo']>> | 'original' = on === undefined || on === idOf(up) ? await code.backToDelivered() : await code.backTo(on)

    if (got === 'there' || got === 'elsewhere') {
      await desk.sys.sleep(SCRIPT_MS)

      if ((await live.on()) !== on) return takeBack()
    }

    // The version it led to lies beside the line of `live`. A delivered one (an update that waits was the only version
    // that ever ran here): his last change goes, once for each run of the script. Any other one: another crew went back
    // over what this one ran, and nothing of it is left to take.
    if (got === 'elsewhere') {
      const step = on === undefined || up === undefined ? undefined : await code.line(on, up)
      const top = await code.live()

      if (step === undefined || top === undefined) return UNREAD

      got = step.removed.length === 0 && (await live.takes(top)) ? await code.back(await dead()) : 'original'
    }

    if (typeof got === 'object') {
      if ('error' in got) return got.error

      for (const one of got.removed) desk.say(backLine(one))
    }

    await live.rescued(true)

    return undefined
  }

  /** The versions that do not start here: the way back leads onto none of them. */
  async function dead(): Promise<string[]> {
    const { failed } = await live.tried()

    return state.failed === undefined || failed.includes(state.failed.id) ? failed : [...failed, state.failed.id]
  }

  /** Why a version does not start here; undefined where nothing is known against it. */
  function against(id: string | undefined): string | undefined {
    return id === undefined ? undefined : [state.failed, unloads].find(one => one?.id === id)?.reason
  }

  /** There is a store. Whether it can be read is another question (`isRead`). */
  async function stored(): Promise<boolean> {
    return (await desk.sys.real(joinPath(code.home, 'code.git'))) !== undefined
  }

  async function isRead(): Promise<boolean> {
    return (await code.live()) !== undefined && (await code.upstream()) !== undefined
  }

  /** The store repairs a branch it cannot read from the branch's own log. Why it could not; undefined when it can be read now. */
  async function repaired(): Promise<string | undefined> {
    const got = await prepared()

    return (await isRead()) ? undefined : 'error' in got ? got.error : UNREAD
  }

  /** For a command: the line he reads where the store has no answer. Undefined where it has. */
  async function noAnswer(none: string): Promise<string | undefined> {
    if (await isRead()) return undefined
    if (!(await stored())) return none

    const why = await repaired()

    return why === undefined ? undefined : unread(why)
  }

  /** The script is named only where it has something to do: a crew that runs the delivered Crew has no version for it to leave. */
  async function unread(why: string): Promise<string> {
    return unreadLine(oneLine(why, 160), (await live.on()) === undefined ? undefined : desk.script())
  }

  async function prepared(): Promise<Awaited<ReturnType<Code['prepare']>>> {
    const got = await code.prepare({ root: desk.root, live: live.folder, claude: (await desk.claude()) ?? ['claude'] })

    await deps.learned?.()

    return got
  }

  async function takeIn(): Promise<void> {
    const got = await prepared()
    const why = 'error' in got ? got.error : got.missed

    notTaken = why === undefined ? '' : notTakenLine(oneLine(why, 160))

    // Without its branches the store does not say what is on either: the script is the way out that needs none.
    if (why !== undefined) desk.say((await isRead()) ? notTaken : await unread(why), true)
    if (!('error' in got) && got.waiting !== undefined) void join(got.waiting.version)
  }

  /**
   * A delivered version waits because he has changes of his own: git joins the two, and the result goes through the checks
   * like any change. Beside everything else: a switch ends it, and the next load begins it again. Where another crew is
   * at it (or was, and was closed in the middle), this one looks again when that one's time is over.
   */
  async function join(version: string): Promise<void> {
    if (joining) return

    joining = true

    let began = false
    let folder: string | undefined

    try {
      const at = await desk.sys.now()
      const left = joiningFor(parseJson<unknown>(await desk.sys.read(joiningFile)), version, at)

      if (left > 0) {
        void desk.sys
          .sleep(left)
          .then(() => (desk.over() ? undefined : join(version)))
          .catch(() => undefined)

        return
      }

      await desk.sys.write(joiningFile, `${JSON.stringify({ version, at })}\n`)
      began = true
      folder = await trialFolder(desk.sys as Sys, code.home)

      const got = await code.merged(joinPath(folder, 'merge'))

      if (desk.over() || got === 'nothing') return

      if ('error' in got) desk.sys.log(`Crew ${version} could not be joined with the changes: ${got.error}`)

      const why = 'error' in got ? undefined : 'conflicts' in got ? 'conflicts' : await checked(got, version)

      updateWaits = why === undefined ? undefined : { version, why }

      if (why !== undefined) desk.say(updateLine(version, why), true)
    } catch (error) {
      desk.sys.log(`Crew ${version} could not be joined with the changes: ${reasonOf(error)}`)
    } finally {
      if (began && !desk.over()) await desk.sys.remove(joiningFile)

      joining = false

      if (folder !== undefined) await dropTrial(desk.sys as Sys, code.home, folder)
      desk.kick()
    }
  }

  async function checked(candidate: Candidate, version: string): Promise<'tests' | undefined> {
    const [base, books, claude] = [await code.version(candidate.base), await desk.books(), await desk.claude()]

    if (base === undefined || books === undefined || claude === undefined) return undefined

    const end = await deps.checks(claude).check({ home: code.home, fill: code.fill, base, next: { commit: candidate.commit, tree: candidate.tree }, books, dev: desk.dev() })

    if (desk.over()) return undefined

    if ('refused' in end) {
      desk.sys.log(`Crew ${version} with the changes: ${end.refused}`)

      return 'tests'
    }

    const done = await code.release(candidate, { removed: end.removed })

    if ('refused' in done) desk.sys.log(`Crew ${version} with the changes: ${done.refused}`)

    return undefined
  }

  // -----------------------------------------------------------------------------------------------------------------
  // The proof
  // -----------------------------------------------------------------------------------------------------------------

  async function ended(stop: string | undefined): Promise<void> {
    const trying = state.trying

    // Not when this load is on its way out: a version that was given up looks on until the engine has loaded the other
    // one, and a look of it that ends late does not make it one that starts here.
    if (stop === undefined && !noted && mine !== undefined && stage !== 'new' && stage !== 'leaving') noted = await live.note(mine, 'ran')

    if (stage !== 'proving' || trying === undefined) return

    looks += 1

    try {
      // An office that stood still for this very reason before the switch does so because of the machine, not of the change.
      if (stop === undefined || stop === trying.halted) {
        for (const line of trying.say) desk.say(line)

        await settle({})
        open(true)
        desk.kick()

        return
      }

      misses += 1

      if (misses >= MISSES) await giveUp(trying, stop)
    } catch (error) {
      desk.sys.log(`the version before could not be switched on: ${reasonOf(error)}`)
    }
  }

  async function giveUp(trying: NonNullable<LiveState['trying']>, reason: string): Promise<void> {
    misses = 0

    if (await desk.elsewhere()) return

    const to = await takeOff(live, trying, reason, await desk.sys.now())
    const line = failedLine({ note: notesOf(trying), reason })

    if (to !== undefined) return void leave(to, line)

    desk.say(`${line} · ${wayOut(desk.script())}`)
    open()
  }

  /**
   * A version whose looks never come back (one step waits for another that waits for it) misses none: it is given up
   * when a minute of this computer's running time brought no look at all. Counted in short waits: a computer that slept
   * meanwhile adds only one of them.
   */
  async function watch(): Promise<void> {
    for (let n = 0; n < WATCHES; n++) await desk.sys.sleep(WATCH_MS)

    const { trying } = await live.state()

    if (looks > 0 || desk.over() || trying === undefined || trying.to !== mine || (await live.on()) !== mine) return

    await giveUp(trying, 'the office does not answer')
  }

  // -----------------------------------------------------------------------------------------------------------------
  // Every look
  // -----------------------------------------------------------------------------------------------------------------

  function idOf(commit: string | undefined): string | undefined {
    return commit === undefined ? undefined : shortId(commit)
  }

  /** The version he sees at work: this load's, or the delivered one where the session was not loaded from the live folder. */
  async function runs(): Promise<string | undefined> {
    return deps.fromLive ? mine : idOf(await code.upstream())
  }

  /** The session can take a change without a restart: it was loaded from the live folder and runs what that names. */
  function able(on: string | undefined): boolean {
    return deps.fromLive && mine !== undefined && on === mine
  }

  function nothingWaits(): Look {
    next = undefined
    hold = undefined
    soonAt = undefined
    urgent = undefined

    return GOES_ON
  }

  /** The office's facts with what only the store knows: a member at work has released already what is to be switched on. */
  function wayOf(facts: Facts): Way {
    const team = desk.team()
    const released = (work: string): boolean => team !== undefined && next?.step.added.some(one => one.wish === wishOf(team, work)) === true

    return { ...facts, runs: facts.runs.map(run => ({ seat: run.seat, ...(run.works.some(released) ? { released: true } : {}) })) }
  }

  async function look(facts: Facts, save: () => Promise<void>): Promise<Look> {
    isPutOff = false
    if (stage === 'new') await begin()
    if (stage === 'proving' || stage === 'leaving') return STILL
    if (stage !== 'open') return GOES_ON

    const commit = await code.live()

    if (commit === undefined && !deps.fromLive) return nothingWaits()

    const on = await live.on()

    if (deps.fromLive) {
      // The rescue script took the last step: the delivered Crew runs when the crew is opened again.
      if (mine === undefined || on === undefined) return nothingWaits()
      // Somebody else switched (the rescue script, the terminal that held the office before): the engine is to load that.
      if (on !== mine && on !== asked) return leave(on, readyLine(desk.launcher()))
    }

    const want = idOf(commit)
    const running = await runs()

    wanted = want

    if (commit === undefined || want === undefined || want === state.failed?.id || (want === running && (on === want || on === undefined))) return nothingWaits()

    const now = await desk.sys.now()

    if (missAt !== undefined && now - missAt < RETRY_MS && now >= missAt) return GOES_ON

    if (next === undefined || next.want !== want || next.on !== on) {
      next = undefined

      if (!getting) void getReady(on, commit)

      return due({ ...wayOf(facts), brief: true }, urgent === want) === 'soon' && soon(now) ? STILL : GOES_ON
    }

    if (!able(on)) {
      // No session that is open reads the folder: it is switched at once, for the next start.
      if (want !== on) await point(next, now)

      if (want !== running && saidReady !== want) {
        saidReady = want
        desk.say(readyLine(desk.launcher()))
      }

      return GOES_ON
    }

    const way = wayOf(facts)
    const verdict = due(way, urgent === want)

    if (verdict === 'soon' && soon(now)) return STILL
    if (verdict !== 'soon') soonAt = undefined

    if (verdict === 'switch') {
      const line = readyLine(desk.launcher())

      await save()

      return (await point(next, now)) ? leave(want, line) : GOES_ON
    }

    const held = holding(hold, { ...way, busy: way.busy || verdict === 'soon' }, now)

    hold = held.hold

    return { starts: !held.keep, hands: true }
  }

  /** A look is put off for something that is over in a moment. False once that has taken too long: it is something else then. */
  function soon(now: number): boolean {
    soonAt ??= now
    isPutOff = now - soonAt < SOON_MS

    return isPutOff
  }

  /** Fills the version's folder and asks the store what the switch brings. Beside the look. Never rejects. */
  async function getReady(on: string | undefined, commit: string): Promise<void> {
    getting = true

    try {
      const want = shortId(commit)
      const upstream = await code.upstream()
      const { trying } = await live.state()
      // Switched on for the next start and never proven: what counts as the version before is still the one before that.
      const last = (trying !== undefined && trying.to === on && on !== mine ? trying.from : on) ?? idOf(upstream)
      const why = (await live.put(commit, code.fill)) ?? (upstream === undefined ? undefined : await live.put(upstream, code.fill))

      if (why !== undefined) throw new Error(why)
      // The delivered Crew is at work in this very session.
      if (!deps.fromLive && upstream !== undefined) await live.note(shortId(upstream), 'ran')

      const all = await code.changes()
      const under = all.map(one => shortId(one.commit))
      const between = async (one: string | undefined): Promise<Step> => (one === want ? NOTHING : one === undefined ? undefined : await code.line(one, commit)) ?? { added: all.slice(0, 1), removed: [] }

      // The store moved on meanwhile: the next look asks for what it names now.
      if (under[0] !== want && (await code.live()) !== commit) return
      if (under[0] !== want) throw new Error(UNREAD)

      const step = await between(last)
      const { ran } = await live.tried()
      // The way back leads only over versions that were at work here. One that did not start may lie below the one that
      // repaired it; one that was never on (two releases between two looks) is no way out for a crew that does not start.
      const below = [...all.slice(1).map(one => one.commit), ...(upstream === undefined ? [] : [upstream])].filter(one => ran.includes(shortId(one)))
      const before = below.map(shortId)
      const trial = step.added.length === 0 && ran.includes(want) ? undefined : (all[0]?.note ?? '')

      if (trial !== undefined) {
        const broken = await unloadable(want)

        if (broken !== undefined) throw new Error(broken)
      }

      for (const one of below.slice(0, BACKS)) {
        const lacking = await live.put(one, code.fill)

        if (lacking !== undefined) desk.sys.log(`no way back over ${one}: ${lacking}`)
      }

      // What he took back is no way out of the version that comes instead.
      const from = step.removed.length === 0 ? last : (before[0] ?? last)

      next = { on, want, from, before, step, seen: deps.fromLive && on === mine ? step : await between(await runs()), trial }
      missAt = undefined
    } catch (error) {
      await missed(error)
    } finally {
      getting = false
      desk.changed()
      desk.kick()
    }
  }

  /**
   * Why the engine cannot load a version's code; undefined when it can, or when that could not be asked. The checks of a
   * release ask the same, but an update without changes of his goes through none of them, and this is no place to trust:
   * after `/reload-plugins` on code that does not parse, the session has no Crew at all (measured), and the next start none
   * either. The version that is on stays on instead, and this one counts as one that does not start here.
   */
  async function unloadable(id: string): Promise<string | undefined> {
    const room = live.room(id)
    const end = await desk.sys.exec([...((await desk.claude()) ?? ['claude']), 'plugin', 'validate', room], { timeoutMs: VALIDATE_MS })

    if (end.code !== 1) {
      if (unloads?.id === id) unloads = undefined

      return undefined
    }

    const said = complaints(`${end.stdout}\n${end.stderr}`, room).split('\n')
    const reason = (said.find(line => /^\s/.test(line)) ?? said[0] ?? '').replace(/^\W+/, '').trim() || 'its code does not load'

    unloads = { id, reason }
    await live.note(id, 'failed')

    return reason
  }

  async function missed(error: unknown): Promise<void> {
    const line = `Crew change not ready · ${reasonOf(error)}`

    desk.sys.log(line)
    if (missAt === undefined) desk.say(line, true)

    missAt = await desk.sys.now()
  }

  /**
   * The switch. What comes has to prove itself, and the version before stays the way back. When only something goes and the
   * version left was at work here before, there is nothing to prove, and it must never lead forward again. One that never
   * was (it did not start and was repaired, or was never on) is put on trial like a new one. False when it could not be written.
   */
  async function point(to: Next, at: number): Promise<boolean> {
    const lines = switchedLines(to.step, told)
    const halted = desk.halted()
    const about: LiveState =
      to.trial !== undefined
        ? { trying: { to: to.want, ...(to.from === undefined ? {} : { from: to.from }), at, say: lines, ...(to.step.added.length > 0 ? {} : { note: to.trial }), ...(halted === undefined ? {} : { halted }) } }
        : lines.length > 0
          ? { say: lines }
          : {}

    // The load ends the check of an update that is under way: the next load may begin it at once.
    if (joining) await desk.sys.remove(joiningFile)

    try {
      await live.point(to.want, { before: to.before, state: about })
      state = about

      return true
    } catch (error) {
      await missed(error)

      return false
    }
  }

  /** hooks.json names another version than this load runs. Until the engine has loaded it nothing is started and nothing handed over; `line`: what he reads when it does not come. */
  function leave(to: string, line: string): Look {
    nothingWaits()
    stage = 'leaving'
    asked = to
    desk.changed()
    void push(deps, { sleep: desk.sys.sleep, log: desk.sys.log, over: desk.over, turn: () => desk.turn() || !deps.idle() })
      .then(there => {
        if (there) return

        // The old code goes on: whoever opens the crew again gets the new one.
        saidReady = to
        stage = 'open'
        desk.say(line)
        desk.kick()
      })
      .catch(() => undefined)

    return STILL
  }

  // -----------------------------------------------------------------------------------------------------------------
  // A wish
  // -----------------------------------------------------------------------------------------------------------------

  let readying: Promise<string | undefined> | undefined

  async function make(): Promise<string | undefined> {
    try {
      await opened

      if (await live.rescued()) {
        const why = await takeBack()

        if (why !== undefined) return why
        if (stage === 'shut') stage = 'open'
      }

      const lost = (await isRead()) ? undefined : await repaired()

      if (lost !== undefined) return lost

      const [commit, upstream] = [await code.live(), await code.upstream()]

      if (commit === undefined || upstream === undefined) return UNREAD

      // Changes of his that are in the store already, from another crew, come in by the look: they have to prove themselves here.
      if ((await live.on()) === undefined && commit === upstream) {
        const why = await live.put(commit, code.fill)

        if (why !== undefined) return why

        await live.point(shortId(commit), { before: [], state: {} })
        // It is the delivered Crew, which is at work in this session.
        await live.note(shortId(commit), 'ran')
      }

      desk.kick()

      return undefined
    } catch (error) {
      return reasonOf(error)
    }
  }

  /** Whether a version holds a change, along the line its versions were made in. */
  async function holds(version: string | undefined, change: Change): Promise<boolean> {
    return version !== undefined && (await code.line(change.commit, version))?.removed.length === 0
  }

  /** Why the changes that are not on are not: the newest version did not start here, the crew has to be opened again, or members work. */
  async function off(): Promise<{ failed: string } | Until> {
    const failed = against(idOf(await code.live()))

    if (failed !== undefined) return { failed }

    // On its way in: the engine loads it as soon as no turn runs. A prompt he sent in that moment is a turn, and mail
    // rides it. The same for a version that was loaded and has yet to prove itself.
    if (stage === 'leaving' || stage === 'proving') return { names: [] }

    return able(await live.on()) ? { names: desk.working() } : { launcher: desk.launcher() }
  }

  async function about(work: string): Promise<string | undefined> {
    const team = desk.team()

    if (team === undefined || !isWish(team.works.find(one => one.id === work)?.title)) return undefined

    const all = (await code.live()) === undefined ? [] : await code.changes()

    // Every store holds the delivered version at least: an empty list is one that could not be read, never "no change".
    if (all.length === 0) return unknownLine(work)

    const since = await desk.orderedAt(work)
    const wish = wishOf(team, work)
    // A commit's time has whole seconds. What an earlier order of the same work released is no answer to this one.
    const answers = (one: Change): boolean => one.wish === wish && (since === undefined || one.at >= Math.floor(since / 1000) * 1000)
    const changes = all.filter(answers)
    const [newest] = changes

    if (newest === undefined) {
      const undone = await code.undone()

      return undone === undefined ? unknownLine(work) : outcomeText(work, { changes: undone.filter(answers), at: 'back' })
    }

    return outcomeText(work, { changes, at: deps.fromLive && stage !== 'proving' && (await holds(mine, newest)) ? 'on' : await off() })
  }

  // -----------------------------------------------------------------------------------------------------------------
  // The commands
  // -----------------------------------------------------------------------------------------------------------------

  /**
   * What is on its way out already: the store has taken it back, and this crew still runs it (or its folder still names
   * it). Undefined where the version it would go to does not start here: then it stays on, and what is asked for is
   * the version below that one.
   */
  async function goingBack(commit: string): Promise<Change | undefined> {
    const running = deps.fromLive ? mine : await live.on()

    if (running === undefined || running === shortId(commit) || (await dead()).includes(shortId(commit))) return undefined

    const step = await code.line(running, commit)

    // The last step back ends on the delivered Crew as it is now: an update he had taken back comes with it (`Code.back`).
    return step !== undefined && (step.added.length === 0 || commit === (await code.upstream())) ? step.removed[0] : undefined
  }

  /**
   * The next step back in this crew: what goes, and where to (`Code.last`). `stuck`: that version does not start here,
   * and this crew runs what would go, so there is nothing it could go to. What is not on here can go all the same.
   * `asks`: a version that was never at work here is loaded for a test first; then the way is reckoned anew.
   */
  async function stepBack(asks: boolean): Promise<{ over: string[]; removed: Change[]; to: Change; stuck: boolean } | undefined> {
    const [over, { ran }] = [[...(await dead())], await live.tried()]

    for (;;) {
      const way = await code.last(over)
      const first = way?.removed[0]

      if (way === undefined || first === undefined) return way === undefined ? undefined : { ...way, over, stuck: false }

      const id = shortId(way.to.commit)
      const on = await live.on()
      // Its folder may name what goes already: then the engine is loading that.
      const isOn = (await holds(mine, first)) || (on !== mine && (await holds(on, first)))

      if (!isOn || over.includes(id)) return { ...way, over, stuck: isOn }
      if (!asks || ran.includes(id) || (await live.put(way.to.commit, code.fill)) !== undefined || (await unloadable(id)) === undefined) return { ...way, over, stuck: false }

      over.push(id)
    }
  }

  let taking: Promise<string> | undefined

  async function back(): Promise<string> {
    // The second of two that were typed at once takes nothing more.
    if (taking !== undefined) return (await taking).replace(/^Crew back · removed: /gm, 'already going back · removed: ')

    taking = takeOne()

    try {
      return await taking
    } finally {
      taking = undefined
    }
  }

  async function takeOne(): Promise<string> {
    await opened

    if (stage === 'shut') {
      const why = await takeBack()

      if (why !== undefined) return `Crew back waits · ${why}`

      stage = 'open'

      return 'Crew back'
    }

    const none = await noAnswer('no changes')
    const commit = await code.live()

    if (none !== undefined || commit === undefined) return none ?? UNREAD

    const going = await goingBack(commit)

    if (going !== undefined) {
      urgent = shortId(commit)
      desk.kick()

      return `already going back · removed: ${noteText(going)}`
    }

    const way = await stepBack(true)

    // A delivered version is not passed over, so there may be no version below that starts here: nothing is moved then.
    if (way?.stuck === true) return deadEndLine(way.to)

    const got = await code.back(way?.over ?? (await dead()))

    // Nothing of his is left. It may still be another version than the installed one: an older one a step back led to.
    if (got === 'original') return idOf(commit) === (await runs()) && commit === (await code.upstream()) ? 'Crew back · original version' : 'no changes'
    if ('error' in got) return `not taken back · ${oneLine(got.error, 160)}`

    for (const one of got.removed) told.add(one.commit)

    // A version still on trial has yet to say what it brought: not what has just gone.
    const gone = switchedLines({ added: got.removed, removed: [] })

    if (state.trying !== undefined) state = { ...state, trying: { ...state.trying, say: state.trying.say.filter(line => !gone.includes(line)) } }

    urgent = shortId(got.live)
    missAt = undefined
    desk.kick()

    // Nothing of his is left: the delivered Crew this session runs is what he would find after opening it again.
    const shown = stage === 'leaving' || able(await live.on()) || (!deps.fromLive && got.live === (await code.upstream()))

    return `${got.removed.map(backLine).join('\n')}${shown ? '' : ` · reopen with ${desk.launcher()}`}`
  }

  async function goNow(): Promise<string> {
    if (stage === 'leaving') return 'already going in'

    const none = await noAnswer('no change waits')

    if (none !== undefined) return none

    const commit = await code.live()
    const want = idOf(commit)
    const on = await live.on()

    if (commit === undefined || want === undefined || against(want) !== undefined || want === (await runs())) return 'no change waits'

    const step = next?.want === want ? next.seen : ((await code.line((await runs()) ?? commit, commit)) ?? NOTHING)

    if (!able(on)) return waitLine(step, { launcher: desk.launcher() }).text

    urgent = want
    missAt = undefined
    desk.kick()

    return `change · ${stepText(step)} · now`
  }

  async function changes(zone: (at: number) => number): Promise<string> {
    const none = await noAnswer('no changes')
    const [commit, upstream] = [await code.live(), await code.upstream()]

    if (none !== undefined || commit === undefined || upstream === undefined) return none ?? UNREAD

    const [his, at] = [await code.line(upstream, commit), await code.stands()]

    // The two branches are files of their own; git may give no answer beside them.
    if (his === undefined || at === undefined) return unread(UNREAD)

    const running = await runs()
    const waiting = running === undefined ? [] : ((await code.line(running, commit))?.added ?? [])
    // An update that is in his changes by now waits no longer, and the reason is that of the version that was tried.
    const update = at.waits === undefined ? '' : updateLine(at.waits.version, at.waits.back ? 'back' : updateWaits?.version === at.waits.version ? updateWaits.why : undefined)

    return changesText({ changes: his.added, off: new Set(waiting.map(one => one.commit)), why: whyOff(await off()), delivered: at.on, notes: [update, notTaken].filter(note => note !== ''), zone })
  }

  async function facts(sub: string): Promise<string[]> {
    try {
      const commit = await code.live()

      if (commit === undefined || (sub !== 'back' && sub !== 'now')) return []

      const can = able(await live.on())

      // Where the crew has to be opened again, `/crew now` puts nothing on.
      if (sub === 'now') return next === undefined || !can ? [] : commandFacts(next.seen, desk.working())

      const going = await goingBack(commit)
      const way = going === undefined ? await stepBack(false) : { removed: [going], stuck: false }

      if (way === undefined || way.stuck) return []

      const [first] = way.removed

      return commandFacts({ added: [], removed: way.removed }, can && first !== undefined && (await holds(mine, first)) ? desk.working() : [])
    } catch {
      return []
    }
  }

  function waits(): boolean {
    return stage === 'open' && next !== undefined && able(next.on)
  }

  if (deps.fromLive) void watch().catch(() => undefined)

  return {
    fromLive: deps.fromLive,
    ready: () => {
      readying ??= make().finally(() => (readying = undefined))

      return readying
    },
    about,
    told: () => {
      const reason = against(wanted)

      return reason === undefined ? [] : [toldLine(reason)]
    },
    look,
    ended,
    waits,
    putOff: () => isPutOff,
    clear: facts => waits() && next !== undefined && due({ ...wayOf(facts), brief: false }, urgent === next.want) === 'switch',
    view: names => {
      if (next === undefined || stage !== 'open' || next.seen.added.length + next.seen.removed.length === 0) return undefined

      return able(next.on) ? { ...waitLine(next.seen, { names }), now: names.length > 0 } : { ...waitLine(next.seen, { launcher: desk.launcher() }), now: false }
    },
    back: () => back().catch(error => `not taken back · ${reasonOf(error)}`),
    now: goNow,
    changes,
    facts,
  }
}
