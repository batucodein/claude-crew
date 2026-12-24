// The files of what was refused to a member (PROTOCOL 19): one per seat, written by the member's own session, read by the
// office. The shapes are src/core/refused.ts.

import { basename, key } from '../core/paths'
import { refusedLines, withRefused } from '../core/refused'
import type { RefusedLine } from '../core/refused'
import type { Sys } from '../core/types'
import { locked, officePaths } from './office'

/** A seat's file is not read above this size, in bytes: fifty lines of Crew's own are a tenth of it. */
const MAX_FILE = 200_000

// Whether a seat's file is Crew's to read and write: nothing is there yet, or a plain file at its real place (a link
// planted there would have the member's session write into another file, or the office read another file out).
async function own(sys: Sys, office: string, seat: string): Promise<boolean> {
  const real = await sys.real(officePaths(office).refused(seat))

  if (real === undefined) return true

  const home = (await sys.real(office))?.path ?? office

  return real.kind === 'file' && key(real.path) === key(officePaths(home).refused(seat))
}

/** One more line, by the member's session. The file is read and written whole. Rejects, and writes nothing, when what is there is not the seat's own file. */
export function appendRefused(sys: Sys, office: string, seat: string, line: RefusedLine): Promise<void> {
  const file = officePaths(office).refused(seat)

  return locked(`${file}|refused`, async () => {
    if (!(await own(sys, office, seat))) throw new Error(`${file} is not a plain file`)

    await sys.write(file, withRefused(await sys.read(file), line))
  })
}

/**
 * The lines of each of `seats` whose file does not look as it did in `seen` (size and time; a seat without a file is
 * ''): one listing, and one read for each file that changed. `seen` is answered as it is now.
 */
export async function readRefused(sys: Sys, office: string, seats: readonly string[], seen: Readonly<Record<string, string>>): Promise<{ lines: Record<string, RefusedLine[]>; seen: Record<string, string> }> {
  const paths = officePaths(office)
  const entries = await sys.list(paths.refusedDir)
  const lines: Record<string, RefusedLine[]> = {}
  const now: Record<string, string> = {}

  for (const seat of seats) {
    const entry = entries.find(one => one.name === basename(paths.refused(seat)))
    const stamp = entry === undefined ? '' : `${entry.size}:${entry.mtimeMs}`

    now[seat] = stamp

    if (entry !== undefined && entry.kind === 'file' && entry.size <= MAX_FILE && stamp !== seen[seat] && (await own(sys, office, seat))) lines[seat] = refusedLines(await sys.read(paths.refused(seat)))
  }

  return { lines, seen: now }
}
