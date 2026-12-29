// Moving a folder of an office aside, and deleting what was moved (PROTOCOL 20).
//
// Two steps, and the first one decides. A folder is moved whole or not at all; while a program on Windows has something in
// it open the move is refused, and nothing is lost. What was moved belongs to nobody any more, so deleting it can be cut
// off anywhere and be done again.
//
// A link is never followed. Below a member's folder there may be one to anywhere (pnpm and npm make them, on Windows as
// junctions), and what it leads to is not the member's. `rm -rf` follows none. On Windows git's own `worktree remove` is
// reported to empty what a junction leads to, so git deletes no folder here; there every link is taken away as a link
// before anything else, and the computer has to show once that this works (`trial`).
//
// Run on macOS. not run: nothing of the Windows way was ever run.

import { basename, dirname, isUnder, join, key } from '../core/paths'
import { uuid } from '../core/text'
import type { Sys } from '../core/types'
import { isWindowsHome } from './claude'
import { sameFolder } from './git'

/** What a deletion may take: a copy with its packages is a hundred thousand files, and a virus scanner looks at each. */
const LONG_MS = 600_000
const SHORT_MS = 30_000
/** A scanner holds a file for a moment: how often a step is tried in all, and how long between two tries. */
const TRIES = 3
const WAIT_MS = 1000
/** A folder deeper than this is not gone into. No path a program makes is that deep. */
const DEEPEST = 300
/** A name that no shell reads as anything but itself. */
const PLAIN = /^[A-Za-z0-9._-]+$/

const windowsAt = (sys: Sys, path: string): boolean => isWindowsHome(sys.home ?? path)

/** The path `rel` (with `/`) below a folder, and its words. */
function below(base: string, rel: string): string {
  return join(base, ...rel.split('/'))
}

/**
 * Whether the way from `base` down to `path` leads through no link: the folder that holds it is where its spelling says.
 * Undefined when that cannot be found out.
 */
async function straight(sys: Sys, base: string, path: string): Promise<boolean | undefined> {
  const root = await sys.real(base)
  const holder = await sys.real(dirname(path))

  if (root === undefined || holder === undefined) return undefined

  const rel = key(dirname(path)).slice(key(base).length).split('/').filter(part => part !== '')

  return isUnder(base, path) && sameFolder(holder.path, join(root.path, ...rel))
}

/** Whether the way from `base` down to a folder below it (named with `/`), as far as it is there, leads through folders alone and through no link. */
export async function plainWay(sys: Sys, base: string, rel: string): Promise<boolean> {
  const root = await sys.real(base)
  const parts = rel.split('/')

  for (let n = 1; root !== undefined && n <= parts.length; n++) {
    const found = await sys.real(join(base, ...parts.slice(0, n)))

    if (found === undefined) return true
    if (found.kind !== 'dir' || !sameFolder(found.path, join(root.path, ...parts.slice(0, n)))) return false
  }

  return root !== undefined
}

/** What lies at a path itself, no link followed. Undefined when the machine does not say. */
export async function kindOf(sys: Sys, path: string): Promise<'nothing' | 'file' | 'dir' | 'other' | undefined> {
  const entries = await sys.look(dirname(path))

  if (entries === undefined) return undefined

  const entry = entries.find(one => key(join(dirname(path), one.name)) === key(path))

  return entry?.kind ?? ((await sys.there(path)) === false ? 'nothing' : undefined)
}

/**
 * Moves one file or folder, both named below `base`, to a place where nothing is. The names are Crew's own, so they get through
 * any shell. Moved is what lies at the new place: a program may write to the old one again in the same moment, and what
 * it makes there is not what was moved.
 */
async function move(sys: Sys, base: string, from: string, to: string, kind: 'file' | 'dir'): Promise<boolean> {
  const [source, target] = [below(base, from), below(base, to)]
  const windows = windowsAt(sys, base)

  if ((await sys.there(target)) !== false) return false

  // A folder is there once it holds a file. (Where a part goes back to, it is there already.) Without it the move is refused.
  if ((await sys.there(dirname(target))) === false) await sys.write(join(dirname(target), '.keep'), '').catch(() => undefined)

  for (let tries = 1; ; tries++) {
    if (kind === 'file') await sys.rename(source, target).catch(() => undefined)
    else if (windows) await sys.exec(['cmd', '/d', '/c', 'move', from.replace(/\//g, '\\'), to.replace(/\//g, '\\')], { cwd: base, timeoutMs: SHORT_MS })
    else await sys.exec(['mv', from, to], { cwd: base, timeoutMs: SHORT_MS })

    if ((await sys.there(target)) === true) return true
    if (tries >= (windows ? TRIES : 1)) return false

    await sys.sleep(WAIT_MS)
  }
}

/**
 * Moves parts of an office into a folder of its own below the same office (`trash`, which nothing lies in), each part at the
 * same place below it, in this order. `parts` and `trash` are named below the office with `/`. All of them or none: when one
 * cannot be moved, those before it go back, the last one first. A part that is not there is passed over.
 *
 * `refused`: the part that could not be moved. `link`: it is a link, or lies behind one: what it leads to is somebody's
 * folder elsewhere, and is not looked at. `stuck`: parts that could not even be put back.
 */
export async function moveAside(sys: Sys, office: string, trash: string, parts: readonly string[]): Promise<{ moved: string[] } | { refused: string; link?: true; stuck: string[] }> {
  const moved: string[] = []

  for (const part of parts) {
    const kind = await kindOf(sys, below(office, part))

    if (kind === 'nothing') continue

    const way = await straight(sys, office, below(office, part))
    const link = kind === 'other' || way === false

    if (link || kind === undefined || way === undefined || !(await move(sys, office, part, `${trash}/${part}`, kind))) {
      const stuck = await moveBack(sys, office, trash, moved)

      // Nobody could say whether it had moved: then it counts as one that lies there, and the trash is left alone.
      if ((await sys.there(below(office, `${trash}/${part}`))) !== false) stuck.push(part)

      return { refused: part, ...(link ? { link: true as const } : {}), stuck }
    }

    moved.push(part)
  }

  return { moved }
}

/** Puts parts back where they were, the last one first. Answers those that stay in the trash: their place is taken, or they cannot be moved. */
export async function moveBack(sys: Sys, office: string, trash: string, parts: readonly string[]): Promise<string[]> {
  const stuck: string[] = []

  for (const part of [...parts].reverse()) {
    const kind = await kindOf(sys, below(office, `${trash}/${part}`))

    if (kind === 'nothing') continue

    const free = (await sys.there(below(office, part))) === false

    if ((kind !== 'file' && kind !== 'dir') || !free || !(await move(sys, office, `${trash}/${part}`, part, kind))) stuck.unshift(part)
  }

  return stuck
}

// ---------------------------------------------------------------------------------------------------------------
// Deleting
// ---------------------------------------------------------------------------------------------------------------

/**
 * Takes every link below a folder away, as a link. False when one stays, or a folder could not be listed: nothing may be
 * deleted below it then by a program of which nobody knows whether it follows links. `every`: a listing on this computer
 * names a junction like a folder, so each folder is asked where it really lies.
 */
async function unlinked(sys: Sys, at: string, every: boolean, depth = 0): Promise<boolean> {
  const entries = await sys.look(at)

  if (entries === undefined || depth > DEEPEST) return false

  const real = every ? (await sys.real(at))?.path : undefined
  let all = true

  for (const entry of entries) {
    if (entry.kind === 'file') continue

    const path = join(at, entry.name)
    const link = entry.kind === 'other' || (every && (real === undefined || !sameFolder((await sys.real(path))?.path ?? '', join(real, entry.name))))

    if (!link) all = (await unlinked(sys, path, every, depth + 1)) && all
    // `rmdir` without `/s` takes a folder's link away and refuses a real folder that holds something.
    else if (!(await sys.remove(path))) all = PLAIN.test(entry.name) && (await sys.exec(['cmd', '/d', '/c', 'rmdir', entry.name], { cwd: at, timeoutMs: SHORT_MS })).code === 0 && (await sys.there(path)) === false && all
  }

  return all
}

/** Deletes what is left, file by file, through the engine: the paths that are too long for `rmdir`. Links are gone by now, or go as links. */
async function piecemeal(sys: Sys, at: string, depth = 0): Promise<void> {
  for (const entry of depth > DEEPEST ? [] : await sys.list(at)) {
    if (entry.kind === 'dir') await piecemeal(sys, join(at, entry.name), depth + 1)
    else await sys.remove(join(at, entry.name))
  }

  await sys.remove(at)
}

type Way = { every: boolean; rmdir: boolean }

/**
 * Tries on this computer, in the folder that is to be deleted, whether a junction is told from a folder and goes without what
 * it leads to. Undefined when it does not: then Crew deletes nothing here. `every`: a listing names a junction like a folder. `rmdir`:
 * the command of the system left what a junction leads to alone too.
 */
async function trial(sys: Sys, folder: string): Promise<Way | undefined> {
  const at = join(folder, `trial-${uuid().slice(0, 8)}`)
  const target = join(at, 'target', 'file.txt')
  const room = join(at, 'room')
  const linked = async (): Promise<boolean> => (await sys.exec(['cmd', '/d', '/c', 'mklink', '/J', 'link', '..\\target'], { cwd: room, timeoutMs: SHORT_MS })).code === 0

  try {
    await sys.write(target, 'x')
    await sys.write(join(room, '.keep'), '')

    // A disk that knows no junctions holds none. But this can also mean that nobody let the command run, so nothing was shown:
    // every folder is asked where it lies, and the system's own command is not used.
    if (!(await linked())) return { every: true, rmdir: false }

    const shown = (await sys.look(room))?.find(entry => entry.name === 'link')?.kind
    const every = shown !== 'other'

    if (!(await unlinked(sys, room, every)) || (await sys.there(join(room, 'link'))) !== false || (await sys.there(target)) !== true) return undefined
    if (!(await linked())) return { every, rmdir: false }

    await sys.exec(['cmd', '/d', '/c', 'rmdir', '/s', '/q', 'room'], { cwd: at, timeoutMs: SHORT_MS })

    return { every, rmdir: (await sys.there(target)) === true }
  } catch (error) {
    sys.log(`remove: the trial did not run: ${error instanceof Error ? error.message : String(error)}`)

    return undefined
  } finally {
    await sys.remove(join(room, 'link'))
    await piecemeal(sys, at)
  }
}

/** The way this computer deletes, found out once for each session. A trial that failed is not kept: a virus scanner may have held its file for a moment. */
const ways = new WeakMap<Sys, Way>()

/** The first thing that is still there below a path, for the boss to look for. */
async function firstLeft(sys: Sys, path: string): Promise<string> {
  let at = path

  for (let depth = 0; depth < DEEPEST; depth++) {
    const [first] = await sys.list(at)

    if (first === undefined) return at

    at = join(at, first.name)

    if (first.kind !== 'dir') return at
  }

  return at
}

/** What a deletion left: the first path that is still there. `unsafe`: nothing was tried, since the trial failed (`trial`). */
export type Left = { path: string; unsafe?: true }

/** A path that cmd reads as it stands: a drive, and no character that means something to it. */
const TAME = /^[A-Za-z]:\\[^%!^&|<>"*?\r\n]+$/

/**
 * Deletes a folder that was moved aside, with everything in it. Only below `office`. Answers undefined when it is gone.
 * Never rejects.
 */
export async function removeTree(sys: Sys, office: string, path: string): Promise<Left | undefined> {
  try {
    if (key(path) === key(office) || !isUnder(office, path)) return { path }
    if ((await sys.there(path)) === false) return undefined
    if ((await straight(sys, office, path)) !== true) return { path }

    if (!windowsAt(sys, office)) {
      await sys.exec(['rm', '-rf', '--', path], { cwd: office, timeoutMs: LONG_MS })

      if ((await sys.there(path)) === false) return undefined

      // A tool made folders nobody may write in, as Go does with its packages: `rm` cannot empty them. One that nobody may even
      // look into gets its right alone and at once, before `find` goes into it: such ones may lie inside each other.
      await sys.exec(['find', path, '-type', 'd', '!', '-perm', '-500', '-exec', 'chmod', 'u+rwx', '{}', ';', '-o', '-type', 'd', '!', '-perm', '-700', '-exec', 'chmod', 'u+rwx', '{}', '+'], { cwd: office, timeoutMs: LONG_MS })
      await sys.exec(['rm', '-rf', '--', path], { cwd: office, timeoutMs: LONG_MS })

      return (await sys.there(path)) === false ? undefined : { path: await firstLeft(sys, path) }
    }

    const way = ways.get(sys) ?? (await trial(sys, path))

    if (way === undefined) return { path, unsafe: true }

    ways.set(sys, way)

    for (let tries = 1; ; tries++) {
      // While a link stays, no program may delete here of which nobody knows whether it follows one.
      if (await unlinked(sys, path, way.every)) {
        // Started in the folder above with a name of its own: no letter of the path has to get through cmd.
        if (way.rmdir && PLAIN.test(basename(path))) await sys.exec(['cmd', '/d', '/c', 'rmdir', '/s', '/q', basename(path)], { cwd: dirname(path), timeoutMs: LONG_MS })
        if ((await sys.there(path)) !== false) await piecemeal(sys, path)
        // A file called `nul` (Git Bash makes one of `> nul`), or a name that ends in a dot: Windows finds it only by a path that
        // is taken letter for letter.
        if (way.rmdir && TAME.test(path) && (await sys.there(path)) !== false) await sys.exec(['cmd', '/d', '/c', 'rmdir', '/s', '/q', `\\\\?\\${path}`], { cwd: office, timeoutMs: LONG_MS })
        if ((await sys.there(path)) === false) return undefined
      }

      if (tries >= TRIES) return { path: await firstLeft(sys, path) }

      await sys.sleep(WAIT_MS)
    }
  } catch (error) {
    sys.log(`remove: ${path}: ${error instanceof Error ? error.message : String(error)}`)

    return { path }
  }
}
