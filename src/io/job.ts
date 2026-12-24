// A conversation Claude Code took out of its terminal (PROTOCOL 1 A conversation that moves). The left arrow at an empty
// prompt does that: the conversation goes on in a background session with an id of its own. The engine keeps a folder
// for each background session and names it in `CLAUDE_JOB_DIR`; `state.json` in it says where the conversation came
// from. Measured with Claude Code 2.1.357 on macOS: the folder is called by the first eight characters of the session's
// id, and the file names the old conversation until the first turn in the new session has ended. So this is asked once,
// at the start of a session, and what came of it is kept in the registry (`registerSeat`).

import { findMember } from '../core/config'
import { basename, dirname, isUnder, join } from '../core/paths'
import { parseJson } from '../core/text'
import type { Sys } from '../core/types'
import { loadCrew, lookupSeat } from './office'

/** A background session: `from` is the conversation its own was moved from, absent for one that began there. */
export type Job = { from?: string }

/** The shortest name of a folder that says whose it is. */
const NAME_CHARS = 8

/**
 * Whether the session `sessionId` is a background session, and where its conversation came from. `folder`: what
 * `CLAUDE_JOB_DIR` holds. Undefined for a session in a terminal of its own: no variable, or that of another session (a
 * program that a background session starts inherits it). A file that is missing or cannot be read says that nothing was
 * moved: it is so for the spare session the engine keeps ready for the next task. Never rejects.
 */
export async function jobOf(sys: Pick<Sys, 'read'>, folder: string | undefined, sessionId: string): Promise<Job | undefined> {
  const name = basename(folder ?? '')

  if (folder === undefined || name.length < NAME_CHARS || !sessionId.startsWith(name)) return undefined

  const state = parseJson<unknown>(await sys.read(join(folder, 'state.json')).catch(() => undefined))
  const from = typeof state === 'object' && state !== null ? (state as { movedFromSessionId?: unknown }).movedFromSessionId : undefined

  return typeof from === 'string' && from !== '' && from !== sessionId ? { from } : {}
}

/**
 * Whether a background session that has no seat stands with the member whose kit it finds in its environment (`CREW_KIT`,
 * PROTOCOL 19). The engine starts all background sessions of a computer from one process, with the environment that one
 * has: the terminal it was started from can have been a member's own window, and then any session finds that member's
 * variables. It stands with the member in the folder that member's sessions start in, or below it. A team file that
 * cannot be read says that it does: that holds back too much and never too little.
 */
export async function isOwnKit(sys: Sys, kit: string, cwd: string): Promise<boolean> {
  const got = await loadCrew(sys, dirname(dirname(dirname(kit))))

  if (got.state === 'broken') return true

  const member = got.state === 'ok' ? findMember(got.crew, basename(kit).replace(/\.json$/, '')) : undefined

  if (member === undefined) return false

  const at = async (path: string): Promise<string> => (await sys.real(path))?.path ?? path

  return isUnder(await at(member.root), await at(cwd))
}

/** The seat of a background session: its own row, else that of the conversation it was moved from. */
export async function seatOfJob(sys: Sys, job: Job, sessionId: string): Promise<{ office: string; seat: string } | undefined> {
  return (await lookupSeat(sys, sessionId)) ?? (job.from === undefined ? undefined : await lookupSeat(sys, job.from))
}
