// The conversations of a folder that is gone, taken out of Claude Code's own folder by its own command (PROTOCOL 20).
//
// While a folder is there the command may name more than the folder's: for a git worktree, or a folder inside a repository,
// also the settings Claude Code keeps for that repository (its trust, its MCP servers), which are the boss's. Once the
// folder is gone it names the folder's own alone (measured with 2.1.358). So whoever asks moves the folder away first, its
// plan is read in any case, and a plan that names anything else is not carried out.

import { dirname, isUnder, join, key } from '../core/paths'
import { planFits } from '../core/remove'
import type { Unpurged } from '../core/remove'
import { parseJson } from '../core/text'
import type { Sys } from '../core/types'

const PURGE_MS = 60_000
const NOTHING = /No Claude Code project data found/

/** Claude Code's own folder as it is spelled and as its links resolve. */
async function claudeFolders(sys: Sys): Promise<string[]> {
  const folder = sys.claude?.folder

  if (folder === undefined) return []

  const real = await sys.real(folder)

  return [...new Set([folder, ...(real === undefined ? [] : [real.path])])]
}

/**
 * How a purge ended. `gone`: nothing of the folder's is left. `unknown`: there is no `claude` here, or an older one without the
 * command. `mixed`: its plan names things that are not the folder's, so it was not carried out. `failed`: it was, and ended
 * with an error.
 */
export type Purged = 'gone' | Unpurged

/** Takes a folder's conversations out of Claude Code's own folder. Never rejects. */
export async function purge(sys: Sys, claude: readonly string[] | undefined, folder: string): Promise<Purged> {
  // The command has a new name since 2.1.358; both work there. Another program, or an older Claude Code, does not know
  // the switch behind it and ends with an error: nothing is started by it.
  for (const words of claude === undefined ? [] : [['project', 'purge'], ['purge']]) {
    const run = (last: string): Promise<{ code: number; stdout: string; stderr: string }> => sys.exec([...(claude ?? []), ...words, folder, last], { ...(sys.home === undefined ? {} : { cwd: sys.home }), timeoutMs: PURGE_MS })
    const plan = await run('--dry-run')

    if (NOTHING.test(`${plan.stdout}\n${plan.stderr}`)) return 'gone'
    // An answer that names nothing is no plan: another program, or a Claude Code that means something else by these words.
    if (plan.code !== 0 || !/^ {2}[a-z]+:\s/m.test(plan.stdout)) continue
    if (!planFits(plan.stdout, folder, await claudeFolders(sys), (await sys.list(dirname(folder))).map(entry => join(dirname(folder), entry.name)))) return 'mixed'

    return (await run('--yes')).code === 0 ? 'gone' : 'failed'
  }

  return 'unknown'
}

/**
 * The folders at or below one that Claude Code keeps settings for (`projects` in its file): each was the start folder of a
 * session once, and its command takes such an entry away only for the very folder it is asked about. The deepest first.
 */
export async function startedIn(sys: Sys, folder: string): Promise<string[]> {
  const { projects } = parseJson<{ projects?: unknown }>(sys.claude === undefined ? undefined : await sys.read(sys.claude.file)) ?? {}
  const keys = typeof projects === 'object' && projects !== null ? Object.keys(projects) : []

  return keys.filter(one => isUnder(folder, one)).sort((a, b) => key(b).length - key(a).length)
}
