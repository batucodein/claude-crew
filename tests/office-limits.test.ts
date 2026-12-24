import { describe, expect, test } from 'claude-code/testing'

import { LIMIT_CUT } from '../src/core/frames'
import { MANAGER } from '../src/core/types'
import type { Reading } from '../src/core/types'
import { loadCrew, loadHost, officePaths, readSpend } from '../src/io/office'
import { MANAGER_SESSION, MINUTE, OFFICE, latch, simOf as wired } from './helpers/sim'
import type { MemberRun, Sim } from './helpers/sim'
import { SLOW } from './helpers/slow'

// Spend limits with the real office on the machine in memory (design E7 to E9): the command and its answers, a seat at
// its limit, a run that was cut at it, and the manager's own limit. The rules themselves are in tests/limits.test.ts;
// the hook that cuts a turn is in tests/register.test.tsx.

/** As in tests/office-books.test.ts: a reading of the manager's session reaches the office only where a test hands one over. */
const simOf = (init: Parameters<typeof wired>[0] = {}): Promise<Sim> => wired({ ...init, readings: false })

const DAY_MS = 24 * 60 * MINUTE
const TOLD = 'orders: limit reached ($1.00 this month), stopped. Raise it: /crew limit orders <usd>'
const REFUSED = 'orders: limit reached ($1.00). Raise it: /crew limit orders <usd>'

const cents = (usd: number | undefined): number => Math.round((usd ?? Number.NaN) * 100)

async function booked(sim: Sim): Promise<string[]> {
  const read = await readSpend(sim.sys, OFFICE, '2026-11')

  if ('unreadable' in read) throw new Error(`${read.unreadable} cannot be read`)

  return read.lines.map(line => `${line.seat} ${line.kind} ${cents(line.usd)}`)
}

/** A member that reports `done` on every order it is given. */
async function reports(run: MemberRun): Promise<void> {
  for (const one of run.mail) if (one.kind === 'order') expect(await run.send({ kind: 'report', status: 'done', text: `Did what ${one.id} asked.` })).toStartWith('sent #')
}

/** The boss opens a work item and orders `orders` in it; later orders go into W-1. */
async function order(sim: Sim, first = true): Promise<void> {
  await sim.boss(async manager => {
    if (first) await manager.work({ action: 'open', title: 'checkout' })

    expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: first ? 'Build checkout.' : 'One more endpoint.' })).toStartWith('sent #m')
  })
}

function reading(usd: number | null, more: Partial<Reading> = {}): Reading {
  return { sessionId: MANAGER_SESSION, usd, contextTokens: 0, contextWindow: 200_000, model: '', ...more }
}

/** One turn of the manager that took its session's total from `from` to `to`. */
async function turn(sim: Sim, from: number, to: number, cut?: boolean): Promise<void> {
  sim.office.turnStart('boss', reading(from))
  sim.office.turnEnd(reading(to), cut)
  await sim.settle()
}

describe('/crew limit (E7)', () => {
  test('a member, the manager, all: each answer names the state, and crew.json holds what was set', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('orders', async run => {
      await reports(run)

      return { costUsd: 1.2 }
    })
    await order(sim)

    expect(await sim.office.limit('orders', '5')).toBe('orders: limit $5.00 a month · $1.20 spent')
    expect(await sim.office.limit('orders', '$1.10')).toBe('orders: limit $1.10 a month · $1.20 spent, still stopped')
    expect(await sim.office.limit(MANAGER, '20')).toBe('manager: limit $20.00 a month · $0.00 spent')
    expect(await sim.office.limit('all', '3')).toBe('all: limit $3.00 a month · orders keeps $1.10')
    expect(sim.row('payments').limitUsd).toBe(3)
    expect(sim.row('orders').limitUsd).toBe(1.1)
    expect(sim.row(MANAGER).limitUsd).toBe(20)

    const disk = await loadCrew(sim.sys, OFFICE)

    expect(disk.state === 'ok' ? [disk.crew.manager.limit, disk.crew.defaults.service.limit, disk.crew.defaults.custom.limit, disk.crew.members[0]?.settings.limit] : []).toEqual([20, 3, 3, 1.1])

    expect(await sim.office.limit('orders', 'default')).toBe('orders: limit $3.00 a month · $1.20 spent')
    expect(await sim.office.limit('orders', 'none')).toBe('orders: no limit')
    expect(await sim.office.limit('all', 'none')).toBe('all: no limit · orders keeps no limit')
    expect(await sim.office.limit(MANAGER, 'none')).toBe('manager: no limit')
  })

  test('what is no amount, and a name that is nobody’s', async () => {
    const sim = await simOf({ members: ['orders'] })

    for (const word of ['0', '0,5', 'lots', '']) expect(await sim.office.limit('orders', word)).toBe('usage: /crew limit <name|manager|all> <usd|none|default>')

    expect(await sim.office.limit('nobody', '5')).toBe('No member named nobody.')
    expect(sim.row('orders').limitUsd).toBeNull()
  })

  test('/crew spend names the limit of a seat that has one', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      await reports(run)

      return { costUsd: 0.02 }
    })
    await order(sim)
    await sim.office.limit('orders', '5')

    expect((await sim.office.spend()).split('\n')[1]).toBe('orders $0.02 · 1 run · limit $5.00')
    // A limit is a month's: beside every month there ever was it says nothing.
    expect((await sim.office.spend('all')).split('\n')[1]).toBe('orders $0.02 · 1 run')
  })
})

describe('a seat at its limit (E8)', () => {
  /** `orders` with a limit of $1 has done an order for $1.20; a second order waits for it. */
  async function stopped(): Promise<Sim> {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      await reports(run)

      return { costUsd: 1.2 }
    })
    await sim.office.limit('orders', '1')
    await order(sim)
    await order(sim, false)

    return sim
  }

  test('the run that reached it is settled as any run; the seat is not started again, the boss is told once, and the row says why', async () => {
    const sim = await stopped()

    expect(sim.runs).toHaveLength(1)
    expect(sim.pending('orders')).toHaveLength(1)
    expect(sim.host().seats.orders?.cut).toBeUndefined()
    expect(sim.row('orders')).toMatchObject({ phase: 'needs you', note: 'limit reached ($1.00)', monthUsd: 1.2, limitUsd: 1 })

    await sim.pass(MINUTE)
    expect(sim.shown.toasts.filter(line => line === TOLD)).toHaveLength(1)
    expect(sim.shown.notified).toContain(TOLD)
    expect(sim.runs).toHaveLength(1)
  })

  test('run and resume answer with the limit and change nothing', async () => {
    const sim = await stopped()

    expect(await sim.office.run('orders')).toBe(REFUSED)
    expect(await sim.office.pause('orders', false)).toBe(REFUSED)
    await sim.settle()
    expect(sim.runs).toHaveLength(1)
  })

  test('raised: the notice is forgotten, the mail that waited goes, and a seat that reaches the new limit is told of again', async () => {
    const sim = await stopped()

    expect(await sim.office.limit('orders', '2')).toBe('orders: limit $2.00 a month · $1.20 spent')
    await sim.settle()
    // The second run cost $1.20 too: $2.40 of $2.00.
    expect(sim.runs).toHaveLength(2)
    expect(sim.shown.toasts).toContain('orders: limit reached ($2.00 this month), stopped. Raise it: /crew limit orders <usd>')

    expect(await sim.office.limit('orders', 'none')).toBe('orders: no limit')
    await sim.settle()
    expect(sim.host().told.filter(key => key.startsWith('limit:'))).toEqual([])
    expect(sim.row('orders').phase).toBe('idle')
  })

  test('a new month: the seat runs again without a word from the boss', async () => {
    const sim = await stopped()

    await sim.tick(25 * DAY_MS)
    expect(sim.host().spend.month).toBe('2026-12')
    expect(sim.runs).toHaveLength(2)
    // That run cost $1.20 as well: December's limit is reached, and that is said anew.
    expect(sim.shown.toasts.filter(line => line === TOLD)).toHaveLength(2)
  })

  test('a seat with no limit is never stopped, whatever it spends', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      await reports(run)

      return { costUsd: 900 }
    })
    await order(sim)
    await order(sim, false)
    expect(sim.runs).toHaveLength(2)
  })
})

describe('a run that was cut at the limit (E9)', () => {
  /** `orders` has a limit of $1; its first run ends with the cut text after $0.40, every later one reports. */
  async function cut(): Promise<Sim> {
    const sim = await simOf({ members: ['orders'] })
    let nth = 0

    sim.script('orders', async run => {
      nth += 1

      if (nth === 1) return { text: LIMIT_CUT, costUsd: 0.4 }

      await reports(run)

      return { costUsd: 0.1 }
    })
    await sim.office.limit('orders', '1')
    await order(sim)

    return sim
  }

  test('its cost is booked, the month is raised to the limit, its batch is not delivered, and the seat is stopped', async () => {
    const sim = await cut()

    // The log is the record of what was spent; the month's total is what the limit is judged by.
    expect(await booked(sim)).toEqual(['orders run 40'])
    expect(sim.host().spend.seats.orders).toBe(1)
    expect(sim.runs).toHaveLength(1)
    expect(sim.pending('orders')).toHaveLength(1)
    expect(sim.host().ledger.open.map(item => item.deliveredAt)).toEqual([undefined])
    expect(sim.shown.toasts).toContain(TOLD)
    expect(sim.row('orders')).toMatchObject({ phase: 'needs you', note: 'limit reached ($1.00)' })
    // Everything else a run books that ended with a result: the conversation exists, the run is counted, nothing failed.
    expect(sim.host().seats.orders).toMatchObject({ cut: 'limit', runs: 1, attempts: 0 })
    expect(sim.host().seats.orders?.contextTokens).toBeGreaterThan(0)
    expect(sim.member('orders').started).toBe(true)

    // The mark is in the books on disk: an office that starts again still heads the batch's next frame with it.
    const disk = await loadHost(sim.sys, OFFICE)

    expect(disk.state === 'ok' ? disk.host.seats.orders?.cut : undefined).toBe('limit')
  })

  test('nothing is nudged or reported in its name while it is stopped', SLOW, async () => {
    const sim = await cut()

    await sim.pass(40 * MINUTE)

    const office = await sim.sent('office')

    expect(office.filter(env => env.kind === 'nudge')).toEqual([])
    expect(office.filter(env => env.from === 'orders')).toEqual([])
    expect(sim.runs).toHaveLength(1)
  })

  test('raised: the batch goes again and its frame says where the last run stopped; the run that follows is an ordinary one', async () => {
    const sim = await cut()

    expect(await sim.office.limit('orders', '5')).toBe('orders: limit $5.00 a month · $1.00 spent')
    await sim.settle()

    expect(sim.runs).toHaveLength(2)
    expect(sim.runs[1]?.frame.split('\n')[0]).toBe('[crew] 1 message (sent again: your last run was stopped at the spend limit; look at what you left uncommitted and go on from there)')
    expect(sim.pending('orders')).toEqual([])
    expect(sim.host().seats.orders?.cut).toBeUndefined()

    await order(sim, false)
    expect(sim.runs[2]?.frame.split('\n')[0]).toBe('[crew] 1 message')
  })

  test('a limit that was set while the run was on its way to the office: the month is not raised to it, and the batch goes again at once', async () => {
    const sim = await simOf({ members: ['orders'] })
    const gate = latch()
    let nth = 0

    sim.script('orders', async run => {
      nth += 1

      if (nth === 1) {
        await gate.opened

        return { text: LIMIT_CUT, costUsd: 0.4 }
      }

      await reports(run)
    })
    await sim.office.limit('orders', '1')
    void order(sim)
    await sim.until(() => sim.runs.length === 1, 'the first run')
    expect(await sim.office.limit('orders', '10')).toBe('orders: limit $10.00 a month · $0.00 spent')
    gate.open()
    await sim.settle()

    // What the two runs cost, and no more.
    expect(sim.host().spend.seats.orders).toBeLessThan(0.5)
    expect(sim.runs).toHaveLength(2)
    expect(sim.runs[1]?.frame).toContain('your last run was stopped at the spend limit')
  })

  test('a seat with no limit whose run ends with those words has finished a run like any other', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      await reports(run)

      return { text: LIMIT_CUT, costUsd: 0.4 }
    })
    await order(sim)

    expect(sim.host().seats.orders?.cut).toBeUndefined()
    expect(sim.pending('orders')).toEqual([])
    expect(sim.runs).toHaveLength(1)
    expect(cents(sim.host().spend.seats.orders)).toBe(40)
  })

  test('a run that got no cost from the engine left a mark: the boss is told once that the limit cannot be held, and no more when a later run got one', async () => {
    const sim = await simOf({ members: ['orders'] })
    const mark = officePaths(OFFICE).costless('orders')
    const line = 'orders: the engine reports no cost, its limit cannot be held'
    let nth = 0

    sim.script('orders', async run => {
      nth += 1

      // What the member's side of the mod writes when a reading is missing (src/member/member.ts `costless`).
      if (nth <= 2) await sim.sys.write(mark, String(await sim.sys.now()))

      await reports(run)
    })
    await sim.office.limit('orders', '5')
    await order(sim)
    await order(sim, false)
    expect(sim.shown.toasts.filter(told => told === line)).toHaveLength(1)
    expect(sim.host().told).toContain('nocost:orders')

    await order(sim, false)
    expect(sim.host().told).not.toContain('nocost:orders')
  })
})

describe('the manager at its limit (E8, E9)', () => {
  const TOLD_MANAGER = 'manager: limit reached ($1.00 this month), stopped. Raise it: /crew limit manager <usd>'
  const DROP = 'manager: limit reached ($1.00 this month). Raise it: /crew limit manager <usd>'

  /** The manager has a limit of $1 and a turn of $1.20 behind it; `orders` has reported done since, so mail waits for the manager. */
  async function stopped(): Promise<Sim> {
    const sim = await wired({ members: ['orders'] })

    sim.script('orders', reports)
    sim.knobs.turnUsd = 1.2
    expect(await sim.office.limit(MANAGER, '1')).toBe('manager: limit $1.00 a month · $0.00 spent')
    await order(sim)

    return sim
  }

  test('no hand-over is due and the boss is told once; its row says why', SLOW, async () => {
    const sim = await stopped()

    expect(sim.pending(MANAGER)).toHaveLength(1)
    await sim.pass(20 * MINUTE)
    expect(sim.handed).toHaveLength(0)
    expect(sim.shown.toasts.filter(line => line === TOLD_MANAGER)).toHaveLength(1)
    expect(sim.row(MANAGER)).toMatchObject({ phase: 'needs you', note: 'limit reached ($1.00)' })
  })

  test('a prompt he types is to be dropped with the line that says how to raise it, and nothing rides on a prompt', async () => {
    const sim = await stopped()

    expect(await sim.office.limitDrop()).toBe(DROP)

    const riding = await sim.office.bossContext()

    riding.dropped()
    expect(riding.blocks.join('\n')).not.toContain('report from orders')
    expect(sim.pending(MANAGER)).toHaveLength(1)
  })

  test('another terminal on the same folder only watches the books, and holds its manager session to the limit by them all the same', async () => {
    const sim = await stopped()
    const other = await sim.another('another-terminal')

    other.office.kick()
    await sim.rest()
    expect(other.office.view().halted).toBe('the office is running in another terminal')
    // Its turns spend the same seat's money: nothing left, and a prompt typed there is dropped too.
    expect(cents(await other.office.left(null))).toBe(-20)
    expect(await other.office.limitDrop()).toBe(DROP)
  })

  test('raised: the mail that waited is handed over, and his prompts pass', async () => {
    const sim = await stopped()

    sim.knobs.turnUsd = 0
    expect(await sim.office.limit(MANAGER, '5')).toBe('manager: limit $5.00 a month · $1.20 spent')
    await sim.settle()
    expect(sim.handed).toHaveLength(1)
    expect(await sim.office.limitDrop()).toBeUndefined()
    expect(sim.host().told).not.toContain('limit:manager')
  })

  test('the check of a typed prompt waits for the books: a turn that has just ended counts', async () => {
    const sim = await simOf()
    const gate = latch()

    await sim.office.limit(MANAGER, '1')
    await turn(sim, 0, 0.5)
    sim.office.turnStart('boss', reading(0.5))
    // The engine has yet to answer what the session cost when this turn ended.
    sim.office.turnEnd(gate.opened.then(() => reading(1.7)))

    const drop = sim.office.limitDrop()

    gate.open()
    expect(await drop).toBe(DROP)
    await sim.settle()
  })

  test('what it has left: the limit, less the month’s total, less what its session holds beyond the books; a month the office has not looked at yet counts as new', async () => {
    const sim = await simOf()

    expect(await sim.office.left(3)).toBeUndefined()
    await sim.office.limit(MANAGER, '5')
    await turn(sim, 2, 3.2)

    expect(cents(await sim.office.left(3.2))).toBe(380)
    expect(cents(await sim.office.left(3.5))).toBe(350)
    expect(cents(await sim.office.left(null))).toBe(380)

    sim.sys.clock.now += 25 * DAY_MS
    expect(cents(await sim.office.left(3.5))).toBe(470)
  })

  test('another conversation in the manager’s terminal: what is left is judged once its first reading is in the books, not by the total of the conversation before it', async () => {
    const sim = await simOf()

    await sim.office.limit(MANAGER, '5')
    await turn(sim, 2, 3)
    // He resumes an older conversation there, one that has cost $40 so far. None of that is this month's.
    sim.office.turnStart('boss', reading(40, { sessionId: 'an-older-conversation' }))
    expect(cents(await sim.office.left(40))).toBe(400)
    sim.office.turnEnd(reading(40.5, { sessionId: 'an-older-conversation' }))
    await sim.settle()
    expect(cents(await sim.office.left(40.5))).toBe(350)
  })

  test('a turn that was cut: the office keeps the mark, the answer to a raise says to tell it to go on, and the mark leaves at its next turn', async () => {
    const sim = await simOf()

    await sim.office.limit(MANAGER, '1')
    await turn(sim, 0.5, 1.6, true)
    expect(sim.host().seats.manager?.cut).toBe('limit')

    expect(await sim.office.limit(MANAGER, '1.05')).toBe('manager: limit $1.05 a month · $1.10 spent, still stopped')
    expect(await sim.office.limit(MANAGER, '30')).toBe('manager: limit $30.00 a month · $1.10 spent · its last turn was cut: tell it to go on')

    await turn(sim, 1.6, 1.7)
    expect(sim.host().seats.manager?.cut).toBeUndefined()
    expect(await sim.office.limit(MANAGER, '40')).toBe('manager: limit $40.00 a month · $1.20 spent')
  })
})
