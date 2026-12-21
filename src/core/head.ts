// The branch a seat's folder stands on now (G11), as the open row of the pane shows it (the line under a seat's row
// is src/core/behind.ts). Pure: the text of a working tree's `HEAD` file in, the words for a row out. Reading the file and asking git where it lies is src/io/git.ts (`headsOf`).
//
// The file is written by whoever can write the git folder: a member's model, a tool it ran, anybody on the machine.
// So its text is taken as a stranger's: its first line only, a bounded length, and a name that is one visible line.

import { safeLine } from './harness'
import { isAbs } from './paths'
import { MANAGER } from './types'
import type { CrewFile } from './types'

/** Where a working tree stands: on a branch (`commit` is then ''), or on no branch (`branch` ''), with the first 7 characters of its commit. */
export type Head = { branch: string; commit: string }

/** The longest first line of a `HEAD` file that is read. Git's own limit for a ref's name is a file name's. */
const HEAD_CHARS = 512
/** A commit's short name, as `git log --format=%h` and the seat's record write it. */
const SHORT = 7

const BRANCHES = 'refs/heads/'

/**
 * What a `HEAD` file says: `ref: refs/heads/<branch>`, or a commit's full hex name (a detached head, a rebase under
 * way). Undefined for everything else, which counts as not known: no text, an empty file, a ref outside
 * `refs/heads/`, the name `.invalid` (a repository that keeps its refs in the reftable format writes it, and its
 * branch is in a file that is not read here), a first line longer than `HEAD_CHARS`, and a name that holds white
 * space, a control character or a character that shows nothing (git refuses the first two itself; the third would
 * hide or reorder what stands beside it in a row).
 */
export function parseHead(text: string | undefined): Head | undefined {
  if (text === undefined) return undefined

  const first = text.slice(0, HEAD_CHARS + 2).split(/\r\n?|\n/)[0] ?? ''

  if (first.length > HEAD_CHARS) return undefined

  const line = first.trimEnd()

  if (/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(line)) return { branch: '', commit: line.slice(0, SHORT) }

  const ref = /^ref:[ \t]*(.+)$/.exec(line)?.[1] ?? ''

  if (!ref.startsWith(BRANCHES)) return undefined

  const branch = ref.slice(BRANCHES.length)

  if (branch === '' || branch === '.invalid' || /\s/.test(branch) || safeLine(branch) !== branch) return undefined

  return { branch, commit: '' }
}

/**
 * The folder git answers `rev-parse --absolute-git-dir` with: the one line of its answer, when that is an absolute
 * path. Undefined for anything else. The path is kept as git wrote it, a space and all.
 *
 * not run: Git for Windows writes `C:/Users/b/repo/.git`, with `/`; that such a path is then read was never watched.
 */
export function gitDirOf(stdout: string): string | undefined {
  const path = stdout.replace(/\r?\n$/, '')

  return path !== '' && !/[\r\n\0]/.test(path) && isAbs(path) ? path : undefined
}

/**
 * The seats whose folder may be a working tree, each with that folder: the manager with the office's own, a service
 * with the folder its runs start in (a copy, or the boss's own folder in an office made before copies; it may lie
 * below the top of its working tree). A custom member has no repository and is not listed.
 */
export function headFolders(crew: CrewFile, office: string): { seat: string; folder: string }[] {
  return [{ seat: MANAGER, folder: office }, ...crew.members.filter(one => one.kind === 'service').map(one => ({ seat: one.name, folder: one.root }))]
}

/** `text` cut to its last `max` chars: the end of a branch's name is the part that differs from its neighbours'. */
function endOf(text: string, max: number): string {
  return text.length <= max ? text : `… ${text.slice(text.length - Math.max(0, max - 2))}`
}

/**
 * The branch as the parts of the line `branch` in a seat's open row: the whole name, cut at its start only where it
 * is longer than `room`; `none` and the short commit on no branch; no part when nothing is known.
 */
export function branchParts(head: Head | null, room: number): string[] {
  if (head === null) return []

  return head.branch === '' ? ['none', head.commit].filter(part => part !== '') : [endOf(head.branch, Math.max(4, room))]
}
