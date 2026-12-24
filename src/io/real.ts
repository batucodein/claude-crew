// Where the paths of a tool call really lead (PROTOCOL 9): a link inside one's own folder may point into a place that
// is somebody else's, so the guard judges a path both as written and with its links resolved.

import { CLAUDE_KEEPS, toolPaths } from '../core/guard'
import { basename, dirname, isUnder, join, resolve } from '../core/paths'
import type { Sys } from '../core/types'

/** The spellings of the home folder a path may start with (the same ones src/core/guard.ts reads). */
const HOME_WORD = /^(?:~|\$HOME|\$\{HOME\}|\$env:(?:USERPROFILE|HOME)|%(?:USERPROFILE|HOME)%)(?=[\\/]|$)/i

/**
 * A path with its links resolved: the real path of its deepest existing ancestor, plus what lies below it. A home
 * spelling (`~/x`, `$HOME/x`) is read under the home folder first. Undefined when it cannot be known: nothing on the
 * way is there, the home folder is needed and not known, or the way leads through a link that leads nowhere.
 */
export async function realOf(sys: Sys, path: string): Promise<string | undefined> {
  const tail: string[] = []
  const word = HOME_WORD.exec(path)?.[0]

  if (word !== undefined && sys.home === undefined) return undefined

  let at = word === undefined || sys.home === undefined ? path : join(sys.home, path.slice(word.length))

  for (let depth = 0; depth < 64; depth++) {
    const found = await sys.real(at)

    // `Sys.real` answers a link that leads nowhere as it was spelled, with kind `other`: its own spelling is not where
    // it lands. A write to it makes the file the link points at, which may be in somebody else's folder. (A socket, a
    // pipe and a device are `other` too; no file tool has business with those, so they are not told apart.)
    if (found !== undefined && found.kind === 'other') return undefined
    if (found !== undefined) return tail.length === 0 ? found.path : join(found.path, ...tail.reverse())

    const up = dirname(at)

    if (up === at || up === '.') return undefined

    tail.push(basename(at))
    at = up
  }

  return undefined
}

/**
 * Where Claude Code keeps what is the boss's own, its folder and the file with the MCP servers, in every spelling a call
 * may name: at home, where `CLAUDE_CONFIG_DIR` puts them, and where a link of either, or of what lies directly in the
 * folder, leads, as for somebody who keeps theirs among their dotfiles. `cwd`: where a name that is no whole path is
 * read from. Never rejects: what cannot be looked up stands as it was named.
 */
export async function claudePlaces(sys: Sys, cwd: string): Promise<string[]> {
  const at = (paths: readonly string[]): string[] => [...new Set(paths.map(path => resolve(cwd, path)))]
  const folders = at([...(sys.home === undefined ? [] : [join(sys.home, '.claude')]), ...(sys.claude === undefined ? [] : [sys.claude.folder])])
  const files = at([...(sys.home === undefined ? [] : [join(sys.home, '.claude.json')]), ...(sys.claude === undefined ? [] : [sys.claude.file])])
  const real = async (path: string): Promise<string[]> => {
    const found = await sys.real(path).catch(() => undefined)

    return found === undefined || found.kind === 'other' ? [] : [found.path]
  }
  const places = [...folders, ...files, ...(await Promise.all([...folders, ...files].map(real))).flat()]
  const inside = (await Promise.all(folders.flatMap(folder => CLAUDE_KEEPS.map(name => real(join(folder, name)))))).flat()

  return [...new Set([...places, ...inside.filter(path => !places.some(place => isUnder(place, path)))])]
}

/**
 * The link-resolved form of every path a tool call names, keyed as `toolPaths` gives them (what `guardTool` takes as
 * `real`). `unresolved`: the first path whose real place could not be found; a caller that fails closed refuses then.
 */
export async function realPaths(sys: Sys, tool: string, input: Record<string, unknown>, cwd: string): Promise<{ real: Record<string, string>; unresolved?: string }> {
  const real: Record<string, string> = {}
  let unresolved: string | undefined

  for (const one of toolPaths(tool, input, cwd)) {
    const resolved = await realOf(sys, one.path)

    if (resolved === undefined) unresolved ??= one.path
    else real[one.path] = resolved
  }

  return unresolved === undefined ? { real } : { real, unresolved }
}
