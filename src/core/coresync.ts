// A sync of a member's core (step 7, part B). The core is the member's service document; a sync is the run in which
// the member merges what its work is cut from and corrects that document. Here are the decisions and the words, and
// nothing that reads a file or starts a process:
//
// - the marks a member's core is judged by (`CoreMarks`): `synced`, one commit of the target the core was checked
//   against, and `seen`, up to eight commits of the member's own folder;
// - the questions to git as words, what each answer says, and one look at a core as its seven steps (`coreLook`),
//   written over a function that asks git, so that the look decides the same way whoever plays git;
// - the record of an open sync and its moves (`CoreSync`);
// - what a seat's row says of its core (`coreRow`), whether a sync is refused (`coreRefusal`), and every text: the
//   question, the answers of `/crew sync`, the part of a mail that asks the member for a sync, the line that follows
//   an order whose branch is still to be made.
//
// The one place that starts git for these questions is src/io/coresync.ts; the office applies what a look found
// (src/host/host.ts).
//
// not run: no sync was ever read by a real model, and nothing here was run on Windows. What git answers to each
// question was recorded from git 2.50.1 on macOS in a folder outside the project, and the look (`coreLook`) was run
// there against that git: the member's work merged by a merge commit, by a fast-forward, as a squash and as a rebase,
// a target that was pushed over, marks that were pruned. The office that applies a look never met a real git.

import { behindRow } from './behind'
import type { BehindFacts } from './behind'
import { atLimit, limitNote } from './books'
import { findMember, limitOf } from './config'
import { branchPrefix, copyDoc } from './copies'
import { targetOf } from './fetch'
import { ownWords } from './frames'
import { isCommit } from './refs'
import { clock, firstLine, usd } from './text'
import { ONBOARD } from './types'
import type { Envelope, ExecEnd, Member, PlanInput, SeatRow } from './types'

// ---------------------------------------------------------------------------------------------------------------
// The marks
// ---------------------------------------------------------------------------------------------------------------

/** How many `seen` commits are kept: a ninth pushes the oldest out. */
export const SEEN_MOST = 8
/** A mark git has not named for this long leaves the books. */
export const UNNAMED_MS = 24 * 3_600_000

/**
 * What a member's core was checked against.
 * - `synced`: one commit of the target. A commit takes its place only where it holds the old one, or where the
 *   target no longer holds the old one (the target was rewritten): a late answer never moves it back along the
 *   target's own history.
 * - `seen`: commits of the member's own folder at which its core was in order, oldest first, `SEEN_MOST` at most.
 * - `unnamed`: marks git did not name at the last look, each with the time it first did not.
 * - `cut`: left by a change of the base: the branch the folder stood on then, and the base the member had. While the
 *   folder still stands on that branch no sync is offered.
 * - `hired`: left by a hire: the onboarding was not reported done yet, so there is no service document to judge.
 *   It goes with the first mark, and when the onboarding was reported done and git did not name the folder's commit.
 *
 * No `synced` and no `seen`: the core was never checked.
 */
export type CoreMarks = { synced?: string; seen: string[]; unnamed?: Record<string, number>; cut?: { branch: string; base: string }; hired?: true }

/** Every mark once, `synced` first. */
export function marksList(marks: CoreMarks | undefined): string[] {
  if (marks === undefined) return []

  return [...new Set([...(marks.synced === undefined ? [] : [marks.synced]), ...marks.seen])]
}

/** The marks as one word: two sets of marks are the same exactly when their words are. */
export function marksKey(marks: CoreMarks | undefined): string {
  return marks === undefined ? '' : `${marks.synced ?? ''}|${marks.seen.join(',')}`
}

/** A record with no mark, as a change of the base leaves it. */
export function noMarks(cut?: { branch: string; base: string }): CoreMarks {
  return { seen: [], ...(cut === undefined ? {} : { cut }) }
}

/** The record of a hire: no mark, and no service document yet. */
export function hiredMarks(): CoreMarks {
  return { seen: [], hired: true }
}

/** The onboarding was reported done: with the folder's commit as git names it the first mark, without one no mark. */
export function onboardedMarks(marks: CoreMarks | undefined, commit: string | undefined): CoreMarks {
  const { hired: _, ...rest } = marks ?? noMarks()

  return commit === undefined ? rest : joinSeen(rest, commit)
}

function tidy(marks: CoreMarks): CoreMarks {
  const unnamed = Object.fromEntries(Object.entries(marks.unnamed ?? {}).filter(([commit]) => commit === marks.synced || marks.seen.includes(commit)))

  return { ...(marks.synced === undefined ? {} : { synced: marks.synced }), seen: marks.seen, ...(Object.keys(unnamed).length === 0 ? {} : { unnamed }), ...(marks.cut === undefined ? {} : { cut: marks.cut }) }
}

/**
 * The folder's commit joins `seen` (newest last). One that is `synced` or in the list already changes nothing. A
 * ninth pushes one out: one git did not name goes first, else the oldest.
 */
export function joinSeen(marks: CoreMarks, commit: string): CoreMarks {
  if (!isCommit(commit) || commit === marks.synced || marks.seen.includes(commit)) return marks

  const seen = [...marks.seen, commit]

  while (seen.length > SEEN_MOST) {
    const lost = seen.findIndex(one => one !== commit && marks.unnamed?.[one] !== undefined)

    seen.splice(lost < 0 ? 0 : lost, 1)
  }

  return tidy({ ...marks, seen })
}

/**
 * `synced` becomes `commit`. The caller has made sure that it may (`commit` holds the old one, there was none, or
 * the target no longer holds the old one). A `seen` commit equal to it leaves the list, and so does `gone` (the `seen` commit whose part was the
 * same as the target's).
 */
export function moveSynced(marks: CoreMarks, commit: string, gone?: string): CoreMarks {
  return tidy({ ...marks, synced: commit, seen: marks.seen.filter(one => one !== commit && one !== gone) })
}

/**
 * Step 1 of a look taken into the marks: a mark git named is no longer noted as unnamed; one it did not name is
 * noted with `now`, and leaves when it has been unnamed for a day. `known`: the marks to ask the look's other
 * questions with, `synced` first.
 */
export function namedMarks(marks: CoreMarks, named: string[], now: number): { marks: CoreMarks; known: string[] } {
  const unnamed: Record<string, number> = {}
  const stays = (commit: string): boolean => {
    if (named.includes(commit)) return true

    const since = marks.unnamed?.[commit] ?? now

    // A clock that was set back does not keep a dead mark for good, nor take a live one at once.
    if (now - since >= UNNAMED_MS) return false

    unnamed[commit] = Math.min(since, now)

    return true
  }
  const synced = marks.synced !== undefined && stays(marks.synced) ? marks.synced : undefined
  const seen = marks.seen.filter(stays)
  const next = tidy({ ...(synced === undefined ? {} : { synced }), seen, unnamed, ...(marks.cut === undefined ? {} : { cut: marks.cut }) })

  return { marks: next, known: marksList(next).filter(commit => named.includes(commit)) }
}

/**
 * Step 5 taken into the marks: of the `seen` commits that were asked about, those git names as independent stay;
 * `synced` stays whatever git names, and so does a `seen` commit that was not asked about.
 */
export function keepIndependent(marks: CoreMarks, asked: string[], independent: string[]): CoreMarks {
  return tidy({ ...marks, seen: marks.seen.filter(one => one !== marks.synced && (!asked.includes(one) || independent.includes(one))) })
}

function commitList(value: unknown, most: number): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((one): one is string => typeof one === 'string' && isCommit(one)))].slice(-most) : []
}

function oneWord(value: unknown, max = 512): string | undefined {
  // A branch's name stands in a line the owner reads: one visible line, of a bounded length.
  return typeof value === 'string' && value.length <= max && !/[\u0000-\u001f\u007f\u2028\u2029]/.test(value) ? value : undefined
}

/** The marks as the books or `.crew/sync.json` hold them, read as a stranger's text; undefined when there is no such record. */
export function coreMarksOf(value: unknown): CoreMarks | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined

  const raw = value as Record<string, unknown>
  const synced = typeof raw.synced === 'string' && isCommit(raw.synced) ? raw.synced : undefined
  const seen = commitList(raw.seen, SEEN_MOST).filter(one => one !== synced)
  const unnamed: Record<string, number> = {}
  const cut = typeof raw.cut === 'object' && raw.cut !== null ? (raw.cut as Record<string, unknown>) : undefined
  const branch = oneWord(cut?.branch)
  const base = oneWord(cut?.base)

  if (typeof raw.unnamed === 'object' && raw.unnamed !== null && !Array.isArray(raw.unnamed)) {
    for (const [commit, since] of Object.entries(raw.unnamed as Record<string, unknown>)) {
      if (typeof since === 'number' && Number.isFinite(since) && (commit === synced || seen.includes(commit))) unnamed[commit] = since
    }
  }

  const marks = tidy({ ...(synced === undefined ? {} : { synced }), seen, unnamed, ...(branch === undefined || base === undefined ? {} : { cut: { branch, base } }) })

  return raw.hired === true && synced === undefined && seen.length === 0 ? { ...marks, hired: true } : marks
}

// ---------------------------------------------------------------------------------------------------------------
// The record of an open sync
// ---------------------------------------------------------------------------------------------------------------

/**
 * A sync the owner ordered and that is not over yet.
 * - `ordered`: nothing was sent. `how`: `now` (the office starts a run for it) or `mail` (it rides the next mail).
 * - `sent`: a run of the member is in flight, or waits to be settled, and its mail may carry the text. `commit`: the
 *   target's commit the text names. `branch`: the branch the folder stood on then. `target`: the target's name as
 *   the text writes it.
 * - `ended`: that run ended with a result, and git has yet to say whether the member's branch holds the commit.
 *   `said`: the last line the run wrote.
 * `at`: when it was ordered.
 */
export type CoreSync = { state: 'ordered' | 'sent' | 'ended'; how: 'now' | 'mail'; at: number; commit?: string; branch?: string; target?: string; said?: string }

export function orderedSync(how: 'now' | 'mail', at: number): CoreSync {
  return { state: 'ordered', how, at }
}

/** `ordered` becomes `sent`: the run that is put in flight carries it. */
export function sentSync(order: CoreSync, with_: { commit: string; branch: string; target: string }): CoreSync {
  return { state: 'sent', how: order.how, at: order.at, commit: with_.commit, branch: with_.branch, target: with_.target }
}

/**
 * `sent` becomes `ordered` again: the next mail gets the text anew. `spent`: the run that carried the text may have
 * been paid for (the model answered and the run ended without a result, or nobody knows how it ended). One yes to
 * `now` buys one such run, so the order then rides the member's next mail and starts no run of its own.
 */
export function againSync(sync: CoreSync, spent = false): CoreSync {
  return { state: 'ordered', how: spent ? 'mail' : sync.how, at: sync.at }
}

/**
 * `sent` becomes `ended`: the run ended with a result. `said`: the last line the run wrote, which is where the sync's
 * text asks the member to say why a merge could not be done; up to 120 characters, and '' where the run's final text
 * is one of the mod's own.
 */
export function endedSync(sync: CoreSync, said: string): CoreSync {
  return { ...sync, state: 'ended', said: ownWords(said) ? '' : firstLine(said.split('\n').reverse().join('\n'), 120) }
}

/** The record as the books hold it, read as a stranger's text. */
export function coreSyncOf(value: unknown): CoreSync | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined

  const raw = value as Record<string, unknown>
  const state = raw.state === 'ordered' || raw.state === 'sent' || raw.state === 'ended' ? raw.state : undefined
  // Only the word `now` starts a run: a record whose `how` cannot be read rides the next mail, and costs no run of
  // its own that the owner did not ask for.
  const how = raw.how === 'now' ? 'now' : 'mail'
  const at = typeof raw.at === 'number' && Number.isFinite(raw.at) ? raw.at : 0

  if (state === undefined) return undefined
  if (state === 'ordered') return { state, how, at }

  const commit = typeof raw.commit === 'string' && isCommit(raw.commit) ? raw.commit : undefined
  const branch = oneWord(raw.branch)
  const target = oneWord(raw.target)

  // A record that names no commit cannot be settled: it is an order again.
  if (commit === undefined || branch === undefined || target === undefined) return { state: 'ordered', how, at }

  return { state, how, at, commit, branch, target, ...(state === 'ended' ? { said: firstLine(typeof raw.said === 'string' ? raw.said : '', 120) } : {}) }
}

// ---------------------------------------------------------------------------------------------------------------
// The questions to git, as words, and what an answer says
// ---------------------------------------------------------------------------------------------------------------
//
// Each list is the words behind `git -C <folder>`. Every commit in them is a full name that was read from a file or
// from git before (`isCommit`), so no word of a stranger stands where git reads an option.

/** An answer of git, or undefined when the command did not start. */
export type GitEnd = Pick<ExecEnd, 'code' | 'stdout' | 'stderr'> & { failed?: ExecEnd['failed'] }

/** Asks git in a folder; undefined when nothing came back. Never rejects. */
export type AskGit = (folder: string, words: string[]) => Promise<GitEnd | undefined>

/** Which of these commits git knows (step 1). */
export function knownWords(marks: string[]): string[] {
  return ['rev-list', '--no-walk', '--ignore-missing', ...marks]
}

/** The member's part as the count's pathspec: the whole repository, or the folder it owns (written with `/`), from the top and taken literally. */
export function partOf(owns: string): string {
  return owns === '' ? ':/' : `:(top,literal)${owns}`
}

/** How many commits that are no merges `tips` have in the member's part and `not` have not (step 2; with `full` the test of step 4). */
export function countWords(tips: string[], not: string[], owns: string, full = false): string[] {
  return ['rev-list', '--count', '--no-merges', ...(full ? ['--full-history'] : []), ...tips, '--not', ...not, '--', partOf(owns)]
}

/** The member's part at a commit, as git names its content (step 3; with `owns` '' the commit's whole tree, step 6). */
export function treeWords(commit: string, owns: string): string[] {
  return ['rev-parse', owns === '' ? `${commit}^{tree}` : `${commit}:${owns}`]
}

/** How many commits `folder` has that no mark holds (step 4): 0 says a mark holds the folder's commit. */
export function heldWords(folder: string, marks: string[]): string[] {
  return ['rev-list', '--count', folder, '--not', ...marks, '--']
}

/** The marks no other mark holds (step 5). */
export function independentWords(marks: string[]): string[] {
  return ['merge-base', '--independent', ...marks]
}

/** Where two commits part (step 6). */
export function forkWords(a: string, b: string): string[] {
  return ['merge-base', a, b]
}

/** How the local base lies to its target (step 7, and the line that follows an order): what only the first has, what only the second has. */
export function pairWords(base: string, target: string): string[] {
  return ['rev-list', '--left-right', '--count', `${base}...${target}`]
}

/** Whether `tip` holds `commit`. */
export function holdsWords(commit: string, tip: string): string[] {
  return ['merge-base', '--is-ancestor', commit, tip]
}

/** Whether a branch exists. */
export function branchWords(branch: string): string[] {
  return ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]
}

/** The commit a folder stands on, as git names it. */
export const HEAD_WORDS = ['rev-parse', 'HEAD']

function lines(end: GitEnd): string[] {
  return end.stdout.split(/\r?\n/).filter(line => line !== '')
}

/** An answer counts only when the command ran to its end with exit code 0. */
function good(end: GitEnd | undefined): end is GitEnd {
  return end !== undefined && end.failed === undefined && end.code === 0
}

/** The commits an answer lists, a line each; undefined when git did not answer. */
export function commitsOf(end: GitEnd | undefined): string[] | undefined {
  if (!good(end)) return undefined

  const all = lines(end)

  return all.every(isCommit) ? all : undefined
}

/** The one number of an answer; undefined when git did not answer with one. */
export function numberOf(end: GitEnd | undefined): number | undefined {
  const text = good(end) ? end.stdout.trim() : ''

  return /^\d{1,9}$/.test(text) ? Number(text) : undefined
}

/** The one object an answer names; undefined when git named none. */
export function objectOf(end: GitEnd | undefined): string | undefined {
  const all = good(end) ? lines(end) : []

  return all.length === 1 && isCommit(all[0] ?? '') ? all[0] : undefined
}

/** The two numbers of `rev-list --left-right --count`: what only the left side has, what only the right side has. */
export function pairOf(end: GitEnd | undefined): [number, number] | undefined {
  const found = good(end) ? /^(\d{1,9})\t(\d{1,9})$/.exec(end.stdout.trim()) : null

  return found === null ? undefined : [Number(found[1]), Number(found[2])]
}

/**
 * The answer of a question that answers by its exit code: `yes` (0), `no` (1), `unknown` (128 with git's own words
 * for a name it does not know: such a commit is held by nothing). Undefined for every other end: git did not answer.
 */
export function yesNoOf(end: GitEnd | undefined): 'yes' | 'no' | 'unknown' | undefined {
  if (end === undefined || end.failed !== undefined) return undefined
  if (end.code === 0) return 'yes'
  if (end.code === 1) return 'no'

  return end.code === 128 && /Not a valid (commit|object) name/.test(end.stderr) ? 'unknown' : undefined
}

/** Whether git ran and ended by itself: an answer with another exit code than 0 is still git's own, a command that was stopped at its time or never started is none. */
function ran(end: GitEnd | undefined): boolean {
  return end !== undefined && end.failed === undefined
}

// ---------------------------------------------------------------------------------------------------------------
// One look at a core
// ---------------------------------------------------------------------------------------------------------------

/**
 * What a look is asked for.
 * - `source`: the owner's repository, where git is asked. `owns`: the folder the member owns in it, '' for all of it.
 * - `target`, `folder`: the two commits of part A's count. `base`: the local base's commit, where it is known; for a
 *   local target that is the target's own. `remote`: the base follows a branch of a remote.
 * - `marks`: the member's marks as the books hold them.
 * - `busy`: a run of the member is in progress, or a sync of it is sent or ended: the folder's commit is not tested.
 * - `behind`: part A's number for the two commits, where there is one.
 */
export type CoreLookInput = { source: string; owns: string; target: string; folder: string; base?: string; remote: boolean; marks: CoreMarks; busy: boolean; behind?: number; now: number }

/**
 * What a look found, kept with the commits it was asked for.
 * - `target`, `folder`, `base`, `busy`: as the look was asked. `marks`: the marks as the look left them (`marksKey`).
 * - `count`: how many commits the target has in the member's part since the core was last checked. Absent with
 *   `none`: git names no mark, so there is nothing to count from. Absent without it: git did not answer.
 * - `file`: where the count is 0 and the branch is behind: whether a merge of the target would change a file.
 * - `pair`: where the base follows a branch of a remote: what only the local base has, what only the target has.
 * - `failed`: a question that the look needs got no answer: `time` when git did not come back, `code` when it ended
 *   with an error of its own. The look is made again later.
 * - `unnamed`: a mark is there that git did not name.
 */
export type CoreAnswers = { target: string; folder: string; base?: string; marks: string; busy?: true; at: number; count?: number; none?: true; file?: boolean; pair?: [number, number]; failed?: 'time' | 'code'; unnamed?: true }

/** The answers as `.crew/sync.json` holds them, read as a stranger's text. */
export function coreAnswersOf(value: unknown): CoreAnswers | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined

  const raw = value as Record<string, unknown>
  const whole = (one: unknown): one is number => typeof one === 'number' && Number.isInteger(one) && one >= 0 && one < 1e9

  if (typeof raw.target !== 'string' || !isCommit(raw.target) || typeof raw.folder !== 'string' || !isCommit(raw.folder) || typeof raw.marks !== 'string' || raw.marks.length > 1024) return undefined

  const pair = Array.isArray(raw.pair) && raw.pair.length === 2 && whole(raw.pair[0]) && whole(raw.pair[1]) ? ([raw.pair[0], raw.pair[1]] as [number, number]) : undefined

  return {
    target: raw.target,
    folder: raw.folder,
    ...(typeof raw.base === 'string' && isCommit(raw.base) ? { base: raw.base } : {}),
    marks: raw.marks,
    ...(raw.busy === true ? { busy: true } : {}),
    at: typeof raw.at === 'number' && Number.isFinite(raw.at) ? raw.at : 0,
    ...(whole(raw.count) ? { count: raw.count } : {}),
    ...(raw.none === true ? { none: true } : {}),
    ...(typeof raw.file === 'boolean' ? { file: raw.file } : {}),
    ...(pair === undefined ? {} : { pair }),
    ...(raw.failed === 'time' || raw.failed === 'code' ? { failed: raw.failed } : {}),
    ...(raw.unnamed === true ? { unnamed: true } : {}),
  }
}

/** Whether answers that were kept are those of this look's commits and marks: such a look asks nothing again. */
export function sameLook(kept: CoreAnswers | undefined, input: Pick<CoreLookInput, 'target' | 'folder' | 'base' | 'marks' | 'busy'>): boolean {
  return kept !== undefined && kept.target === input.target && kept.folder === input.folder && kept.base === input.base && kept.marks === marksKey(input.marks) && (kept.busy === true) === input.busy
}

/**
 * One look at a core, in the order of its seven steps. `ask` plays git. Nothing is changed here: the marks as the
 * look would leave them and its answers are handed back, and the office takes them into the books in its cycle.
 *
 * 1. Which marks git knows. A mark it does not name is left out of every question below.
 * 2. The count, from the marks git knows. With no such mark there is no count.
 * 3. Where the count is 1 or more: whether the member's part at the target is the same as at a mark. Then the count
 *    is 0 and the target's commit becomes `synced`: where the target holds the old `synced`, and where it does not
 *    (the target was rewritten). Where git does not say which, nothing changes and the count is not known.
 * 4. Unless the member is busy or a mark holds the folder's commit: whether the folder's commit takes nothing away
 *    from what the target and the local base have in the member's part. Then it joins `seen`.
 * 5. `seen` commits another mark holds leave.
 * 6. Where the count is 0 and the branch is behind: whether a merge of the target would change a file. It would not
 *    where the target's files are those of the commit the two parted at, and not where they are the folder's own.
 * 7. Where the base follows a branch of a remote: how the local base lies to its target.
 */
export async function coreLook(input: CoreLookInput, ask: AskGit): Promise<{ marks: CoreMarks; answers: CoreAnswers }> {
  const { source, owns, target, folder, now } = input
  const git = (words: string[]): Promise<GitEnd | undefined> => ask(source, words)
  let marks = input.marks
  let count: number | undefined
  let none = false
  let file: boolean | undefined
  let pair: [number, number] | undefined
  let failed: 'time' | 'code' | undefined
  let known: string[] = []
  const miss = (end: GitEnd | undefined): void => {
    failed = ran(end) ? (failed ?? 'code') : 'time'
  }
  const listed = marksList(marks)

  if (listed.length === 0) {
    none = true
  } else {
    // Step 1.
    const end = await git(knownWords(listed))
    const named = commitsOf(end)

    if (named === undefined) {
      miss(end)
    } else {
      const next = namedMarks(marks, named, now)

      marks = next.marks
      known = next.known
      none = known.length === 0
    }
  }

  if (known.length > 0) {
    // Step 2.
    const end = await git(countWords([target], known, owns))

    count = numberOf(end)

    if (count === undefined) miss(end)
  }

  if (count !== undefined && count >= 1) {
    // Step 3: one commit at a time. Git stops at the first name it does not know, and no answer means "another part".
    const there = objectOf(await git(treeWords(target, owns)))
    let same: string | undefined

    if (there !== undefined) {
      for (const mark of known) {
        if (objectOf(await git(treeWords(mark, owns))) === there) {
          same = mark
          break
        }
      }
    }

    if (same !== undefined) {
      const old = marks.synced
      // Whether the target holds the commit the core was checked against before. Yes: the mark moves forward. No:
      // the target was rewritten, and the mark moves to it. No answer: nothing changes, and the look is made again.
      // (Nothing to ask where there is no such commit, where it is the target itself, or where git does not know it.)
      const before = old !== undefined && old !== target && known.includes(old) ? old : undefined
      const end = before === undefined ? undefined : await git(holdsWords(before, target))
      const held = before === undefined ? 'yes' : yesNoOf(end)

      if (held === 'yes' || held === 'no') {
        count = 0
        marks = moveSynced(marks, target, same === old ? undefined : same)
        known = marksList(marks).filter(one => one === target || known.includes(one))
      } else {
        count = undefined
        miss(end)
      }
    }
  }

  if (known.length > 0 && !input.busy && input.base !== undefined && !known.includes(folder)) {
    // Step 4.
    const held = numberOf(await git(heldWords(folder, known)))

    if (held !== undefined && held > 0) {
      const tips = [...new Set([target, input.base])]
      const without = numberOf(await git(countWords(tips, known, owns, true)))
      const with_ = without === undefined ? undefined : numberOf(await git(countWords(tips, [...known, folder], owns, true)))

      if (without !== undefined && without === with_) {
        marks = joinSeen(marks, folder)
        known = marksList(marks).filter(one => one === folder || known.includes(one))
      }
    }
  }

  if (known.length >= 2) {
    // Step 5.
    const independent = commitsOf(await git(independentWords(known)))

    if (independent !== undefined) {
      marks = keepIndependent(marks, known, independent)
      known = marksList(marks).filter(one => known.includes(one))
    }
  }

  if (count === 0 && input.behind !== undefined && input.behind >= 1) {
    // Step 6.
    const fork = objectOf(await git(forkWords(folder, target)))
    const from = fork === undefined ? undefined : objectOf(await git(treeWords(fork, '')))
    const to = from === undefined ? undefined : objectOf(await git(treeWords(target, '')))

    if (from !== undefined && to !== undefined) {
      file = from !== to

      if (file) {
        // The target changed files since the two parted, and the folder may hold every one of them already: the
        // member's own work was merged as one new commit (a squash) or as copies of its commits (a rebase), and
        // nothing else moved. A merge of a commit whose files are the folder's own changes no file. With no answer
        // the reading stays "a merge would change a file".
        const here = objectOf(await git(treeWords(folder, '')))

        if (here === to) file = false
      }
    }
  }

  if (input.remote && input.base !== undefined) {
    // Step 7.
    pair = input.base === target ? [0, 0] : pairOf(await git(pairWords(input.base, target)))
  }

  return {
    marks,
    answers: {
      target,
      folder,
      ...(input.base === undefined ? {} : { base: input.base }),
      marks: marksKey(marks),
      ...(input.busy ? { busy: true } : {}),
      at: now,
      ...(count === undefined ? {} : { count }),
      ...(none ? { none: true } : {}),
      ...(file === undefined ? {} : { file }),
      ...(pair === undefined ? {} : { pair }),
      ...(failed === undefined ? {} : { failed }),
      ...(marks.unnamed === undefined ? {} : { unnamed: true }),
    },
  }
}

// ---------------------------------------------------------------------------------------------------------------
// What is known of one member's core, and what follows from it
// ---------------------------------------------------------------------------------------------------------------

/** Why a run cannot be started for a member now. */
export type CoreStop = 'paused' | 'limit' | 'hold' | 'window' | 'terminal'

/**
 * Everything a decision about one member's core is made from: the roster, the books, and what the last look read.
 * - `copy`: it works in a copy of the owner's repository. `onboarded`: its onboarding was reported.
 * - `head`: where its folder stands (null = not known). `own`: on a branch of the member's own.
 * - `behind`: part A's row for the seat (the target's name, whether it is fetched, whether it is gone).
 * - `branchBehind`: part A's number, whether the target is fetched or not; undefined when there is none.
 * - `commit`: the target's commit as the last look read it.
 * - `answers`: what the last look found, only while it is of the commits and marks that are there now.
 * - `working`: a run is in progress or waits to be settled. `stop`: why none can be started now.
 * - `usd`: what the row knows of the price of its next prompt.
 */
export type CoreCase = {
  name: string
  kind: Member['kind']
  copy: boolean
  base: string
  doc: string
  onboarded: boolean
  head: { branch: string; commit: string } | null
  own: boolean
  behind: SeatRow['behind']
  branchBehind?: number
  commit?: string
  answers?: CoreAnswers
  marks?: CoreMarks
  sync?: CoreSync
  working: boolean
  stop?: CoreStop
  stopLine?: string
  usd: number | null
  hisBranch?: string
  source: string
}

/** The case of one member, from what a plan is made of. `nextUsd`: the price of its next prompt as its row knows it. */
export function coreCase(input: PlanInput, member: Member, nextUsd: number | null = null): CoreCase {
  const { crew, host, runtime, now } = input
  const name = member.name
  const stats = host.seats[name]
  const facts: BehindFacts | undefined = runtime.behind?.[name]
  const mine = facts !== undefined && facts.base === (member.base ?? '') ? facts : undefined
  const head = runtime.heads?.[name] ?? null
  const marks = stats?.coreMarks
  const commits = mine?.commits
  const kept = mine?.core
  const whole = kept !== undefined && commits !== undefined && kept.target === commits.target && kept.folder === commits.folder && kept.marks === marksKey(marks) ? kept : undefined
  // How the local base lies to its target was asked for one commit of that base: it says nothing of another.
  const answers = whole === undefined || whole.pair === undefined || whole.base === commits?.base ? whole : (({ pair: _, ...rest }: CoreAnswers): CoreAnswers => rest)(whole)
  const limit = limitOf(crew, name)
  const stop: CoreStop | undefined = member.paused
    ? 'paused'
    : atLimit(crew, host, name)
      ? 'limit'
      : stats?.hold !== undefined
        ? 'hold'
        : runtime.windows[name] !== undefined
          ? 'window'
          : runtime.elsewhere?.includes(name) === true
            ? 'terminal'
            : undefined
  const stopLine = stop === 'paused' ? `${name} is paused` : stop === 'limit' ? `${name}: ${limitNote(limit ?? 0)}. Raise it: /crew limit ${name} <usd>` : stop === 'hold' ? `${name} cannot run: ${firstLine(stats?.hold ?? '')}` : undefined

  return {
    name,
    kind: member.kind,
    copy: member.source !== undefined && member.worktree !== undefined,
    base: member.base ?? '',
    doc: member.worktree === undefined ? '' : copyDoc(member.worktree),
    onboarded: onboardedOf(host, member) && marks?.hired !== true,
    head,
    own: head !== null && head.branch.startsWith(branchPrefix(name)) && head.branch.length > branchPrefix(name).length,
    behind: mine === undefined ? null : behindRow(mine, now),
    ...(mine?.count === undefined ? {} : { branchBehind: mine.count }),
    ...(commits === undefined ? {} : { commit: commits.target }),
    ...(answers === undefined ? {} : { answers }),
    ...(marks === undefined ? {} : { marks }),
    ...(stats?.coreSync === undefined ? {} : { sync: stats.coreSync }),
    working: runtime.running[name] !== undefined || host.inflight[name] !== undefined || host.compacting.includes(name),
    ...(stop === undefined ? {} : { stop }),
    ...(stopLine === undefined ? {} : { stopLine }),
    usd: nextUsd,
    ...(mine?.hisBranch === undefined ? {} : { hisBranch: mine.hisBranch }),
    source: member.source ?? '',
  }
}

/**
 * Whether a member's onboarding was reported: no onboarding order waits for its report, and the member has run. A
 * conversation that was cleared has not started yet and was onboarded all the same; a member that was written into
 * the roster by hand and never ran was not.
 */
export function onboardedOf(host: Pick<PlanInput['host'], 'onboardPending' | 'seats'>, member: Member): boolean {
  return !host.onboardPending.includes(member.name) && (member.started || (host.seats[member.name]?.runs ?? 0) > 0)
}

/** The target's name as a line writes it: `origin/main`, or the branch itself for a local target. */
function targetName(c: CoreCase): string {
  return c.behind?.target ?? ''
}

/** Whether the base change holds a sync back: the folder still stands on the branch it stood on then. */
function heldByCut(c: Pick<CoreCase, 'marks' | 'head'>): boolean {
  return c.marks?.cut !== undefined && c.head !== null && c.head.branch !== '' && c.head.branch === c.marks.cut.branch
}

/** Whether the member has a core that is judged at all: a service in a copy, with a base that is a branch here, whose onboarding was reported. */
function judged(c: CoreCase): boolean {
  return c.kind === 'service' && c.copy && c.base !== '' && c.onboarded && c.behind !== null && c.behind.state !== 'missing'
}

/**
 * The text a sync can be sent with now, or undefined: the target's commit is known, the target is not gone on its
 * remote, the folder stands on a branch of the member's own, and no change of the base holds the sync back.
 */
export function coreSendable(c: CoreCase): { commit: string; branch: string; target: string } | undefined {
  if (!judged(c) || c.behind === null || c.behind.state === 'gone' || c.commit === undefined || !isCommit(c.commit)) return undefined
  if (c.head === null || !c.own || heldByCut(c)) return undefined

  return { commit: c.commit, branch: c.head.branch, target: targetName(c) }
}

/**
 * The clause that starts a run with no mail (rule: nothing of a sync starts a run he did not ask for with `now`): a
 * sync is ordered for now, and its text can be written. Whether the seat can run at all is the plan's own test.
 */
export function coreNow(input: PlanInput, seat: string): boolean {
  const order = input.host.seats[seat]?.coreSync
  const member = order?.state === 'ordered' && order.how === 'now' ? findMember(input.crew, seat) : undefined

  return member !== undefined && coreSendable(coreCase(input, member)) !== undefined
}

/** The state of a core (the table of the rules), or null where a seat has no line, no sign and no button. */
export type CoreState = 'behind' | 'current' | 'unchecked' | 'ordered' | 'syncing' | 'unknown'

/**
 * The state of a member's core, or null: no core that is judged, or a question that only waits its turn.
 * A sync that is open comes first, whatever git says; then the marks; then the count.
 */
export function coreState(c: CoreCase): CoreState | null {
  if (!judged(c)) return null
  if (c.sync?.state === 'ordered') return 'ordered'
  if (c.sync !== undefined) return 'syncing'
  // Marks that are not in the books yet (a member that was onboarded before there were any) come with the first look.
  if (c.marks === undefined) return null
  if (marksList(c.marks).length === 0) return 'unchecked'
  if (c.answers === undefined) return null
  if (c.answers.none === true) return 'unchecked'
  if (c.answers.count === undefined) return 'unknown'

  return c.answers.count >= 1 ? 'behind' : 'current'
}

/** Whether a sync has something to do: the core is behind or was never checked, or the branch is behind and a merge would change a file. */
function due(c: CoreCase, state: CoreState | null): boolean {
  if (state === 'behind' || state === 'unchecked') return true

  return state === 'current' && (c.branchBehind ?? 0) >= 1 && c.answers?.file === true
}

/** ` (fetched 3 d ago)` or ` (never fetched)` behind the name of a target on a remote that was not fetched in the last 25 minutes; '' otherwise. */
function fetchedNote(c: CoreCase): string {
  if (c.behind === null || c.behind.local || c.behind.state !== 'stale') return ''

  return c.behind.fetched === null ? ' (never fetched)' : ` (fetched ${c.behind.fetched.daysAgo === 0 ? clock(c.behind.fetched.at) : `${c.behind.fetched.daysAgo} d ago`})`
}

const STOP_WORDS: Record<CoreStop, string> = {
  paused: 'It is paused',
  limit: 'It is at its spend limit',
  hold: 'It is in error',
  window: 'Its window is open',
  terminal: 'It is open in another terminal',
}

/** The answers of the question a button `sync` asks. */
export const SYNC_LATER = 'with its next mail'
export const SYNC_NO = 'no'

/** `now`, with the price where one is known: `now · from ~$3.68`. */
export function nowAnswer(usdNext: number | null): string {
  return usdNext === null ? 'now' : `now · from ~${usd(usdNext)}`
}

/**
 * The question of the button `sync`. Where the branch is behind: `Sync payments? It merges origin/main into
 * crew/payments/W-3 and corrects its core.`; else `Sync payments? It corrects its core for origin/main.` Where no
 * run can start now, the reason follows and the answer `now` is left out by the caller.
 */
export function syncQuestion(c: CoreCase): string {
  const target = `${targetName(c)}${fetchedNote(c)}`
  const what = (c.branchBehind ?? 0) >= 1 && c.head !== null && c.head.branch !== '' ? `It merges ${target} into ${c.head.branch} and corrects its core.` : `It corrects its core for ${target}.`

  return `Sync ${c.name}? ${what}${c.stop === undefined ? '' : ` ${STOP_WORDS[c.stop]}: the sync rides its next mail.`}`
}

/** The commit's first seven characters, as a line for the owner names it. */
export function shortCommit(commit: string): string {
  return commit.slice(0, 7)
}

export const SYNC_USAGE = 'usage: /crew sync <name> [later|done|off]'

/** What `/crew sync <name>` and `/crew sync <name> done` refuse before anything else, in the order of the rules; undefined when none applies. */
function standing(c: CoreCase): string | undefined {
  const { name } = c

  if (c.kind === 'custom') return `${name} has no core`
  if (!c.copy) return `${name} has no copy`
  if (c.base === '') return `${name} has no base: /crew set ${name} base=<branch>`
  if (c.behind?.state === 'missing') return `${name}: base ${c.base} is not a branch here`
  if (c.behind?.state === 'gone') return `${name}: ${c.behind.target.startsWith(`${c.behind.remote}/`) ? c.behind.target.slice(c.behind.remote.length + 1) : c.behind.target} is gone on ${c.behind.remote}`
  if (!c.onboarded) return `${name} has no service document yet`
  // What the base follows was not asked yet, or where the folder stands is not known: nothing can be said of its core.
  if (c.behind === null || c.head === null) return NO_ANSWER(name)
  if (c.head.branch === '') return `${name} stands on no branch`
  if (!c.own) return `${name} stands on ${c.head.branch}, not on a branch of its own`
  if (heldByCut(c)) return `${name}: its branch was cut from ${c.marks?.cut?.base ?? ''}; its next order starts from ${c.base}`

  return undefined
}

const NO_ANSWER = (name: string): string => `${name}: git does not answer about its core`

/**
 * Why `/crew sync <name>` (`how` now) or `/crew sync <name> later` (`how` mail) is refused, word for word, or
 * undefined. A member that is working is not refused, and neither is a fetch that is old.
 */
export function coreRefusal(c: CoreCase, how: 'now' | 'mail'): string | undefined {
  const { name } = c
  const first = standing(c)

  if (first !== undefined) return first
  if (c.sync?.state === 'ordered') return `${name}: a sync is already ordered · /crew sync ${name} off takes it back`
  if (c.sync !== undefined) return `${name} is syncing now`

  const state = coreState(c)

  if (state === null || state === 'unknown') return NO_ANSWER(name)

  if (!due(c, state)) {
    const target = targetName(c)

    if ((c.branchBehind ?? 0) >= 1) return c.answers?.file === false ? `${name}: nothing to sync · ${target} has no file its branch lacks` : NO_ANSWER(name)
    if (c.behind === null || c.behind.local) return `${name}: nothing to sync`

    return `${name}: nothing to sync · ${target} ${c.behind.fetched === null ? 'never fetched' : `fetched ${c.behind.fetched.daysAgo === 0 ? clock(c.behind.fetched.at) : `${c.behind.fetched.daysAgo} d ago`}`}`
  }

  if (how === 'mail') return undefined
  if (c.stop === 'paused' || c.stop === 'limit' || c.stop === 'hold') return `${c.stopLine ?? `${name} cannot run`} · /crew sync ${name} later rides its next mail`
  if (c.stop === 'window' || c.stop === 'terminal') return `${name}: its window is open: close it, then sync. Or tell it there, then /crew sync ${name} done`

  return undefined
}

/** What `/crew sync <name> done` refuses: the standing reasons, a sync that is running, a member that is working. */
export function doneRefusal(c: CoreCase): string | undefined {
  const first = standing(c)

  if (first !== undefined) return first
  if (c.sync?.state === 'sent') return `${c.name} is syncing now`
  if (c.working) return `${c.name} is working: say done when its run has ended`

  return c.commit === undefined || !isCommit(c.commit) ? NO_ANSWER(c.name) : undefined
}

/** `payments: git does not answer about its core`. */
export function noAnswerLine(name: string): string {
  return NO_ANSWER(name)
}

/** What `/crew sync <name>` answers when the sync is ordered. */
export function orderedAnswer(c: CoreCase, how: 'now' | 'mail'): string {
  if (how === 'mail') return `${c.name}: sync ordered for its next mail`
  if (c.working) return `${c.name}: syncs when its run ends`

  return `${c.name}: sync ordered${c.usd === null ? '' : ` · from ~${usd(c.usd)}`}`
}

/** What `/crew sync <name> off` answers, and whether the record goes. */
export function offAnswer(name: string, sync: CoreSync | undefined): { text: string; goes: boolean } {
  if (sync === undefined) return { text: `${name}: no sync is ordered`, goes: false }
  if (sync.state === 'sent') return { text: `${name} is syncing now: stop its run first`, goes: false }

  return { text: `${name}: sync taken back`, goes: true }
}

/** `payments: core checked against origin/main (9f8e7d6), on your word`. */
export function doneAnswer(name: string, target: string, commit: string): string {
  return `${name}: core checked against ${target} (${shortCommit(commit)}), on your word`
}

/** `payments: its branch lacks origin/main (9f8e7d6)`. */
export function lacksAnswer(name: string, target: string, commit: string): string {
  return `${name}: its branch lacks ${target} (${shortCommit(commit)})`
}

/** The line the owner reads when a sync ended and the member's branch does not hold the commit. */
export function notDoneLine(name: string, sync: CoreSync): string {
  const said = (sync.said ?? '').trim()

  return `${name}: sync not done: its branch lacks ${sync.target ?? ''} (${shortCommit(sync.commit ?? '')})${said === '' ? '' : ` · it said: ${said}`}`
}

/** `2 commits behind origin/main` · `1 commit behind origin/main` · `2 commits behind main (local)`. */
function behindLine(count: number, c: CoreCase): string {
  return `${count} ${count === 1 ? 'commit' : 'commits'} behind ${targetName(c)}${c.behind?.local === true ? ' (local)' : ''}`
}

/**
 * What a seat's row says of its core: the state with its number and the target's name, the sign of the second line,
 * the text of the line `core` in the open row, the button that is offered, and the question of the button `sync`.
 * Null: no line, no sign, no button.
 */
export function coreRow(c: CoreCase): SeatRow['core'] {
  const state = coreState(c)

  if (state === null) return null

  const count = state === 'behind' ? (c.answers?.count ?? 0) : null
  const stale = c.behind !== null && !c.behind.local && c.behind.state === 'stale'
  const sign = state === 'behind' ? 'core behind' : state === 'unchecked' ? 'core ?' : state === 'ordered' ? 'sync ordered' : state === 'syncing' ? 'syncing' : ''
  const line =
    state === 'behind'
      ? behindLine(count ?? 0, c)
      : state === 'current'
        ? `up to date${stale ? ' at the last fetch' : ''}`
        : state === 'unchecked'
          ? 'never checked'
          : state === 'ordered'
            ? 'sync ordered'
            : state === 'syncing'
              ? 'syncing'
              : 'not known'
  // The button `sync` stands exactly where the command would not be refused for a sync with the next mail.
  const offer = state === 'ordered' ? 'no sync' : state !== 'syncing' && coreRefusal(c, 'mail') === undefined ? 'sync' : null
  const canNow = offer === 'sync' && c.stop === undefined

  return {
    state,
    count,
    target: targetName(c),
    local: c.behind?.local === true,
    sign,
    warn: state === 'behind' || state === 'unchecked',
    line,
    offer,
    ask: offer === 'sync' ? { question: syncQuestion(c), now: canNow ? nowAnswer(c.usd) : null, later: SYNC_LATER, no: SYNC_NO } : null,
  }
}

/**
 * The line `base` of an open row: how the owner's local base lies to its target, where the two differ. `pull`: his
 * folder, where the local base is behind and that folder has the branch checked out; '' otherwise. Null: no line.
 *
 * `main · 3 behind origin/main · pull in C:\code\payments` · `main · 2 ahead of origin/main` · `main · 3 behind, 2
 * ahead of origin/main`
 */
export function coreBaseRow(c: CoreCase): SeatRow['coreBase'] {
  const pair = c.answers?.pair

  if (!judged(c) || pair === undefined || c.behind === null || c.behind.local || (pair[0] === 0 && pair[1] === 0)) return null

  const [ahead, behind] = pair
  const target = targetName(c)
  const pull = behind >= 1 && c.hisBranch === c.base && c.source !== '' ? c.source : ''
  const numbers = behind >= 1 && ahead >= 1 ? `${behind} behind, ${ahead} ahead of ${target}` : behind >= 1 ? `${behind} behind ${target}` : `${ahead} ahead of ${target}`

  return { base: c.base, target, behind, ahead, pull, line: `${c.base} · ${numbers}${pull === '' ? '' : ` · pull in ${pull}`}` }
}

// ---------------------------------------------------------------------------------------------------------------
// The texts for a member
// ---------------------------------------------------------------------------------------------------------------

const OFFICE_LINE = '[crew] '

/** The commit the member's service document was last checked against, as a mail names it: `synced`, without it the newest `seen`; undefined with no mark. */
export function lastChecked(marks: CoreMarks | undefined): string | undefined {
  return marks?.synced ?? marks?.seen[marks.seen.length - 1]
}

function checkedSentence(marks: CoreMarks | undefined): string {
  const last = lastChecked(marks)

  return last === undefined ? '' : ` It was last checked against commit ${last}.`
}

/**
 * The office's own part of a mail that carries a sync, every line at column zero.
 * `first`: the mail carries no order whose branch is still to be made: the member merges into the branch it is on.
 * `branch`: it carries such an order, and that branch will hold the commit: the member corrects its document when it
 * has made the branch.
 */
export function syncMailText(kind: 'first' | 'branch', input: { target: string; commit: string; doc: string; marks: CoreMarks | undefined }): string {
  const { target, commit, doc } = input
  const checked = checkedSentence(input.marks)

  if (kind === 'branch') {
    return [`${OFFICE_LINE}The boss asks for a sync. Do this when you have made the branch of your order.`, `That branch holds commit ${commit} of ${target}, which your work is cut from. Correct your service document (${doc}) where it no longer holds.${checked}`].join('\n')
  }

  return [
    `${OFFICE_LINE}The boss asks for a sync. Do this first.`,
    `${target}, which your work is cut from, is at commit ${commit}. Merge it into the branch you are on: git merge ${commit}. Do not rebase and do not fetch: the commit is already here. If the merge cannot be done, take it back (git merge --abort) and say why in the last line you write.`,
    `Then correct your service document (${doc}) where it no longer holds.${checked}`,
  ].join('\n')
}

/** An order whose branch the office names by itself: one of a work item, and not the onboarding order. */
export function branchOrders(batch: Envelope[]): Envelope[] {
  return batch.filter(env => env.kind === 'order' && env.work !== undefined && env.work !== ONBOARD && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(env.work))
}

/** The branch of an order's work in a member's copy: `crew/<name>/<work>`. */
export function orderBranch(name: string, work: string): string {
  return `${branchPrefix(name)}${work}`
}

/**
 * The line that follows an order whose branch does not exist yet, where the target has commits the local base lacks
 * (`pair`: what only the local base has, what only the target has). Undefined where there is nothing to say.
 */
export function branchLine(input: { branch: string; base: string; commit: string; pair: [number, number] }): string | undefined {
  const { branch, base, commit, pair } = input

  if (pair[1] < 1 || !isCommit(commit)) return undefined

  return pair[0] === 0
    ? `${OFFICE_LINE}If ${branch} does not exist yet, make it from this commit and not from ${base}: git switch -c ${branch} ${commit}`
    : `${OFFICE_LINE}If ${branch} does not exist yet, make it from ${base} and then merge this commit into it: git switch -c ${branch} ${base}, then git merge ${commit}`
}

/**
 * What the office writes into one mail for a sync and for the orders' branches, from git's answers.
 * - `there`: for each order of `branchOrders`, by its id: whether its branch exists (undefined = git did not say).
 * - `local`: the target is the base itself. `gone`: the target is gone on its remote.
 * - `target`: the target's commit as the office reads it now. `pair`: git's answer for the local base and that
 *   commit, where there is one.
 * - `sync`: the record, where one is sent with this mail.
 *
 * `after`: the line that follows each order, by the order's id. `text`: the sync's part of the mail, or undefined
 * where it cannot be written (the office cannot say that the branch an order is made on will hold the commit).
 */
export function coreMail(input: {
  name: string
  base: string
  doc: string
  orders: Envelope[]
  there: Record<string, boolean | undefined>
  local: boolean
  gone: boolean
  target?: string
  pair?: [number, number]
  sync?: CoreSync
  marks: CoreMarks | undefined
}): { after: Record<string, string>; text?: string } {
  const after: Record<string, string> = {}
  const { name, base, orders, there, pair } = input
  const toMake = orders.filter(env => there[env.id] === false)

  if (!input.local && !input.gone && input.target !== undefined && pair !== undefined) {
    for (const env of toMake) {
      const line = branchLine({ branch: orderBranch(name, env.work ?? ''), base, commit: input.target, pair })

      if (line !== undefined) after[env.id] = line
    }
  }

  const sync = input.sync

  if (sync?.state !== 'sent' || sync.commit === undefined || sync.target === undefined) return { after }

  const words = { target: sync.target, commit: sync.commit, doc: input.doc, marks: input.marks }

  // Whether a branch exists is not known for some order: the office cannot tell which of the two texts holds.
  if (orders.some(env => there[env.id] === undefined)) return { after }
  if (toMake.length === 0) return { after, text: syncMailText('first', words) }

  // The branch of the order will hold the commit: the target is the base itself; or the local base holds the
  // target; or the line above tells the member to make the branch from that very commit.
  const holds = input.local || (input.target === sync.commit && pair !== undefined && (pair[1] === 0 || toMake.every(env => after[env.id] !== undefined)))

  return holds ? { after, text: syncMailText('branch', words) } : { after }
}
