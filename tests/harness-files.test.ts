import { describe, expect, test } from 'claude-code/testing'

import type { Harness } from '../src/core/harness'
import type { SeatStats, WindowLine } from '../src/core/types'
import { windowLineOf, windowLines, withWindowLine } from '../src/core/window'
import { loadHarness, loadHost, newHost, officePaths, readHarnessFile, saveHarness, saveHarnessFile, saveHost } from '../src/io/office'
import { fakeSys } from './helpers/fakesys'

// The boss's harness on disk (G7): where its two files lie, how each is read and written, and the two fields of other
// files that carry what a conversation has read of it (a seat's `harnessSeen` in host.json, `harness` on a line of a
// member's window). What the office does with them is in tests/office-harness.test.ts.

const OFFICE = '/Users/b/crew/shop'
const WIN_OFFICE = 'C:\\Users\\b\\crew\\shop'
const FILE = `${OFFICE}/harness.json`
const COPY = `${OFFICE}/.crew/harness.json`
const HOST = `${OFFICE}/.crew/host.json`
const SID = '11111111-1111-4111-8111-111111111111'

const HARNESS: Harness = { v: 1, nextInstruction: 4, instructions: [{ id: 1, for: 'all', text: 'Never change a file under migrations/.' }, { id: 3, for: ['orders', 'payments'], text: 'Answer the boss in Turkish.' }] }

const ZERO: SeatStats = { runs: 0, costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: 0, baseline: 0, lastRunAt: 0, attempts: 0, directorySeen: 0, lastRequestAt: 0, model: '', cacheShort: false, launchKey: '' }

describe('where the harness lies (G7 The file)', () => {
  test('the boss’s file stands beside crew.json, the office’s copy under .crew; a Windows office keeps its separator', () => {
    expect(officePaths(OFFICE).harness).toBe('/Users/b/crew/shop/harness.json')
    expect(officePaths(OFFICE).harnessCopy).toBe('/Users/b/crew/shop/.crew/harness.json')
    expect(officePaths(WIN_OFFICE + '\\').harness).toBe('C:\\Users\\b\\crew\\shop\\harness.json')
    expect(officePaths(WIN_OFFICE).harnessCopy).toBe('C:\\Users\\b\\crew\\shop\\.crew\\harness.json')
  })
})

describe('the boss’s harness.json (G7 The file)', () => {
  test('no file is no harness; a file is what it parses to, whatever that is', async () => {
    expect(await readHarnessFile(fakeSys(), OFFICE)).toEqual({ state: 'none' })
    expect(await readHarnessFile(fakeSys({ files: { [FILE]: '{"v":1,"instructions":[]}\n' } }), OFFICE)).toEqual({ state: 'ok', value: { v: 1, instructions: [] } })
    // Written on Windows, with a byte-order mark: the same file.
    expect(await readHarnessFile(fakeSys({ files: { [FILE]: `${String.fromCharCode(0xfeff)}{"v":1}\r\n` } }), OFFICE)).toEqual({ state: 'ok', value: { v: 1 } })
    expect(await readHarnessFile(fakeSys({ files: { [FILE]: '[]' } }), OFFICE)).toEqual({ state: 'ok', value: [] })
  })

  test('a file that does not parse is read again three times, 50 ms apart, before it counts as broken', async () => {
    const sys = fakeSys({ files: { [FILE]: '{"v":1}' } })
    const started = sys.clock.now

    sys.failRead(FILE, '{"v":', 3)
    expect(await readHarnessFile(sys, OFFICE)).toEqual({ state: 'ok', value: { v: 1 } })
    expect(sys.clock.now - started).toBe(150)

    sys.failRead(FILE, '{"v":', 4)
    expect(await readHarnessFile(sys, OFFICE)).toEqual({ state: 'broken', why: 'not valid JSON' })
    expect(await readHarnessFile(fakeSys({ files: { [FILE]: '' } }), OFFICE)).toEqual({ state: 'broken', why: 'not valid JSON' })
  })

  test('a file that is there and cannot be read is broken, not missing', async () => {
    const sys = fakeSys({ files: { [FILE]: '{"v":1}' } })

    sys.onRead(() => undefined)

    expect(await readHarnessFile(sys, OFFICE)).toEqual({ state: 'broken', why: 'cannot be read' })
  })

  test('the office writes it one field per line: the boss reads and edits this file', async () => {
    const sys = fakeSys()

    await saveHarnessFile(sys, OFFICE, { v: 1, instructions: [{ id: 1, for: 'all', text: 'Never push.' }], hooks: [] })

    expect(sys.files.get(FILE)).toBe('{\n  "v": 1,\n  "instructions": [\n    {\n      "id": 1,\n      "for": "all",\n      "text": "Never push."\n    }\n  ],\n  "hooks": []\n}\n')
    expect([...sys.files.keys()]).toEqual([FILE])
  })
})

describe('the office’s copy, .crew/harness.json: what every session reads (G7 The file)', () => {
  test('written on one line, and read back as it was written', async () => {
    const sys = fakeSys()

    await saveHarness(sys, OFFICE, { ...HARNESS, nextHook: 2, hooks: [{ id: 1, for: 'all', kind: 'guard', when: 'before', tool: 'Bash', run: ['node', 'check.js'] }] })

    expect(sys.files.get(COPY)).toBe(`${JSON.stringify({ ...HARNESS, nextHook: 2, hooks: [{ id: 1, for: 'all', kind: 'guard', when: 'before', tool: 'Bash', run: ['node', 'check.js'] }] })}\n`)
    expect(await loadHarness(sys, OFFICE)).toEqual({ state: 'ok', harness: { ...HARNESS, nextHook: 2, hooks: [{ id: 1, for: 'all', kind: 'guard', when: 'before', tool: 'Bash', run: ['node', 'check.js'] }] } })
    expect([...sys.files.keys()]).toEqual([COPY])
  })

  test('no copy is an office without a harness; a file that is there and is no copy is not that', async () => {
    expect(await loadHarness(fakeSys(), OFFICE)).toEqual({ state: 'none' })
    expect(await loadHarness(fakeSys({ files: { [COPY]: '{"v":1,"nextInstr' } }), OFFICE)).toEqual({ state: 'broken' })
    expect(await loadHarness(fakeSys({ files: { [COPY]: '{"v":2,"instructions":[]}' } }), OFFICE)).toEqual({ state: 'broken' })
    expect(await loadHarness(fakeSys({ files: { [COPY]: '[]' } }), OFFICE)).toEqual({ state: 'broken' })

    const locked = fakeSys({ files: { [COPY]: JSON.stringify(HARNESS) } })

    locked.onRead(() => undefined)
    expect(await loadHarness(locked, OFFICE)).toEqual({ state: 'broken' })
  })

  test('it is shaped field by field on reading: what is not an instruction is left out', async () => {
    const sys = fakeSys({ files: { [COPY]: JSON.stringify({ v: 1, nextInstruction: 2, instructions: [HARNESS.instructions[0], { id: 9 }, 'text'], more: true }) } })

    expect(await loadHarness(sys, OFFICE)).toEqual({ state: 'ok', harness: { v: 1, nextInstruction: 2, instructions: [HARNESS.instructions[0]] } })
  })
})

describe('what a conversation has read of the harness, in the books (G7)', () => {
  test('a seat’s harnessSeen is named in the loader of host.json: the conversation’s id and the digest are kept through a save and a load', async () => {
    const sys = fakeSys()
    const seats = { orders: { ...ZERO, harnessSeen: { sessionId: SID, digest: '1,3|74|0123456789abcdef' } }, manager: { ...ZERO, harnessSeen: { sessionId: 'mmmmmmmm-0000-4000-8000-000000000000', digest: '?' } }, payments: ZERO }

    await saveHost(sys, OFFICE, { ...newHost(), seats })

    const got = await loadHost(sys, OFFICE)

    expect(got.state === 'ok' && got.host.seats).toEqual(seats)
    expect(got.state === 'ok' && got.host.seats.payments !== undefined && 'harnessSeen' in got.host.seats.payments).toBe(false)
  })

  test('the manager’s harnessBefore is named in the loader too: the conversations it held before are kept through a save and a load, the newest 20 of them, and what is no entry is left out', async () => {
    const sys = fakeSys()
    const before = [{ sessionId: 'aaaaaaaa-0000-4000-8000-000000000000', digest: '1|9|0123456789abcdef' }, { sessionId: 'bbbbbbbb-0000-4000-8000-000000000000', digest: '?' }]
    const seats = { manager: { ...ZERO, harnessSeen: { sessionId: 'mmmmmmmm-0000-4000-8000-000000000000', digest: '1|9|0123456789abcdef' }, harnessBefore: before }, orders: ZERO }

    await saveHost(sys, OFFICE, { ...newHost(), seats })

    const got = await loadHost(sys, OFFICE)

    expect(got.state === 'ok' && got.host.seats).toEqual(seats)
    expect(got.state === 'ok' && got.host.seats.orders !== undefined && 'harnessBefore' in got.host.seats.orders).toBe(false)

    const many = Array.from({ length: 25 }, (_, at) => ({ sessionId: `s${at}`, digest: '1|9|00' }))
    const odd = await loadHost(fakeSys({ files: { [HOST]: JSON.stringify({ v: 1, ledger: { v: 1 }, seats: { manager: { harnessBefore: [...many.slice(0, 3), 'text', { sessionId: 's' }, { digest: '?' }, null, ...many.slice(3)] }, orders: { harnessBefore: 'yes' }, payments: { harnessBefore: [] } } }) } }), OFFICE)

    expect(odd.state === 'ok' && odd.host.seats).toEqual({ manager: { ...ZERO, harnessBefore: many.slice(5) }, orders: ZERO, payments: ZERO })
  })

  test('books that hold half of it, or something else, hold none of it: the seat is then given its list again', async () => {
    const odd = { orders: { harnessSeen: { sessionId: SID } }, payments: { harnessSeen: { digest: '1|5|00' } }, inventory: { harnessSeen: 'yes' }, shipping: { harnessSeen: { sessionId: '', digest: '' } }, billing: { harnessSeen: { sessionId: 7, digest: [] } } }
    const got = await loadHost(fakeSys({ files: { [HOST]: JSON.stringify({ v: 1, ledger: { v: 1 }, seats: odd }) } }), OFFICE)

    expect(got.state === 'ok' && got.host.seats).toEqual({ orders: ZERO, payments: ZERO, inventory: ZERO, shipping: ZERO, billing: ZERO })
  })
})

describe('what a turn in a member’s own window delivered, on its line (G7)', () => {
  const line = { n: 5, ts: 1000, sessionId: SID, usd: 0.1, total: 0.4, in: 100, out: 20, model: 'claude-sonnet-5', context: 30_000, window: 200_000, changed: false, text: 'Done.', branch: '', commit: '', files: null }

  test('a line carries the digest of the list its prompt delivered; none is not the same as an empty one', () => {
    expect(windowLineOf(line)).toEqual(line)
    expect(windowLineOf(line) !== undefined && 'harness' in (windowLineOf(line) as WindowLine)).toBe(false)
    expect(windowLineOf({ ...line, harness: '1|40|0123456789abcdef' })).toEqual({ ...line, harness: '1|40|0123456789abcdef' })
    // '' says: the conversation was told that the boss took his instructions back.
    expect(windowLineOf({ ...line, harness: '' })).toEqual({ ...line, harness: '' })

    for (const odd of [7, null, true, ['x'], { digest: 'x' }]) expect(windowLineOf({ ...line, harness: odd })).toEqual(line)
  })

  test('it is written with the line and read back from the window’s file', () => {
    const { n: _n, ...turn } = line
    const written = withWindowLine(undefined, 0, { ...turn, harness: '1|40|0123456789abcdef' }, 2000)

    expect(written.line.harness).toBe('1|40|0123456789abcdef')
    expect(windowLines(written.text)).toEqual([{ ...line, n: 2000, harness: '1|40|0123456789abcdef' }])
    expect(windowLines(withWindowLine(written.text, 0, turn, 3000).text).map(one => one.harness)).toEqual(['1|40|0123456789abcdef', undefined])
  })
})
