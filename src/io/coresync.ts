// A sync of a member's core, below the office: the one place that starts git for its questions, and the limits the
// questions run under. The words of each question, what an answer says and the look itself are src/core/coresync.ts.
//
// Every question here runs with a time limit of 5 seconds and with two variables: `GIT_NO_LAZY_FETCH=1`, so that no
// question fetches what a clone without trees lacks, and `GIT_NO_REPLACE_OBJECTS=1`, so that a `git replace` in the
// owner's repository does not change what a commit holds. None of them is a `git diff`, a `git status` or a `git log`:
// only `rev-list`, `rev-parse` and `merge-base`, which read the object store and start no program of their own.
//
// The limits (rule: never two questions about one seat at once, not again within a minute after a failure, once for
// each set of commits): the questions about a seat stand in one line, a look is made once for its commits and marks,
// and a look that failed is made again only when its time has come (`lookDue`).
//
// not run: never through the office on a real system, and nothing on Windows. Recorded from git 2.50.1 on macOS, in
// a folder outside the project: with the two variables set, each of these commands answered as the words in
// src/core/coresync.ts say, in the owner's repository and in a member's copy (a linked working tree whose path holds
// a blank), and a repository that is not there ended with exit code 128. Run there too, through `coresOf` with a
// process call of that folder's own: a repository whose settings, hooks and attributes name a program in every
// place, one with a replaced object, and three partial clones that lack a commit. No question started one of those
// programs or the remote's; a plain `git status` and a `git diff` in the same repository did.

import { coreLook, sameLook } from '../core/coresync'
import type { AskGit, CoreAnswers, CoreLookInput, CoreMarks, GitEnd } from '../core/coresync'
import type { Sys } from '../core/types'

const GIT = 'git'
/** What a question to git of this file may take. */
export const CORE_ASK_MS = 5000
/** What every question of this file runs with. */
export const CORE_ENV = { GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' }
/** A look that got no answer in time is made again after this long. */
export const LOOK_MISS_MS = 60_000
/** A look that git answered with an error of its own (a commit it does not know) is made again after this long. */
export const LOOK_ERROR_MS = 10 * 60_000
/** While a mark is there that git did not name, the look is made again after this long: the mark may be named again, or its day is over. */
export const LOOK_UNNAMED_MS = 60 * 60_000
/** A seat whose commits move again and again (a member at work) is looked at once in this time at most. */
export const LOOK_GAP_MS = 10_000

/**
 * The one place a question of a sync starts a process: whatever is started through the system this gives back runs
 * with the time limit and the two variables, whoever words the command (`coreAsk` below, and the reader of a ref
 * that is not in a file of its own, src/io/refs.ts, where it reads a member's local base).
 */
export function coreSys(sys: Sys): Sys {
  return { ...sys, exec: (argv, opts) => sys.exec(argv, { ...opts, timeoutMs: CORE_ASK_MS, env: { ...opts?.env, ...CORE_ENV } }) }
}

/** A question of a sync to git: in `folder`, through the one place. Never rejects; undefined when nothing came back. */
export function coreAsk(sys: Sys): AskGit {
  const one = coreSys(sys)

  return (folder, words) =>
    one.exec([GIT, '-C', folder, ...words]).then(
      (end): GitEnd => ({ code: end.code, stdout: end.stdout, stderr: end.stderr, ...(end.failed === undefined ? {} : { failed: end.failed }) }),
      () => undefined,
    )
}

/** Whether a look is made now: its commits or marks are other than those of the answers that are kept, or those answers failed and their time has come. `lastAt`: when the seat was last looked at. */
export function lookDue(kept: CoreAnswers | undefined, input: Pick<CoreLookInput, 'target' | 'folder' | 'base' | 'marks' | 'busy'>, now: number, lastAt?: number): boolean {
  // A clock that was set back does not hold a look off for good.
  const passed = (since: number, ms: number): boolean => now - since >= ms || now < since

  if (!sameLook(kept, input) || kept === undefined) return lastAt === undefined || passed(lastAt, LOOK_GAP_MS)
  if (kept.failed === 'time') return passed(kept.at, LOOK_MISS_MS)
  if (kept.failed === 'code') return passed(kept.at, LOOK_ERROR_MS)

  return kept.unnamed === true && passed(kept.at, LOOK_UNNAMED_MS)
}

/**
 * The questions about each seat's core, under their limits.
 *
 * `ask`: one question about a seat. The questions about one seat run one after the other, whoever asks them (a look,
 * the question behind a settlement, a command, a mail that is built), so there are never two at once.
 * `due`: a look at the seat would start now (`lookDue`, and no look of the seat is out).
 * `look`: makes the look when it is due, and answers what it found; undefined when none was made. It may be started
 * from the cycle and must not be awaited there. Never rejects.
 * `only`: the seats the caller has from now on; what was kept of any other is forgotten.
 *
 * Kept in memory only: when each seat was last looked at, and whether a look of it is out.
 */
export type Cores = {
  ask: (seat: string, folder: string, words: string[]) => Promise<GitEnd | undefined>
  due: (seat: string, kept: CoreAnswers | undefined, input: CoreLookInput) => boolean
  look: (seat: string, kept: CoreAnswers | undefined, input: CoreLookInput) => Promise<{ marks: CoreMarks; answers: CoreAnswers } | undefined>
  only: (seats: string[]) => void
}

export function coresOf(sys: Sys): Cores {
  const one = coreAsk(sys)
  const lines = new Map<string, Promise<unknown>>()
  const looks = new Map<string, { out: boolean; at?: number }>()
  let named: Set<string> | undefined

  function ask(seat: string, folder: string, words: string[]): Promise<GitEnd | undefined> {
    const next = (lines.get(seat) ?? Promise.resolve()).then(() => one(folder, words))
    const tail = next.catch(() => undefined)

    lines.set(seat, tail)
    // The line is forgotten when its last question has ended.
    void tail.then(() => {
      if (lines.get(seat) === tail) lines.delete(seat)
    })

    return next.catch(() => undefined)
  }

  function due(seat: string, kept: CoreAnswers | undefined, input: CoreLookInput): boolean {
    const memory = looks.get(seat)

    if (named !== undefined && !named.has(seat)) return false

    return memory?.out !== true && lookDue(kept, input, input.now, memory?.at)
  }

  async function look(seat: string, kept: CoreAnswers | undefined, input: CoreLookInput): Promise<{ marks: CoreMarks; answers: CoreAnswers } | undefined> {
    if (!due(seat, kept, input)) return undefined

    const memory = looks.get(seat) ?? { out: false }

    // Noted before anything is awaited: a second look that comes meanwhile does not ask too.
    memory.out = true
    memory.at = input.now
    looks.set(seat, memory)

    try {
      return await coreLook(input, (folder, words) => ask(seat, folder, words))
    } catch {
      return undefined
    } finally {
      memory.out = false
    }
  }

  function only(seats: string[]): void {
    named = new Set(seats)

    for (const seat of [...looks.keys()]) if (!named.has(seat)) looks.delete(seat)
  }

  return { ask, due, look, only }
}
