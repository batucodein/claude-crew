import { describe, expect, test } from 'claude-code/testing'

import { nextPromptUsd, warmthOf } from '../src/core/books'
import { START_STAMP, effective, launchKey } from '../src/core/config'
import { LIMIT_CUT } from '../src/core/frames'
import type { Reading, SeatRecord, SeatStats, WindowLine } from '../src/core/types'
import { loadHost } from '../src/io/office'
import { appendWindow, writeBeat } from '../src/io/window'
import { HOME, MANAGER_SESSION, MINUTE, OFFICE, SECOND, latch, simOf as wired } from './helpers/sim'
import type { MemberRun, Sim } from './helpers/sim'

// The figures the screens of review 2 are drawn from, as the office keeps them (G1, G2, G4, G6): a stamp for every
// request the office knows of, the model and the settings of a seat's last run, and what the seat last did. With the
// real office on the machine in memory (tests/helpers/sim.ts). The pure rules are in tests/books.test.ts,
// tests/prices.test.ts and tests/copies.test.ts; the stream's side in tests/stream.test.ts and tests/runner.test.ts.
//
// Nothing here proves that a seat the books call warm reads its cache at the provider: no real session was run.

const simOf = (init: Parameters<typeof wired>[0] = {}): Promise<Sim> => wired({ ...init, readings: false })

/** The machine is a Mac and `chmod` works: a member's window script can be written (a clear writes one). */
function machine(sim: Sim): void {
  sim.knobs.exec = argv => {
    if (argv[0] === 'uname') return { code: 0, stdout: 'Darwin 25.2.0\n', stderr: '' }
    if (argv[0] === 'chmod') return { code: 0, stdout: '', stderr: '' }

    return undefined
  }
}

/** The boss asks for a feature: the manager opens W-1 and orders `seat` in it. */
async function order(sim: Sim, seat = 'orders', text = 'Add discount codes to checkout\n\nThe codes come from the catalog service.'): Promise<void> {
  await sim.boss(async manager => {
    expect(await manager.work({ action: 'open', title: 'checkout' })).toStartWith('W-1 opened.')
    expect(await manager.send({ kind: 'order', to: seat, work: 'W-1', text })).toStartWith('sent #m')
  })
}

/** One more order in W-1, which is open. */
async function again(sim: Sim, text = 'One more endpoint.', seat = 'orders'): Promise<void> {
  await sim.boss(async manager => {
    expect(await manager.send({ kind: 'order', to: seat, work: 'W-1', text })).toStartWith('sent #m')
  })
}

/** A member that reports `done` on every order of its batch. */
async function reports(run: MemberRun): Promise<void> {
  for (const one of run.mail) if (one.kind === 'order') expect(await run.send({ kind: 'report', status: 'done', text: `Did what ${one.id} asked.` })).toStartWith('sent #')
}

function stats(sim: Sim, seat = 'orders'): SeatStats {
  const found = sim.host().seats[seat]

  if (found === undefined) throw new Error(`the books have no seat ${seat}`)

  return found
}

/** The four figures of G1 as the books hold them. */
const stamp = (sim: Sim, seat = 'orders'): Pick<SeatStats, 'lastRequestAt' | 'model' | 'cacheShort' | 'launchKey'> => {
  const { lastRequestAt, model, cacheShort, launchKey: key } = stats(sim, seat)

  return { lastRequestAt, model, cacheShort, launchKey: key }
}

/** The key of the settings a member has now. */
const keyOf = (sim: Sim, seat = 'orders'): string => launchKey(effective(sim.crew(), sim.member(seat)))

/** What is on disk: the books a member's own window reads. */
async function onDisk(sim: Sim, seat = 'orders'): Promise<SeatStats | undefined> {
  const got = await loadHost(sim.sys, OFFICE)

  return got.state === 'ok' ? got.host.seats[seat] : undefined
}

/** The member's own session reports: it has the role, and it is open. */
const beats = (sim: Sim, seat: string): Promise<void> => writeBeat(sim.sys, OFFICE, seat, { sessionId: sim.member(seat).sessionId, at: sim.sys.clock.now, open: true })

/** A turn of the boss in the member's window ended: its line, as the session writes it. */
const turnOf = (sim: Sim, seat: string, more: Partial<WindowLine> = {}): Promise<WindowLine> =>
  appendWindow(sim.sys, OFFICE, seat, { ts: sim.sys.clock.now, sessionId: sim.member(seat).sessionId, usd: 0.1, total: 0.1, in: 100, out: 20, model: 'claude-sonnet-5', context: 30_000, window: 200_000, changed: false, text: 'Looked at it.', branch: '', commit: '', files: null, ...more })

/** A reading of the manager's session as the wiring hands it over. */
function reading(usd: number | null, more: Partial<Reading> = {}): Reading {
  return { sessionId: MANAGER_SESSION, usd, contextTokens: 0, contextWindow: 200_000, model: '', ...more }
}

/** Millionths of a dollar: an estimate is compared at the precision money has here. */
const micro = (usd: number | undefined): number => Math.round((usd ?? 0) * 1e6)

/** Every git command of the machine that asked about a working tree's state. */
const stateAsked = (sim: Sim): string[][] => sim.git.ran.filter(argv => argv.includes('status') || argv.includes('log'))

// ---------------------------------------------------------------------------------------------------------------

describe('a stamp for every request of a member’s run (G1)', () => {
  test('a run that ended well: when its model last answered, which model that was, and the key of the settings it was started with; lastRunAt keeps its meaning', async () => {
    const sim = await simOf({ members: ['orders'] })
    let ending = 0

    // A seat the office has never run has no figures at all.
    expect(sim.host().seats.orders).toBeUndefined()

    sim.script('orders', async run => {
      await reports(run)
      run.work({ ms: 3 * MINUTE })
      ending = sim.sys.clock.now
    })
    await order(sim)

    const { lastRequestAt, lastRunAt } = stats(sim)

    // The run's last words arrive where it ends; it is settled a moment later.
    expect(lastRequestAt).toBeGreaterThanOrEqual(ending)
    expect(lastRequestAt).toBeLessThanOrEqual(lastRunAt)
    expect(lastRunAt - ending).toBeLessThan(10 * SECOND)
    expect(stamp(sim)).toEqual({ lastRequestAt, model: 'claude-sonnet-5', cacheShort: false, launchKey: keyOf(sim) })
    expect(keyOf(sim)).toBe(`sonnet|medium|Bash,PowerShell,Read,Edit,Write,Glob,Grep||||s${START_STAMP}`)
    // On disk too: a member's own window reads the books there.
    expect(await onDisk(sim)).toMatchObject(stamp(sim))
    expect(warmthOf(stats(sim), sim.sys.clock.now, { key: keyOf(sim) })?.word).toBe('warm')
  })

  test('the stamp is the run’s last answer, not its settlement: a run that hangs for 44 minutes after it and then dies was last heard of 44 minutes ago', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })
    let answered = 0

    sim.script('orders', async run => {
      // The model answers for the last time: it asks a colleague. Then a command it started hangs, and the run dies.
      expect(await run.send({ kind: 'ask', to: 'payments', text: 'Which queue do refunds go to?' })).toStartWith('sent #')
      answered = sim.sys.clock.now
      run.work({ ms: 44 * MINUTE })

      return { fail: { stderr: 'the command never came back' } }
    })
    sim.script('payments', () => new Promise(() => undefined))
    await order(sim)

    const { lastRequestAt, lastRunAt } = stats(sim)

    expect(Math.abs(lastRequestAt - answered)).toBeLessThan(10 * SECOND)
    expect(sim.sys.clock.now - lastRequestAt).toBeGreaterThanOrEqual(44 * MINUTE)
    // A failed run is no run that ended well: `lastRunAt` is not its business.
    expect(lastRunAt).toBe(0)
    // Its model did answer, so the rest of the stamp is that run's too.
    expect(stamp(sim)).toMatchObject({ model: 'claude-sonnet-5', launchKey: keyOf(sim) })
    expect(warmthOf(stats(sim), sim.sys.clock.now, { key: keyOf(sim) })).toMatchObject({ word: 'warm' })
    expect(warmthOf(stats(sim), sim.sys.clock.now + 12 * MINUTE, { key: keyOf(sim) })).toMatchObject({ word: 'cold' })
  })

  test('a run that never reached its model leaves every figure as it was', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', reports)
    await order(sim)

    const before = stamp(sim)

    sim.sys.clock.now += 20 * MINUTE
    sim.knobs.cannotStart.set('orders', 'spawn claude ENOENT')
    await again(sim)

    expect(stats(sim).hold).toBeDefined()
    expect(stamp(sim)).toEqual(before)
  })

  test('the key is of the settings the run was started with: a model the boss changes while it runs makes the seat cold, and takes its price away', async () => {
    const sim = await simOf({ members: ['orders'] })
    const gate = latch()

    machine(sim)
    sim.script('orders', async run => {
      await gate.opened
      await reports(run)
    })
    await order(sim)
    await sim.until(() => sim.runs.length === 1, 'the run of orders')

    const started = keyOf(sim)

    expect(await sim.office.set('orders', ['model=opus'])).toContain('opus')
    gate.open()
    await sim.settle()

    expect(stats(sim).launchKey).toBe(started)
    expect(keyOf(sim)).not.toBe(started)

    const warmth = warmthOf(stats(sim), sim.sys.clock.now, { key: keyOf(sim) })

    // A minute old, and cold: the next request goes to another model, which reads nothing of this one's cache.
    expect(warmth).toMatchObject({ word: 'cold' })
    expect(warmth?.ageMs).toBeLessThan(MINUTE)
    // No price either, whatever the boss has entered for the model that ran: the one that will answer has not run.
    expect(nextPromptUsd(stats(sim), warmth, { key: keyOf(sim), own: { 'claude-sonnet-5': { input: 3, cacheWrite: 6, cacheRead: 0.3, output: 15 } } })).toBeUndefined()

    // Its next run is started with the new settings, and the books follow.
    sim.script('orders', reports)
    await again(sim)
    expect(stats(sim).launchKey).toBe(keyOf(sim))
    expect(warmthOf(stats(sim), sim.sys.clock.now, { key: keyOf(sim) })?.word).toBe('warm')
  })

  test('cacheShort: a run whose own conversation wrote five-minute entries and no one-hour ones; a result that does not say leaves it, one-hour entries take it back', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', reports)
    sim.knobs.cache = '5m'
    await order(sim)
    expect(stats(sim).cacheShort).toBe(true)

    // Such a seat is warm for minutes, not for an hour.
    const at = stats(sim).lastRequestAt

    expect(warmthOf(stats(sim), at + 3 * MINUTE, { key: keyOf(sim) })?.word).toBe('warm')
    expect(warmthOf(stats(sim), at + 5 * MINUTE, { key: keyOf(sim) })?.word).toBe('cold')

    sim.knobs.cache = undefined
    await again(sim)
    expect(stats(sim).cacheShort).toBe(true)

    sim.knobs.cache = '1h'
    await again(sim)
    expect(stats(sim).cacheShort).toBe(false)
    expect(warmthOf(stats(sim), stats(sim).lastRequestAt + 5 * MINUTE, { key: keyOf(sim) })?.word).toBe('warm')
  })

  test('a compaction stamps the seat where it is settled and leaves what is known of its cache’s lifetime; one that fails stamps nothing', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', reports)
    sim.knobs.cache = '5m'
    await order(sim)

    const ran = stamp(sim)

    sim.sys.clock.now += 20 * MINUTE
    sim.knobs.compactFails = true
    expect(await sim.office.compact('orders')).toBe('orders: compacting')
    await sim.settle()
    expect(sim.compactions).toEqual(['orders'])
    expect(stamp(sim)).toEqual(ran)

    sim.knobs.compactFails = false
    expect(await sim.office.compact('orders')).toBe('orders: compacting')
    await sim.settle()
    expect(sim.compactions).toEqual(['orders', 'orders'])
    expect(stamp(sim).lastRequestAt).toBeGreaterThanOrEqual(ran.lastRequestAt + 20 * MINUTE)
    expect(stamp(sim).lastRequestAt).toBeLessThanOrEqual(sim.sys.clock.now)
    // The compaction's own result names no cache write of the conversation's: the lifetime stays as the last run showed it.
    expect(stamp(sim)).toMatchObject({ model: 'claude-sonnet-5', cacheShort: true, launchKey: keyOf(sim) })
  })

  test('a clear sets all four back, as it sets the context back: the new conversation has no word; what the seat last did stays', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim)
    sim.script('orders', reports)
    sim.knobs.cache = '5m'
    await order(sim)
    expect(stamp(sim)).toMatchObject({ model: 'claude-sonnet-5', cacheShort: true })

    const did = stats(sim).record

    expect(did?.task).toBe('W-1 Add discount codes to checkout')
    expect(await sim.office.clear('orders')).toBe('orders: cleared')
    await sim.settle()

    expect(stamp(sim)).toEqual({ lastRequestAt: 0, model: '', cacheShort: false, launchKey: '' })
    expect(stats(sim).contextTokens).toBe(0)
    expect(warmthOf(stats(sim), sim.sys.clock.now, { key: keyOf(sim) })).toBeUndefined()
    // The next conversation is told what the last one left.
    expect(stats(sim).record).toEqual(did)
    expect(await onDisk(sim)).toMatchObject({ lastRequestAt: 0, model: '', cacheShort: false, launchKey: '', record: did })
  })

  test('a conversation that was lost: the one that starts in its place has made no request until its first run is settled', async () => {
    const sim = await simOf({ members: ['orders'] })
    const gate = latch()

    sim.script('orders', reports)
    await order(sim)
    expect(stamp(sim).lastRequestAt).toBeGreaterThan(0)

    sim.forget('orders')
    sim.script('orders', async run => {
      await gate.opened
      await reports(run)
    })
    await again(sim)
    // Its resume was refused ("No conversation found"); the conversation is started anew, and that run is at work.
    await sim.until(() => sim.runs.length === 2 && sim.runs[1]?.fresh === true, 'the new conversation’s first run')
    expect(stamp(sim)).toEqual({ lastRequestAt: 0, model: '', cacheShort: false, launchKey: '' })

    gate.open()
    await sim.settle()
    expect(stamp(sim)).toMatchObject({ model: 'claude-sonnet-5', launchKey: keyOf(sim) })
    expect(stamp(sim).lastRequestAt).toBeGreaterThan(0)
  })

  test('the row of a seat the office ran, at the office’s own looks: warm with the minutes since its last answer, cold 55 minutes after it with nothing else happening, and priced once the boss has priced its model', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', reports)
    await order(sim)

    const asked = stats(sim).lastRequestAt

    expect(sim.sys.clock.now - asked).toBeLessThan(10 * SECOND)
    expect(sim.row('orders')).toMatchObject({ warmth: 'warm', warmMin: 0, nextUsd: null })

    // Nothing happens but the office's timer: each look draws the row from the clock of that look.
    await sim.tick(12 * MINUTE)
    expect(sim.row('orders')).toMatchObject({ warmth: 'warm', warmMin: 12 })
    await sim.tick(42 * MINUTE)
    expect(sim.row('orders')).toMatchObject({ warmth: 'warm', warmMin: 54 })
    expect(sim.office.status().split('\n')[1]).toEndWith('% · warm')
    await sim.tick(MINUTE)
    // No run was started and no model was asked: the clock alone made it cold. `sonnet` has no price in the table.
    expect(sim.runs).toHaveLength(1)
    expect(stats(sim).lastRequestAt).toBe(asked)
    expect(sim.row('orders')).toMatchObject({ warmth: 'cold', warmMin: null, nextUsd: null })
    expect(sim.office.status().split('\n')[1]).toEndWith('% · cold')

    // The boss types a price for the model that ran into crew.json: the next look prices the cold seat's next prompt.
    const file = `${OFFICE}/crew.json`
    const typed = JSON.parse(sim.sys.files.get(file) ?? '{}') as Record<string, unknown>

    sim.sys.files.set(file, JSON.stringify({ ...typed, prices: { 'claude-sonnet-5': { input: 3, cacheWrite: 6, cacheRead: 0.3, output: 15 } } }, null, 2))
    await sim.tick(5 * SECOND)
    expect(sim.crew().prices).toEqual({ 'claude-sonnet-5': { input: 3, cacheWrite: 6, cacheRead: 0.3, output: 15 } })
    expect(stats(sim).contextTokens).toBeGreaterThan(0)
    expect(micro(sim.row('orders').nextUsd ?? undefined)).toBe(stats(sim).contextTokens * 6)
  })

  test('the figures are in host.json and are read back by an office that starts: none is lost at the next read', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', reports)
    sim.knobs.cache = '5m'
    await order(sim)

    const before = { ...stamp(sim), record: stats(sim).record }

    expect(before.record).toBeDefined()
    await sim.restart()
    expect({ ...stamp(sim), record: stats(sim).record }).toEqual(before)
  })
})

describe('a turn in a member’s own window, and the manager’s turns (G1)', () => {
  test('a window turn stamps its own time and its model, with the key of the member’s settings; the lifetime of its cache is not known from it', async () => {
    const sim = await simOf({ members: ['orders'] })
    const at = sim.sys.clock.now - 7 * MINUTE

    await turnOf(sim, 'orders', { ts: at, model: 'claude-haiku-5-5' })
    await sim.tick(5 * SECOND)

    expect(stamp(sim)).toEqual({ lastRequestAt: at, model: 'claude-haiku-5-5', cacheShort: false, launchKey: keyOf(sim) })
    expect(warmthOf(stats(sim), sim.sys.clock.now, { key: keyOf(sim) })).toMatchObject({ word: 'warm' })
    // The price of a cold prompt is that model's: 30,000 tokens on Haiku at $0.20 a million.
    expect(micro(nextPromptUsd(stats(sim), warmthOf(stats(sim), at + 2 * 60 * MINUTE, { key: keyOf(sim) }), { key: keyOf(sim) }))).toBe(6000)
  })

  test('a line that is booked late does not set the seat back behind a run that ended after it; a line of another conversation stamps nothing', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', reports)
    await order(sim)

    const ran = stamp(sim)

    await turnOf(sim, 'orders', { ts: ran.lastRequestAt - 30 * MINUTE })
    await turnOf(sim, 'orders', { ts: sim.sys.clock.now + SECOND, sessionId: 'cccccccc-0000-4000-8000-000000000000', model: 'claude-haiku-5-5' })
    await sim.tick(5 * SECOND)

    expect(stamp(sim)).toEqual(ran)
  })

  test('a /clear the boss typed in the window, found by its last line when the window is closed: the seat starts with no stamp of the old conversation and takes that line’s', async () => {
    const sim = await simOf({ members: ['orders'] })
    const TYPED = 'cccccccc-0000-4000-8000-000000000000'

    machine(sim)
    sim.script('orders', reports)
    sim.knobs.cache = '5m'
    await order(sim)
    expect(stamp(sim)).toMatchObject({ model: 'claude-sonnet-5', cacheShort: true })

    const at = sim.sys.clock.now + 5 * MINUTE

    sim.sys.clock.now = at
    await turnOf(sim, 'orders', { ts: at, sessionId: TYPED, model: 'claude-haiku-5-5', context: 12_000 })
    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId: TYPED, at, open: false })
    await sim.tick(5 * SECOND)

    expect(sim.member('orders').sessionId).toBe(TYPED)
    // The lifetime the old conversation's run showed is not known of the new one.
    expect(stamp(sim)).toEqual({ lastRequestAt: at, model: 'claude-haiku-5-5', cacheShort: false, launchKey: keyOf(sim) })
  })

  test('the manager: every reading of a turn stamps its seat, the reading of a turn’s end names its model; it has no settings here and no known lifetime', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.office.turnStart('boss', reading(1))
    await sim.rest()

    const started = sim.sys.clock.now

    expect(stamp(sim, 'manager')).toEqual({ lastRequestAt: started, model: '', cacheShort: false, launchKey: '' })

    sim.sys.clock.now += 2 * MINUTE
    sim.office.turnEnd(reading(1.25, { model: 'claude-fable-5-2', contextTokens: 100_000 }))
    await sim.settle()

    expect(stamp(sim, 'manager')).toEqual({ lastRequestAt: started + 2 * MINUTE, model: 'claude-fable-5-2', cacheShort: false, launchKey: '' })
    expect(await onDisk(sim, 'manager')).toMatchObject({ lastRequestAt: started + 2 * MINUTE, model: 'claude-fable-5-2' })

    // No key to compare: the clock alone decides, and a cold manager's prompt has the price of its model.
    const later = started + 2 * 60 * MINUTE
    const warmth = warmthOf(stats(sim, 'manager'), later)

    expect(warmthOf(stats(sim, 'manager'), started + 30 * MINUTE)).toMatchObject({ word: 'warm' })
    expect(warmth).toMatchObject({ word: 'cold' })
    expect(micro(nextPromptUsd(stats(sim, 'manager'), warmth))).toBe(1_600_000)

    // A reading taken after a compaction of its conversation is one more moment its model was asked.
    sim.sys.clock.now = later
    sim.office.reading(reading(1.3))
    await sim.settle()
    expect(stamp(sim, 'manager').lastRequestAt).toBe(later)
  })

  test('the manager’s conversation changed (/clear, another one resumed): nothing of the old one’s stamp stays', async () => {
    const sim = await simOf({ members: ['orders'] })
    const NEXT = 'cccccccc-0000-4000-8000-000000000003'

    sim.office.turnStart('boss', reading(1))
    sim.office.turnEnd(reading(1.25, { model: 'claude-fable-5-2' }))
    await sim.settle()
    expect(stamp(sim, 'manager').model).toBe('claude-fable-5-2')

    sim.sys.clock.now += 3 * 60 * MINUTE
    sim.knobs.managerSession = NEXT
    sim.office.turnStart('boss', reading(0.9, { sessionId: NEXT }))
    await sim.settle()

    // The new conversation's turn has begun (its reading is the stamp); which model answers is not known before it ends.
    expect(stamp(sim, 'manager')).toEqual({ lastRequestAt: sim.sys.clock.now, model: '', cacheShort: false, launchKey: '' })
  })
})

// ---------------------------------------------------------------------------------------------------------------

describe('what a seat last did (G6): written where a run is settled, with no model call', () => {
  const TREE = [' M src/checkout.ts', ' M src/discount.ts', 'A  tests/discount.test.ts']

  test('the task is the work id and the first line of the order, `last` the first line of the run’s last report, and git says the branch, the commit, the count and the first three names', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      // What the member's work leaves in its folder.
      sim.git.repo('/code/orders', { branch: 'crew/orders/W-1', changed: TREE, untracked: ['notes.md'] })
      expect(await run.send({ kind: 'report', status: 'partial', text: 'Halfway: the codes are read.' })).toStartWith('sent #')
      expect(await run.send({ kind: 'report', status: 'done', text: 'Discount codes are validated in checkout.ts; tests pass\n\nThe catalog is asked once per cart.' })).toStartWith('sent #')

      // The mod ends such a run itself, with this word.
      return { text: 'done' }
    })
    await order(sim)

    const record = stats(sim).record

    expect(record).toEqual({
      at: stats(sim).lastRunAt,
      task: 'W-1 Add discount codes to checkout',
      last: 'Discount codes are validated in checkout.ts; tests pass',
      branch: 'crew/orders/W-1',
      commit: 'fef4adb',
      files: 4,
      names: ['src/checkout.ts', 'src/discount.ts', 'tests/discount.test.ts'],
    })
    expect((await onDisk(sim))?.record).toEqual(record)

    // Git was asked twice, in the folder the member works in, and never for the index's lock.
    expect(stateAsked(sim)).toEqual([
      ['git', '-C', '/code/orders', '-c', 'core.fsmonitor=false', '--no-optional-locks', 'status', '--porcelain', '-z', '--branch'],
      ['git', '-C', '/code/orders', 'log', '-1', '--format=%h'],
    ])
    // No model was asked for any of it: the run itself is the one child that was started.
    expect(sim.sys.spawned).toHaveLength(1)
    expect(sim.compactions).toEqual([])
  })

  test('a report that reaches the office only with the run’s last lines is the run’s last report all the same', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      expect(await run.send({ kind: 'report', status: 'done', text: 'The endpoint is built.' }, 'late')).toStartWith('sent #')

      return { text: 'done' }
    })
    await order(sim)

    expect(stats(sim).record).toMatchObject({ task: 'W-1 Add discount codes to checkout', last: 'The endpoint is built.' })
  })

  test('a run that sent no report: `last` is the first line of its final text; never one of the mod’s own texts', async () => {
    /** The record after a first run that ends with `text` and no report. (The office then nudges the seat: that run is held.) */
    const after = async (text: string): Promise<SeatRecord | undefined> => {
      const sim = await simOf({ members: ['orders'] })
      const gate = latch()

      sim.script('orders', async run => {
        if (run.nth === 1) return { text }

        await gate.opened
      })
      await order(sim)
      await sim.until(() => sim.runs.length === 2, 'the nudge for the order it did not report on')

      const record = stats(sim).record

      gate.open()
      await sim.settle()

      return record
    }

    expect(await after('I looked at the checkout code.\nMore tomorrow.')).toMatchObject({ task: 'W-1 Add discount codes to checkout', last: 'I looked at the checkout code.' })
    expect((await after('done'))?.last).toBe('')
    expect((await after(' Done.\n'))?.last).toBe('')
    // A seat with no limit whose run ends with the office's line has finished a run like any other; the line is still not its own.
    expect((await after(LIMIT_CUT))?.last).toBe('')
  })

  test('a report of an earlier run is not this run’s: a run that only asked has its own last words', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      if (run.nth === 1) {
        await reports(run)

        return { text: 'done' }
      }

      return { text: 'Read the new order; I start tomorrow.' }
    })
    await order(sim)
    expect(stats(sim).record?.last).toStartWith('Did what m')

    await again(sim, 'Add a refund endpoint.')
    expect(stats(sim).record).toMatchObject({ task: 'W-1 Add a refund endpoint.', last: 'Read the new order; I start tomorrow.' })
  })

  test('a run that was woken by a colleague’s reply works on the order it already had: the newest open order it has read; and a report on it names it from the office’s copy', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })
    const gate = latch()

    sim.script('payments', async run => {
      for (const one of run.mail) if (one.kind === 'ask') expect(await run.send({ kind: 'reply', re: one.id, text: 'Use the settlement queue.' })).toStartWith('sent #')
    })
    sim.script('orders', async run => {
      if (run.nth === 1) {
        expect(await run.send({ kind: 'ask', to: 'payments', text: 'Which queue do refunds go to?' })).toStartWith('sent #')

        return { text: 'Asked payments; the answer wakes me.' }
      }

      if (run.nth === 2) return { text: 'Got the queue. Building.' }

      // The office nudges it for the order it has not reported on: this run answers that.
      await gate.opened
      expect(await run.send({ kind: 'report', status: 'done', text: 'Refunds go to the settlement queue.' })).toStartWith('sent #')

      return { text: 'done' }
    })
    await order(sim)
    await sim.until(() => sim.woke('orders').length === 3, 'the nudge')

    // Its second run carried the reply alone, and sent no report.
    expect(sim.runs.filter(run => run.seat === 'orders')[1]?.frame).not.toContain('order from')
    expect(stats(sim).record).toMatchObject({ task: 'W-1 Add discount codes to checkout', last: 'Got the queue. Building.' })
    // A colleague that only answered an ask worked on no order of its own.
    expect(stats(sim, 'payments').record).toMatchObject({ task: '', last: 'ok' })

    // Its third run carries the nudge alone and reports: the item is closed by then, and its text is the office's copy.
    gate.open()
    await sim.settle()
    expect(sim.runs.filter(run => run.seat === 'orders')[2]?.frame).not.toContain('order from')
    expect(sim.open()).toEqual([])
    expect(stats(sim).record).toMatchObject({ task: 'W-1 Add discount codes to checkout', last: 'Refunds go to the settlement queue.' })
  })

  test('a custom member has no repository: its record has the task and its last words, and git is not asked', async () => {
    const sim = await simOf()

    sim.script('backlog', async run => {
      // Its first run is its onboarding; the second carries the order.
      if (run.nth === 1) expect(await run.card({ purpose: 'Keeps the backlog in order.' })).toContain('saved')

      expect(await run.send({ kind: 'report', status: 'done', work: run.nth === 1 ? 'onboard' : 'W-1', text: run.nth === 1 ? 'Saved my card.' : 'The tickets are sorted, oldest first.' })).toStartWith('sent #')
    })
    expect(await sim.office.hire({ custom: true, name: 'backlog', job: 'Keep the backlog in order.', cwd: HOME })).toStartWith('hired backlog')
    await sim.settle()
    expect(stats(sim, 'backlog').record).toMatchObject({ task: 'onboard', last: 'Saved my card.', files: null })

    await order(sim, 'backlog', 'Sort the open tickets by age.')

    expect(sim.runs.map(run => run.seat)).toEqual(['backlog', 'backlog'])
    expect(stats(sim, 'backlog').record).toEqual({ at: stats(sim, 'backlog').lastRunAt, task: 'W-1 Sort the open tickets by age.', last: 'The tickets are sorted, oldest first.', branch: '', commit: '', files: null, names: [] })
    expect(stateAsked(sim)).toEqual([])
  })

  test('git is asked in the folder the member works in: the boss’s own tree for a service hired before copies, the copy for one hired into a copy; never with the optional locks', async () => {
    // A service of an office made before copies: its root is the boss's repo itself.
    const legacy = await simOf({ members: ['orders'] })

    legacy.script('orders', reports)
    await order(legacy)
    expect(legacy.member('orders')).toMatchObject({ root: '/code/orders' })
    expect(legacy.member('orders').worktree).toBeUndefined()
    expect(stateAsked(legacy).map(argv => argv.slice(0, 6).filter(word => word !== '-c' && word !== 'core.fsmonitor=false').slice(0, 4))).toEqual([
      ['git', '-C', '/code/orders', '--no-optional-locks'],
      ['git', '-C', '/code/orders', 'log'],
    ])

    // A hire of today: the member works in its copy, and that is the tree git is asked about.
    const sim = await simOf()

    sim.script('orders', async run => {
      expect(await run.card({ purpose: 'Takes orders.', provides: ['POST /orders'] })).toContain('saved')
      await reports(run)
    })
    expect(await sim.office.hire({ path: '/code/orders', cwd: '/code' })).toStartWith('hired orders')
    await sim.settle()

    const copy = sim.member('orders').worktree

    expect(copy).toBe(`${OFFICE}/members/orders/repo`)
    expect(sim.member('orders').root).toBe(copy)
    // (The hire itself asks about the boss's tree before it copies it; the two questions of a settled run are these.)
    expect(sim.git.ran.filter(argv => argv.includes('--branch') || argv.includes('log')).map(argv => argv.slice(0, 6).filter(word => word !== '-c' && word !== 'core.fsmonitor=false').slice(0, 4))).toEqual([
      ['git', '-C', copy, '--no-optional-locks'],
      ['git', '-C', copy, 'log'],
    ])
    expect(stats(sim).record).toMatchObject({ branch: 'crew/orders/_home', files: 0 })
  })

  test('the onboarding run: the task is the work id alone, the office’s own order text is not quoted', async () => {
    const sim = await simOf()

    sim.script('orders', async run => {
      expect(await run.card({ purpose: 'Takes orders.', provides: ['POST /orders'] })).toContain('saved')
      expect(await run.send({ kind: 'report', status: 'done', text: 'Read the repo and saved my card.' })).toStartWith('sent #')
    })
    expect(await sim.office.hire({ path: '/code/orders', cwd: '/code' })).toStartWith('hired orders')
    await sim.settle()

    expect(stats(sim).record).toMatchObject({ task: 'onboard', last: 'Read the repo and saved my card.', branch: 'crew/orders/_home', commit: 'fef4adb', files: 0, names: [] })
  })

  test('a run that never reached its model leaves the record as it was; a failed run whose model answered writes one, with what it left', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', reports)
    await order(sim)

    const first = stats(sim).record

    expect(first?.last).toBe('Did what m1 asked.')

    sim.knobs.cannotStart.set('orders', 'spawn claude ENOENT')
    await again(sim, 'Add a refund endpoint.')
    expect(stats(sim).record).toEqual(first)

    // The boss lets it run again; this time the model works, changes a file, and the run dies.
    sim.knobs.cannotStart.delete('orders')
    sim.script('orders', () => {
      sim.git.repo('/code/orders', { changed: [' M src/refund.ts'] })

      return { fail: { stderr: 'killed' } }
    })
    expect(await sim.office.run('orders')).toContain('orders')
    await sim.settle()

    expect(stats(sim).record).toMatchObject({ task: 'W-1 Add a refund endpoint.', last: '', branch: 'main', files: 1, names: ['src/refund.ts'] })
    expect(stats(sim).record?.at).toBeGreaterThan(first?.at ?? 0)
  })

  test('the text of a run that failed is the engine’s error, not the member’s last words: its record has none', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', () => ({ fail: { result: 'API Error: the provider is overloaded', text: 'API Error: the provider is overloaded' } }))
    await order(sim)

    expect(sim.runs.map(run => run.ended)).toEqual(['failed'])
    expect(stats(sim).record).toMatchObject({ task: 'W-1 Add discount codes to checkout', last: '' })
  })

  test('a run that was cut at the spend limit: it is stamped like any run whose model answered, and its record names the order it was cut on and never the office’s line', async () => {
    /** `orders` has a limit of $1; its run does `work` and is then cut by the mod. */
    const cut = async (work: (run: MemberRun) => Promise<void>): Promise<Sim> => {
      const sim = await simOf({ members: ['orders'] })

      sim.script('orders', async run => {
        await work(run)

        return { text: LIMIT_CUT, costUsd: 0.4 }
      })
      expect(await sim.office.limit('orders', '1')).toStartWith('orders: limit $1.00 a month')
      await order(sim)

      return sim
    }
    const sim = await cut(async () => undefined)

    // The seat is stopped, and its batch goes again later: the order is not delivered.
    expect(stats(sim)).toMatchObject({ cut: 'limit', runs: 1 })
    expect(sim.runs).toHaveLength(1)
    expect(sim.pending('orders')).toHaveLength(1)
    // Its model answered until the cut: the conversation is as warm as after any run.
    expect(stats(sim).lastRequestAt).toBeGreaterThan(0)
    expect(stamp(sim)).toEqual({ lastRequestAt: stats(sim).lastRequestAt, model: 'claude-sonnet-5', cacheShort: false, launchKey: keyOf(sim) })
    expect(stats(sim).record).toEqual({ at: stats(sim).lastRunAt, task: 'W-1 Add discount codes to checkout', last: '', branch: 'main', commit: 'fef4adb', files: 0, names: [] })
    expect(sim.row('orders')).toMatchObject({ phase: 'needs you', note: 'limit reached ($1.00)', warmth: 'warm', task: 'W-1 Add discount codes to checkout', last: '' })

    // What it reported before the cut is its last word.
    const told = await cut(async run => void expect(await run.send({ kind: 'report', status: 'partial', text: 'Halfway: the codes are read.' })).toStartWith('sent #'))

    expect(told.host().seats.orders?.cut).toBe('limit')
    expect(told.host().seats.orders?.record).toMatchObject({ task: 'W-1 Add discount codes to checkout', last: 'Halfway: the codes are read.' })
  })

  test('git that does not answer for the folder leaves no words: the task and the last words stand alone', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', reports)
    sim.git.script('status', { code: 128, stdout: '', stderr: 'fatal: not a git repository (or any of the parent directories): .git\n' })
    await order(sim)

    expect(stats(sim).record).toEqual({ at: stats(sim).lastRunAt, task: 'W-1 Add discount codes to checkout', last: 'Did what m1 asked.', branch: '', commit: '', files: null, names: [] })
    // The second question is not asked.
    expect(stateAsked(sim)).toHaveLength(1)
  })

  test('git is asked outside the office’s mutex, and an answer that comes late never lands on the record of a later run', async () => {
    const sim = await simOf({ members: ['orders'] })
    const slow = latch()
    let held = 0

    sim.script('orders', reports)
    // The first question about the first run's folder hangs; every later one is answered at once.
    sim.knobs.gitGate = command => (command.includes(' status ') && held++ === 0 ? slow.opened : undefined)
    // The boss's turn by hand: the office is not at rest while git has not answered, and `sim.boss` waits for that.
    sim.office.turnStart('boss')
    expect(await sim.office.work({ action: 'open', title: 'checkout' })).toStartWith('W-1 opened.')
    expect(await sim.office.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Add discount codes to checkout' })).toStartWith('sent #m')
    sim.office.turnEnd()
    await sim.rest()

    // The run is settled and the task is in the books; git's words are still on their way.
    expect(sim.runs.map(run => run.ended)).toEqual(['ok'])
    expect(stats(sim).record).toMatchObject({ task: 'W-1 Add discount codes to checkout', branch: '', files: null })
    // The office answers meanwhile: nothing of this stands under its mutex.
    expect(await sim.office.limit('orders', 'none')).toBe('orders: no limit')

    sim.git.repo('/code/orders', { changed: [' M src/refund.ts'] })
    sim.office.turnStart('boss')
    expect(await sim.office.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Add a refund endpoint.' })).toStartWith('sent #m')
    sim.office.turnEnd()
    await sim.rest()

    const second = stats(sim).record

    expect(second).toMatchObject({ task: 'W-1 Add a refund endpoint.', branch: 'main', files: 1, names: ['src/refund.ts'] })

    // The first run's answer arrives now: it is that run's, and that record is gone.
    sim.git.repo('/code/orders', { changed: [] })
    slow.open()
    await sim.settle()
    expect(stats(sim).record).toEqual(second)
  })
})

describe('what a seat last did (G6): a turn in its own window feeds the same fields', () => {
  test('no task, `last` is the first line of the member’s answer, and git’s words are the line’s when the turn changed something; the line names no files', async () => {
    const sim = await simOf({ members: ['orders'] })
    const at = sim.sys.clock.now

    await beats(sim, 'orders')
    await turnOf(sim, 'orders', { ts: at, changed: true, text: 'Renamed the handler and ran the tests.\nAll green.', branch: 'crew/orders/direct', commit: 'bff67ce', files: 3 })
    await sim.tick(5 * SECOND)

    expect(stats(sim).record).toEqual({ at, task: '', last: 'Renamed the handler and ran the tests.', branch: 'crew/orders/direct', commit: 'bff67ce', files: 3, names: [] })
    // The office asks git nothing for a window's turn: the line carries what the window asked.
    expect(stateAsked(sim)).toEqual([])
  })

  test('a turn that changed nothing leaves git’s words as the record had them, with the names a run found', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      sim.git.repo('/code/orders', { changed: [' M src/checkout.ts'] })
      await reports(run)
    })
    await order(sim)
    expect(stats(sim).record).toMatchObject({ task: 'W-1 Add discount codes to checkout', branch: 'main', files: 1, names: ['src/checkout.ts'] })

    const at = sim.sys.clock.now + SECOND

    await turnOf(sim, 'orders', { ts: at, text: 'It validates the code before the total is computed.' })
    await sim.tick(5 * SECOND)

    expect(stats(sim).record).toEqual({ at, task: '', last: 'It validates the code before the total is computed.', branch: 'main', commit: 'fef4adb', files: 1, names: ['src/checkout.ts'] })
  })

  test('a turn the mod cut at the limit says nothing of the work: its line’s text is the office’s own', async () => {
    const sim = await simOf({ members: ['orders'] })
    const at = sim.sys.clock.now

    await turnOf(sim, 'orders', { ts: at, text: LIMIT_CUT })
    await sim.tick(5 * SECOND)

    const record: SeatRecord | undefined = stats(sim).record

    expect(record).toEqual({ at, task: '', last: '', branch: '', commit: '', files: null, names: [] })
  })
})
