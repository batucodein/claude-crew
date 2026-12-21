// `.crew/sync.json` (src/core/sync.ts, and its reading and writing in src/io/refs.ts): the file's shape for the
// fetch and the numbers, read as a stranger's text, written whole and only when it changed.

import { describe, expect, test } from 'claude-code/testing'

import { emptySync, parseSync, syncBase, syncText } from '../src/core/sync'
import type { SyncFile } from '../src/core/sync'
import { readSync, syncPath, writeSync } from '../src/io/refs'
import { fakeSys } from './helpers/fakesys'

const OFFICE = '/Users/b/crew/shop'
const FILE = `${OFFICE}/.crew/sync.json`
const WORK = 'refs/heads/crew/payments/W-3'
const OURS = '607153fafb27a7c52ecf2ace9e23b3b48d7b3cfa'
const THEIRS = '70f2a153d47463277c708e11d1c43e0462ca19e6'
const AT = Date.UTC(2026, 11, 4, 9, 50)

/** A file with everything in it that this step writes. */
function full(): SyncFile {
  return {
    v: 1,
    fetch: false,
    bases: [
      { source: '/code/legacy', base: 'follower', follows: { kind: 'local', upstream: 'refs/heads/main', short: 'main' } },
      { source: '/code/orders', base: 'hotfix/login', follows: { kind: 'none' } },
      { source: '/code/search', base: 'gone', follows: { kind: 'missing' } },
      { source: 'C:\\code\\payments', base: 'main', follows: { kind: 'remote', upstream: 'refs/remotes/origin/main', remote: 'origin', remoteRef: 'refs/heads/main', short: 'origin/main' }, fetchedAt: AT, last: { end: 'ok', at: AT } },
      { source: 'C:\\code\\payments', base: 'release/2.5', follows: { kind: 'remote', upstream: 'refs/remotes/origin/release/2.5', remote: 'origin', remoteRef: 'refs/heads/release/2.5', short: 'origin/release/2.5' }, last: { end: 'gone', at: AT, line: 'C:\\code\\payments: release/2.5 is gone on origin' } },
    ],
    seats: {
      payments: { target: { ref: 'refs/remotes/origin/main', short: 'origin/main', local: false, commit: THEIRS }, commit: OURS, behind: 3, from: { folder: { from: 'file', ref: WORK, text: OURS }, target: { from: 'packed', ref: 'refs/remotes/origin/main', size: 556, mtimeMs: AT } }, shallow: true },
      orders: { target: { ref: 'refs/heads/hotfix/login', short: 'hotfix/login', local: true, commit: THEIRS }, commit: THEIRS, behind: 0, from: { folder: { from: 'head', text: THEIRS }, target: { from: 'tables', text: 'a.ref\n\nb.ref\n' } } },
    },
  }
}

describe('the file\u2019s text', () => {
  test('everything this step writes comes back as it was written', () => {
    expect(parseSync(syncText(full()))).toEqual(full())
    expect(parseSync(syncText(emptySync()))).toEqual(emptySync())
  })

  test('one line of JSON and a line feed, the same text for the same content whatever order it was put together in', () => {
    const file = full()
    const other: SyncFile = { ...file, bases: [...file.bases].reverse(), seats: { orders: file.seats.orders ?? {}, payments: file.seats.payments ?? {} } }

    expect(syncText(file).endsWith('}\n')).toBe(true)
    expect(syncText(file).split('\n').length).toBe(2)
    expect(syncText(other)).toBe(syncText(file))
    expect(syncText(emptySync())).toBe('{"v":1,"fetch":true,"bases":[],"seats":{}}\n')
  })

  test('the switch: fetching is on unless the file says false', () => {
    expect(parseSync('{}')?.fetch).toBe(true)
    expect(parseSync('{"fetch":true}')?.fetch).toBe(true)
    expect(parseSync('{"fetch":"no"}')?.fetch).toBe(true)
    expect(parseSync('{"fetch":false}')?.fetch).toBe(false)
  })

  test('a text that is no JSON object is no file at all: the caller knows nothing, the switch included', () => {
    for (const text of [undefined, '', '{"fetch":fal', '[]', '"x"', 'null', '7']) expect(parseSync(text)).toBeUndefined()
  })

  test('a base is taken only with an absolute folder and a name; what it follows, the time and the last end only in their shapes', () => {
    const file = parseSync(
      JSON.stringify({
        bases: [
          { source: 'payments', base: 'main' },
          { source: '/code/a', base: '' },
          { source: '/code/a', base: 'a\nb' },
          'junk',
          { source: '/code/b', base: 'main', follows: { kind: 'remote', upstream: 'refs/heads/main', remote: 'origin', remoteRef: 'refs/heads/main', short: 'origin/main' }, fetchedAt: -5, last: { end: 'exploded', at: AT } },
          { source: '/code/c', base: 'main', follows: { kind: 'remote', upstream: 'refs/remotes/o/main', remote: '--upload-pack=x', remoteRef: 'refs/heads/main', short: 'o/main' }, fetchedAt: '09:50', last: { end: 'failed', at: AT, line: 'x'.repeat(900) } },
          { source: '/code/d', base: 'main', follows: { kind: 'remote', upstream: 'refs/remotes/origin/main', remote: 'origin', remoteRef: 'refs/heads/main', short: 'origin/main' }, fetchedAt: AT, last: { end: 'failed', at: AT, line: '/code/d: fetch failed: fatal: x' } },
          { source: '/code/d', base: 'main', fetchedAt: 1 },
        ],
      }),
    )

    expect(file?.bases).toEqual([
      { source: '/code/b', base: 'main' },
      { source: '/code/c', base: 'main', last: { end: 'failed', at: AT } },
      { source: '/code/d', base: 'main', follows: { kind: 'remote', upstream: 'refs/remotes/origin/main', remote: 'origin', remoteRef: 'refs/heads/main', short: 'origin/main' }, fetchedAt: AT, last: { end: 'failed', at: AT, line: '/code/d: fetch failed: fatal: x' } },
    ])
    expect(syncBase(file ?? emptySync(), '/code/d', 'main')?.fetchedAt).toBe(AT)
    expect(syncBase(file ?? emptySync(), '/code/d', 'release')).toBeUndefined()
  })

  test('a seat\u2019s number is taken only together with both commits and what each was read from', () => {
    const good = full().seats.payments
    const seats = parseSync(
      JSON.stringify({
        seats: {
          whole: good,
          noSource: { ...good, from: undefined },
          badSource: { ...good, from: { folder: { from: 'file', ref: '../../x', text: OURS }, target: good?.from?.target } },
          noCommit: { ...good, commit: OURS.slice(0, 7) },
          noTarget: { ...good, target: { ref: 'refs/remotes/origin/main', short: 'origin/main', local: false, commit: 'main' } },
          negative: { ...good, behind: -1 },
          fraction: { ...good, behind: 1.5 },
          text: { ...good, behind: '3' },
          dressed: { ...good, target: { ...good?.target, short: 'origin/\u001b[31mmain' } },
          junk: 7,
        },
      }),
    )?.seats

    expect(seats?.whole).toEqual(good)
    expect(Object.keys(seats ?? {}).filter(name => seats?.[name]?.behind !== undefined)).toEqual(['whole'])
    expect(seats?.dressed?.target).toBeUndefined()
    expect(seats?.junk).toBeUndefined()
    expect(seats?.negative?.commit).toBe(OURS)
  })

  test('what a later build keeps beside these fields is carried through a read and a write, unread', () => {
    const later = { v: 1, fetch: true, bases: [], seats: { payments: { ...full().seats.payments, seen: OURS, synced: { commit: THEIRS, target: 'origin/main' } } }, sync: { payments: THEIRS } }
    const read = parseSync(JSON.stringify(later))

    expect(read?.seats.payments?.rest).toEqual({ seen: OURS, synced: { commit: THEIRS, target: 'origin/main' } })
    expect(read?.rest).toEqual({ sync: { payments: THEIRS } })
    expect(JSON.parse(syncText(read ?? emptySync()))).toEqual(JSON.parse(JSON.stringify(later)))
    // A field this build knows is never taken from what was carried.
    expect(JSON.parse(syncText({ ...emptySync(), rest: { fetch: false, v: 9, extra: 1 } }))).toEqual({ v: 1, fetch: true, bases: [], seats: {}, extra: 1 })
  })

  test('the carrying is bounded: a field that is too large and fields beyond the sixteenth are left out', () => {
    const many = Object.fromEntries(Array.from({ length: 40 }, (_, n) => [`f${n}`, n]))
    const read = parseSync(JSON.stringify({ ...many, big: 'x'.repeat(5000), seats: { payments: { big: 'x'.repeat(5000), small: 1 } } }))

    expect(Object.keys(read?.rest ?? {}).length).toBe(16)
    expect(read?.rest?.big).toBeUndefined()
    expect(read?.seats.payments?.rest).toEqual({ small: 1 })
  })

  test('at most 200 bases and 200 seats are read', () => {
    const read = parseSync(JSON.stringify({ bases: Array.from({ length: 300 }, (_, n) => ({ source: `/code/r${n}`, base: 'main' })), seats: Object.fromEntries(Array.from({ length: 300 }, (_, n) => [`s${n}`, {}])) }))

    expect(read?.bases.length).toBe(200)
    expect(Object.keys(read?.seats ?? {}).length).toBe(200)
  })
})

describe('the file on the disk', () => {
  test('it lies in the office\u2019s `.crew` folder, on Windows too', () => {
    expect(syncPath(OFFICE)).toBe(FILE)
    expect(syncPath('C:\\Users\\b\\crew\\shop')).toBe('C:\\Users\\b\\crew\\shop\\.crew\\sync.json')
  })

  test('no file: fetching is on and nothing is known', async () => {
    expect(await readSync(fakeSys(), OFFICE)).toEqual({ state: 'none', file: emptySync() })
  })

  test('written whole, and read back as it was written', async () => {
    const sys = fakeSys()

    expect(await writeSync(sys, OFFICE, full())).toBe(true)
    expect(sys.files.get(FILE)).toBe(syncText(full()))
    expect(await readSync(sys, OFFICE)).toEqual({ state: 'read', file: full() })
  })

  test('written only when its text would change: a second write of the same content writes nothing', async () => {
    const sys = fakeSys()
    const writes: string[] = []
    const write = sys.write

    sys.write = (path, text) => {
      writes.push(path)

      return write(path, text)
    }

    expect(await writeSync(sys, OFFICE, full())).toBe(true)
    expect(await writeSync(sys, OFFICE, full())).toBe(false)
    expect(await writeSync(sys, OFFICE, { ...full(), bases: [...full().bases].reverse() })).toBe(false)
    expect(await writeSync(sys, OFFICE, { ...full(), fetch: true })).toBe(true)
    expect(writes).toEqual([FILE, FILE])
  })

  test('a file somebody else changed in between is written over with the office\u2019s content', async () => {
    const sys = fakeSys()

    await writeSync(sys, OFFICE, full())
    sys.files.set(FILE, '{"fetch":true}\n')

    expect(await writeSync(sys, OFFICE, full())).toBe(true)
    expect(sys.files.get(FILE)).toBe(syncText(full()))
  })

  test('a file that is there and is no JSON object is broken, not absent: one read for a session that looks, four reads 50 ms apart where the office starts', async () => {
    const sys = fakeSys({ files: { [FILE]: '{"fetch":fal' } })
    const reads: string[] = []
    const started = sys.clock.now

    sys.onRead((path, stored) => {
      reads.push(path)

      return stored
    })

    expect(await readSync(sys, OFFICE)).toEqual({ state: 'broken', file: emptySync() })
    expect(reads.length).toBe(1)
    expect(await readSync(sys, OFFICE, true)).toEqual({ state: 'broken', file: emptySync() })
    expect(reads.length).toBe(5)
    expect(sys.clock.now).toBe(started + 150)
  })

  test('a file caught half-written is read again where the office starts, and is then whole', async () => {
    const sys = fakeSys({ files: { [FILE]: syncText(full()) } })

    sys.failRead(FILE, '{"fetch":fal', 2)

    expect(await readSync(sys, OFFICE, true)).toEqual({ state: 'read', file: full() })
  })

  test('reading never rejects and starts no process', async () => {
    const sys = fakeSys({ files: { [FILE]: syncText(full()) } })

    sys.read = () => Promise.reject(new Error('EIO'))
    sys.real = () => Promise.reject(new Error('EIO'))

    expect((await readSync(sys, OFFICE)).state).toBe('none')
    expect(sys.execs).toEqual([])
  })
})
