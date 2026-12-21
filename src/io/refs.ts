// How far a seat is behind, below the office: the two commits of a seat read from the files of its git folder (no
// process), the questions to git where no file says it, the count, and the file `.crew/sync.json`. The words are
// src/core/refs.ts and src/core/sync.ts.
//
// The rule for the cost is the one of the branch (`headsOf` in src/io/git.ts): a look starts no process. A look reads
// a few small files of the seat's git folder and lists the repository's git folder once. Git is asked only where the
// files cannot say it (a ref that is packed, a repository in the reftable format), once for each state of the file
// that tells such a ref has moved, and a number is counted once for each pair of commits.
//
// not run: never on a real system through Crew, and nothing on Windows. What the files hold and what git answers
// were recorded by hand from git 2.50.1 on macOS. Not watched: a ref's file read at the moment git replaces it (such
// a look knows nothing of that ref, and the next one reads it again), and a disk whose file times are coarser than a
// second (see `refsOf`).

import { join, key } from '../core/paths'
import { commitOf, commonOf, headOf, isCommit, refFile, refName, refText, sameSource, TABLES_CHARS } from '../core/refs'
import type { RefSource } from '../core/refs'
import { parseSync, syncText } from '../core/sync'
import type { SyncFile, SyncSeat } from '../core/sync'
import { clean } from '../core/text'
import type { Sys } from '../core/types'

const GIT = 'git'
/** What a question to git of this file may take. */
const ASK_MS = 5000
/** After a question that failed or did not end, the same seat is not asked about again within this time. */
const MISS_MS = 60_000
/** A seat whose commit moves again and again (a rebase) is counted at most once in this time. */
const COUNT_GAP_MS = 10_000
/** No question here may fetch what a clone without trees lacks. */
const NO_LAZY = { GIT_NO_LAZY_FETCH: '1' }

/**
 * One of the two commits of a seat. `ref`: the ref's full name ('' where the folder stands on no branch, or where a
 * repository in the reftable format has not been asked yet). `commit`: its full name, or '' when it is not known
 * without git, or the ref is not there. `source`: what it was read from (`RefSource`).
 */
export type Side = { ref: string; commit: string; source: RefSource }

/**
 * What one look at a seat reads.
 * - `folder`: the commit the seat's folder stands on. `target`: the commit of the ref it is compared with (absent
 *   when the look named none).
 * - `branch`: only in the reftable format, where `HEAD` does not name it: the branch as git answered it (`''` on no
 *   branch), absent until git was asked.
 * - `common`: the repository's own git folder. `shallow`: the file `shallow` lies there (a count can be too large).
 * - `hisFetchAt`: the time of the file `FETCH_HEAD` there, when it is not empty: the owner's own last `git fetch` or
 *   `git pull` that got an answer (one that failed leaves the file empty; the office's own fetch never writes it).
 * - `due`: git has something to say that the files do not, and would be asked now (`ask`).
 */
export type Seen = { folder: Side; target?: Side; branch?: string; common: string; shallow: boolean; hisFetchAt?: number; due: boolean }

/** A seat to look at: its folder (git is asked there), its working tree's git folder (`Heads.dir`), and the full name of the ref it is compared with. */
export type Look = { folder: string; dir: string; target?: string }

/**
 * The two commits of each seat (rule: a look starts no process), for a caller that looks every few seconds.
 *
 * `peek` reads, for one seat: the tree's `HEAD` and `commondir`, a listing of the repository's git folder, and the
 * ref's own file for each of the two commits. It never starts a process and never rejects; undefined when the tree's
 * `HEAD` says nothing that can be used. Where a ref has no file of its own it is packed, and where the repository is
 * in the reftable format there are no such files: `peek` then answers what git said for that state before, or '' and
 * `due`.
 *
 * `ask` is the one question to git (`rev-parse`, 5 s at most): it reads the state, asks, reads the state again, and
 * keeps the answer only when the state was the same before and after. It may be started from the cycle and must not
 * be awaited there. Never two for one seat at a time; after one that failed or did not end, not again within a
 * minute.
 *
 * What is kept in memory, and when it is in doubt:
 * - Git's answer for a packed ref, by the size and time of `packed-refs`; for a reftable repository, by the text of
 *   `tables.list`. An answer is thrown away at the first look that finds another state: the ref got a file of its
 *   own, `packed-refs` changed, the tree stands on another branch, the tree's git folder is another one, a file
 *   could not be read. So a remembered answer is never shown for a state it was not asked in. One hole is known: on a
 *   disk whose file times are whole seconds, refs that are packed, moved and packed again within one second, with no
 *   look in between, leave `packed-refs` with the size and time it had, and the old answer is shown until it changes
 *   again.
 * - Nothing else: the files are read at every look.
 *
 * `only`: the folders the caller looks at from now on (its team's). What was kept of any other folder is forgotten.
 */
export type Refs = {
  peek: (look: Look, now: number) => Promise<Seen | undefined>
  ask: (look: Look, now: number) => Promise<void>
  only: (folders: string[]) => void
}

type Memory = {
  /** Git's answers by state (`stamp`): a commit's full name, a branch's ref in the reftable format, or '' for "not there". */
  answers: Map<string, string>
  asking: boolean
  missedAt?: number
}

/** What `read` found, with what `ask` needs beside it. */
type Reading = { seen: Seen; stamps: { folder?: string; target?: string; branch?: string }; tables: boolean; open: boolean; held: boolean }

export function refsOf(sys: Sys): Refs {
  const known = new Map<string, Memory>()
  let named: Set<string> | undefined

  const read = (path: string): Promise<string | undefined> => sys.read(path).catch(() => undefined)

  async function reading(look: Look, now: number): Promise<Reading | undefined> {
    const memory = known.get(key(look.folder))
    const head = headOf(await read(join(look.dir, 'HEAD')))
    const target = look.target === undefined ? undefined : refName(look.target)

    // A target that is no ref's name is a caller's mistake or a stranger's text: nothing is read for it.
    if (head === undefined || (look.target !== undefined && target === undefined)) {
      memory?.answers.clear()

      return undefined
    }

    const common = commonOf(look.dir, await read(join(look.dir, 'commondir')))
    const entries = await sys.list(common).catch(() => [])
    const file = (name: string): { size: number; mtimeMs: number } | undefined => entries.find(entry => entry.name === name && entry.kind === 'file')
    const fetchHead = file('FETCH_HEAD')
    const packed = file('packed-refs')
    const stamps: Reading['stamps'] = {}
    const answered = (stamp: string): string => memory?.answers.get(stamp) ?? ''
    let tables = false
    let folder: Side
    let aim: Side | undefined
    let branch: string | undefined

    // One ref of a repository that keeps a file for each: its own file, else a line of `packed-refs`.
    async function side(ref: string, which: 'folder' | 'target'): Promise<Side> {
      const text = await read(refFile(common, ref))

      if (text !== undefined) return { ref, commit: commitOf(text) ?? '', source: { from: 'file', ref, text: refText(text) } }
      if (packed === undefined) return { ref, commit: '', source: { from: 'file', ref, text: '' } }

      const stamp = `packed\n${common}\n${ref}\n${packed.size}\n${packed.mtimeMs}`

      stamps[which] = stamp

      return { ref, commit: answered(stamp), source: { from: 'packed', ref, size: packed.size, mtimeMs: packed.mtimeMs } }
    }

    if ('tables' in head) {
      const list = await read(join(common, 'reftable', 'tables.list'))
      const own = key(common) === key(look.dir) ? '' : await read(join(look.dir, 'reftable', 'tables.list'))

      if (list === undefined || own === undefined || list.length + own.length >= TABLES_CHARS) {
        memory?.answers.clear()

        return undefined
      }

      const source: RefSource = { from: 'tables', text: own === '' ? list : `${list}\n${own}` }
      const state = `tables\n${common}\n${look.dir}\n${source.text}`

      tables = true
      stamps.folder = `${state}\nHEAD`
      stamps.branch = `${state}\nbranch`
      folder = { ref: answered(stamps.branch), commit: answered(stamps.folder), source }

      if (memory?.answers.has(stamps.branch) === true) branch = folder.ref.replace(/^refs\/heads\//, '')

      if (target !== undefined) {
        stamps.target = `${state}\n${target}`
        aim = { ref: target, commit: answered(stamps.target), source }
      }
    } else {
      folder = 'commit' in head ? { ref: '', commit: head.commit, source: { from: 'head', text: head.commit } } : await side(head.ref, 'folder')
      aim = target === undefined ? undefined : await side(target, 'target')
    }

    // What git said for any other state than this one is forgotten here.
    const live = new Set(Object.values(stamps))

    for (const stamp of [...(memory?.answers.keys() ?? [])]) if (!live.has(stamp)) memory?.answers.delete(stamp)

    const open = [...live].some(stamp => memory?.answers.has(stamp) !== true)
    // A clock that was set back does not hold the question off for good.
    const held = memory?.missedAt !== undefined && now - memory.missedAt < MISS_MS && now >= memory.missedAt
    const seen: Seen = { folder, ...(aim === undefined ? {} : { target: aim }), ...(branch === undefined ? {} : { branch }), common, shallow: file('shallow') !== undefined, ...(fetchHead !== undefined && fetchHead.size > 0 && fetchHead.mtimeMs > 0 ? { hisFetchAt: fetchHead.mtimeMs } : {}), due: open && memory?.asking !== true && !held }

    return { seen, stamps, tables, open, held }
  }

  async function peek(look: Look, now: number): Promise<Seen | undefined> {
    return (await reading(look, now).catch(() => undefined))?.seen
  }

  // The refs to ask git about for a reading, in the order of the command's words, each with the state it answers.
  function questions(memory: Memory, got: Reading): { word: string; stamp: string }[] {
    const out: { word: string; stamp: string }[] = []
    const { stamps, seen } = got
    // A ref git called "not there" for this state is not asked about again: git stops at the first such word.
    const wanted = (stamp: string | undefined): stamp is string => stamp !== undefined && memory.answers.get(stamp) !== ''

    if (got.tables) {
      if (wanted(stamps.folder)) out.push({ word: 'HEAD', stamp: stamps.folder })
      if (wanted(stamps.target) && seen.target !== undefined && !memory.answers.has(stamps.target)) out.push({ word: seen.target.ref, stamp: stamps.target })
    } else {
      if (wanted(stamps.folder) && !memory.answers.has(stamps.folder)) out.push({ word: seen.folder.ref, stamp: stamps.folder })
      if (wanted(stamps.target) && seen.target !== undefined && !memory.answers.has(stamps.target)) out.push({ word: seen.target.ref, stamp: stamps.target })
    }

    return out
  }

  async function ask(look: Look, now: number): Promise<void> {
    const id = key(look.folder)

    // A folder that left the team: nothing is asked, and nothing is kept of it.
    if (named !== undefined && !named.has(id)) return

    const memory = known.get(id) ?? { answers: new Map<string, string>(), asking: false }

    known.set(id, memory)

    if (memory.asking) return

    // Noted before anything is awaited: a second look that comes meanwhile does not ask too.
    memory.asking = true

    try {
      const before = await reading(look, now).catch(() => undefined)

      if (before === undefined || !before.open || before.held) return

      const asked = questions(memory, before)
      const symbolic = before.tables && before.stamps.branch !== undefined && asked.some(one => one.word === 'HEAD')

      if (asked.length === 0) return

      const out = await sys.exec([GIT, '-C', look.folder, 'rev-parse', ...asked.map(one => one.word), ...(symbolic ? ['--symbolic-full-name', 'HEAD'] : [])], { timeoutMs: ASK_MS, env: NO_LAZY }).catch(() => undefined)
      const lines = (out?.stdout ?? '').split(/\r?\n/).filter(line => line !== '')
      // Recorded: git prints a commit for each word it knows, in their order; at the first it does not know it prints
      // the word itself, says `fatal: ambiguous argument` and ends with 128, the words behind it unanswered.
      const stopped = out !== undefined && out.code === 128 && lines.length >= 1 && lines.length <= asked.length && lines.slice(0, -1).every(isCommit) && lines[lines.length - 1] === asked[lines.length - 1]?.word
      const whole = out !== undefined && out.code === 0 && lines.length === asked.length + (symbolic ? 1 : 0) && lines.slice(0, asked.length).every(isCommit)

      if (!whole && !stopped) {
        memory.missedAt = now

        return
      }

      const after = await reading(look, now).catch(() => undefined)
      const same = after !== undefined && asked.every(one => Object.values(after.stamps).includes(one.stamp))

      // The state moved while git answered: the answer may be of either state, and is of no use.
      if (!same || (named !== undefined && !named.has(id))) return

      delete memory.missedAt

      asked.forEach((one, at) => {
        const line = lines[at]

        if (line !== undefined && isCommit(line)) memory.answers.set(one.stamp, line)
        else if (stopped && at === lines.length - 1) memory.answers.set(one.stamp, '')
      })

      if (whole && symbolic && before.stamps.branch !== undefined) {
        const name = lines[asked.length] ?? ''

        // On no branch git answers `HEAD`.
        memory.answers.set(before.stamps.branch, name.startsWith('refs/heads/') && refName(name) !== undefined ? name : '')
      }

      // An unborn `HEAD` in the reftable format has no branch git would name this way either.
      if (stopped && before.tables && asked[lines.length - 1]?.word === 'HEAD' && before.stamps.branch !== undefined) memory.answers.set(before.stamps.branch, '')
    } finally {
      memory.asking = false
    }
  }

  function only(folders: string[]): void {
    named = new Set(folders.map(key))

    for (const folder of [...known.keys()]) if (!named.has(folder)) known.delete(folder)
  }

  return { peek, ask, only }
}

/**
 * Whether a number that was written down for a seat (`.crew/sync.json`) still holds for what a look reads now: the
 * look was at the same target, and each of the two commits is read from the same thing in the same state (the same
 * ref's file with the same text; `packed-refs` with the same size and time; the same text of `tables.list`). For a
 * session that only looks: it needs the look's `peek` and nothing else, so no process, also where the refs are packed.
 */
export function holds(stored: SyncSeat | undefined, seen: Seen | undefined): boolean {
  return stored?.behind !== undefined && reads(stored, seen)
}

/** Whether a look reads the two commits that were written down for a seat: the same target, each commit from the same thing in the same state (`holds` says what that means), whether a number stands beside them or not. */
export function reads(stored: SyncSeat | undefined, seen: Seen | undefined): boolean {
  if (stored?.from === undefined || stored.target === undefined || seen?.target === undefined) return false

  return seen.target.ref === stored.target.ref && sameSource(stored.from.folder, seen.folder.source) && sameSource(stored.from.target, seen.target.source)
}

/**
 * How many commits `to` has that `from` has not, git's own count, merge commits included: `git rev-list --count
 * <from>..<to> --` in the owner's repository, 5 s at most, and with no fetch of what a clone without trees lacks.
 * Both are commits' full names. Undefined when git gave no number (a commit it does not know, a time limit, no git).
 * One process. Never rejects.
 */
export async function countBehind(sys: Sys, source: string, from: string, to: string): Promise<number | undefined> {
  if (!isCommit(from) || !isCommit(to)) return undefined

  const out = await sys.exec([GIT, '-C', source, 'rev-list', '--count', `${from}..${to}`, '--'], { timeoutMs: ASK_MS, env: NO_LAZY }).catch(() => undefined)
  const text = out?.code === 0 ? out.stdout.trim() : ''

  return /^\d{1,9}$/.test(text) ? Number(text) : undefined
}

/**
 * The number of each seat, kept by the pair of commits it was counted for, with the limits a count runs under:
 * - a number is worked out once for a pair, and again only when the pair is another one;
 * - never two counts for one seat at a time;
 * - after a count that failed or did not end, none for that seat within a minute;
 * - while a seat's commit moves again and again (a rebase), at most one count in 10 seconds. A caller that names the
 *   seat's pair at every look gets the last move counted as soon as the 10 seconds allow.
 *
 * `get`: the number kept for this seat and pair; undefined when there is none. No process.
 * `due`: a count for this seat and pair would start now.
 * `count`: counts when it is due (one process, `countBehind`) and answers what is then kept for the pair. It may be
 * started from the cycle and must not be awaited there.
 * `put`: takes a number that was counted before (the one `.crew/sync.json` holds for this very pair), so that an
 * office that starts does not count again what is written down.
 * `only`: the seats the caller has from now on; what was kept of any other is forgotten.
 *
 * Kept in memory only, one pair and number for each seat. A pair of full commit names never comes to mean another
 * count, so nothing here is ever in doubt; in a shallow clone the number itself can be too large (`Seen.shallow`).
 */
export type Counts = {
  get: (seat: string, from: string, to: string) => number | undefined
  due: (seat: string, from: string, to: string, now: number) => boolean
  count: (seat: string, source: string, from: string, to: string, now: number) => Promise<number | undefined>
  put: (seat: string, from: string, to: string, behind: number) => void
  only: (seats: string[]) => void
}

export function countsOf(sys: Sys): Counts {
  const known = new Map<string, { pair?: string; behind?: number; busy: boolean; missedAt?: number; countedAt?: number }>()
  let named: Set<string> | undefined

  const pairOf = (from: string, to: string): string => `${from}..${to}`
  // A clock that was set back does not hold a count off for good.
  const within = (at: number | undefined, now: number, ms: number): boolean => at !== undefined && now >= at && now - at < ms

  function get(seat: string, from: string, to: string): number | undefined {
    const entry = known.get(seat)

    return entry?.pair === pairOf(from, to) ? entry.behind : undefined
  }

  function due(seat: string, from: string, to: string, now: number): boolean {
    const entry = known.get(seat)

    if (!isCommit(from) || !isCommit(to) || (named !== undefined && !named.has(seat))) return false
    if (entry === undefined) return true
    if (entry.busy || get(seat, from, to) !== undefined) return false

    return !within(entry.missedAt, now, MISS_MS) && !within(entry.countedAt, now, COUNT_GAP_MS)
  }

  async function count(seat: string, source: string, from: string, to: string, now: number): Promise<number | undefined> {
    if (!due(seat, from, to, now)) return get(seat, from, to)

    const entry = known.get(seat) ?? { busy: false }

    // Noted before git answers: a second look that comes meanwhile does not count too.
    entry.busy = true
    entry.countedAt = now
    known.set(seat, entry)

    const behind = await countBehind(sys, source, from, to).catch(() => undefined)

    entry.busy = false

    // A seat that left the team while git counted: nothing is kept of it.
    if (named !== undefined && !named.has(seat)) return undefined

    if (behind === undefined) {
      entry.missedAt = now

      return undefined
    }

    delete entry.missedAt
    entry.pair = pairOf(from, to)
    entry.behind = behind

    return behind
  }

  function put(seat: string, from: string, to: string, behind: number): void {
    if (!isCommit(from) || !isCommit(to) || !Number.isInteger(behind) || behind < 0 || (named !== undefined && !named.has(seat))) return

    const entry = known.get(seat) ?? { busy: false }

    // A count that is under way is for a newer pair than anything that was written down.
    if (entry.busy) return

    entry.pair = pairOf(from, to)
    entry.behind = behind
    known.set(seat, entry)
  }

  function only(seats: string[]): void {
    named = new Set(seats)

    for (const seat of [...known.keys()]) if (!named.has(seat)) known.delete(seat)
  }

  return { get, due, count, put, only }
}

/** Where the office keeps what it knows about fetching and the numbers: `<office>/.crew/sync.json`. */
export function syncPath(office: string): string {
  return join(office, '.crew', 'sync.json')
}

/** How often a file that cannot be read as JSON is read again, and how long apart: it may be caught half-written. */
const SYNC_RETRIES = 3
const SYNC_RETRY_MS = 50

/**
 * Reads `.crew/sync.json`. `none`: no file is there (fetching is on, nothing is known). `broken`: a file is there
 * and is no JSON object; nothing is known, the switch included, and `file` is the empty one. `retry`: read it again
 * up to three times, 50 ms apart, before calling it broken (the office, where it starts); without it one read, which
 * is what a session that looks every few seconds wants.
 *
 * No process. Never rejects.
 */
export async function readSync(sys: Sys, office: string, retry = false): Promise<{ state: 'read' | 'none' | 'broken'; file: SyncFile }> {
  const path = syncPath(office)

  for (let attempt = 0; ; attempt++) {
    const text = await sys.read(path).catch(() => undefined)

    if (text === undefined && (await sys.real(path).catch(() => undefined)) === undefined) return { state: 'none', file: { v: 1, fetch: true, bases: [], seats: {} } }

    const file = parseSync(text)

    if (file !== undefined) return { state: 'read', file }
    if (!retry || attempt >= SYNC_RETRIES) return { state: 'broken', file: { v: 1, fetch: true, bases: [], seats: {} } }

    await sys.sleep(SYNC_RETRY_MS)
  }
}

/**
 * Writes `.crew/sync.json` whole, and only when its text would change: the file on the disk is read first and
 * compared. True when it was written. Only the office that holds the folder calls this. Rejects when the disk
 * refuses the write, as every write of the office does.
 */
export async function writeSync(sys: Sys, office: string, file: SyncFile): Promise<boolean> {
  const path = syncPath(office)
  const text = syncText(file)

  if ((await sys.read(path).catch(() => undefined)) === clean(text)) return false

  await sys.write(path, text)

  return true
}
