// How far a seat's branch is behind what it is compared with, as words: what a look knows of a seat (`BehindFacts`),
// what its row says of it (`behindRow`), the second line of a seat's row and the parts of the line `branch` in its
// open row, and the answers of `/crew fetch` and `/crew set <name> base=<branch>`. Pure: facts in, words out. The
// fetch itself is src/core/fetch.ts; reading the commits is src/io/refs.ts; the rounds are the office's (src/host).

import { ahead, fetchedAt, fresh, targetOf } from './fetch'
import type { CoreAnswers } from './coresync'
import type { FetchEnd, Follows } from './fetch'
import type { CrewFile, SeatRow } from './types'

/** How long after a round of fetches ended the next one starts. */
export const ROUND_MS = 10 * 60_000

/**
 * What one look knows of a seat with a base. Nothing in it depends on the clock, so a look that found nothing new
 * builds the same facts again.
 * - `base`: the member's base, as `crew.json` names it.
 * - `follows`: what that base follows, as the office last asked git; absent = not asked yet.
 * - `count`: how many commits the target has that the seat's folder lacks, for the two commits this look read;
 *   absent = no number is there (it was not counted yet, the count failed, a commit could not be read).
 * - `shallow`: the repository is a shallow clone, and a number can be too large.
 * - `crewAt`: when the office last fetched the base with success. `hisAt`: when the owner last fetched himself (the
 *   time of his repository's `FETCH_HEAD`). `last`: how the office's last fetch of the base ended, and when.
 *
 * For a sync of the seat's core (src/core/coresync.ts):
 * - `commits`: the commits this look read, by their full names: the seat's folder, the target, and the owner's local
 *   base where the target is another ref and its commit could be read. Absent while one of the first two is not known.
 * - `core`: what the last look at the seat's core found, kept only while it is of these very commits.
 * - `hisBranch`: the branch the owner's own folder stands on, as its `HEAD` file says; absent when that was not read.
 */
export type BehindFacts = {
  base: string
  follows?: Follows
  count?: number
  shallow: boolean
  crewAt?: number
  hisAt?: number
  last?: { end: FetchEnd['end']; at: number }
  commits?: { folder: string; target: string; base?: string }
  core?: CoreAnswers
  hisBranch?: string
}

/** A seat that has a base: a service member that works in a copy and was hired on a branch. `folder` is where its runs start, `source` the owner's repository. */
export type BehindSeat = { seat: string; folder: string; source: string; base: string }

/** The seats of a team that are compared with something. A custom member, a member without a copy and one hired on no branch are not among them. */
export function behindSeats(crew: CrewFile): BehindSeat[] {
  return crew.members.flatMap(one => (one.kind === 'service' && one.source !== undefined && one.worktree !== undefined && one.base !== undefined && one.base !== '' ? [{ seat: one.name, folder: one.root, source: one.source, base: one.base }] : []))
}

/** The ends of a fetch that count as "the office's last fetch failed" in a seat's open row. A fetch that is not made (`skip`) and one that lost a race are none; a branch that is gone has its own words. */
const FAILED: readonly FetchEnd['end'][] = ['failed', 'asks', 'time', 'lock', 'old']

/** Whole calendar days between two moments on the machine's own clock; 0 = the same day. `offsetMin`: minutes east of UTC, for a caller that knows better. */
export function daysAgo(ts: number, now: number, offsetMin?: number): number {
  const day = (at: number): number => Math.floor((at + (offsetMin ?? -new Date(at).getTimezoneOffset()) * 60_000) / 86_400_000)
  const days = day(now) - day(ts)

  return Number.isFinite(days) && days > 0 ? days : 0
}

/**
 * What a seat's row says of how far it is behind, at `now`; null when nothing is known of what its base follows.
 *
 * | `state` | When |
 * |---|---|
 * | `missing` | the base names no branch of the repository |
 * | `gone` | the base's branch is gone on its remote (the office's last fetch said so) |
 * | `stale` | the target is on a remote and was not fetched in the last 25 minutes, by the office or by the owner |
 * | `number` | the count is there (`count`); for a target on a remote only while it is fetched |
 * | `wait` | no number is there |
 */
export function behindRow(facts: BehindFacts, now: number, offsetMin?: number): SeatRow['behind'] {
  const { follows } = facts
  const target = follows === undefined ? undefined : targetOf(facts.base, follows)
  const none = { count: null, shallow: false, fetched: null, failed: null }

  if (follows === undefined) return null
  if (target === undefined) return { state: 'missing', base: facts.base, target: '', local: false, remote: '', ...none }

  const named = { base: facts.base, target: target.short, local: target.local, remote: follows.kind === 'remote' ? follows.remote : '' }
  const counted = facts.count === undefined ? { state: 'wait' as const, count: null } : { state: 'number' as const, count: facts.count }

  // A local target is never fetched, and its number is always shown.
  if (target.local) return { ...named, ...none, ...counted, shallow: facts.shallow }
  if (facts.last?.end === 'gone') return { state: 'gone', ...named, ...none }

  // A time ahead of the clock is left out (his `FETCH_HEAD` on a disk with another clock, a clock that was set
  // back): taken as the later one, it would hide a fetch of a minute ago for as long as it lies ahead.
  const known = (at: number | undefined): number | undefined => (ahead(at, now) ? undefined : at)
  const good = fetchedAt(known(facts.crewAt), known(facts.hisAt))
  const bad = facts.last !== undefined && FAILED.includes(facts.last.end) && (good === undefined || facts.last.at > good) ? facts.last.at : undefined
  const when = (at: number | undefined): { at: number; daysAgo: number } | null => (at === undefined ? null : { at, daysAgo: daysAgo(at, now, offsetMin) })
  const times = { fetched: when(good), failed: when(bad) }

  if (!fresh(good, now)) return { state: 'stale', ...named, ...none, ...times }

  return { ...named, ...counted, shallow: facts.shallow, ...times }
}

/** `text` cut to its last `max` chars behind the mark `… `: the end of a branch's name is the part that differs from its neighbours'. */
function endOf(text: string, max: number): string {
  return text.length <= max ? text : `… ${text.slice(text.length - Math.max(0, max - 2))}`
}

/** How many characters of a branch's name the second line keeps beside the mark before the number part leaves. */
const NAME_LEAST = 8

/**
 * The branch as the second line of a seat's row writes it: a branch of the seat's own (`crew/<seat>/…`) as `…/` and
 * the rest, since the seat's name stands directly above it; any other name whole; `no branch` on none; '' when
 * nothing is known.
 */
export function branchShort(seat: string, head: SeatRow['head']): string {
  if (head === null) return ''
  if (head.branch === '') return 'no branch'

  const own = `crew/${seat}/`

  return head.branch.startsWith(own) && head.branch.length > own.length ? `…/${head.branch.slice(own.length)}` : head.branch
}

/** The number part of a seat's second line: `3 behind`, `up to date`, each with ` · local` for a local target; `not fetched`; `gone on origin`; '' when there is nothing to say. */
export function behindWord(behind: SeatRow['behind']): string {
  if (behind === null) return ''
  if (behind.state === 'stale') return 'not fetched'
  if (behind.state === 'gone') return `gone on ${behind.remote}`
  if (behind.state !== 'number' || behind.count === null) return ''

  return `${behind.count === 0 ? 'up to date' : `${behind.count} behind`}${behind.local ? ' · local' : ''}`
}

/**
 * The second line of a seat's row in `room` cells, as the two texts it is drawn in: `lead` (the branch, ` · `, the
 * number part, and the ` · ` in front of the sign) and `sign`, the sign of the seat's core (`core behind`, `core ?`,
 * `sync ordered`, `syncing`), which is a text of its own because it is not dim; `warn` says it stands in the warning
 * colour. The line is `lead + sign`.
 *
 * Too wide: the branch's name is cut at its start, down to 8 characters of it beside the mark `… `; if that is not
 * enough the number part leaves (also `not fetched` and `gone on origin`, ` · local` with it), and the name gets back
 * what then fits beside the sign; if that is still not enough the sign leaves too, and the name has the line. Both
 * are '' when nothing is known at all: no second line.
 */
export function secondParts(row: Pick<SeatRow, 'name' | 'head' | 'behind'> & { core?: SeatRow['core'] }, room: number): { lead: string; sign: string; warn: boolean } {
  const name = branchShort(row.name, row.head)
  const word = behindWord(row.behind)
  const sign = row.core?.sign ?? ''
  const warn = row.core?.warn === true
  const none = { lead: '', sign: '', warn: false }
  // What can stand behind the name, in the order in which a part gives way: the number part first, the sign last.
  const both: [string, string][] = word === '' && sign === '' ? [] : [[word, sign]]
  const alone: [string, string][] = word !== '' && sign !== '' ? [['', sign]] : []

  for (const [number, mark] of [...both, ...alone]) {
    const before = number !== '' && mark !== '' ? `${number} · ` : number
    const size = before.length + mark.length

    if (name === '') {
      if (size <= room) return { lead: before, sign: mark, warn: mark !== '' && warn }
    } else if (room - size - 3 >= Math.min(name.length, NAME_LEAST + 2)) {
      return { lead: `${endOf(name, room - size - 3)} · ${before}`, sign: mark, warn: mark !== '' && warn }
    }
  }

  return name === '' ? none : { ...none, lead: endOf(name, room) }
}

/** The second line of a seat's row as one text (`secondParts` says what gives way). */
export function secondLine(row: Pick<SeatRow, 'name' | 'head' | 'behind'> & { core?: SeatRow['core'] }, room: number): string {
  const parts = secondParts(row, room)

  return parts.lead + parts.sign
}

/** A time of today as a clock time, an older one as an age in days. */
function whenText(time: { at: number; daysAgo: number }, clock: (ts: number) => string): string {
  return time.daysAgo === 0 ? clock(time.at) : `${time.daysAgo} d ago`
}

/**
 * The parts of the line `branch` in a seat's open row that follow the branch's name: what it is compared with, and
 * when that was fetched. No part for a seat that is compared with nothing.
 *
 * - `3 behind origin/main` · `up to date with origin/main` · `origin/main` (no number is shown)
 * - `origin/release/2.5 is gone on origin`
 * - `3 behind main (local)` · `up to date with main (local)` · `main (local)`
 * - `base release/2.5 is not a branch here`
 * - `(shallow clone)` behind a number that can be too large
 * - `fetched 09:50` · `fetch failed 10:10`, `last fetched 09:50` · `fetch failed 10:10`, `never fetched` · `never
 *   fetched`; none for a local target, a branch that is gone and a base that is no branch
 */
export function comparedParts(behind: SeatRow['behind'], clock: (ts: number) => string): string[] {
  if (behind === null) return []
  if (behind.state === 'missing') return [`base ${behind.base} is not a branch here`]
  if (behind.state === 'gone') return [`${behind.target} is gone on ${behind.remote}`]

  const name = behind.local ? `${behind.target} (local)` : behind.target
  const shown = behind.state === 'number' && behind.count !== null
  const compared = `${!shown ? '' : behind.count === 0 ? 'up to date with ' : `${behind.count} behind `}${name}${shown && behind.shallow ? ' (shallow clone)' : ''}`

  if (behind.local) return [compared]

  const good = behind.fetched === null ? 'never fetched' : `fetched ${whenText(behind.fetched, clock)}`

  return behind.failed === null ? [compared, good] : [compared, `fetch failed ${whenText(behind.failed, clock)}`, behind.fetched === null ? good : `last ${good}`]
}

// ---------------------------------------------------------------------------------------------------------------
// `/crew fetch`
// ---------------------------------------------------------------------------------------------------------------

export const FETCH_OFF = 'fetching is off'
export const FETCH_ON = 'fetching is on'
export const FETCH_USAGE = 'usage: /crew fetch [on|off]'
/** `/crew fetch` where no member's base follows a branch of a remote, as far as the office knows. */
export const FETCH_NOTHING = 'nothing to fetch'

/** `fetching 3 repositories`: what `/crew fetch` answers at once. */
export function fetchingText(repositories: number): string {
  return repositories === 0 ? FETCH_NOTHING : `fetching ${repositories} ${repositories === 1 ? 'repository' : 'repositories'}`
}

// ---------------------------------------------------------------------------------------------------------------
// `/crew set <name> base=<branch>`
// ---------------------------------------------------------------------------------------------------------------

/** `base` is not set together with another setting: its answer and its refusals are its own. */
export const BASE_ALONE = 'base is set by itself: /crew set <name> base=<branch>'

/**
 * The words of `/crew set <name> …` when they set the base: `base=release/2.5`, `base release/2.5`, `--base=…`.
 * Undefined when they name no base; `error` when the base is named with another setting, or without a value.
 */
export function baseWords(words: string[]): { base: string } | { error: string } | undefined {
  const named = (word: string): boolean => /^-*base(=|$)/i.test(word)

  if (!words.some(named)) return undefined

  const [first = '', second] = words
  const eq = first.indexOf('=')

  if (!named(first) || words.length !== (eq < 0 ? 2 : 1)) return { error: BASE_ALONE }

  return { base: (eq < 0 ? (second ?? '') : first.slice(eq + 1)).trim() }
}

/**
 * Why a name cannot be a member's base, or undefined. The test of the hire: one word, nothing in it that a shell
 * reads as more than a name (the base stands in a command line the member is shown), no `-` in front. And no branch
 * under `crew/`: those are the members' own.
 */
export function baseRefusal(name: string): string | undefined {
  if (name === '' || /\s/.test(name) || name.startsWith('-') || /[;&|<>()$`'"\\!*?[\]{}~^:#]/.test(name) || /[\u0000-\u001f\u007f]/.test(name)) return `"${name}" cannot be a base`

  return name.startsWith('crew/') ? "crew/… is a member's own branch" : undefined
}

/** `payments has no copy`. */
export function noCopy(name: string): string {
  return `${name} has no copy`
}

/** The base is no local branch of the owner's repository: with the remote that has it, how he makes it. */
export function noBranch(base: string, folder: string, remote?: string): string {
  return remote === undefined ? `no branch ${base} in ${folder}` : `no local branch ${base} in ${folder} (git branch ${base} ${remote}/${base} makes it)`
}

/** Git gave no answer about the base: nothing is changed. */
export function noAnswer(folder: string): string {
  return `git did not answer in ${folder}: the base stays as it is`
}

/**
 * `payments: base release/2.5 · from its next wake`, and where the member has a conversation and the base is another
 * one than before: ` · its next prompt is billed anew`, with ` (~$1.44)` where a price is known.
 */
export function baseAnswer(name: string, base: string, anew: boolean, price: string | undefined): string {
  return `${name}: base ${base} · from its next wake${anew ? ` · its next prompt is billed anew${price === undefined ? '' : ` (~${price})`}` : ''}`
}

/** The words after `git -C <source>` that list the repository's remotes. */
export const REMOTES_WORDS = ['remote']

/** The names `git remote` lists, each one plain word; in the order of their names. */
export function parseRemotes(stdout: string): string[] {
  return stdout
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line !== '' && !line.startsWith('-') && !/[\s\u0000-\u001f\u007f\\:]/.test(line) && line.length <= 256)
    .sort()
}

/** The words after `git -C <source>` that ask which of `remotes` has the branch `base` as this machine last fetched it. */
export function onRemotesWords(remotes: string[], base: string): string[] {
  return ['for-each-ref', '--format=%(refname)', ...remotes.map(remote => `refs/remotes/${remote}/${base}`)]
}

/**
 * The first remote by name that has the branch, from git's answer to `onRemotesWords`. Only a line that is exactly
 * a ref that was asked for counts: git also answers for `release/2.5` when it is asked for `release`.
 */
export function remoteWith(stdout: string, remotes: string[], base: string): string | undefined {
  const lines = new Set(stdout.split(/\r?\n/).map(line => line.trim()))

  return [...remotes].sort().find(remote => lines.has(`refs/remotes/${remote}/${base}`))
}
