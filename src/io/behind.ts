// How far each seat is behind, read by a session that only looks: a member's own window, an office in a second
// terminal. It draws what the office that holds the folder wrote to `.crew/sync.json`, and shows a seat's number only
// while the two commits it reads itself are still read from the same things in the same state. The words are
// src/core/behind.ts, the reading of a seat's files src/io/refs.ts.
//
// The rule for the cost: nothing here starts a process. A look reads `.crew/sync.json` once, and for each seat a few
// small files of its git folder and one listing of the repository's git folder. That holds where the refs are packed
// and in a repository of the reftable format too: the stored file says what each commit was read from, and the
// session compares that with what it reads.
//
// not run: never on a real system, and nothing on Windows.

import { behindSeats } from '../core/behind'
import type { BehindFacts, BehindSeat } from '../core/behind'
import { targetOf } from '../core/fetch'
import { parseHead } from '../core/head'
import { join, key } from '../core/paths'
import { syncBase } from '../core/sync'
import type { SyncBase, SyncFile } from '../core/sync'
import type { CrewFile, Sys } from '../core/types'
import type { Heads } from './git'
import { holds, reads, readSync, refsOf } from './refs'
import type { Refs } from './refs'

/** A base's row of the stored file, by the repository's folder however it is spelled (`C:\code\shop`, `c:/code/shop`). */
export function baseRow(file: SyncFile, source: string, base: string): SyncBase | undefined {
  return syncBase(file, source, base) ?? file.bases.find(one => one.base === base && key(one.source) === key(source))
}

/** What the stored file says of a seat's base, as the facts a row is built from; the look adds what it reads itself. */
export function storedFacts(file: SyncFile, seat: BehindSeat): BehindFacts {
  const row = baseRow(file, seat.source, seat.base)

  return {
    base: seat.base,
    ...(row?.follows === undefined ? {} : { follows: row.follows }),
    shallow: false,
    ...(row?.fetchedAt === undefined ? {} : { crewAt: row.fetchedAt }),
    ...(row?.last === undefined ? {} : { last: { end: row.last.end, at: row.last.at } }),
  }
}

/**
 * The branch the owner's own folder stands on, as the file `HEAD` of its git folder says; undefined on no branch, and
 * where that file is not there (a folder that is itself a linked working tree keeps it elsewhere). One file, no process.
 */
export async function hisBranchOf(sys: Sys, source: string): Promise<string | undefined> {
  const head = parseHead(await sys.read(join(source, '.git', 'HEAD')).catch(() => undefined))

  return head === undefined || head.branch === '' ? undefined : head.branch
}

/**
 * One look of a session that only looks: every seat with a base, by what is stored and by its own files. `heads` is
 * the caller's own (`headsOf`): it knows where each seat's git folder lies, and a seat whose folder it does not know
 * yet shows no number at this look. `refs` is the caller's own too (`refsOf`); only its `peek` is used. No process.
 * Never rejects.
 */
export async function lookOn(sys: Sys, crew: CrewFile, office: string, heads: Heads, refs: Refs, now: number): Promise<Record<string, BehindFacts>> {
  const seats = behindSeats(crew)
  const out: Record<string, BehindFacts> = {}

  refs.only(seats.map(one => one.folder))

  if (seats.length === 0) return out

  const { file } = await readSync(sys, office)

  for (const seat of seats) {
    const facts = storedFacts(file, seat)
    const target = facts.follows === undefined ? undefined : targetOf(seat.base, facts.follows)
    const dir = heads.dir(seat.folder)
    const seen = dir === undefined || target === undefined ? undefined : await refs.peek({ folder: seat.folder, dir, target: target.ref }, now)
    const stored = file.seats[seat.seat]

    if (seen !== undefined) {
      facts.shallow = seen.shallow
      if (seen.hisFetchAt !== undefined) facts.hisAt = seen.hisFetchAt
      if (stored?.behind !== undefined && holds(stored, seen)) facts.count = stored.behind

      // Part B: what the office found at its last look at the seat's core, only while this session reads the same
      // two commits from the files; how the local base lies to its target only while it reads that commit too.
      const core = stored?.core

      if (stored?.target !== undefined && stored.commit !== undefined && core !== undefined && reads(stored, seen) && core.target === stored.target.commit && core.folder === stored.commit) {
        const base = core.base === undefined || dir === undefined || facts.follows?.kind !== 'remote' ? undefined : (await refsOf(sys).peek({ folder: seat.folder, dir, target: `refs/heads/${seat.base}` }, now))?.target?.commit
        const his = base !== undefined && base === core.base ? await hisBranchOf(sys, seat.source) : undefined

        facts.commits = { folder: stored.commit, target: stored.target.commit, ...(base === undefined || base === '' ? {} : { base }) }
        facts.core = core
        if (his !== undefined) facts.hisBranch = his
      }
    }

    out[seat.seat] = facts
  }

  return out
}
