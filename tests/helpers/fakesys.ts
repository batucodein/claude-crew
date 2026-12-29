// An in-memory `Sys` for the tests of io, host and member code. It keeps the promises of the real one (src/io/sys.ts,
// checked against the engine with .scratch/io-probe): reads are `clean` text and undefined when missing, a listing of
// a missing folder is empty, `exec` never rejects, a child that cannot start exits with -1 and its reason on stderr, a
// stopped child exits with null, the store hands back JSON copies, `real` follows links and answers undefined for what
// is not there. Time is the test's: `sleep` resolves at once and moves the clock. The registry's rows are the map
// `store`, not files: how the real one keeps them is src/io/registry.ts, tested in tests/registry.test.ts.

import { isUnder, join, key, norm } from '../../src/core/paths'
import { clean } from '../../src/core/text'
import type { Child, Chunk, DirEntry, ExecEnd, ExecOpts, Sys } from '../../src/core/types'

export type SpawnRequest = { argv: string[]; cwd: string; env: Record<string, string>; input: string }

/** The name docs/MODULES.md gives the same shape. */
export type SpawnReq = SpawnRequest

export type SpawnAnswer = { stdout: string[]; stderr?: string; code: number | null }

/** What a spawn handler holds of its running child: `emit` writes a piece at once (before the handler answers), `stopped` settles when `stop()` is called. */
export type SpawnedChild = { emit: (text: string, stream?: 'stdout' | 'stderr') => void; stopped: Promise<void> }

export type FakeSys = Sys & {
  /** Absolute path → text; folders exist implicitly. A path is found under any spelling of it (`key`). */
  files: Map<string, string>
  /**
   * Symbolic links: a path → where it leads. `real` and the file calls follow one wherever it sits in a path
   * (`/repo/vendor` → `/code/shared` makes `/repo/vendor/a.ts` the file `/code/shared/a.ts`). A link whose target is
   * not there leads nowhere: `real` answers it as it was spelled, with kind `other`. A listing shows a link as what it is,
   * an entry of kind `other`, wherever it leads.
   */
  links: Map<string, string>
  store: Map<string, unknown>
  /** `now()` reads it; tests move it, and so does `sleep`: time never passes by itself. */
  clock: { now: number }
  /** Every spawn request, in order. */
  spawned: SpawnRequest[]
  /**
   * How a spawned child behaves: return the stdout text pieces to emit and the exit code; it may change `files` (a
   * member writing its outbox) before answering. Default: exits 1 at once. A handler that throws is a command that
   * cannot start (exit -1, the message on stderr). One that never answers is a child that hangs until `stop()`; its
   * second argument lets it write pieces while it runs and wait for the stop.
   */
  onSpawn: (handler: (req: SpawnRequest, child: SpawnedChild) => Promise<SpawnAnswer> | SpawnAnswer) => void
  /** Every command that was run to its end (`exec`), in order, with what it was started with. */
  execs: { argv: string[]; opts: ExecOpts }[]
  /**
   * How a command answers. Default: it cannot start (code -1). A handler that throws is the same. An answer with
   * code -1 that does not say how it failed is a command that could not start; `failed: 'time'` is one that ran
   * longer than its time.
   */
  onExec: (handler: (argv: string[], opts?: ExecOpts) => ExecEnd) => void
  /** Default: undefined (no classification could be made). A handler that throws is the same. */
  onClassify: (handler: (text: string, labels: string[]) => string | undefined) => void
  /**
   * What a read answers: the handler gets the path and the stored text (cleaned; undefined when missing) and returns
   * what the reader sees. For a file caught half-written or one that cannot be read. Default: the stored text.
   */
  onRead: (handler: (path: string, stored: string | undefined) => string | undefined) => void
  /**
   * Makes the next `count` reads of `path` answer `text` instead of the stored file: a file caught half-written.
   * Those reads do not reach the `onRead` handler. A later call for the same path replaces the earlier one.
   */
  failRead: (path: string, text: string, count: number) => void
  /** Paths the machine refuses to look at or into (`EACCES`): `look` and `there` answer undefined for them, `list` nothing. */
  refused: Set<string>
  logs: string[]
  /** When each file was last changed, by `key` of its path; one that is not named has time 0. A test moves it as another program would. */
  written: Map<string, number>
  /** What `sshEnv` answers: the two variables of the environment that name git's ssh program. Default: neither is set. */
  ssh: { command?: string; program?: string }
}

/** 2026-11-10 12:00 UTC: far from midnight, so a test that does not care about days never crosses one. */
const START = Date.UTC(2026, 10, 10, 12, 0, 0)

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

// A JSON copy, as `$.store` keeps and returns values: an undefined field is dropped, nothing is shared with the caller.
function copy(value: unknown): unknown {
  const text = JSON.stringify(value)

  return text === undefined ? undefined : (JSON.parse(text) as unknown)
}

// The same queue as in src/io/sys.ts: pieces wait until the one reader takes them; `end` lets it finish.
function channel<T>(): { push: (item: T) => void; end: () => void; items: AsyncIterable<T> } {
  const waiting: T[] = []
  let open = true
  let wake = (): void => {}

  async function* read(): AsyncGenerator<T, void, undefined> {
    for (;;) {
      while (waiting.length > 0) {
        const item = waiting.shift()

        if (item !== undefined) yield item
      }

      if (!open) return

      await new Promise<void>(resolve => {
        wake = resolve
      })
    }
  }

  return {
    push: item => {
      if (open) waiting.push(item)

      wake()
    },
    end: () => {
      open = false
      wake()
    },
    items: { [Symbol.asyncIterator]: read },
  }
}

// The segments of a path in the form paths are compared in, with the spelling they were written in.
function segments(path: string): string[] {
  return norm(path)
    .split(/[\\/]+/)
    .filter(part => part !== '')
}

/** One name in a folder: the files that are stored under exactly this path (two spellings of it are two), and how many lie below it. */
type Held = { files: Set<string>; below: number }

/**
 * The stored files, and beside them what a question about a path needs: the names of each place (`key`), and what lies
 * in each folder. An office that is played for a day stores a thousand files and asks tens of thousands of times; without
 * this every question went over all of them. Tests change the map directly, so it keeps both by itself.
 */
class Disk extends Map<string, string> {
  private readonly places = new Map<string, Set<string>>()
  private readonly folders = new Map<string, Map<string, Held>>()

  constructor(files: Record<string, string>) {
    // (A map fills itself through `set`, before the two above are there.)
    super()

    for (const [name, text] of Object.entries(files)) this.set(name, text)
  }

  // Each folder above a name, by its key, with the part of the name that stands in it; the last one holds the file itself.
  private above(name: string): { folder: string; part: string; last: boolean }[] {
    const place = key(name)
    const lead = /^\/*/.exec(place)?.[0] ?? ''
    const keys = place.split('/').filter(part => part !== '')
    const parts = segments(name)

    return parts.flatMap((part, n) => (n === 0 && lead === '' ? [] : [{ folder: n === 0 ? '/' : lead + keys.slice(0, n).join('/'), part, last: n === parts.length - 1 }]))
  }

  override set(name: string, text: string): this {
    // (What a test takes out and puts in again stands at the end again, as in any map.)
    if (!super.has(name)) {
      const place = key(name)

      this.places.set(place, (this.places.get(place) ?? new Set()).add(name))

      for (const { folder, part, last } of this.above(name)) {
        const held = this.folders.get(folder) ?? new Map<string, Held>()
        const one = held.get(part) ?? { files: new Set<string>(), below: 0 }

        if (last) one.files.add(name)
        else one.below++

        held.set(part, one)
        this.folders.set(folder, held)
      }
    }

    return super.set(name, text)
  }

  override delete(name: string): boolean {
    if (!super.delete(name)) return false

    const place = key(name)
    const names = this.places.get(place)

    names?.delete(name)
    if (names?.size === 0) this.places.delete(place)

    for (const { folder, part, last } of this.above(name)) {
      const held = this.folders.get(folder)
      const one = held?.get(part)

      if (held === undefined || one === undefined) continue
      if (last) one.files.delete(name)
      else one.below--
      if (one.files.size === 0 && one.below === 0) held.delete(part)
      if (held.size === 0) this.folders.delete(folder)
    }

    return true
  }

  override clear(): void {
    super.clear()
    this.places.clear()
    this.folders.clear()
  }

  /** The name a place is stored under, in whatever spelling; the one that was stored first. */
  nameOf(path: string): string | undefined {
    return this.places.get(key(path))?.values().next().value
  }

  /** What lies directly in a folder; empty when nothing does. */
  inside(path: string): ReadonlyMap<string, Held> {
    return this.folders.get(key(path)) ?? new Map<string, Held>()
  }
}

/** How many links one path may lead through; a loop of links leads nowhere. */
const MAX_HOPS = 16

/** A `Sys` on memory. `files` are stored as given; `now` defaults to 2026-11-10 12:00 UTC; `home` to none; `claude` (CLAUDE_CONFIG_DIR) too. */
export function fakeSys(init?: { files?: Record<string, string>; now?: number; home?: string; claude?: string }): FakeSys {
  const files = new Disk(init?.files ?? {})
  const links = new Map<string, string>()
  const store = new Map<string, unknown>()
  const clock = { now: init?.now ?? START }
  const spawned: SpawnRequest[] = []
  const logs: string[] = []
  const ssh: { command?: string; program?: string } = {}
  // When each file was last written through `write`, by `key`; a file put into `files` directly has time 0.
  const written = new Map<string, number>()

  let spawnHandler: (req: SpawnRequest, child: SpawnedChild) => Promise<SpawnAnswer> | SpawnAnswer = () => ({ stdout: [], code: 1 })
  const execs: { argv: string[]; opts: ExecOpts }[] = []
  let execHandler: (argv: string[], opts?: ExecOpts) => ExecEnd = argv => ({
    code: -1,
    stdout: '',
    stderr: `fake: no such command: ${argv[0] ?? ''}`,
  })
  let classifyHandler: (text: string, labels: string[]) => string | undefined = () => undefined
  let readHandler: (path: string, stored: string | undefined) => string | undefined = (_path, stored) => stored
  // Reads that `failRead` scripted and that are still to come, by `key` of the path as it is asked for.
  const failing = new Map<string, { text: string; left: number }>()

  // Where a path lands once every link in it is followed: the longest link that is the path or a folder above it is
  // replaced by its target, again and again. Undefined for a loop.
  const landed = (path: string): string | undefined => {
    let at = norm(path)

    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      let link: string | undefined

      for (const from of links.keys()) if (isUnder(from, at) && (link === undefined || segments(from).length > segments(link).length)) link = from

      if (link === undefined) return at

      at = join(links.get(link) ?? link, ...segments(at).slice(segments(link).length))
    }

    return undefined
  }

  // The name a path is stored under: its own spelling when that is a key of `files`, else the stored spelling of the
  // same place (`C:\Office\a` finds `c:/office/a`), else undefined.
  const storedName = (asked: string): string | undefined => {
    if (files.has(asked)) return asked

    const path = landed(asked)

    return path === undefined ? undefined : files.nameOf(path)
  }

  const refused = new Set<string>()
  const isRefused = (path: string): boolean => [...refused].some(one => key(one) === key(path))

  // What a folder holds, links on the way followed.
  const listed = (asked: string): DirEntry[] => {
    const path = landed(asked)

    if (path === undefined) return []

    const depth = segments(path).length
    // Under a drive letter two names that differ only in case are one entry (`key` compares them the same way).
    const windows = /^[A-Za-z]:/.test(norm(path))
    const same = (name: string): string => (windows ? name.toLowerCase() : name)
    const entries = new Map<string, DirEntry>()

    for (const [child, held] of files.inside(path)) {
      for (const name of held.files) entries.set(same(child), { name: child, kind: 'file', size: files.get(name)?.length ?? 0, mtimeMs: written.get(key(name)) ?? 0 })

      if (!entries.has(same(child))) entries.set(same(child), { name: child, kind: 'dir', size: 0, mtimeMs: 0 })
    }

    for (const name of links.keys()) {
      const parts = segments(name)
      const child = parts[depth]

      if (child === undefined || !isUnder(path, name)) continue

      // The folders above a link are there, as those above a file are.
      if (parts.length === depth + 1) entries.set(same(child), { name: child, kind: 'other', size: 0, mtimeMs: 0 })
      else if (!entries.has(same(child))) entries.set(same(child), { name: child, kind: 'dir', size: 0, mtimeMs: 0 })
    }

    return [...entries.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  }

  const spawn = (req: SpawnRequest): Child => {
    const call: SpawnRequest = { argv: [...req.argv], cwd: req.cwd, env: { ...req.env }, input: req.input }
    const out = channel<Chunk>()
    let over = false
    let settle = (_end: { code: number | null }): void => {}
    let markStopped = (): void => {}
    const exit = new Promise<{ code: number | null }>(resolve => {
      settle = resolve
    })
    const stopped = new Promise<void>(resolve => {
      markStopped = resolve
    })
    const finish = (code: number | null, last: Chunk[]): void => {
      if (over) return

      over = true

      for (const chunk of last) out.push(chunk)

      settle({ code })
      out.end()
    }
    const emit = (text: string, stream: 'stdout' | 'stderr' = 'stdout'): void => {
      if (!over && text !== '') out.push({ stream, text })
    }

    spawned.push(call)

    // The handler runs after `spawn` has returned, as a real child starts after the call that made it.
    void Promise.resolve()
      .then(() => spawnHandler(call, { emit, stopped }))
      .then(
        answer => {
          const pieces = answer.stdout.filter(text => text !== '').map((text): Chunk => ({ stream: 'stdout', text }))
          const errors: Chunk[] = answer.stderr === undefined || answer.stderr === '' ? [] : [{ stream: 'stderr', text: answer.stderr }]

          finish(answer.code, [...pieces, ...errors])
        },
        (error: unknown) => finish(-1, [{ stream: 'stderr', text: reason(error) }]),
      )

    return {
      chunks: out.items,
      exit,
      stop: () => {
        markStopped()
        finish(null, [])
      },
    }
  }

  return {
    files,
    links,
    store,
    clock,
    spawned,
    execs,
    logs,
    written,
    ssh,
    refused,
    onSpawn: handler => {
      spawnHandler = handler
    },
    onExec: handler => {
      execHandler = handler
    },
    onClassify: handler => {
      classifyHandler = handler
    },
    onRead: handler => {
      readHandler = handler
    },
    failRead: (path, text, count) => {
      if (count > 0) failing.set(key(path), { text, left: count })
      else failing.delete(key(path))
    },

    now: async () => clock.now,

    read: async path => {
      const scripted = failing.get(key(path))

      if (scripted !== undefined) {
        if (scripted.left <= 1) failing.delete(key(path))
        else failing.set(key(path), { text: scripted.text, left: scripted.left - 1 })

        return clean(scripted.text)
      }

      const name = storedName(path)
      const stored = name === undefined ? undefined : files.get(name)
      const seen = readHandler(path, stored === undefined ? undefined : clean(stored))

      return seen === undefined ? undefined : clean(seen)
    },

    write: async (asked, text) => {
      const path = landed(asked)

      if (path === undefined) throw new Error(`ELOOP: too many symbolic links: ${asked}`)

      files.set(storedName(path) ?? path, text)
      written.set(key(path), clock.now)
    },

    create: async (asked, text) => {
      // It follows no link, and a folder is in its way as a file is.
      if ([...links.keys()].some(from => key(from) === key(asked))) throw new Error(`ELOOP: a link lies at ${asked}`)
      if (isRefused(asked)) throw new Error(`EACCES: permission denied: ${asked}`)
      if (storedName(asked) !== undefined || listed(asked).length > 0) return false

      files.set(landed(asked) ?? asked, text)
      written.set(key(asked), clock.now)

      return true
    },

    list: async asked => (isRefused(asked) ? [] : listed(asked)),

    look: async asked => (isRefused(asked) ? undefined : listed(asked)),

    there: async asked => {
      if (isRefused(asked)) return undefined

      return storedName(asked) !== undefined || listed(asked).length > 0 || [...links.keys()].some(from => key(from) === key(asked))
    },

    remove: async asked => {
      // The link itself goes, never what it leads to.
      for (const from of links.keys()) if (key(from) === key(asked)) return links.delete(from)

      const name = storedName(asked)

      // (A folder is there only while a file lies below it: never empty.)
      return name !== undefined && files.delete(name)
    },

    rename: async (from, to) => {
      const name = storedName(from)
      const path = landed(to)

      if (name === undefined || path === undefined) throw new Error(`ENOENT: no such file or directory, rename '${from}' -> '${to}'`)

      const text = files.get(name) ?? ''
      const at = written.get(key(name))
      const over = storedName(path)

      if (over === undefined && files.inside(path).size > 0) throw new Error(`EISDIR: illegal operation on a directory, rename '${from}' -> '${to}'`)

      files.delete(name)
      files.set(over ?? path, text)

      // The file keeps its time, as on a disk.
      if (at !== undefined) written.set(key(path), at)
    },

    exec: async (argv, opts) => {
      // What the command was started with, as it was at that moment: the caller's own objects may change later.
      const started: ExecOpts | undefined = opts === undefined ? undefined : { ...opts, ...(opts.env === undefined ? {} : { env: { ...opts.env } }) }

      execs.push({ argv: [...argv], opts: { ...started, ...(started?.env === undefined ? {} : { env: { ...started.env } }) } })

      try {
        const end = execHandler([...argv], started)

        return end.code === -1 && end.failed === undefined ? { ...end, failed: 'start' } : end
      } catch (error) {
        return { code: -1, stdout: '', stderr: reason(error), failed: 'start' }
      }
    },

    real: async asked => {
      const path = landed(asked)

      if (path !== undefined) {
        if (storedName(path) !== undefined) return { path, kind: 'file' }

        // A folder is there when a file lies below it.
        if (files.inside(path).size > 0) return { path, kind: 'dir' }
      }

      // A link is there even when what it points at is not.
      for (const from of links.keys()) if (key(from) === key(asked)) return { path: norm(asked), kind: 'other' }

      return undefined
    },

    spawn,

    storeGet: async name => copy(store.get(name)),

    storeSet: async (name, value) => {
      const kept = copy(value)

      if (kept === undefined) store.delete(name)
      else store.set(name, kept)
    },

    storeEnsure: async (name, value) => {
      const kept = copy(value)

      if (JSON.stringify(store.get(name)) === JSON.stringify(kept)) return false

      store.set(name, kept)

      return true
    },

    storeKeys: async (prefix = '') => [...store.keys()].filter(name => name.startsWith(prefix)),

    storeDrop: async name => {
      store.delete(name)

      return true
    },

    classify: async (text, labels) => {
      try {
        const label = classifyHandler(text, [...labels])

        return label !== undefined && labels.includes(label) ? label : undefined
      } catch {
        return undefined
      }
    },

    log: text => {
      logs.push(text)
    },

    sleep: async ms => {
      if (ms > 0) clock.now += ms
    },

    home: init?.home,

    claude: init?.claude !== undefined ? { folder: init.claude, file: join(init.claude, '.claude.json') } : init?.home !== undefined ? { folder: join(init.home, '.claude'), file: join(init.home, '.claude.json') } : undefined,

    sshEnv: async () => ({ ...(ssh.command === undefined || ssh.command === '' ? {} : { command: ssh.command }), ...(ssh.program === undefined || ssh.program === '' ? {} : { program: ssh.program }) }),
  }
}
