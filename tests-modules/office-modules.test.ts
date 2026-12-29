// The office's files where a crew has submanagers and a memory (PROTOCOL 21, 22): the positions, the new fields of the
// office's state and of an envelope with what an older Crew leaves of them, and a name that is used again.

import { describe, expect, test } from 'claude-code/testing'

import { findMember, removeMember } from '../src/core/config'
import { fold, newLedger } from '../src/core/ledger'
import type { CrewFile, Envelope, HostFile, Ready, SeatStats } from '../src/core/types'
import { appendOutbox, continueOutbox, loadCrew, loadHost, newHost, officePaths, readOutbox, saveCrew, saveHost, saveModules, scanOutbox, seatAgain } from '../src/io/office'
import { fakeSys } from '../tests/helpers/fakesys'
import type { FakeSys } from '../tests/helpers/fakesys'
import { OFFICE, WIN_OFFICE, done, modular } from '../tests/helpers/modules'

const NOON = Date.UTC(2026, 10, 10, 12, 0, 0)
const DAY = '2026-11-10'
const PATHS = officePaths(OFFICE)

const STATS: SeatStats = { runs: 1, costUsd: 2, tokensIn: 3, tokensOut: 4, contextTokens: 5, baseline: 6, lastRunAt: 7, attempts: 0, directorySeen: 0, lastRequestAt: 8, model: 'claude-opus-5', cacheShort: false, launchKey: 'k' }

function hostOf(over: Partial<HostFile>): HostFile {
  return { ...newHost(), ...over }
}

async function reread(sys: FakeSys, host: HostFile): Promise<HostFile> {
  await saveHost(sys, OFFICE, host)

  return loaded(sys)
}

async function loaded(sys: FakeSys): Promise<HostFile> {
  const got = await loadHost(sys, OFFICE)

  if (got.state !== 'ok') throw new Error(got.state)

  return got.host
}

/** host.json with this put over what is in it, as any hand or any Crew may write it. */
async function edited(over: Record<string, unknown>): Promise<HostFile> {
  const sys = fakeSys()

  sys.files.set(PATHS.hostFile, JSON.stringify({ ...newHost(), ...over }))

  return loaded(sys)
}

describe('where the new files lie', () => {
  test('below the office, with its own separator; a name never leaves its folder', () => {
    expect([PATHS.modules, PATHS.modulesBak, PATHS.moduleText('billing'), PATHS.keptModule('billing'), PATHS.notes('billing')]).toEqual([
      `${OFFICE}/.crew/modules.json`,
      `${OFFICE}/.crew/modules.bak.json`,
      `${OFFICE}/members/billing/MODULE.md`,
      `${OFFICE}/work/modules/billing.md`,
      `${OFFICE}/.crew/notes/billing`,
    ])
    expect(officePaths(WIN_OFFICE).keptModule('billing')).toBe(`${WIN_OFFICE}\\work\\modules\\billing.md`)
    expect(PATHS.notes('../x')).toStartWith(`${OFFICE}/.crew/notes/`)
    expect(PATHS.notes('../x')).not.toContain('..')
    // The lists of everybody are in folders no seat can name.
    expect(PATHS.notes('_shared')).not.toBe(`${OFFICE}/.crew/notes/_shared`)
  })
})

describe('the positions', () => {
  const CREW = modular()

  async function placed(): Promise<FakeSys> {
    const sys = fakeSys()

    await saveModules(sys, OFFICE, CREW.modules ?? {})
    await saveCrew(sys, OFFICE, CREW)

    return sys
  }

  async function crewAt(sys: FakeSys): Promise<{ crew: CrewFile; unplaced?: string; unused?: string }> {
    const got = await loadCrew(sys, OFFICE)

    if (got.state !== 'ok') throw new Error(got.state)

    return got
  }

  test('they come back with the team, from a file of their own', async () => {
    const sys = await placed()

    expect(await loadCrew(sys, OFFICE)).toEqual({ state: 'ok', crew: CREW })
    expect(sys.files.get(PATHS.crew)).not.toContain('modules')
    expect(sys.files.get(PATHS.modulesBak)).toBe(sys.files.get(PATHS.modules))
  })

  test('no such file: a crew without submanagers, and nothing of it in what is read', async () => {
    const sys = fakeSys()
    const { modules: _modules, ...flat } = CREW

    await saveCrew(sys, OFFICE, flat)

    const got = await crewAt(sys)

    expect('modules' in got.crew || 'unplaced' in got).toBe(false)
  })

  test('half a file: the second copy; both unusable: it is named, and everybody stands under the manager', async () => {
    const sys = await placed()

    sys.files.set(PATHS.modules, '{"billing": ["pay')
    expect(await crewAt(sys)).toMatchObject({ crew: { modules: CREW.modules }, unused: PATHS.modules })

    for (const text of ['', '[]', 'null', '{"billing": "payments"}', '{"Billing": []}']) {
      sys.files.set(PATHS.modules, text)
      sys.files.set(PATHS.modulesBak, text)

      const got = await crewAt(sys)

      expect([text, got.unplaced, got.crew.modules]).toEqual([text, PATHS.modules, undefined])
    }
  })

  test('a computer that does not say whether the file is there: it is named, and the team is there', async () => {
    const sys = fakeSys()
    const { modules: _modules, ...flat } = CREW

    await saveCrew(sys, OFFICE, flat)
    expect(await loadCrew({ ...sys, real: async () => Promise.reject(new Error('EIO')) }, OFFICE)).toEqual({ state: 'ok', crew: flat, unplaced: PATHS.modules })
  })

  test('after a stay on an older Crew, which writes crew.json alone, they count again', async () => {
    const sys = await placed()
    // An older Crew knows no positions: it reads the team without them, and lets a submanager go like any member.
    const { modules: _modules, ...older } = CREW

    await saveCrew(sys, OFFICE, done(removeMember(older, 'billing')))

    const got = await crewAt(sys)

    expect(got.crew.modules).toEqual({ billing: ['payments', 'invoices'], sales: ['orders'] })
    expect(got.crew.members.map(one => one.name)).not.toContain('billing')
    expect(findMember(got.crew, 'sales')?.settings).toEqual(findMember(CREW, 'sales')?.settings ?? {})
  })
})

describe('the office’s state', () => {
  const SEEN = { sessionId: 's-1', digest: 'billing|0123456789abcdef', at: 9 }
  const FULL = hostOf({
    seats: { billing: { ...STATS, notesSeen: SEEN }, manager: { ...STATS, notesSeen: SEEN, notesBefore: [{ ...SEEN, sessionId: 's-0' }] }, orders: STATS },
    stood: { payments: { lead: 'billing', was: 'manager' }, orders: { lead: 'manager', was: 'sales' } },
    talks: { 'billing:s-1:4': 'W-7' },
    pending: {
      manager: [
        { id: 'pa4', n: 4, ts: 1, from: 'payments', to: 'manager', kind: 'escalate', text: 'Which one?', work: 'W-3', passed: 'billing' },
        { id: 'bi5', n: 5, ts: 1, from: 'billing', to: 'manager', kind: 'report', text: 'Done.', work: 'W-3', re: 'm1', status: 'done', below: [{ seat: 'payments', status: 'done', first: 'Built.', file: 'work/W-3/reports/payments-pa6.md' }, { seat: 'invoices', status: 'partial', first: '', file: 'work/W-3/reports/invoices-in2.md' }] },
      ],
      billing: [{ id: 'o7', n: 7, ts: 1, from: 'office', to: 'billing', kind: 'notice', text: 'orders left.', auto: true, quiet: true }],
    },
    outgoing: { manager: [{ id: 'm1', n: 1, ts: 1, from: 'manager', to: 'billing', kind: 'order', text: 'Split it.', work: 'W-3', said: 'let refunds be split\n  per line' }] },
  })

  test('every new field is there after a save and a load', async () => {
    expect((await reread(fakeSys(), FULL)).seats).toEqual(FULL.seats)
    expect(await reread(fakeSys(), FULL)).toEqual({ ...FULL, ledger: { ...FULL.ledger, at: (await reread(fakeSys(), FULL)).ledger.at } })
  })

  test('a state from before them has none, and gets none', async () => {
    const host = await reread(fakeSys(), hostOf({ seats: { orders: STATS } }))

    expect('stood' in host || 'talks' in host).toBe(false)
    expect(host.seats.orders).toEqual(STATS)
  })

  test('an older Crew leaves them out when it writes the file: the seats, the mail and the ledger stand, and the rest is as if nobody had been told', async () => {
    const sys = fakeSys()

    await saveHost(sys, OFFICE, FULL)

    // What 0.1.7 writes of what it read: its readers build every object anew from the fields they know.
    const older = JSON.parse(sys.files.get(PATHS.hostFile) ?? '{}') as Record<string, any>

    for (const field of ['stood', 'talks']) delete older[field]
    for (const stats of Object.values(older.seats) as Record<string, unknown>[]) for (const field of ['notesSeen', 'notesBefore']) delete stats[field]
    for (const queue of [...Object.values(older.pending), ...Object.values(older.outgoing)] as Record<string, unknown>[][]) for (const env of queue) for (const field of ['quiet', 'said', 'below', 'passed']) delete env[field]
    sys.files.set(PATHS.hostFile, JSON.stringify(older))

    const host = await loaded(sys)

    expect(host.seats).toEqual({ billing: STATS, manager: STATS, orders: STATS })
    expect(host.pending.manager?.map(env => [env.id, env.text])).toEqual([['pa4', 'Which one?'], ['bi5', 'Done.']])
    expect('stood' in host || 'talks' in host).toBe(false)
  })

  test('what a conversation was given: a wrong one is left out, and the seat is given all of it again', async () => {
    for (const wrong of [null, 7, 'x', [], {}, { sessionId: 's-1', digest: 'd' }, { sessionId: '', digest: 'd', at: 1 }, { sessionId: 's-1', at: 1 }, { ...SEEN, at: 'now' }, { ...SEEN, at: -1 }]) {
      const host = await edited({ seats: { orders: { ...STATS, notesSeen: wrong, notesBefore: [wrong, SEEN] } } })

      expect([wrong, host.seats.orders]).toEqual([wrong, { ...STATS, notesBefore: [SEEN] }])
    }
    // Twenty conversations before this one at most, the newest.
    const many = Array.from({ length: 25 }, (_, at) => ({ ...SEEN, sessionId: `s-${at}` }))

    expect((await edited({ seats: { manager: { ...STATS, notesBefore: many } } })).seats.manager?.notesBefore?.map(one => one.sessionId)).toEqual(many.slice(-20).map(one => one.sessionId))
  })

  test('the positions it acted on, and the talks: a wrong entry goes alone, a wrong field whole', async () => {
    const host = await edited({ stood: { payments: { lead: 'billing', was: 'manager' }, orders: { lead: 'billing' }, tax: 'billing' }, talks: { 'billing:1': 'W-7', 'billing:2': 7, 'billing:3': '' } })

    expect([host.stood, host.talks]).toEqual([{ payments: { lead: 'billing', was: 'manager' } }, { 'billing:1': 'W-7' }])
    for (const wrong of [null, [], 'x', 7]) {
      const other = await edited({ stood: wrong, talks: wrong })

      expect([wrong, 'stood' in other, 'talks' in other]).toEqual([wrong, false, false])
    }
    // Empty is a record of its own: nobody stands under a submanager.
    expect((await edited({ stood: {} })).stood).toEqual({})
  })
})

describe('the new fields of an envelope', () => {
  const base = { id: 'bi4', n: 4, ts: 1, from: 'billing', to: 'manager', text: 'x' }
  /** What a queue of the office gives back of this envelope beside the fields every envelope has. */
  const kept = async (over: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const { id: _id, n: _n, ts: _ts, from: _from, to: _to, kind: _kind, text: _text, ...rest } = ((await edited({ pending: { manager: [{ ...base, ...over }] } })).pending.manager?.[0] ?? {}) as Envelope

    return rest
  }
  const BELOW = { seat: 'payments', status: 'done', first: 'Built.', file: 'work/W-3/reports/payments-pa6.md' }

  test('a wrong one is left out, and the envelope stands', async () => {
    const rows: [Record<string, unknown>, Record<string, unknown>][] = [
      [{ kind: 'notice', quiet: 1 }, {}],
      [{ kind: 'notice', quiet: 'true' }, {}],
      [{ kind: 'notice', quiet: false }, {}],
      [{ kind: 'order', said: 7 }, {}],
      [{ kind: 'order', said: '' }, {}],
      [{ kind: 'report', said: 'x' }, {}],
      [{ kind: 'report', below: 'x' }, {}],
      [{ kind: 'report', below: [] }, {}],
      [{ kind: 'tell', below: [BELOW] }, {}],
      [{ kind: 'report', below: [null, { ...BELOW, status: 'fine' }, { ...BELOW, seat: '../x' }, { ...BELOW, file: '' }, { ...BELOW, first: 7 }, { ...BELOW, more: 1 }] }, { below: [{ ...BELOW, first: '' }, BELOW] }],
      [{ kind: 'escalate', passed: 7 }, {}],
      [{ kind: 'escalate', passed: 'Billing · x' }, {}],
      [{ kind: 'ask', passed: 'billing' }, {}],
      [{ kind: 'report', passed: 'billing' }, { passed: 'billing' }],
    ]

    for (const [over, want] of rows) expect([over, await kept(over)]).toEqual([over, want])
  })

  test('what the boss typed goes along up to 4,000 characters, its lines as they are, never half a character', async () => {
    const said = async (text: string): Promise<string> => String((await kept({ kind: 'order', said: text })).said)

    expect(await said('a\n  b\n')).toBe('a\n  b\n')
    expect(await said('x'.repeat(4000))).toBe('x'.repeat(4000))
    expect(await said('x'.repeat(4001))).toBe(`${'x'.repeat(3998)} …`)
    expect(await said(`${'x'.repeat(3997)}😀😀`)).toBe(`${'x'.repeat(3997)} …`)
  })

  test('in an outbox: `quiet`, `below` and `passed` are the office’s alone to write; `said` a submanager’s own session writes too', async () => {
    const sys = fakeSys()
    const line = (over: Record<string, unknown>): string => `${JSON.stringify({ ...base, ...over })}\n`

    sys.files.set(PATHS.outboxFile('billing', DAY), line({ kind: 'report', status: 'done', quiet: true, below: [BELOW], passed: 'sales' }) + line({ id: 'bi5', n: 5, kind: 'order', to: 'payments', said: 'split it' }))
    sys.files.set(PATHS.outboxFile('office', DAY), line({ id: 'o4', from: 'office', kind: 'notice', auto: true, quiet: true }))

    expect((await readOutbox(sys, OFFICE, 'billing', [DAY])).map(env => [env.id, 'quiet' in env, 'below' in env, 'passed' in env, env.said])).toEqual([['bi4', false, false, false, undefined], ['bi5', false, false, false, 'split it']])
    expect((await readOutbox(sys, OFFICE, 'office', [DAY]))[0]?.quiet).toBe(true)
  })
})

describe('a name that is used again', () => {
  const ORDER: Ready = { from: 'billing', to: 'payments', kind: 'order', work: 'W-3', text: 'Build it.' }

  /** The old `billing` sent five messages, all of them taken in, and was let go with its folder. */
  async function after(): Promise<{ sys: FakeSys; host: HostFile }> {
    const sys = fakeSys({ now: NOON })
    let ledger = newLedger()

    for (let n = 0; n < 5; n++) ledger = fold(ledger, await appendOutbox(sys, OFFICE, 'billing', 'bi', ORDER), modular(), 'billing')

    const { sizes } = await scanOutbox(sys, OFFICE, 'billing', 0, {})

    for (const path of [...sys.files.keys()]) if (path.startsWith(PATHS.outboxDir('billing'))) sys.files.delete(path)

    return { sys, host: hostOf({ ledger, sizes, seats: { billing: STATS, orders: STATS } }) }
  }

  test('the fault: an outbox that begins at 1 again is passed over, though its sender reads that it was sent', async () => {
    const { sys, host } = await after()
    const first = await appendOutbox(sys, OFFICE, 'billing', 'bil', ORDER)

    expect(host.ledger.seq.billing).toBe(5)
    expect(first.id).toBe('bil1')
    expect((await scanOutbox(sys, OFFICE, 'billing', host.ledger.seq.billing ?? 0, {})).envelopes).toEqual([])
  })

  test('continued above the old numbers, its first message is taken in', async () => {
    const { sys, host } = await after()

    await continueOutbox(sys, OFFICE, 'billing', host.ledger.seq.billing ?? 0)

    const first = await appendOutbox(sys, OFFICE, 'billing', 'bil', ORDER)
    const again = seatAgain(host, 'billing')

    expect(first.id).toBe('bil6')
    expect((await scanOutbox(sys, OFFICE, 'billing', again.ledger.seq.billing ?? 0, again.sizes)).envelopes.map(env => env.id)).toEqual(['bil6'])
  })

  test('it never goes back, and writes nothing where nothing was sent before', async () => {
    const sys = fakeSys({ now: NOON })

    await continueOutbox(sys, OFFICE, 'billing', 0)
    expect(sys.files.size).toBe(0)
    await continueOutbox(sys, OFFICE, 'billing', 9)
    await continueOutbox(sys, OFFICE, 'billing', 4)
    expect(sys.files.get(PATHS.seq('billing'))).toBe('{"n":9}\n')
  })

  test('two at once: the message that is on its way and the start behind it give no number twice', async () => {
    const sys = fakeSys({ now: NOON })
    const [, one, two] = await Promise.all([continueOutbox(sys, OFFICE, 'billing', 5), appendOutbox(sys, OFFICE, 'billing', 'bil', ORDER), appendOutbox(sys, OFFICE, 'billing', 'bil', ORDER)])

    expect([one.id, two.id]).toEqual(['bil6', 'bil7'])
  })

  test('the sizes of the old day files go: a new file of the same day and size would else look like one that was read', async () => {
    const { sys, host } = await after()

    await continueOutbox(sys, OFFICE, 'billing', 5)
    await appendOutbox(sys, OFFICE, 'billing', 'bil', ORDER)

    const size = sys.files.get(PATHS.outboxFile('billing', DAY))?.length ?? 0
    const same = { ...host, sizes: { [`billing/${DAY}`]: size, 'billing-2/2026-11-10': 7 } }

    expect((await scanOutbox(sys, OFFICE, 'billing', 5, same.sizes)).envelopes).toEqual([])
    expect(seatAgain(same, 'billing').sizes).toEqual({ 'billing-2/2026-11-10': 7 })
    expect((await scanOutbox(sys, OFFICE, 'billing', 5, seatAgain(same, 'billing').sizes)).envelopes).toHaveLength(1)
  })

  test('the books hold nothing of the old seat but its cursors and what the name spent this month; nobody else’s are touched', () => {
    const env: Envelope = { id: 'm1', n: 1, ts: 1, from: 'manager', to: 'billing', kind: 'tell', text: 'x' }
    const both = <T,>(value: T): Record<string, T> => ({ billing: value, orders: value })
    const host = hostOf({
      ledger: { ...newLedger(), seq: { billing: 5, orders: 2 } },
      pending: both([env]),
      outgoing: both([env]),
      inflight: both(['m1']),
      seats: both(STATS),
      windows: both(77),
      spend: { month: '2026-11', seats: both(3) },
      onboardPending: ['billing', 'orders'],
      compacting: ['orders', 'billing'],
      told: ['fail:billing', 'refused:billing:9:web', 'fail:orders', 'fail:billing-2', 'pause:W-3'],
    })
    const before = JSON.stringify(host)

    expect(seatAgain(host, 'billing')).toEqual({ ...host, pending: { orders: [env] }, outgoing: { orders: [env] }, inflight: { orders: ['m1'] }, seats: { orders: STATS }, onboardPending: ['orders'], compacting: ['orders'], told: ['fail:orders', 'fail:billing-2', 'pause:W-3'] })
    expect(JSON.stringify(host)).toBe(before)
  })
})
