// What was refused to a member (PROTOCOL 19), from the member's own session to the boss: the line that session writes,
// the file as the office reads it, and the rows the books keep. Pure; the files are src/io/refused.ts.

import type { RefusedRow } from '../../types'
import { EVERY, isPermission, itemOf, itemWord, mayUseServer, mayUseSkill, pluginName } from './permissions'
import type { Rights } from './permissions'
import { oneLine, parseJson } from './text'

/** One line of `<office>/.crew/refused/<seat>.jsonl`. */
export type RefusedLine = { at: number; need: string; what: string }

/** How many lines a seat's file keeps, how many rows its books, and how long a row stays that nothing else ends. */
export const MAX_REFUSED_LINES = 50
export const MAX_REFUSED_ROWS = 8
export const REFUSED_MS = 14 * 24 * 60 * 60_000

const NEED_CHARS = 200
const WHAT_CHARS = 80

/** What can stand as a need: a permission of the catalog, a name behind its kind, or `claude` (Claude Code's own check). */
function needOf(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > NEED_CHARS) return undefined
  if (value === 'claude' || isPermission(value)) return value

  const item = itemOf(value)

  // `*` is no name that a call can bear: a line of it would offer "every skill" for one press.
  return item === undefined || item.kind === 'may' || item.name === EVERY ? undefined : itemWord(item)
}

/** A line as it may be written or taken from a file: undefined for anything else. The file is another session's: its texts are cut and made one line. */
export function refusedLineOf(value: unknown): RefusedLine | undefined {
  if (typeof value !== 'object' || value === null) return undefined

  const { at, need, what } = value as Record<string, unknown>
  const named = needOf(need)

  return named === undefined || typeof at !== 'number' || !Number.isFinite(at) || at < 0 ? undefined : { at, need: named, what: oneLine(typeof what === 'string' ? what : '', WHAT_CHARS) }
}

export function refusedLines(text: string | undefined): RefusedLine[] {
  return (text ?? '').split('\n').flatMap(line => {
    const read = line.trim() === '' ? undefined : refusedLineOf(parseJson(line))

    return read === undefined ? [] : [read]
  })
}

/** The file's text with one line more; it keeps its newest lines. */
export function withRefused(text: string | undefined, line: RefusedLine): string {
  const next = refusedLineOf(line)

  return [...refusedLines(text), ...(next === undefined ? [] : [next])]
    .slice(-MAX_REFUSED_LINES)
    .map(one => `${JSON.stringify(one)}\n`)
    .join('')
}

/** The member has what this was refused for. */
export function hasNeed(rights: Rights, need: string): boolean {
  if (isPermission(need)) return rights.may[need]

  const item = itemOf(need)

  if (item === undefined || item.kind === 'may') return false
  if (item.kind === 'skill') return mayUseSkill(rights, item.name)
  if (item.kind === 'mcp') return mayUseServer(rights, item.name)

  return rights.plugins.some(id => id === '*' || pluginName(id) === pluginName(item.name))
}

/**
 * The rows of a seat's books once these lines are taken in: one for each need, newest first, at most
 * `MAX_REFUSED_ROWS`. `lines`: those that came since the last look (the caller knows which: later than the newest row it
 * has seen). Gone: what the member has now, and what is older than 14 days.
 */
export function foldRefused(rows: readonly RefusedRow[], lines: readonly RefusedLine[], rights: Rights, now: number): RefusedRow[] {
  const byNeed = new Map(rows.map(row => [row.need, { ...row }]))

  for (const line of lines) {
    const seen = byNeed.get(line.need)

    // A clock that was set forward leaves no row that never grows old.
    byNeed.set(line.need, { need: line.need, what: line.what === '' ? (seen?.what ?? '') : line.what, n: (seen?.n ?? 0) + 1, at: Math.min(now, Math.max(seen?.at ?? 0, line.at)) })
  }

  return [...byNeed.values()]
    .filter(row => !hasNeed(rights, row.need) && now - row.at < REFUSED_MS)
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_REFUSED_ROWS)
}
