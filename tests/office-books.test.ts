import { describe, expect, test } from 'claude-code/testing'

import type { HostFile, Reading, SpendLine } from '../src/core/types'
import { loadHost, readSpend } from '../src/io/office'
import { fire, HOME, latch, MANAGER_SESSION, MINUTE, NOON, OFFICE, SECOND, simOf as wired } from './helpers/sim'
import type { MemberRun, Sim } from './helpers/sim'
import { SLOW } from './helpers/slow'

// The books of a whole crew at work (PROTOCOL 10 Spend): what a run, a compaction and a turn of the manager leave in
// host.json and in the spend log, with the real office on the machine in memory (tests/helpers/sim.ts). The figures
// themselves (how a percentage, an unseen amount and the spend text are worked out) are in tests/books.test.ts.

/**
 * In this file a reading of the manager's session reaches the office only where a test hands one over itself: the
 * log then holds what the test is about and nothing else. The office as the wiring drives it, with a reading at every
 * turn (`wired`), is the last part of this file and every scenario of tests/office-sim.test.ts.
 */
const simOf = (init: Parameters<typeof wired>[0] = {}): Promise<Sim> => wired({ ...init, readings: false })

const DAY_MS = 24 * 60 * MINUTE
const NOV = `${OFFICE}/.crew/spend/2026-11.jsonl`
const DEC = `${OFFICE}/.crew/spend/2026-12.jsonl`

const cents = (usd: number | undefined): number => Math.round((usd ?? 0) * 100)

/** The lines of the spend log, of one month or of all. */
async function logOf(sim: Sim, month?: string): Promise<SpendLine[]> {
  const read = await readSpend(sim.sys, OFFICE, month)

  if ('unreadable' in read) throw new Error(`${read.unreadable} cannot be read`)

  return read.lines
}

/** The log as `seat kind cents`, one entry per line. */
const booked = async (sim: Sim, month?: string): Promise<string[]> => (await logOf(sim, month)).map(line => `${line.seat} ${line.kind} ${cents(line.usd)}`)

/** host.json as it is on disk. */
async function onDisk(sim: Sim): Promise<HostFile> {
  const got = await loadHost(sim.sys, OFFICE)

  if (got.state !== 'ok') throw new Error('no host.json that can be read')

  return got.host
}

/** A member that reports `done` on every order it is given. */
async function reports(run: MemberRun): Promise<void> {
  for (const one of run.mail) if (one.kind === 'order') expect(await run.send({ kind: 'report', status: 'done', text: `Did what ${one.id} asked.` })).toStartWith('sent #')
}

/** The boss opens a work item and orders `orders` in it. */
async function order(sim: Sim, title = 'checkout'): Promise<void> {
  await sim.boss(async manager => {
    const opened = await manager.work({ action: 'open', title })

    expect(await manager.send({ kind: 'order', to: 'orders', work: opened.split(' ')[0] ?? '', text: `Build ${title}.` })).toStartWith('sent #m')
  })
}

/** One more order in W-1, which is open. */
async function again(sim: Sim, text = 'One more endpoint.'): Promise<void> {
  await sim.boss(async manager => {
    expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text })).toStartWith('sent #m')
  })
}

/** A reading of the manager's session as the wiring hands it over. */
function reading(usd: number | null, more: Partial<Reading> = {}): Reading {
  return { sessionId: MANAGER_SESSION, usd, contextTokens: 0, contextWindow: 200_000, model: '', ...more }
}

describe('a member run in the books (PROTOCOL 10 Spend)', () => {
  test('a run is one line of the log: its seat, its works, the model its init named, its tokens and its own cost; the month’s record has the seat’s sum', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      expect(await run.send({ kind: 'report', status: 'done', work: 'W-1', text: 'Checkout is in.' })).toStartWith('sent #or1')
      expect(await run.send({ kind: 'report', status: 'done', work: 'W-2', text: 'Refunds are in.' })).toStartWith('sent #or2')

      return { costUsd: 0.5 }
    })
    await sim.boss(async manager => {
      expect(await manager.work({ action: 'open', title: 'checkout' })).toStartWith('W-1 opened.')
      expect(await manager.work({ action: 'open', title: 'refunds' })).toStartWith('W-2 opened.')
      expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build checkout.' })).toStartWith('sent #m1')
      expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-2', text: 'Build refunds.' })).toStartWith('sent #m2')
    })

    const lines = await logOf(sim, '2026-11')

    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ seat: 'orders', kind: 'run', works: ['W-1', 'W-2'], model: 'claude-sonnet-5', out: 40, usd: 0.5 })
    expect(lines[0]?.in).toBeGreaterThan(9000)
    expect(lines[0]?.ts).toBeGreaterThan(NOON)
    // The record a limit is judged by, in memory and on disk.
    expect(sim.host().spend).toEqual({ month: '2026-11', seats: { orders: 0.5 } })
    expect((await onDisk(sim)).spend).toEqual({ month: '2026-11', seats: { orders: 0.5 } })
    // The row has both figures: this month's and the seat's all-time one.
    expect(sim.row('orders')).toMatchObject({ monthUsd: 0.5, costUsd: 0.5 })
    // Its line of the status text ends with how full it is and with its word (G6).
    expect(sim.office.status().split('\n')[1]).toBe('orders · idle · sonnet·medium · $0.50 · 5% · warm')
    // The all-time figures stay as they were kept before.
    expect([cents(sim.host().works['W-1']?.costUsd), cents(sim.host().works['W-2']?.costUsd)]).toEqual([25, 25])
    expect(sim.host().seats.orders).toMatchObject({ runs: 1, tokensOut: 40 })
  })

  test('every run adds its line and its cost: the record is the sum of the month’s log', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('orders', async run => {
      await reports(run)

      return { costUsd: 0.25 }
    })
    // A run the engine put no price on is a run all the same.
    sim.script('payments', async run => {
      await reports(run)

      return { costUsd: 0 }
    })
    await sim.boss(async manager => {
      expect(await manager.work({ action: 'open', title: 'checkout' })).toStartWith('W-1 opened.')
      expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build checkout.' })).toStartWith('sent #m1')
      expect(await manager.send({ kind: 'order', to: 'payments', work: 'W-1', text: 'Charge the card.' })).toStartWith('sent #m2')
    })
    await again(sim)

    expect((await booked(sim)).sort()).toEqual(['orders run 25', 'orders run 25', 'payments run 0'])
    expect(sim.host().spend).toEqual({ month: '2026-11', seats: { orders: 0.5 } })
    expect(await sim.office.spend()).toBe('spend 2026-11 · $0.50\norders $0.50 · 2 runs\npayments $0.00 · 1 run\nW-1 $0.50')
  })

  test('a compaction is a line of its own kind, in no work', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      // Reading the code fills the conversation.
      run.work({ tokens: 40_000 })
      await reports(run)
    })
    await order(sim)

    expect(sim.compactions).toEqual(['orders'])
    expect(await booked(sim)).toEqual(['orders run 1', 'orders compact 2'])
    expect((await logOf(sim))[1]).toMatchObject({ kind: 'compact', works: [], model: 'claude-sonnet-5' })
    expect(cents(sim.host().spend.seats.orders)).toBe(3)
    // A compaction is the seat's alone: the work it followed is not charged for it.
    expect(cents(sim.host().works['W-1']?.costUsd)).toBe(1)
    expect(await sim.office.spend()).toBe('spend 2026-11 · $0.03\norders $0.03 · 1 run\nW-1 $0.01')
  })

  test('a run that failed but reported a cost was paid for: its seat, its work, the month and the log have it, and nothing is delivered', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      if (run.nth === 1) return { fail: { result: 'API Error: 529 overloaded', costUsd: 0.07 } }

      await reports(run)

      return undefined
    })
    await order(sim)

    expect(sim.host().seats.orders).toMatchObject({ runs: 0, attempts: 1 })
    expect(sim.pending('orders')).toEqual(['m1'])
    expect(cents(sim.host().seats.orders?.costUsd)).toBe(7)
    expect(cents(sim.host().works['W-1']?.costUsd)).toBe(7)
    expect(cents(sim.host().spend.seats.orders)).toBe(7)
    expect(await booked(sim)).toEqual(['orders run 7'])
    expect((await logOf(sim))[0]).toMatchObject({ works: ['W-1'], model: 'claude-sonnet-5', out: 40 })
    // The tokens it used are counted as a run's are: on its line and in the seat's figures.
    expect((await logOf(sim))[0]?.in).toBeGreaterThan(9000)
    expect(sim.host().seats.orders?.tokensOut).toBe(40)
    expect(sim.host().seats.orders?.tokensIn).toBe((await logOf(sim))[0]?.in)

    // The batch goes again and is delivered; both runs were paid for.
    await sim.tick(30 * SECOND)
    expect(sim.host().seats.orders).toMatchObject({ runs: 1, attempts: 0 })
    expect(await booked(sim)).toEqual(['orders run 7', 'orders run 1'])
    expect(cents(sim.host().spend.seats.orders)).toBe(8)
    expect(await sim.office.spend()).toBe('spend 2026-11 · $0.08\norders $0.08 · 2 runs\nW-1 $0.08')
  })

  test('a run that failed and named no cost books nothing and writes no line', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', () => ({ fail: { result: 'API Error: 529 overloaded' } }))
    await order(sim)

    expect(sim.host().seats.orders).toMatchObject({ runs: 0, attempts: 1, costUsd: 0 })
    expect(sim.host().spend).toEqual({ month: '2026-11', seats: {} })
    expect(sim.sys.files.has(NOV)).toBe(false)
    expect(await sim.office.spend()).toBe('spend 2026-11 · nothing recorded')
  })

  test('a compaction that failed and named no cost writes no line either', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.knobs.compactFails = true
    sim.script('orders', async run => {
      run.work({ tokens: 40_000 })
      await reports(run)
    })
    await order(sim)

    expect(sim.compactions).toEqual(['orders'])
    expect(await booked(sim)).toEqual(['orders run 1'])
    expect(cents(sim.host().spend.seats.orders)).toBe(1)
  })

  test('a batch with two messages of one work and one of another: the line names each work once, and each is charged half', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      expect(run.mail.map(one => one.kind)).toEqual(['order', 'tell', 'order'])
      expect(await run.send({ kind: 'report', status: 'done', work: 'W-1', text: 'Checkout is in.' })).toStartWith('sent #or1')
      expect(await run.send({ kind: 'report', status: 'done', work: 'W-2', text: 'Refunds are in.' })).toStartWith('sent #or2')

      return { costUsd: 0.6 }
    })
    await sim.boss(async manager => {
      expect(await manager.work({ action: 'open', title: 'checkout' })).toStartWith('W-1 opened.')
      expect(await manager.work({ action: 'open', title: 'refunds' })).toStartWith('W-2 opened.')
      expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build checkout.' })).toStartWith('sent #m1')
      expect(await manager.send({ kind: 'tell', to: 'orders', work: 'W-1', text: 'Mind the rounding rule of the cart.' })).toStartWith('sent #m2')
      expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-2', text: 'Build refunds.' })).toStartWith('sent #m3')
    })

    expect(sim.runs).toHaveLength(1)
    expect((await logOf(sim))[0]?.works).toEqual(['W-1', 'W-2'])
    // Two of the three messages are of W-1: it is one work of two all the same.
    expect([cents(sim.host().works['W-1']?.costUsd), cents(sim.host().works['W-2']?.costUsd)]).toEqual([30, 30])
    expect(await sim.office.spend()).toBe('spend 2026-11 · $0.60\norders $0.60 · 1 run\nW-1 $0.30 · W-2 $0.30')
  })
})

describe('spend the office did not see happen: found in the conversation’s running total (PROTOCOL 10 Spend)', () => {
  // The three tests of a run that was cut off (it died, the boss stopped it, a new hire's first run) rest on the sim
  // adding what such a child spent to its conversation's total. That the CLI does so is not on record: the tests
  // prove the office's arithmetic, and the real-session driver has to measure the fact (design section 11).
  test('a run that died without a result books nothing then; what it had spent is in the next run’s total and is booked as unseen', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      // The child dies after thirty cents of work: no result, so no figure of its own.
      if (run.nth === 2) return { fail: { stderr: 'Killed: 9', spent: 0.3 } }

      await reports(run)

      return undefined
    })
    await order(sim)
    expect(sim.host().seats.orders?.sessionUsd).toBe(0.01)

    await again(sim)
    expect(sim.host().seats.orders).toMatchObject({ runs: 1, attempts: 1 })
    expect(await booked(sim)).toEqual(['orders run 1'])
    expect(cents(sim.host().spend.seats.orders)).toBe(1)

    await sim.tick(30 * SECOND)
    expect(sim.host().seats.orders).toMatchObject({ runs: 2, attempts: 0 })
    expect(await booked(sim)).toEqual(['orders run 1', 'orders run 1', 'orders unseen 30'])
    expect((await logOf(sim))[2]).toMatchObject({ works: [], model: '', in: 0, out: 0 })
    expect(cents(sim.host().spend.seats.orders)).toBe(32)
    expect(cents(sim.host().seats.orders?.costUsd)).toBe(32)
    // The work is charged for the runs it got, not for what nobody saw.
    expect(cents(sim.host().works['W-1']?.costUsd)).toBe(2)
    expect(await sim.office.spend()).toBe('spend 2026-11 · $0.32\norders $0.32 · 2 runs\nW-1 $0.02')
  })

  test('a run the boss stopped: what it had spent by then is found when the seat runs again', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      if (run.nth === 2) {
        run.work({ usd: 0.2 })

        return void (await run.stopped)
      }

      await reports(run)

      return undefined
    })
    await order(sim)
    await again(sim)
    expect(await sim.office.halt('orders')).toBe('orders: stopped and paused')
    await sim.settle()
    expect(await booked(sim)).toEqual(['orders run 1'])

    expect(await sim.office.run('orders')).toBe('orders: running')
    await sim.settle()
    expect(await booked(sim)).toEqual(['orders run 1', 'orders run 1', 'orders unseen 20'])
    expect(cents(sim.host().spend.seats.orders)).toBe(22)
  })

  test('a turn that was cut names no cost of its own: the total has it', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      if (run.nth === 2) return { fail: { result: 'interrupted', spent: 0.12 } }

      await reports(run)

      return undefined
    })
    await order(sim)
    await again(sim)

    // No line of the run's own (it named no cost); the twelve cents its total shows were spent all the same.
    expect(await booked(sim)).toEqual(['orders run 1', 'orders unseen 12'])
    expect(sim.host().seats.orders).toMatchObject({ runs: 1, attempts: 1 })
    expect(cents(sim.host().spend.seats.orders)).toBe(13)
  })

  test('spend between two runs (a compaction typed by hand, a turn in the seat’s own window) is found by the next run', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', reports)
    await order(sim)
    sim.spendUnseen('orders', 0.45)
    await again(sim)

    expect(await booked(sim)).toEqual(['orders run 1', 'orders run 1', 'orders unseen 45'])
    expect(cents(sim.host().seats.orders?.sessionUsd)).toBe(47)

    // Nothing in between: the next run's total grew by its own cost alone.
    await again(sim, 'And one more.')
    expect(await booked(sim)).toEqual(['orders run 1', 'orders run 1', 'orders unseen 45', 'orders run 1'])
  })

  test('a conversation the books never saw the total of: its past is not booked, and the count starts at the first total', async () => {
    const sim = await simOf({ members: ['orders'] })

    // The conversation had cost five dollars before these books were kept (an office made by an older build).
    expect(sim.host().seats.orders?.sessionUsd).toBeUndefined()
    sim.spendUnseen('orders', 5)
    sim.script('orders', reports)
    await order(sim)

    expect(await booked(sim)).toEqual(['orders run 1'])
    expect(cents(sim.host().spend.seats.orders)).toBe(1)
    expect(sim.host().seats.orders?.sessionUsd).toBe(5.01)

    sim.spendUnseen('orders', 0.25)
    await again(sim)
    expect(await booked(sim)).toEqual(['orders run 1', 'orders run 1', 'orders unseen 25'])
  })

  test('a new hire’s conversation starts at nothing: a first run that was cut off is found by the run that follows', async () => {
    const sim = await simOf()

    sim.script('orders', async run => {
      if (run.nth === 1) return { fail: { stderr: 'Killed: 9', spent: 0.4 } }

      expect(await run.card({ purpose: 'Takes orders' })).toContain('saved')
      expect(await run.send({ kind: 'report', status: 'done', text: 'Read the repo and saved my card.' })).toStartWith('sent #')

      return undefined
    })
    expect(await sim.office.hire({ path: '/code/orders', cwd: HOME })).toBe('hired orders · sonnet·medium')
    await sim.settle()
    expect(sim.host().seats.orders).toMatchObject({ runs: 0, attempts: 1, sessionUsd: 0 })
    expect(sim.sys.files.has(NOV)).toBe(false)

    // The start is refused once (the cut-off run left a conversation behind), then the conversation is resumed.
    await sim.tick(30 * SECOND)
    expect(sim.host().seats.orders).toMatchObject({ runs: 1, attempts: 0 })
    expect(await booked(sim)).toEqual(['orders run 1', 'orders unseen 40'])
    expect((await logOf(sim))[0]?.works).toEqual(['onboard'])
    expect(cents(sim.host().spend.seats.orders)).toBe(41)
  })

  test('a conversation that was lost counts from nothing when a run has started it anew', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      // The run that starts the conversation again is cut by the engine: it names no cost, its total has it.
      if (run.nth === 2) return { fail: { result: 'interrupted', spent: 0.3 } }

      await reports(run)

      return { costUsd: 0.05 }
    })
    await order(sim)
    expect(sim.host().seats.orders?.sessionUsd).toBe(0.05)

    sim.forget('orders')
    await again(sim)

    expect(sim.runs.map(run => run.fresh)).toEqual([false, true])
    // All of the new conversation's total is new: nothing of the old one's is taken off it.
    expect(await booked(sim)).toEqual(['orders run 5', 'orders unseen 30'])
    expect(sim.host().seats.orders?.sessionUsd).toBe(0.3)
  })

  test('a lost conversation whose new start died without a result: what it spent is found by the run that resumes it', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      // The run that starts the conversation anew dies after forty cents of work: no result at all.
      if (run.nth === 2) return { fail: { stderr: 'Killed: 9', spent: 0.4 } }

      await reports(run)

      return { costUsd: 0.05 }
    })
    // The old conversation had cost five dollars before the books saw its total.
    sim.spendUnseen('orders', 5)
    await order(sim)
    expect(sim.host().seats.orders?.sessionUsd).toBe(5.05)

    sim.forget('orders')
    await again(sim)
    // The new conversation was started (its init was seen) and cut off: it counts from nothing from here on.
    expect(sim.runs.map(run => run.fresh)).toEqual([false, true])
    expect(sim.host().seats.orders).toMatchObject({ runs: 1, attempts: 1, sessionUsd: 0 })
    expect(await booked(sim)).toEqual(['orders run 5'])

    // The start is refused once (the cut-off run left the conversation behind), then it is resumed. Measured
    // against the old conversation's five dollars, the forty cents would be in no line and in no total.
    await sim.tick(30 * SECOND)
    expect(sim.trace.filter(line => line.startsWith('refused orders'))).toEqual(['refused orders: no conversation', 'refused orders: already in use'])
    expect(sim.host().seats.orders).toMatchObject({ runs: 2, attempts: 0 })
    expect(await booked(sim)).toEqual(['orders run 5', 'orders run 5', 'orders unseen 40'])
    expect(cents(sim.host().spend.seats.orders)).toBe(50)
    expect(cents(sim.host().seats.orders?.sessionUsd)).toBe(45)
  })

  test('a transcript that could not be read for a moment is the old conversation still: none of its history is booked', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', reports)
    sim.spendUnseen('orders', 5)
    await order(sim)
    expect(sim.host().seats.orders?.sessionUsd).toBe(5.01)

    // "No conversation found", then "already in use": the conversation is there, the CLI just cannot open it now.
    sim.knobs.unreadable.add('orders')
    await again(sim)
    expect(sim.trace.filter(line => line.startsWith('refused orders'))).toEqual(['refused orders: no conversation', 'refused orders: already in use', 'refused orders: no conversation', 'refused orders: already in use'])
    expect(sim.host().seats.orders).toMatchObject({ runs: 1, attempts: 1 })

    // It can be opened again, and the boss sends the seat off.
    sim.knobs.unreadable.delete('orders')
    expect(await sim.office.run('orders')).toBe('orders: running')
    await sim.settle()

    expect(sim.host().seats.orders).toMatchObject({ runs: 2, attempts: 0 })
    expect(await booked(sim)).toEqual(['orders run 1', 'orders run 1'])
    expect(cents(sim.host().spend.seats.orders)).toBe(2)
    expect(sim.host().seats.orders?.sessionUsd).toBe(5.02)
  })
})

describe('how full a member is (PROTOCOL 10 Pane)', () => {
  test('the window a run’s result reports is kept for the seat: its row shows the conversation against where the engine compacts it', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      run.work({ tokens: 12_000 })
      await reports(run)
    })
    expect(sim.row('orders').contextPercent).toBeNull()
    await order(sim)

    const stats = sim.host().seats.orders

    expect(stats?.contextWindow).toBe(1_000_000)
    expect(stats?.contextTokens).toBeGreaterThan(20_000)
    // A service member is compacted by the engine at 200k, whatever its model could hold.
    expect(sim.row('orders').contextPercent).toBe(Math.round(((stats?.contextTokens ?? 0) / 200_000) * 100))
    expect(sim.row('orders').contextPercent).toBeGreaterThan(9)
    expect((await onDisk(sim)).seats.orders?.contextWindow).toBe(1_000_000)
  })

  test('a result that names no window leaves the one that is known; another model’s window takes its place', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', reports)
    await order(sim)
    sim.knobs.window = 0
    await again(sim)
    expect(sim.host().seats.orders?.contextWindow).toBe(1_000_000)

    sim.knobs.window = 100_000
    await again(sim, 'And one more.')
    expect(sim.host().seats.orders?.contextWindow).toBe(100_000)
    expect(sim.row('orders').contextPercent).toBe(Math.round(((sim.host().seats.orders?.contextTokens ?? 0) / 100_000) * 100))
  })

  test('a failed run reports its window too', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', () => ({ fail: { result: 'API Error: 529 overloaded', costUsd: 0.07 } }))
    await order(sim)

    expect(sim.host().seats.orders).toMatchObject({ runs: 0, contextWindow: 1_000_000 })
  })
})

describe('a settlement books once (a settlement that throws is applied again)', () => {
  test('the screen is gone when a run is settled: the next look settles it again, and its cost is in the books and in the log once', async () => {
    const sim = await simOf({ members: ['orders'] })
    const shown = sim.shown.lines
    let thrown = 0

    // The line about what the permission mode refused is shown after the run's cost was booked: the first line the
    // office writes to the screen finds no screen.
    sim.shown.lines = new Proxy(shown, {
      get: (target, key) => {
        if (key !== 'push') return Reflect.get(target, key)

        return (...items: string[]): number => {
          if (thrown++ === 0) throw new Error('the surface is gone')

          return target.push(...items)
        }
      },
    })
    sim.script('orders', async run => {
      await reports(run)

      return { costUsd: 0.5, denied: ['git push origin crew/W-1'] }
    })
    // A turn of the boss, by hand: the office is left with a settlement it could not finish, and says so itself.
    sim.office.turnStart('boss')
    expect(await sim.office.work({ action: 'open', title: 'checkout' })).toStartWith('W-1 opened.')
    expect(await sim.office.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build checkout.' })).toBe('sent #m1 to orders')
    sim.office.turnEnd()
    await sim.rest()

    expect(thrown).toBeGreaterThan(0)
    expect(sim.shown.toasts.some(text => text.includes('could not finish a look'))).toBe(true)
    // Its cost was in the books before the throw.
    expect(cents(sim.host().seats.orders?.costUsd)).toBe(50)

    // The next look applies the settlement again: the run is settled, delivered, and paid for once.
    await sim.tick(5 * SECOND)
    expect(sim.pending('orders')).toEqual([])
    expect(sim.office.input().runtime.running).toEqual({})
    expect(cents(sim.host().seats.orders?.costUsd)).toBe(50)
    expect(cents(sim.host().works['W-1']?.costUsd)).toBe(50)
    expect(sim.host().spend).toEqual({ month: '2026-11', seats: { orders: 0.5 } })
    expect(await booked(sim)).toEqual(['orders run 50'])
    expect(sim.shown.lines.filter(line => line.startsWith('orders: denied'))).toHaveLength(1)
  })

  test('the screen is gone when a spend line cannot be written: nothing is thrown, the look ends in order and the run is settled once', async () => {
    const sim = await simOf({ members: ['orders'] })
    let thrown = 0

    // Every toast finds no screen: the one about the line that could not be written among them.
    sim.shown.toasts = new Proxy(sim.shown.toasts, {
      get: (target, key) => {
        if (key !== 'push') return Reflect.get(target, key)

        return (): number => {
          thrown += 1

          throw new Error('the surface is gone')
        }
      },
    })
    sim.knobs.diskFull = path => path.includes('/.crew/spend/')
    sim.script('orders', async run => {
      await reports(run)

      return { costUsd: 0.5 }
    })
    await order(sim)

    expect(thrown).toBeGreaterThan(0)
    expect(sim.sys.logs).toContain('a spend line could not be written: ENOSPC: no space left on device')
    // The look that could not write the line was not cut short by having nowhere to say so.
    expect(sim.sys.logs.filter(line => line.includes('could not finish a look'))).toEqual([])
    expect(sim.pending('orders')).toEqual([])
    expect(sim.handed.map(one => one.ids)).toEqual([['or1']])
    expect(sim.host().seats.orders).toMatchObject({ runs: 1, attempts: 0 })
    expect(cents(sim.host().seats.orders?.costUsd)).toBe(50)
    expect((await onDisk(sim)).spend).toEqual({ month: '2026-11', seats: { orders: 0.5 } })
  })
})

describe('the books first, the line second, on disk too (a line the books do not cover would be booked again as unseen)', () => {
  test('when a line reaches the log, the books that hold its amount are on disk already', async () => {
    const sim = await simOf({ members: ['orders'] })
    const saved: (number | undefined)[] = []

    // Every write passes here: what host.json on disk says the seat spent this month at the moment a line is written.
    sim.knobs.diskFull = path => {
      if (path.includes('/.crew/spend/')) saved.push((JSON.parse(sim.sys.files.get(sim.paths.hostFile) ?? '{}') as Partial<HostFile>).spend?.seats.orders)

      return false
    }
    sim.script('orders', async run => {
      await reports(run)

      return { costUsd: 0.5 }
    })
    await order(sim)
    await again(sim)

    expect(saved).toEqual([0.5, 1])
    expect(await booked(sim)).toEqual(['orders run 50', 'orders run 50'])
  })

  test('an office that dies after a run was booked and before the books were saved has written no line of it: the conversation’s next total books it once', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      // From the moment run 2 is under way nothing reaches the books on disk any more: they stay as a process leaves
      // them that dies right after it has settled the run. (Run 2 sends nothing, so no hand-over is under way.)
      if (run.nth === 2) {
        sim.knobs.diskFull = path => path.endsWith('host.json') || path.endsWith('host.bak.json')

        return { costUsd: 0.2 }
      }

      await reports(run)

      return { costUsd: run.nth === 1 ? 0.5 : 0.1 }
    })
    await order(sim)
    await again(sim)

    // In memory the run is settled and paid for; on disk it is still under way, and the log has no line of it.
    expect(sim.shown.toasts).toEqual(['the office could not finish a look at its files: ENOSPC: no space left on device'])
    expect(cents(sim.host().spend.seats.orders)).toBe(70)
    expect((await onDisk(sim)).spend).toEqual({ month: '2026-11', seats: { orders: 0.5 } })
    expect((await onDisk(sim)).inflight).toEqual({ orders: ['m2'] })
    expect(await booked(sim)).toEqual(['orders run 50'])

    // The process is gone without a word. Another terminal takes the folder once the beat is stale, finds the run
    // cut off and gives its batch again.
    sim.knobs.diskFull = undefined
    await sim.restart('another-terminal', 'died')
    await sim.pass(2 * MINUTE)

    expect(sim.runs).toHaveLength(3)
    expect(sim.runs[2]?.batch).toContain('m2')
    // Run 2's twenty cents are in the total run 3 reports, and in no line before: booked once.
    expect(await booked(sim)).toEqual(['orders run 50', 'orders run 10', 'orders unseen 20'])
    expect(cents(sim.host().spend.seats.orders)).toBe(80)
    expect(cents(sim.host().seats.orders?.costUsd)).toBe(80)
    expect(await sim.office.spend()).toBe('spend 2026-11 · $0.80\norders $0.80 · 2 runs\nW-1 $0.60')
  })

  test('an office that gave the folder up writes none of the lines it still held: the books they were of went with it', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      if (run.nth === 2) {
        sim.knobs.diskFull = path => path.endsWith('host.json') || path.endsWith('host.bak.json')

        return { costUsd: 0.2 }
      }

      await reports(run)

      return { costUsd: run.nth === 1 ? 0.5 : 0.1 }
    })
    await order(sim)
    await again(sim)
    expect(cents(sim.host().spend.seats.orders)).toBe(70)
    sim.knobs.diskFull = undefined

    // This terminal hangs for a minute (the machine slept) and another one takes the folder over, then is closed.
    sim.sys.clock.now += MINUTE

    const other = await sim.another('another-terminal')

    expect(other.office.view().halted).toBe('')
    sim.office.kick()
    await sim.rest()
    expect(sim.office.view().halted).toBe('the office is running in another terminal')
    other.office.stop()
    await sim.rest()

    // The first terminal is the office again, with the books as they are on disk: run 2 is not in them, and its
    // line, which waited here for books that were never saved, is not written behind their back.
    await sim.pass(MINUTE)
    expect(sim.office.view().halted).toBe('')
    expect(sim.runs).toHaveLength(3)
    expect(sim.runs[2]?.batch).toContain('m2')
    expect(await booked(sim)).toEqual(['orders run 50', 'orders run 10', 'orders unseen 20'])
    expect(cents(sim.host().spend.seats.orders)).toBe(80)
  })
})

describe('the month’s record (PROTOCOL 10 Spend: what a limit is judged by)', () => {
  test('books with no record yet: the first look makes this month’s, empty', async () => {
    const sim = await simOf({ members: ['orders'] })

    expect(sim.host().spend).toEqual({ month: '2026-11', seats: {} })
    expect((await onDisk(sim)).spend).toEqual({ month: '2026-11', seats: {} })
    expect(sim.row('orders').monthUsd).toBe(0)
  })

  test('the record is turned over by the calendar, not by a booking: a seat that runs no more has its new month all the same', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      await reports(run)

      return { costUsd: 0.5 }
    })
    await order(sim)
    expect(sim.host().spend).toEqual({ month: '2026-11', seats: { orders: 0.5 } })

    // Three weeks later nothing has run, and it is December.
    await sim.tick(21 * DAY_MS)
    expect(sim.runs).toHaveLength(1)
    expect(sim.host().spend).toEqual({ month: '2026-12', seats: {} })
    expect((await onDisk(sim)).spend).toEqual({ month: '2026-12', seats: {} })
    // This month's figure starts over; what the seat cost in all its time stays.
    expect(sim.row('orders')).toMatchObject({ monthUsd: 0, costUsd: 0.5 })
    expect(await sim.office.spend()).toBe('spend 2026-12 · nothing recorded')
    expect(await sim.office.spend('last')).toBe('spend 2026-11 · $0.50\norders $0.50 · 1 run\nW-1 $0.50')
  })

  test('each month has its own file, and the month that is entered is summed from its log: a clock that steps back finds what was spent', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      await reports(run)

      return { costUsd: run.nth === 1 ? 0.5 : 0.2 }
    })
    await order(sim)
    await sim.tick(21 * DAY_MS)
    await again(sim)

    expect(await booked(sim, '2026-11')).toEqual(['orders run 50'])
    expect(await booked(sim, '2026-12')).toEqual(['orders run 20'])
    expect(sim.host().spend).toEqual({ month: '2026-12', seats: { orders: 0.2 } })

    // The machine's clock is set back into November (a zone that changed, a clock that was wrong): the seat is not
    // handed an empty month a second time.
    await sim.tick(-21 * DAY_MS)
    expect(sim.host().spend).toEqual({ month: '2026-11', seats: { orders: 0.5 } })
    expect(sim.row('orders').monthUsd).toBe(0.5)

    await sim.tick(21 * DAY_MS)
    expect(sim.host().spend).toEqual({ month: '2026-12', seats: { orders: 0.2 } })
    expect(await sim.office.spend('all')).toBe('spend all · $0.70\norders $0.70 · 2 runs\nW-1 $0.70')
  })

  test('the month is the boss’s own: an hour before midnight in UTC it is December already three hours east of it', async () => {
    const east = await simOf({ members: ['orders'], offsetMin: 180 })
    const utc = await simOf({ members: ['orders'] })

    for (const sim of [east, utc]) {
      sim.script('orders', reports)
      // 30 November, 23:00 UTC.
      await sim.tick(20 * DAY_MS + 11 * 60 * MINUTE)
      await order(sim)
    }

    expect(east.host().spend).toEqual({ month: '2026-12', seats: { orders: 0.01 } })
    expect([east.sys.files.has(DEC), east.sys.files.has(NOV)]).toEqual([true, false])
    expect(utc.host().spend).toEqual({ month: '2026-11', seats: { orders: 0.01 } })
    expect([utc.sys.files.has(DEC), utc.sys.files.has(NOV)]).toEqual([false, true])
    expect(await east.office.spend()).toStartWith('spend 2026-12 · $0.01')
  })

  test('a log of the new month that is there and cannot be read: the record is kept, the boss is told once, and the month turns when it can be read', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      await reports(run)

      return { costUsd: 0.5 }
    })
    await order(sim)
    // December has a line already (the clock was there before), and the file cannot be read now.
    sim.sys.files.set(DEC, JSON.stringify({ ts: NOON + 21 * DAY_MS, seat: 'orders', kind: 'run', works: [], model: '', in: 0, out: 0, usd: 0.75 }) + '\n')
    sim.sys.onRead((path, stored) => (path === DEC ? undefined : stored))

    await sim.tick(21 * DAY_MS)
    await sim.tick(5 * SECOND)
    // Not "nothing spent in December": that is not known.
    expect(sim.host().spend).toEqual({ month: '2026-11', seats: { orders: 0.5 } })
    expect(sim.shown.toasts).toEqual([`the spend of this month could not be read: ${DEC} cannot be read`])
    expect(sim.shown.lines).toEqual([`crew: the spend of this month could not be read: ${DEC} cannot be read`])
    expect(await sim.office.spend()).toBe(`${DEC} cannot be read`)

    sim.sys.onRead((_path, stored) => stored)
    await sim.tick(5 * SECOND)
    expect(sim.host().spend).toEqual({ month: '2026-12', seats: { orders: 0.75 } })
    expect(sim.shown.toasts).toHaveLength(1)
  })

  test('what is booked while the month that was entered cannot be read stays out of the old month’s record, and counts in the new month’s once that can be read', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      await reports(run)

      return { costUsd: run.nth === 1 ? 0.5 : 0.2 }
    })
    await order(sim)
    sim.sys.files.set(DEC, JSON.stringify({ ts: NOON + 21 * DAY_MS, seat: 'orders', kind: 'run', works: [], model: '', in: 0, out: 0, usd: 0.75 }) + '\n')
    sim.sys.onRead((path, stored) => (path === DEC ? undefined : stored))
    await sim.tick(21 * DAY_MS)
    // A run in December, while the record is still November's.
    await again(sim)

    // Spend of another month than the record's is not added to the record: November did not cost seventy cents.
    expect(sim.host().spend).toEqual({ month: '2026-11', seats: { orders: 0.5 } })
    expect(cents(sim.host().seats.orders?.costUsd)).toBe(70)
    // Its line cannot be written either (the same file): it waits.
    expect(sim.shown.toasts).toEqual([`the spend of this month could not be read: ${DEC} cannot be read`, `a spend line could not be written: Could not read ${DEC}; the spend was not recorded.`])
    expect(sim.sys.files.get(DEC)?.split('\n').filter(line => line !== '')).toHaveLength(1)

    sim.sys.onRead((_path, stored) => stored)
    await sim.tick(5 * SECOND)
    // December is entered with what its log holds and with what waited for it, and the line is on record.
    expect(sim.host().spend.month).toBe('2026-12')
    expect(cents(sim.host().spend.seats.orders)).toBe(95)
    expect(cents((await onDisk(sim)).spend.seats.orders)).toBe(95)
    expect(await booked(sim, '2026-12')).toEqual(['orders run 75', 'orders run 20'])
    expect(await booked(sim, '2026-11')).toEqual(['orders run 50'])
    expect(await sim.office.spend()).toBe('spend 2026-12 · $0.95\norders $0.95 · 2 runs\nW-1 $0.20')
    expect(sim.shown.toasts).toHaveLength(2)
  })

  // A thousand bookings and more, each with its save: half a second on a free machine.
  test('a log that cannot be written for a long time: the newest thousand lines wait for it, the oldest go, and the totals stand', SLOW, async () => {
    const sim = await simOf({ members: ['orders'] })

    // The month's file is there and cannot be read, so nothing can be added to it.
    sim.sys.files.set(NOV, JSON.stringify({ ts: NOON, seat: 'orders', kind: 'run', works: [], model: '', in: 0, out: 0, usd: 0.5 }) + '\n')
    sim.sys.onRead((path, stored) => (path === NOV ? undefined : stored))
    sim.office.turnStart('boss', reading(0))
    // A cent at a time, 1005 times.
    for (let n = 1; n <= 1005; n++) sim.office.reading(reading(n / 100))
    await sim.settle()
    expect(cents(sim.host().spend.seats.manager)).toBe(1005)
    expect(sim.shown.toasts).toEqual([`a spend line could not be written: Could not read ${NOV}; the spend was not recorded.`])

    sim.sys.onRead((_path, stored) => stored)
    sim.office.reading(reading(10.06))
    await sim.settle()

    const lines = (await logOf(sim)).filter(line => line.seat === 'manager')

    // The newest thousand, the one booked when the file could be read again among them: the six oldest went.
    expect(lines).toHaveLength(1000)
    expect(cents(lines.reduce((sum, line) => sum + line.usd, 0))).toBe(1000)
    expect(cents(lines[0]?.usd)).toBe(1)
    expect(lines.at(-1)?.ts).toBe(sim.sys.clock.now)
    expect(cents(sim.host().spend.seats.manager)).toBe(1006)
    expect(cents((await onDisk(sim)).seats.manager?.costUsd)).toBe(1006)
  })

  test('a line that waits is counted when its month is entered, also while the log still cannot be written', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.knobs.diskFull = path => path.includes('/.crew/spend/')
    sim.script('orders', async run => {
      await reports(run)

      return { costUsd: 0.5 }
    })
    await order(sim)
    expect(sim.host().spend).toEqual({ month: '2026-11', seats: { orders: 0.5 } })

    // The clock steps into December and back (a zone that changed): November is summed again from its log, which
    // has no line of the run, and from the line that still waits.
    await sim.tick(21 * DAY_MS)
    expect(sim.host().spend).toEqual({ month: '2026-12', seats: {} })
    await sim.tick(-21 * DAY_MS)
    expect(sim.host().spend).toEqual({ month: '2026-11', seats: { orders: 0.5 } })
    expect(sim.sys.files.has(NOV)).toBe(false)
  })

  test('lines of two months that wait go each to its own month’s file when the log can be written', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.knobs.diskFull = path => path.includes('/.crew/spend/')
    sim.script('orders', async run => {
      await reports(run)

      return { costUsd: run.nth === 1 ? 0.5 : 0.2 }
    })
    await order(sim)
    await sim.tick(21 * DAY_MS)
    await again(sim)
    expect([sim.sys.files.has(NOV), sim.sys.files.has(DEC)]).toEqual([false, false])

    sim.knobs.diskFull = undefined
    await sim.tick(5 * SECOND)
    expect(await booked(sim, '2026-11')).toEqual(['orders run 50'])
    expect(await booked(sim, '2026-12')).toEqual(['orders run 20'])
    expect(sim.host().spend).toEqual({ month: '2026-12', seats: { orders: 0.2 } })
  })

  test('books that lost their record (written by an older build) get it back from the log when the office starts', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      await reports(run)

      return { costUsd: 0.5 }
    })
    await order(sim)
    sim.office.stop()
    await sim.rest()

    for (const path of [sim.paths.hostFile, sim.paths.hostBak]) {
      const { spend: _spend, ...older } = JSON.parse(sim.sys.files.get(path) ?? '{}') as Record<string, unknown>

      sim.sys.files.set(path, JSON.stringify(older))
    }

    await sim.restart()
    expect(sim.host().spend).toEqual({ month: '2026-11', seats: { orders: 0.5 } })
    expect(sim.shown.toasts).toEqual([])
  })

  test('a line that cannot be written is said once and the total stands: the run is settled all the same, and the line waits for the log', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.knobs.diskFull = path => path.includes('/.crew/spend/')
    sim.script('orders', async run => {
      await reports(run)

      return { costUsd: 0.5 }
    })
    await order(sim)
    await again(sim)

    expect(sim.host().seats.orders).toMatchObject({ runs: 2, attempts: 0 })
    expect(sim.pending('orders')).toEqual([])
    expect(sim.host().spend).toEqual({ month: '2026-11', seats: { orders: 1 } })
    expect((await onDisk(sim)).spend).toEqual({ month: '2026-11', seats: { orders: 1 } })
    expect(sim.sys.files.has(NOV)).toBe(false)
    expect(sim.shown.toasts).toEqual(['a spend line could not be written: ENOSPC: no space left on device'])
    expect(sim.shown.lines).toEqual(['crew: a spend line could not be written: ENOSPC: no space left on device'])

    // The disk has room again: the lines that waited are on record with the next run's, in the order they were booked.
    sim.knobs.diskFull = undefined
    await again(sim, 'And one more.')
    expect(await booked(sim)).toEqual(['orders run 50', 'orders run 50', 'orders run 50'])
    expect((await logOf(sim)).map(line => line.ts)).toEqual([...(await logOf(sim)).map(line => line.ts)].sort((a, b) => a - b))
    expect(sim.host().spend).toEqual({ month: '2026-11', seats: { orders: 1.5 } })
    expect(sim.shown.toasts).toHaveLength(1)
  })
})

describe('the manager’s own spend, from readings of its session (PROTOCOL 10 Spend)', () => {
  test('the first reading of a conversation is where the count starts; the turn’s end books what the session cost since, and counts the turn', async () => {
    const sim = await simOf({ members: ['orders'] })

    // The conversation had cost $3.10 before the office looked: that is not this month's.
    sim.office.turnStart('boss', reading(3.1, { contextTokens: 40_000 }))
    await sim.settle()
    expect(sim.host().seats.manager).toMatchObject({ runs: 0, costUsd: 0, sessionUsd: 3.1, sessionId: MANAGER_SESSION, contextTokens: 40_000, contextWindow: 200_000 })
    expect(sim.sys.files.has(NOV)).toBe(false)

    sim.office.turnEnd(reading(3.35, { contextTokens: 52_000, model: 'claude-fable-5', tokensIn: 9512, tokensOut: 240 }))
    await sim.settle()

    expect(await logOf(sim)).toEqual([{ ts: sim.sys.clock.now, seat: 'manager', kind: 'turn', works: [], model: 'claude-fable-5', in: 9512, out: 240, usd: 3.35 - 3.1 }])
    expect(sim.host().seats.manager).toMatchObject({ runs: 1, sessionUsd: 3.35, contextTokens: 52_000, tokensIn: 9512, tokensOut: 240 })
    expect(cents(sim.host().seats.manager?.costUsd)).toBe(25)
    expect(cents(sim.host().spend.seats.manager)).toBe(25)
    expect((await onDisk(sim)).seats.manager).toMatchObject({ runs: 1, sessionUsd: 3.35 })
    // The manager's row has its figures: the month's spend, its context against its window.
    expect(sim.row('manager')).toMatchObject({ contextTokens: 52_000, contextPercent: 26 })
    expect(cents(sim.row('manager').monthUsd)).toBe(25)
    expect(sim.office.status().split('\n')[0]).toBe('manager · idle · $0.25 · 26% · warm')
    expect(await sim.office.spend()).toBe('spend 2026-11 · $0.25\nmanager $0.25 · 1 turn')
    expect(sim.shown.toasts).toEqual([])
  })

  test('what the session spent between two turns is booked as unseen where the next turn starts; a turn that cost nothing is a turn all the same', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.office.turnStart('boss', reading(1))
    sim.office.turnEnd(reading(1.25))
    // A compaction typed by hand, an agent that ended after its turn.
    sim.office.turnStart('boss', reading(1.65))
    sim.office.turnEnd(reading(1.7))
    // Interrupted before the model answered.
    sim.office.turnStart('office', reading(1.7))
    sim.office.turnEnd(reading(1.7))
    await sim.settle()

    expect(await booked(sim)).toEqual(['manager turn 25', 'manager unseen 40', 'manager turn 5', 'manager turn 0'])
    expect(sim.host().seats.manager).toMatchObject({ runs: 3, sessionUsd: 1.7 })
    expect(cents(sim.host().spend.seats.manager)).toBe(70)
    expect(await sim.office.spend()).toBe('spend 2026-11 · $0.70\nmanager $0.70 · 3 turns')

    // A difference in the last digits of two totals is the arithmetic's, not money: no line of nothing.
    sim.office.turnStart('boss', reading(1.7 + 1e-9))
    await sim.settle()
    expect(await booked(sim)).toHaveLength(4)
    expect(cents(sim.host().spend.seats.manager)).toBe(70)
  })

  test('a turn that ends with no kept total (its start gave no reading) writes no line: what it cost is not known; it is counted, and the count starts there', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.office.turnEnd(reading(2, { tokensIn: 9000, tokensOut: 200 }))
    await sim.settle()

    expect(sim.sys.files.has(NOV)).toBe(false)
    expect(sim.host().seats.manager).toMatchObject({ runs: 1, costUsd: 0, sessionUsd: 2 })
    expect(sim.host().spend.seats).toEqual({})
  })

  test('a reading that finds nothing new changes nothing: the books are not written for it', async () => {
    const sim = await simOf({ members: ['orders'] })
    const written = async (): Promise<number | undefined> => (await sim.sys.list(`${OFFICE}/.crew`)).find(entry => entry.name === 'host.json')?.mtimeMs

    sim.office.turnStart('boss', reading(1, { contextTokens: 30_000 }))
    sim.office.turnEnd(reading(1.25, { contextTokens: 31_000 }))
    await sim.settle()

    const before = await written()

    // The next turn starts where the last one ended: nothing was spent in between.
    sim.sys.clock.now += SECOND
    sim.office.turnStart('boss', reading(1.25, { contextTokens: 31_000 }))
    await sim.rest()

    expect(await written()).toBe(before)
    expect(await booked(sim)).toEqual(['manager turn 25'])
  })

  test('a conversation the books have no total of (after /clear, or one the seat moved to) starts its count at its first reading', async () => {
    const sim = await simOf({ members: ['orders'] })
    const NEXT = 'cccccccc-0000-4000-8000-000000000003'

    sim.office.turnStart('boss', reading(1, { contextTokens: 80_000 }))
    sim.office.turnEnd(reading(1.25, { contextTokens: 90_000 }))
    await sim.settle()

    // The new conversation has cost 90 cents somewhere else already, and holds nothing yet.
    sim.knobs.managerSession = NEXT
    sim.office.turnStart('boss', reading(0.9, { sessionId: NEXT }))
    await sim.settle()
    expect(sim.host().seats.manager).toMatchObject({ sessionId: NEXT, sessionUsd: 0.9, contextTokens: 0 })
    expect(await booked(sim)).toEqual(['manager turn 25'])

    sim.office.turnEnd(reading(1, { sessionId: NEXT, contextTokens: 7000 }))
    await sim.settle()
    expect(await booked(sim)).toEqual(['manager turn 25', 'manager turn 10'])
    expect(sim.host().seats.manager).toMatchObject({ runs: 2, sessionUsd: 1, contextTokens: 7000 })
  })

  test('a reading below the kept total is another count of the same conversation: nothing of it is booked, and the count goes on from it', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.office.turnStart('boss', reading(5))
    sim.office.turnEnd(reading(5.5))
    // A count that is not the one the books kept (the terminal was started again and the engine counts anew).
    sim.office.turnStart('boss', reading(0.1))
    await sim.settle()
    expect(await booked(sim)).toEqual(['manager turn 50'])
    expect(sim.host().seats.manager?.sessionUsd).toBe(0.1)

    sim.office.turnEnd(reading(0.3))
    await sim.settle()

    expect(await booked(sim)).toEqual(['manager turn 50', 'manager turn 20'])
    expect(sim.host().seats.manager?.sessionUsd).toBe(0.3)
    expect(cents(sim.host().spend.seats.manager)).toBe(70)
    expect(cents((await onDisk(sim)).seats.manager?.sessionUsd)).toBe(30)
  })

  test('the manager’s conversation open in two terminals: the one that takes the office over counts on from its own, older total, and the conversation is not booked a second time', async () => {
    const sim = await simOf({ members: ['orders'] })

    // The conversation has cost $4.50 when a second terminal opens it too (view only).
    sim.office.turnStart('boss', reading(4.4))
    sim.office.turnEnd(reading(4.5))
    await sim.settle()

    const other = await sim.another('another-terminal')

    // The first terminal goes on: in its process the conversation stands at $5.00.
    sim.office.turnStart('boss', reading(4.5))
    sim.office.turnEnd(reading(5))
    await sim.settle()
    expect(await booked(sim)).toEqual(['manager turn 10', 'manager turn 50'])

    // It is closed, and the second terminal is the office. Its process counted on from the total it was started
    // with: its first reading is below what the books kept.
    sim.office.stop()
    await sim.rest()
    other.office.kick()
    await sim.rest()
    expect(other.office.view().halted).toBe('')
    other.office.turnStart('boss', reading(4.5))
    other.office.turnEnd(reading(4.6))
    await sim.rest()

    // Seventy cents were spent in all: read as a count from zero, $4.50 more would be in the books.
    expect(await booked(sim)).toEqual(['manager turn 10', 'manager turn 50', 'manager turn 10'])
    expect(cents((await onDisk(sim)).spend.seats.manager)).toBe(70)
    expect(cents((await onDisk(sim)).seats.manager?.sessionUsd)).toBe(460)
    other.office.stop()
    await sim.rest()
  })

  test('a reading with no cost books nothing and is told once; what it does say of the context is kept', async () => {
    const sim = await simOf({ members: ['orders'] })
    const NO_COST = 'manager: the engine reports no cost, its limit cannot be held'

    sim.office.turnStart('boss', reading(null, { contextTokens: 12_000 }))
    sim.office.turnEnd(reading(null, { contextTokens: 15_000 }))
    sim.office.turnStart('boss', reading(null))
    sim.office.turnEnd(reading(null, { sessionId: '', contextTokens: 0, contextWindow: 0 }))
    await sim.settle()

    expect(sim.shown.toasts).toEqual([NO_COST])
    expect(sim.shown.notified).toEqual([NO_COST])
    expect(sim.shown.lines).toEqual([NO_COST])
    expect(sim.host().told).toContain('nocost:manager')
    expect(sim.sys.files.has(NOV)).toBe(false)
    expect(sim.host().spend.seats).toEqual({})
    expect(sim.host().seats.manager).toMatchObject({ runs: 2, costUsd: 0, contextTokens: 15_000, contextWindow: 200_000 })
    expect(sim.host().seats.manager?.sessionUsd).toBeUndefined()
    expect(sim.row('manager').contextPercent).toBe(8)
  })

  test('the notice about a missing cost is of the engine’s state: a reading with a cost takes it back, and should the cost go missing again it is said again', async () => {
    const sim = await simOf({ members: ['orders'] })
    const NO_COST = 'manager: the engine reports no cost, its limit cannot be held'

    // One reading the engine could not give, then readings with a cost.
    sim.office.turnStart('boss', reading(null))
    sim.office.turnEnd(reading(1))
    sim.office.turnStart('boss', reading(1))
    sim.office.turnEnd(reading(1.5))
    await sim.settle()
    expect(sim.shown.toasts).toEqual([NO_COST])
    expect(sim.host().told).not.toContain('nocost:manager')
    expect(await booked(sim)).toEqual(['manager turn 50'])

    sim.office.turnStart('boss', reading(null))
    sim.office.turnEnd(reading(null))
    await sim.settle()
    expect(sim.shown.toasts).toEqual([NO_COST, NO_COST])
    expect(sim.shown.notified).toEqual([NO_COST, NO_COST])
    expect((await onDisk(sim)).told).toContain('nocost:manager')
  })

  test('a reading with a cost and no session id is one without a cost: whose total it is is not known, so nothing is booked by it', async () => {
    const sim = await simOf({ members: ['orders'] })
    const NO_COST = 'manager: the engine reports no cost, its limit cannot be held'

    sim.office.turnStart('boss', reading(1))
    sim.office.turnEnd(reading(1.5))
    sim.office.turnStart('boss', reading(1.5))
    // The session's id could not be read where this turn ended.
    sim.office.turnEnd(reading(2.5, { sessionId: '' }))
    await sim.settle()

    expect(sim.shown.toasts).toEqual([NO_COST])
    expect(await booked(sim)).toEqual(['manager turn 50'])
    expect(sim.host().seats.manager).toMatchObject({ runs: 2, sessionId: MANAGER_SESSION, sessionUsd: 1.5 })

    // What that turn cost is found by the next reading that says whose it is.
    sim.office.turnStart('boss', reading(2.5))
    await sim.settle()
    expect(await booked(sim)).toEqual(['manager turn 50', 'manager unseen 100'])
    expect(sim.host().told).not.toContain('nocost:manager')
  })

  test('a turn the office was told of without a reading (a prompt folded into a running turn) books nothing and says nothing', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.office.turnStart('office', reading(1))
    // The boss's prompt is folded into the mail turn: the wiring says so, with no reading of its own.
    sim.office.turnStart('boss')
    sim.office.turnEnd(reading(1.5))
    await sim.settle()

    expect(await booked(sim)).toEqual(['manager turn 50'])
    expect(sim.shown.toasts).toEqual([])
    // And an office that is never handed a reading keeps no books of the manager at all.
    const plain = await simOf({ members: ['orders'] })

    await plain.boss()
    // (What its conversation has read of the memory is no figure of its spend.)
    expect(plain.host().seats.manager).toMatchObject({ runs: 0, costUsd: 0, contextTokens: 0 })
    expect(plain.host().seats.manager?.sessionUsd).toBeUndefined()
    expect(plain.sys.files.has(NOV)).toBe(false)
  })

  test('a reading taken after a compaction of the manager’s conversation is booked as compact, with the tokens the engine reports', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.office.turnStart('boss', reading(1, { contextTokens: 150_000 }))
    sim.office.turnEnd(reading(1.2, { contextTokens: 160_000 }))
    sim.office.reading(reading(1.5, { contextTokens: 9000 }))
    await sim.settle()

    expect(await booked(sim)).toEqual(['manager turn 20', 'manager compact 30'])
    // A compaction is no turn.
    expect(sim.host().seats.manager).toMatchObject({ runs: 1, contextTokens: 9000, sessionUsd: 1.5 })
    expect(sim.row('manager').contextPercent).toBe(5)
    expect(await sim.office.spend()).toBe('spend 2026-11 · $0.50\nmanager $0.50 · 1 turn')

    // Until the conversation answers again the engine has no figure for it: the last one stays.
    sim.office.turnStart('boss', reading(1.5, { contextTokens: 0 }))
    await sim.settle()
    expect(sim.host().seats.manager?.contextTokens).toBe(9000)

    // A compaction happened whatever it cost: one the engine put no price on is a line all the same.
    sim.office.reading(reading(1.5, { contextTokens: 4000 }))
    await sim.settle()
    expect(await booked(sim)).toEqual(['manager turn 20', 'manager compact 30', 'manager compact 0'])
    expect(sim.host().seats.manager).toMatchObject({ runs: 1, contextTokens: 4000 })
  })

  test('readings are booked in the order they were taken, whatever order the engine answers in', async () => {
    const sim = await simOf({ members: ['orders'] })
    let answer = (_taken: Reading): void => {}
    const slow = new Promise<Reading>(resolve => {
      answer = resolve
    })

    sim.office.turnStart('boss', reading(2))
    sim.office.turnEnd(reading(2.5))
    await sim.settle()

    // The engine is slow to answer where the next turn starts, and quick where it ends.
    let rested = false

    sim.office.turnStart('boss', slow)
    sim.office.turnEnd(Promise.resolve(reading(3.25)))
    void sim.office.settled().then(() => {
      rested = true
    })
    await sim.rest()
    expect(await booked(sim)).toEqual(['manager turn 50'])
    // The office is not at rest while a reading waits to be booked.
    expect(rested).toBe(false)

    answer(reading(2.75))
    await sim.settle()
    expect(rested).toBe(true)
    // Booked the other way round, the later total would be booked first and the earlier, lower one would then
    // become the count to go on from: the fifty cents between them would be booked again by the next reading.
    expect(await booked(sim)).toEqual(['manager turn 50', 'manager unseen 25', 'manager turn 50'])
    expect(sim.host().seats.manager?.sessionUsd).toBe(3.25)
  })

  test('the engine is waited for outside the office’s mutex: a command of the boss is answered while a reading is still on its way', async () => {
    const sim = await simOf({ members: ['orders'] })
    let answer = (_taken: Reading): void => {}
    const slow = new Promise<Reading>(resolve => {
      answer = resolve
    })

    sim.office.turnStart('boss', slow)
    // The office has had every chance to take the reading up: it holds nothing while it waits.
    await sim.rest()
    expect(await sim.office.pause('orders', true)).toBe('orders: paused')
    expect(sim.member('orders').paused).toBe(true)

    answer(reading(1))
    sim.office.turnEnd(reading(1.25))
    await sim.settle()
    expect(await booked(sim)).toEqual(['manager turn 25'])
  })

  test('a reading the engine never answers is passed after ten seconds: the readings behind it are booked, and what it would have booked is in theirs', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.office.turnStart('boss', reading(1))
    sim.office.turnEnd(reading(1.25))
    await sim.settle()

    // The next turn's start is never answered; the turn ends, and two more turns come and go.
    sim.office.turnStart('boss', new Promise<Reading>(() => undefined))
    sim.office.turnEnd(reading(1.5))
    sim.office.turnStart('boss', reading(1.5))
    sim.office.turnEnd(reading(2.5))
    sim.office.turnStart('office', Promise.resolve(reading(2.5)))
    sim.office.turnEnd(Promise.resolve(reading(4)))
    await sim.rest()
    // Booked in the order they were taken: all of them wait behind the one that is not answered.
    expect(await booked(sim)).toEqual(['manager turn 25'])

    sim.sys.clock.now += 9 * SECOND
    sim.office.kick()
    await sim.rest()
    expect(await booked(sim)).toEqual(['manager turn 25'])
    await sim.tick(SECOND)

    expect(sim.sys.logs.filter(line => line.startsWith("the manager's spend: "))).toEqual(["the manager's spend: Error: the engine did not answer what the session cost"])
    expect(await booked(sim)).toEqual(['manager turn 25', 'manager turn 25', 'manager turn 100', 'manager turn 150'])
    expect(sim.host().seats.manager).toMatchObject({ runs: 4, sessionUsd: 4 })
    expect(cents(sim.host().spend.seats.manager)).toBe(300)
    // Answered in time, a reading is not passed when its ten seconds are over.
    expect(sim.shown.toasts).toEqual([])
  })

  test('a reading that cannot be had, or cannot be saved, is logged and passed: the one after it is booked', async () => {
    const sim = await simOf({ members: ['orders'] })
    const gone = Promise.reject<Reading>(new Error('usage is gone'))

    gone.catch(() => undefined)
    sim.office.turnStart('boss', reading(1))
    sim.office.turnEnd(gone)
    await sim.rest()
    // The disk is full for the books while the next turn's start is booked: its figures stay in memory.
    sim.knobs.diskFull = path => path.endsWith('host.json')
    sim.office.turnStart('boss', reading(1.5))
    await sim.rest()
    sim.knobs.diskFull = undefined
    sim.office.turnEnd(reading(1.75))
    await sim.settle()

    expect(sim.sys.logs.filter(line => line.startsWith("the manager's spend: "))).toEqual(["the manager's spend: Error: usage is gone", "the manager's spend: Error: ENOSPC: no space left on device"])
    // The turn whose end gave no reading is found where the next one starts.
    expect(await booked(sim)).toEqual(['manager unseen 50', 'manager turn 25'])
    expect(cents((await onDisk(sim)).spend.seats.manager)).toBe(75)
  })

  test('a turn is in the books before the look that follows its end: mail that waited for the turn is handed over by books that have it', async () => {
    const sim = await simOf({ members: ['orders'] })
    const asked = latch()

    sim.script('orders', async run => {
      await asked.opened
      expect(await run.send({ kind: 'escalate', category: 'blocked', text: 'Which key do the callbacks use?' })).toStartWith('sent #or1')
    })
    await sim.boss(async manager => {
      expect(await manager.work({ action: 'open', title: 'checkout' })).toStartWith('W-1 opened.')
      expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build checkout.' })).toStartWith('sent #m1')
    })

    // The member's question arrives while the manager's next turn runs: it waits for the turn's end.
    sim.office.turnStart('boss', reading(1))
    asked.open()
    await sim.rest()
    expect(sim.pending('manager')).toEqual(['or1'])
    expect(sim.handed).toEqual([])

    sim.office.turnEnd(reading(1.5))
    await sim.settle()

    expect(sim.handed.map(one => one.ids)).toEqual([['or1']])
    expect(cents(sim.handed[0]?.spent.manager)).toBe(50)
  })

  test('a look that comes between the end of a turn and its booking (the timer’s, a member’s tool result) hands nothing over: the mail waits for the books', async () => {
    const sim = await simOf({ members: ['orders'] })
    const asked = latch()
    let answer = (_taken: Reading): void => {}
    const slow = new Promise<Reading>(resolve => {
      answer = resolve
    })

    sim.script('orders', async run => {
      await asked.opened
      expect(await run.send({ kind: 'escalate', category: 'blocked', text: 'Which key do the callbacks use?' })).toStartWith('sent #or1')
    })
    await sim.boss(async manager => {
      expect(await manager.work({ action: 'open', title: 'checkout' })).toStartWith('W-1 opened.')
      expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build checkout.' })).toStartWith('sent #m1')
    })
    sim.office.turnStart('boss', reading(1))
    asked.open()
    await sim.rest()
    expect(sim.pending('manager')).toEqual(['or1'])

    // The turn ends; the engine has not said yet what it cost, and the office looks.
    sim.office.turnEnd(slow)
    sim.office.kick()
    await sim.rest()
    expect(sim.handed).toEqual([])
    expect(sim.pending('manager')).toEqual(['or1'])

    // The reading is booked, and the look that follows hands the mail over with no other kick.
    answer(reading(1.5))
    await sim.settle()
    expect(sim.handed.map(one => one.ids)).toEqual([['or1']])
    expect(cents(sim.handed[0]?.spent.manager)).toBe(50)
  })

  test('mail held back for a reading that was not a turn’s end goes when that is booked: nothing waits for the timer', async () => {
    const sim = await simOf({ members: ['orders'] })
    let answer = (_taken: Reading): void => {}
    const slow = new Promise<Reading>(resolve => {
      answer = resolve
    })

    sim.script('orders', async run => {
      expect(await run.send({ kind: 'escalate', category: 'blocked', text: 'Which key do the callbacks use?' })).toStartWith('sent #or1')
    })
    sim.office.turnStart('boss', reading(1))
    sim.office.turnEnd(reading(1.2))
    await sim.settle()
    // A reading after a compaction of the manager is on its way while a member's question comes in.
    sim.office.reading(slow)
    sim.office.turnStart('boss')
    expect(await sim.office.work({ action: 'open', title: 'checkout' })).toStartWith('W-1 opened.')
    expect(await sim.office.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build checkout.' })).toBe('sent #m1 to orders')
    sim.office.turnEnd()
    await sim.rest()
    expect(sim.pending('manager')).toEqual(['or1'])
    expect(sim.handed).toEqual([])

    answer(reading(1.5))
    await sim.settle()
    expect(sim.handed.map(one => one.ids)).toEqual([['or1']])
    expect(cents(sim.handed[0]?.spent.manager)).toBe(50)
  })

  test('a booking made outside a cycle turns the month first: the record is the new month’s, also when the log cannot be written', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.office.turnStart('boss', reading(1))
    sim.office.turnEnd(reading(1.25))
    await sim.settle()
    expect(cents(sim.host().spend.seats.manager)).toBe(25)

    // Three weeks later the first thing that happens is a turn of the manager, and the disk is full.
    sim.sys.clock.now += 21 * DAY_MS
    sim.knobs.diskFull = path => path.includes('/.crew/spend/')
    sim.office.turnStart('boss', reading(1.25))
    sim.office.turnEnd(reading(1.45))
    await sim.settle()

    expect(sim.host().spend.month).toBe('2026-12')
    expect(cents(sim.host().spend.seats.manager)).toBe(20)
    expect(sim.sys.files.has(DEC)).toBe(false)
  })

  test('an office that only watches keeps no books, and neither does one that was stopped', async () => {
    const sim = await simOf({ members: ['orders'] })
    const other = await sim.another('another-terminal')
    const before = JSON.stringify(await onDisk(sim))

    other.office.turnStart('boss', reading(1))
    other.office.turnEnd(reading(9))
    await sim.rest()
    expect(JSON.stringify(await onDisk(sim))).toBe(before)
    expect(sim.sys.files.has(NOV)).toBe(false)
    expect(await other.office.spend()).toBe('the office is not ready: the office is running in another terminal')

    const office = sim.office

    office.turnStart('boss', reading(1))
    await sim.settle()
    office.stop()
    office.turnEnd(reading(9))
    await sim.rest()
    expect(sim.sys.files.has(NOV)).toBe(false)
    expect((await onDisk(sim)).seats.manager).toMatchObject({ runs: 0, sessionUsd: 1 })
  })
})

describe('the office as the wiring drives it: every turn of the manager comes with a reading of its session', () => {
  test('the manager’s turns are lines of the log beside the members’ runs, and mail is handed over by books that have them', async () => {
    const sim = await wired({ members: ['orders'] })

    sim.knobs.turnUsd = 0.05
    sim.script('orders', reports)
    // The manager's model reads the report in a turn the office started.
    sim.onMail(async turn => void expect(turn.mail.map(one => one.id)).toEqual(['or1']))
    await order(sim)

    // The boss's turn, the member's run, the mail turn.
    expect(await booked(sim)).toEqual(['manager turn 5', 'orders run 1', 'manager turn 5'])
    expect((await logOf(sim))[0]).toEqual({ ts: (await logOf(sim))[0]?.ts ?? 0, seat: 'manager', kind: 'turn', works: [], model: 'claude-fable-5', in: 9000, out: 200, usd: 0.05 })
    expect(sim.host().seats.manager).toMatchObject({ runs: 2, sessionId: MANAGER_SESSION, contextWindow: 200_000, tokensIn: 18_000, tokensOut: 400 })
    expect(cents(sim.host().seats.manager?.sessionUsd)).toBe(10)
    expect([cents(sim.host().spend.seats.manager), cents(sim.host().spend.seats.orders)]).toEqual([10, 1])
    // When the report was handed over, the turn that ordered it and the run that wrote it were in the books.
    expect(sim.handed.map(one => `${one.ids.join(' ')} · manager ${cents(one.spent.manager)} · orders ${cents(one.spent.orders)}`)).toEqual(['or1 · manager 5 · orders 1'])
    expect(await sim.office.spend()).toBe('spend 2026-11 · $0.11\nmanager $0.10 · 2 turns\norders $0.01 · 1 run\nW-1 $0.01')
    expect(sim.office.status().split('\n')[0]).toBe('manager · idle · $0.10 · 0% · warm')
    expect(sim.shown.toasts).toEqual([])
  })

  test('a turn that costs nothing is a turn in the books all the same, and after /clear the count starts at the new conversation’s first reading', async () => {
    const sim = await wired({ members: ['orders'] })
    const NEXT = 'cccccccc-0000-4000-8000-000000000003'

    await sim.boss()
    expect(await booked(sim)).toEqual(['manager turn 0'])
    expect(sim.host().seats.manager).toMatchObject({ runs: 1, costUsd: 0, sessionUsd: 0 })
    expect(sim.host().spend.seats).toEqual({})

    sim.knobs.turnUsd = 0.25
    await sim.boss()
    sim.knobs.managerSession = NEXT
    await sim.boss()

    expect(await booked(sim)).toEqual(['manager turn 0', 'manager turn 25', 'manager turn 25'])
    expect(sim.host().seats.manager).toMatchObject({ runs: 3, sessionId: NEXT, sessionUsd: 0.25 })
    expect(sim.crew().manager.sessionId).toBe(NEXT)
    expect(cents(sim.host().spend.seats.manager)).toBe(50)
  })
})

describe('/crew spend and the manager’s spend tool: what the log says a period cost', () => {
  test('this month, the last one, a named month and all; a word that is no period answers the usage line', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('orders', async run => {
      await reports(run)

      return { costUsd: 0.5 }
    })
    sim.script('payments', reports)
    await order(sim)
    sim.office.turnStart('boss', reading(0))
    sim.office.turnEnd(reading(0.27))
    await sim.settle()
    await sim.tick(21 * DAY_MS)
    await sim.boss(async manager => {
      expect(await manager.send({ kind: 'order', to: 'payments', work: 'W-1', text: 'Charge the card.' })).toStartWith('sent #m')
    })

    const november = 'spend 2026-11 · $0.77\norders $0.50 · 1 run\nmanager $0.27 · 1 turn\nW-1 $0.50'
    const december = 'spend 2026-12 · $0.01\npayments $0.01 · 1 run\nW-1 $0.01'

    expect(await sim.office.spend()).toBe(december)
    expect(await sim.office.spend('month')).toBe(december)
    expect(await sim.office.spend(' MONTH ')).toBe(december)
    expect(await sim.office.spend('last')).toBe(november)
    expect(await sim.office.spend('2026-11')).toBe(november)
    expect(await sim.office.spend('2026-12')).toBe(december)
    expect(await sim.office.spend('all')).toBe('spend all · $0.78\norders $0.50 · 1 run\nmanager $0.27 · 1 turn\npayments $0.01 · 1 run\nW-1 $0.51')
    expect(await sim.office.spend('2026-03')).toBe('spend 2026-03 · nothing recorded')

    for (const word of ['november', '2026-13', 'orders', '26-11']) expect(await sim.office.spend(word)).toBe('usage: /crew spend [month|last|YYYY-MM|all]')

    // Asking spends nothing and wakes nobody.
    expect(sim.runs).toHaveLength(2)
    expect(sim.handed.map(one => one.ids.join(' '))).toEqual(['or1', 'pa1'])
  })

  test('a member that was let go stays on record with what it cost', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      await reports(run)

      return { costUsd: 0.5 }
    })
    await order(sim)
    expect(await fire(sim.office, 'orders')).toBe('orders was let go · its files are deleted · its conversation stays with yours of /code/orders')
    await sim.settle()

    expect(sim.host().spend).toEqual({ month: '2026-11', seats: { orders: 0.5 } })
    expect(await sim.office.spend()).toBe('spend 2026-11 · $0.50\norders $0.50 · 1 run\nW-1 $0.50')
  })
})
