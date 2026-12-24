// The registry: which conversation holds which seat, which crews this computer knows, and which office or window is
// alive (PROTOCOL 2 The registry). Its rows are files in `<home>/.crew/registry/`, one file per key.
//
// Why files and not the engine's `$.store`: the engine keeps one store per plugin id, and one computer can load Crew
// under two ids. An installed Crew and a Crew that a session was started with (`--plugin-dir`, as every member's own
// window is) then each have a store of their own, and neither finds what the other wrote. A folder below the home
// folder is the same for both. A row an older Crew left in `$.store` is still read where there is no file for its key;
// nothing is written there any more, unless there is no home folder to keep files in.
//
// Every row has one writer at a time, so nothing here locks: a set replaces the whole file, and the last one stands.

import { isAbs, isUnc, join } from '../core/paths'
import { hash16, parseJson, uuid } from '../core/text'
import type { DirEntry, Sys } from '../core/types'

/** What the registry needs of the machine: `Sys` without the calls the registry itself answers. */
export type RegistrySys = Pick<Sys, 'now' | 'read' | 'write' | 'list' | 'real' | 'remove' | 'rename' | 'sleep' | 'log' | 'home'>

/** The engine's store of this plugin id: where an older Crew kept the rows. */
export type OldStore = { get: (key: string) => Promise<unknown>; set: (key: string, value: unknown) => Promise<void>; keys: () => Promise<string[]> }

export type Registry = Pick<Sys, 'storeGet' | 'storeSet' | 'storeEnsure' | 'storeKeys' | 'storeDrop'>

/** How much of a key stands in its file's name, for a person who looks into the folder. */
const SLUG_CHARS = 40
const ROW = '.json'
const TEMP = '.tmp'

/** A row's file that is there and does not parse is being written: how often it is read in all, and how long between two reads. */
const READS = 5
const READ_WAIT_MS = 50
/** A rename that is refused: how often it is tried in all, and how long between two tries. */
const RENAMES = 5
const RENAME_WAIT_MS = 30
/** A temporary file this old was left behind by a process that ended in the middle of a write. */
const TEMP_OLD_MS = 86_400_000

/** One row as its file holds it. A row set to undefined has a file with no `value`: it hides an old row, as a key that was removed. */
type Row = { key: string; value?: unknown }

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '-')
    .replace(/^-+/, '')
    .slice(0, SLUG_CHARS)
    .replace(/-+$/, '')
}

/** The name of a key's file: a readable part, which several keys may share, and a hash of the exact key. */
export function rowFile(key: string): string {
  return `${slug(key)}-${hash16(key)}${ROW}`
}

/** `<home>/.crew/registry`; undefined without a home folder that can hold it (the engine reads and writes no network path). */
export function registryDir(home: string | undefined): string | undefined {
  return home === undefined || !isAbs(home) || isUnc(home) ? undefined : join(home, '.crew', 'registry')
}

function rowOf(text: string | undefined): Row | undefined {
  const value = parseJson<unknown>(text)

  return typeof value === 'object' && value !== null && typeof (value as { key?: unknown }).key === 'string' ? (value as Row) : undefined
}

/** The registry of this computer, as the four `store…` calls of `Sys`. */
export function registryOf(sys: RegistrySys, old: OldStore): Registry {
  const dir = registryDir(sys.home)

  if (dir === undefined) {
    return {
      storeGet: old.get,
      storeSet: old.set,
      storeEnsure: async (key, value) => {
        if (JSON.stringify(await old.get(key)) === JSON.stringify(value)) return false

        await old.set(key, value)

        return true
      },
      storeKeys: async (prefix = '') => (await old.keys()).filter(key => key.startsWith(prefix)),
      storeDrop: async key => {
        await old.set(key, null)

        return true
      },
    }
  }

  // Two sets of one key by one process land in the order they were made: a beat on its way must not land after the
  // word that takes the beat away.
  const writing = new Map<string, Promise<void>>()

  /** The row a file holds; undefined when no file is there. Rejects for a file that is there and never becomes a row. */
  async function readRow(path: string): Promise<Row | undefined> {
    for (let reads = 1; ; reads++) {
      const text = await sys.read(path)

      // A read that gives nothing: no file, or one that cannot be read at this moment (on Windows, while another
      // process puts a new one in its place). The second is no answer: an old row must not come back for it.
      if (text === undefined && (await sys.real(path)) === undefined) return undefined

      const row = rowOf(text)

      if (row !== undefined) return row
      if (reads >= READS) throw new Error(`${path} cannot be read`)

      await sys.sleep(READ_WAIT_MS)
    }
  }

  /** The row of exactly this key. A file that names another key (two keys with one hash) says nothing of this one. */
  async function rowOfKey(folder: string, key: string): Promise<Row | undefined> {
    const row = await readRow(join(folder, rowFile(key)))

    return row?.key === key ? row : undefined
  }

  async function put(folder: string, key: string, value: unknown): Promise<void> {
    const path = join(folder, rowFile(key))
    const temp = `${path}.${uuid()}${TEMP}`
    const text = `${JSON.stringify({ key, value })}\n`

    // Refused here, nothing has changed: the row stands as it was. (Part of the file may be there, on a full disk.)
    try {
      await sys.write(temp, text)
    } catch (error) {
      await sys.remove(temp)
      throw error
    }

    for (let tries = 1; tries <= RENAMES; tries++) {
      try {
        return await sys.rename(temp, path)
      } catch {
        // not run: that Windows refuses the rename while another process has the row's file open, and for how long,
        // was never seen; nothing here was run on Windows.
        if (tries < RENAMES) await sys.sleep(RENAME_WAIT_MS).catch(() => undefined)
      }
    }

    // Still refused (or an engine that knows no rename). Written in place: a reader may find half a row for a moment,
    // and reads it again.
    try {
      await sys.write(path, text)
    } finally {
      await sys.remove(temp)
    }
  }

  function set(folder: string, key: string, value: unknown): Promise<void> {
    const done = (writing.get(key) ?? Promise.resolve()).then(() => put(folder, key, value))
    const last = done.catch(() => undefined)

    writing.set(key, last)
    void last.then(() => {
      if (writing.get(key) === last) writing.delete(key)
    })

    return done
  }

  /** Takes a row's file away. Windows refuses that while another process has the file open: tried as often as a rename. */
  async function drop(folder: string, key: string): Promise<boolean> {
    const path = join(folder, rowFile(key))

    for (let tries = 1; ; tries++) {
      if ((await sys.remove(path)) || (await sys.real(path)) === undefined) return true
      if (tries >= RENAMES) return false

      await sys.sleep(RENAME_WAIT_MS)
    }
  }

  /** Nobody waits for it, and what cannot be removed stays for the next time. */
  async function tidy(folder: string, entries: DirEntry[]): Promise<void> {
    const temps = entries.filter(entry => entry.kind === 'file' && entry.name.endsWith(TEMP))

    if (temps.length === 0) return

    const now = await sys.now()

    for (const entry of temps) if (entry.mtimeMs > 0 && now - entry.mtimeMs > TEMP_OLD_MS) await sys.remove(join(folder, entry.name))
  }

  return {
    storeGet: async key => {
      const row = await rowOfKey(dir, key)

      return row === undefined ? old.get(key) : row.value
    },

    storeSet: (key, value) => set(dir, key, value),

    storeEnsure: async (key, value) => {
      // A file that cannot be read is not right, whatever it holds: it is written anew.
      const row = await rowOfKey(dir, key).catch(() => undefined)

      if (row !== undefined && JSON.stringify(row.value) === JSON.stringify(value)) return false

      await set(dir, key, value)

      return true
    },

    // Without its file a row that an older Crew left in the engine's store would be there again: such a one gets a file
    // that says it is gone. Behind the sets that are on their way, as a set would be.
    storeDrop: async key => {
      const before = await old.get(key).catch(() => null)

      if (before !== undefined && before !== null) {
        await set(dir, key, undefined)

        return true
      }

      await writing.get(key)

      return drop(dir, key)
    },

    storeKeys: async (prefix = '') => {
      const entries = await sys.list(dir)
      // A key's file begins with the readable part of the key, so a file of another key is passed without a read.
      const start = slug(prefix)
      const keys: string[] = []
      const removed = new Set<string>()

      for (const entry of entries) {
        if (entry.kind !== 'file' || !entry.name.endsWith(ROW) || !entry.name.startsWith(start)) continue

        try {
          const row = await readRow(join(dir, entry.name))

          // A copy somebody made of a file is no row: a key is read from its own file alone.
          if (row === undefined || !row.key.startsWith(prefix) || rowFile(row.key) !== entry.name) continue
          if ('value' in row) keys.push(row.key)
          else removed.add(row.key)
        } catch (error) {
          // One file that cannot be read does not hide the others.
          sys.log(`registry: ${error instanceof Error ? error.message : String(error)}`)
        }
      }

      void tidy(dir, entries).catch(() => undefined)

      const before = await old.keys().catch(error => {
        sys.log(`registry: the old store: ${error instanceof Error ? error.message : String(error)}`)

        return []
      })

      return [...new Set([...keys, ...before.filter(key => key.startsWith(prefix) && !removed.has(key))])]
    },
  }
}
