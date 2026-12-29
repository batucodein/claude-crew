// The store of Crew's own code, run: taking in the Crew that was delivered, the owner's changes on top of it, the
// clone a change is written in, and the way back. Every call is one `git` command through `Sys.exec`: no shell, an
// argument per word, none of the owner's settings (`gitEnv`). What the words mean, and the texts, is src/core/change.ts.
//
// Two rules hold it together. A branch of the store moves only by one transaction of `git update-ref` that names what
// the branch held before: of two sessions that do the same at one moment one loses, reads again and finds the other's
// work done. And every step can be repeated: a session that ended in the middle leaves objects nobody names, a lock
// file or an index of its own, and the next one goes on from what the branches say.
//
// A clone is a folder a model writes in, its git folder included. So its settings are put back before git runs there
// (`settle`), a git folder with a link in it is not used (`gitFolder`), git does not enter a repository inside it
// (`readied`), and what a version holds is asked in the store. That keeps what lies there from running as the office, or
// from being written somewhere else, before the checks and without the line the owner reads. It is no sandbox: a
// program a model started could change a file between two commands, or hide a link in a folder nobody may list; it runs as
// the user already, and so does a version that was released.
//
// Nothing here may be awaited inside the office's cycle or under its mutex, `live` and `upstream` excepted: they read
// one small file and start no process.
//
// not run: nothing of this was ever run on Windows. Not watched there: git's `--git-dir=C:\…` with backslashes,
// `GIT_INDEX_FILE` with a drive letter, a variable that is set to the empty text (Windows may count it as unset, which
// is meant), a file another process holds open while git writes it, and paths longer than 260 characters
// (`core.longpaths` is on for the store and the clones). It was run with git 2.50.1 on macOS.

import {
  ATTRIBUTES,
  FIXED_PATHS,
  GLOBAL_CONFIG,
  JOINED_FORMAT,
  LIVE,
  LOG_FORMAT,
  OWN_CONFIG,
  SAFETY_CALLS,
  SAFETY_FILES,
  SAVED_NOTE,
  TRIED,
  UNDONE,
  UPSTREAM,
  attrPaths,
  changeMessage,
  changeOf,
  cloneConfig,
  conflictText,
  conflictsNamed,
  deliveredBy,
  deliveredWords,
  exported,
  fixedText,
  gitEnv,
  initConfig,
  isCommit,
  isCommitStart,
  isCrewId,
  isDelivered,
  isDeliveredTop,
  isLower,
  isOwnConfig,
  joinedFiles,
  leftLabel,
  leftParts,
  leftText,
  marksIn,
  noHooks,
  noteError,
  ownConfig,
  parseLog,
  parsePlugins,
  parseTree,
  readSource,
  sourceText,
  storeConfig,
  undoneText,
  updateNote,
  versionOf,
  wishLine,
} from '../core/change'
import type { Candidate, Change, LogRow, PluginRow, Prepared, Source } from '../core/change'
import { gitError } from '../core/copies'
import { isLiveFolder, shortId, slotOf } from '../core/live'
import { basename, dirname, isUnder, join, key } from '../core/paths'
import { uuid } from '../core/text'
import type { ExecEnd, Sys } from '../core/types'
import { isWindowsHome } from './claude'

/** What a question to git may take, and a step that writes a whole version: the engine's longest. A virus scanner reads every file of it. */
const ASK_MS = 60_000
const WRITE_MS = 600_000
/** What `claude plugin list` may take. */
const LIST_MS = 60_000
/** A lock file git left behind is taken away when it is this old: no step here holds one for longer than its own few files. */
const LOCK_MS = 120_000
/** An index of one step, and a commit the checks were reading, that nobody took away. */
const INDEX_MS = 3_600_000
const TRIED_MS = 86_400_000
/** How often a step that lost against another session reads again before it gives up. */
const TURNS = 6

const NO_GIT = 'git was not found: install Git for Windows or put it on PATH'
const NOT_READY = 'the store of Crew\u2019s code is not there yet: start Crew once in its own terminal'
const ORIGIN_LIVE = 'refs/remotes/origin/live'
const ORIGIN_UPSTREAM = 'refs/remotes/origin/upstream'
const WORK = 'refs/heads/work'
const LEFT = 'refs/heads/left/'
/** Takes a commit's files into the clone. Also when a model gave the branch to a second working tree: git would refuse for as long as that one is there. */
const CHECKOUT = ['checkout', '-q', '--no-track', '--ignore-other-worktrees']
/**
 * Kept, and named to nobody: a `left/` branch that `work` took over, and what lay in a clone when a session ended
 * while the files were changed from one wish to the next (a mixture of the two).
 */
const PAST = 'refs/past/'
/** In the place of a wish's name while the clone goes from one wish to the next: what it held is put away already. */
const MOVING = '-'

/** A repository, and the folder its command reads or writes files in. `linked`: its git folder is only a file that names another one. */
type Place = { dir: string; work: string; index?: string; linked?: true }
type RunOpts = { stdin?: string; timeoutMs?: number; env?: Record<string, string> }
/** A step that did not work. `again`: another session was at it, so the same step may work now. `silent`: git gave no answer at all (not found, stopped at its time), which says nothing about the repository. */
type Failure = { error: string; again?: true; silent?: true }

function failed<T extends object>(value: T): value is Extract<T, { error: string }> {
  return 'error' in value
}

/** What `prepare` works from. `root`: the folder this session loaded Crew from. `live`: the office's live folder. `claude`: the program, as an argv prefix. */
export type PrepareInput = { root: string; live: string; claude: string[] }

export type Code = {
  /** `<home>/.crew`. */
  home: string
  /** The full commit id the branch `live` names. Reads its file, starts no process. Undefined: there is no store yet, or the file could not be read at this moment; that never means "no changes". */
  live: () => Promise<string | undefined>
  /** The same for the branch `upstream`, the Crew that was delivered. */
  upstream: () => Promise<string | undefined>
  /**
   * Makes or repairs the store and takes in the delivered Crew when it is a new one. Answers what the store holds
   * then. An `error` is one line: no git, no Crew where it should be, a store that cannot be written. With a store
   * that is there, a delivery that cannot be read is no error: the answer is what the store has, and why (`missed`).
   */
  prepare: (from: PrepareInput) => Promise<Prepared | { error: string }>
  /** Writes the files of a version into `folder`, which it makes; files of the same name are written over, others stay. Undefined when every file is there, else the reason. */
  fill: (commit: string, folder: string) => Promise<string | undefined>
  /** What one commit of the store says; undefined when the store does not hold it. */
  change: (commit: string) => Promise<Change | undefined>
  /** A version as the checks name one: its commit, and the id of its files. Undefined when the store does not hold it. */
  version: (commit: string) => Promise<{ commit: string; tree: string } | undefined>
  /** The versions from `live` down to the first one, newest first, along first parents. Empty when there is no store. */
  changes: () => Promise<Change[]>
  /**
   * Takes the last change off `live`, and with it those right below it whose id is in `over` (versions the way back must
   * not lead to); newest first in `removed`. Where nothing of his is left then, `live` is the delivered version as it is
   * now: an update he had taken back out of his changes is in again, since it is the Crew he has installed. Where that
   * one is in `over`, `live` is the delivered version his change was made on. `original`: nothing of his is on `live`,
   * and nothing was moved. Each call takes one more; of two calls at the same moment the second one answers what the
   * first one took.
   */
  back: (over?: readonly string[]) => Promise<{ removed: Change[]; live: string } | 'original' | { error: string }>
  /** What `back` would take now, and the version it would lead to (`live` itself where nothing of his is on it). Nothing is moved. Undefined where the store cannot be read. */
  last: (over?: readonly string[]) => Promise<{ removed: Change[]; to: Change } | undefined>
  /** What was taken back, newest first. Empty when nothing was; undefined when that cannot be read. */
  undone: () => Promise<Change[] | undefined>
  /**
   * The delivered version `live` stands on, by itself or joined into his changes; `waits`: the one delivered last, where
   * `live` does not hold it, `back` when he took it back. Undefined when the store cannot be read.
   */
  stands: () => Promise<{ on: Change; waits?: { version: string; back: boolean } } | undefined>
  /** Takes every version off `live` that came after the one with this id (its first 7 to 40 hex digits), newest first in `removed`. `there`: `live` is that version. `elsewhere`: it is none of those below `live`, and nothing is moved. */
  backTo: (id: string) => Promise<{ removed: Change[]; live: string } | 'there' | 'elsewhere' | { error: string }>
  /** Takes everything off `live` that the delivered version does not have, newest first in `removed`: `live` is that version then, also where an update of it had been joined with the changes and lies beside them. */
  backToDelivered: () => Promise<{ removed: Change[]; live: string } | 'there' | { error: string }>
  /**
   * What the way from one version to another brings and takes away, newest first, along first parents: `added` is what
   * `to` holds and `from` does not, `removed` the other way round; both can hold something at once. Each version by its
   * first 7 to 40 hex digits. Undefined when the store does not know one of them.
   */
  line: (from: string, to: string) => Promise<{ added: Change[]; removed: Change[] } | undefined>
  /**
   * Makes the clone the change for `wish` is written in, or gets the one that is there ready for it. With the wish it
   * was last made ready for, no file and no branch of the work is touched. With another one, everything of the earlier
   * wish that was never released (not committed, committed, a merge left half done) is kept on a branch
   * `left/<that wish>-<n>`; then the branch `work` starts from this wish's own newest `left/` branch, which it takes
   * over, else from `live`. `left`: the `left/` branches of other wishes that hold work nobody released, newest first.
   * `types`: a folder with the engine's declarations, copied to `.claude-plugin/types`. Nobody else may be at work in
   * the clone: a lock file there is taken for one a killed session left. `error`: the reason, and no work is lost.
   */
  clone: (folder: string, opts: { wish: string; types?: string }) => Promise<{ left: string[] } | { error: string }>
  /**
   * Commits everything in the clone and answers it as a version that can be checked: `live` is merged into it where
   * it was behind. `same`: its files are those of `live`. `refused` is for the model, with what to do: a bad note,
   * conflicts (left in the folder), a change he took back, files that may not change, a rebase or a cherry-pick that
   * is not finished. It can be read from the store then.
   */
  candidate: (folder: string, note: string) => Promise<Candidate | 'same' | { refused: string }>
  /** The delivered version that waits, merged with `live` in a clone it makes at `folder`, which must not be there. `nothing`: none waits. The caller removes the folder. */
  merged: (folder: string) => Promise<Candidate | { conflicts: string[] } | 'nothing' | { error: string }>
  /**
   * Puts a candidate on `live` as one commit. Refused when `live` is no longer the version it was made on, and nothing
   * is changed then. `removed`: how many tests it takes out; not counted against a candidate git made alone, whose
   * tests went with the delivered version. `wish`: what it was made for, kept with the change. Afterwards the clone's
   * branch `work` stands on the new commit.
   */
  release: (candidate: Candidate, facts: { removed: number; wish?: string }) => Promise<{ commit: string; change: Change } | { refused: string }>
  /** Whether a clone, or one that was moved aside beside it, holds work nobody released: files that are not committed, commits in no version. No file and no branch of the work is touched. Undefined when it cannot be read. Never rejects. */
  unfinished: (folder: string) => Promise<boolean | undefined>
}

/**
 * Where the delivered Crew lies on this computer. `source`: the folder a launcher has to name, '' for an installed one,
 * which Claude Code loads by itself (`pluginFlag` in src/io/window.ts). `folder`: the folder its files are read from, when
 * it is somebody's own: what is written there comes in as a new version. Undefined while nobody ever asked for a
 * change here. Reads one small file.
 */
export async function deliveredAt(sys: Sys): Promise<{ source: string; folder?: string } | undefined> {
  const from = sys.home === undefined ? undefined : readSource(await sys.read(join(sys.home, '.crew', 'source.json')))

  return from === undefined ? undefined : { source: from.kind === 'folder' ? from.path : '', ...(from.path === undefined ? {} : { folder: from.path }) }
}

/** The store of this computer. Undefined when the environment names no home folder: Crew cannot be changed there. Starts nothing itself. */
export function codeOf(sys: Sys): Code | undefined {
  if (sys.home === undefined) return undefined

  const home = join(sys.home, '.crew')
  const store = join(home, 'code.git')
  const sourceFile = join(home, 'source.json')
  const globalFile = join(home, 'git-config')
  const STORE: Place = { dir: store, work: store }

  // ---- git ------------------------------------------------------------------------------------------------------

  // No hooks and no file monitor, named in each command too: each of the two starts a program, and a clone's own
  // settings can be changed by the model that works in it.
  async function git(place: Place, words: string[], opts: RunOpts = {}): Promise<ExecEnd> {
    const argv = ['git', '-c', `core.hooksPath=${noHooks(store)}`, '-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false', `--git-dir=${place.dir}`, `--work-tree=${place.work}`, ...words]

    return sys.exec(argv, {
      cwd: place.work,
      timeoutMs: opts.timeoutMs ?? ASK_MS,
      env: { ...gitEnv(globalFile, place.index ?? join(place.dir, 'index'), await sys.now(), place.linked === true ? undefined : place.dir), ...opts.env },
      ...(opts.stdin === undefined ? {} : { stdin: opts.stdin }),
    })
  }

  function failure(out: ExecEnd): Failure {
    if (out.code === -1) return { error: out.failed === 'time' ? `git took too long: ${gitError(out)}` : NO_GIT, silent: true }

    // Another session holds a lock, or moved the branch first: what this one read is old.
    const again = /cannot lock ref|\.lock'?:? |could not lock/i.test(out.stderr)

    return { error: gitError(out), ...(again ? { again: true as const } : {}) }
  }

  /** The first line of a command's answer, or why there is none. */
  async function line(place: Place, words: string[], opts?: RunOpts): Promise<string | Failure> {
    const out = await git(place, words, opts)

    return out.code === 0 ? (out.stdout.split(/\r?\n/)[0] ?? '') : failure(out)
  }

  async function commitAt(place: Place, name: string): Promise<string | undefined> {
    const found = await line(place, ['rev-parse', '--verify', '--quiet', `${name}^{commit}`])

    return typeof found === 'string' && isCommit(found) ? found : undefined
  }

  async function isIn(place: Place, commit: string, tip: string): Promise<boolean> {
    return commit === tip || (await git(place, ['merge-base', '--is-ancestor', commit, tip])).code === 0
  }

  /** Those of `names` (each an object git can name) that the repository holds. A git that could not answer is a failure: that never means that they are lost. */
  async function held(place: Place, names: string[]): Promise<Set<string> | Failure> {
    if (names.length === 0) return new Set()

    const out = await git(place, ['cat-file', '--batch-check=%(objecttype)'], { stdin: `${names.join('\n')}\n` })
    const lines = out.stdout.split(/\r?\n/)

    return out.code === 0 ? new Set(names.filter((_name, at) => /^(commit|tree|blob)$/.test(lines[at] ?? ''))) : failure(out)
  }

  async function log(place: Place, words: string[]): Promise<LogRow[]> {
    const out = await git(place, ['log', LOG_FORMAT, ...words, '--'])

    return out.code === 0 ? parseLog(out.stdout) : []
  }

  async function rowOf(place: Place, commit: string): Promise<LogRow | undefined> {
    return (await log(place, ['-1', commit]))[0]
  }

  async function refs(place: Place, words: string[]): Promise<{ name: string; commit: string }[] | Failure> {
    const out = await git(place, ['for-each-ref', '--format=%(refname) %(objectname)', ...words])

    if (out.code !== 0) return failure(out)

    return out.stdout.split(/\r?\n/).flatMap(text => {
      const [name = '', commit] = text.split(' ')

      return isCommit(commit) ? [{ name, commit }] : []
    })
  }

  /** Moves refs, all of them or none. */
  async function move(place: Place, lines: string[]): Promise<Failure | undefined> {
    const out = await git(place, ['update-ref', '--stdin'], { stdin: `${lines.join('\n')}\n` })

    return out.code === 0 ? undefined : failure(out)
  }

  async function commitTree(place: Place, tree: string, parents: string[], message: string): Promise<string | Failure> {
    const made = await line(place, ['commit-tree', tree, ...parents.flatMap(parent => ['-p', parent]), '-F', '-'], { stdin: message })

    return typeof made === 'string' && !isCommit(made) ? { error: 'git made no commit' } : made
  }

  /** Runs a step with an index of its own, which is gone afterwards: no step meets another one's. */
  async function withIndex<T>(run: (index: string) => Promise<T>): Promise<T> {
    const index = join(store, `index-${uuid().slice(0, 8)}`)

    try {
      return await run(index)
    } finally {
      await sys.remove(index)
    }
  }

  async function writeWhen(path: string, text: string): Promise<void> {
    if ((await sys.read(path)) !== text) await sys.write(path, text)
  }

  /** Takes away what a session that ended in the middle left in a git folder: locks older than `lockMs`, and an index of one step. */
  async function sweep(dir: string, lockMs: number): Promise<void> {
    const now = await sys.now()

    async function look(folder: string, deep: boolean): Promise<void> {
      for (const entry of await sys.list(folder)) {
        const path = join(folder, entry.name)
        const old = now - entry.mtimeMs

        if (entry.kind === 'dir') {
          if (deep) await look(path, true)
        } else if (/^index-[0-9a-f]{8}(\.lock)?$/.test(entry.name) ? old > INDEX_MS : entry.name.endsWith('.lock') && old >= lockMs) {
          // The lock of a step's own index stands for as long as git reads a whole folder into it.
          await sys.remove(path)
        }
      }
    }

    await look(dir, false)
    await look(join(dir, 'refs'), true)
  }

  /**
   * Puts the settings of a repository back as Crew wrote them. In a clone this comes before any git the office runs
   * there: a model works in it, and what its `config` or its `info/attributes` says can have git start a program, which
   * would run as the office and past the guard; so can the settings of another folder that `commondir` sends git to.
   * `shallow` and `info/grafts` cut its history short: nothing could be fetched from it any more. Answers whether git's
   * `init` was ever finished there; where it was not, the `config` is left with what `init` can go on from. Rejects when
   * a file cannot be written.
   */
  async function settle(place: Place): Promise<boolean> {
    const isStore = place.dir === store
    const config = join(place.dir, 'config')
    const had = await sys.read(config)

    await writeWhen(join(place.dir, OWN_CONFIG), isStore ? storeConfig(store) : cloneConfig(place.dir, store))
    await writeWhen(join(place.dir, 'crew.attributes'), ATTRIBUTES)

    if (!isStore) {
      // The declarations belong to the program that wrote them, in every version, whatever its `.gitignore` says.
      await writeWhen(join(place.dir, 'info', 'exclude'), '/.claude-plugin/types/\n')

      // Neither Crew nor its git makes one of these in a clone.
      for (const name of ['commondir', 'shallow', 'info/attributes', 'info/grafts']) await sys.remove(join(place.dir, ...name.split('/')))
    }

    if (isOwnConfig(had)) {
      const text = ownConfig(had, isStore)

      if (text !== undefined) await sys.write(config, text)

      return true
    }

    const left = had === undefined ? undefined : initConfig(had)

    // A file that a power cut emptied is worse than none: `init` stops at it.
    if (had !== undefined && left === undefined) await sys.remove(config)
    // The store's is left as it is: another session may be at the same `init`, and no model writes there.
    if (left !== undefined && left !== had && !isStore) await sys.write(config, left)

    return false
  }

  /**
   * Makes `place.dir` a repository of Crew's, or sees that it is one. Git's `init` runs only where that was never
   * finished, or where a model took Crew's line out of the `config`; it leaves what is there. `lockMs`: how old a lock
   * has to be to count as left over. In the store several sessions work at one moment; a clone that is made ready is
   * nobody's yet. Rejects when a file cannot be written.
   */
  async function makeRepo(place: Place, lockMs: number): Promise<Failure | undefined> {
    const isStore = place.dir === store
    const config = join(place.dir, 'config')
    const head = join(place.dir, 'HEAD')

    await sweep(place.dir, lockMs)

    const isMade = await settle(place)
    const at = await sys.read(head)

    if (isMade && at !== undefined && /^(ref: refs\/|[0-9a-f]{40})/.test(at)) return undefined
    if (at !== undefined && !at.startsWith('ref: refs/')) await sys.remove(head)

    const out = await git(place, ['init', '-q', '--template=', '-b', isStore ? 'live' : 'work'])

    if (out.code !== 0) return failure(out)

    const text = ownConfig((await sys.read(config)) ?? '', isStore)

    if (text !== undefined) await sys.write(config, text)

    return undefined
  }

  // ---- the store's two branches -----------------------------------------------------------------------------------

  async function branchFile(ref: string): Promise<string | undefined> {
    const text = (await sys.read(join(store, ...ref.split('/'))))?.trim()

    // A file that is there and says nothing is broken: what `packed-refs` has is then an older version.
    if (text !== undefined) return isCommit(text) ? text : undefined

    // Crew never packs its refs, but somebody's `git gc` in the store does.
    const packed = (await sys.read(join(store, 'packed-refs')))?.split('\n').find(one => one.endsWith(` ${ref}`))?.slice(0, 40)

    return isCommit(packed) ? packed : undefined
  }

  /**
   * Repairs a branch whose file is broken, or names a commit that was lost (a power cut leaves either): it goes back to
   * the last commit of its own log that is there, which is answered.
   */
  async function restored(place: Place, name: string): Promise<string | undefined | Failure> {
    const past = ((await sys.read(join(place.dir, 'logs', ...name.split('/')))) ?? '')
      .split('\n')
      .map(text => text.split(' ')[1])
      .filter(isCommit)
      .reverse()
    const good = await held(place, past.map(commit => `${commit}^{tree}`))

    if (failed(good)) return good

    const file = join(place.dir, ...name.split('/'))
    const last = past.find(commit => good.has(`${commit}^{tree}`))

    // Git refuses to write a branch whose file it cannot read.
    if ((await sys.real(file)) !== undefined) await sys.remove(file)
    if (last === undefined) return undefined

    return (await move(place, [`create ${name} ${last}`])) ?? last
  }

  /**
   * What the two branches name, each a commit that is there. Both undefined: nothing was ever taken in, or nothing of
   * it can be read any more.
   */
  async function branches(): Promise<{ live?: string; upstream?: string } | Failure> {
    const listed = await refs(STORE, [LIVE, UPSTREAM])

    if (failed(listed)) return listed

    const found = new Map<string, string>()
    const there = await held(STORE, listed.map(one => `${one.commit}^{tree}`))

    if (failed(there)) return there

    for (const one of listed) if (there.has(`${one.commit}^{tree}`)) found.set(one.name, one.commit)

    for (const name of [LIVE, UPSTREAM]) {
      const last = found.get(name) ?? (await restored(STORE, name))

      if (typeof last === 'object') return last
      if (last !== undefined) found.set(name, last)
    }

    const live = found.get(LIVE)
    const upstream = found.get(UPSTREAM)

    if (live !== undefined && upstream === undefined) {
      // The delivered version nearest to `live`, or the one everything began with.
      const rows = await log(STORE, [live])

      if (rows.length === 0) return { error: 'the versions of Crew could not be read' }

      const last = rows.map(deliveredBy).find(commit => commit !== undefined) ?? rows.filter(row => row.parents.length === 0).at(-1)?.commit ?? live
      const moved = await move(STORE, [`create ${UPSTREAM} ${last}`])

      return moved ?? { live, upstream: last }
    }

    if (live === undefined && upstream !== undefined) return (await move(STORE, [`create ${LIVE} ${upstream}`])) ?? { live: upstream, upstream }

    return { ...(live === undefined ? {} : { live }), ...(upstream === undefined ? {} : { upstream }) }
  }

  /** Whether he took `commit` back: a version that holds it was taken off `live`, and `live` does not hold it now. */
  async function takenBack(commit: string, live: string): Promise<boolean> {
    const gone = await refs(STORE, [`--contains=${commit}`, UNDONE])

    return !failed(gone) && gone.length > 0 && !(await isIn(STORE, commit, live))
  }

  // ---- the delivered Crew -----------------------------------------------------------------------------------------

  async function sameFolder(a: string, b: string): Promise<boolean> {
    return key(a) === key(b) || key((await sys.real(a))?.path ?? a) === key((await sys.real(b))?.path ?? b)
  }

  async function plugins(claude: string[]): Promise<PluginRow[] | Failure> {
    const out = await sys.exec([...claude, 'plugin', 'list', '--json'], { timeoutMs: LIST_MS })
    const rows = out.code === 0 ? parsePlugins(out.stdout) : undefined

    return rows ?? { error: `the list of installed plugins could not be read: ${gitError(out)}` }
  }

  async function isInstalledRoot(root: string): Promise<boolean> {
    return sys.home !== undefined && !isLiveFolder(root) && isUnder(join(sys.home, '.claude'), root)
  }

  /** Where the delivered Crew is read from, asked anew: there is no `source.json`, or what it names is gone. */
  async function findSource(from: PrepareInput, rows: PluginRow[] | Failure): Promise<Source | Failure> {
    const own = (row: PluginRow): boolean => row.enabled && isCrewId(row.id) && row.folder !== undefined && !isLiveFolder(row.folder)

    if (!isLiveFolder(from.root) && !failed(rows)) {
      for (const row of rows) if (!row.read && row.folder !== undefined && (await sameFolder(row.folder, from.root))) return { kind: 'installed', id: row.id }
    }

    if (!isLiveFolder(from.root) && !(await isInstalledRoot(from.root))) return { kind: 'folder', path: from.root }
    if (failed(rows)) return rows

    const row = rows.find(own)

    return row === undefined ? { error: 'where Crew comes from is not known: start Crew once from its own folder' } : { kind: 'installed', id: row.id }
  }

  /** An installed source with the folder its code is read from now, when that is somebody's own. */
  function installed(source: Extract<Source, { kind: 'installed' }>, row?: PluginRow): Source {
    const { path: _before, ...rest } = source

    return { ...rest, ...(row?.read === true && row.folder !== undefined ? { path: row.folder } : {}) }
  }

  type Folder = { source: Source; folder: string; repo: boolean }

  /** The source and the folder to read now. `repo`: the folder may be a repository somebody works in, and then its last commit counts. */
  async function sourceFolder(from: PrepareInput): Promise<Folder | Failure> {
    const saved = readSource(await sys.read(sourceFile))
    const direct = await isInstalledRoot(from.root)

    if (saved?.kind === 'folder' && !isLiveFolder(saved.path) && (await sys.real(join(saved.path, '.claude-plugin', 'plugin.json'))) !== undefined) return { source: saved, folder: saved.path, repo: true }
    if (saved?.kind === 'installed' && direct) return { source: installed(saved), folder: from.root, repo: false }

    const rows = await plugins(from.claude)
    const named = (id: string): PluginRow | undefined => (failed(rows) ? undefined : rows.find(row => row.id === id && row.enabled && row.folder !== undefined && !isLiveFolder(row.folder)))

    if (saved?.kind === 'installed') {
      const row = named(saved.id)

      if (row?.folder !== undefined) return { source: installed(saved, row), folder: row.folder, repo: row.read }
    }

    const source = await findSource(from, rows)

    if (failed(source)) return source
    if (source.kind === 'folder') return { source, folder: source.path, repo: true }
    if (direct) return { source, folder: from.root, repo: false }

    const row = named(source.id)

    return row?.folder === undefined ? { error: 'where Crew comes from is not known: start Crew once from its own folder' } : { source: installed(source, row), folder: row.folder, repo: row.read }
  }

  /**
   * The files of a folder as a tree of the store. `like`: a version it is compared with; git then keeps what a
   * disk cannot say (which file is a program) as that version has it.
   */
  async function folderTree(folder: string, like: string | undefined): Promise<string | Failure> {
    return withIndex(async index => {
      const place: Place = { dir: store, work: folder, index }
      const names = new Set((await sys.list(folder)).map(entry => entry.name))

      if (like !== undefined) {
        const read = await git(place, ['read-tree', like])
        const top = await git(STORE, ['ls-tree', '--name-only', '-z', like])

        if (read.code !== 0) return failure(read)
        if (top.code !== 0) return failure(top)

        // A name that is gone from the folder has to be named too, or it would stay.
        for (const name of top.stdout.split('\0')) if (name !== '') names.add(name)
      }

      const added = await git(place, ['add', '-A', '-f', '--', ...deliveredWords([...names])], { timeoutMs: WRITE_MS })

      return added.code === 0 ? line(place, ['write-tree']) : failure(added)
    })
  }

  /**
   * The files of a repository's commit as a tree of the store, byte for byte. Nothing is written in that repository
   * and its index is not read: the objects are copied out of its object folder. Files its `.gitattributes` marks
   * `export-ignore` stay out, as in `git archive`.
   */
  async function commitFiles(repo: Place, head: string): Promise<string | Failure> {
    const listed = await git(repo, ['ls-tree', '-r', '--full-tree', head])
    const objects = await line(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir'])

    if (listed.code !== 0) return failure(listed)
    if (typeof objects !== 'string') return objects

    let files = parseTree(listed.stdout).filter(one => isDelivered(one.path.replace(/^"/, '')))

    if (/\.gitattributes"?$/m.test(listed.stdout)) {
      const paths = files.map(one => one.path)
      const asked = await withIndex(async index => {
        const place = { ...repo, index }
        const read = await git(place, ['read-tree', head])

        return read.code === 0 ? git(place, ['check-attr', '--cached', '--stdin', 'export-ignore'], { stdin: `${attrPaths(paths).join('\n')}\n` }) : read
      })

      // A git that cannot say it leaves the files as they are.
      if (asked.code === 0) {
        const kept = new Set(exported(paths, asked.stdout))

        files = files.filter(one => kept.has(one.path))
      }
    }

    const ids = [...new Set(files.map(one => one.object))]
    const have = await held(STORE, ids)

    if (failed(have)) return have

    const missing = ids.filter(id => !have.has(id))

    if (missing.length > 0) {
      const from = join(objects, 'objects')
      // Several folders may stand in the variable, set apart by `:` (by `;` on Windows, where no path holds one).
      const named = /^[A-Za-z]:/.test(from) || !/[:"]/.test(from) ? from : `"${from.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
      const packed = await git(STORE, ['pack-objects', '-q', 'objects/pack/pack'], { stdin: `${missing.join('\n')}\n`, timeoutMs: WRITE_MS, env: { GIT_ALTERNATE_OBJECT_DIRECTORIES: named } })

      if (packed.code !== 0) return failure(packed)
    }

    return withIndex(async index => {
      const place = { ...STORE, index }
      const taken = await git(place, ['update-index', '--index-info'], { stdin: `${files.map(one => one.line).join('\n')}\n` })

      return taken.code === 0 ? line(place, ['write-tree']) : failure(taken)
    })
  }

  /** When the newest name at the top of an installed copy was written: a plugin that is installed anew under the same number is written anew. */
  async function copiedAt(folder: string): Promise<number> {
    const entries = [...(await sys.list(folder)), ...(await sys.list(join(folder, '.claude-plugin'))).filter(entry => entry.kind === 'file')]

    // The program writes its declarations into `.claude-plugin`, which gives that folder a new time.
    return Math.max(0, ...entries.filter(entry => isDeliveredTop(entry.name) && entry.name !== '.claude-plugin').map(entry => Math.floor(entry.mtimeMs)))
  }

  type Delivery = { source: Source; version: string; note: string; tree?: string }

  /** The delivered Crew. `tree` is left out where nothing is new: the cheap test says so, or it is lower than the one before. */
  async function delivery(from: PrepareInput, upstream: LogRow | undefined): Promise<Delivery | Failure> {
    const at = await sourceFolder(from)

    if (failed(at)) return at
    if (isLiveFolder(at.folder)) return { error: 'a live folder is no source of Crew: start Crew once from its own folder' }

    const dir = join(at.folder, '.git')
    const kind = at.repo ? (await sys.real(dir))?.kind : undefined
    const repo: Place = { dir, work: at.folder, ...(kind === 'dir' ? {} : { linked: true as const }) }
    const asked = kind === undefined ? undefined : await git(repo, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'])
    const head = asked?.stdout.split(/\r?\n/)[0] || undefined

    // Only a repository with no commit yet is read like a plain folder (git ends with 1 there and says nothing). Where git
    // could not answer, or a commit was read before, the files of the folder are somebody's half-written work.
    if (asked !== undefined && head === undefined && (asked.code !== 1 || isCommit(at.source.stamp))) return asked.code === -1 ? failure(asked) : { error: `the last commit of ${at.folder} could not be read` }

    const manifest = head === undefined ? await sys.read(join(at.folder, '.claude-plugin', 'plugin.json')) : (await git(repo, ['cat-file', 'blob', `${head}:.claude-plugin/plugin.json`])).stdout
    const version = versionOf(manifest)

    if (version === undefined) return { error: `there is no Crew in ${at.folder}` }

    // A folder that is no repository has nothing that says cheaply whether it changed: it is read each time.
    const stamp = head ?? (at.repo ? undefined : `${version} ${await copiedAt(at.folder)} ${key(at.folder)}`)
    const { stamp: last, version: before, taken, ...bare } = at.source
    const source: Source = { ...bare, version, ...(stamp === undefined ? {} : { stamp }) }
    const note = updateNote(version, head)

    if (upstream !== undefined && stamp !== undefined && stamp === last && taken === upstream.commit) return { source: at.source, version, note }
    if (upstream !== undefined && at.source.kind === 'installed' && isLower(version, upstream.update ?? before ?? version)) return { source: at.source, version, note }

    const tree = head === undefined ? await folderTree(at.folder, upstream?.commit) : await commitFiles(repo, head)

    return typeof tree === 'string' ? { source, version, note, tree } : tree
  }

  async function saveSource(source: Source): Promise<void> {
    const text = sourceText(source)

    if ((await sys.read(sourceFile)) === text) return

    // In one step: a reader that meets half a file would take the source for unknown.
    const next = `${sourceFile}.${uuid().slice(0, 8)}`

    try {
      await sys.write(next, text)
      await sys.rename(next, sourceFile)
    } catch {
      await sys.remove(next)
      await sys.write(sourceFile, text).catch(() => sys.log(`${sourceFile} could not be written`))
    }
  }

  /** The tree of the version that is on in the office's live folder, when it is there and complete and its files are not those of `delivered`. */
  async function madeBefore(live: string, delivered: string): Promise<string | undefined> {
    const id = slotOf(await sys.read(join(live, 'hooks', 'hooks.json')))
    const room = id === undefined ? undefined : join(live, 'v', id)

    if (room === undefined || (await sys.real(join(room, '.complete'))) === undefined) return undefined

    const tree = await folderTree(room, delivered)

    return typeof tree === 'string' && tree !== delivered ? tree : undefined
  }

  /** The files below `paths` that `next` has neither as the one nor as the other of the versions it was made from has them; `only`: those where a changed line matches. */
  async function ownIn(next: string, from: string[], paths: readonly string[], only?: string): Promise<string[] | Failure> {
    let names: string[] | undefined

    for (const one of from) {
      const list = await differ(one, next, paths, only)

      if ('error' in list) return list

      names = names === undefined ? list : names.filter(name => list.includes(name))

      if (names.length === 0) break
    }

    return names ?? []
  }

  /** The files below `paths` that two versions have differently; `only`: those where a changed line matches. `--text`: a `.gitattributes` that calls a file binary must not hide its lines. */
  async function differ(a: string, b: string, paths: readonly string[], only?: string): Promise<string[] | Failure> {
    const out = await git(STORE, ['diff-tree', '-r', '--no-renames', '--text', '--no-ext-diff', '--no-textconv', '--name-only', ...(only === undefined ? [] : [`-G${only}`]), a, b, '--', ...paths])

    return out.code === 0 ? out.stdout.split(/\r?\n/).filter(name => name !== '') : failure(out)
  }

  /** Whether `next` holds code of a safety rule that neither of the versions it was made from has. What git cannot say counts as yes. */
  async function safetyOf(next: string, from: string[]): Promise<boolean> {
    const files = await ownIn(next, from, SAFETY_FILES)
    const calls = await ownIn(next, from, ['hooks', 'src'], SAFETY_CALLS)

    return 'error' in files || 'error' in calls || files.length + calls.length > 0
  }

  async function prepareOnce(from: PrepareInput): Promise<Prepared | Failure> {
    await writeWhen(globalFile, GLOBAL_CONFIG)

    const made = await makeRepo(STORE, LOCK_MS)

    if (made !== undefined) return made

    const now = await branches()

    if (failed(now)) return now

    const row = now.upstream === undefined ? undefined : await rowOf(STORE, now.upstream)
    const got = await delivery(from, row)

    if (failed(got)) {
      if (got.again === true || now.live === undefined || now.upstream === undefined) return got

      return { ...(await standing(now.live, now.upstream, row?.update ?? '')), missed: got.error }
    }

    let { live, upstream } = now

    if (got.tree !== undefined && (upstream === undefined || (await line(STORE, ['rev-parse', `${upstream}^{tree}`])) !== got.tree)) {
      const fresh = await commitTree(STORE, got.tree, upstream === undefined ? [] : [upstream], changeMessage({ note: got.note, removed: 0, safety: false, update: got.version }))

      if (typeof fresh !== 'string') return fresh

      let next = fresh

      if (live === undefined) {
        // The store is new, and yet this office runs a version of its own: the store was lost, not his changes.
        const kept = await madeBefore(from.live, got.tree)

        if (kept !== undefined) {
          const saved = await commitTree(STORE, kept, [fresh], changeMessage({ note: SAVED_NOTE, removed: 0, safety: await safetyOf(kept, [got.tree]) }))

          if (typeof saved !== 'string') return saved

          next = saved
        }
      }

      const moved = await move(
        STORE,
        upstream === undefined || live === undefined ? [`create ${UPSTREAM} ${fresh}`, `create ${LIVE} ${next}`] : [`update ${UPSTREAM} ${fresh} ${upstream}`, ...(live === upstream ? [`update ${LIVE} ${fresh} ${live}`] : [])],
      )

      if (moved !== undefined) return moved
      if (live === undefined || live === upstream) live = next

      upstream = fresh
    }

    if (live === undefined || upstream === undefined) return { error: 'the delivered Crew could not be taken in' }

    // Last: when this is not reached, the next start reads the same files again and finds nothing new.
    await saveSource({ ...got.source, taken: upstream })

    return standing(live, upstream, (await rowOf(STORE, upstream))?.update ?? got.version)
  }

  async function standing(live: string, upstream: string, version: string): Promise<Prepared> {
    const waits = !(await isIn(STORE, upstream, live)) && !(await takenBack(upstream, live))

    return { live, upstream, version, ...(waits ? { waiting: { version } } : {}) }
  }

  /** Repeats a step that lost against another session. A step that rejects (a file that cannot be written) is a failure with that reason. */
  async function repeat<T extends object | string>(step: () => Promise<T | Failure>): Promise<Exclude<T, { error: string }> | { error: string }> {
    let last = ''

    for (let turn = 0; turn < TURNS; turn++) {
      if (turn > 0) await sys.sleep(100 * turn)

      const got = await step().catch((error: unknown): Failure => ({ error: error instanceof Error ? error.message : String(error) }))

      const { error, again }: { error?: string; again?: true } = typeof got === 'string' ? {} : (got as Partial<Failure>)

      if (error === undefined) return got as Exclude<T, { error: string }>

      last = error

      if (again !== true) break
    }

    return { error: last }
  }

  // ---- the way back -----------------------------------------------------------------------------------------------

  /**
   * The versions `back` takes: the last one, and those below it that are in `over` (a delivered version is not passed
   * over); and where that leads (`to`): the version below them, or the delivered Crew as it is now where that is a
   * delivered one, unless only the version below is not in `over`. No rows where `live` holds nothing of his; no `to`
   * when git did not answer.
   */
  async function leaving(live: string, upstream: string, over: readonly string[]): Promise<{ rows: LogRow[]; to?: string }> {
    if (await isIn(STORE, live, upstream)) return { rows: [], to: live }

    const rows = await log(STORE, ['--first-parent', live])
    let count = 1

    for (let row = rows[count]; row !== undefined && over.includes(shortId(row.commit)) && !(await isIn(STORE, row.commit, upstream)); row = rows[count]) count += 1

    const left = rows.slice(0, count)
    const under = left.at(-1)?.parents[0]

    if (left[0]?.commit !== live || under === undefined) return { rows: [] }

    const stays = over.includes(shortId(upstream)) && !over.includes(shortId(under))

    return { rows: left, to: !stays && (await isIn(STORE, under, upstream)) ? upstream : under }
  }

  async function takeOff(over: readonly string[]): Promise<{ removed: Change[]; live: string } | { error: string }> {
    let asked: { removed: Change[]; live: string } | undefined

    return repeat(async (): Promise<{ removed: Change[]; live: string } | Failure> => {
      const [live, upstream] = [await branchFile(LIVE), await branchFile(UPSTREAM)]

      if (live === undefined || upstream === undefined) return { error: NOT_READY }
      // Another session took the very same away while this one was at it: it is done, and nothing more was asked for.
      if (asked !== undefined && live === asked.live) return asked

      const { rows, to } = await leaving(live, upstream, over)

      if (to === undefined) return { error: 'the last change could not be read' }
      if (rows.length === 0) return { removed: [], live }

      asked = { removed: rows.map(changeOf), live: to }

      return (await leave(rows, live, to)) ?? asked
    })
  }

  /** Moves `live` down to `to` and keeps each version it leaves under a number of its own. */
  async function leave(rows: LogRow[], live: string, to: string): Promise<Failure | undefined> {
    const kept = await refs(STORE, [UNDONE])

    if (failed(kept)) return kept

    const last = Math.max(0, ...kept.map(one => Number(one.name.slice(UNDONE.length)) || 0))

    return move(STORE, [`update ${LIVE} ${to} ${live}`, ...[...rows].reverse().map((row, at) => `create ${UNDONE}${last + at + 1} ${row.commit}`)])
  }

  async function goBack(id: string): Promise<{ removed: Change[]; live: string } | 'elsewhere' | { error: string }> {
    let asked: { removed: Change[]; live: string } | undefined

    return repeat(async (): Promise<{ removed: Change[]; live: string } | 'elsewhere' | Failure> => {
      const live = await branchFile(LIVE)

      if (live === undefined) return { error: NOT_READY }
      // Another session took the very same away while this one was at it: it is done, and nothing more was asked for.
      if (asked !== undefined && live === asked.live) return asked

      const rows = await log(STORE, ['--first-parent', live])
      const count = rows.findIndex(row => row.commit.startsWith(id))
      const to = rows[count]?.commit

      if (rows[0]?.commit !== live) return { error: 'the last change could not be read' }
      if (to === undefined) return 'elsewhere'
      if (count === 0) return { removed: [], live }

      const above = rows.slice(0, count)

      asked = { removed: above.map(changeOf), live: to }

      return (await leave(above, live, to)) ?? asked
    })
  }

  async function goToDelivered(): Promise<{ removed: Change[]; live: string } | Failure> {
    const [live, upstream] = [await branchFile(LIVE), await branchFile(UPSTREAM)]

    if (live === undefined || upstream === undefined) return { error: NOT_READY }
    if (live === upstream) return { removed: [], live }

    const rows = await log(STORE, ['--first-parent', live, `^${upstream}`])

    // None is no answer git gives by mistake: `live` is then an older delivered version, and nothing of his is on it.
    if (rows.length > 0 && rows[0]?.commit !== live) return { error: 'the last change could not be read' }
    if (rows.length === 0 && !(await isIn(STORE, live, upstream))) return { error: 'the last change could not be read' }

    return (await leave(rows, live, upstream)) ?? { removed: rows.map(changeOf), live: upstream }
  }

  // ---- the clone --------------------------------------------------------------------------------------------------

  function placeOf(folder: string): Place {
    return { dir: join(folder, '.git'), work: folder }
  }

  async function fetchStore(place: Place): Promise<Failure | undefined> {
    // Without `--no-write-fetch-head` and `--no-auto-maintenance` a fetch writes a file and starts a process nobody needs.
    const out = await git(place, ['fetch', '-q', '--no-tags', '--prune', '--no-write-fetch-head', '--no-auto-maintenance', '--no-recurse-submodules', store, '+refs/heads/*:refs/remotes/origin/*', '+refs/undone/*:refs/undone/*'], { timeoutMs: WRITE_MS })

    return out.code === 0 ? undefined : failure(out)
  }

  /** Whether something in a folder is neither a file nor a folder: a link, above all. `deep`: in the folders below it, too. */
  async function hasLink(folder: string, deep: boolean): Promise<boolean> {
    for (const entry of await sys.list(folder)) {
      if (entry.kind === 'other' || (deep && entry.kind === 'dir' && (await hasLink(join(folder, entry.name), true)))) return true
    }

    return false
  }

  /**
   * What the clone's git folder is: `own`, a folder in its place; `none`, nothing is there; `other`, a link or a file that
   * names a folder elsewhere, or one with a link in it, which neither git nor Crew ever makes there. What is written and
   * run in that one would meet somebody else's files.
   */
  async function gitFolder(place: Place): Promise<'own' | 'none' | 'other'> {
    const [dir, work] = [await sys.real(place.dir), await sys.real(place.work)]

    if (dir === undefined) return 'none'
    if (dir.kind !== 'dir' || key(dir.path) !== key(join(work?.path ?? place.work, '.git'))) return 'other'

    // Where a name is written that somebody can know before: the objects have theirs from what they hold.
    const flat = [place.dir, join(place.dir, 'info'), join(place.dir, 'objects'), join(place.dir, 'objects', 'info')]

    for (const folder of flat) if (await hasLink(folder, false)) return 'other'
    for (const folder of ['logs', 'refs']) if (await hasLink(join(place.dir, folder), true)) return 'other'

    return 'own'
  }

  /** Gives a folder another name beside its own. There is no call for it in `Sys`, whose `rename` moves files only. */
  async function setAside(folder: string): Promise<boolean> {
    const name = basename(folder)

    for (let n = 1; n < 100; n++) {
      const next = `${name}-broken-${n}`

      if ((await sys.real(join(dirname(folder), next))) !== undefined) continue

      // Both names are relative, so no letter of the path above them has to get through a shell.
      // not run: the Windows form was never tried.
      const argv = sys.home !== undefined && isWindowsHome(sys.home) ? ['cmd', '/d', '/c', 'move', name, next] : ['mv', name, next]

      return (await sys.exec(argv, { cwd: dirname(folder), timeoutMs: ASK_MS })).code === 0
    }

    return false
  }

  /** What the index of a clone says of its files: a letter, `<mode> <object> <stage>`, and the path. No file is looked at, and no folder entered. */
  async function indexed(place: Place, only: '--stage' | '--unmerged'): Promise<{ flag: string; mode: string; id: string; name: string }[] | Failure> {
    const out = await git(place, ['ls-files', '-v', only, '-z'])

    if (out.code !== 0) return failure(out)
    // Of an answer that was cut the end is not known, and what is looked for may stand there.
    if (out.cut === true) return { error: 'there are too many files in the clone' }

    return out.stdout.split('\0').flatMap(row => {
      const cut = row.indexOf('\t')
      const [flag = '', mode = '', id = ''] = row.slice(0, cut).split(' ')

      return cut < 0 ? [] : [{ flag, mode, id, name: row.slice(cut + 1) }]
    })
  }

  /** The files of a merge that stopped, read before anything is added: `add` takes the marks of a conflict in as text. */
  async function unmerged(place: Place): Promise<string[] | Failure> {
    const rows = await indexed(place, '--unmerged')

    return failed(rows) ? rows : [...new Set(rows.map(one => one.name))]
  }

  /**
   * Makes the index of a clone ready for `add`, `status`, `diff` and `checkout`. Answers the repositories inside the clone.
   *
   * Their names go out of it: git keeps the name of a commit of such a one and none of its files, also when the repository
   * is gone and its files are not, and those commands run a git inside it, by settings a model wrote there. And so do the
   * marks by which git passes a file over without a word (`--assume-unchanged`, `git sparse-checkout`): what was changed
   * in it would be missing. A file that is not on the disk keeps its mark, because it was left out and not deleted; with
   * `isNext` it does not: another version comes in place of this one, whole.
   */
  async function readied(place: Place, isNext = false): Promise<string[] | Failure> {
    const rows = await indexed(place, '--stage')

    if (failed(rows)) return rows

    const inner = rows.filter(one => one.mode === '160000').map(one => one.name)
    const steps = inner.map(name => `0 ${'0'.repeat(40)}\t${name}`)

    // `H` is a file like any other, `M` one of a merge that stopped.
    for (const one of rows) {
      if (one.mode === '160000' || 'HMm'.includes(one.flag)) continue
      if (isNext || (await sys.real(join(place.work, ...one.name.split('/')))) !== undefined) steps.push(`${one.mode} ${one.id} 0\t${one.name}`)
    }

    if (steps.length === 0) return inner

    const out = await git(place, ['update-index', '-z', '--index-info'], { stdin: steps.map(step => `${step}\0`).join('') })

    return out.code === 0 ? inner : failure(out)
  }

  /** Takes the files of a clone into its index, as they lie there. Answers the repositories inside it, whose files are missing then. */
  async function addAll(place: Place): Promise<string[] | Failure> {
    const before = await readied(place)

    if (failed(before)) return before

    const out = await git(place, ['add', '-A'], { timeoutMs: WRITE_MS })

    return out.code === 0 ? readied(place) : failure(out)
  }

  /**
   * Those of `commits` that hold work nobody released: not in `live`, in the delivered version, in what he took back,
   * nor in the commits of a clone those were made of. When git cannot say it, all of them.
   */
  async function unreleased(place: Place, commits: string[]): Promise<string[] | Failure> {
    if (commits.length === 0) return []

    const gone = await refs(place, [UNDONE])

    if (failed(gone)) return gone

    const works = (await log(place, [ORIGIN_LIVE, `--glob=${UNDONE}*`])).flatMap(row => row.work ?? [])
    const there = await held(place, works)

    if (failed(there)) return there

    const done = [ORIGIN_LIVE, ORIGIN_UPSTREAM, ...gone.map(one => one.commit), ...there]
    const out = await git(place, ['rev-list', '--stdin'], { stdin: `${[...commits, ...done.map(name => `^${name}`)].join('\n')}\n` })
    const open = new Set(out.stdout.split(/\r?\n/))

    return out.code === 0 ? commits.filter(commit => open.has(commit)) : commits
  }

  /** Keeps a commit under `<prefix><n>`, unless one of those names it already. `from`: a branch that ends in the same step. */
  async function keep(place: Place, commit: string, prefix: string, from?: string): Promise<Failure | undefined> {
    const there = await refs(place, [prefix.startsWith(LEFT) ? LEFT : prefix])

    if (failed(there)) return there

    const taken = there.flatMap(one => (one.name.startsWith(prefix) ? [Number(one.name.slice(prefix.length)) || 0] : []))
    const steps = [...(there.some(one => one.commit === commit) ? [] : [`create ${prefix}${Math.max(0, ...taken) + 1} ${commit}`]), ...(from === undefined ? [] : [`delete ${from} ${commit}`])]

    return steps.length === 0 ? undefined : move(place, steps)
  }

  /** Whether git is in the middle of moving commits: its own folders for that are there. */
  async function isRebasing(place: Place): Promise<boolean> {
    return (await sys.real(join(place.dir, 'rebase-merge'))) !== undefined || (await sys.real(join(place.dir, 'rebase-apply'))) !== undefined
  }

  /** Whether several commits were to be picked (or reverted) and some are still to come. */
  async function isPicking(place: Place): Promise<boolean> {
    return (await sys.real(join(place.dir, 'sequencer'))) !== undefined
  }

  /** The other versions git is joining to HEAD at the moment: by a merge, a cherry-pick or a revert that is not committed. */
  async function joining(place: Place): Promise<string[]> {
    const found: string[] = []

    for (const name of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD']) if ((await sys.real(join(place.dir, name))) !== undefined) found.push(name)

    return found
  }

  /** The files a stopped merge names as conflicts and that still hold more marks than either side had. */
  async function stuck(place: Place): Promise<string[] | Failure> {
    const other = await joining(place)
    // A model that ran `git add` has told git the conflict is solved; git's message still names the files.
    const named = other.length === 0 ? [] : conflictsNamed(await sys.read(join(place.dir, 'MERGE_MSG')))
    const open = await unmerged(place)

    if (failed(open)) return open

    const names = [...new Set([...open, ...named])]

    return marked(place, names.map(name => ({ name, sides: ['HEAD', ...other] })))
  }

  /** Of these files, those with more conflict marks than any of the versions they were joined from: a text may hold such lines and mean them. */
  async function marked(place: Place, files: { name: string; sides: string[] }[]): Promise<string[]> {
    const found = new Set<string>()

    for (const { name, sides } of files) {
      const marks = found.has(name) ? 0 : marksIn((await sys.read(join(place.work, name))) ?? '')
      let meant = 0

      if (marks > 0) for (const side of sides) meant = Math.max(meant, marksIn((await git(place, ['cat-file', 'blob', `${side}:${name}`])).stdout))
      if (marks > meant) found.add(name)
    }

    return [...found]
  }

  /** The commit a session that ended right after it had made these files' own: a second one would only stand beside it. */
  async function savedBefore(place: Place, tree: string, head: string | undefined, prefix: string): Promise<string | undefined> {
    const there = await refs(place, ['--sort=-committerdate', prefix.startsWith(LEFT) ? LEFT : prefix])
    const last = failed(there) ? undefined : there.find(one => one.name.startsWith(prefix))?.commit

    if (last === undefined || (await line(place, ['rev-parse', `${last}^{tree}`])) !== tree) return undefined

    return head === undefined || (await isIn(place, head, last)) ? last : undefined
  }

  /** Keeps what lies in the clone and nobody released, below `prefix`: its files as they are now, and commits no branch of that kind holds. */
  async function putAway(place: Place, prefix: string): Promise<Failure | undefined> {
    const head = await commitAt(place, 'HEAD')
    const work = await commitAt(place, WORK)
    const conflicts = await stuck(place)

    if (failed(conflicts)) return conflicts

    const added = await addAll(place)

    if (failed(added)) return added

    const tree = await line(place, ['write-tree'])
    // A clone that never had a commit is compared with `live`: its files may be all there is of somebody's work.
    const from = head ?? ORIGIN_LIVE
    const before = await line(place, ['rev-parse', `${from}^{tree}`])
    const isEmpty = head === undefined && (await git(place, ['ls-files', '--cached'])).stdout === ''

    if (typeof tree !== 'string') return tree
    if (typeof before !== 'string') return before

    let now = head

    if (tree !== before && !isEmpty) {
      const saved = (await savedBefore(place, tree, head, prefix)) ?? (await commitTree(place, tree, [await commitAt(place, from), await commitAt(place, 'MERGE_HEAD')].filter(isCommit), leftText(conflicts)))

      if (typeof saved !== 'string') return saved

      now = saved
    }

    // `work` stands apart from what is checked out when a model made a branch of its own, or was stopped in the middle
    // of moving its commits. Then `work` is the whole of them. The better one is kept last, so it is the newest.
    const apart = work === undefined || (now !== undefined && (await isIn(place, work, now))) ? undefined : work
    const tips = ((await isRebasing(place)) ? [now, apart] : [apart, now]).filter(isCommit)
    const open = await unreleased(place, tips)

    if (failed(open)) return open

    for (const commit of open) {
      const kept = await keep(place, commit, prefix)

      if (kept !== undefined) return kept
    }

    return undefined
  }

  /** The `left/` branches with work nobody released, newest first. */
  async function leftOpen(place: Place): Promise<{ name: string; commit: string }[] | Failure> {
    const all = await refs(place, ['--sort=-committerdate', LEFT])

    if (failed(all)) return all

    const open = await unreleased(place, all.map(one => one.commit))

    return failed(open) ? open : all.filter(one => open.includes(one.commit))
  }

  /** Puts `work` and the files on a commit. What lies there is kept by then; an ignored file stays where it is. */
  async function startFrom(place: Place, commit: string): Promise<Failure | undefined> {
    if (await isRebasing(place)) await git(place, ['rebase', '--quit'])
    if (await isPicking(place)) await git(place, ['cherry-pick', '--quit'])

    const before = await readied(place, true)

    if (failed(before)) return before

    const out = await git(place, [...CHECKOUT, '-f', '-B', 'work', commit], { timeoutMs: WRITE_MS })

    return out.code === 0 ? undefined : failure(out)
  }

  /**
   * Takes what can still be read out of the clones that were moved aside (`setAside`): their `left/` branches, and their
   * files as unfinished work of the wish they were for. The folders stay as they are, but for their settings and a file
   * that says it is done.
   */
  async function salvage(place: Place): Promise<void> {
    const [folder, name] = [dirname(place.work), `${basename(place.work)}-broken-`]

    for (const entry of await sys.list(folder)) {
      const old = placeOf(join(folder, entry.name))
      // Not in its git folder: that may be a link to somebody else's.
      const done = join(old.work, '.crew-taken')

      if (entry.kind !== 'dir' || !entry.name.startsWith(name) || (await sys.real(done)) !== undefined) continue

      const failure = await takeOver(place, old)

      if (failure !== undefined) sys.log(`not all of the work in ${old.work} could be taken over: ${failure.error}`)

      await sys.write(done, '')
    }
  }

  async function takeOver(place: Place, old: Place): Promise<Failure | undefined> {
    const quiet = ['fetch', '-q', '--no-tags', '--no-write-fetch-head', '--no-auto-maintenance', '--no-recurse-submodules', old.dir]
    let branches: ExecEnd | undefined
    let head: string | undefined
    let wish = ''

    // Of a git folder that is not its own nothing is read: there are the files alone.
    if ((await gitFolder(old)) === 'own') {
      await settle(old)
      // What it lost of the versions the store has too is found there: without that, git reads nothing that rests on them.
      await sys.write(join(old.dir, 'objects', 'info', 'alternates'), `${store.replace(/\\/g, isWindowsHome(home) ? '/' : '\\')}/objects\n`)
      branches = await git(place, [...quiet, `+${LEFT}*:${LEFT}*`])
      head = await commitAt(old, 'HEAD')
      wish = (await sys.read(join(old.dir, 'crew-wish'))) ?? ''
    }

    const fetched = head === undefined ? undefined : await git(place, [...quiet, head])
    const parent = (fetched?.code === 0 ? head : undefined) ?? (await commitAt(place, ORIGIN_LIVE))

    if (parent === undefined) return { error: 'the live version could not be read' }

    const tree = await withIndex(async index => {
      const files: Place = { ...place, work: old.work, index }
      const read = await git(files, ['read-tree', parent])
      const added = read.code === 0 ? await addAll(files) : failure(read)

      return failed(added) ? added : line(files, ['write-tree'])
    })

    if (typeof tree !== 'string') return tree

    const isAsBefore = tree === (await line(place, ['rev-parse', `${parent}^{tree}`]))
    const saved = isAsBefore ? parent : await commitTree(place, tree, [parent], leftText([]))

    if (typeof saved !== 'string') return saved

    const open = await unreleased(place, [saved])

    if (failed(open)) return open

    const kept = open.length === 0 ? undefined : await keep(place, saved, `${LEFT}${leftLabel(wish)}-`)

    return kept ?? (branches === undefined || branches.code === 0 ? undefined : failure(branches))
  }

  /** Copies the engine's declarations. `to`: a folder in the clone that is theirs alone; a link there goes first, or it would be written through. */
  async function copyTypes(from: string, to: string, depth = 0): Promise<void> {
    if (depth > 6) return

    for (const entry of await sys.list(to)) if (entry.kind === 'other') await sys.remove(join(to, entry.name))

    for (const entry of await sys.list(from)) {
      if (entry.kind === 'dir') await copyTypes(join(from, entry.name), join(to, entry.name), depth + 1)

      const text = entry.kind === 'file' ? await sys.read(join(from, entry.name)) : undefined

      if (text !== undefined) await writeWhen(join(to, entry.name), text)
    }
  }

  /** Why git cannot work with a clone, after the two repairs that lose nothing; undefined when it can. */
  async function unhealthy(place: Place): Promise<Failure | undefined> {
    // One question that reads the settings, HEAD, the index and the commit under it.
    const ask = (): Promise<ExecEnd> => git(place, ['--no-optional-locks', 'status', '--porcelain', '--ignore-submodules=all', '-z'])
    let out = await ask()

    if (out.code === -1) return failure(out)

    if ((await commitAt(place, 'HEAD')) === undefined) {
      // No commit and no file of the branch: a clone that is only being made.
      if ((await sys.real(join(place.dir, ...WORK.split('/')))) === undefined) return out.code === 0 ? undefined : failure(out)

      const last = await restored(place, WORK)

      if (typeof last !== 'string') return last ?? { error: 'its branch names no commit' }

      out = await ask()
    }

    if (out.code > 0) {
      // The index only says what is known of the files: it is made anew from the commit, and the files stay.
      await sys.remove(join(place.dir, 'index'))
      await git(place, ['read-tree', 'HEAD'])
      out = await ask()
    }

    return out.code === 0 ? undefined : failure(out)
  }

  async function unfinished(folder: string): Promise<boolean | undefined> {
    for (const entry of await sys.list(dirname(folder))) if (entry.kind === 'dir' && entry.name.startsWith(`${basename(folder)}-broken-`) && (await sys.real(join(dirname(folder), entry.name, '.crew-taken'))) === undefined) return true

    const place = placeOf(folder)

    if ((await sys.real(folder)) === undefined) return false
    if ((await gitFolder(place)) !== 'own') return undefined

    await settle(place)
    // What was released since the clone last asked is no unfinished work.
    await fetchStore(place)

    const out = await git(place, ['--no-optional-locks', 'status', '--porcelain', '--ignore-submodules=all', '-z'])
    const head = await commitAt(place, 'HEAD')
    // Every branch: a model may have made one of its own.
    const tips = await refs(place, ['refs/heads/'])

    if (out.code !== 0 || failed(tips)) return undefined
    if (out.stdout !== '') return true

    const open = await unreleased(place, [...new Set([...(head === undefined ? [] : [head]), ...tips.map(one => one.commit)])])

    return failed(open) ? undefined : open.length > 0
  }

  async function cloneOnce(folder: string, opts: { wish: string; types?: string }): Promise<{ left: string[] } | Failure> {
    if ((await branchFile(LIVE)) === undefined) return { error: NOT_READY }

    const place = placeOf(folder)
    const why = (await gitFolder(place)) === 'other' ? { error: 'its .git is not a folder of its own' } : ((await makeRepo(place, 0)) ?? (await unhealthy(place)))

    if (why !== undefined) {
      if (why.again === true || why.silent === true) return why
      if (!(await setAside(folder))) return { error: `the clone in ${folder} cannot be read and could not be moved away: ${why.error}` }

      sys.log(`the clone in ${folder} could not be read and was moved aside: ${why.error}`)

      const made = await makeRepo(place, 0)

      if (made !== undefined) return made
    }

    const fetched = await fetchStore(place)

    if (fetched !== undefined) return fetched

    const wishFile = join(place.dir, 'crew-wish')
    const last = (await sys.read(wishFile))?.trim() ?? ''
    const wish = wishLine(opts.wish)
    const isNew = (await commitAt(place, 'HEAD')) === undefined
    const isOther = isNew || wish !== last

    if (isNew) await salvage(place)

    if (isOther) {
      const kept = await putAway(place, last === MOVING ? PAST : `${LEFT}${leftLabel(last)}-`)

      if (kept !== undefined) return kept

      await sys.write(wishFile, `${MOVING}\n`)
    }

    const open = await leftOpen(place)

    if (failed(open)) return open

    let own: { name: string; commit: string } | undefined

    if (isOther) {
      own = open.filter(one => leftParts(one.name).label === leftLabel(wish)).sort((a, b) => leftParts(b.name).n - leftParts(a.name).n)[0]

      const started = await startFrom(place, own?.commit ?? ORIGIN_LIVE)

      if (started !== undefined) return started

      await sys.write(wishFile, `${wish}\n`)

      // `work` holds it from here on. Under its old name it would be begun with again after this wish was released.
      if (own !== undefined) await keep(place, own.commit, PAST, own.name)
    }

    if (opts.types !== undefined) {
      const manifest = join(folder, '.claude-plugin')
      const [at, work] = [await sys.real(manifest), await sys.real(folder)]

      if (at === undefined || key(at.path) === key(join(work?.path ?? folder, '.claude-plugin'))) {
        // No version has a link here, and which names a disk takes for `types` is the disk's to say.
        for (const entry of await sys.list(manifest)) if (entry.kind === 'other') await sys.remove(join(manifest, entry.name))

        await copyTypes(opts.types, join(manifest, 'types'))
      }
    }

    return { left: open.filter(one => one !== own).map(one => one.name.slice('refs/heads/'.length)) }
  }

  /** Makes the clone's commit readable from the store, for the checks and for the release. */
  async function offer(place: Place, commit: string): Promise<Failure | undefined> {
    const now = await sys.now()
    const old = await refs(STORE, [TRIED])
    const out = await git(STORE, ['fetch', '-q', '--no-tags', '--no-write-fetch-head', '--no-auto-maintenance', '--no-recurse-submodules', place.dir, `+${commit}:${TRIED}${now}-${uuid().slice(0, 8)}`], { timeoutMs: WRITE_MS })

    if (out.code !== 0) return failure(out)

    const stale = failed(old) ? [] : old.filter(one => !(now - Number(one.name.slice(TRIED.length).split('-')[0]) < TRIED_MS))

    if (stale.length > 0) await move(STORE, stale.map(one => `delete ${one.name}`))

    return undefined
  }

  // What a commit of a clone holds is asked in the store, once the commit was offered there: by the store's branches and
  // its own copy of the objects. The clone's names for the same (`origin/live`, `refs/undone/`) are a model's to move.

  /** The delivered commit a version brings in, when `live` does not have it. */
  async function bringsIn(head: string, live: string): Promise<string | undefined> {
    const found = await line(STORE, ['merge-base', head, UPSTREAM])

    return typeof found === 'string' && isCommit(found) && !(await isIn(STORE, found, live)) ? found : undefined
  }

  /**
   * Whether the clone's own commits have a merge of exactly this delivered version, told by the words git gives such a
   * merge; one of `live`, which was that version once, has others. A model can write those words too, so a version that
   * came in is named in the change's line (`noteText`).
   */
  async function isMergedByHand(update: string, head: string, live: string): Promise<boolean> {
    const words = ["^Merge remote-tracking branch 'origin/upstream'", `^Merge commit '${update}'`]
    const out = await git(STORE, ['log', '--merges', '--format=%P', ...words.map(one => `--grep=${one}`), head, '--not', live, '--'])

    return out.code === 0 && out.stdout.split(/\r?\n/).some(parents => parents.split(' ').slice(1).includes(update))
  }

  /**
   * The change he took back that the clone's work still holds, the last of several, and the commit to take out for it:
   * the released one, or the clone's own one it was made of, in a clone that never got to the released one.
   */
  async function heldUndone(head: string, live: string): Promise<{ row: LogRow; commit: string } | undefined | Failure> {
    const gone = await refs(STORE, [`--no-merged=${live}`, UNDONE])

    if (failed(gone)) return gone
    if (gone.length === 0) return undefined

    const rows = await log(STORE, ['--no-walk', ...gone.map(one => one.commit)])

    if (rows.length !== new Set(gone.map(one => one.commit)).size) return { error: 'what was taken back could not be read' }

    const walked = await git(STORE, ['rev-list', head, '--not', live, '--'])
    const ahead = new Set(walked.stdout.split(/\r?\n/))

    if (walked.code !== 0) return failure(walked)

    // A delivered version he took back comes again inside a newer one, or by a merge the model made of it for him.
    const update = await bringsIn(head, live)
    const comes = update !== undefined && (!(await takenBack(update, live)) || (await isMergedByHand(update, head, live))) ? update : undefined
    const mine = new Map<string, LogRow>()

    for (const row of rows) {
      const commit = [row.commit, row.work].find(one => one !== undefined && ahead.has(one))

      if (commit !== undefined && !(comes !== undefined && (await isIn(STORE, commit, comes)))) mine.set(commit, row)
    }

    if (mine.size === 0) return undefined

    const last = await line(STORE, ['merge-base', '--independent', ...mine.keys()])
    const row = typeof last === 'string' ? mine.get(last) : undefined

    return typeof last === 'string' && row !== undefined ? { row, commit: last } : { error: 'a change that was taken back could not be read' }
  }

  async function candidateOnce(folder: string, note: string): Promise<Candidate | 'same' | { refused: string } | Failure> {
    const place = placeOf(folder)

    if ((await branchFile(LIVE)) === undefined) return { error: NOT_READY }
    if ((await gitFolder(place)) !== 'own') return { error: `there is no clone of Crew in ${folder}` }

    const made = await makeRepo(place, LOCK_MS)

    if (made !== undefined) return made

    if ((await commitAt(place, 'HEAD')) === undefined) return { error: `there is no clone of Crew in ${folder}` }
    if (await isRebasing(place)) return { refused: 'a rebase in the clone is not finished. Solve what it names, run git rebase --continue until it is done, then call release again.' }
    if (await isPicking(place)) return { refused: 'a cherry-pick in the clone is not finished. Run git cherry-pick --continue until it is done, then call release again.' }

    // What lay in a conflict now, and what did in a commit of the clone: a model may have committed the marks, and work
    // that was put away in the middle of a merge holds them.
    const own = await git(place, ['log', '--cc', '--name-only', JOINED_FORMAT, 'HEAD', '--not', ORIGIN_LIVE, ORIGIN_UPSTREAM, '--'])
    const open = await stuck(place)

    if (own.code !== 0) return failure(own)
    if (failed(open)) return open

    const marks = [...new Set([...open, ...(await marked(place, joinedFiles(own.stdout)))])]

    if (marks.length > 0) return { refused: `conflict marks are left in: ${marks.join(', ')}. Solve them, then call release again.` }

    const isJoining = (await joining(place)).length > 0
    const inner = await addAll(place)

    if (failed(inner)) return inner
    if (inner.length > 0) return { refused: `a git repository of its own lies in the clone, and its files would be missing: ${inner.join(', ')}. Remove it, or only its .git, then call release again.` }

    if (isJoining || (await git(place, ['diff', '--cached', '--quiet', '--no-ext-diff', '--ignore-submodules=dirty'])).code !== 0) {
      // A merge keeps git's own words about it below the note: they say what was merged. A cherry-pick that brings
      // nothing is ended by an empty commit; git would wait for a word about it.
      const words = (await sys.real(join(place.dir, 'MERGE_HEAD'))) === undefined ? '' : `\n${(await sys.read(join(place.dir, 'MERGE_MSG'))) ?? ''}`
      const done = await git(place, ['commit', '-q', '--allow-empty', '--no-verify', '--no-gpg-sign', '--cleanup=verbatim', '-F', '-'], { stdin: `${note}\n${words}` })

      if (done.code !== 0) return failure(done)
    }

    const fetched = await fetchStore(place)
    // Read after the clone got the store's branches: what it merges below is this one, or the step is done again.
    const live = await branchFile(LIVE)
    let head = await commitAt(place, 'HEAD')

    if (fetched !== undefined) return fetched
    if (live === undefined || head === undefined) return { error: 'the clone could not be read' }

    for (let joined = false; ; joined = true) {
      const undone = (await offer(place, head)) ?? (await heldUndone(head, live))

      if (undone !== undefined) return failed(undone) ? undone : { refused: undoneText(undone.commit, undone.row) }
      if (await isIn(STORE, live, head)) break
      if (joined) return { error: 'another version went live meanwhile', again: true }

      // A clone from before the store was lost and made anew has no commit in common with it, and its work counts.
      const out = await git(place, ['merge', '-q', '--ff', '--no-edit', '--allow-unrelated-histories', '-m', 'the version that is live', ORIGIN_LIVE], { timeoutMs: WRITE_MS })
      const files = out.code === 0 ? [] : await unmerged(place)

      if (failed(files)) return files
      if (files.length > 0) return { refused: conflictText(files) }
      if (out.code !== 0) return failure(out)

      head = (await commitAt(place, 'HEAD')) ?? head
    }

    const update = await bringsIn(head, live)
    const from = [live, ...(update === undefined ? [] : [update])]
    const touched = await differ(update ?? live, head, FIXED_PATHS)

    if ('error' in touched) return touched

    if (touched.length > 0) {
      // A delivered version that comes back as a cherry-pick brings its own with it, and is no parent then.
      const known = await refs(STORE, [LIVE, UPSTREAM, UNDONE])

      if (failed(known)) return known

      let isKnown = false

      for (const one of known) {
        const list = isKnown ? [] : await differ(one.commit, head, FIXED_PATHS)

        if ('error' in list) return list
        // One version's, all of them: a file of the one beside a file of the other was never run by anybody.
        if (list.length === 0) isKnown = true
      }

      if (!isKnown) return { refused: fixedText(touched, update ?? 'origin/live') }
    }

    const tree = await line(STORE, ['rev-parse', `${head}^{tree}`])
    const same = await line(STORE, ['rev-parse', `${live}^{tree}`])

    if (typeof tree !== 'string') return tree
    if (tree === same && update === undefined) return 'same'

    return { folder, commit: head, tree, base: live, ...(update === undefined ? {} : { update }), note, safety: await safetyOf(head, from) }
  }

  async function mergedOnce(folder: string): Promise<Candidate | { conflicts: string[] } | 'nothing' | Failure> {
    const [live, upstream] = [await branchFile(LIVE), await branchFile(UPSTREAM)]

    if (live === undefined || upstream === undefined) return { error: NOT_READY }
    if ((await isIn(STORE, upstream, live)) || (await takenBack(upstream, live))) return 'nothing'
    // Only what this call made may be written over by the checkout below.
    if ((await sys.real(folder)) !== undefined) return { error: `${folder} is there already` }

    const place = placeOf(folder)
    const note = (await rowOf(STORE, upstream))?.note
    const ready = (await makeRepo(place, 0)) ?? (await fetchStore(place))

    if (ready !== undefined) return { error: ready.error }
    if (note === undefined) return { error: 'the delivered version could not be read' }

    const out = await git(place, [...CHECKOUT, '-B', 'work', live], { timeoutMs: WRITE_MS })

    if (out.code !== 0) return { error: failure(out).error }

    const joined = await git(place, ['merge', '-q', '--no-ff', '--no-edit', '-m', note, upstream], { timeoutMs: WRITE_MS })
    const conflicts = joined.code === 0 ? [] : await unmerged(place)

    if (failed(conflicts)) return conflicts
    if (conflicts.length > 0) return { conflicts }
    if (joined.code !== 0) return { error: failure(joined).error }

    const commit = await commitAt(place, 'HEAD')
    const tree = await line(place, ['rev-parse', 'HEAD^{tree}'])

    if (commit === undefined || typeof tree !== 'string') return { error: 'the merged version could not be read' }

    const offered = await offer(place, commit)

    return offered === undefined ? { folder, commit, tree, base: live, update: upstream, note, safety: false, clean: true } : { error: offered.error }
  }

  /** Puts the clone's branch on the commit that was released. Its files are those already; what was changed meanwhile stays as an uncommitted change. */
  async function follow(candidate: Candidate, commit: string): Promise<Failure | undefined> {
    const place = placeOf(candidate.folder)

    if ((await gitFolder(place)) !== 'own') return { error: 'its .git is not a folder of its own' }

    // The checks took their time, and the clone is a model's all the while: its settings are put back once more.
    const fetched = (await makeRepo(place, LOCK_MS)) ?? (await fetchStore(place))

    if (fetched !== undefined) return fetched
    if ((await commitAt(place, 'HEAD')) !== candidate.commit) return { error: 'the clone has moved on' }

    const work = await commitAt(place, WORK)

    if (work !== undefined && !(await isIn(place, work, candidate.commit))) {
      const open = await unreleased(place, [work])
      const kept = failed(open) ? open : open.length === 0 ? undefined : await keep(place, work, `${LEFT}work-`)

      if (kept !== undefined) return kept
    }

    const out = await git(place, [...CHECKOUT, '-B', 'work', commit], { timeoutMs: WRITE_MS })

    return out.code === 0 ? undefined : failure(out)
  }

  return {
    home,

    live: () => branchFile(LIVE),

    upstream: () => branchFile(UPSTREAM),

    prepare: from => repeat(() => prepareOnce(from)),

    fill: async (commit, folder) => {
      try {
        // Git starts in the folder it writes, and only a file makes a folder.
        const mark = join(folder, '.filling')

        await sys.write(mark, '')

        const reason = await withIndex(async index => {
          const place: Place = { dir: store, work: folder, index }
          const read = await git(place, ['read-tree', `${commit}^{tree}`])

          if (read.code !== 0) return failure(read).error

          const out = await git(place, ['checkout-index', '-a', '-f', '-u'], { timeoutMs: WRITE_MS })

          if (out.code !== 0) return failure(out).error

          // Not every git ends with a failure when one file could not be written.
          const lost = await git(place, ['diff-files', '--name-only'])

          return lost.code !== 0 ? failure(lost).error : lost.stdout === '' ? undefined : `not written: ${lost.stdout.split(/\r?\n/)[0] ?? ''}`
        })

        await sys.remove(mark)

        return reason
      } catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    },

    change: async commit => {
      const row = await rowOf(STORE, commit)

      return row === undefined ? undefined : changeOf(row)
    },

    version: async commit => {
      const tree = isCommit(commit) ? await line(STORE, ['rev-parse', '--verify', '--quiet', `${commit}^{tree}`]) : ''

      return typeof tree === 'string' && isCommit(tree) ? { commit, tree } : undefined
    },

    changes: async () => {
      const live = await branchFile(LIVE)

      return live === undefined ? [] : (await log(STORE, ['--first-parent', live])).map(changeOf)
    },

    back: async (over = []) => {
      const got = await takeOff(over)

      return !failed(got) && got.removed.length === 0 ? 'original' : got
    },

    last: async (over = []) => {
      const [live, upstream] = [await branchFile(LIVE), await branchFile(UPSTREAM)]
      const { rows, to }: { rows: LogRow[]; to?: string } = live === undefined || upstream === undefined ? { rows: [] } : await leaving(live, upstream, over)
      const at = to === undefined ? undefined : await rowOf(STORE, to)

      return at === undefined ? undefined : { removed: rows.map(changeOf), to: changeOf(at) }
    },

    undone: async () => {
      const kept = await refs(STORE, [UNDONE])

      if (failed(kept)) return undefined
      if (kept.length === 0) return []

      const rows = await log(STORE, ['--no-walk', ...kept.map(one => one.commit)])

      if (rows.length === 0) return undefined

      const number = (row: LogRow): number => Math.max(...kept.filter(one => one.commit === row.commit).map(one => Number(one.name.slice(UNDONE.length)) || 0))

      return rows.sort((a, b) => number(b) - number(a)).map(changeOf)
    },

    stands: async () => {
      const [live, upstream] = [await branchFile(LIVE), await branchFile(UPSTREAM)]
      const on = live === undefined || upstream === undefined ? undefined : await line(STORE, ['merge-base', live, upstream])
      const row = on === undefined || typeof on === 'object' ? undefined : await rowOf(STORE, on)

      if (live === undefined || upstream === undefined || row === undefined) return undefined
      if (row.commit === upstream) return { on: changeOf(row) }

      return { on: changeOf(row), waits: { version: (await rowOf(STORE, upstream))?.update ?? '', back: await takenBack(upstream, live) } }
    },

    backTo: async id => {
      if (!isCommitStart(id)) return { error: `${id} is no version` }

      const got = await goBack(id)

      return typeof got === 'string' || failed(got) ? got : got.removed.length === 0 ? 'there' : got
    },

    backToDelivered: async () => {
      const before = await branchFile(LIVE)
      const got = await repeat(goToDelivered)

      return failed(got) ? { error: got.error } : got.live === before ? 'there' : got
    },

    line: async (from, to) => {
      if (!isCommitStart(from) || !isCommitStart(to)) return undefined

      const [old, next] = [await log(STORE, ['--first-parent', from]), await log(STORE, ['--first-parent', to])]
      const without = (rows: LogRow[], other: LogRow[]): Change[] => rows.filter(row => !other.some(one => one.commit === row.commit)).map(changeOf)

      return old.length === 0 || next.length === 0 ? undefined : { added: without(next, old), removed: without(old, next) }
    },

    clone: (folder, opts) => repeat(() => cloneOnce(folder, opts)),

    unfinished: folder => unfinished(folder).catch(() => undefined),

    candidate: async (folder, note) => {
      const wrong = noteError(note)

      if (wrong !== undefined) return { refused: wrong }

      const got = await repeat(() => candidateOnce(folder, note.trim()))

      return typeof got !== 'string' && failed(got) ? { refused: `git could not do it: ${got.error}` } : got
    },

    merged: folder => repeat(() => mergedOnce(folder)),

    release: async (candidate, facts) => {
      const { base, tree, update, commit: tried } = candidate
      const removed = candidate.clean === true ? 0 : facts.removed
      const version = update === undefined ? undefined : (await rowOf(STORE, update))?.update
      const moved = { refused: 'Crew\u2019s code moved on meanwhile: call release again.' }

      const message = changeMessage({ note: candidate.note, removed, safety: candidate.safety, ...(version === undefined ? {} : { update: version }), ...(facts.wish === undefined ? {} : { wish: facts.wish }), ...(candidate.clean === true ? {} : { work: tried }) })
      const got = await repeat(async (): Promise<string | Failure> => {
        if ((await branchFile(LIVE)) !== base) return { error: 'moved on' }

        const made = await commitTree(STORE, tree, [base, ...(update === undefined ? [] : [update])], message)

        return typeof made === 'string' ? ((await move(STORE, [`update ${LIVE} ${made} ${base}`])) ?? made) : made
      })

      if (typeof got !== 'string') return (await branchFile(LIVE)) === base ? { refused: `git could not do it: ${got.error}` } : moved

      const row = await rowOf(STORE, got)
      const done = await refs(STORE, [TRIED])
      const gone = failed(done) ? [] : done.filter(one => one.commit === tried)

      if (gone.length > 0) await move(STORE, gone.map(one => `delete ${one.name}`))

      // It is released, whatever becomes of the clone: a clone that stays behind is merged at the next release.
      const behind = candidate.clean === true ? undefined : await follow(candidate, got).catch((error: unknown): Failure => ({ error: String(error) }))

      if (behind !== undefined) sys.log(`the clone was not moved to the released version: ${behind.error}`)

      const change: Change = row === undefined ? { commit: got, at: await sys.now(), note: candidate.note, removed, safety: candidate.safety, ...(version === undefined ? {} : { update: version }) } : changeOf(row)

      return { commit: got, change }
    },
  }
}
