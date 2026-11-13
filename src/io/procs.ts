// What a member's run left running: a server it started for a colleague's check, a watcher it forgot.
//
// Every process a run starts inherits the run's environment, so the launch environment carries a mark
// (`CREW_RUN=<the seat's session id>`, PROTOCOL 8) and whatever still carries it belongs to that seat, however it was
// started and whatever it is called. Nothing else is ever touched: the boss's own server in the same repo has no mark.
//
// It needs a `ps` that shows a process's environment: macOS and Linux. Where there is none (Windows) nothing is
// found and nothing is ended.

import type { Sys } from '../core/types'

/** The variable of the launch environment that marks a run's processes. */
export const RUN_MARK = 'CREW_RUN'

/**
 * The live processes that carry the mark of one of these seats, by session id. A seat that has a run in progress is
 * the caller's to leave out: its run and the commands it is running carry the mark too.
 */
export async function leftovers(sys: Sys, sessionIds: string[]): Promise<Record<string, number[]>> {
  const found: Record<string, number[]> = {}

  if (sessionIds.length === 0) return found

  // BSD-style flags, understood by macOS and by Linux: every process, with its environment, lines not cut.
  const out = await sys.exec(['ps', 'axeww', '-o', 'pid=,command='], { timeoutMs: 5000 })

  if (out.code !== 0) return found

  for (const line of out.stdout.split('\n')) {
    const pid = Number(/^\s*(\d+)\s/.exec(line)?.[1])

    if (!Number.isInteger(pid) || pid <= 1) continue

    for (const id of sessionIds) {
      const at = id === '' ? -1 : line.indexOf(` ${RUN_MARK}=${id}`)
      const after = at < 0 ? 'x' : line.charAt(at + RUN_MARK.length + id.length + 2)

      // The value ends where the id ends: one session id is never the start of another, but a mark could be.
      if (at >= 0 && (after === '' || after === ' ')) found[id] = [...(found[id] ?? []), pid]
    }
  }

  return found
}

/** Ends these processes (asks them to stop; a process that ignores the request is left to the boss). Never rejects. */
export async function end(sys: Sys, pids: number[]): Promise<void> {
  const real = pids.filter(pid => Number.isInteger(pid) && pid > 1)

  if (real.length === 0) return

  const out = await sys.exec(['kill', ...real.map(String)], { timeoutMs: 5000 })

  if (out.code !== 0) sys.log(`could not end ${real.join(' ')}: ${out.stderr.trim().slice(0, 200)}`)
}

/** Ends what these seats left running; answers how many processes were asked to stop. */
export async function endLeftovers(sys: Sys, sessionIds: string[]): Promise<number> {
  const pids = Object.values(await leftovers(sys, sessionIds)).flat()

  await end(sys, pids)

  return pids.length
}
