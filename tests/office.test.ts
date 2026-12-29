import { describe, expect, test } from 'claude-code/testing'

import { normalizeCard, renderCard } from '../src/core/cards'
import { addMember, newCrew } from '../src/core/config'
import { fold, newLedger } from '../src/core/ledger'
import { parseJson } from '../src/core/text'
import type { Card, CrewFile, Envelope, HostFile, Ledger, OpenItem, Ready, SpendLine, Sys } from '../src/core/types'
import {
  appendOutbox,
  appendSpend,
  beat,
  unbeat,
  forgetSeat,
  loadCards,
  loadCrew,
  loadHost,
  loadLedger,
  lookupCrew,
  lookupSeat,
  newHost,
  newLoad,
  officePaths,
  readAttachment,
  readJson,
  readOutbox,
  readSpend,
  registerCrew,
  registerSeat,
  replaced,
  saveCard,
  saveCrew,
  saveHost,
  scanOutbox,
} from '../src/io/office'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'

const OFFICE = '/Users/b/crew/shop'
const WIN_OFFICE = 'C:\\Users\\b\\crew\\shop'
const SID = '11111111-1111-4111-8111-111111111111'
const NOON = Date.UTC(2026, 10, 10, 12, 0, 0)
const DAY = '2026-11-10'

const CREW = '/Users/b/crew/shop/crew.json'
const CREW_BAK = '/Users/b/crew/shop/crew.bak.json'
const HOST = '/Users/b/crew/shop/.crew/host.json'
const HOST_BAK = '/Users/b/crew/shop/.crew/host.bak.json'
const LEDGER = '/Users/b/crew/shop/.crew/ledger.json'

function crewOf(office: string): CrewFile {
  const made = addMember(newCrew('shop', 'mmmmmmmm-0000-4000-8000-000000000000', NOON), {
    name: 'orders',
    kind: 'service',
    root: office.startsWith('C:') ? 'C:\\code\\orders' : '/code/orders',
    office,
    protect: [],
    sessionId: SID,
    now: NOON,
  })

  if ('error' in made) throw new Error(made.error)

  return made.crew
}

function cardOf(name: string, purpose: string): Card {
  const made = normalizeCard({ purpose, stack: 'Go, Postgres', owns: ['orders table'], ask_me: ['order states'] }, { name, kind: 'service' }, NOON)

  if ('error' in made) throw new Error(made.error)

  return made.card
}

function ask(text: string, to = 'payments'): Ready {
  return { from: 'orders', to, kind: 'ask', text }
}

/** The counter an id ends in: `or12` → 12. */
function nOf(id: string): number {
  return Number(/\d+$/.exec(id)?.[0] ?? 0)
}

/** An envelope as a reader of the `orders` outbox hands it on. */
function env(id: string, text = 'hello', extra: Partial<Envelope> = {}): Envelope {
  return { id, n: nOf(id), ts: NOON, from: 'orders', to: 'payments', kind: 'tell', text, ...extra }
}

/** One outbox line as `orders` writes it; `extra` may overwrite or add any field, typed or not. */
function line(id: string, text = 'hello', extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ id, n: nOf(id), ts: NOON, from: 'orders', to: 'payments', kind: 'tell', text, ...extra }) + '\n'
}

/** Counts the reads of one path and shows `broken` for the first `times` of them. */
function breakReads(sys: FakeSys, path: string, times: number, broken = '{"v":1,"prod'): { count: () => number } {
  let reads = 0

  sys.onRead((asked, stored) => {
    if (asked !== path) return stored

    reads++

    return reads <= times ? broken : stored
  })

  return { count: () => reads }
}

/** A `Sys` that notes every write, in order, and passes it on. */
function watchWrites(sys: FakeSys): { sys: Sys; order: string[] } {
  const order: string[] = []

  return {
    order,
    sys: {
      ...sys,
      write: async (path, text) => {
        order.push(path)
        await sys.write(path, text)
      },
    },
  }
}

// ---------------------------------------------------------------------------------------------------------------

describe('officePaths (PROTOCOL 2 Files)', () => {
  test('every file of PROTOCOL 2', () => {
    const paths = officePaths(OFFICE)

    expect(paths.crew).toBe('/Users/b/crew/shop/crew.json')
    expect(paths.crewBak).toBe('/Users/b/crew/shop/crew.bak.json')
    expect(paths.architecture).toBe('/Users/b/crew/shop/ARCHITECTURE.md')
    expect(paths.hostFile).toBe('/Users/b/crew/shop/.crew/host.json')
    expect(paths.hostBak).toBe('/Users/b/crew/shop/.crew/host.bak.json')
    expect(paths.ledger).toBe('/Users/b/crew/shop/.crew/ledger.json')
    expect(paths.card('orders')).toBe('/Users/b/crew/shop/cards/orders.json')
    expect(paths.cardMd('orders')).toBe('/Users/b/crew/shop/cards/orders.md')
    expect(paths.workDir('W-3')).toBe('/Users/b/crew/shop/work/W-3')
    expect(paths.desk('backlog')).toBe('/Users/b/crew/shop/desks/backlog')
    expect(paths.member('orders')).toBe('/Users/b/crew/shop/members/orders')
    expect(paths.outboxDir('manager')).toBe('/Users/b/crew/shop/.crew/outbox/manager')
    expect(paths.outboxFile('orders', DAY)).toBe('/Users/b/crew/shop/.crew/outbox/orders/2026-11-10.jsonl')
    expect(paths.seq('orders')).toBe('/Users/b/crew/shop/.crew/outbox/orders/seq.json')
    expect(paths.spendDir).toBe('/Users/b/crew/shop/.crew/spend')
    expect(paths.spendFile('2026-11', 1)).toBe('/Users/b/crew/shop/.crew/spend/2026-11.jsonl')
  })

  test('the spend log: one file a month, continued in <month>.2.jsonl, <month>.3.jsonl', () => {
    const paths = officePaths(OFFICE)

    expect(paths.spendFile('2026-11', 2)).toBe('/Users/b/crew/shop/.crew/spend/2026-11.2.jsonl')
    expect(paths.spendFile('2026-11', 13)).toBe('/Users/b/crew/shop/.crew/spend/2026-11.13.jsonl')
    expect(paths.spendFile('2026-11', 0)).toBe('/Users/b/crew/shop/.crew/spend/2026-11.jsonl')
    expect(officePaths(WIN_OFFICE).spendFile('2026-11', 2)).toBe('C:\\Users\\b\\crew\\shop\\.crew\\spend\\2026-11.2.jsonl')
    // A month is a name like any other: it never leaves the folder.
    expect(paths.spendFile('../../crew', 1)).toBe('/Users/b/crew/shop/.crew/spend/crew.jsonl')
  })

  test('an order and a report are one file per envelope: <seat>-<id>.md', () => {
    const paths = officePaths(OFFICE)

    expect(paths.order('W-3', 'orders', 'm4')).toBe('/Users/b/crew/shop/work/W-3/orders/orders-m4.md')
    expect(paths.order('W-3', 'orders', 'm7')).toBe('/Users/b/crew/shop/work/W-3/orders/orders-m7.md')
    expect(paths.report('W-3', 'orders', 'or12')).toBe('/Users/b/crew/shop/work/W-3/reports/orders-or12.md')
    expect(paths.report('onboard', 'orders', 'or1')).toBe('/Users/b/crew/shop/work/onboard/reports/orders-or1.md')
    // The office's own order to a new member, and an auto report it wrote in a member's name.
    expect(paths.order('onboard', 'payments', 'o3')).toBe('/Users/b/crew/shop/work/onboard/orders/payments-o3.md')
    expect(paths.report('W-3', 'orders', 'o9')).toBe('/Users/b/crew/shop/work/W-3/reports/orders-o9.md')
  })

  test('a Windows office keeps its separator', () => {
    const paths = officePaths(WIN_OFFICE + '\\')

    expect(paths.crew).toBe('C:\\Users\\b\\crew\\shop\\crew.json')
    expect(paths.crewBak).toBe('C:\\Users\\b\\crew\\shop\\crew.bak.json')
    expect(paths.hostFile).toBe('C:\\Users\\b\\crew\\shop\\.crew\\host.json')
    expect(paths.hostBak).toBe('C:\\Users\\b\\crew\\shop\\.crew\\host.bak.json')
    expect(paths.report('W-12', 'orders', 'or3')).toBe('C:\\Users\\b\\crew\\shop\\work\\W-12\\reports\\orders-or3.md')
    expect(paths.outboxFile('orders', DAY)).toBe('C:\\Users\\b\\crew\\shop\\.crew\\outbox\\orders\\2026-11-10.jsonl')
    expect(officePaths('C:/crew/shop').seq('orders')).toBe('C:/crew/shop/.crew/outbox/orders/seq.json')
  })

  test('a name never leaves its folder', () => {
    const paths = officePaths(OFFICE)

    expect(paths.card('../../etc/passwd')).toBe('/Users/b/crew/shop/cards/etc-passwd.json')
    expect(paths.workDir('..')).toBe('/Users/b/crew/shop/work/x')
    expect(paths.workDir('')).toBe('/Users/b/crew/shop/work/x')
    expect(paths.order('W-3/../../..', 'orders', 'm4')).toBe('/Users/b/crew/shop/work/w-3/orders/orders-m4.md')
    expect(paths.report('W-3', '..\\..\\x', 'or1')).toBe('/Users/b/crew/shop/work/W-3/reports/x-or1.md')
    expect(paths.order('W-3', 'orders', '../../../crew')).toBe('/Users/b/crew/shop/work/W-3/orders/orders-crew.md')
    expect(paths.report('W-3', 'orders', '')).toBe('/Users/b/crew/shop/work/W-3/reports/orders-x.md')
    expect(paths.desk('/abs')).toBe('/Users/b/crew/shop/desks/abs')
    expect(paths.member('../../etc')).toBe('/Users/b/crew/shop/members/etc')
    expect(officePaths(WIN_OFFICE).member('orders')).toBe('C:\\Users\\b\\crew\\shop\\members\\orders')
    expect(paths.outboxFile('orders', '../seq')).toBe('/Users/b/crew/shop/.crew/outbox/orders/seq.jsonl')
    expect(paths.outboxDir('.hidden')).toBe('/Users/b/crew/shop/.crew/outbox/hidden')
  })
})

// ---------------------------------------------------------------------------------------------------------------

describe('readJson (PROTOCOL 2 reader rule: retry up to 3 times 50 ms apart)', () => {
  test('a good file, with a byte-order mark and Windows line ends', async () => {
    const sys = fakeSys({ files: { '/o/a.json': '\uFEFF{\r\n"a": [1, 2]\r\n}\r\n' } })

    expect(await readJson<{ a: number[] }>(sys, '/o/a.json')).toEqual({ a: [1, 2] })
    expect(sys.clock.now).toBe(NOON)
  })

  test('a missing file is undefined at once: one read, no wait', async () => {
    const sys = fakeSys()
    const reads = breakReads(sys, '/o/missing.json', 0)

    expect(await readJson(sys, '/o/missing.json')).toBeUndefined()
    expect(reads.count()).toBe(1)
    expect(sys.clock.now).toBe(NOON)
  })

  test('broken twice, then good: the third read wins, after two waits of 50 ms', async () => {
    const sys = fakeSys({ files: { '/o/crew.json': '{"v":1,"product":"shop"}' } })
    const reads = breakReads(sys, '/o/crew.json', 2)

    expect(await readJson(sys, '/o/crew.json')).toEqual({ v: 1, product: 'shop' })
    expect(reads.count()).toBe(3)
    expect(sys.clock.now).toBe(NOON + 100)
  })

  test('a file caught half-written (failRead) is read again', async () => {
    const sys = fakeSys({ files: { '/o/crew.json': '{"v":1,"product":"shop"}' } })

    sys.failRead('/o/crew.json', '{"v":1,"prod', 3)

    expect(await readJson(sys, '/o/crew.json')).toEqual({ v: 1, product: 'shop' })
    expect(sys.clock.now).toBe(NOON + 150)
  })

  test('an empty file is a write in progress too', async () => {
    const sys = fakeSys({ files: { '/o/crew.json': '{"v":1}' } })
    const reads = breakReads(sys, '/o/crew.json', 3, '')

    expect(await readJson(sys, '/o/crew.json')).toEqual({ v: 1 })
    expect(reads.count()).toBe(4)
  })

  test('still broken after three retries: undefined, four reads in all, 150 ms waited', async () => {
    const sys = fakeSys({ files: { '/o/crew.json': '{"v":1' } })
    const reads = breakReads(sys, '/o/crew.json', 0)

    expect(await readJson(sys, '/o/crew.json')).toBeUndefined()
    expect(reads.count()).toBe(4)
    expect(sys.clock.now).toBe(NOON + 150)
  })

  test('the wait is sys.sleep, never a timer of its own', async () => {
    const sys = fakeSys({ files: { '/o/crew.json': 'not json' } })
    const waits: number[] = []
    const watching: Sys = {
      ...sys,
      // Nothing here ever lets time pass: a wait on any other timer would show in the wall clock below.
      sleep: async ms => {
        waits.push(ms)
      },
    }
    const started = Date.now()

    expect(await readJson(watching, '/o/crew.json')).toBeUndefined()
    expect(waits).toEqual([50, 50, 50])
    expect(Date.now() - started < 100).toBe(true)
  })

  test('a file that goes away between two reads is missing', async () => {
    const sys = fakeSys({ files: { '/o/crew.json': '{"v":1}' } })
    let reads = 0

    sys.onRead(() => (++reads === 1 ? '{' : undefined))

    expect(await readJson(sys, '/o/crew.json')).toBeUndefined()
    expect(reads).toBe(2)
  })

  test('values that are not objects come back as they are', async () => {
    const sys = fakeSys({ files: { '/o/n.json': '7\n', '/o/l.json': '[1]', '/o/z.json': 'null' } })

    expect(await readJson<number>(sys, '/o/n.json')).toBe(7)
    expect(await readJson<number[]>(sys, '/o/l.json')).toEqual([1])
    expect(await readJson(sys, '/o/z.json')).toBeNull()
  })
})

// ---------------------------------------------------------------------------------------------------------------

describe('crew.json (PROTOCOL 2: written twice, the file then its .bak)', () => {
  test('saveCrew writes crew.json, then crew.bak.json, with the same text', async () => {
    const fake = fakeSys()
    const { sys, order } = watchWrites(fake)
    const crew = crewOf(OFFICE)

    await saveCrew(sys, OFFICE, crew)

    expect(order).toEqual([CREW, CREW_BAK])

    const text = fake.files.get(CREW) ?? ''

    // Written for a human to read: one field per line, a newline at the end.
    expect(text.startsWith('{\n  "v": 1,\n')).toBe(true)
    expect(text.endsWith('}\n')).toBe(true)
    expect(fake.files.get(CREW_BAK)).toBe(text)
    const shut = { push: false, mcp: false, userSettings: false }

    expect(parseJson(text)).toEqual({ ...crew, defaults: { service: { ...crew.defaults.service, ...shut }, custom: { ...crew.defaults.custom, ...shut } } })
  })

  test('a writer that dies after the first write leaves the old .bak whole', async () => {
    const fake = fakeSys()
    const crew = crewOf(OFFICE)

    await saveCrew(fake, OFFICE, crew)

    const dying: Sys = {
      ...fake,
      write: async (path, text) => {
        if (path === CREW_BAK) throw new Error('killed')

        // The first write got half-way.
        await fake.write(path, text.slice(0, 40))
      },
    }

    await expect(saveCrew(dying, OFFICE, { ...crew, serviceDoc: 'docs/NEW.md' })).rejects.toThrow('killed')

    // One generation is lost, the crew is not. Whoever reads it is told which file could not be used.
    expect(await loadCrew(fake, OFFICE)).toEqual({ state: 'ok', crew, spare: CREW })
  })

  test('round trip: state ok', async () => {
    const sys = fakeSys()
    const crew = crewOf(OFFICE)

    await saveCrew(sys, OFFICE, crew)

    expect(await loadCrew(sys, OFFICE)).toEqual({ state: 'ok', crew })
    expect(sys.logs).toEqual([])
  })

  test('the boss’s own prices (`prices`, typed into crew.json by hand) survive a read and a save of the file', async () => {
    const sys = fakeSys()
    const prices = { 'claude-sonnet-5': { input: 3, cacheWrite: 6, cacheRead: 0.3, output: 15 } }

    // As he typed it: the file the office wrote, with one more field.
    await saveCrew(sys, OFFICE, crewOf(OFFICE))
    sys.files.set(CREW, JSON.stringify({ ...(JSON.parse(sys.files.get(CREW) ?? '{}') as Record<string, unknown>), prices }))

    const read = await loadCrew(sys, OFFICE)

    if (read.state !== 'ok') throw new Error('crew.json was not read')

    expect(read.crew.prices).toEqual(prices)

    // The office changes something else and writes the file back: his prices are still in it, and in its second copy.
    await saveCrew(sys, OFFICE, { ...read.crew, nextWork: 7 })

    expect((JSON.parse(sys.files.get(CREW) ?? '{}') as { prices?: unknown }).prices).toEqual(prices)
    expect(sys.files.get(CREW_BAK)).toBe(sys.files.get(CREW))
    expect(await loadCrew(sys, OFFICE)).toEqual({ state: 'ok', crew: { ...read.crew, nextWork: 7 } })
  })

  test('round trip on a Windows office, read under another spelling', async () => {
    const sys = fakeSys()
    const crew = crewOf(WIN_OFFICE)

    await saveCrew(sys, WIN_OFFICE, crew)

    expect([...sys.files.keys()]).toEqual(['C:\\Users\\b\\crew\\shop\\crew.json', 'C:\\Users\\b\\crew\\shop\\crew.bak.json'])
    expect(await loadCrew(sys, 'c:/users/b/crew/shop/')).toEqual({ state: 'ok', crew })
  })

  test('state none: neither file exists', async () => {
    const sys = fakeSys({ files: { '/Users/b/crew/shop/ARCHITECTURE.md': 'x', '/Users/b/crew/other/crew.json': '{"v":1,"product":"other"}' } })

    expect(await loadCrew(sys, OFFICE)).toEqual({ state: 'none' })
    expect(await loadCrew(fakeSys(), OFFICE)).toEqual({ state: 'none' })
    expect(sys.logs).toEqual([])
    // Nothing was waited for: no file, no write in progress.
    expect(sys.clock.now).toBe(NOON)
  })

  test('a reader that cannot parse crew.json uses crew.bak.json', async () => {
    const sys = fakeSys()
    const crew = crewOf(OFFICE)

    await saveCrew(sys, OFFICE, crew)
    // A hand edit gone wrong, or a writer that died half-way.
    sys.files.set(CREW, '{"v":1,"product":"shop",,}')

    expect(await loadCrew(sys, OFFICE)).toEqual({ state: 'ok', crew, spare: CREW })
    expect(sys.logs).toEqual(['/Users/b/crew/shop/crew.json is not usable; read /Users/b/crew/shop/crew.bak.json'])

    // Each caller gets a value of its own.
    const first = await loadCrew(sys, OFFICE)

    if (first.state === 'ok') first.crew.members.pop()

    expect(await loadCrew(sys, OFFICE)).toEqual({ state: 'ok', crew, spare: CREW })
  })

  test('crew.json is given its three retries before the .bak is asked', async () => {
    const sys = fakeSys()
    const crew = crewOf(OFFICE)

    await saveCrew(sys, OFFICE, { ...crew, serviceDoc: 'docs/OLD.md' })
    sys.files.set(CREW, JSON.stringify(crew))

    const asked: string[] = []
    let reads = 0

    sys.onRead((path, stored) => {
      asked.push(path)

      return path === CREW && ++reads <= 3 ? '{"v":1,"prod' : stored
    })

    // Caught mid-write three times, whole on the fourth read: the newer file wins and the .bak is never opened.
    expect(await loadCrew(sys, OFFICE)).toEqual({ state: 'ok', crew })
    // (The positions are a file of their own, read behind it.)
    expect(asked.filter(path => !path.startsWith('/Users/b/crew/shop/.crew/modules.'))).toEqual([CREW, CREW, CREW, CREW])
    expect(sys.clock.now).toBe(NOON + 150)
  })

  test('crew.json gone, crew.bak.json there: the .bak is the crew (defaults apply only when neither exists)', async () => {
    const sys = fakeSys()
    const crew = crewOf(OFFICE)

    await saveCrew(sys, OFFICE, crew)
    sys.files.delete(CREW)

    expect(await loadCrew(sys, OFFICE)).toEqual({ state: 'ok', crew })
    expect(sys.logs).toEqual(['/Users/b/crew/shop/crew.json is missing; read /Users/b/crew/shop/crew.bak.json'])
  })

  test('a crew.json that parses but is no crew counts as unparsable', async () => {
    const sys = fakeSys()
    const crew = crewOf(OFFICE)

    await saveCrew(sys, OFFICE, crew)

    for (const text of ['{"v":2,"product":"shop"}', '[]', '7', 'null', '{"v":1}']) {
      sys.files.set(CREW, text)
      expect(await loadCrew(sys, OFFICE)).toEqual({ state: 'ok', crew, spare: CREW })
    }
  })

  test('state broken: one exists and neither parses — the office holds, the file is named', async () => {
    // Only crew.json, broken.
    const alone = fakeSys({ files: { [CREW]: '{"v":1,"product"' } })

    expect(await loadCrew(alone, OFFICE)).toEqual({ state: 'broken', path: CREW })

    // Both there, both broken: the file itself is named.
    const both = fakeSys({ files: { [CREW]: '{"v":1,"product"', [CREW_BAK]: '' } })

    expect(await loadCrew(both, OFFICE)).toEqual({ state: 'broken', path: CREW })
    // Each was read four times, 50 ms apart.
    expect(both.clock.now).toBe(NOON + 300)

    // Only the .bak is left, and it is broken: it is the one to name.
    const bak = fakeSys({ files: { [CREW_BAK]: '{"v":1,' } })

    expect(await loadCrew(bak, OFFICE)).toEqual({ state: 'broken', path: CREW_BAK })

    // Another version's files are not ours to replace with defaults.
    const other = fakeSys({ files: { [CREW]: '{"v":2,"product":"shop"}', [CREW_BAK]: '{"v":2,"product":"shop"}' } })

    expect(await loadCrew(other, OFFICE)).toEqual({ state: 'broken', path: CREW })
  })

  test('broken is not remembered around: a good file counts again, a removed crew is none', async () => {
    const sys = fakeSys({ files: { [CREW]: '{' } })
    const crew = crewOf(OFFICE)

    expect((await loadCrew(sys, OFFICE)).state).toBe('broken')

    await saveCrew(sys, OFFICE, crew)
    expect(await loadCrew(sys, OFFICE)).toEqual({ state: 'ok', crew })

    sys.files.delete(CREW)
    sys.files.delete(CREW_BAK)
    expect(await loadCrew(sys, OFFICE)).toEqual({ state: 'none' })

    // No value read earlier stands in for a file: there is the file, its .bak, or nothing.
    sys.files.set(CREW, '{')
    expect(await loadCrew(sys, OFFICE)).toEqual({ state: 'broken', path: CREW })
  })

  test('a file that is there and cannot be read is broken, never "no crew yet"', async () => {
    const sys = fakeSys()

    await saveCrew(sys, OFFICE, crewOf(OFFICE))
    sys.onRead(() => undefined)

    expect(await loadCrew(sys, OFFICE)).toEqual({ state: 'broken', path: CREW })

    // Only the .bak can be read: it is used.
    sys.onRead((path, stored) => (path === CREW ? undefined : stored))

    expect((await loadCrew(sys, OFFICE)).state).toBe('ok')
    expect(sys.logs).toEqual(['/Users/b/crew/shop/crew.json is not usable; read /Users/b/crew/shop/crew.bak.json'])
  })

  test('a folder where the file should be is broken too', async () => {
    const sys = fakeSys({ files: { '/Users/b/crew/shop/crew.json/oops.txt': 'x' } })

    expect(await loadCrew(sys, OFFICE)).toEqual({ state: 'broken', path: CREW })
  })

  test('a file that fills in defaults goes through normalizeCrew', async () => {
    const sys = fakeSys({ files: { [CREW]: '{"v":1,"product":"shop"}' } })
    const got = await loadCrew(sys, OFFICE)

    expect(got.state).toBe('ok')

    if (got.state !== 'ok') return

    expect(got.crew.product).toBe('shop')
    expect(got.crew.members).toEqual([])
    expect(got.crew.retired).toEqual([])
    expect(got.crew.policy.maxChars).toBe(1500)
    expect(got.crew.policy.orderBudget).toBe(4)
    expect(got.crew.policy.askPatienceMs).toBe(900_000)
  })

  test('the crew is read against the office it lies in: a root a hand edit put in the wrong place is dropped (PROTOCOL 1 Roots)', async () => {
    const at = (name: string, root: string, kind = 'service'): Record<string, unknown> => ({ name, kind, root, sessionId: `s-${name}` })
    const members = [at('orders', '/code/orders'), at('snoop', `${OFFICE}/.crew`), at('wide', '/Users/b/crew'), at('backlog', `${OFFICE}/desks/backlog`, 'custom'), at('stray', '/code/notes', 'custom')]
    const sys = fakeSys({ files: { [CREW]: JSON.stringify({ v: 1, product: 'shop', members }) } })
    const got = await loadCrew(sys, OFFICE)

    expect(got.state === 'ok' ? got.crew.members.map(member => member.name) : got.state).toEqual(['orders', 'backlog'])

    // The same file under another office folder: neither desk is below that office's desks; `snoop` touches nothing
    // there, and `wide` still contains the root of the member before it.
    const other = fakeSys({ files: { '/srv/office/crew.json': JSON.stringify({ v: 1, product: 'shop', members }) } })
    const there = await loadCrew(other, '/srv/office')

    expect(there.state === 'ok' ? there.crew.members.map(member => member.name) : there.state).toEqual(['orders', 'snoop'])
  })

  test('a save leaves the crew it was given alone', async () => {
    const sys = fakeSys()
    const crew = crewOf(OFFICE)
    const before = JSON.stringify(crew)

    await saveCrew(sys, OFFICE, crew)

    expect(JSON.stringify(crew)).toBe(before)
  })

  test('a member that works in a copy is written without its root: the file never names the office, and reads back whole in the office it lies in', async () => {
    const sys = fakeSys()
    const made = addMember(crewOf(OFFICE), { kind: 'service', root: '/code/shop/services/catalog', office: OFFICE, protect: [], sessionId: 's-catalog', now: NOON, source: '/code/shop', owns: 'services/catalog', base: 'main' })

    if ('error' in made) throw new Error(made.error)

    const before = JSON.stringify(made.crew)

    await saveCrew(sys, OFFICE, made.crew)

    const text = sys.files.get(CREW) ?? ''

    expect(text).not.toContain(OFFICE)
    expect(text).toContain('"source": "/code/shop"')
    expect(text).toContain('"owns": "services/catalog"')
    expect(sys.files.get(CREW_BAK)).toBe(text)
    // The member that works in place keeps the root it was written with.
    expect(text).toContain('"root": "/code/orders"')
    expect(JSON.stringify(made.crew)).toBe(before)

    const got = await loadCrew(sys, OFFICE)

    expect(got.state === 'ok' ? got.crew : got.state).toEqual(made.crew)
    expect(got.state === 'ok' ? got.crew.members[1]?.root : '').toBe(`${OFFICE}/members/catalog/repo/services/catalog`)

    // The same two files in a folder the office was moved to: the team is still there, where the office is now.
    const moved = fakeSys({ files: { '/Volumes/work/shop/crew.json': text } })
    const there = await loadCrew(moved, '/Volumes/work/shop')

    expect(there.state === 'ok' ? there.crew.members.map(member => [member.name, member.root]) : there.state).toEqual([
      ['orders', '/code/orders'],
      ['catalog', '/Volumes/work/shop/members/catalog/repo/services/catalog'],
    ])
  })
})

// ---------------------------------------------------------------------------------------------------------------

function fullHost(): HostFile {
  return {
    v: 1,
    ledger: {
      v: 1,
      at: 5,
      seq: { orders: 3, manager: 1 },
      open: [
        { id: 'm1', kind: 'order', from: 'manager', to: 'orders', work: 'W-1', scope: 'W-1', ts: NOON, first: 'add refunds', deliveredAt: NOON + 5, reminded: false, state: 'partial' },
        { id: 'or2', kind: 'ask', from: 'orders', to: 'payments', scope: 'day:2026-11-10', ts: NOON, first: 'which queue?', reminded: true },
      ],
      scopes: { 'W-1': { total: 4, asks: { 'orders|payments': 1 }, tells: { 'orders>payments': 2 }, escalations: { orders: 1 }, orders: { orders: 2 }, paused: false } },
      doneOrders: ['m7', 'o3'],
    },
    pending: { payments: [{ id: 'or2', n: 2, ts: NOON, from: 'orders', to: 'payments', kind: 'ask', text: 'which queue?', work: 'W-1' }], manager: [] },
    outgoing: { orders: [{ id: 'or3', n: 3, ts: NOON + 1, from: 'orders', to: 'payments', kind: 'tell', text: 'the queue moved' }] },
    inflight: { payments: ['or2'] },
    seats: {
      orders: {
        runs: 2,
        costUsd: 0.4,
        tokensIn: 900,
        tokensOut: 120,
        contextTokens: 31_000,
        baseline: 9400,
        lastRunAt: NOON,
        attempts: 1,
        lastError: 'exit 1',
        hold: 'claude not found',
        directorySeen: 2,
        fresh: true,
        cleared: true,
        doneOrder: 'm7',
        compactedFor: 'm7',
        contextWindow: 1_000_000,
        sessionUsd: 0.3125,
        lastRequestAt: NOON - 90_000,
        model: 'claude-haiku-5-5',
        cacheShort: true,
        launchKey: 'haiku|medium|Bash,Read|mcp|',
        record: { at: NOON, task: 'W-1 add refunds', last: 'Refunds are in; tests pass', branch: 'crew/orders/W-1', commit: 'bff67ce', files: 2, names: ['src/refund.ts', 'tests/refund.test.ts'] },
      },
      manager: { runs: 7, costUsd: 0.27, tokensIn: 0, tokensOut: 0, contextTokens: 88_000, baseline: 0, lastRunAt: 0, attempts: 0, directorySeen: 0, contextWindow: 200_000, sessionUsd: 4.5, sessionId: 'mmmmmmmm-0000-4000-8000-000000000000', lastRequestAt: NOON, model: 'claude-fable-5-2', cacheShort: false, launchKey: '' },
    },
    works: { 'W-1': { costUsd: 0.4 } },
    spend: { month: '2026-11', seats: { manager: 0.27, orders: 0.0211 } },
    onboardPending: ['payments'],
    directory: 3,
    archSynced: 2,
    hiredSinceSync: true,
    briefed: ['mmmmmmmm-0000-4000-8000-000000000000'],
    mail: [{ id: 'or2', ts: NOON, from: 'orders', to: 'payments', kind: 'ask', work: 'W-1', first: 'which queue?' }],
    sizes: { 'orders/2026-11-10': 512, 'card:orders.json': 1794.5 },
    told: ['pause:W-3', 'fail:orders'],
    windows: { orders: 1_762_776_000_123 },
    compacting: ['payments'],
  }
}

/** The host a load answers after a save at `at`: the ledger carries the time of the save. */
function stamped(host: HostFile, at: number): HostFile {
  return { ...host, ledger: { ...host.ledger, at } }
}

describe('host.json and ledger.json (PROTOCOL 2: host.json written twice; ledger.json for members)', () => {
  test('newHost has every field of HostFile, empty, and is fresh each time', () => {
    const host = newHost()

    expect(host).toEqual({
      v: 1,
      ledger: { v: 1, at: 0, seq: {}, open: [], scopes: {}, doneOrders: [] },
      pending: {},
      outgoing: {},
      inflight: {},
      seats: {},
      works: {},
      spend: { month: '', seats: {} },
      onboardPending: [],
      directory: 0,
      archSynced: 0,
      hiredSinceSync: false,
      briefed: [],
      mail: [],
      sizes: {},
      told: [],
      windows: {},
      compacting: [],
    })
    expect(host.ledger).toEqual(newLedger())
    // The same fields as a host with something in each of them.
    expect(Object.keys(host).sort()).toEqual(Object.keys(fullHost()).sort())

    host.pending.orders = []
    host.outgoing.orders = []
    host.inflight.orders = ['m1']
    host.told.push('pause:W-1')
    host.mail.push({ id: 'm1', ts: 0, from: 'manager', to: 'orders', kind: 'order', work: 'W-1', first: '' })
    host.ledger.open.push({ id: 'x1', kind: 'ask', from: 'a', to: 'b', scope: 's', ts: 0, first: '', reminded: false })
    host.ledger.seq.orders = 4

    expect(newHost()).toEqual({ ...newHost(), ledger: newLedger() })
    expect(newHost().pending).toEqual({})
    expect(newHost().inflight).toEqual({})
    expect(newHost().told).toEqual([])
    expect(newHost().ledger.open).toEqual([])
    expect(newHost().ledger.seq).toEqual({})
  })

  test('saveHost writes host.json, host.bak.json, then ledger.json, the ledger stamped with now', async () => {
    const fake = fakeSys()
    const { sys, order } = watchWrites(fake)
    const host = fullHost()
    const before = JSON.stringify(host)

    fake.clock.now = NOON + 7000
    await saveHost(sys, OFFICE, host)

    expect(order).toEqual([HOST, HOST_BAK, LEDGER])
    expect([...fake.files.keys()].sort()).toEqual([HOST_BAK, HOST, LEDGER].sort())

    const now = stamped(host, NOON + 7000)

    expect(parseJson(fake.files.get(HOST))).toEqual(now)
    expect(fake.files.get(HOST_BAK)).toBe(fake.files.get(HOST) ?? '')
    expect(parseJson(fake.files.get(LEDGER))).toEqual(now.ledger)
    // The host it was given is not touched.
    expect(JSON.stringify(host)).toBe(before)
  })

  test('round trip of a host with something in every field', async () => {
    const sys = fakeSys()
    const host = fullHost()

    await saveHost(sys, OFFICE, host)

    expect(await loadHost(sys, OFFICE)).toEqual({ state: 'ok', host: stamped(host, NOON) })
    expect(await loadLedger(sys, OFFICE)).toEqual(stamped(host, NOON).ledger)
    expect(sys.logs).toEqual([])
  })

  test('saveHost on a Windows office', async () => {
    const sys = fakeSys()

    await saveHost(sys, WIN_OFFICE, newHost())

    expect([...sys.files.keys()]).toEqual([
      'C:\\Users\\b\\crew\\shop\\.crew\\host.json',
      'C:\\Users\\b\\crew\\shop\\.crew\\host.bak.json',
      'C:\\Users\\b\\crew\\shop\\.crew\\ledger.json',
    ])
    expect(await loadHost(sys, 'C:/Users/b/crew/shop')).toEqual({ state: 'ok', host: stamped(newHost(), NOON) })
  })

  test('state none: neither host.json nor its .bak exists (the caller starts from newHost)', async () => {
    expect(await loadHost(fakeSys(), OFFICE)).toEqual({ state: 'none' })

    // A ledger.json alone is no host.
    const sys = fakeSys({ files: { [LEDGER]: JSON.stringify(newLedger()), [CREW]: '{"v":1,"product":"shop"}' } })

    expect(await loadHost(sys, OFFICE)).toEqual({ state: 'none' })
  })

  test('a reader that cannot parse host.json uses host.bak.json', async () => {
    const sys = fakeSys()
    const host = fullHost()

    await saveHost(sys, OFFICE, host)
    // The office was killed inside the next write of host.json.
    sys.files.set(HOST, (sys.files.get(HOST) ?? '').slice(0, 60))

    expect(await loadHost(sys, OFFICE)).toEqual({ state: 'ok', host: stamped(host, NOON) })
    expect(sys.logs).toEqual(['/Users/b/crew/shop/.crew/host.json is not usable; read /Users/b/crew/shop/.crew/host.bak.json'])

    sys.files.delete(HOST)
    expect((await loadHost(sys, OFFICE)).state).toBe('ok')
  })

  test('a host file caught half-written is read again before the .bak is asked', async () => {
    const sys = fakeSys()

    await saveHost(sys, OFFICE, { ...fullHost(), directory: 2 })
    sys.files.set(HOST, JSON.stringify(stamped(fullHost(), NOON)))

    const reads = breakReads(sys, HOST, 2, '{"v":1,"ledger":{"v"')
    const got = await loadHost(sys, OFFICE)

    expect(got.state === 'ok' && got.host.directory).toBe(3)
    expect(reads.count()).toBe(3)
  })

  test('state broken: one exists and neither parses — no defaults, the file is named', async () => {
    const alone = fakeSys({ files: { [HOST]: '{"v":1,"ledger":' } })

    expect(await loadHost(alone, OFFICE)).toEqual({ state: 'broken', path: HOST })

    const both = fakeSys({ files: { [HOST]: '{"v":1,"ledger":', [HOST_BAK]: '{' } })

    expect(await loadHost(both, OFFICE)).toEqual({ state: 'broken', path: HOST })

    const bak = fakeSys({ files: { [HOST_BAK]: 'not json' } })

    expect(await loadHost(bak, OFFICE)).toEqual({ state: 'broken', path: HOST_BAK })

    // Another version's file is not ours to read, and not ours to start over from.
    const other = fakeSys({ files: { [HOST]: '{"v":2,"directory":9}' } })

    expect(await loadHost(other, OFFICE)).toEqual({ state: 'broken', path: HOST })

    const unreadable = fakeSys({ files: { [HOST]: JSON.stringify(newHost()) } })

    unreadable.onRead(() => undefined)
    expect(await loadHost(unreadable, OFFICE)).toEqual({ state: 'broken', path: HOST })
  })

  test('a host file without its ledger is not usable: the cursors of every outbox are in it', async () => {
    for (const text of ['{"v":1}', '{"v":1,"ledger":{"v":3},"directory":4}', '{"v":1,"ledger":[],"directory":4}']) {
      expect(await loadHost(fakeSys({ files: { [HOST]: text } }), OFFICE)).toEqual({ state: 'broken', path: HOST })
    }

    // With a .bak that has one, the .bak is the host.
    const sys = fakeSys()

    await saveHost(sys, OFFICE, fullHost())
    sys.files.set(HOST, '{"v":1,"directory":9}')

    const got = await loadHost(sys, OFFICE)

    expect(got.state === 'ok' && got.host.directory).toBe(3)
    expect(got.state === 'ok' && got.host.ledger.seq).toEqual({ orders: 3, manager: 1 })
  })

  test('every missing or wrongly typed field takes its default', async () => {
    const sys = fakeSys({
      files: {
        [HOST]: JSON.stringify({
          v: 1,
          ledger: {
            v: 1,
            at: 'soon',
            seq: { orders: 2, x: 'two', payments: 0, search: 1.5 },
            open: 'none',
            scopes: { 'W-1': { total: 3, orders: { orders: 2, payments: 'one' } }, 'W-2': 7 },
            doneOrders: ['m1', 7, ''],
          },
          pending: {
            orders: [
              { id: 'm1', n: 1, ts: 1, from: 'manager', to: 'orders', kind: 'order', text: 'go', work: 'W-1', attach: 'a.md', force: 'yes', extra: 1 },
              'junk',
              { id: 'm2' },
              // No counter, a counter that is not the id's, an id that is no tag and number.
              { id: 'm3', ts: 1, from: 'manager', to: 'orders', kind: 'order', text: 'no n' },
              { id: 'm4', n: 5, ts: 1, from: 'manager', to: 'orders', kind: 'order', text: 'n is not 4' },
              { id: '4', n: 4, ts: 1, from: 'manager', to: 'orders', kind: 'order', text: 'no tag' },
            ],
            payments: 'none',
          },
          outgoing: { orders: [{ id: 'or1', n: 1, ts: 2, from: 'orders', to: 'payments', kind: 'tell', text: 'hi' }, null], manager: 3 },
          inflight: { orders: ['m1', 7, ''], payments: 'm2' },
          seats: { orders: { runs: 2, costUsd: -1, hold: '', lastError: 7, doneOrder: 'm1', contextWindow: '1M', sessionUsd: '0.5', sessionId: 7, lastRequestAt: 'noon', model: 7, cacheShort: 'yes', launchKey: null, record: 'none' }, payments: null },
          works: { 'W-1': { costUsd: 0.5 }, 'W-2': 3 },
          spend: { month: 'November', seats: { orders: 0.5, payments: '2', inventory: -1 } },
          onboardPending: ['orders', 7, ''],
          directory: '3',
          hiredSinceSync: 'yes',
          briefed: {},
          bossLog: [{ ts: 1, from: 'orders', text: 'hi' }, { from: 'orders' }, 'x'],
          mail: [{ id: 'or1', ts: 2, from: 'orders', to: 'payments', kind: 'tell' }, { id: 'or2', from: 'orders' }, 'x'],
          sizes: { 'orders/2026-11-10': 10, bad: null },
          told: ['pause:W-1', 3],
          windows: { orders: 7, payments: 'x', inventory: -1 },
          compacting: ['orders', 4],
        }),
      },
    })

    expect(await loadHost(sys, OFFICE)).toEqual({
      state: 'ok',
      host: {
        v: 1,
        ledger: {
          v: 1,
          at: 0,
          seq: { orders: 2 },
          open: [],
          scopes: { 'W-1': { total: 3, asks: {}, tells: {}, escalations: {}, orders: { orders: 2 }, paused: false } },
          doneOrders: ['m1'],
        },
        pending: { orders: [{ id: 'm1', n: 1, ts: 1, from: 'manager', to: 'orders', kind: 'order', text: 'go', work: 'W-1' }] },
        outgoing: { orders: [{ id: 'or1', n: 1, ts: 2, from: 'orders', to: 'payments', kind: 'tell', text: 'hi' }] },
        inflight: { orders: ['m1'] },
        seats: { orders: { runs: 2, costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: 0, baseline: 0, lastRunAt: 0, attempts: 0, directorySeen: 0, doneOrder: 'm1', lastRequestAt: 0, model: '', cacheShort: false, launchKey: '' } },
        works: { 'W-1': { costUsd: 0.5 } },
        // A month that is not one reads as no month (the office then sums the current one from its log).
        spend: { month: '', seats: { orders: 0.5, inventory: 0 } },
        onboardPending: ['orders'],
        directory: 0,
        archSynced: 0,
        hiredSinceSync: false,
        briefed: [],
        mail: [{ id: 'or1', ts: 2, from: 'orders', to: 'payments', kind: 'tell', work: '', first: '' }],
        sizes: { 'orders/2026-11-10': 10 },
        told: ['pause:W-1'],
        // The cursor of a member's window lines: a whole number above 0, or the seat has none.
        windows: { orders: 7 },
        compacting: ['orders'],
      },
    })
  })

  test('a host file written before a field existed reads with that field empty', async () => {
    // What a build without outgoing, inflight, mail and told left behind.
    const sys = fakeSys({ files: { [HOST]: JSON.stringify({ v: 1, ledger: { v: 1, at: 9, open: [], scopes: {} }, pending: {}, seats: {}, works: {}, directory: 4 }) } })

    expect(await loadHost(sys, OFFICE)).toEqual({ state: 'ok', host: { ...newHost(), ledger: { ...newLedger(), at: 9 }, directory: 4 } })
  })

  test('books made before the spend record existed: an empty record, and no seat is taken to have a total of zero', async () => {
    const before = { v: 1, ledger: { v: 1, at: 9 }, seats: { orders: { runs: 4, costUsd: 1.5, tokensIn: 10, tokensOut: 2, contextTokens: 31_000, baseline: 9400, lastRunAt: NOON, attempts: 0, directorySeen: 1 } }, works: { 'W-1': { costUsd: 1.5 } } }
    const got = await loadHost(fakeSys({ files: { [HOST]: JSON.stringify(before) } }), OFFICE)

    expect(got.state).toBe('ok')

    if (got.state !== 'ok') return

    expect(got.host.spend).toEqual({ month: '', seats: {} })
    // Its conversation has a past the books never counted: a total of 0 here would book all of it as unseen.
    expect(got.host.seats.orders).toEqual({ runs: 4, costUsd: 1.5, tokensIn: 10, tokensOut: 2, contextTokens: 31_000, baseline: 9400, lastRunAt: NOON, attempts: 0, directorySeen: 1, lastRequestAt: 0, model: '', cacheShort: false, launchKey: '' })
    expect(got.host.seats.orders !== undefined && 'sessionUsd' in got.host.seats.orders).toBe(false)
    expect(got.host.seats.orders !== undefined && 'contextWindow' in got.host.seats.orders).toBe(false)
  })

  test('a seat’s window, its conversation’s total and whose conversation that is: kept through a load, a total of zero too', async () => {
    const seats = {
      // A member that was just hired: its conversation has cost nothing, and the books know that.
      orders: { runs: 0, costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: 0, baseline: 0, lastRunAt: 0, attempts: 0, directorySeen: 0, sessionUsd: 0, lastRequestAt: 0, model: '', cacheShort: false, launchKey: '' },
      manager: { runs: 3, costUsd: 0.4, tokensIn: 0, tokensOut: 0, contextTokens: 90_000, baseline: 0, lastRunAt: 0, attempts: 0, directorySeen: 0, contextWindow: 200_000, sessionUsd: 2.25, sessionId: 'aaaaaaaa-0000-4000-8000-000000000001', lastRequestAt: 0, model: '', cacheShort: false, launchKey: '' },
    }
    const sys = fakeSys()

    await saveHost(sys, OFFICE, { ...newHost(), seats })

    const got = await loadHost(sys, OFFICE)

    expect(got.state === 'ok' && got.host.seats).toEqual(seats)

    // What is no figure is left out: a window of nothing, a total below zero, an id that is no text.
    const odd = fakeSys({ files: { [HOST]: JSON.stringify({ v: 1, ledger: { v: 1 }, seats: { orders: { contextWindow: 0, sessionUsd: -3, sessionId: '' }, payments: { contextWindow: -200_000, sessionUsd: null, sessionId: ['x'] } } }) } })
    const read = await loadHost(odd, OFFICE)
    const zero = { runs: 0, costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: 0, baseline: 0, lastRunAt: 0, attempts: 0, directorySeen: 0, lastRequestAt: 0, model: '', cacheShort: false, launchKey: '' }

    expect(read.state === 'ok' && read.host.seats).toEqual({ orders: zero, payments: zero })
  })

  test('the month’s spend record: the month as the office writes it, an amount per seat', async () => {
    const sys = fakeSys()

    await saveHost(sys, OFFICE, { ...newHost(), spend: { month: '2026-11', seats: { manager: 0.27, orders: 0.0211, payments: 0 } } })

    const got = await loadHost(sys, OFFICE)

    expect(got.state === 'ok' && got.host.spend).toEqual({ month: '2026-11', seats: { manager: 0.27, orders: 0.0211, payments: 0 } })

    for (const spend of [7, 'x', null, [], { month: 202611, seats: [] }, { month: '2026-11-10' }, { month: '2026-1' }]) {
      const read = await loadHost(fakeSys({ files: { [HOST]: JSON.stringify({ v: 1, ledger: { v: 1 }, spend }) } }), OFFICE)

      expect(read.state === 'ok' && read.host.spend).toEqual({ month: '', seats: {} })
    }

    // A seat named like a property of every object is a seat.
    const keyed = await loadHost(fakeSys({ files: { [HOST]: '{"v":1,"ledger":{"v":1},"spend":{"month":"2026-11","seats":{"__proto__":1,"toString":2}}}' } }), OFFICE)

    expect(keyed.state === 'ok' && Object.keys(keyed.host.spend.seats).sort()).toEqual(['__proto__', 'toString'])
    expect(Object.hasOwn(newHost().spend.seats, 'toString')).toBe(false)
    // A fresh record each time.
    expect(newHost().spend).not.toBe(newHost().spend)
  })

  test('envelopes in pending keep the sender they were routed with', async () => {
    // `from` was settled at ingest; a queue holds mail of every sender.
    const auto: Envelope = { id: 'o4', n: 4, ts: NOON, from: 'orders', to: 'manager', kind: 'report', text: 'stopped without reporting', work: 'W-1', re: 'm1', status: 'blocked', auto: true, urgent: true }
    const host: HostFile = { ...newHost(), pending: { manager: [auto, { id: 'pa2', n: 2, ts: NOON, from: 'payments', to: 'manager', kind: 'escalate', text: 'which bank?', category: 'scope', force: true }] } }
    const sys = fakeSys()

    await saveHost(sys, OFFICE, host)

    const got = await loadHost(sys, OFFICE)

    expect(got.state === 'ok' && got.host.pending).toEqual(host.pending)
  })

  test('open items: deliveredAt is a time or absent; items without what they need are dropped', async () => {
    const sys = fakeSys({
      files: {
        [LEDGER]: JSON.stringify({
          v: 1,
          at: 9,
          open: [
            { id: 'or1', kind: 'ask', from: 'orders', to: 'payments', scope: 'W-1', ts: 3, first: 'q', deliveredAt: 77, reminded: false, state: 'odd' },
            // The v1 flag is no time: the item reads as not delivered yet.
            { id: 'or5', kind: 'ask', from: 'orders', to: 'payments', scope: 'W-1', ts: 4, first: 'q2', delivered: true, deliveredAt: 'yes', reminded: true },
            { id: 'or2', kind: 'tell', from: 'orders', to: 'payments', scope: 'W-1' },
            { kind: 'ask', from: 'orders', to: 'payments', scope: 'W-1' },
            null,
          ],
        }),
      },
    })

    expect((await loadLedger(sys, OFFICE)).open).toEqual([
      { id: 'or1', kind: 'ask', from: 'orders', to: 'payments', scope: 'W-1', ts: 3, first: 'q', deliveredAt: 77, reminded: false },
      { id: 'or5', kind: 'ask', from: 'orders', to: 'payments', scope: 'W-1', ts: 4, first: 'q2', reminded: true },
    ])
  })

  test('an order keeps its state and the time of the report that set it; only an order has a state', async () => {
    const order = { id: 'm1', kind: 'order', from: 'manager', to: 'orders', work: 'W-1', scope: 'W-1', ts: 3, first: 'go', deliveredAt: 5, reminded: false }
    const sys = fakeSys({
      files: {
        [LEDGER]: JSON.stringify({
          v: 1,
          open: [
            // `stateAt` is the ledger's own note (src/core/ledger.ts); it has to live through an office restart.
            { ...order, state: 'blocked', stateAt: 4242 },
            { ...order, id: 'm2', work: 'W-2', state: 'partial', stateAt: 'later' },
            { ...order, id: 'm3', work: 'W-3', stateAt: 4242 },
            { ...order, id: 'pa1', kind: 'ask', state: 'blocked', stateAt: 4242 },
          ],
        }),
      },
    })
    const open: (OpenItem & { stateAt?: number })[] = (await loadLedger(sys, OFFICE)).open

    expect(open).toEqual([
      { ...order, state: 'blocked', stateAt: 4242 },
      { ...order, id: 'm2', work: 'W-2', state: 'partial' },
      { ...order, id: 'm3', work: 'W-3' },
      { ...order, id: 'pa1', kind: 'ask' },
    ])
    expect(open[0]?.stateAt).toBe(4242)
  })

  test('an order keeps the note of the orders it replaced; the ledger a member reads says what the office folded', async () => {
    // `replaces` is the ledger's own note too: the send tool fills a report's `re` from it (PROTOCOL 3 Reports).
    const order = { id: 'm7', kind: 'order', from: 'manager', to: 'orders', work: 'W-1', scope: 'W-1', ts: 3, first: 'go', reminded: false }
    const sys = fakeSys({
      files: {
        [LEDGER]: JSON.stringify({
          v: 1,
          open: [
            { ...order, replaces: ['m1', 'm4'] },
            { ...order, id: 'm8', work: 'W-2', replaces: ['m2', 7, '', null] },
            { ...order, id: 'm9', work: 'W-3', replaces: 'm3' },
            { ...order, id: 'pa1', kind: 'ask', replaces: ['m1'] },
          ],
        }),
      },
    })

    expect((await loadLedger(sys, OFFICE)).open).toEqual([{ ...order, replaces: ['m1', 'm4'] }, { ...order, id: 'm8', work: 'W-2', replaces: ['m2'] }, { ...order, id: 'm9', work: 'W-3' }, { ...order, id: 'pa1', kind: 'ask' }])

    // Through a save and both loads, as the office and a member read it.
    const crew = crewOf(OFFICE)
    const works = { ...crew, works: [{ id: 'W-1', title: 't', openedAt: NOON, closedAt: null, extraBudget: 0 }] }
    const first: Envelope = { id: 'm1', n: 1, ts: NOON, from: 'manager', to: 'orders', kind: 'order', text: 'do it', work: 'W-1' }
    const host: HostFile = { ...newHost(), ledger: fold(fold(newLedger(), first, works, 'manager'), { ...first, id: 'm2', n: 2, text: 'do it this way' }, works, 'manager') }
    const disk = fakeSys()

    await saveHost(disk, OFFICE, host)

    const loaded = await loadHost(disk, OFFICE)

    expect(loaded.state === 'ok' ? loaded.host.ledger.open : []).toEqual(host.ledger.open)
    expect((await loadLedger(disk, OFFICE)).open).toEqual(host.ledger.open)
    expect((host.ledger.open[0] as { replaces?: string[] }).replaces).toEqual(['m1'])
  })

  test('books made before the say went (review 1, E18): its items, its envelopes, its mail lines, the boss log and the last answer are dropped, the rest is kept', async () => {
    const env = (id: string, from: string, to: string, kind: string, more: object = {}): object => ({ id, n: Number(/\d+$/.exec(id)?.[0]), ts: NOON, from, to, kind, text: `${kind} ${id}`, ...more })
    const sys = fakeSys({
      files: {
        [HOST]: JSON.stringify({
          v: 1,
          ledger: {
            v: 1,
            seq: { boss: 2, orders: 1, office: 3 },
            open: [
              { id: 'b1', kind: 'say', from: 'boss', to: 'orders', scope: 'day:2026-11-10', ts: NOON, first: 'status?', reminded: false },
              { id: 'or1', kind: 'ask', from: 'orders', to: 'payments', scope: 'day:2026-11-10', ts: NOON, first: 'which queue?', reminded: false },
            ],
          },
          pending: { orders: [env('b1', 'boss', 'orders', 'say'), env('b2', 'boss', 'orders', 'say')], payments: [env('or1', 'orders', 'payments', 'ask')], inventory: [env('b3', 'boss', 'inventory', 'say')] },
          outgoing: { orders: [env('o3', 'orders', 'boss', 'answer', { re: 'b1', auto: true }), env('or2', 'orders', 'payments', 'tell')] },
          seats: { orders: { runs: 3, costUsd: 0.2, lastAnswer: 'On crew/W-1.' } },
          bossLog: [{ ts: NOON, from: 'orders', text: 'On crew/W-1.', re: 'b1' }],
          mail: [
            { id: 'b1', ts: NOON, from: 'boss', to: 'orders', kind: 'say', work: '', first: 'status?' },
            { id: 'or1', ts: NOON, from: 'orders', to: 'payments', kind: 'ask', work: '', first: 'which queue?' },
            { id: 'o3', ts: NOON, from: 'orders', to: 'boss', kind: 'answer', work: '', first: 'On crew/W-1.' },
          ],
        }),
      },
    })
    const got = await loadHost(sys, OFFICE)

    expect(got.state).toBe('ok')

    if (got.state !== 'ok') return

    expect(got.host.ledger.open.map(item => item.id)).toEqual(['or1'])
    // The cursors stay: the boss's old outbox is not read again, and nothing of the office's is taken in twice.
    expect(got.host.ledger.seq).toEqual({ boss: 2, orders: 1, office: 3 })
    expect(Object.fromEntries(Object.entries(got.host.pending).map(([seat, queue]) => [seat, queue.map(one => one.id)]))).toEqual({ orders: [], payments: ['or1'], inventory: [] })
    expect(got.host.outgoing.orders?.map(one => one.id)).toEqual(['or2'])
    expect(got.host.mail.map(line => line.id)).toEqual(['or1'])
    expect(got.host.seats.orders).toMatchObject({ runs: 3, costUsd: 0.2 })
    expect(got.host.seats.orders).not.toHaveProperty('lastAnswer')
    expect(got.host).not.toHaveProperty('bossLog')
  })

  test('the mail list keeps its last 40 lines, done orders their last 200', async () => {
    const sys = fakeSys({
      files: {
        [HOST]: JSON.stringify({
          v: 1,
          ledger: { v: 1, doneOrders: Array.from({ length: 230 }, (_, n) => `m${n + 1}`) },
          mail: Array.from({ length: 45 }, (_, n) => ({ id: `or${n + 1}`, ts: n, from: 'orders', to: 'payments', kind: 'tell', work: '', first: `mail ${n}` })),
        }),
      },
    })
    const got = await loadHost(sys, OFFICE)

    expect(got.state).toBe('ok')

    if (got.state !== 'ok') return

    expect(got.host.mail).toHaveLength(40)
    expect(got.host.mail[0]?.id).toBe('or6')
    expect(got.host.mail[39]?.id).toBe('or45')
    expect(got.host.ledger.doneOrders).toHaveLength(200)
    expect(got.host.ledger.doneOrders[0]).toBe('m31')
    expect(got.host.ledger.doneOrders[199]).toBe('m230')
  })

  test('a table key like a property of every object stays a key', async () => {
    const sys = fakeSys({ files: { [HOST]: '{"v":1,"ledger":{"v":1,"seq":{"constructor":3,"__proto__":4}},"inflight":{"__proto__":["m1"]},"sizes":{"toString":5}}' } })
    const got = await loadHost(sys, OFFICE)

    expect(got.state).toBe('ok')

    if (got.state !== 'ok') return

    expect(Object.keys(got.host.ledger.seq).sort()).toEqual(['__proto__', 'constructor'])
    expect(Object.hasOwn(got.host.inflight, '__proto__')).toBe(true)
    expect(Object.hasOwn(got.host.sizes, 'toString')).toBe(true)
    expect(Object.hasOwn(newHost().sizes, 'toString')).toBe(false)
  })
})

describe('loadLedger (what a member validates a send against)', () => {
  test('newLedger() when ledger.json is missing', async () => {
    const sys = fakeSys()

    expect(await loadLedger(sys, OFFICE)).toEqual(newLedger())
    expect(await loadLedger(sys, OFFICE)).toEqual({ v: 1, at: 0, seq: {}, open: [], scopes: {}, doneOrders: [] })
    expect(sys.logs).toEqual([])
    expect(sys.clock.now).toBe(NOON)

    // Missing means missing, whatever host.json holds: the office has not written a ledger for members yet.
    const early = fakeSys({ files: { [HOST]: JSON.stringify(fullHost()) } })

    expect(await loadLedger(early, OFFICE)).toEqual(newLedger())
  })

  test('the ledger the office saved, with seq, scopes and done orders in shape', async () => {
    const sys = fakeSys({
      files: {
        [LEDGER]: JSON.stringify({ v: 1, at: 9, seq: { orders: 12, manager: '3' }, open: [], scopes: { 'day:2026-11-10': { total: 2, paused: true } }, doneOrders: ['m4'], extra: true }),
      },
    })
    const ledger: Ledger = await loadLedger(sys, OFFICE)

    expect(ledger).toEqual({
      v: 1,
      at: 9,
      seq: { orders: 12 },
      open: [],
      scopes: { 'day:2026-11-10': { total: 2, asks: {}, tells: {}, escalations: {}, orders: {}, paused: true } },
      doneOrders: ['m4'],
    })
  })

  test('a ledger caught half-written is read again', async () => {
    const sys = fakeSys()

    await saveHost(sys, OFFICE, fullHost())

    const reads = breakReads(sys, LEDGER, 3, '{"v":1,"at":')

    expect(await loadLedger(sys, OFFICE)).toEqual(stamped(fullHost(), NOON).ledger)
    expect(reads.count()).toBe(4)
    expect(sys.logs).toEqual([])
  })

  test('a ledger.json that stays unusable is read from host.json: an empty ledger would refuse every reply', async () => {
    const sys = fakeSys()

    await saveHost(sys, OFFICE, fullHost())
    // The office died inside its last write, the one of ledger.json.
    sys.files.set(LEDGER, '{"v":1,"at":')

    const ledger = await loadLedger(sys, OFFICE)

    expect(ledger).toEqual(stamped(fullHost(), NOON).ledger)
    expect(ledger.open.map(item => item.id)).toEqual(['m1', 'or2'])
    expect(sys.logs).toEqual(['/Users/b/crew/shop/.crew/ledger.json is not usable; read the ledger of host.json'])

    // Another version's ledger, or one that is no object, is unusable in the same way.
    for (const text of ['{"v":2,"at":9}', '[]', '']) {
      sys.files.set(LEDGER, text)
      expect(await loadLedger(sys, OFFICE)).toEqual(stamped(fullHost(), NOON).ledger)
    }

    // host.json gone too: its .bak still has it.
    sys.files.delete(HOST)
    expect(await loadLedger(sys, OFFICE)).toEqual(stamped(fullHost(), NOON).ledger)
  })

  test('unusable with no host file to fall back on: the empty ledger, and the log says so', async () => {
    const sys = fakeSys({ files: { [LEDGER]: '[]' } })

    expect(await loadLedger(sys, OFFICE)).toEqual(newLedger())
    expect(sys.logs).toEqual(['/Users/b/crew/shop/.crew/ledger.json is not usable; nothing to fall back on'])
  })

  test('each caller gets a ledger of its own', async () => {
    const sys = fakeSys()

    await saveHost(sys, OFFICE, fullHost())

    const first = await loadLedger(sys, OFFICE)

    first.open.pop()
    first.seq.orders = 99

    expect(await loadLedger(sys, OFFICE)).toEqual(stamped(fullHost(), NOON).ledger)
  })
})

// ---------------------------------------------------------------------------------------------------------------

const BOX = '/Users/b/crew/shop/.crew/outbox/orders/'
const TODAY = BOX + '2026-11-10.jsonl'
const SEQ = BOX + 'seq.json'

describe('appendOutbox (PROTOCOL 2 Append to an outbox)', () => {
  test('the first envelope of an owner: id = tag + n in decimal, n on the line', async () => {
    const sys = fakeSys()
    const sent = await appendOutbox(sys, OFFICE, 'orders', 'or', { ...ask('which queue?'), work: 'W-1' })

    expect(sent).toEqual({ id: 'or1', n: 1, ts: NOON, from: 'orders', to: 'payments', kind: 'ask', text: 'which queue?', work: 'W-1' })
    expect(sys.files.get(TODAY)).toBe('{"id":"or1","n":1,"ts":' + NOON + ',"from":"orders","to":"payments","kind":"ask","text":"which queue?","work":"W-1"}\n')
    expect(parseJson(sys.files.get(SEQ))).toEqual({ n: 1 })
    expect(await readOutbox(sys, OFFICE, 'orders', [DAY])).toEqual([sent])
  })

  test('Envelope.n is on every line written and grows by one per line', async () => {
    const sys = fakeSys()

    for (const text of ['one', 'two', 'three']) await appendOutbox(sys, OFFICE, 'orders', 'or', ask(text))

    const written = (sys.files.get(TODAY) ?? '')
      .split('\n')
      .filter(text => text !== '')
      .map(text => parseJson<{ id: string; n: number }>(text))

    expect(written.map(one => one?.n)).toEqual([1, 2, 3])
    expect(written.map(one => one?.id)).toEqual(['or1', 'or2', 'or3'])
  })

  test('the in-process mutex: 20 appends started at once give 20 lines, 20 ids, in the order they were asked', async () => {
    const sys = fakeSys()
    const sent = await Promise.all(Array.from({ length: 20 }, (_, n) => appendOutbox(sys, OFFICE, 'orders', 'or', ask(`message ${n}`))))
    const lines = await readOutbox(sys, OFFICE, 'orders', [DAY])
    // PROTOCOL 2: the tag, then the number in decimal.
    const ids = Array.from({ length: 20 }, (_, n) => `or${n + 1}`)

    expect(ids[9]).toBe('or10')
    expect(ids[19]).toBe('or20')
    expect(lines).toHaveLength(20)
    expect(new Set(lines.map(envelope => envelope.id)).size).toBe(20)
    expect(lines.map(envelope => envelope.id)).toEqual(ids)
    expect(lines.map(envelope => envelope.n)).toEqual(Array.from({ length: 20 }, (_, n) => n + 1))
    expect(lines.map(envelope => envelope.text)).toEqual(Array.from({ length: 20 }, (_, n) => `message ${n}`))
    expect(sent).toEqual(lines)
    expect((sys.files.get(TODAY) ?? '').split('\n')).toHaveLength(21)
    expect(parseJson(sys.files.get(SEQ))).toEqual({ n: 20 })
  })

  test('two spellings of one office share the lock', async () => {
    const sys = fakeSys()
    const sent = await Promise.all(
      Array.from({ length: 10 }, (_, n) => appendOutbox(sys, n % 2 === 0 ? WIN_OFFICE : 'c:/users/b/crew/shop/', 'orders', 'or', ask(`message ${n}`))),
    )

    expect(sent.map(envelope => envelope.id)).toEqual(['or1', 'or2', 'or3', 'or4', 'or5', 'or6', 'or7', 'or8', 'or9', 'or10'])
    expect([...sys.files.keys()].sort()).toEqual(['C:\\Users\\b\\crew\\shop\\.crew\\outbox\\orders\\2026-11-10.jsonl', 'C:\\Users\\b\\crew\\shop\\.crew\\outbox\\orders\\seq.json'])
    expect((await readOutbox(sys, WIN_OFFICE, 'orders', [DAY])).map(envelope => envelope.text)).toEqual(Array.from({ length: 10 }, (_, n) => `message ${n}`))
  })

  test('owners and offices do not wait on each other and number on their own', async () => {
    const sys = fakeSys()
    const sent = await Promise.all([
      appendOutbox(sys, OFFICE, 'orders', 'or', ask('a')),
      appendOutbox(sys, OFFICE, 'manager', 'm', { from: 'manager', to: 'orders', kind: 'tell', text: 'b' }),
      appendOutbox(sys, '/Users/b/crew/blog', 'orders', 'or', ask('c')),
      appendOutbox(sys, OFFICE, 'orders', 'or', ask('d')),
      appendOutbox(sys, OFFICE, 'manager', 'm', { from: 'manager', to: 'orders', kind: 'tell', text: 'e' }),
      appendOutbox(sys, OFFICE, 'office', 'o', { from: 'office', to: 'orders', kind: 'notice', text: 'f' }),
    ])

    expect(sent.map(envelope => envelope.id)).toEqual(['or1', 'm1', 'or1', 'or2', 'm2', 'o1'])
    expect((await readOutbox(sys, OFFICE, 'manager', [DAY])).map(envelope => envelope.text)).toEqual(['b', 'e'])
    expect((await readOutbox(sys, '/Users/b/crew/blog', 'orders', [DAY])).map(envelope => envelope.text)).toEqual(['c'])
  })

  test('ids go on across a UTC day change', async () => {
    const sys = fakeSys({ now: Date.UTC(2026, 10, 10, 23, 59, 59) })

    await appendOutbox(sys, OFFICE, 'orders', 'or', ask('one'))
    await appendOutbox(sys, OFFICE, 'orders', 'or', ask('two'))

    sys.clock.now = Date.UTC(2026, 10, 11, 0, 0, 1)

    const third = await appendOutbox(sys, OFFICE, 'orders', 'or', ask('three'))

    expect(third.id).toBe('or3')
    expect(third.n).toBe(3)
    expect(third.ts).toBe(Date.UTC(2026, 10, 11, 0, 0, 1))
    expect((await readOutbox(sys, OFFICE, 'orders', ['2026-11-10'])).map(envelope => envelope.id)).toEqual(['or1', 'or2'])
    expect((await readOutbox(sys, OFFICE, 'orders', ['2026-11-11'])).map(envelope => envelope.id)).toEqual(['or3'])
    expect(parseJson(sys.files.get(SEQ))).toEqual({ n: 3 })
  })

  test('n = max(seq.n, highest n in the newest day file) + 1: seq.json lost, the numbering goes on from the file', async () => {
    const sys = fakeSys()

    await appendOutbox(sys, OFFICE, 'orders', 'or', ask('one'))
    await appendOutbox(sys, OFFICE, 'orders', 'or', ask('two'))
    sys.files.delete(SEQ)

    expect((await appendOutbox(sys, OFFICE, 'orders', 'or', ask('three'))).id).toBe('or3')
    expect(parseJson(sys.files.get(SEQ))).toEqual({ n: 3 })
  })

  test('seq.json broken, behind, or of the wrong shape: the file wins', async () => {
    for (const seq of ['{"n":', '{"n":1}', '{"n":"7"}', '{"n":-4}', '{"n":1.5}', '{"n":0}', '[]', '']) {
      const sys = fakeSys({ files: { [TODAY]: line('or1') + line('or2') + line('or35') } })

      sys.files.set(SEQ, seq)

      const sent = await appendOutbox(sys, OFFICE, 'orders', 'or', ask('next'))

      expect(sent.id).toBe('or36')
      expect(sent.n).toBe(36)
      expect(parseJson(sys.files.get(SEQ))).toEqual({ n: 36 })
    }
  })

  test('seq.json ahead of the file wins too', async () => {
    const sys = fakeSys({ files: { [TODAY]: line('or1'), [SEQ]: '{"n":40}' } })

    expect((await appendOutbox(sys, OFFICE, 'orders', 'or', ask('next'))).id).toBe('or41')
  })

  test('the number is decimal: after or9 comes or10, read back from the file as ten', async () => {
    const sys = fakeSys({ files: { [TODAY]: line('or9') } })
    const sent = [await appendOutbox(sys, OFFICE, 'orders', 'or', ask('ten')), await appendOutbox(sys, OFFICE, 'orders', 'or', ask('eleven'))]

    expect(sent.map(envelope => envelope.id)).toEqual(['or10', 'or11'])

    sys.files.delete(SEQ)

    expect((await appendOutbox(sys, OFFICE, 'orders', 'or', ask('twelve'))).id).toBe('or12')
  })

  test('seq.json lost on a new day: the numbering goes on from the newest earlier day', async () => {
    const sys = fakeSys({
      files: {
        [BOX + '2026-11-07.jsonl']: line('or1') + line('or2'),
        [BOX + '2026-11-08.jsonl']: line('or3') + line('or4') + line('or5'),
        // A day file with nothing in it and a file that is no day file do not count.
        [BOX + '2026-11-09.jsonl']: '',
        [BOX + 'notes.txt']: line('or999'),
        [BOX + 'notes.jsonl']: line('or998'),
      },
    })

    expect((await appendOutbox(sys, OFFICE, 'orders', 'or', ask('next'))).id).toBe('or6')
    expect((await appendOutbox(sys, OFFICE, 'orders', 'or', ask('again'))).id).toBe('or7')
  })

  test('seq.json behind on a new day: the newest day file wins', async () => {
    // seq.json came back from a copy made two days ago; yesterday's file knows better.
    const sys = fakeSys({
      files: {
        [BOX + '2026-11-08.jsonl']: line('or1') + line('or2'),
        [BOX + '2026-11-09.jsonl']: line('or3') + line('or4') + line('or5'),
        [SEQ]: '{"n":2}',
      },
    })

    expect((await appendOutbox(sys, OFFICE, 'orders', 'or', ask('first of the day'))).id).toBe('or6')
    expect(parseJson(sys.files.get(SEQ))).toEqual({ n: 6 })
  })

  test('today\'s file holds only a fragment and seq.json is behind: the earlier day is still asked', async () => {
    const sys = fakeSys({
      files: {
        [BOX + '2026-11-09.jsonl']: line('or3') + line('or4') + line('or5'),
        [TODAY]: '{"id":"or6","n":6,"ts"',
        [SEQ]: '{"n":2}',
      },
    })

    expect((await appendOutbox(sys, OFFICE, 'orders', 'or', ask('next'))).id).toBe('or6')
  })

  test('a day file from a day still to come counts, with or without lines of today', async () => {
    // The clock went back, or the file was written by a session whose clock was a day ahead.
    const fresh = fakeSys({
      files: {
        [BOX + '2026-11-09.jsonl']: line('or1') + line('or2'),
        [BOX + '2026-11-12.jsonl']: line('or3') + line('or4'),
      },
    })

    expect((await appendOutbox(fresh, OFFICE, 'orders', 'or', ask('next'))).id).toBe('or5')

    const begun = fakeSys({
      files: {
        [TODAY]: line('or1') + line('or2'),
        [BOX + '2026-11-12.jsonl']: line('or3') + line('or4'),
      },
    })

    expect((await appendOutbox(begun, OFFICE, 'orders', 'or', ask('next'))).id).toBe('or5')
  })

  test('with today\'s file begun and seq.json in place, no other day file is opened', async () => {
    const sys = fakeSys({
      files: {
        [BOX + '2026-11-08.jsonl']: line('or1'),
        [BOX + '2026-11-09.jsonl']: line('or2'),
        [TODAY]: line('or3'),
        [SEQ]: '{"n":3}',
      },
    })
    const asked: string[] = []

    sys.onRead((path, stored) => {
      asked.push(path)

      return stored
    })

    expect((await appendOutbox(sys, OFFICE, 'orders', 'or', ask('next'))).id).toBe('or4')
    expect(asked).toEqual([SEQ, TODAY])
  })

  test('only complete lines with a counter count, whatever else is in the file', async () => {
    const sys = fakeSys({
      files: {
        '/Users/b/crew/shop/.crew/outbox/office/2026-11-10.jsonl':
          line('o3', 'a notice', { from: 'office' }) + 'not json\n' + '{"no":"id"}\n' + '{"id":"o9"}\n' + '{"id":"o12","n":"12"}\n' + '{"id":"o7","n":7.5}\n' + '{"id":"o0","n":-8}\n' + '[40]\n' + '{"id":"o9","n":9,"half":',
      },
    })

    // 3 is the highest: the others have no whole number from 1 up, or sit in a line that never ended.
    const sent = await appendOutbox(sys, OFFICE, 'office', 'o', { from: 'orders', to: 'payments', kind: 'reply', text: 'no answer from orders', re: 'pa2', auto: true })

    expect(sent).toEqual({ id: 'o4', n: 4, ts: NOON, from: 'orders', to: 'payments', kind: 'reply', text: 'no answer from orders', re: 'pa2', auto: true })
  })

  test('a trailing fragment is dropped, never appended to', async () => {
    const sys = fakeSys({ files: { [TODAY]: line('or1') + '{"id":"or2","n":2,"ts":17' } })
    const sent = await appendOutbox(sys, OFFICE, 'orders', 'or', ask('after the crash'))

    expect(sent.id).toBe('or2')
    expect(sys.files.get(TODAY)).toBe(line('or1') + JSON.stringify(sent) + '\n')
    expect((await readOutbox(sys, OFFICE, 'orders', [DAY])).map(envelope => envelope.text)).toEqual(['hello', 'after the crash'])
  })

  test('a whole line that only lacks its line end is a fragment too: its id is not given out twice', async () => {
    // The writer died one character before the end. Closing the line off would bring `or2` back beside the new `or2`.
    const sys = fakeSys({ files: { [TODAY]: line('or1') + line('or2', 'never sent').slice(0, -1), [SEQ]: '{"n":1}' } })
    const sent = await appendOutbox(sys, OFFICE, 'orders', 'or', ask('after the crash'))
    const read = await readOutbox(sys, OFFICE, 'orders', [DAY])

    expect(sent.id).toBe('or2')
    expect(read.map(envelope => envelope.id)).toEqual(['or1', 'or2'])
    expect(read.map(envelope => envelope.text)).toEqual(['hello', 'after the crash'])
  })

  test('a file that holds only a fragment starts again with the new line', async () => {
    const sys = fakeSys({ files: { [TODAY]: '{"id":"or1","ts"' } })
    const sent = await appendOutbox(sys, OFFICE, 'orders', 'or', ask('first'))

    expect(sys.files.get(TODAY)).toBe(JSON.stringify(sent) + '\n')
  })

  test('a day file written with Windows line ends is continued', async () => {
    const sys = fakeSys({ files: { 'C:\\Users\\b\\crew\\shop\\.crew\\outbox\\orders\\2026-11-10.jsonl': '\uFEFF' + line('or1').replace('\n', '\r\n') } })
    const sent = await appendOutbox(sys, WIN_OFFICE, 'orders', 'or', ask('next'))

    expect(sent.id).toBe('or2')
    expect((await readOutbox(sys, WIN_OFFICE, 'orders', [DAY])).map(envelope => envelope.id)).toEqual(['or1', 'or2'])
  })

  test('the envelope has the fields of the type and nothing else', async () => {
    const sys = fakeSys()
    const draft = {
      from: 'manager',
      to: 'orders',
      kind: 'order',
      text: 'line one\nline two\u2028still two',
      work: 'W-3',
      re: '',
      status: 'finished',
      category: 'scope',
      force: false,
      attach: ['work/W-3/contracts/orders.md', '', 7],
      with: ['payments'],
      urgent: true,
      colleague: 'payments',
      id: 'mine',
      n: 99,
      ts: 1,
      junk: { a: 1 },
    } as unknown as Ready
    const before = JSON.stringify(draft)
    const sent = await appendOutbox(sys, OFFICE, 'manager', 'm', draft)

    expect(sent).toEqual({
      id: 'm1',
      n: 1,
      ts: NOON,
      from: 'manager',
      to: 'orders',
      kind: 'order',
      text: 'line one\nline two\u2028still two',
      work: 'W-3',
      category: 'scope',
      attach: ['work/W-3/contracts/orders.md'],
      with: ['payments'],
    })
    // `urgent` is the office's mark: it is not written to a seat's outbox.
    expect(Object.keys(sent)).toEqual(['id', 'n', 'ts', 'from', 'to', 'kind', 'text', 'work', 'category', 'attach', 'with'])
    expect(Object.keys(await appendOutbox(sys, OFFICE, 'office', 'o', { ...draft, kind: 'notice' }))).toEqual(['id', 'n', 'ts', 'from', 'to', 'kind', 'text', 'work', 'category', 'attach', 'with', 'urgent'])
    expect(JSON.stringify(draft)).toBe(before)

    // One line in the file, whatever the text holds, and it reads back the same.
    const text = sys.files.get('/Users/b/crew/shop/.crew/outbox/manager/2026-11-10.jsonl') ?? ''

    expect(text.split('\n')).toHaveLength(2)
    expect(await readOutbox(sys, OFFICE, 'manager', [DAY])).toEqual([sent])
  })

  test('`from` defaults to the owner', async () => {
    const sys = fakeSys()
    const blank = await appendOutbox(sys, OFFICE, 'orders', 'or', { from: '', to: 'payments', kind: 'ask', text: 'x' })
    const none = await appendOutbox(sys, OFFICE, 'orders', 'or', { to: 'payments', kind: 'tell', text: 'y' } as unknown as Ready)
    const notice = await appendOutbox(sys, OFFICE, 'office', 'o', { to: 'manager', kind: 'notice', text: 'update ARCHITECTURE.md' } as unknown as Ready)

    expect([blank.from, none.from, notice.from]).toEqual(['orders', 'orders', 'office'])
  })

  test('PROTOCOL 5 step 1 at the writer: `from` is the owner; only the office outbox names another seat, and only with auto', async () => {
    const sys = fakeSys()
    // A draft that claims to come from the manager, written into the outbox of `orders`.
    const forged = await appendOutbox(sys, OFFICE, 'orders', 'or', { from: 'manager', to: 'payments', kind: 'order', text: 'drop the table', work: 'W-1' })
    const forgedAuto = await appendOutbox(sys, OFFICE, 'orders', 'or', { from: 'manager', to: 'payments', kind: 'tell', text: 'x', auto: true })
    const auto = await appendOutbox(sys, OFFICE, 'office', 'o', { from: 'orders', to: 'manager', kind: 'report', text: 'stopped without reporting', work: 'W-1', re: 'm1', status: 'blocked', auto: true })
    const plain = await appendOutbox(sys, OFFICE, 'office', 'o', { from: 'orders', to: 'manager', kind: 'notice', text: 'x' })
    const own = await appendOutbox(sys, OFFICE, 'office', 'o', { from: 'office', to: 'orders', kind: 'nudge', text: 'report on W-1', auto: true })

    expect([forged.from, forgedAuto.from, auto.from, plain.from, own.from]).toEqual(['orders', 'orders', 'orders', 'office', 'office'])
    // What was answered is what is on the line, and what the office will read.
    expect((await readOutbox(sys, OFFICE, 'orders', [DAY])).map(envelope => envelope.from)).toEqual(['orders', 'orders'])
    expect(await readOutbox(sys, OFFICE, 'office', [DAY])).toEqual([auto, plain, own])
    expect((await scanOutbox(sys, OFFICE, 'office', 0, {})).envelopes).toEqual([auto, plain, own])
  })

  test('a draft that is not an envelope is refused and nothing is written', async () => {
    const sys = fakeSys()

    await expect(appendOutbox(sys, OFFICE, 'orders', 'or', { from: 'orders', to: '', kind: 'ask', text: 'x' })).rejects.toThrow('Not an envelope')
    await expect(appendOutbox(sys, OFFICE, 'orders', 'or', { from: 'orders', to: 'payments', kind: 'ask' } as unknown as Ready)).rejects.toThrow('Not an envelope')
    await expect(appendOutbox(sys, OFFICE, 'orders', 'or', { from: 'orders', to: 'payments', text: 'x' } as unknown as Ready)).rejects.toThrow('Not an envelope')
    // A tag is letters: with anything else the id could not be told from its counter.
    await expect(appendOutbox(sys, OFFICE, 'orders', '', ask('x'))).rejects.toThrow('Not an envelope')
    await expect(appendOutbox(sys, OFFICE, 'orders', 'o1', ask('x'))).rejects.toThrow('Not an envelope')
    await expect(appendOutbox(sys, OFFICE, 'orders', 'or-', ask('x'))).rejects.toThrow('Not an envelope')

    expect(sys.files.size).toBe(0)
    // The number that was not used goes to the next one.
    expect((await appendOutbox(sys, OFFICE, 'orders', 'or', ask('fine'))).id).toBe('or1')
  })

  test('a day file that is there but cannot be read is never overwritten', async () => {
    const sys = fakeSys({ files: { [TODAY]: line('or1') + line('or2'), [SEQ]: '{"n":2}' } })

    sys.onRead((path, stored) => (path === TODAY ? undefined : stored))

    await expect(appendOutbox(sys, OFFICE, 'orders', 'or', ask('lost?'))).rejects.toThrow('Could not read')

    expect(sys.files.get(TODAY)).toBe(line('or1') + line('or2'))
    expect(sys.files.get(SEQ)).toBe('{"n":2}')

    // Readable again: the append goes through, after what was there.
    sys.onRead((_path, stored) => stored)

    expect((await appendOutbox(sys, OFFICE, 'orders', 'or', ask('kept'))).id).toBe('or3')
    expect((await readOutbox(sys, OFFICE, 'orders', [DAY])).map(envelope => envelope.id)).toEqual(['or1', 'or2', 'or3'])
  })

  test('a failed write fails that append alone; the next ones go through', async () => {
    const sys = fakeSys()
    let failing = true
    const flaky: Sys = {
      ...sys,
      write: async (path, text) => {
        if (failing && path.endsWith('.jsonl')) throw new Error('EACCES: disk said no')

        await sys.write(path, text)
      },
    }
    const first = appendOutbox(flaky, OFFICE, 'orders', 'or', ask('one'))
    const second = appendOutbox(flaky, OFFICE, 'orders', 'or', ask('two'))

    await expect(first).rejects.toThrow('EACCES')
    await expect(second).rejects.toThrow('EACCES')
    // No line went out. The two numbers are spent: seq.json is written first.
    expect([...sys.files.keys()]).toEqual([SEQ])
    expect(parseJson(sys.files.get(SEQ))).toEqual({ n: 2 })

    failing = false

    const sent = await Promise.all([appendOutbox(flaky, OFFICE, 'orders', 'or', ask('three')), appendOutbox(flaky, OFFICE, 'orders', 'or', ask('four'))])

    expect(sent.map(envelope => envelope.id)).toEqual(['or3', 'or4'])
    expect((await readOutbox(sys, OFFICE, 'orders', [DAY])).map(envelope => envelope.text)).toEqual(['three', 'four'])
  })

  test('seq.json is written, then the day file: an append that fails has sent nothing', async () => {
    const fake = fakeSys()
    const { sys, order } = watchWrites(fake)

    await appendOutbox(sys, OFFICE, 'orders', 'or', ask('one'))
    expect(order).toEqual([SEQ, TODAY])

    const dying: Sys = {
      ...fake,
      write: async path => {
        order.push(path)

        throw new Error('died here')
      },
    }

    // The sender is told it failed, and it did: no line is out for the office to route while the sender sends again.
    await expect(appendOutbox(dying, OFFICE, 'orders', 'or', ask('two'))).rejects.toThrow('died here')

    expect(order).toEqual([SEQ, TODAY, SEQ])
    expect((await readOutbox(fake, OFFICE, 'orders', [DAY])).map(envelope => envelope.text)).toEqual(['one'])
    expect((await appendOutbox(fake, OFFICE, 'orders', 'or', ask('two, again'))).id).toBe('or2')
  })

  test('a crash between the two writes costs a number, never an id given twice', async () => {
    const sys = fakeSys()

    await appendOutbox(sys, OFFICE, 'orders', 'or', ask('one'))
    // seq.json says 2, the line never made it.
    sys.files.set(SEQ, '{"n":2}')

    expect((await appendOutbox(sys, OFFICE, 'orders', 'or', ask('three'))).id).toBe('or3')
  })
})

// ---------------------------------------------------------------------------------------------------------------

describe('readOutbox (the owner\'s envelopes of the given days)', () => {
  test('today and yesterday, oldest first, in file order', async () => {
    const sys = fakeSys({
      files: {
        [BOX + '2026-11-08.jsonl']: line('or1', 'too old'),
        [BOX + '2026-11-09.jsonl']: line('or2', 'yesterday a') + line('or3', 'yesterday b'),
        [TODAY]: line('or4', 'today a') + line('or5', 'today b', { work: 'W-1', re: 'pa1' }),
        [BOX + '2026-11-11.jsonl']: line('or6', 'tomorrow'),
      },
    })

    expect(await readOutbox(sys, OFFICE, 'orders', ['2026-11-09', DAY])).toEqual([
      env('or2', 'yesterday a'),
      env('or3', 'yesterday b'),
      env('or4', 'today a'),
      env('or5', 'today b', { work: 'W-1', re: 'pa1' }),
    ])
  })

  test('the days come out in calendar order however they are given, each once', async () => {
    const sys = fakeSys({ files: { [BOX + '2026-11-09.jsonl']: line('or1') + line('or2'), [TODAY]: line('or3') } })

    expect((await readOutbox(sys, OFFICE, 'orders', [DAY, '2026-11-09'])).map(envelope => envelope.id)).toEqual(['or1', 'or2', 'or3'])
    expect((await readOutbox(sys, OFFICE, 'orders', [DAY, '2026-11-09', DAY])).map(envelope => envelope.id)).toEqual(['or1', 'or2', 'or3'])
    expect((await readOutbox(sys, OFFICE, 'orders', [DAY])).map(envelope => envelope.id)).toEqual(['or3'])
  })

  test('only complete lines that are envelopes; a trailing fragment is ignored', async () => {
    const sys = fakeSys({
      files: {
        [TODAY]:
          line('or1', 'one') + '\n' + 'garbage\n' + '{"id":"or2"}\n' + '[1,2]\n' + line('or3', 'three') + '{"id":"or4","n":4,"ts":1,"from":"orders","to":"x","kind":"tell","text":"half',
      },
    })

    expect(await readOutbox(sys, OFFICE, 'orders', [DAY])).toEqual([env('or1', 'one'), env('or3', 'three')])
    // Reading for a send logs nothing: the office's scan is where a bad line is reported.
    expect(sys.logs).toEqual([])
  })

  test('a line without its counter, or whose id is not its tag and counter, is no envelope', async () => {
    const sys = fakeSys({
      files: {
        [TODAY]:
          line('or1') +
          '{"id":"or2","ts":1,"from":"orders","to":"payments","kind":"tell","text":"no n"}\n' +
          line('or3', 'n says 4', { n: 4 }) +
          line('or5', 'n as text', { n: '5' }) +
          line('or6', 'zero', { n: 0 }) +
          line('or7', 'id is a number', { id: '7' }) +
          line('or8', 'tag with a digit', { id: 'o1r8' }) +
          line('or9'),
      },
    })

    expect((await readOutbox(sys, OFFICE, 'orders', [DAY])).map(envelope => envelope.id)).toEqual(['or1', 'or9'])
  })

  test('`from` is the owner, as at ingest', async () => {
    const sys = fakeSys({ files: { [TODAY]: line('or1', 'mine') + line('or2', 'claims to be the manager', { from: 'manager' }) + line('or3', 'no from at all', { from: undefined }) } })

    expect((await readOutbox(sys, OFFICE, 'orders', [DAY])).map(envelope => envelope.from)).toEqual(['orders', 'orders', 'orders'])
  })

  test('no file, no days, another owner: nothing', async () => {
    const sys = fakeSys({ files: { [TODAY]: line('or1') } })

    expect(await readOutbox(sys, OFFICE, 'orders', ['2026-11-09'])).toEqual([])
    expect(await readOutbox(sys, OFFICE, 'orders', [])).toEqual([])
    expect(await readOutbox(sys, OFFICE, 'payments', [DAY])).toEqual([])
    expect(await readOutbox(fakeSys(), OFFICE, 'orders', ['2026-11-09', DAY])).toEqual([])
  })
})

// ---------------------------------------------------------------------------------------------------------------

describe('scanOutbox (PROTOCOL 5 Ingest)', () => {
  const KEY = 'orders/2026-11-10'
  const ids = (found: { envelopes: Envelope[] }): string[] => found.envelopes.map(envelope => envelope.id)

  test('a first scan takes everything and answers the new sizes; with them a second scan reads nothing', async () => {
    const sys = fakeSys()

    await appendOutbox(sys, OFFICE, 'orders', 'or', ask('one'))
    await appendOutbox(sys, OFFICE, 'orders', 'or', ask('two'))

    const size = (sys.files.get(TODAY) ?? '').length
    const first = await scanOutbox(sys, OFFICE, 'orders', 0, {})

    expect(ids(first)).toEqual(['or1', 'or2'])
    expect(first.envelopes.map(envelope => envelope.n)).toEqual([1, 2])
    expect(first.sizes).toEqual({ [KEY]: size })

    // The caller keeps the cursor (ledger.seq) and the sizes; with them the file is not even opened.
    let reads = 0

    sys.onRead((_path, stored) => {
      reads++

      return stored
    })

    expect(await scanOutbox(sys, OFFICE, 'orders', 2, first.sizes)).toEqual({ envelopes: [], sizes: { [KEY]: size } })
    expect(reads).toBe(0)
  })

  test('every envelope whose n is above the owner\'s cursor, in file order', async () => {
    const sys = fakeSys({ files: { [TODAY]: line('or1') + line('or2') + line('or3') + line('or4') } })

    expect(ids(await scanOutbox(sys, OFFICE, 'orders', 2, {}))).toEqual(['or3', 'or4'])
    expect(ids(await scanOutbox(sys, OFFICE, 'orders', 0, {}))).toEqual(['or1', 'or2', 'or3', 'or4'])
    expect(ids(await scanOutbox(sys, OFFICE, 'orders', 3, { [KEY]: 10 }))).toEqual(['or4'])

    // Nothing above the cursor: nothing taken, the size is remembered all the same.
    const none = await scanOutbox(sys, OFFICE, 'orders', 4, {})

    expect(none.envelopes).toEqual([])
    expect(none.sizes).toEqual({ [KEY]: (sys.files.get(TODAY) ?? '').length })
    expect((await scanOutbox(sys, OFFICE, 'orders', 99, {})).envelopes).toEqual([])
  })

  test('a day file is read when its size differs from the size on record; no record = changed', async () => {
    const text = line('or1') + line('or2')
    const sys = fakeSys({ files: { [TODAY]: text } })

    // The same size: not read, even with a cursor behind — the size says nothing changed since the caller last looked.
    expect((await scanOutbox(sys, OFFICE, 'orders', 1, { [KEY]: text.length })).envelopes).toEqual([])
    // Larger or smaller on record, no record, or a record of another owner's file: read.
    expect(ids(await scanOutbox(sys, OFFICE, 'orders', 1, { [KEY]: text.length + 1 }))).toEqual(['or2'])
    expect(ids(await scanOutbox(sys, OFFICE, 'orders', 1, { [KEY]: text.length - 1 }))).toEqual(['or2'])
    expect(ids(await scanOutbox(sys, OFFICE, 'orders', 1, {}))).toEqual(['or2'])
    expect(ids(await scanOutbox(sys, OFFICE, 'orders', 1, { 'payments/2026-11-10': text.length }))).toEqual(['or2'])
  })

  test('every day file of the owner counts, however old: a tail written before a long downtime is not lost', async () => {
    // Friday evening the office took one line and went away. A member session opened by hand wrote `or2` after that.
    const friday = line('or1') + line('or2', 'sent while the office was away')
    const sys = fakeSys({ files: { [BOX + '2026-11-06.jsonl']: friday, [BOX + '2026-11-09.jsonl']: line('or3') }, now: Date.UTC(2026, 10, 20, 9, 0, 0) })
    const monday = await scanOutbox(sys, OFFICE, 'orders', 1, { 'orders/2026-11-06': line('or1').length })

    expect(ids(monday)).toEqual(['or2', 'or3'])
    expect(monday.sizes).toEqual({ 'orders/2026-11-06': friday.length, 'orders/2026-11-09': line('or3').length })

    // Taken and recorded: nothing is read again.
    expect(await scanOutbox(sys, OFFICE, 'orders', 3, monday.sizes)).toEqual({ envelopes: [], sizes: monday.sizes })
  })

  test('several changed day files: oldest day first, each in file order', async () => {
    const sys = fakeSys({
      files: {
        [BOX + '2026-12-30.jsonl']: line('or1') + line('or2'),
        [BOX + '2026-12-31.jsonl']: line('or3'),
        [BOX + '2027-01-01.jsonl']: line('or4') + line('or5'),
      },
    })
    const found = await scanOutbox(sys, OFFICE, 'orders', 1, {})

    expect(ids(found)).toEqual(['or2', 'or3', 'or4', 'or5'])
    expect(Object.keys(found.sizes).sort()).toEqual(['orders/2026-12-30', 'orders/2026-12-31', 'orders/2027-01-01'])
  })

  test('only day files count: seq.json, other names and folders are left alone', async () => {
    const sys = fakeSys({
      files: {
        [TODAY]: line('or1'),
        [SEQ]: '{"n":6}',
        [BOX + 'notes.jsonl']: line('or7'),
        [BOX + '2026-11-10.jsonl.bak']: line('or8'),
        [BOX + '2026-11-1.jsonl']: line('or9'),
        [BOX + 'old/2026-11-09.jsonl']: line('or10'),
        [BOX + '2026-11-09.jsonl/inner.txt']: 'a folder named like a day file',
      },
    })
    const found = await scanOutbox(sys, OFFICE, 'orders', 0, {})

    expect(ids(found)).toEqual(['or1'])
    expect(found.sizes).toEqual({ [KEY]: line('or1').length })
  })

  test('JSONL: only lines that end in a line end count — a half-written last line waits for its end', async () => {
    const whole = line('or1') + line('or2')
    const sys = fakeSys({ files: { [TODAY]: whole.slice(0, -20) } })
    const early = await scanOutbox(sys, OFFICE, 'orders', 0, {})

    expect(early).toEqual({ envelopes: [env('or1')], sizes: { [KEY]: whole.length - 20 } })

    // Nothing changed: not read again.
    expect((await scanOutbox(sys, OFFICE, 'orders', 1, early.sizes)).envelopes).toEqual([])

    // The writer got to the end of its line.
    sys.files.set(TODAY, whole)

    const later = await scanOutbox(sys, OFFICE, 'orders', 1, early.sizes)

    expect(ids(later)).toEqual(['or2'])
    expect(later.sizes).toEqual({ [KEY]: whole.length })
  })

  test('a file with only a fragment gives nothing, and its size is remembered', async () => {
    const sys = fakeSys({ files: { [TODAY]: '{"id":"or1","ts"' } })

    expect(await scanOutbox(sys, OFFICE, 'orders', 0, {})).toEqual({ envelopes: [], sizes: { [KEY]: 16 } })
  })

  test('a day file cut short by a dead writer hides nothing: the cursor is n, not a line count', async () => {
    const sys = fakeSys()

    for (const text of ['one', 'two', 'three']) await appendOutbox(sys, OFFICE, 'orders', 'or', ask(text))

    const taken = await scanOutbox(sys, OFFICE, 'orders', 0, {})

    expect(ids(taken)).toEqual(['or1', 'or2', 'or3'])

    // The writer of `or4` was killed inside its write: the file is a prefix and a fragment. seq.json was already at 4.
    const full = sys.files.get(TODAY) ?? ''

    sys.files.set(TODAY, full.slice(0, full.indexOf('\n') + 1) + '{"id":"or4","n":4,"ts"')
    sys.files.set(SEQ, '{"n":4}')

    const cut = await scanOutbox(sys, OFFICE, 'orders', 3, taken.sizes)

    expect(cut.envelopes).toEqual([])

    // The next send drops the fragment. Its line is the second of the file now, below the old count of three.
    const next = await appendOutbox(sys, OFFICE, 'orders', 'or', ask('after the crash'))

    expect(next.id).toBe('or5')
    expect(ids(await scanOutbox(sys, OFFICE, 'orders', 3, cut.sizes))).toEqual(['or5'])
  })

  test('an unparsable complete line is skipped and logged once', async () => {
    const sys = fakeSys({ files: { [TODAY]: line('or1') + '{"id":"or2","n":2,"ts":\n' + line('or3') + '{"id":"or4"}\n' + '"text"\n' + line('or6') } })
    const found = await scanOutbox(sys, OFFICE, 'orders', 0, {})

    expect(ids(found)).toEqual(['or1', 'or3', 'or6'])
    expect(sys.logs).toEqual([
      'outbox orders/2026-11-10 line 2 is not an envelope; skipped',
      'outbox orders/2026-11-10 line 4 is not an envelope; skipped',
      'outbox orders/2026-11-10 line 5 is not an envelope; skipped',
    ])

    // The file grows and is read again from its start: the three lines are met again and not logged again.
    sys.files.set(TODAY, (sys.files.get(TODAY) ?? '') + line('or7') + 'another bad one\n')

    const next = await scanOutbox(sys, OFFICE, 'orders', 6, found.sizes)

    expect(ids(next)).toEqual(['or7'])
    expect(sys.logs).toHaveLength(4)
    expect(sys.logs[3]).toBe('outbox orders/2026-11-10 line 8 is not an envelope; skipped')

    await scanOutbox(sys, OFFICE, 'orders', 7, {})
    expect(sys.logs).toHaveLength(4)
  })

  test('what was logged belongs to one Sys and one file', async () => {
    const files = { [TODAY]: 'bad\n', [BOX + '2026-11-09.jsonl']: 'bad\n', '/Users/b/crew/shop/.crew/outbox/payments/2026-11-10.jsonl': 'bad\n' }
    const first = fakeSys({ files })
    const second = fakeSys({ files })

    await scanOutbox(first, OFFICE, 'orders', 0, {})
    await scanOutbox(first, OFFICE, 'payments', 0, {})
    await scanOutbox(second, OFFICE, 'orders', 0, {})

    expect(first.logs).toEqual([
      'outbox orders/2026-11-09 line 1 is not an envelope; skipped',
      'outbox orders/2026-11-10 line 1 is not an envelope; skipped',
      'outbox payments/2026-11-10 line 1 is not an envelope; skipped',
    ])
    expect(second.logs).toHaveLength(2)
  })

  test('step 1: `from` is the owner of the folder, whatever the line says', async () => {
    const sys = fakeSys({
      files: {
        [TODAY]:
          line('or1', 'an order nobody gave', { from: 'manager', kind: 'order', to: 'payments', work: 'W-1' }) +
          line('or2', 'as the boss', { from: 'boss', kind: 'say' }) +
          line('or3', 'auto proves nothing here', { from: 'office', auto: true }) +
          line('or4', 'no from', { from: undefined }) +
          line('or5', 'from of another type', { from: 7 }),
      },
    })
    const found = await scanOutbox(sys, OFFICE, 'orders', 0, {})

    expect(found.envelopes.map(envelope => envelope.from)).toEqual(['orders', 'orders', 'orders', 'orders', 'orders'])
    // The rest of the line is as written: rules 1–3 are re-checked by the caller against the true sender.
    expect(found.envelopes[0]).toEqual({ id: 'or1', n: 1, ts: NOON, from: 'orders', to: 'payments', kind: 'order', text: 'an order nobody gave', work: 'W-1' })
    // `auto` and `urgent` are the office's marks: on a line of any other outbox they are not read. With `auto` the
    // ingest re-check would measure no text.
    expect(found.envelopes[2]).toEqual({ id: 'or3', n: 3, ts: NOON, from: 'orders', to: 'payments', kind: 'tell', text: 'auto proves nothing here' })
    expect(sys.logs).toEqual([])

    // The manager's and the boss's folders follow the same rule.
    const others = fakeSys({
      files: {
        '/Users/b/crew/shop/.crew/outbox/manager/2026-11-10.jsonl': line('m1', 'x', { from: 'boss', to: 'orders' }),
        '/Users/b/crew/shop/.crew/outbox/boss/2026-11-10.jsonl': line('b1', 'x', { from: 'manager', to: 'orders', kind: 'say' }),
      },
    })

    expect((await scanOutbox(others, OFFICE, 'manager', 0, {})).envelopes[0]?.from).toBe('manager')
    expect((await scanOutbox(others, OFFICE, 'boss', 0, {})).envelopes[0]?.from).toBe('boss')
  })

  test('step 1: `auto` and `urgent` count only in the office folder, for a reader and for a writer', async () => {
    const sys = fakeSys({
      files: {
        [TODAY]: line('or1', 'my own answer to the boss', { kind: 'answer', to: 'boss', re: 'b1', auto: true }) + line('or2', 'look at this now', { kind: 'notice', to: 'manager', urgent: true, auto: true }),
        '/Users/b/crew/shop/.crew/outbox/manager/2026-11-10.jsonl': line('m1', 'x', { from: 'manager', to: 'orders', auto: true, urgent: true }),
        '/Users/b/crew/shop/.crew/outbox/office/2026-11-10.jsonl': line('o1', 'payments cannot run', { from: 'office', to: 'manager', kind: 'notice', urgent: true }) + line('o2', 'stopped', { from: 'orders', to: 'manager', kind: 'report', auto: true }),
      },
    })
    const marks = (envelopes: Envelope[]): [string, boolean, boolean][] => envelopes.map(envelope => [envelope.id, 'auto' in envelope, 'urgent' in envelope])

    expect(marks((await scanOutbox(sys, OFFICE, 'orders', 0, {})).envelopes)).toEqual([['or1', false, false], ['or2', false, false]])
    expect(marks(await readOutbox(sys, OFFICE, 'orders', [DAY]))).toEqual([['or1', false, false], ['or2', false, false]])
    expect(marks((await scanOutbox(sys, OFFICE, 'manager', 0, {})).envelopes)).toEqual([['m1', false, false]])
    expect(marks((await scanOutbox(sys, OFFICE, 'office', 0, {})).envelopes)).toEqual([['o1', false, true], ['o2', true, false]])

    // A writer cannot put them on a line of a seat's outbox either.
    const written = await appendOutbox(sys, OFFICE, 'orders', 'or', { from: 'orders', to: 'manager', kind: 'notice', text: 'x', auto: true, urgent: true })

    expect(marks([written])).toEqual([['or3', false, false]])
    expect(sys.files.get(TODAY)?.trimEnd().split('\n').pop()).toBe(JSON.stringify(written))
  })

  test('step 1: only in the office folder may a line name another seat, and only with auto', async () => {
    const sys = fakeSys({
      files: {
        '/Users/b/crew/shop/.crew/outbox/office/2026-11-10.jsonl':
          line('o1', 'no answer from payments', { from: 'payments', to: 'orders', kind: 'reply', re: 'or7', auto: true }) +
          line('o2', 'named without auto', { from: 'payments', to: 'orders' }) +
          line('o3', 'auto that is not true', { from: 'payments', to: 'orders', auto: 'yes' }) +
          line('o4', 'report on W-1', { from: 'office', to: 'orders', kind: 'nudge' }) +
          line('o5', 'auto with no name', { from: undefined, to: 'orders', auto: true }),
      },
    })
    const found = await scanOutbox(sys, OFFICE, 'office', 0, {})

    expect(found.envelopes.map(envelope => [envelope.id, envelope.from, envelope.auto === true])).toEqual([
      ['o1', 'payments', true],
      ['o2', 'office', false],
      ['o3', 'office', false],
      ['o4', 'office', false],
      ['o5', 'office', true],
    ])
  })

  test('the cursor moves with every envelope taken: one n is taken once, a lower one never', async () => {
    const sys = fakeSys({ files: { [TODAY]: line('or1') + line('or2', 'first') + line('or2', 'the same number again') + line('or1', 'older than what was taken') + line('or3') } })
    const found = await scanOutbox(sys, OFFICE, 'orders', 0, {})

    expect(found.envelopes.map(envelope => [envelope.id, envelope.text])).toEqual([
      ['or1', 'hello'],
      ['or2', 'first'],
      ['or3', 'hello'],
    ])
    // Lines at or below the cursor are mail already taken: no word in the log.
    expect(sys.logs).toEqual([])
  })

  test('what appendOutbox writes is what scanOutbox takes, across a UTC day change', async () => {
    const sys = fakeSys({ now: Date.UTC(2026, 10, 10, 23, 59, 59) })
    const sent = [await appendOutbox(sys, OFFICE, 'orders', 'or', ask('before midnight'))]
    const first = await scanOutbox(sys, OFFICE, 'orders', 0, {})

    expect(first.envelopes).toEqual(sent)

    sys.clock.now = Date.UTC(2026, 10, 11, 0, 0, 0)
    sent.push(await appendOutbox(sys, OFFICE, 'orders', 'or', ask('after midnight')))
    sys.clock.now = Date.UTC(2026, 10, 10, 23, 59, 59)

    // The reader's own day does not matter: it has none. The file of the 10th did not change and is not read.
    const asked: string[] = []

    sys.onRead((path, stored) => {
      asked.push(path)

      return stored
    })

    const second = await scanOutbox(sys, OFFICE, 'orders', 1, first.sizes)

    expect(second.envelopes).toEqual([sent[1]])
    expect(asked).toEqual([BOX + '2026-11-11.jsonl'])
    expect(Object.keys(second.sizes)).toEqual(['orders/2026-11-10', 'orders/2026-11-11'])
  })

  test('no outbox, another owner: nothing, and the sizes as they were', async () => {
    expect(await scanOutbox(fakeSys(), OFFICE, 'orders', 0, {})).toEqual({ envelopes: [], sizes: {} })

    const sys = fakeSys({ files: { [TODAY]: line('or1') } })

    expect(await scanOutbox(sys, OFFICE, 'payments', 0, { 'orders/2026-11-10': 5 })).toEqual({ envelopes: [], sizes: { 'orders/2026-11-10': 5 } })
  })

  test('a file that cannot be read keeps its old size on record, so the next scan tries again', async () => {
    const sys = fakeSys({ files: { [BOX + '2026-11-09.jsonl']: line('or1'), [TODAY]: line('or2') } })

    sys.onRead((path, stored) => (path === TODAY ? undefined : stored))

    const blind = await scanOutbox(sys, OFFICE, 'orders', 0, { [KEY]: 3 })

    expect(ids(blind)).toEqual(['or1'])
    expect(blind.sizes).toEqual({ [KEY]: 3, 'orders/2026-11-09': line('or1').length })

    sys.onRead((_path, stored) => stored)

    expect(ids(await scanOutbox(sys, OFFICE, 'orders', 1, blind.sizes))).toEqual(['or2'])
  })

  test('a Windows office', async () => {
    const sys = fakeSys()

    await appendOutbox(sys, WIN_OFFICE, 'orders', 'or', ask('one'))

    const found = await scanOutbox(sys, 'c:/users/b/crew/shop', 'orders', 0, {})

    expect(ids(found)).toEqual(['or1'])
    expect(Object.keys(found.sizes)).toEqual(['orders/2026-11-10'])
  })

  test('it changes neither argument, and carries every other entry of the sizes over', async () => {
    const sys = fakeSys({ files: { [TODAY]: line('or1') } })
    const sizes = { 'orders/2026-11-09': 100, 'payments/2026-11-10': 7, 'card:orders.json': 1794.5 }
    const found = await scanOutbox(sys, OFFICE, 'orders', 0, sizes)

    expect(sizes).toEqual({ 'orders/2026-11-09': 100, 'payments/2026-11-10': 7, 'card:orders.json': 1794.5 })
    expect(found.sizes).toEqual({ ...sizes, [KEY]: line('or1').length })
    expect(found.sizes === sizes).toBe(false)
  })
})

// ---------------------------------------------------------------------------------------------------------------

describe('the spend log (.crew/spend/<YYYY-MM>.jsonl, written by the office alone)', () => {
  const NOV = '/Users/b/crew/shop/.crew/spend/2026-11.jsonl'
  const NOV_2 = '/Users/b/crew/shop/.crew/spend/2026-11.2.jsonl'
  const NOV_3 = '/Users/b/crew/shop/.crew/spend/2026-11.3.jsonl'
  const DEC = '/Users/b/crew/shop/.crew/spend/2026-12.jsonl'
  const OCT = '/Users/b/crew/shop/.crew/spend/2026-10.jsonl'
  /** One byte more than a file may hold before the month goes on in the next one. */
  const FULL = 3 * 1024 * 1024 + 1

  const spent = (seat: string, usd: number, more: Partial<SpendLine> = {}): SpendLine => ({ ts: NOON, seat, kind: 'run', works: [], model: 'claude-haiku-5-5', in: 100, out: 10, usd, ...more })
  const linesOf = async (sys: Sys, month?: string): Promise<SpendLine[]> => {
    const read = await readSpend(sys, OFFICE, month)

    if ('unreadable' in read) throw new Error(`unreadable: ${read.unreadable}`)

    return read.lines
  }

  test('a line as the office writes it: the fields of the type in one fixed order, the cost at full precision', async () => {
    const sys = fakeSys()

    await appendSpend(sys, OFFICE, '2026-11', [{ usd: 0.0062, out: 15_494, in: 447_375, model: 'claude-haiku-5-5', works: ['W-1'], kind: 'run', seat: 'orders', ts: 1_794_306_785_479 }])

    expect(sys.files.get(NOV)).toBe('{"ts":1794306785479,"seat":"orders","kind":"run","works":["W-1"],"model":"claude-haiku-5-5","in":447375,"out":15494,"usd":0.0062}\n')

    // A cost far below a cent is written as it is: figures are rounded where they are shown.
    await appendSpend(sys, OFFICE, '2026-11', [spent('orders', 0.00049004)])

    expect((sys.files.get(NOV) ?? '').split('\n')[1]).toBe(`{"ts":${NOON},"seat":"orders","kind":"run","works":[],"model":"claude-haiku-5-5","in":100,"out":10,"usd":0.00049004}`)
    expect([...sys.files.keys()]).toEqual([NOV])
  })

  test('lines are added after the ones that are there, several in one write; each month has its own file', async () => {
    const fake = fakeSys()
    const { sys, order } = watchWrites(fake)

    await appendSpend(sys, OFFICE, '2026-11', [spent('orders', 0.01)])
    await appendSpend(sys, OFFICE, '2026-11', [spent('orders', 0.02, { kind: 'compact' }), spent('orders', 0.5, { kind: 'unseen', model: '' })])
    await appendSpend(sys, OFFICE, '2026-12', [spent('manager', 0.25, { kind: 'turn' })])

    expect(order).toEqual([NOV, NOV, DEC])
    expect((await linesOf(fake, '2026-11')).map(line => `${line.kind} ${line.usd}`)).toEqual(['run 0.01', 'compact 0.02', 'unseen 0.5'])
    expect((await linesOf(fake, '2026-12')).map(line => `${line.seat} ${line.kind}`)).toEqual(['manager turn'])
    // Nothing to write is no write.
    await appendSpend(sys, OFFICE, '2026-11', [])
    expect(order).toHaveLength(3)
  })

  test('writers in one process take turns: no line is lost when several are booked at once', async () => {
    const sys = fakeSys()

    await Promise.all(Array.from({ length: 12 }, (_, n) => appendSpend(sys, OFFICE, '2026-11', [spent('orders', n)])))

    expect((await linesOf(sys, '2026-11')).map(line => line.usd)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
  })

  test('a fragment a dead writer left is dropped, never added to', async () => {
    const whole = JSON.stringify(spent('orders', 0.01)) + '\n'
    const sys = fakeSys({ files: { [NOV]: whole + '{"ts":17943067,"seat":"ord' } })

    await appendSpend(sys, OFFICE, '2026-11', [spent('payments', 0.02)])

    expect(sys.files.get(NOV)).toBe(whole + JSON.stringify(spent('payments', 0.02)) + '\n')
  })

  test('a file that is there and cannot be read is never written over: the line is refused', async () => {
    const whole = JSON.stringify(spent('orders', 0.01)) + '\n'
    const sys = fakeSys({ files: { [NOV]: whole } })

    sys.onRead((path, stored) => (path === NOV ? undefined : stored))

    await expect(appendSpend(sys, OFFICE, '2026-11', [spent('payments', 0.02)])).rejects.toThrow(`Could not read ${NOV}; the spend was not recorded.`)
    expect(sys.files.get(NOV)).toBe(whole)

    // Readable again: the next line goes after what was there.
    sys.onRead((_path, stored) => stored)
    await appendSpend(sys, OFFICE, '2026-11', [spent('payments', 0.03)])

    expect((await linesOf(sys, '2026-11')).map(line => line.usd)).toEqual([0.01, 0.03])
  })

  test('a folder that cannot be listed is not an empty one: a file that is there and cannot be read is not written over, whatever the listing says', async () => {
    const fake = fakeSys()

    for (let n = 1; n <= 5; n++) await appendSpend(fake, OFFICE, '2026-11', [spent('orders', n)])

    const before = fake.files.get(NOV)
    const looked: string[] = []
    // As src/io/sys.ts answers when the engine refuses both calls for a moment: an empty listing, a read of nothing.
    const dim: Sys = {
      ...fake,
      list: async () => [],
      read: async () => undefined,
      real: async path => {
        looked.push(path)

        return fake.real(path)
      },
    }

    await expect(appendSpend(dim, OFFICE, '2026-11', [spent('orders', 6)])).rejects.toThrow(`Could not read ${NOV}; the spend was not recorded.`)
    expect(fake.files.get(NOV)).toBe(before)
    expect((await linesOf(fake, '2026-11')).map(line => line.usd)).toEqual([1, 2, 3, 4, 5])

    // A month that has no file is begun all the same: one look at where its file would be.
    looked.length = 0
    await appendSpend(dim, OFFICE, '2026-12', [spent('orders', 7)])
    expect(fake.files.get(DEC)).toBe(JSON.stringify(spent('orders', 7)) + '\n')
    expect(looked).toEqual([DEC])

    // Where the read answers, nothing more is asked: a listing that failed alone loses no line.
    looked.length = 0
    await appendSpend({ ...dim, read: fake.read }, OFFICE, '2026-11', [spent('orders', 6)])
    expect((await linesOf(fake, '2026-11')).map(line => line.usd)).toEqual([1, 2, 3, 4, 5, 6])
    expect(looked).toEqual([])
  })

  test('a failed write fails that line alone; the next one goes through', async () => {
    const sys = fakeSys()
    let failing = true
    const flaky: Sys = {
      ...sys,
      write: async (path, text) => {
        if (failing) throw new Error('ENOSPC: no space left on device')

        await sys.write(path, text)
      },
    }

    await expect(appendSpend(flaky, OFFICE, '2026-11', [spent('orders', 0.01)])).rejects.toThrow('ENOSPC')

    failing = false
    await appendSpend(flaky, OFFICE, '2026-11', [spent('orders', 0.02)])

    expect((await linesOf(sys, '2026-11')).map(line => line.usd)).toEqual([0.02])
  })

  test('a month’s file that is full is continued in the next one, which is not read to be begun', async () => {
    const fake = fakeSys({ files: { [NOV]: JSON.stringify(spent('orders', 0.01)) + '\n' + ' '.repeat(FULL) } })
    const read: string[] = []

    fake.onRead((path, stored) => {
      read.push(path)

      return stored
    })

    await appendSpend(fake, OFFICE, '2026-11', [spent('orders', 0.02)])

    // Past 3 MiB a file is close to what the engine refuses to read or write at all (4 MiB).
    expect(read).toEqual([])
    expect(fake.files.get(NOV_2)).toBe(JSON.stringify(spent('orders', 0.02)) + '\n')
    expect((fake.files.get(NOV) ?? '').length).toBeGreaterThan(FULL)

    // The newest file of the month is the one that grows.
    await appendSpend(fake, OFFICE, '2026-11', [spent('orders', 0.03)])

    expect(read).toEqual([NOV_2])
    expect(fake.files.get(NOV_2)).toBe(JSON.stringify(spent('orders', 0.02)) + '\n' + JSON.stringify(spent('orders', 0.03)) + '\n')
    expect(fake.files.has(NOV_3)).toBe(false)

    // And when that one is full, the third.
    fake.files.set(NOV_2, (fake.files.get(NOV_2) ?? '') + ' '.repeat(FULL))
    await appendSpend(fake, OFFICE, '2026-11', [spent('orders', 0.04)])

    expect(fake.files.get(NOV_3)).toBe(JSON.stringify(spent('orders', 0.04)) + '\n')
  })

  test('a file at the limit is not full yet: the limit is passed, not reached', async () => {
    const line = JSON.stringify(spent('orders', 0.01)) + '\n'
    const sys = fakeSys({ files: { [NOV]: line + ' '.repeat(FULL - 1 - line.length) } })

    await appendSpend(sys, OFFICE, '2026-11', [spent('orders', 0.02)])

    expect(sys.files.has(NOV_2)).toBe(false)
  })

  test('a reader takes all of a month’s files in the order they were filled, and every month oldest first when none is named', async () => {
    const sys = fakeSys({
      files: {
        [DEC]: JSON.stringify(spent('orders', 5)) + '\n',
        [NOV_3]: JSON.stringify(spent('orders', 3)) + '\n',
        [NOV]: JSON.stringify(spent('orders', 1)) + '\n',
        '/Users/b/crew/shop/.crew/spend/2026-11.10.jsonl': JSON.stringify(spent('orders', 4)) + '\n',
        [NOV_2]: JSON.stringify(spent('orders', 2)) + '\n',
        [OCT]: JSON.stringify(spent('orders', 0.5)) + '\n',
        // Not the log's: a note somebody left, a file of another shape, a folder.
        '/Users/b/crew/shop/.crew/spend/notes.txt': 'x',
        '/Users/b/crew/shop/.crew/spend/2026-11.jsonl.bak': JSON.stringify(spent('orders', 99)) + '\n',
        '/Users/b/crew/shop/.crew/spend/2026-11.x.jsonl': JSON.stringify(spent('orders', 99)) + '\n',
        // A month's first file has no number: these two are nobody's.
        '/Users/b/crew/shop/.crew/spend/2026-11.1.jsonl': JSON.stringify(spent('orders', 99)) + '\n',
        '/Users/b/crew/shop/.crew/spend/2026-11.02.jsonl': JSON.stringify(spent('orders', 99)) + '\n',
        '/Users/b/crew/shop/.crew/spend/2026-11/2026-11.jsonl': JSON.stringify(spent('orders', 99)) + '\n',
      },
    })

    // By number, not by name: the tenth file comes after the third.
    expect((await linesOf(sys, '2026-11')).map(line => line.usd)).toEqual([1, 2, 3, 4])
    expect((await linesOf(sys, '2026-10')).map(line => line.usd)).toEqual([0.5])
    expect((await linesOf(sys)).map(line => line.usd)).toEqual([0.5, 1, 2, 3, 4, 5])
    // A month with no file, an office with no log.
    expect(await linesOf(sys, '2026-09')).toEqual([])
    expect(await linesOf(fakeSys())).toEqual([])
  })

  test('only complete lines that are spend lines count; a field of the wrong type takes its zero', async () => {
    const sys = fakeSys({
      files: {
        [NOV]: [
          JSON.stringify(spent('orders', 0.01, { works: ['W-1'] })),
          'not json',
          '{"ts":1,"seat":"orders","kind":"gift","usd":5}',
          '{"ts":1,"kind":"run","usd":5}',
          '{"seat":"orders","kind":"run","usd":5}',
          '{"ts":2,"seat":"payments","kind":"unseen","works":"W-1","model":7,"in":"many","out":-4,"usd":-1,"extra":true}',
          '[]',
          '{"ts":3,"seat":"orders","kind":"run","usd":0.5',
        ].join('\n'),
      },
    })

    expect(await linesOf(sys, '2026-11')).toEqual([spent('orders', 0.01, { works: ['W-1'] }), { ts: 2, seat: 'payments', kind: 'unseen', works: [], model: '', in: 0, out: 0, usd: 0 }])
  })

  test('a file that is there and cannot be read is named: its figures are not known, which is not nothing spent', async () => {
    const sys = fakeSys({ files: { [NOV]: JSON.stringify(spent('orders', 1)) + '\n', [NOV_2]: JSON.stringify(spent('orders', 2)) + '\n', [OCT]: JSON.stringify(spent('orders', 3)) + '\n' } })

    sys.onRead((path, stored) => (path === NOV_2 ? undefined : stored))

    expect(await readSpend(sys, OFFICE, '2026-11')).toEqual({ unreadable: NOV_2 })
    expect(await readSpend(sys, OFFICE)).toEqual({ unreadable: NOV_2 })
    // Another month is not held up by it.
    expect(await readSpend(sys, OFFICE, '2026-10')).toEqual({ lines: [spent('orders', 3)] })
    // A file that is empty reads as empty, whatever the read answers.
    sys.files.set(NOV_2, '')
    expect(await readSpend(sys, OFFICE, '2026-11')).toEqual({ lines: [spent('orders', 1)] })
  })

  test('a month whose file is there while the folder’s listing shows none: the folder is named, and the month is not taken for one in which nothing was spent', async () => {
    const fake = fakeSys({ files: { [NOV]: JSON.stringify(spent('orders', 1)) + '\n', [NOV_2]: JSON.stringify(spent('orders', 2)) + '\n' } })
    const looked: string[] = []
    const blind: Sys = {
      ...fake,
      list: async () => [],
      real: async path => {
        looked.push(path)

        return fake.real(path)
      },
    }

    // Which files the month has is not known (it has two): reading the first alone would be half its spend.
    expect(await readSpend(blind, OFFICE, '2026-11')).toEqual({ unreadable: '/Users/b/crew/shop/.crew/spend' })
    expect(looked).toEqual([NOV])
    // A month that has no file reads as empty, with a listing that failed and with one that did not.
    expect(await readSpend(blind, OFFICE, '2026-10')).toEqual({ lines: [] })
    expect(await readSpend(fake, OFFICE, '2026-10')).toEqual({ lines: [] })

    // A month the listing shows is read from the listing: nothing more is asked.
    looked.length = 0
    expect(await readSpend({ ...blind, list: fake.list }, OFFICE, '2026-11')).toEqual({ lines: [spent('orders', 1), spent('orders', 2)] })
    expect(looked).toEqual([])
  })

  test('a read waits for a write under way in the same office, so it never sees a file half rewritten', async () => {
    const fake = fakeSys({ files: { [NOV]: JSON.stringify(spent('orders', 1)) + '\n' } })
    let release = (): void => {}
    const held = new Promise<void>(resolve => {
      release = resolve
    })
    const slow: Sys = {
      ...fake,
      write: async (path, text) => {
        await held
        await fake.write(path, text)
      },
    }
    const writing = appendSpend(slow, OFFICE, '2026-11', [spent('orders', 2)])
    const reading = linesOf(slow, '2026-11')

    release()
    await writing

    expect((await reading).map(line => line.usd)).toEqual([1, 2])
  })

  test('a Windows office: the same file under its own separator, found under another spelling of the folder', async () => {
    const sys = fakeSys()

    await appendSpend(sys, WIN_OFFICE, '2026-11', [spent('orders', 0.01)])

    expect([...sys.files.keys()]).toEqual(['C:\\Users\\b\\crew\\shop\\.crew\\spend\\2026-11.jsonl'])
    expect(await readSpend(sys, 'C:/Users/b/crew/shop', '2026-11')).toEqual({ lines: [spent('orders', 0.01)] })
  })
})

describe('cards', () => {
  test('saveCard writes the json and the text colleagues read', async () => {
    const sys = fakeSys()
    const card = cardOf('orders', 'handles checkout and order state')

    await saveCard(sys, OFFICE, card)

    expect([...sys.files.keys()].sort()).toEqual(['/Users/b/crew/shop/cards/orders.json', '/Users/b/crew/shop/cards/orders.md'])
    expect(parseJson(sys.files.get('/Users/b/crew/shop/cards/orders.json'))).toEqual(card)
    expect(sys.files.get('/Users/b/crew/shop/cards/orders.md')).toBe(renderCard(card) + '\n')
    expect(sys.files.get('/Users/b/crew/shop/cards/orders.md')).toBe(
      'orders — handles checkout and order state\nstack: Go, Postgres\nowns:\n- orders table\nask me:\n- order states\n',
    )
  })

  test('loadCards answers the cards that exist, by seat', async () => {
    const sys = fakeSys()
    const orders = cardOf('orders', 'handles checkout and order state')
    const payments = cardOf('payments', 'talks to the bank')

    await saveCard(sys, OFFICE, orders)
    await saveCard(sys, OFFICE, payments)

    const cards = await loadCards(sys, OFFICE, ['orders', 'payments', 'search'])

    expect(cards).toEqual({ orders, payments })
    expect(Object.hasOwn(cards, 'search')).toBe(false)
    expect(await loadCards(sys, OFFICE, [])).toEqual({})
    expect(await loadCards(fakeSys(), OFFICE, ['orders'])).toEqual({})
  })

  test('a card that is not one is left out; a card caught half-written is read again', async () => {
    const sys = fakeSys()
    const orders = cardOf('orders', 'handles checkout and order state')

    await saveCard(sys, OFFICE, orders)
    sys.files.set('/Users/b/crew/shop/cards/payments.json', '{"name":"payments"')
    sys.files.set('/Users/b/crew/shop/cards/search.json', '{"name":"search","kind":"service"}')

    const reads = breakReads(sys, '/Users/b/crew/shop/cards/orders.json', 2, '{"name":"ord')

    expect(await loadCards(sys, OFFICE, ['orders', 'payments', 'search'])).toEqual({ orders })
    expect(reads.count()).toBe(3)
  })

  test('the file\'s place says whose card it is', async () => {
    const sys = fakeSys()

    // Copied by hand from another seat.
    sys.files.set('/Users/b/crew/shop/cards/payments.json', JSON.stringify(cardOf('orders', 'talks to the bank')))

    const cards = await loadCards(sys, OFFICE, ['payments'])

    expect(cards.payments?.name).toBe('payments')
    expect(cards.payments?.purpose).toBe('talks to the bank')
  })

  test('a seat named like a property of every object', async () => {
    const sys = fakeSys()
    const card = cardOf('constructor', 'builds things')

    await saveCard(sys, OFFICE, card)

    const cards = await loadCards(sys, OFFICE, ['constructor', 'tostring'])

    expect(Object.keys(cards)).toEqual(['constructor'])
    expect(cards.constructor).toEqual(card)
  })

  test('cards on a Windows office', async () => {
    const sys = fakeSys()
    const card = cardOf('orders', 'handles checkout and order state')

    await saveCard(sys, WIN_OFFICE, card)

    expect([...sys.files.keys()].sort()).toEqual(['C:\\Users\\b\\crew\\shop\\cards\\orders.json', 'C:\\Users\\b\\crew\\shop\\cards\\orders.md'])
    expect(await loadCards(sys, WIN_OFFICE, ['orders'])).toEqual({ orders: card })
  })
})

// ---------------------------------------------------------------------------------------------------------------

describe('readAttachment', () => {
  const files = {
    '/Users/b/crew/shop/work/W-3/contracts/orders.md': '# Orders contract\r\nPOST /orders\r\n',
    '/Users/b/crew/shop/ARCHITECTURE.md': 'x'.repeat(100),
    '/Users/b/crew/shopping/secret.md': 'next door',
    '/Users/b/crew/secret.md': 'above',
    '/etc/passwd': 'root',
  }

  test('an office-relative file, cleaned', async () => {
    const sys = fakeSys({ files })

    expect(await readAttachment(sys, OFFICE, 'work/W-3/contracts/orders.md', 12_000)).toBe('# Orders contract\nPOST /orders\n')
    expect(await readAttachment(sys, OFFICE, './work//W-3/x/../contracts/orders.md', 12_000)).toBe('# Orders contract\nPOST /orders\n')
    expect(await readAttachment(sys, OFFICE, 'work\\W-3\\contracts\\orders.md', 12_000)).toBe('# Orders contract\nPOST /orders\n')
  })

  test('cut at max chars', async () => {
    const sys = fakeSys({ files })

    expect(await readAttachment(sys, OFFICE, 'ARCHITECTURE.md', 100)).toBe('x'.repeat(100))
    expect(await readAttachment(sys, OFFICE, 'ARCHITECTURE.md', 40)).toBe('x'.repeat(38) + ' …')
    expect((await readAttachment(sys, OFFICE, 'ARCHITECTURE.md', 40))?.length).toBe(40)
  })

  test('a cap too small for the cut mark still holds: never more than max chars', async () => {
    const sys = fakeSys({ files })

    // `maxAttachChars` may be 0 in a crew file: an attachment then brings no text at all, not a lone ` …`.
    expect(await readAttachment(sys, OFFICE, 'ARCHITECTURE.md', 0)).toBe('')
    expect(await readAttachment(sys, OFFICE, 'ARCHITECTURE.md', 1)).toBe('x')
    expect(await readAttachment(sys, OFFICE, 'ARCHITECTURE.md', 2)).toBe(' …')
    expect(await readAttachment(sys, OFFICE, 'ARCHITECTURE.md', 3)).toBe('x …')
    expect(await readAttachment(sys, OFFICE, 'ARCHITECTURE.md', -5)).toBe('')
    // Missing stays missing, whatever the cap.
    expect(await readAttachment(sys, OFFICE, 'nothing.md', 0)).toBeUndefined()
  })

  test('a cut never leaves half a character', async () => {
    const sys = fakeSys({ files: { '/Users/b/crew/shop/notes.md': 'ab' + '😀'.repeat(10) } })
    const cut = await readAttachment(sys, OFFICE, 'notes.md', 7)

    // 5 units are kept: `ab`, one whole emoji, and the first half of the next, which goes.
    expect(cut).toBe('ab😀 …')
  })

  test('refuses ../ and whatever else leaves the office', async () => {
    const sys = fakeSys({ files })
    let reads = 0

    sys.onRead((_path, stored) => {
      reads++

      return stored
    })

    expect(await readAttachment(sys, OFFICE, '../secret.md', 12_000)).toBeUndefined()
    expect(await readAttachment(sys, OFFICE, '../shopping/secret.md', 12_000)).toBeUndefined()
    expect(await readAttachment(sys, OFFICE, 'work/../../secret.md', 12_000)).toBeUndefined()
    expect(await readAttachment(sys, OFFICE, 'work/W-3/../../../../../../etc/passwd', 12_000)).toBeUndefined()
    expect(await readAttachment(sys, OFFICE, '..\\secret.md', 12_000)).toBeUndefined()
    expect(await readAttachment(sys, OFFICE, '/etc/passwd', 12_000)).toBeUndefined()
    expect(await readAttachment(sys, OFFICE, '/Users/b/crew/shopping/secret.md', 12_000)).toBeUndefined()
    expect(await readAttachment(sys, OFFICE, '/Users/b/crew/shop/../secret.md', 12_000)).toBeUndefined()
    expect(await readAttachment(sys, OFFICE, '//server/share/secret.md', 12_000)).toBeUndefined()
    expect(await readAttachment(sys, OFFICE, 'C:\\Windows\\win.ini', 12_000)).toBeUndefined()
    // None of them was even opened.
    expect(reads).toBe(0)
  })

  test('an absolute path inside the office is fine', async () => {
    const sys = fakeSys({ files })

    expect(await readAttachment(sys, OFFICE, '/Users/b/crew/shop/ARCHITECTURE.md', 5)).toBe('xxx …')
    expect(await readAttachment(sys, OFFICE + '/', '/Users/b/crew/shop/work/../ARCHITECTURE.md', 5)).toBe('xxx …')
  })

  test('missing, a folder, the office itself, no name: undefined', async () => {
    const sys = fakeSys({ files })

    expect(await readAttachment(sys, OFFICE, 'work/W-3/contracts/payments.md', 12_000)).toBeUndefined()
    expect(await readAttachment(sys, OFFICE, 'work/W-3', 12_000)).toBeUndefined()
    expect(await readAttachment(sys, OFFICE, '.', 12_000)).toBeUndefined()
    expect(await readAttachment(sys, OFFICE, 'work/..', 12_000)).toBeUndefined()
    expect(await readAttachment(sys, OFFICE, '', 12_000)).toBeUndefined()
    expect(await readAttachment(sys, OFFICE, '  ', 12_000)).toBeUndefined()
  })

  test('a Windows office', async () => {
    const sys = fakeSys({
      files: {
        'C:\\Users\\b\\crew\\shop\\work\\W-3\\PLAN.md': 'the plan',
        'C:\\Users\\b\\crew\\secret.md': 'above',
        'C:\\Users\\b\\crew\\shop2\\secret.md': 'next door',
        'D:\\Users\\b\\crew\\shop\\secret.md': 'other drive',
      },
    })

    expect(await readAttachment(sys, WIN_OFFICE, 'work\\W-3\\PLAN.md', 12_000)).toBe('the plan')
    expect(await readAttachment(sys, WIN_OFFICE, 'work/W-3/PLAN.md', 12_000)).toBe('the plan')
    expect(await readAttachment(sys, WIN_OFFICE, 'WORK\\w-3\\plan.md', 12_000)).toBe('the plan')
    expect(await readAttachment(sys, WIN_OFFICE, 'c:/users/B/crew/shop/work/W-3/PLAN.md', 12_000)).toBe('the plan')
    expect(await readAttachment(sys, WIN_OFFICE, '..\\secret.md', 12_000)).toBeUndefined()
    expect(await readAttachment(sys, WIN_OFFICE, '..\\shop2\\secret.md', 12_000)).toBeUndefined()
    expect(await readAttachment(sys, WIN_OFFICE, 'C:\\Users\\b\\crew\\shop2\\secret.md', 12_000)).toBeUndefined()
    expect(await readAttachment(sys, WIN_OFFICE, 'D:\\Users\\b\\crew\\shop\\secret.md', 12_000)).toBeUndefined()
    expect(await readAttachment(sys, WIN_OFFICE, '\\\\server\\share\\secret.md', 12_000)).toBeUndefined()
    expect(await readAttachment(sys, WIN_OFFICE, '/etc/passwd', 12_000)).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------------------------------------------

describe('registry', () => {
  test('a seat: register, look up, forget', async () => {
    const sys = fakeSys()

    expect(await lookupSeat(sys, SID)).toBeUndefined()

    await registerSeat(sys, SID, OFFICE, 'manager')

    expect(sys.store.get(`seat:${SID}`)).toEqual({ office: OFFICE, seat: 'manager' })
    expect(await lookupSeat(sys, SID)).toEqual({ office: OFFICE, seat: 'manager' })
    expect(await lookupSeat(sys, '22222222-2222-4222-8222-222222222222')).toBeUndefined()

    // The same session takes another seat: one key, the last write stands.
    await registerSeat(sys, SID, WIN_OFFICE, 'orders')
    expect(await lookupSeat(sys, SID)).toEqual({ office: WIN_OFFICE, seat: 'orders' })

    await forgetSeat(sys, SID)

    // Its file goes with it: nothing stays of a conversation that holds no seat any more.
    expect(sys.store.has(`seat:${SID}`)).toBe(false)
    expect(await lookupSeat(sys, SID)).toBeUndefined()

    // Forgetting what was never there is fine.
    await forgetSeat(sys, 'never-registered')
    expect(await lookupSeat(sys, 'never-registered')).toBeUndefined()
  })

  test('a crew: register and look up', async () => {
    const sys = fakeSys()

    expect(await lookupCrew(sys, 'shop')).toBeUndefined()

    await registerCrew(sys, 'shop', OFFICE)
    await registerCrew(sys, 'blog', WIN_OFFICE)

    expect(sys.store.get('crew:shop')).toEqual({ office: OFFICE })
    expect(await lookupCrew(sys, 'shop')).toBe(OFFICE)
    expect(await lookupCrew(sys, 'blog')).toBe(WIN_OFFICE)
    expect(await lookupCrew(sys, 'Shop')).toBeUndefined()

    // A seat and a crew of the same name are two keys.
    await registerSeat(sys, 'shop', '/elsewhere', 'manager')
    expect(await lookupCrew(sys, 'shop')).toBe(OFFICE)
  })

  test('a stored value of another shape reads as not registered', async () => {
    const sys = fakeSys()

    for (const value of ['text', 7, [], { office: OFFICE }, { seat: 'orders' }, { office: 7, seat: 'orders' }, { office: '', seat: 'orders' }]) {
      sys.store.set(`seat:${SID}`, value)
      expect(await lookupSeat(sys, SID)).toBeUndefined()
    }

    for (const value of ['text', 7, [OFFICE], {}, { office: 7 }, { office: '' }, null]) {
      sys.store.set('crew:shop', value)
      expect(await lookupCrew(sys, 'shop')).toBeUndefined()
    }
  })

  test('a store that cannot be read: not registered, and the debug log says why', async () => {
    const sys = fakeSys()
    const down: Sys = {
      ...sys,
      storeGet: async () => {
        throw new Error('store over 4 MiB')
      },
    }

    expect(await lookupSeat(down, SID)).toBeUndefined()
    expect(await lookupCrew(down, 'shop')).toBeUndefined()
    expect(sys.logs).toEqual([`registry read of seat:${SID} failed: store over 4 MiB`, 'registry read of crew:shop failed: store over 4 MiB'])
  })

  test('a registration that cannot be stored says so', async () => {
    const sys = fakeSys()
    const full: Sys = {
      ...sys,
      storeSet: async () => {
        throw new Error('store over 4 MiB')
      },
    }

    await expect(registerSeat(full, SID, OFFICE, 'manager')).rejects.toThrow('store over 4 MiB')
    await expect(registerCrew(full, 'shop', OFFICE)).rejects.toThrow('store over 4 MiB')
  })
})

// ---------------------------------------------------------------------------------------------------------------

describe('beat (PROTOCOL 1 One office per office folder)', () => {
  const KEY = 'office:/Users/b/crew/shop'
  const MINE = 'mmmmmmmm-0000-4000-8000-000000000000@1794300000000'
  const THEIRS = 'tttttttt-0000-4000-8000-000000000000@1794300009999'

  test('no office yet: mine, and `{ nonce, beat }` is written', async () => {
    const sys = fakeSys()

    expect(await beat(sys, OFFICE, MINE, NOON)).toBe('mine')
    expect(sys.store.get(KEY)).toEqual({ nonce: MINE, beat: NOON })
    expect([...sys.store.keys()]).toEqual([KEY])
  })

  test('the same nonce: mine (a hot reload keeps the nonce); its beat is written again once it is 10 s old, not on every tick', async () => {
    const sys = fakeSys()

    await beat(sys, OFFICE, MINE, NOON)

    // A tick comes every 2 s while the team works: the row is not written each time.
    expect(await beat(sys, OFFICE, MINE, NOON + 2000)).toBe('mine')
    expect(await beat(sys, OFFICE, MINE, NOON + 9999)).toBe('mine')
    expect(sys.store.get(KEY)).toEqual({ nonce: MINE, beat: NOON })

    expect(await beat(sys, OFFICE, MINE, NOON + 10_000)).toBe('mine')
    expect(sys.store.get(KEY)).toEqual({ nonce: MINE, beat: NOON + 10_000 })

    // Its own beat may be as old as it likes: the laptop slept.
    expect(await beat(sys, OFFICE, MINE, NOON + 3_600_000)).toBe('mine')
    expect(sys.store.get(KEY)).toEqual({ nonce: MINE, beat: NOON + 3_600_000 })

    // A clock that went back: the beat is written at the new time.
    expect(await beat(sys, OFFICE, MINE, NOON)).toBe('mine')
    expect(sys.store.get(KEY)).toEqual({ nonce: MINE, beat: NOON })
  })

  test('another nonce with a beat younger than 45 s: other — the office is running in another terminal', async () => {
    const sys = fakeSys()

    await beat(sys, OFFICE, THEIRS, NOON)

    expect(await beat(sys, OFFICE, MINE, NOON)).toBe('other')
    expect(await beat(sys, OFFICE, MINE, NOON + 5000)).toBe('other')
    // An idle office looks every 15 s: its beat is far from stale between two looks.
    expect(await beat(sys, OFFICE, MINE, NOON + 30_000)).toBe('other')
    expect(await beat(sys, OFFICE, MINE, NOON + 44_999)).toBe('other')
    // A session that only looks writes nothing: the holder's beat stays its own.
    expect(sys.store.get(KEY)).toEqual({ nonce: THEIRS, beat: NOON })
  })

  test('it takes over when the beat goes stale: 45 s old or more', async () => {
    const sys = fakeSys()

    await beat(sys, OFFICE, THEIRS, NOON)

    expect(await beat(sys, OFFICE, MINE, NOON + 45_000)).toBe('mine')
    expect(sys.store.get(KEY)).toEqual({ nonce: MINE, beat: NOON + 45_000 })
  })

  test('an office that stops by itself gives the folder up at once; nobody else\u2019s beat is touched', async () => {
    const sys = fakeSys()

    await beat(sys, OFFICE, THEIRS, NOON)
    // Not its beat to end.
    await unbeat(sys, OFFICE, MINE)
    expect(await beat(sys, OFFICE, MINE, NOON + 1000)).toBe('other')

    await unbeat(sys, OFFICE, THEIRS)
    expect(await beat(sys, OFFICE, MINE, NOON + 1000)).toBe('mine')
    expect(sys.store.get(KEY)).toEqual({ nonce: MINE, beat: NOON + 1000 })

    // No office at all: nothing to do, nothing written.
    const empty = fakeSys()

    await unbeat(empty, OFFICE, MINE)
    expect([...empty.store.keys()]).toEqual([])
  })

  test('a running office that reads another nonce stops', async () => {
    const sys = fakeSys()

    // A holds the office; its terminal hangs for 50 s; B takes over; A comes back.
    expect(await beat(sys, OFFICE, 'A', NOON)).toBe('mine')
    expect(await beat(sys, OFFICE, 'B', NOON + 50_000)).toBe('mine')
    expect(await beat(sys, OFFICE, 'A', NOON + 51_000)).toBe('other')
    expect(await beat(sys, OFFICE, 'B', NOON + 62_000)).toBe('mine')
    expect(sys.store.get(KEY)).toEqual({ nonce: 'B', beat: NOON + 62_000 })
  })

  test('two sessions that start in the same moment: one of them yields at its next beat', async () => {
    const sys = fakeSys()
    // The store has no compare-and-set: both read "nobody", both write.
    const both = await Promise.all([beat(sys, OFFICE, 'A', NOON), beat(sys, OFFICE, 'B', NOON)])

    expect(both).toEqual(['mine', 'mine'])

    const holder = (sys.store.get(KEY) as { nonce: string }).nonce
    const loser = holder === 'A' ? 'B' : 'A'

    expect(await beat(sys, OFFICE, loser, NOON + 2000)).toBe('other')
    expect(await beat(sys, OFFICE, holder, NOON + 2000)).toBe('mine')
  })

  test('two spellings of one office folder share the beat; two offices do not', async () => {
    const sys = fakeSys()

    await beat(sys, WIN_OFFICE, THEIRS, NOON)

    expect(await beat(sys, 'c:/users/b/crew/shop/', MINE, NOON + 1000)).toBe('other')
    expect(await beat(sys, 'C:\\Users\\b\\crew\\blog', MINE, NOON + 1000)).toBe('mine')
    expect([...sys.store.keys()].sort()).toEqual(['office:c:/users/b/crew/blog', 'office:c:/users/b/crew/shop'])

    expect(await beat(sys, '/Users/b/crew/shop/', MINE, NOON)).toBe('mine')
    expect(await beat(sys, OFFICE, THEIRS, NOON + 1)).toBe('other')
  })

  test('a beat from the future counts while it is less than 45 s off, and is stale beyond', async () => {
    const sys = fakeSys()

    // The other session's clock reading was a little ahead of ours.
    sys.store.set(KEY, { nonce: THEIRS, beat: NOON + 3000 })
    expect(await beat(sys, OFFICE, MINE, NOON)).toBe('other')

    // A clock that was set back an hour must not keep a dead office alive for an hour.
    sys.store.set(KEY, { nonce: THEIRS, beat: NOON + 3_600_000 })
    expect(await beat(sys, OFFICE, MINE, NOON)).toBe('mine')
    expect(sys.store.get(KEY)).toEqual({ nonce: MINE, beat: NOON })
  })

  test('a stored value of another shape reads as no office', async () => {
    for (const value of ['text', 7, null, [], {}, { nonce: THEIRS }, { nonce: THEIRS, beat: 'now' }, { nonce: '', beat: NOON }, { nonce: 7, beat: NOON }, { beat: NOON }]) {
      const sys = fakeSys()

      sys.store.set(KEY, value)

      expect(await beat(sys, OFFICE, MINE, NOON)).toBe('mine')
      expect(sys.store.get(KEY)).toEqual({ nonce: MINE, beat: NOON })
    }
  })

  test('a store that cannot be read or written: mine, and the debug log says why', async () => {
    const sys = fakeSys()
    const blind: Sys = {
      ...sys,
      storeGet: async () => {
        throw new Error('store over 4 MiB')
      },
    }

    expect(await beat(blind, OFFICE, MINE, NOON)).toBe('mine')
    expect(sys.logs).toEqual([`registry read of ${KEY} failed: store over 4 MiB`])
    expect(sys.store.get(KEY)).toEqual({ nonce: MINE, beat: NOON })

    const full: Sys = {
      ...sys,
      storeSet: async () => {
        throw new Error('store is full')
      },
    }

    expect(await beat(full, OFFICE, MINE, NOON + 12_000)).toBe('mine')
    expect(sys.logs).toEqual([`registry read of ${KEY} failed: store over 4 MiB`, `registry write of ${KEY} failed: store is full`])
    // And another office is still seen through a store that cannot be written.
    sys.store.set(KEY, { nonce: THEIRS, beat: NOON + 2000 })
    expect(await beat(full, OFFICE, MINE, NOON + 3000)).toBe('other')
  })

  describe('the load id: which load of the mod’s code runs the office of one process', () => {
    const OLD = newLoad(NOON)
    const NEW = newLoad(NOON + 1000)

    test('an office that begins writes its load at once, also when its nonce’s own beat is young; the old load then finds that it is replaced, and writes nothing', async () => {
      const sys = fakeSys()

      expect(await beat(sys, OFFICE, MINE, NOON, { id: OLD, state: 'new' })).toBe('mine')
      expect(sys.store.get(KEY)).toEqual({ nonce: MINE, beat: NOON, load: OLD })
      expect(await beat(sys, OFFICE, MINE, NOON + 1000, { id: NEW, state: 'new' })).toBe('mine')
      expect(sys.store.get(KEY)).toEqual({ nonce: MINE, beat: NOON + 1000, load: NEW })
      expect(await beat(sys, OFFICE, MINE, NOON + 20_000, { id: OLD, state: 'holds' })).toBe('replaced')
      expect(await replaced(sys, OFFICE, MINE, { id: OLD, state: 'holds' })).toBe(true)
      expect(await replaced(sys, OFFICE, MINE, { id: NEW, state: 'holds' })).toBe(false)

      // Its end is not the folder's.
      await unbeat(sys, OFFICE, MINE, { id: OLD, state: 'holds' })
      expect(sys.store.get(KEY)).toEqual({ nonce: MINE, beat: NOON + 1000, load: NEW })

      await unbeat(sys, OFFICE, MINE, { id: NEW, state: 'holds' })
      expect(sys.store.get(KEY)).toEqual({ nonce: MINE, beat: 0, load: NEW })
    })

    test('a beat of the old load that was on its way lands after the new one began: the new office goes on, and names itself again', async () => {
      const sys = fakeSys()

      sys.store.set(KEY, { nonce: MINE, beat: NOON + 1100, load: OLD })
      expect(await beat(sys, OFFICE, MINE, NOON + 3000, { id: NEW, state: 'holds' })).toBe('mine')
      expect(sys.store.get(KEY)).toEqual({ nonce: MINE, beat: NOON + 3000, load: NEW })
    })

    test('a load is marked by how long the process has run, not by the time of day: a clock that is set back does not make the later load the earlier one', async () => {
      const sys = fakeSys()
      const first = newLoad()
      let second = newLoad()

      // Two real loads are milliseconds apart; the count is in microseconds.
      while (Number.parseInt(second, 10) === Number.parseInt(first, 10)) second = newLoad()

      expect(Number.parseInt(second, 10)).toBeGreaterThan(Number.parseInt(first, 10))
      // A process that has run for a year is far from it.
      expect(Number.parseInt(second, 10)).toBeLessThan(365 * 86_400_000_000)

      sys.store.set(KEY, { nonce: MINE, beat: NOON, load: first })
      expect(await beat(sys, OFFICE, MINE, NOON + 1000, { id: second, state: 'holds' })).toBe('mine')
      expect(await beat(sys, OFFICE, MINE, NOON + 20_000, { id: first, state: 'holds' })).toBe('replaced')
    })

    test('an old load that only looked on does not take the folder from the new one', async () => {
      const sys = fakeSys()

      sys.store.set(KEY, { nonce: MINE, beat: NOON, load: NEW })
      expect(await beat(sys, OFFICE, MINE, NOON + 60_000, { id: OLD, state: 'view' })).toBe('replaced')
    })

    test('ids that do not say when they were made: the one that held the folder ends', async () => {
      const sys = fakeSys()

      sys.store.set(KEY, { nonce: MINE, beat: NOON, load: 'b' })
      expect(await beat(sys, OFFICE, MINE, NOON + 60_000, { id: 'a', state: 'holds' })).toBe('replaced')
      expect(await beat(sys, OFFICE, MINE, NOON + 60_000, { id: 'a', state: 'new' })).toBe('mine')
    })

    test('a row without a load, as an older Crew wrote it, counts as the same load', async () => {
      const sys = fakeSys()

      await beat(sys, OFFICE, MINE, NOON)
      expect(await beat(sys, OFFICE, MINE, NOON + 2000, { id: OLD, state: 'holds' })).toBe('mine')
      expect(sys.store.get(KEY)).toEqual({ nonce: MINE, beat: NOON })
      expect(await beat(sys, OFFICE, MINE, NOON + 12_000, { id: OLD, state: 'holds' })).toBe('mine')
      expect(sys.store.get(KEY)).toEqual({ nonce: MINE, beat: NOON + 12_000, load: OLD })
    })

    test('another terminal is `other`, whatever load it runs', async () => {
      const sys = fakeSys()

      sys.store.set(KEY, { nonce: THEIRS, beat: NOON, load: NEW })
      expect(await beat(sys, OFFICE, MINE, NOON + 1000, { id: OLD, state: 'holds' })).toBe('other')
      expect(await replaced(sys, OFFICE, MINE, { id: OLD, state: 'holds' })).toBe(false)
    })
  })

  test('the heartbeat shares nothing with the registry keys', async () => {
    const sys = fakeSys()

    await registerCrew(sys, 'shop', OFFICE)
    await registerSeat(sys, SID, OFFICE, 'manager')
    await beat(sys, OFFICE, MINE, NOON)

    expect([...sys.store.keys()].sort()).toEqual([`crew:shop`, 'crews', KEY, `seat:${SID}`].sort())
    expect(await lookupCrew(sys, 'shop')).toBe(OFFICE)
    expect(await lookupSeat(sys, SID)).toEqual({ office: OFFICE, seat: 'manager' })
  })
})
