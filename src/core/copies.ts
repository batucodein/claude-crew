// A member's copy of the boss's repo (design E24 to E27): the names of
// its branches, what git's answers say, and the texts and command lines the office makes from them. Pure: git itself
// is asked in src/io/git.ts.
//
// A copy is a git worktree, so its commits are in the boss's repo at once and his own folder is never touched. One
// branch can be checked out in one worktree only: every branch a member uses carries its name.

import { basename, dirname, isAbs, join } from './paths'
import { clean } from './text'

/** Where a copy is parked while no work is on it. No work id starts with `_`, so no work's branch is this one. */
export function homeBranch(name: string): string {
  return `crew/${name}/_home`
}

/** The branch of one work item's commits, as the member's own text names it: `<work>` stands for the work id. */
export function workBranch(name: string): string {
  return `crew/${name}/<work>`
}

/** The branch for what the boss asks a member himself, in the member's own window. */
export function directBranch(name: string): string {
  return `crew/${name}/direct`
}

/** What every branch of one member starts with. */
export function branchPrefix(name: string): string {
  return `crew/${name}/`
}

/** A service's own document: it lies beside the copy, in the member's folder, not in the boss's repo. */
export function copyDoc(worktree: string): string {
  return join(dirname(worktree), 'SERVICE.md')
}

/** The two holds of a member whose copy cannot be worked in; the row shows them, and `/crew run` makes the copy again. */
export const COPY_GONE = 'copy gone: '
export const REPO_GONE = 'repo moved or gone: '

/**
 * What to tell the boss when a git command failed: git's own first error line (`fatal: not a git repository …`).
 * Git may print a line of progress first (`Preparing worktree …`), so the first line that says `fatal:` or `error:`
 * is looked for before the first line of all.
 */
export function gitError(out: { code: number; stdout: string; stderr: string }): string {
  const lines = clean(`${out.stderr}\n${out.stdout}`)
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '')

  return lines.find(line => /^(fatal|error):/i.test(line)) ?? lines[0] ?? `git failed (${out.code})`
}

/**
 * The three lines of `git rev-parse --path-format=absolute --show-toplevel --show-prefix --git-common-dir`: the
 * working tree that holds the folder, the folder's path inside it (git ends it with `/`; nothing for the top) and the
 * repository. Undefined when the text is not that.
 */
export function parseLocate(stdout: string): { top: string; owns: string; common: string } | undefined {
  const [top = '', prefix = '', common = ''] = clean(stdout).split('\n')

  if (!isAbs(top) || !isAbs(common)) return undefined

  return { top, owns: prefix.replace(/\/+$/, ''), common }
}

/**
 * The folder every later git call names: the main working tree when the repository is its `.git` (it outlives the
 * linked worktrees the boss makes and removes himself), else the working tree the hired folder lies in.
 */
export function sourceOf(top: string, common: string): string {
  return basename(common) === '.git' ? dirname(common) : top
}

/** The names of `git ls-files -z --others --directory`: what git does not track, ignored or not. A folder ends in `/`. */
export function parseUntracked(stdout: string): string[] {
  return stdout.split('\0').filter(name => name !== '')
}

/**
 * How many tracked files `git status --porcelain -z` lists: changed, added, deleted or renamed and not committed. What
 * git does not track (`??`) is not counted here, and the second name of a rename or copy is no entry of its own.
 */
export function changedCount(stdout: string): number {
  const entries = stdout.split('\0')
  let count = 0

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i] ?? ''
    const state = entry.slice(0, 2)

    if (entry.length < 4 || state === '??' || state === '!!') continue

    count += 1

    if (/[RC]/.test(state)) i += 1
  }

  return count
}

/** How many names of changed files a seat's record keeps, and how many chars of each. */
const NAMES = 3
const NAME_CHARS = 120

/**
 * A changed file's name as a record keeps it. With `-z` git writes a name as it is on disk, so it may hold a line
 * break or an escape sequence, and it may be as long as a path can be: the record is drawn in a row of one line and
 * is kept in the books. One line whatever the name holds; of a longer one the end, which says more of a path than
 * its start.
 */
export function shownName(name: string): string {
  const line = name.replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ').trim()

  return line.length <= NAME_CHARS ? line : `… ${line.slice(line.length - (NAME_CHARS - 2)).trimStart()}`
}

/**
 * What `git status --porcelain -z --branch` says of a working tree (G6): the branch it stands on (`''` on none), how
 * many entries are listed, what git does not track too (a file a run made is a change), and the first three of their
 * names as git writes them (`shownName`): below the top of the working tree, with `/`, a folder ending in `/`. The
 * second name of a rename or a copy is no entry of its own.
 *
 * The first entry is the branch line: `## main`, `## main...origin/main [ahead 1]`, `## HEAD (no branch)` on a
 * commit that is no branch's, `## No commits yet on main` in a repo without a commit.
 */
export function parseStatus(stdout: string): { branch: string; files: number; names: string[] } {
  const entries = stdout.split('\0')
  const names: string[] = []
  let branch = ''
  let files = 0

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i] ?? ''

    if (entry.startsWith('## ')) {
      const head = entry.slice(3)
      const unborn = /^(?:No commits yet|Initial commit) on (.+)$/.exec(head)?.[1]

      // A branch name holds no `...` and no space: what follows either is its upstream and how far it is from it.
      branch = unborn ?? (head.startsWith('HEAD (no branch)') ? '' : (head.split('...')[0] ?? '').trim())
      continue
    }

    if (entry.length < 4) continue

    files += 1

    const name = shownName(entry.slice(3))

    // A name of nothing but line breaks and control characters is counted and not shown.
    if (names.length < NAMES && name !== '') names.push(name)
    if (/[RC]/.test(entry.slice(0, 2))) i += 1
  }

  return { branch, files, names }
}

/**
 * What `git status --porcelain -z --ignored` lists, by name (`shownName`): what is not committed, new files too, and what git
 * is told to ignore. A folder ends in `/`.
 */
export function parseUnsaved(stdout: string): { changed: string[]; ignored: string[] } {
  const changed: string[] = []
  const ignored: string[] = []
  const entries = stdout.split('\0')

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i] ?? ''

    if (entry.length < 4 || entry.startsWith('## ')) continue

    const name = shownName(entry.slice(3))

    ;(entry.startsWith('!!') ? ignored : changed).push(name === '' ? '?' : name)

    if (/[RC]/.test(entry.slice(0, 2))) i += 1
  }

  return { changed, ignored }
}

/**
 * One working tree as `git worktree list --porcelain` names it: its folder, the branch it stands on (`refs/heads/…`;
 * `''` on none), whether git no longer finds the folder (`prunable`), and the reason it is locked for (`''` when it
 * is locked without one; undefined when it is not locked).
 */
export type Tree = { path: string; branch: string; gone: boolean; lock?: string }

/** The records of `git worktree list --porcelain`, with `-z` or without. */
export function parseTrees(stdout: string): Tree[] {
  const trees: Tree[] = []
  let tree: Tree | undefined

  // A record is its lines and then an empty one; the text ends with or without that.
  for (const line of [...stdout.split(/\0|\r?\n/), '']) {
    if (line.startsWith('worktree ')) {
      tree = { path: line.slice('worktree '.length), branch: '', gone: false }
    } else if (tree !== undefined && line.startsWith('branch ')) {
      tree.branch = line.slice('branch '.length)
    } else if (tree !== undefined && line.startsWith('prunable')) {
      tree.gone = true
    } else if (tree !== undefined && line.startsWith('locked')) {
      tree.lock = line.slice('locked'.length).trim()
    } else if (line === '' && tree !== undefined) {
      trees.push(tree)
      tree = undefined
    }
  }

  return trees
}

/**
 * The folders among them that count as copies: git still finds the folder, and has not locked it with a reason. Git
 * itself locks a copy while it checks it out, and a checkout that was cut off stays so for good: a tree with most of
 * its files missing. The reason git writes is "initializing" in the language it speaks (its source marks the word for
 * translation: `ilklendiriliyor` in Turkish), so any reason counts. The office never locks a copy, and a lock of the
 * boss's own that names no reason (`git worktree lock <path>`) is still a copy.
 */
export function standing(trees: Tree[]): string[] {
  return trees.filter(tree => !tree.gone && (tree.lock === undefined || tree.lock === '')).map(tree => tree.path)
}

/** The branch names of `git for-each-ref refs/heads/…`: a line each, `<commit> commit<TAB>refs/heads/<name>`. */
export function parseBranches(stdout: string): string[] {
  return clean(stdout)
    .split('\n')
    .flatMap(line => /\trefs\/heads\/(.+)$/.exec(line)?.[1]?.trim() ?? [])
    .filter(name => name !== '')
}

/** How many names the hire's answer shows. */
const SHOWN = 6

/** Names that most likely hold what a service needs to start: `.env*`, `*.local*`, `*.properties`, `*.json`. */
function configLike(name: string): boolean {
  const file = basename(name).toLowerCase()

  return file.startsWith('.env') || file.includes('.local') || file.endsWith('.properties') || file.endsWith('.json')
}

/** The untracked names in the order they are shown: files before folders, config-like files first. */
export function sortUntracked(names: string[]): string[] {
  const rank = (name: string): number => (name.endsWith('/') ? 2 : configLike(name) ? 0 : 1)

  return names.map((name, at) => ({ name, at })).sort((a, b) => rank(a.name) - rank(b.name) || a.at - b.at).map(one => one.name)
}

/**
 * What ends the answer of a hire: what its copy lacks. ` · not in its copy: .env, .env.test (+3: /crew bring catalog)`
 * (up to six names), ` · 2 changed files`, ` · submodules are not checked out`; nothing when the copy lacks nothing.
 * And what the member will meet in the boss's repo: ` · branches from before: crew/orders/W-1` names the branches of
 * an earlier member of that name (an office that was deleted, another office on the same repo). A name is used once
 * in an office, so at a hire they are never this member's own; the work of the same id would land on them.
 */
export function lacksText(name: string, lacks: { untracked: string[]; changed: number; submodules: boolean; branches?: string[] }): string {
  const sorted = sortUntracked(lacks.untracked)
  const more = sorted.length - SHOWN
  const branches = lacks.branches ?? []
  const parts: string[] = []

  if (sorted.length > 0) parts.push(`not in its copy: ${sorted.slice(0, SHOWN).join(', ')}${more > 0 ? ` (+${more}: /crew bring ${name})` : ''}`)
  if (lacks.changed > 0) parts.push(`${lacks.changed} changed ${lacks.changed === 1 ? 'file' : 'files'}`)
  if (lacks.submodules) parts.push('submodules are not checked out')
  if (branches.length > 0) parts.push(`branches from before: ${branches.slice(0, SHOWN).join(', ')}${branches.length > SHOWN ? ` (+${branches.length - SHOWN})` : ''}`)

  return parts.map(part => ` · ${part}`).join('')
}

/**
 * The commands that copy one file byte for byte, making the folder it goes into. Each program reads its own arguments
 * (no shell, no `cmd /c`: a path with `&` or a space stays one argument). On Windows `robocopy <from folder> <to
 * folder> <file>`; elsewhere `mkdir -p` and `cp -p`.
 */
export function copyArgv(windows: boolean, from: string, to: string): string[][] {
  // robocopy reads `/` as the start of a switch, and git names the boss's folder with it (`C:/code/shop`): both
  // folders are written the way Windows itself writes them.
  const folder = (path: string): string => dirname(path).replace(/\//g, '\\')

  if (windows) return [['robocopy', folder(from), folder(to), basename(from), '/R:1', '/W:1', '/NJH', '/NJS', '/NP']]

  return [
    ['mkdir', '-p', dirname(to)],
    ['cp', '-p', from, to],
  ]
}

/** Whether a command of `copyArgv` did its part. robocopy's exit code is a set of flags: below 8 nothing failed. */
export function copied(windows: boolean, code: number): boolean {
  return windows ? code >= 0 && code < 8 : code === 0
}
