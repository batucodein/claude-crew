// What is laid ready before every start of a member (PROTOCOL 19), a run and the script of its window: the file its own
// session reads its lists from, the settings file it is started with, and the copies of the boss's skills that are
// assigned to it. The shapes, and what of the assigned names a start brings, are src/core/kit.ts.

import { dirsByFlag, extraDirs, memberDir, rightsOf } from '../core/config'
import type { Kit } from '../core/config'
import { copied } from '../core/copies'
import type { Gear } from '../core/gear'
import { LEFT_GONE, LEFT_THERE, assigned, kitFile, kitSettings } from '../core/kit'
import type { Assigned, KitFile, Left } from '../core/kit'
import { join, key } from '../core/paths'
import type { RemoteHost, Rights } from '../core/permissions'
import { oneLine } from '../core/text'
import type { CrewFile, Member, Sys } from '../core/types'
import { isWindowsHome } from './claude'
import { copiesLaid } from './gear'
import { locked, officePaths } from './office'
import { realOf } from './real'

/** What one skill's folder may hold to be copied: a copy is looked through before every start. */
export const MAX_COPY_BYTES = 5_000_000
export const MAX_COPY_FILES = 200
/** How deep a skill's folder is followed. */
const MAX_DEPTH = 12
/** How many entries of a folder that is taken away are looked at: whatever a member put into its copy goes with it, within reason. */
const MAX_DROPPED = 5000
/** Two times that differ by no more are one: a disk or a program that copies a file may keep a coarser time than the original has. */
const SAME_MS = 2000
/** How many files one copying command names: a command line on Windows holds 32,767 characters. */
const PER_COMMAND = 40
const COPY_MS = 60_000

/** Folders and files of a skill's folder that are no part of the skill. */
const NO_PART: ReadonlySet<string> = new Set(['.git', '.DS_Store', 'Thumbs.db'])

type File = { rel: string[]; size: number; mtimeMs: number }
type Tree = { files: File[]; folders: string[][]; links: string[][] }

const COPY_MANY = `more than ${MAX_COPY_FILES} files`
const COPY_BIG = `more than ${MAX_COPY_BYTES / 1_000_000} MB`
const COPY_FAILED = 'could not be copied'
const COPY_PLACE = 'its folder in the office is a link'

/**
 * Every file below a folder. What is neither a file nor a folder (a link first of all) is named in `links` and never
 * followed. `limit`: the walk ends with the word for what was too much.
 */
async function walk(sys: Sys, top: string, limit?: 'skill'): Promise<Tree | { error: string }> {
  const tree: Tree = { files: [], folders: [], links: [] }
  let bytes = 0

  const into = async (rel: string[]): Promise<string | undefined> => {
    for (const entry of await sys.list(join(top, ...rel))) {
      const at = [...rel, entry.name]

      if (limit !== undefined && NO_PART.has(entry.name)) continue

      if (entry.kind === 'file') {
        tree.files.push({ rel: at, size: entry.size, mtimeMs: entry.mtimeMs })
        bytes += entry.size

        if (limit !== undefined && tree.files.length > MAX_COPY_FILES) return COPY_MANY
        if (limit !== undefined && bytes > MAX_COPY_BYTES) return COPY_BIG
      } else if (entry.kind === 'dir') {
        tree.folders.push(at)

        if (limit !== undefined && (at.length > MAX_DEPTH || tree.folders.length > MAX_COPY_FILES)) return COPY_MANY

        const over = await into(at)

        if (over !== undefined) return over
      } else {
        tree.links.push(at)
      }

      if (tree.files.length + tree.folders.length + tree.links.length > MAX_DROPPED) return COPY_MANY
    }

    return undefined
  }
  const over = await into([])

  return over === undefined ? tree : { error: over }
}

const slashed = (rel: readonly string[]): string => rel.join('/')

function same(a: File, b: File): boolean {
  return a.size === b.size && Math.abs(a.mtimeMs - b.mtimeMs) <= SAME_MS
}

/** The copy holds exactly the files of the original, each by its size and its time. */
function alike(from: Tree, to: Tree): boolean {
  return to.links.length === 0 && from.files.length === to.files.length && from.files.every(file => to.files.some(one => slashed(one.rel) === slashed(file.rel) && same(file, one)))
}

/** The commands that copy these files of one folder into another, making it: byte for byte and with their times, no link followed because none is named. */
function copyCommands(windows: boolean, from: string, to: string, names: readonly string[]): string[][] {
  const some: string[][] = []

  for (let at = 0; at < names.length; at += PER_COMMAND) some.push(names.slice(at, at + PER_COMMAND))

  // robocopy reads `/` as the start of a switch: both folders are written the way Windows itself writes them.
  // not run: robocopy with several files in one command, on a real Windows.
  if (windows) return some.map(few => ['robocopy', from.replace(/\//g, '\\'), to.replace(/\//g, '\\'), ...few, '/R:1', '/W:1', '/NJH', '/NJS', '/NP'])

  return [['mkdir', '-p', to], ...some.map(few => ['cp', '-p', ...few.map(name => join(from, name)), few.length === 1 ? join(to, few[0] ?? '') : to])]
}

/**
 * Takes a copy away: its files and links, then its folders from the deepest up. `real`: where it lies with every link
 * resolved. A link that a member put in its place leads elsewhere, into the boss's own skills perhaps: then the link
 * alone goes, and nothing behind it is looked at.
 */
async function drop(sys: Sys, folder: string, real: string): Promise<void> {
  const at = await sys.real(folder)

  if (at === undefined) return

  if (at.kind !== 'dir' || key(at.path) !== key(real)) {
    await sys.remove(folder)

    return
  }

  const tree = await walk(sys, folder)

  if ('error' in tree) return sys.log(`${folder} holds too much to be taken away`)

  for (const rel of [...tree.files.map(file => file.rel), ...tree.links]) await sys.remove(join(folder, ...rel))
  for (const rel of [...tree.folders].sort((a, b) => b.length - a.length)) await sys.remove(join(folder, ...rel))

  await sys.remove(folder)
}

/** One skill's folder, made the same as the original; the reason where that did not work. */
async function renew(sys: Sys, from: string, to: string, source: Tree): Promise<string | undefined> {
  const windows = sys.home !== undefined && isWindowsHome(sys.home)
  const there = await walk(sys, to)

  if ('error' in there) return there.error
  if (alike(source, there)) return undefined

  // A link in a copy was put there by the member: what is written through it would land elsewhere.
  for (const rel of there.links) if (!(await sys.remove(join(to, ...rel)))) return COPY_FAILED
  // A file that is not the original's goes, and so does one that is written anew: a copy may be read-only, as its original is.
  for (const file of there.files) if (!source.files.some(one => slashed(one.rel) === slashed(file.rel) && same(one, file))) await sys.remove(join(to, ...file.rel))

  const folders = new Map<string, { rel: string[]; names: string[] }>()

  for (const file of source.files) {
    if (there.files.some(one => slashed(one.rel) === slashed(file.rel) && same(file, one))) continue

    const rel = file.rel.slice(0, -1)
    const one = folders.get(slashed(rel)) ?? { rel, names: [] }

    one.names.push(file.rel[file.rel.length - 1] ?? '')
    folders.set(slashed(rel), one)
  }

  for (const { rel, names } of folders.values()) {
    for (const argv of copyCommands(windows, join(from, ...rel), join(to, ...rel), names)) {
      if (!copied(windows, (await sys.exec(argv, { timeoutMs: COPY_MS })).code)) return COPY_FAILED
    }
  }

  // robocopy answers 0 for "nothing to copy", so what is there now says whether it worked. The sizes alone: a disk that
  // keeps no time of the original has the files copied again at the next start, and works.
  const now = await walk(sys, to)

  return 'error' in now || !source.files.every(file => now.files.some(one => slashed(one.rel) === slashed(file.rel) && one.size === file.size)) ? COPY_FAILED : undefined
}

/**
 * The copies of the boss's own skills below a member's folder (`officePaths.skills`), made as they are assigned: a new
 * one is copied, one whose original changed (by size or time) is made anew, one that is not assigned any more goes. The
 * office keeps a list of what it laid there: any other folder is the member's own and is neither overwritten nor taken
 * away. Nothing is written where the way there leads through a link: the member could have made its `.claude` one that
 * leads into the boss's own folder. Answers what was not copied, by the skill's folder, and why.
 */
export async function syncCopies(sys: Sys, office: string, seat: string, want: Assigned['copies']): Promise<Record<string, string>> {
  const paths = officePaths(office)
  const folder = paths.skills(seat)
  const list = paths.kitCopies(seat)
  const had = await copiesLaid(sys, office, seat)
  const failed: Record<string, string> = {}

  if (want.length === 0 && had.length === 0) return failed

  const home = await realOf(sys, office)
  const real = await realOf(sys, folder)

  if (home === undefined || real === undefined || key(real) !== key(officePaths(home).skills(seat))) {
    sys.log(`${folder} is not at its place: no skill is copied`)

    return Object.fromEntries(want.map(one => [one.name, COPY_PLACE]))
  }

  let kept = [...had]
  const keep = async (next: string[]): Promise<void> => {
    if (JSON.stringify(next) === JSON.stringify(kept)) return

    kept = next
    await sys.write(list, `${JSON.stringify(next)}\n`)
  }
  const present = await sys.list(folder)

  for (const { name, path } of want) {
    // A skill's folder is often a link to where it was installed.
    const from = (await sys.real(path))?.path
    const source = from === undefined ? { error: LEFT_GONE } : await walk(sys, from, 'skill')
    const to = join(folder, name)

    if (from === undefined || 'error' in source || !source.files.some(file => slashed(file.rel) === 'SKILL.md')) {
      failed[name] = 'error' in source ? source.error : LEFT_GONE
      continue
    }

    if (source.links.length > 0) sys.log(`skill ${name}: ${source.links.length} links in it are not copied`)

    const entry = present.find(one => key(join(folder, one.name)) === key(to))

    // A link in the place of a copy goes: it is not followed, and nothing is written through it.
    if (entry?.kind === 'other' && !(await sys.remove(to))) {
      failed[name] = COPY_PLACE
      continue
    }

    if (entry !== undefined && entry.kind !== 'other' && !kept.includes(name)) {
      const there = await walk(sys, to)

      // Its own, unless it is what the office would lay there: the list may have been lost.
      if ('error' in there || !alike(source, there)) {
        failed[name] = LEFT_THERE
        continue
      }
    }

    // On the list before the first file is there: a copy that is cut off is the office's to finish or to take away.
    if (!kept.includes(name)) await keep([...kept, name].sort())

    const why = await renew(sys, from, to, source)

    if (why !== undefined) failed[name] = why
  }

  for (const name of [...kept]) {
    if (want.some(one => one.name === name) && failed[name] === undefined) continue
    // Not the office's: it stands in the list of what failed because something of that name is there.
    if (failed[name] === LEFT_THERE) continue

    await drop(sys, join(folder, name), join(real, name))

    if ((await sys.real(join(folder, name))) === undefined) await keep(kept.filter(one => one !== name))
  }

  return failed
}

/** What a start has: the flags' names, the lists as they were written, what the member may do of it, and what was left out. */
export type Laid = { kit: Kit; file: KitFile; rights: Rights; left: Left[] }

async function put(sys: Sys, path: string, text: string): Promise<void> {
  if ((await sys.read(path)) !== text) await sys.write(path, text)
}

/**
 * Lays ready what this member is started with, and answers what the flags name (`launchArgv`, `windowArgv`). Before
 * EVERY start: what was assigned or taken since the last one, an original that changed and a plugin that is gone are
 * all seen here. `env`: the environment of that start, which stands in the settings file once more. `gear`: what the
 * boss has, as last read; asked with `true` where a name is not in it, since it may have been installed a minute ago. It
 * is not asked at all for a member with nothing assigned. `host`: the server its repository lies on, where that is one
 * of the two.
 *
 * `error`: the two files could not be written: the member is not started then, because its session would be held to
 * the lists of another start, or to none. Never rejects.
 */
export function layKit(
  sys: Sys,
  input: { office: string; crew: CrewFile; member: Member; start: 'run' | 'window'; env: (kit: Kit) => Record<string, string>; gear: (fresh?: boolean) => Promise<Gear>; host?: RemoteHost | undefined; fullscreen?: boolean },
): Promise<Laid | { error: string }> {
  const { office, crew, member, start } = input
  const paths = officePaths(office)
  const seat = member.name

  // One at a time for a seat: a run that is about to start and a change of its rights would copy into one folder.
  return locked(`${paths.kit(seat)}|kit`, async () => {
    try {
      const rights = rightsOf(crew, member)
      const named = rights.skills.length + rights.servers.length + rights.plugins.length > 0
      const none: Gear = { at: 0, items: [], missing: [] }
      let gear = named ? await input.gear() : none
      let found = assigned(rights, gear, seat)

      if (found.left.some(one => one.why !== LEFT_THERE)) {
        gear = await input.gear(true)
        found = assigned(rights, gear, seat)
      }

      const failed = await syncCopies(sys, office, seat, found.copies)
      // By which of its two names a skill was assigned, it is the folder that was not copied.
      const uncopied = (name: string): string | undefined => {
        const folder = found.copies.find(one => one.name === name || gear.items.some(item => item.kind === 'skill' && item.from === 'yours' && item.name === one.name && item.also === name))?.name

        return folder === undefined ? undefined : failed[folder]
      }
      const left: Left[] = [...found.left, ...found.rights.skills.flatMap(name => (uncopied(name) === undefined ? [] : [{ item: { kind: 'skill' as const, name }, why: uncopied(name) ?? COPY_FAILED }]))]
      const kept: Rights = { ...found.rights, skills: found.rights.skills.filter(name => uncopied(name) === undefined) }
      const also = Object.fromEntries(Object.entries(found.also).filter(([, name]) => kept.skills.includes(name)))
      const file = kitFile(kept, found.hosts, { host: input.host, also, loads: found.plugins })
      const own = memberDir(office, seat)
      const copied = found.copies.some(one => failed[one.name] === undefined)
      const kit: Kit = {
        file: paths.kit(seat),
        settings: paths.kitSettings(seat, start),
        ...(found.yours && sys.claude !== undefined ? { servers: sys.claude.file } : {}),
        strict: found.strict,
        // A member in a copy is given its folder in the office anyway, and one that works there starts in it.
        ...(copied && member.worktree === undefined && key(member.root) !== key(own) ? { dir: own } : {}),
        ...(copied ? { copied } : {}),
      }
      const known = gear.items.filter(item => item.kind === 'mcp').map(item => item.name)
      const folders = start === 'window' && !dirsByFlag(office, member, kit) ? extraDirs(office, crew, member, kit) : []
      const settings = kitSettings({ env: input.env(kit), rights: kept, plugins: found.plugins, known: [...new Set(known)].sort(), connectors: found.connectors, folders, ...(input.fullscreen === true ? { fullscreen: true } : {}) })

      await put(sys, kit.file, `${JSON.stringify(file)}\n`)
      await put(sys, kit.settings, `${JSON.stringify(settings, null, 2)}\n`)

      return { kit, file, rights: kept, left }
    } catch (error) {
      return { error: `what ${seat} may do could not be laid ready: ${oneLine(error instanceof Error ? error.message : String(error), 160)}` }
    }
  })
}

/** Everything of a seat that was let go: its lists, its settings files, and what was refused to it. Its folder in the office stays, as the rest of its work does. */
export async function dropKit(sys: Sys, office: string, seat: string): Promise<void> {
  const paths = officePaths(office)

  for (const path of [paths.kit(seat), paths.kitSettings(seat, 'run'), paths.kitSettings(seat, 'window'), paths.refused(seat)]) await sys.remove(path)
}
