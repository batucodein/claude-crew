import type { EngineInterface } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'

import { newCrew } from '../src/core/config'
import type { Sys } from '../src/core/types'
import { beat, lookupSeat, registerCrew, registerSeat, registerTeam, registeredCrews } from '../src/io/office'
import { registryDir, rowFile } from '../src/io/registry'
import { sysOf } from '../src/io/sys'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'

// The registry's files (src/io/registry.ts) through the real `Sys` (src/io/sys.ts), on a hand-made `$` that has the
// calls they make: one disk, and one `$.store` for each copy of the mod.
//
// not run: Windows. That a rename is refused there while another process has the file open is played here by a rename
// that rejects.

const HOME = '/Users/b'
const DIR = '/Users/b/.crew/registry'
const NOON = Date.UTC(2026, 10, 10, 12, 0, 0)
const OFFICE = '/Users/b/crew/shop'
const SID = 'aaaaaaaa-0000-4000-8000-000000000001'

type Disk = {
  disk: FakeSys
  /** Every call that reached the engine, in order: `<call> <path or key>`. */
  calls: string[]
  /** How many renames from now on are refused; `writes` the same for writes whose path this names. */
  refuse: { renames: number; writes: (path: string) => boolean }
}

function machine(files: Record<string, string> = {}): Disk {
  return { disk: fakeSys({ now: NOON, files }), calls: [], refuse: { renames: 0, writes: () => false } }
}

/** One copy of the mod on that machine: its `Sys`, and the rows of the `$.store` the engine keeps for its plugin id. */
async function copyOn(m: Disk, init: { store?: Record<string, unknown>; home?: string; storeFails?: boolean } = {}): Promise<{ sys: Sys; store: Map<string, unknown> }> {
  const old = fakeSys()

  for (const [key, value] of Object.entries(init.store ?? {})) old.store.set(key, value)

  const ask = async <T>(call: string, answer: () => Promise<T>): Promise<T> => {
    m.calls.push(call)

    return answer()
  }
  const failing = (): void => {
    if (init.storeFails === true) throw new Error('the store cannot be read')
  }
  const $ = {
    env: { get: async (name: string) => (name === 'HOME' ? (init.home ?? HOME) : undefined) },
    clock: { now: async () => m.disk.clock.now, sleep: (ms: number) => ask(`sleep ${ms}`, () => m.disk.sleep(ms)) },
    fs: {
      read: (path: string) =>
        ask(`read ${path}`, async () => {
          const text = await m.disk.read(path)

          if (text === undefined) throw new Error('ENOENT')

          return text
        }),
      write: (path: string, text: string) =>
        ask(`write ${path}`, async () => {
          if (m.refuse.writes(path)) throw new Error('ENOSPC')

          await m.disk.write(path, text)
        }),
      list: (path: string) => ask(`list ${path}`, async () => (await m.disk.list(path)).map(entry => ({ ...entry, isLink: false }))),
      stat: (path: string) =>
        ask(`stat ${path}`, async () => {
          const found = await m.disk.real(path)

          if (found === undefined) throw new Error('ENOENT')

          return { kind: found.kind, size: 0, mtimeMs: 0, isLink: false, realPath: found.path }
        }),
      remove: (path: string) =>
        ask(`remove ${path}`, async () => {
          if (!(await m.disk.remove(path))) throw new Error('ENOENT')
        }),
      rename: (from: string, to: string) =>
        ask(`rename ${to}`, async () => {
          if (m.refuse.renames-- > 0) throw new Error('EPERM')

          await m.disk.rename(from, to)
        }),
    },
    store: {
      get: (key: string) => ask(`store.get ${key}`, async () => (failing(), old.store.get(key))),
      set: (key: string, value: unknown) => ask(`store.set ${key}`, async () => (failing(), void old.store.set(key, value))),
      keys: () => ask('store.keys', async () => (failing(), [...old.store.keys()])),
    },
    ui: { log: (text: string) => void m.disk.logs.push(text) },
  } as unknown as EngineInterface

  return { sys: await sysOf($), store: old.store }
}

const pathOf = (key: string): string => `${DIR}/${rowFile(key)}`
const temps = (m: Disk): string[] => [...m.disk.files.keys()].filter(path => path.endsWith('.tmp'))

describe('the files of the registry (PROTOCOL 2 The registry)', () => {
  test('one file for each key in `<home>/.crew/registry`: a readable part of the key, 16 hex digits of its hash, `.json`', () => {
    expect(registryDir('/Users/b')).toBe(DIR)
    expect(registryDir('C:\\Users\\b')).toBe('C:\\Users\\b\\.crew\\registry')
    expect(rowFile('crews')).toMatch(/^crews-[0-9a-f]{16}\.json$/)
    expect(rowFile('crew:shop')).toMatch(/^crew-shop-[0-9a-f]{16}\.json$/)
    expect(rowFile('Office:C:\\Kod\\ıŞ_1')).toMatch(/^office-c--kod----1-[0-9a-f]{16}\.json$/)

    // At most 40 characters of the key, and no `-` at either end of them.
    const long = rowFile(`office:/Users/b/${'very-'.repeat(20)}long`)

    expect(long).toMatch(/^[a-z][a-z0-9-]{0,38}[a-z0-9]-[0-9a-f]{16}\.json$/)
    // A key that has nothing to read in it still has a file of its own.
    expect(rowFile('::')).toMatch(/^-[0-9a-f]{16}\.json$/)
  })

  test('keys that read alike have files of their own', () => {
    const alike = ['crew:shop', 'crew-shop', 'CREW:shop', 'crew:shop ', `office:${OFFICE}`, `office:${OFFICE.toUpperCase()}`]

    expect(new Set(alike.map(rowFile)).size).toBe(alike.length)
  })

  test('the text is one JSON object with the exact key, and a line break; the row is put in place by a rename, and no temporary file stays', async () => {
    const m = machine()
    const { sys, store } = await copyOn(m)

    await sys.storeSet(`seat:${SID}`, { office: OFFICE, seat: 'manager' })
    expect([...m.disk.files]).toEqual([[pathOf(`seat:${SID}`), `{"key":"seat:${SID}","value":{"office":"${OFFICE}","seat":"manager"}}\n`]])
    expect(m.calls.map(call => call.split(' ')[0])).toEqual(['write', 'rename'])
    expect(m.calls[0]).toMatch(/\.json\.[0-9a-f-]{36}\.tmp$/)
    expect(store.size).toBe(0)
    expect(await sys.storeGet(`seat:${SID}`)).toEqual({ office: OFFICE, seat: 'manager' })
  })

  test('a file that names another key says nothing of this one', async () => {
    const m = machine({ [pathOf('crew:shop')]: '{"key":"crew:other","value":{"office":"/x"}}\n' })
    const { sys } = await copyOn(m, { store: { 'crew:shop': { office: OFFICE } } })

    expect(await sys.storeGet('crew:shop')).toEqual({ office: OFFICE })
    expect(await sys.storeKeys('crew:')).toEqual(['crew:shop'])
  })
})

describe('two copies of the mod, each with a `$.store` of its own, and one home folder', () => {
  test('a seat that one copy registers is found by the other', async () => {
    const m = machine()
    const installed = await copyOn(m)
    const window = await copyOn(m)

    await registerSeat(installed.sys, SID, OFFICE, 'orders')
    await registerCrew(installed.sys, 'shop', OFFICE)
    expect(await lookupSeat(window.sys, SID)).toEqual({ office: OFFICE, seat: 'orders' })
    expect(await registeredCrews(window.sys)).toEqual([OFFICE])
    expect([installed.store.size, window.store.size]).toEqual([0, 0])
  })

  test('the beat of one office is seen by the other: one crew is not run twice', async () => {
    const m = machine()
    const installed = await copyOn(m)
    const other = await copyOn(m)

    expect(await beat(installed.sys, OFFICE, 'n1', NOON)).toBe('mine')
    expect(await beat(other.sys, OFFICE, 'n2', NOON + 1000)).toBe('other')
  })
})

describe('rows an older Crew left in `$.store`', () => {
  test('they answer while there is no file, and are never written again', async () => {
    const m = machine()
    const { sys, store } = await copyOn(m, { store: { [`seat:${SID}`]: { office: OFFICE, seat: 'manager' } } })

    expect(await sys.storeGet(`seat:${SID}`)).toEqual({ office: OFFICE, seat: 'manager' })
    expect(await sys.storeGet('seat:unknown')).toBeUndefined()

    await sys.storeSet(`seat:${SID}`, { office: '/elsewhere', seat: 'manager' })
    expect(await sys.storeGet(`seat:${SID}`)).toEqual({ office: '/elsewhere', seat: 'manager' })
    expect(store.get(`seat:${SID}`)).toEqual({ office: OFFICE, seat: 'manager' })
    expect(m.calls.filter(call => call.startsWith('store.set'))).toEqual([])
  })

  test('a row set to null is null, whatever the old store says', async () => {
    const { sys } = await copyOn(machine(), { store: { [`seat:${SID}`]: { office: OFFICE, seat: 'manager' } } })

    await sys.storeSet(`seat:${SID}`, null)
    expect(await sys.storeGet(`seat:${SID}`)).toBeNull()
    expect(await lookupSeat(sys, SID)).toBeUndefined()
    expect(await sys.storeKeys()).toEqual([`seat:${SID}`])
  })

  test('a row set to undefined is gone: it reads as nothing and is not listed, though the old store still has it', async () => {
    const { sys } = await copyOn(machine(), { store: { 'crew:shop': { office: OFFICE } } })

    await sys.storeSet('crew:shop', undefined)
    expect(await sys.storeGet('crew:shop')).toBeUndefined()
    expect(await sys.storeKeys()).toEqual([])
  })
})

describe('a row that is dropped (`storeDrop`)', () => {
  test('its file goes, and no file is written for it', async () => {
    const m = machine()
    const { sys } = await copyOn(m)

    await sys.storeSet(`seat:${SID}`, { office: OFFICE, seat: 'manager' })
    expect(await sys.storeDrop(`seat:${SID}`)).toBe(true)
    expect([...m.disk.files.keys()]).toEqual([])
    expect([await sys.storeGet(`seat:${SID}`), await sys.storeKeys()]).toEqual([undefined, []])
    // What was never there is gone too.
    expect(await sys.storeDrop('seat:never')).toBe(true)
  })

  test('a row an older Crew still has in `$.store` does not come back: a file says that it is gone', async () => {
    const m = machine()
    const { sys, store } = await copyOn(m, { store: { 'crew:shop': { office: OFFICE } } })

    expect(await sys.storeDrop('crew:shop')).toBe(true)
    expect([await sys.storeGet('crew:shop'), await sys.storeKeys()]).toEqual([undefined, []])
    expect(store.get('crew:shop')).toEqual({ office: OFFICE })
  })

  test('behind a write that is on its way; and where another process has the file open it is tried again, then said', async () => {
    const m = machine()
    const { sys } = await copyOn(m)
    const written = sys.storeSet('crew:shop', { office: OFFICE })
    const dropped = sys.storeDrop('crew:shop')

    await written
    expect(await dropped).toBe(true)
    expect(await sys.storeGet('crew:shop')).toBeUndefined()

    await sys.storeSet('crew:shop', { office: OFFICE })

    const remove = m.disk.remove

    m.disk.remove = async () => false
    expect(await sys.storeDrop('crew:shop')).toBe(false)
    expect(m.calls.filter(call => call === `remove ${pathOf('crew:shop')}`).length).toBeGreaterThan(2)
    m.disk.remove = remove
    expect(await sys.storeDrop('crew:shop')).toBe(true)
  })
})

describe('a row that is being written', () => {
  test('half a file is read again about 50 ms later, until it is whole; the old row is not taken for it', async () => {
    const m = machine({ [pathOf('crews')]: '{"key":"crews","value":{"shop":"/new"}}\n' })
    const { sys } = await copyOn(m, { store: { crews: { shop: '/old' } } })

    m.disk.failRead(pathOf('crews'), '{"key":"crews","val', 2)
    expect(await sys.storeGet('crews')).toEqual({ shop: '/new' })
    expect(m.calls.filter(call => call.startsWith('sleep'))).toEqual(['sleep 50', 'sleep 50'])
  })

  test('a file that is there and gives nothing for a moment, as while another process puts a new one in its place: read again, and the old row does not answer for it', async () => {
    const m = machine({ [pathOf('crews')]: '{"key":"crews","value":{"shop":"/new"}}\n' })
    const { sys } = await copyOn(m, { store: { crews: { shop: '/old' } } })
    let reads = 0

    m.disk.onRead((_, stored) => (++reads <= 2 ? undefined : stored))
    expect(await sys.storeGet('crews')).toEqual({ shop: '/new' })
    expect(reads).toBe(3)
  })

  test('a file that never becomes a row is an error, not an answer; the lists pass it, and an office writes it anew', async () => {
    const m = machine({ [pathOf('crew:shop')]: '{"key":"crew:sh', [pathOf('crew:bank')]: '{"key":"crew:bank","value":{"office":"/bank"}}\n' })
    const { sys } = await copyOn(m, { store: { 'crew:shop': { office: '/old' } } })

    await expect(sys.storeGet('crew:shop')).rejects.toThrow('cannot be read')
    expect(m.disk.clock.now - NOON).toBeLessThan(1000)
    expect(await sys.storeKeys('crew:')).toContain('crew:bank')
    expect(m.disk.logs.some(line => line.includes(rowFile('crew:shop')))).toBe(true)

    expect(await sys.storeEnsure('crew:shop', { office: OFFICE })).toBe(true)
    expect(await sys.storeGet('crew:shop')).toEqual({ office: OFFICE })
  })
})

describe('the list of crews when its file was left half written', () => {
  const BROKEN = { [pathOf('crews')]: '{"key":"crews","val', [pathOf('crew:bank')]: '{"key":"crew:bank","value":{"office":"/bank"}}\n' }

  test('it is made again from the rows of each crew, by whoever registers one next', async () => {
    const m = machine(BROKEN)
    const { sys } = await copyOn(m)

    await registerCrew(sys, 'shop', OFFICE)
    expect(await sys.storeGet('crews')).toEqual({ bank: '/bank', shop: OFFICE })
  })

  test('and by an office that takes hold of its folder', async () => {
    const m = machine(BROKEN)
    const { sys } = await copyOn(m)

    await registerTeam(sys, OFFICE, newCrew('shop', SID, NOON))
    expect(await sys.storeGet('crews')).toEqual({ bank: '/bank', shop: OFFICE })
  })
})

describe('a write that meets trouble', () => {
  test('a rename that is refused is tried again about 30 ms later', async () => {
    const m = machine()
    const { sys } = await copyOn(m)

    m.refuse.renames = 2
    await sys.storeSet('crews', { shop: OFFICE })
    expect(m.calls.filter(call => call.startsWith('sleep'))).toEqual(['sleep 30', 'sleep 30'])
    expect(m.calls.filter(call => call.startsWith('write'))).toHaveLength(1)
    expect(await sys.storeGet('crews')).toEqual({ shop: OFFICE })
    expect(temps(m)).toEqual([])
  })

  test('refused every time: the file is written in place, and the temporary one is removed', async () => {
    const m = machine({ [pathOf('crews')]: '{"key":"crews","value":{}}\n' })
    const { sys } = await copyOn(m)

    m.refuse.renames = 1000
    await sys.storeSet('crews', { shop: OFFICE })
    expect(m.calls.at(-2)).toBe(`write ${pathOf('crews')}`)
    expect(await sys.storeGet('crews')).toEqual({ shop: OFFICE })
    expect(temps(m)).toEqual([])
  })

  test('a full disk: the caller hears of it, and the row is as it was', async () => {
    const m = machine({ [pathOf('crews')]: '{"key":"crews","value":{"shop":"/old"}}\n' })
    const { sys } = await copyOn(m)

    m.refuse.writes = () => true
    await expect(sys.storeSet('crews', { shop: OFFICE })).rejects.toThrow('ENOSPC')
    m.refuse.writes = () => false
    expect(await sys.storeGet('crews')).toEqual({ shop: '/old' })
    // And the next set of the key is not held up by the one that failed.
    await sys.storeSet('crews', { shop: OFFICE })
    expect(await sys.storeGet('crews')).toEqual({ shop: OFFICE })
  })

  test('two sets of one key stand in the order they were made, also when the first one is slow', async () => {
    const m = machine()
    const { sys } = await copyOn(m)

    m.refuse.renames = 3

    const first = sys.storeSet('crews', { n: 1 })
    const second = sys.storeSet('crews', { n: 2 })

    await Promise.all([first, second])
    expect(await sys.storeGet('crews')).toEqual({ n: 2 })
  })
})

describe('storeEnsure', () => {
  test('writes only what the file does not say already; an old row does not count', async () => {
    const m = machine()
    const { sys } = await copyOn(m, { store: { 'crew:shop': { office: OFFICE } } })

    expect(await sys.storeEnsure('crew:shop', { office: OFFICE })).toBe(true)

    const calls = m.calls.length

    expect(await sys.storeEnsure('crew:shop', { office: OFFICE })).toBe(false)
    expect(m.calls.slice(calls)).toEqual([`read ${pathOf('crew:shop')}`])
    expect(await sys.storeEnsure('crew:shop', { office: '/elsewhere' })).toBe(true)
  })
})

describe('storeKeys', () => {
  test('the keys of the files and of the old store, each once; what lies there beside them is no row', async () => {
    const m = machine({ [`${DIR}/notes.txt`]: 'x', [`${DIR}/${rowFile('crews').replace('.json', ' copy.json')}`]: '{"key":"crews","value":{}}\n' })
    const { sys } = await copyOn(m, { store: { 'crew:old': { office: '/old' }, 'crew:shop': { office: '/before' } } })

    await sys.storeSet('crew:shop', { office: OFFICE })
    await sys.storeSet(`seat:${SID}`, null)
    expect((await sys.storeKeys()).sort()).toEqual(['crew:old', 'crew:shop', `seat:${SID}`])
  })

  test('with a prefix only the files that can hold such a key are read', async () => {
    const m = machine()
    const { sys } = await copyOn(m, { store: { [`seat:${SID}`]: null, 'crew:old': { office: '/old' } } })

    await sys.storeSet('crew:shop', { office: OFFICE })
    await sys.storeSet('crews', { shop: OFFICE })
    for (let n = 0; n < 5; n++) await sys.storeSet(`seat:${n}`, null)

    const calls = m.calls.length

    expect((await sys.storeKeys('crew:')).sort()).toEqual(['crew:old', 'crew:shop'])
    expect(m.calls.slice(calls).filter(call => call.startsWith('read')).map(call => call.includes('/crew'))).toEqual([true, true])
  })

  test('an old store that cannot be read hides no file', async () => {
    const m = machine()
    const { sys } = await copyOn(m, { storeFails: true })

    await sys.storeSet('crew:shop', { office: OFFICE })
    expect(await sys.storeKeys()).toEqual(['crew:shop'])
  })

  test('a temporary file older than a day goes when somebody lists; a younger one and everything else stays', async () => {
    const m = machine()
    const { sys } = await copyOn(m)

    m.disk.clock.now = NOON
    await m.disk.write(`${DIR}/crews-1.json.a.tmp`, 'half')
    await sys.storeSet('crews', {})
    m.disk.clock.now = NOON + 86_400_000
    await m.disk.write(`${DIR}/crews-1.json.b.tmp`, 'half')
    await sys.storeKeys()
    for (let n = 0; n < 50; n++) await Promise.resolve()
    expect(temps(m)).toHaveLength(2)

    m.disk.clock.now += 1
    await sys.storeKeys()
    for (let n = 0; n < 50; n++) await Promise.resolve()
    expect(temps(m)).toEqual([`${DIR}/crews-1.json.b.tmp`])
    expect(await sys.storeGet('crews')).toEqual({})
  })
})

describe('a session whose environment names no home folder', () => {
  test('the rows are the engine’s own, as before: read, written and listed there, and no file is made', async () => {
    // A network folder is no place for them either: the engine reads and writes none.
    for (const home of ['', '\\\\server\\home\\b']) {
      const m = machine()
      const { sys, store } = await copyOn(m, { home, store: { 'crew:shop': { office: OFFICE } } })

      expect(await sys.storeGet('crew:shop')).toEqual({ office: OFFICE })
      await sys.storeSet(`seat:${SID}`, null)
      expect(await sys.storeEnsure('crew:shop', { office: OFFICE })).toBe(false)
      expect(await sys.storeEnsure('crews', { shop: OFFICE })).toBe(true)
      expect([...store.keys()].sort()).toEqual(['crew:shop', 'crews', `seat:${SID}`])
      expect(await sys.storeKeys('crew:')).toEqual(['crew:shop'])
      expect((await sys.storeKeys()).sort()).toEqual(['crew:shop', 'crews', `seat:${SID}`])
      expect(m.disk.files.size).toBe(0)
      expect(m.calls.filter(call => !call.startsWith('store.'))).toEqual([])
    }
  })
})
