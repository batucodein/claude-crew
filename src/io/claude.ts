// The two questions asked of the `claude` program itself: which one to start, and which sessions a process holds right
// now (PROTOCOL 6 Member runs, PROTOCOL 8 Executable). Both the office and a member's own session ask them.

import { parseAgents } from '../core/config'
import { expandHome, isUnc, join } from '../core/paths'
import type { CrewFile, Sys } from '../core/types'

/** What `claude --version` prints: `2.1.321 (Claude Code)`. A desktop app or another program of that name does not. */
const CLI = /^\d+\.\d+\.\d+\S*\s+\(Claude Code\)/

/** A home folder on Windows: under a drive letter, with either slash (`C:\Users\b`, `C:/Users/b`), or on a share. */
export function isWindowsHome(home: string): boolean {
  return /^[A-Za-z]:/.test(home) || isUnc(home)
}

/**
 * The `claude` to start members with, as an argv prefix (PROTOCOL 8 Executable): the configured path, the native
 * installer's place under home, then whatever `claude` is on the PATH. A candidate counts when `--version` answers like
 * the CLI within 5 s. The version is not compared: a long-lived manager session is often older than the installed CLI.
 */
export async function resolveClaude(sys: Sys, crew: Pick<CrewFile, 'claudePath'>): Promise<string[] | undefined> {
  const candidates: string[] = []

  // The boss types this path into crew.json by hand: `~/…` is read as in his commands (`/crew hire ~/code/x`). No shell
  // stands between this argv and the OS to expand it.
  if (crew.claudePath !== null && crew.claudePath !== '') candidates.push(expandHome(crew.claudePath, sys.home))
  // The native installer's file is `claude.exe` on Windows, whichever slash the home folder is written with.
  if (sys.home !== undefined) candidates.push(join(sys.home, '.local', 'bin', isWindowsHome(sys.home) ? 'claude.exe' : 'claude'))

  // On Windows a bare `claude` may be an npm `.cmd` shim: it is started through cmd.exe, and ending the child then
  // ends only that wrapper while the real process works on. The .exe on the PATH is asked first.
  if (sys.home !== undefined && isWindowsHome(sys.home)) candidates.push('claude.exe')

  candidates.push('claude')

  for (const candidate of candidates) {
    const out = await sys.exec([candidate, '--version'], { timeoutMs: 5000 })

    if (out.code === 0 && CLI.test(out.stdout.trim())) return [candidate]
  }

  return undefined
}

/**
 * Ids of the sessions a process holds right now, from `claude agents --json`: rows with a pid (a background row without
 * one is a record, not a process). Undefined when the check failed, which the office reads as "nobody is able".
 */
export async function liveSessions(sys: Sys, claude: string[]): Promise<string[] | undefined> {
  const out = await sys.exec([...claude, 'agents', '--json'], { timeoutMs: 10_000 })

  if (out.code !== 0) return undefined

  const rows = parseAgents(out.stdout)

  return rows?.filter(row => row.pid !== undefined).map(row => row.sessionId)
}
