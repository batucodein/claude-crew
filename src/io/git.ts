// Git, as the office asks it about the boss's repos: which repo a hired folder lies in, the copy a member works in
// (a worktree of that repo), what the copy lacks, and one file copied into it. Every call is one command through
// `Sys.exec`: no shell, an argument per word. The texts git answers are read in src/core/copies.ts.
//
// The engine runs git with the repo's hooks off, so no hook of the boss's repo runs for a command of the office.
// Nothing here is fast enough to stand under the office's mutex: the callers run it outside (docs/HOST.md).

import { branchPrefix, changedCount, copied, copyArgv, gitError, homeBranch, parseBranches, parseLocate, parseStatus, parseTrees, parseUnsaved, parseUntracked, sourceOf, standing } from '../core/copies'
import type { Tree } from '../core/copies'
import { gitDirOf, parseHead } from '../core/head'
import type { Head } from '../core/head'
import { isUnder, join, key } from '../core/paths'
import { OWN_CLONE } from '../core/remove'
import type { Kept } from '../core/remove'
import type { Sys } from '../core/types'
import { statusCount } from '../core/window'
import { isWindowsHome } from './claude'
import { realOf } from './real'

const GIT = 'git'

/** What a checkout may take: the engine's longest. A big repo on Windows is read file by file by the virus scanner. */
const ADD_MS = 600_000

/** Git could not be started at all. */
const NO_GIT = 'git was not found: install Git for Windows or put it on PATH'
/** `rev-parse --path-format` came with git 2.31; an older one answers something else. */
const OLD_GIT = 'git 2.31 or newer is needed'

/**
 * In front of every command here that looks through a working tree or writes one (`status`, `ls-files`, `worktree
 * add`). Git asks a program what changed in a folder when its settings name one (`core.fsmonitor`), and each of these
 * three starts it (measured); a member's copy shares those settings with the boss's own folder. With this word git looks
 * for itself, starts nothing, and leaves no watcher behind that holds a copy's folder open.
 */
const LOOK = ['-c', 'core.fsmonitor=false']

type Out = { code: number; stdout: string; stderr: string }

function git(sys: Sys, folder: string, words: string[], timeoutMs?: number): Promise<Out> {
  return sys.exec([GIT, '-C', folder, ...words], timeoutMs === undefined ? undefined : { timeoutMs })
}

/**
 * Why a command that did not run (code -1) did not: git is not on this machine, or the engine ended the command at
 * its time limit, and then its own line says so. `Sys.exec` answers -1 for both; one more question tells them apart.
 */
async function unrun(sys: Sys, out: Out): Promise<string> {
  return (await sys.exec([GIT, '--version'])).code === 0 ? gitError(out) : NO_GIT
}

/**
 * Two spellings of one folder: git writes `C:/x` where the office writes `C:\x`, a Mac's disk does not tell letter
 * case apart, and git on a Mac names a folder with its accents composed (`ç` as one character) whichever way the
 * office's own path spells them.
 */
export function sameFolder(a: string, b: string): boolean {
  const form = (path: string): string => key(path).normalize('NFC').toLowerCase()

  return form(a) === form(b)
}

/** Whether a folder is another one or lies below it, in the spellings `sameFolder` takes for one. */
function insideFolder(parent: string, child: string): boolean {
  const form = (path: string): string => key(path).normalize('NFC').toLowerCase()

  return isUnder(form(parent), form(child))
}

/**
 * Which repo a folder lies in (design E24 step 1): the working tree that holds it (`top`), its path inside that tree
 * (`owns`, `''` for the top itself) and the repo's main working tree (`source`). `error`: git's own first line, that
 * git was not found, or the engine's line when git took too long.
 */
export async function locate(sys: Sys, folder: string): Promise<{ top: string; owns: string; source: string } | { error: string }> {
  const out = await git(sys, folder, ['rev-parse', '--path-format=absolute', '--show-toplevel', '--show-prefix', '--git-common-dir'])

  if (out.code === -1) return { error: await unrun(sys, out) }
  if (out.code !== 0) return { error: gitError(out) }

  const at = parseLocate(out.stdout)

  return at === undefined ? { error: OLD_GIT } : { top: at.top, owns: at.owns, source: sourceOf(at.top, at.common) }
}

/**
 * Whether a worktree would hold what was hired (design E24 step 3): `none` when the repo has no commit yet, `path`
 * when the hired path is not in the commit its folder stands at. A worktree holds committed files only. `error`:
 * git did not run, so nothing is known (a git that is only slow is not a repo without a commit).
 */
export async function uncommitted(sys: Sys, top: string, owns: string): Promise<'none' | 'path' | { error: string } | undefined> {
  const tree = await git(sys, top, ['cat-file', '-e', 'HEAD^{tree}'])

  if (tree.code === -1) return { error: await unrun(sys, tree) }
  if (tree.code !== 0) return 'none'
  if (owns === '') return undefined

  const path = await git(sys, top, ['cat-file', '-e', `HEAD:${owns}`])

  if (path.code === -1) return { error: await unrun(sys, path) }

  return path.code === 0 ? undefined : 'path'
}

/** The branch a working tree has checked out; `''` when it stands on none. */
export async function branchOf(sys: Sys, top: string): Promise<string> {
  const out = await git(sys, top, ['symbolic-ref', '-q', '--short', 'HEAD'])

  return out.code === 0 ? out.stdout.trim() : ''
}

/**
 * The address of a working tree's remote: of `origin`, else of the first one there is; undefined without one, and where
 * git does not answer. One question, with the boss's own rewrites of addresses applied. The address may hold a password:
 * the caller reads the server off it (`hostOf`) and keeps nothing else.
 */
export async function remoteOf(sys: Sys, folder: string): Promise<string | undefined> {
  const out = await git(sys, folder, ['remote', '-v'], 5000)
  // `<name>\t<address> (fetch)`; a partial clone has its filter in brackets behind that.
  const rows = out.code !== 0 ? [] : out.stdout.split('\n').flatMap(line => {
    const row = /^([^\t]+)\t(.+) \(fetch\)/.exec(line)

    return row === null ? [] : [{ name: row[1], address: row[2] }]
  })

  return (rows.find(row => row.name === 'origin') ?? rows[0])?.address
}

/**
 * Git's words about a working tree after a turn that changed something in a member's own window (design E21): the
 * branch (`''` on none), the short commit, and how many entries `git status --porcelain` lists. Undefined when git
 * does not answer for the folder: the words are then left out. Three short commands, 5 s each at most.
 */
export async function wordsOf(sys: Sys, folder: string): Promise<{ branch: string; commit: string; files: number } | undefined> {
  const status = await git(sys, folder, [...LOOK, '--no-optional-locks', 'status', '--porcelain', '-z'], 5000)

  if (status.code !== 0) return undefined

  const commit = await git(sys, folder, ['rev-parse', '--short', 'HEAD'], 5000)
  const branch = await git(sys, folder, ['symbolic-ref', '-q', '--short', 'HEAD'], 5000)

  return { branch: branch.code === 0 ? branch.stdout.trim() : '', commit: commit.code === 0 ? commit.stdout.trim() : '', files: statusCount(status.stdout) }
}

/**
 * Git's words about the folder a member works in, asked where a run of it was settled (G6): the branch (`''` on
 * none), the short commit (`''` in a repo without one), how many entries `git status --porcelain` lists and the
 * first three of their names. Undefined when git does not answer for the folder: nothing is said then.
 *
 * Two short commands, 5 s each at most. Without the optional locks: a plain `git status` refreshes the index and
 * writes it back, and the folder may be the boss's own working tree, or hold something the member left running.
 */
export async function stateOf(sys: Sys, folder: string): Promise<{ branch: string; commit: string; files: number; names: string[] } | undefined> {
  const status = await git(sys, folder, [...LOOK, '--no-optional-locks', 'status', '--porcelain', '-z', '--branch'], 5000)

  if (status.code !== 0) return undefined

  const commit = await git(sys, folder, ['log', '-1', '--format=%h'], 5000)

  return { ...parseStatus(status.stdout), commit: commit.code === 0 ? commit.stdout.trim() : '' }
}

/** How long a folder that git was asked about is left alone before git is asked about it again. */
const HEAD_ASK_MS = 60_000

/**
 * The branch each folder stands on now (G11), for a caller that looks every few seconds: the office's cycle, a
 * member's own window. What it has learnt is kept in memory, for as long as the caller lives.
 *
 * The rule for the cost: a look starts no process. The branch is read from the file `HEAD` of the working tree's git
 * folder, one small file for each folder and look. Where that git folder lies is asked from git once for each folder
 * (`rev-parse --absolute-git-dir`, 5 s at most) and kept. It is asked again only after the file could not be read
 * at some look, and never within a minute of the last question about the same folder: so a folder that git does not
 * know (no repository, no git on the machine) costs one process a minute at most, however often it is looked at.
 *
 * A file that could not be read puts the place in doubt until git has named it again, also when the file can be read
 * again at the next look. Until then the file is shown as it reads; the one question follows when the minute allows.
 * The reason: a git folder that went away may come back as another working tree's (`only` says how git hands the
 * names out), and from then on its file can be read at every look and holds somebody else's branch.
 *
 * `peek`: the file alone, never a process; null when nothing is known. `due`: git would be asked about the folder
 * now. `find`: asks git. `look`: `peek`, and when the folder is due, `find` and `peek` again. None of them rejects,
 * and none writes anything. `dir`: the git folder that is kept for a folder, for whoever reads more of its files
 * (src/io/refs.ts); it is in doubt exactly when the place itself is.
 *
 * `only`: the folders the caller looks at from now on, named at each look: its team's. What was learnt of any other
 * folder is forgotten, and nothing is learnt of one until it is named again. Without it a folder that left the team
 * and came back (crew.json is the boss's to edit by hand; the office itself gives a member's name, and so its copy's
 * place, to one member only) would be read by what was known of it before, and that can be another seat's file: git
 * names the git folder of a member's copy `repo`, `repo1`, `repo2` (every copy's path ends in `repo`) and hands a
 * name that was freed to the next copy it makes, so two copies that were removed and made again in the other order
 * have swapped their git folders. Such a file can be read at every look, so nothing would ever ask git again.
 *
 * not run: never on a real system. On Windows git answers `C:/…/.git` for a folder the office spells `C:\…`, and a
 * path may hold a space; both go through as one word and one path, but neither was watched there. Nor was a `HEAD`
 * read at the moment git replaces it: such a look knows nothing, the next one reads the file again, and git is asked
 * about the folder once more when the minute allows.
 */
export type Heads = {
  peek: (folder: string) => Promise<Head | null>
  due: (folder: string, now: number) => boolean
  find: (folder: string, now: number) => Promise<void>
  look: (folder: string, now: number) => Promise<Head | null>
  only: (folders: string[]) => void
  /** The git folder git last named for a working tree's folder, as it is kept; undefined when none is known. No process, no file. */
  dir: (folder: string) => string | undefined
}

export function headsOf(sys: Sys): Heads {
  // By `key` of the folder. `dir`: the git folder, when git named one. `askedAt`: when git was last asked. `missed`:
  // the file was not there, or could not be read, at some look since git last answered for the folder.
  const known = new Map<string, { dir?: string; askedAt: number; missed: boolean }>()
  // The folders the caller named last (`only`), by `key`; undefined = it never named any, and every folder counts.
  let named: Set<string> | undefined

  async function peek(folder: string): Promise<Head | null> {
    const entry = known.get(key(folder))

    if (entry?.dir === undefined) return null

    const text = await sys.read(join(entry.dir, 'HEAD')).catch(() => undefined)

    if (text === undefined) entry.missed = true

    return parseHead(text) ?? null
  }

  function due(folder: string, now: number): boolean {
    const entry = known.get(key(folder))

    if (entry === undefined) return true

    // A clock that was set back does not hold the question off for good.
    return (entry.dir === undefined || entry.missed) && (now - entry.askedAt >= HEAD_ASK_MS || now < entry.askedAt)
  }

  async function find(folder: string, now: number): Promise<void> {
    // A folder that left the team while a reading was under way: nothing is asked, and nothing is kept of it.
    if (named !== undefined && !named.has(key(folder))) return

    // Noted before git answers: a second look that comes meanwhile does not ask too.
    const entry = known.get(key(folder)) ?? { askedAt: now, missed: false }

    entry.askedAt = now
    known.set(key(folder), entry)

    const out = await git(sys, folder, ['rev-parse', '--absolute-git-dir'], 5000).catch(() => undefined)
    // Git did not run (it is not there, or it was ended at its time limit): what was known of the folder stays, a
    // doubt about it too.
    if (out === undefined || out.code === -1) return

    const dir = out.code === 0 ? gitDirOf(out.stdout) : undefined

    entry.missed = false

    if (dir === undefined) delete entry.dir
    else entry.dir = dir
  }

  async function look(folder: string, now: number): Promise<Head | null> {
    const head = await peek(folder)

    if (!due(folder, now)) return head

    await find(folder, now)

    return peek(folder)
  }

  function only(folders: string[]): void {
    named = new Set(folders.map(key))

    for (const folder of [...known.keys()]) if (!named.has(folder)) known.delete(folder)
  }

  return { peek, due, find, look, only, dir: folder => known.get(key(folder))?.dir }
}

/**
 * Takes away what `makeCopy` made: the worktree, then (unless `branch` is false) the branch it was parked on. Never
 * rejects; what is not there is not missed. After a checkout that was cut off git forgets the worktree and leaves the
 * files it had written: the folder is then named to the boss at the next try (`exists`).
 */
export async function dropCopy(sys: Sys, top: string, name: string, path: string, branch = true): Promise<void> {
  // Twice: a checkout that was cut off leaves its worktree locked ("initializing"), and one `--force` refuses that.
  await git(sys, top, ['worktree', 'remove', '--force', '--force', path])

  if (branch) await git(sys, top, ['branch', '-D', homeBranch(name)])
}

/**
 * Makes a member's copy (design E24 step 5): a worktree of the repo at `path`, parked on the member's own branch at
 * the commit `top` stands at. `root` is where the member's runs will start; it has to be there afterwards.
 *
 * `again`: the copy is made anew for a member that had one (`/crew run`). It then stays on the member's own branch
 * when his repo still has it: the commit that branch is parked at holds the member's path whatever his own folder
 * has checked out by now, and nothing the member left on it is reset.
 *
 * `trees`: what the repo knows of its working trees, when the caller has just asked (`treesOf`).
 *
 * `exists`: something already lies at `path`; nothing was touched (a folder that is there is never taken over: it may
 * be a copy with work in it that its repo has lost track of). `error`: git's first error line; what the try made is
 * removed again (the branch only when this try made it). A branch that another worktree holds is named in that line.
 */
export async function makeCopy(sys: Sys, input: { top: string; name: string; path: string; root: string; again?: boolean; trees?: Tree[] }): Promise<'exists' | { error: string } | undefined> {
  const { top, name, path } = input
  const home = homeBranch(name)

  if ((await sys.real(path)) !== undefined) return 'exists'

  // What git still knows of a copy that is no longer on disk stands in the way of a new one: an entry at this very
  // path (after a checkout that was cut off it is locked besides, hence the second `--force`), and an entry whose
  // folder is gone that still holds a branch of this member (the office lay elsewhere then). Each is taken away by
  // its own path. Never `git worktree prune`: it forgets every working tree whose folder git does not find at that
  // moment, the copies of an office that was moved and a worktree of the boss's own on a drive that is not plugged
  // in among them, and what was staged in them is lost with the entry (recorded).
  const trees = input.trees ?? (await treesOf(sys, top))
  // Git names a folder by its real path: an office that was opened through a link spells the copy's place otherwise.
  const real = (await realOf(sys, path)) ?? path

  for (const tree of Array.isArray(trees) ? trees : []) {
    const here = sameFolder(tree.path, path) || sameFolder(tree.path, real)

    if (here || (tree.gone && tree.branch.startsWith(`refs/heads/${branchPrefix(name)}`))) await git(sys, top, ['worktree', 'remove', '--force', ...(here ? ['--force'] : []), tree.path])
  }

  const kept = input.again === true && (await git(sys, top, ['rev-parse', '--verify', '--quiet', `refs/heads/${home}`])).code === 0
  // `core.longpaths`: every path in the copy is longer than in his clone, and Git for Windows stops at 260 chars.
  const added = await sys.exec([GIT, '-C', top, '-c', 'core.longpaths=true', ...LOOK, 'worktree', 'add', ...(kept ? [path, home] : ['-B', home, path, 'HEAD'])], { timeoutMs: ADD_MS })
  const inside = added.code === 0 ? await git(sys, input.root, ['rev-parse', '--is-inside-work-tree']) : added

  if (inside.code === 0) return undefined

  await dropCopy(sys, top, name, path, !kept)

  return { error: gitError(inside) }
}

/**
 * What git does not track in a folder of the boss's, ignored or not: names relative to that folder, a folder ending
 * in `/`. Undefined when git could not say (the repo was moved or deleted).
 */
export async function untrackedIn(sys: Sys, folder: string): Promise<string[] | undefined> {
  const out = await git(sys, folder, [...LOOK, 'ls-files', '-z', '--others', '--directory'])

  return out.code === 0 ? parseUntracked(out.stdout) : undefined
}

/**
 * What a copy lacks (design E24 step 7), seen from the folder the boss hired: what git does not track there, how many
 * tracked files of the repo are changed and not committed, and whether the repo has submodules (a worktree does not
 * check them out). With it the branches his repo already holds under the member's name, the one its copy is parked on
 * left out. What cannot be asked counts as nothing: the hire is made by then.
 */
export async function lacking(sys: Sys, folder: string, top: string, name: string): Promise<{ untracked: string[]; changed: number; submodules: boolean; branches: string[] }> {
  const untracked = (await untrackedIn(sys, folder)) ?? []
  // Without the optional locks: a plain `git status` refreshes his index and writes it back, and a command of his
  // own that runs in that moment would find the index locked.
  const status = await git(sys, folder, [...LOOK, '--no-optional-locks', 'status', '--porcelain', '-z'])
  const refs = await git(sys, top, ['for-each-ref', `refs/heads/${branchPrefix(name)}`])

  return {
    untracked,
    changed: status.code === 0 ? changedCount(status.stdout) : 0,
    submodules: (await sys.real(join(top, '.gitmodules')))?.kind === 'file',
    branches: refs.code === 0 ? parseBranches(refs.stdout).filter(branch => branch !== homeBranch(name)) : [],
  }
}

/**
 * What a repo knows of its working trees. Undefined when the repo cannot be asked (it was moved or deleted). `unrun`:
 * git itself did not run (it is not there, or it took too long), with the line that says which; nothing is known
 * then, and nobody is held on it. `-z` came with git 2.36: an older git refuses the switch (exit 129) and is asked
 * again without it. So is a git whose answer holds no NUL at all: a member is held on this answer, and the plain form
 * says the same, a line each, should the NULs not have arrived as git wrote them.
 */
export async function treesOf(sys: Sys, source: string): Promise<Tree[] | { unrun: string } | undefined> {
  const out = await git(sys, source, ['worktree', 'list', '--porcelain', '-z'])
  const listed = out.code === 129 || (out.code === 0 && !out.stdout.includes('\0')) ? await git(sys, source, ['worktree', 'list', '--porcelain']) : out

  if (listed.code === -1) return { unrun: await unrun(sys, listed) }

  return listed.code === 0 ? parseTrees(listed.stdout) : undefined
}

/** Whether a member's copy is on disk and among the working trees its repo counts as copies (`treesOf`, `standing`). */
export async function copyListed(sys: Sys, trees: Tree[], worktree: string): Promise<boolean> {
  const real = await sys.real(worktree)

  return real !== undefined && real.kind === 'dir' && standing(trees).some(path => sameFolder(path, worktree) || sameFolder(path, real.path))
}

/**
 * Tells a repo where a copy lies now, when the copy was moved with its office (`git worktree repair`): its branch,
 * what is staged in it and its commits stay as they are. True when git was told.
 *
 * Only for a folder that is that very copy. Git finds the entry to repair by the entry's name, and every copy's
 * folder is called `repo`: asked of a worktree of another repo, or of a folder that was copied and not moved, it
 * hands a colleague's entry to that folder (recorded). So the folder has to be a working tree of this repo, and the
 * one entry that has its branch checked out has to be an entry whose own folder git no longer finds. `trees`: what
 * the repo knows of its working trees, when the caller has just asked.
 */
export async function relink(sys: Sys, source: string, path: string, trees?: Tree[]): Promise<boolean> {
  if ((await sys.real(path))?.kind !== 'dir') return false

  const asked = ['rev-parse', '--path-format=absolute', '--git-common-dir']
  const mine = await git(sys, path, asked)

  if (mine.code !== 0) return false

  const his = await git(sys, source, asked)
  const branch = await branchOf(sys, path)

  if (his.code !== 0 || branch === '' || !sameFolder(mine.stdout.trim(), his.stdout.trim())) return false

  const listed = trees ?? (await treesOf(sys, source))
  const holders = Array.isArray(listed) ? listed.filter(tree => tree.branch === `refs/heads/${branch}`) : []

  if (holders.length !== 1 || holders[0]?.gone !== true) return false

  return (await git(sys, source, ['worktree', 'repair', path])).code === 0
}

/**
 * `rel` (a path below `folder`, written with `/`) as the disk spells it. A disk that does not tell letter case apart
 * (Windows, a Mac's by default) finds `config/app.json` where `Config/App.json` lies; git does tell them apart, and
 * would call the typed name untracked. Each part is looked for in its folder's listing: the typed spelling when an
 * entry has it, else the one entry that differs from it in case alone. A part that is not listed stays as typed.
 */
export async function spelled(sys: Sys, folder: string, rel: string): Promise<string> {
  const parts: string[] = []
  let at = folder

  for (const part of rel.split('/')) {
    const names = (await sys.list(at)).map(entry => entry.name)
    const alike = names.includes(part) ? [part] : names.filter(name => name.toLowerCase() === part.toLowerCase())
    const name = alike.length === 1 ? (alike[0] ?? part) : part

    parts.push(name)
    at = join(at, name)
  }

  return parts.join('/')
}

/** Whether git tracks `file` (a name below `folder`, taken letter for letter); undefined when git could not say. */
export async function isTracked(sys: Sys, folder: string, file: string): Promise<boolean | undefined> {
  const out = await sys.exec([GIT, '-C', folder, ...LOOK, '--literal-pathspecs', 'ls-files', '-z', '--', file])

  return out.code === 0 ? out.stdout !== '' : undefined
}

/**
 * Copies one file byte for byte, making the folder it goes into (design E27): `robocopy` under a Windows home, `mkdir
 * -p` and `cp -p` elsewhere. True only when the file is there afterwards: robocopy answers 0 for "nothing to copy".
 */
export async function copyFile(sys: Sys, from: string, to: string): Promise<boolean> {
  const windows = sys.home !== undefined && isWindowsHome(sys.home)

  for (const argv of copyArgv(windows, from, to)) {
    if (!copied(windows, (await sys.exec(argv)).code)) return false
  }

  return (await sys.real(to))?.kind === 'file'
}

// ---------------------------------------------------------------------------------------------------------------
// A member that is let go (PROTOCOL 20): what would be lost, and what git keeps of it in the boss's repository
// ---------------------------------------------------------------------------------------------------------------

/** What these questions may take in a big repository. */
const LOSS_MS = 60_000
/** What git may take to end its watcher. */
const WATCH_MS = 10_000
/** A submodule's name may hold `/`: how deep its folder is looked for. */
const MODULE_DEPTH = 6

/**
 * What would go with a working tree: what is not committed in it and what git ignores there, by name, and the commits no
 * branch, no remote branch and no tag holds: its own, and those of its submodules, whose repositories git keeps with the
 * working tree and not with the repository. `partly`: some of it could not be found out. Undefined when git does not know
 * the folder as a working tree (a git asked in such a folder answers for whatever repository lies above it).
 */
export async function unsavedIn(sys: Sys, folder: string): Promise<{ changed: string[]; ignored: string[]; loose: { where: string; commits: number }[]; partly: boolean } | undefined> {
  const at = await git(sys, folder, ['rev-parse', '--path-format=absolute', '--show-toplevel', '--absolute-git-dir', '--git-common-dir'], LOSS_MS)
  const [top = '', dir = '', common = ''] = at.stdout.split(/\r?\n/)
  const real = (await sys.real(folder))?.path

  if (at.code !== 0 || real === undefined || !sameFolder(top, real)) return undefined

  // Whatever the boss set for his own `git status` (new files or submodules left out) does not hold for this question.
  const status = await git(sys, folder, [...LOOK, '-c', 'core.longpaths=true', '--no-optional-locks', 'status', '--porcelain', '-z', '--untracked-files=normal', '--ignored', '--ignore-submodules=none'], LOSS_MS)

  if (status.code !== 0) return undefined

  const loose: { where: string; commits: number }[] = []
  let partly = 'cut' in status || /^warning:/im.test(status.stderr)
  // Somebody cloned the repository into the member's folder: its branches lie in the folder that goes, not in the boss's.
  const clone = common !== '' && insideFolder(real, common)
  const alone = async (words: string[], where: string): Promise<void> => {
    // The whole repository goes with a clone and with a submodule: every ref of it counts, what was stashed too.
    const out = await sys.exec([GIT, ...words, 'rev-list', '--count', ...(where === '' ? ['HEAD', '--not', '--branches', '--remotes', '--tags'] : ['--all', '--not', '--remotes'])], { timeoutMs: LOSS_MS })
    const commits = Number(out.stdout.trim())

    // A repository without a commit has nothing to lose, and says so with an error.
    if (out.code === 0 && Number.isInteger(commits)) loose.push(...(commits > 0 ? [{ where, commits }] : []))
    else if (where !== '' || out.code === -1) partly = true
  }
  const modules = async (path: string, name: string, depth: number): Promise<void> => {
    const entries = await sys.look(path)

    if (entries === undefined) partly = true
    else if (entries.some(entry => entry.name === 'HEAD') && entries.some(entry => entry.name === 'objects')) await alone(['--git-dir', path], name)
    else if (depth < MODULE_DEPTH) for (const entry of entries) if (entry.kind === 'dir') await modules(join(path, entry.name), name === '' ? entry.name : `${name}/${entry.name}`, depth + 1)
  }

  await alone(['-C', folder], clone ? OWN_CLONE : '')
  if (dir !== '') await modules(join(dir, 'modules'), '', 0)

  return { ...parseUnsaved(status.stdout), loose, partly }
}

/** The working trees of a repository that lie in a folder of an office, as git names them. Undefined when git could not say. */
export async function treesIn(sys: Sys, source: string, folder: string): Promise<Tree[] | undefined> {
  const trees = await treesOf(sys, source)
  const real = (await realOf(sys, folder)) ?? folder

  return Array.isArray(trees) ? trees.filter(tree => insideFolder(folder, tree.path) || insideFolder(real, tree.path)) : undefined
}

/**
 * Which branches of a member go and which stay (PROTOCOL 20). `go`: another ref holds the branch's last commit, so nothing is
 * lost with it; a ref below the member's own `crew/<name>/` does not count, or two branches with the same commits would each
 * be safe for the other. `kept`: the rest. `shared`: a working tree outside `folder` stands on one of them, so somebody else
 * uses these names; nothing goes then. Undefined when git could not say.
 */
export async function branchesOf(sys: Sys, source: string, name: string, folder: string): Promise<{ go: string[]; kept: Kept[]; shared: boolean } | undefined> {
  const own = `refs/heads/${branchPrefix(name)}`
  const trees = await treesOf(sys, source)
  const mine = await treesIn(sys, source, folder)
  const listed = await git(sys, source, ['for-each-ref', '--format=%(objectname) %(refname)', own], LOSS_MS)

  if (!Array.isArray(trees) || mine === undefined || listed.code !== 0) return undefined
  if (trees.some(tree => tree.branch.startsWith(own) && !mine.some(one => one.path === tree.path))) return { go: [], kept: [], shared: true }

  const go: string[] = []
  const kept: Kept[] = []

  for (const line of listed.stdout.split(/\r?\n/)) {
    const [, tip, ref] = /^([0-9a-f]{40,64}) (refs\/heads\/.+)$/.exec(line) ?? []

    if (tip === undefined || ref === undefined) continue

    const branch = ref.slice('refs/heads/'.length)
    // A name that only stands for another ref (`git symbolic-ref`) holds nothing itself: where that one goes, it leads nowhere.
    const holders = await git(sys, source, ['for-each-ref', '--contains', tip, '--format=%(refname)%09%(symref)', 'refs/heads', 'refs/remotes', 'refs/tags'], LOSS_MS)

    const others = holders.stdout.split(/\r?\n/).map(line => line.split('\t')).filter(([ref = '', stands = '']) => ref !== '' && stands === '' && !ref.startsWith(own))

    if (holders.code === 0 && others.length > 0) {
      go.push(branch)
      continue
    }

    // With `--branches` the pattern is read below `refs/heads/`: written with it, it would leave nothing out.
    const count = await git(sys, source, ['rev-list', '--count', tip, '--not', `--exclude=${branchPrefix(name)}*`, '--branches', '--remotes', '--tags'], LOSS_MS)
    const commits = Number(count.stdout.trim())

    kept.push({ branch, ...(count.code === 0 && Number.isInteger(commits) ? { commits } : {}) })
  }

  return { go, kept, shared: false }
}

/**
 * Ends the program with which git watches a working tree when the boss set `core.fsmonitor`: a member's own `git status` starts
 * one for its copy. It outlives the run, and on Windows no folder can be moved that it has open. Nothing happens where none runs.
 */
export async function unwatch(sys: Sys, folder: string): Promise<void> {
  if ((await sys.there(folder)) === true) await git(sys, folder, [...LOOK, 'fsmonitor--daemon', 'stop'], WATCH_MS)
}

/** Takes one branch away. False when git refuses: a working tree stands on it. */
export async function dropBranch(sys: Sys, source: string, branch: string): Promise<boolean> {
  return (await git(sys, source, ['branch', '-D', branch], LOSS_MS)).code === 0
}

/**
 * Makes a repository forget a working tree whose folder is gone. Only then: with the folder there git would delete it, and on
 * Windows it is reported to empty what a folder link in it leads to. Never `git worktree prune` (`makeCopy` says why).
 */
export async function forgetTree(sys: Sys, source: string, path: string): Promise<boolean> {
  return (await sys.there(path)) === false && (await git(sys, source, ['worktree', 'remove', '--force', '--force', path], LOSS_MS)).code === 0
}

// ---------------------------------------------------------------------------------------------------------------
// The files that notes name (PROTOCOL 22): which content they have on the disk, and which in the last commit
// ---------------------------------------------------------------------------------------------------------------

/** What each of these two questions may take: they stand beside the cycle, and the next look asks again. */
const IDS_MS = 10_000
/** How many characters of paths one command takes: Windows cuts a command line at 32,767. */
const LINE_CHARS = 16_000

function inLines(paths: readonly string[]): string[][] {
  const lines: string[][] = []
  let room = 0

  for (const path of new Set(paths)) {
    if (path.length + 1 > room) {
      lines.push([])
      room = LINE_CHARS
    }

    lines[lines.length - 1]?.push(path)
    room -= path.length + 1
  }

  return lines
}

/**
 * The id git gives the content of each file as it lies on the disk, by its path below `folder`; '' for a path where no file
 * lies. Git makes it and not Crew: the line ends of a checkout and a filter belong to it. Undefined when git did not say:
 * one file it cannot open ends the whole command.
 */
export async function idsOnDisk(sys: Sys, folder: string, paths: readonly string[]): Promise<Map<string, string> | undefined> {
  const ids = new Map<string, string>()
  const there: string[] = []

  for (const path of new Set(paths)) {
    if ((await sys.real(join(folder, path)))?.kind === 'file') there.push(path)
    else ids.set(path, '')
  }

  for (const some of inLines(there)) {
    const out = await git(sys, folder, ['hash-object', '--', ...some], IDS_MS)
    const lines = out.stdout.trimEnd().split(/\r?\n/)

    if (out.code !== 0 || lines.length !== some.length || !lines.every(line => /^[0-9a-f]{40,64}$/.test(line))) return undefined

    some.forEach((path, at) => ids.set(path, lines[at] ?? ''))
  }

  return ids
}

/**
 * The id of each file in the last commit of the working tree `folder` lies in, by its path below `folder`; a path that is
 * not in it is left out. Undefined when git did not say (no commit yet, no repository): that is not the same as absent.
 */
export async function idsInHead(sys: Sys, folder: string, paths: readonly string[]): Promise<Map<string, string> | undefined> {
  const answers = new Map<string, string>()

  for (const some of inLines(paths)) {
    // Without `-z` a name with other letters than a-z comes back in quotes and numbers. From inside a folder below the top the paths are read, and answered, below that folder.
    const out = await sys.exec([GIT, '-C', folder, 'ls-tree', '-z', 'HEAD', '--', ...some], { timeoutMs: IDS_MS })

    if (out.code !== 0 || out.cut === true) return undefined

    for (const entry of out.stdout.split('\0')) {
      const [, id, name] = /^\d+ \w+ ([0-9a-f]{40,64})\t([\s\S]+)$/.exec(entry) ?? []

      if (id !== undefined && name !== undefined) answers.set(name.normalize('NFC'), id)
    }
  }

  // Git on a Mac answers a name with its accents composed, whichever way it was asked.
  return new Map(
    paths.flatMap(path => {
      const id = answers.get(path.normalize('NFC'))

      return id === undefined ? [] : [[path, id] as const]
    }),
  )
}

/** The short commit the working tree of `folder` stands on, for the note that is written there; '' in a repository without one, and where git does not say. One command, 5 s at most. */
export async function shortHead(sys: Sys, folder: string): Promise<string> {
  const said = await git(sys, folder, ['rev-parse', '--short', 'HEAD'], 5000)

  return said.code === 0 ? said.stdout.trim() : ''
}
