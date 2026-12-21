// The commit a ref stands on, read from the files of a git folder (no process), as words. Pure: a file's text in, a
// name or a commit out. Reading the files, and asking git where no file says it, is src/io/refs.ts.
//
// Every file here is written by whoever can write the git folder: a member's model, a tool it ran, anybody on the
// machine. So a text is taken as a stranger's: its first line only, a bounded length, and a name or a commit only
// when it has exactly the shape of one.

import { safeLine } from './harness'
import { isAbs, join, norm } from './paths'

/**
 * What a commit was read from, kept beside a number so that a session which only looks can tell, with no process,
 * whether the number still holds: it reads the same files and compares.
 * - `head`: the working tree's `HEAD` itself names the commit (it stands on no branch). `text` is that commit.
 * - `file`: the ref's own file in the repository's git folder. `text` is its first line: the commit, or '' when
 *   neither the file nor a `packed-refs` is there.
 * - `packed`: the ref has no file of its own, so it is a line of `packed-refs`, which is not read: its size and time.
 * - `tables`: the repository keeps its refs in the reftable format: the text of its `reftable/tables.list` (and, for
 *   a linked working tree, of the tree's own behind a line feed), which changes whenever a ref moves.
 */
export type RefSource = { from: 'head'; text: string } | { from: 'file'; ref: string; text: string } | { from: 'packed'; ref: string; size: number; mtimeMs: number } | { from: 'tables'; text: string }

/** The longest first line of a file that is read. */
const LINE_CHARS = 512
/** The longest text of a `tables.list` that is kept: a repository has a handful of tables, a line of 43 characters each. */
export const TABLES_CHARS = 4096

const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

function firstLine(text: string): string | undefined {
  const first = text.slice(0, LINE_CHARS + 2).split(/\r\n?|\n/)[0] ?? ''

  return first.length > LINE_CHARS ? undefined : first.trimEnd()
}

/** Whether a text is a commit's full name: 40 hex characters, or 64 in a repository that names by SHA-256. */
export function isCommit(text: string): boolean {
  return COMMIT.test(text)
}

/**
 * A ref's full name when the text is one that is safe as a word of a command and as a path below a git folder: it
 * starts with `refs/`, holds no white space, no control or invisible character, no `\`, no `:`, and no part that is
 * empty, `.` or `..`. Undefined otherwise.
 */
export function refName(text: string): string | undefined {
  if (!text.startsWith('refs/') || text.length > LINE_CHARS || /[\s\\:]/.test(text) || safeLine(text) !== text) return undefined

  return text.split('/').some(part => part === '' || part === '.' || part === '..') ? undefined : text
}

/**
 * What a working tree's `HEAD` file says, with a commit's whole name: the branch's ref (`ref`), the commit itself on
 * no branch (`commit`), or that the repository keeps its refs in the reftable format (`tables`: git writes `ref:
 * refs/heads/.invalid` there, and the branch is in no file that is read here). Undefined for everything else.
 */
export function headOf(text: string | undefined): { ref: string } | { commit: string } | { tables: true } | undefined {
  const line = text === undefined ? undefined : firstLine(text)

  if (line === undefined) return undefined
  if (isCommit(line)) return { commit: line }

  const named = /^ref:[ \t]*(.+)$/.exec(line)?.[1] ?? ''

  if (named === 'refs/heads/.invalid') return { tables: true }

  const ref = named.startsWith('refs/heads/') ? refName(named) : undefined

  return ref === undefined ? undefined : { ref }
}

/** The commit a ref's own file names: its first line when that is a commit's full name. Undefined for a ref that names another ref, and for anything else. */
export function commitOf(text: string | undefined): string | undefined {
  const line = text === undefined ? undefined : firstLine(text)

  return line !== undefined && isCommit(line) ? line : undefined
}

/** The first line of a ref's file as it is kept in a `RefSource`: a commit, or the text cut to one safe line. */
export function refText(text: string): string {
  return safeLine(firstLine(text) ?? '').slice(0, LINE_CHARS)
}

/**
 * The repository's own git folder, from a working tree's git folder `dir` and the text of the small file `commondir`
 * in it: git writes `../..` there for a linked working tree, and no such file for the main one, whose git folder is
 * the repository's. A text that is no single line counts as no file.
 *
 * not run: on Windows git answers `C:/code/shop/.git/worktrees/repo` for `dir`; `join` keeps that separator.
 */
export function commonOf(dir: string, text: string | undefined): string {
  const line = text === undefined ? undefined : firstLine(text)

  if (line === undefined || line === '' || /[\0]/.test(line)) return norm(dir)

  return isAbs(line) ? norm(line) : join(dir, line)
}

/** A ref's own file below the repository's git folder. `ref` has passed `refName`. */
export function refFile(common: string, ref: string): string {
  return join(common, ...ref.split('/'))
}

/** Whether two commits were read from the same thing in the same state. */
export function sameSource(a: RefSource | undefined, b: RefSource | undefined): boolean {
  if (a === undefined || b === undefined || a.from !== b.from) return false
  if (a.from === 'head' && b.from === 'head') return a.text === b.text
  if (a.from === 'file' && b.from === 'file') return a.ref === b.ref && a.text === b.text
  if (a.from === 'packed' && b.from === 'packed') return a.ref === b.ref && a.size === b.size && a.mtimeMs === b.mtimeMs
  if (a.from === 'tables' && b.from === 'tables') return a.text === b.text

  return false
}

/** A `RefSource` out of a stranger's JSON value; undefined when it is none. */
export function sourceFrom(value: unknown): RefSource | undefined {
  if (typeof value !== 'object' || value === null) return undefined

  const { from, ref, text, size, mtimeMs } = value as Record<string, unknown>
  const name = typeof ref === 'string' ? refName(ref) : undefined
  const plain = typeof text === 'string' && text.length <= TABLES_CHARS ? text : undefined
  const count = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0

  if (from === 'head' && plain !== undefined && isCommit(plain)) return { from, text: plain }
  if (from === 'file' && name !== undefined && plain !== undefined && plain.length <= LINE_CHARS && safeLine(plain) === plain) return { from, ref: name, text: plain }
  if (from === 'packed' && name !== undefined && count(size) && count(mtimeMs)) return { from, ref: name, size, mtimeMs }
  if (from === 'tables' && plain !== undefined) return { from, text: plain }

  return undefined
}
