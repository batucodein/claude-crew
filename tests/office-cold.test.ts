import { describe, expect, test } from 'claude-code/testing'

import { MINUTE, SECOND, latch, simOf } from './helpers/sim'
import type { MemberRun, Sim } from './helpers/sim'
import { wake } from './helpers/wake'

// What the review of the cold-start hold tried (PROTOCOL 6 Member runs, Cold start): the states in which a run that
// was held back might never start, the two defects it found (a compaction that was held back was noted as done; a
// command of the boss waited behind a whole exchange of the team), and the states it found sound.

const TEAM = ['orders', 'payments', 'inventory']

async function diligent(run: MemberRun): Promise<void> {
  for (const one of run.mail) {
    if (one.kind === 'ask') expect(await run.send({ kind: 'reply', re: one.id, text: `Answer to ${one.id}.` })).toStartWith('sent #')
    if (one.kind === 'order') expect(await run.send({ kind: 'report', status: 'done', text: `Did what ${one.id} asked.` })).toStartWith('sent #')
  }
}

async function feature(sim: Sim, members: string[]): Promise<void> {
  await sim.boss(async manager => {
    expect(await manager.work({ action: 'open', title: 'checkout' })).toStartWith('W-1 opened.')

    for (const name of members) expect(await manager.send({ kind: 'order', to: name, work: 'W-1', text: `Build the ${name} part of checkout.` })).toStartWith('sent #m')
  })
}

const ran = (sim: Sim): string[] => [...new Set(sim.runs.filter(run => run.ended === 'ok').map(run => run.seat))].sort()

/**
 * For the tests that let an hour pass a look at a time (720 looks): about a second each on a free machine, and past
 * the kit's 5 s when several test runs share it.
 */
const LONG = { timeoutMs: 20_000 }

async function team(): Promise<Sim> {
  const sim = await simOf({ members: TEAM })

  for (const name of TEAM) sim.script(name, diligent)

  return sim
}

describe('whatever becomes of the first run of a cold start, the runs it held back start', () => {
  test('the first run loads without the mod (error hold)', async () => {
    const sim = await team()

    sim.knobs.noMod.add('orders')
    await feature(sim, TEAM)
    await sim.pass(30 * SECOND)
    expect(ran(sim)).toEqual(['inventory', 'payments'])
  })

  test('the first run cannot be started', async () => {
    const sim = await team()

    sim.knobs.cannotStart.set('orders', 'spawn ENOENT')
    await feature(sim, TEAM)
    await sim.pass(30 * SECOND)
    expect(ran(sim)).toEqual(['inventory', 'payments'])
  })

  test('the first run’s conversation can be neither resumed nor started (flips, then a retry wait)', async () => {
    const sim = await team()

    sim.knobs.unreadable.add('orders')
    await feature(sim, TEAM)
    await sim.pass(30 * SECOND)
    expect(ran(sim)).toEqual(['inventory', 'payments'])
  })

  test('the first run’s session opens elsewhere right before the spawn', async () => {
    const sim = await team()

    sim.knobs.onAgents = asked => {
      if (asked === 2) sim.elsewhere.add(sim.member('orders').sessionId)
    }
    await feature(sim, TEAM)
    await sim.pass(30 * SECOND)
    expect(ran(sim)).toEqual(['inventory', 'payments'])
  })

  test('the first run is stopped by the boss while the others are held', async () => {
    const sim = await team()

    sim.knobs.slowAnswer.set('orders', latch().opened)
    await feature(sim, TEAM)
    expect(sim.runs.map(run => run.seat)).toEqual(['orders'])
    expect(await sim.office.halt('orders')).toBe('orders: stopped and paused')
    await sim.settle()
    await sim.pass(30 * SECOND)
    expect(ran(sim)).toEqual(['inventory', 'payments'])
  })

  test('the first run’s member is fired while the others are held', async () => {
    const sim = await team()

    sim.knobs.slowAnswer.set('orders', latch().opened)
    await feature(sim, TEAM)
    expect(await sim.office.fire('orders')).toBe('orders was let go')
    await sim.settle()
    await sim.pass(30 * SECOND)
    expect(ran(sim)).toEqual(['inventory', 'payments'])
  })

  test('the office is restarted while the others are held', async () => {
    const sim = await team()

    sim.knobs.slowAnswer.set('orders', latch().opened)
    await feature(sim, TEAM)
    expect(sim.runs.map(run => run.seat)).toEqual(['orders'])
    sim.knobs.slowAnswer.clear()
    await sim.restart()
    await sim.pass(2 * MINUTE)
    expect(ran(sim)).toEqual(['inventory', 'orders', 'payments'])
  })

  test('a say for a held member, and one place to run in', async () => {
    const sim = await simOf({ members: TEAM, policy: { maxParallel: 1 } })

    for (const name of TEAM) sim.script(name, diligent)

    const thinks = latch()

    sim.knobs.slowAnswer.set('orders', thinks.opened)
    await feature(sim, TEAM)
    await wake(sim, 'payments', 'Which branch?')
    await sim.settle()
    thinks.open()
    await sim.settle()
    await sim.pass(30 * SECOND)
    expect(ran(sim)).toEqual(['inventory', 'orders', 'payments'])
    expect(sim.open()).toEqual([])
  })

  test('the liveness check fails while the others are held', async () => {
    const sim = await team()
    const thinks = latch()

    sim.knobs.slowAnswer.set('orders', thinks.opened)
    await feature(sim, TEAM)
    sim.knobs.agentsDown = true
    await sim.pass(20 * SECOND)
    expect(sim.runs.map(run => run.seat)).toEqual(['orders'])
    sim.knobs.agentsDown = false
    await sim.pass(20 * SECOND)
    thinks.open()
    await sim.settle()
    expect(ran(sim)).toEqual(['inventory', 'orders', 'payments'])
  })
})

describe('a compaction that a cold start holds back is run later, not noted as done (found by the review)', () => {
  test('pause all over an hour, resume all: the member that owes a compaction still gets it', LONG, async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })
    const busy = latch()

    sim.script('orders', async run => {
      run.work({ ms: 5 * MINUTE, tokens: 40_000 })
      await busy.opened
      await diligent(run)
    })
    sim.script('payments', diligent)

    // orders works on its order; while it does, the boss pauses the team for the night.
    await feature(sim, ['orders'])
    expect(sim.row('orders')).toMatchObject({ phase: 'working' })
    expect(await sim.office.pause('all', true)).toBe('all: paused')
    busy.open()
    await sim.settle()
    // The run ended well and reported done; paused, it is not compacted yet.
    expect(sim.host().seats.orders).toMatchObject({ runs: 1, doneOrder: 'm1' })
    expect(sim.host().seats.orders?.compactedFor).toBeUndefined()
    expect(sim.compactions).toEqual([])

    // An order for payments arrives while everyone is paused, and more than 55 minutes pass.
    await sim.boss(async manager => {
      expect(await manager.send({ kind: 'order', to: 'payments', work: 'W-1', text: 'Build the payments part.' })).toStartWith('sent #m2')
    })
    await sim.pass(60 * MINUTE)
    expect(sim.runs.map(run => run.seat)).toEqual(['orders'])

    // The boss resumes the team: payments has mail, orders owes a compaction. It is a cold start.
    expect(await sim.office.pause('all', false)).toBe('all: resumed')
    await sim.settle()
    await sim.pass(MINUTE)

    expect(sim.runs.map(run => run.seat)).toEqual(['orders', 'payments'])
    // The claim: the compaction that was due is run (it was only held back for the cold start).
    expect(sim.compactions).toEqual(['orders'])
  })

  test('two compactions due in one cold look: both are run', LONG, async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })
    const gates = [latch(), latch()]

    for (const [at, name] of ['orders', 'payments'].entries()) {
      sim.script(name, async run => {
        run.work({ ms: MINUTE, tokens: 40_000 })
        await gates[at]?.opened
        await diligent(run)
      })
    }

    await feature(sim, ['orders', 'payments'])
    await sim.until(() => sim.runs.length === 2, 'both run')
    expect(await sim.office.pause('all', true)).toBe('all: paused')
    for (const gate of gates) gate.open()
    await sim.settle()
    expect(sim.compactions).toEqual([])
    await sim.pass(60 * MINUTE)

    expect(await sim.office.pause('all', false)).toBe('all: resumed')
    await sim.settle()
    await sim.pass(MINUTE)
    expect([...sim.compactions].sort()).toEqual(['orders', 'payments'])
  })
})

describe('a compaction is nobody’s first run', () => {
  test('mail that arrives while a compaction runs in a cold office is not held behind it, and the hold among the mail runs is as ever', LONG, async () => {
    const sim = await simOf({ members: TEAM })
    const busy = latch()
    const summing = latch()
    const thinks = latch()

    sim.script('orders', async run => {
      run.work({ ms: 5 * MINUTE, tokens: 40_000 })
      await busy.opened
      await diligent(run)
    })
    sim.script('payments', diligent)
    sim.script('inventory', diligent)

    // orders finishes an order with a grown context while the team is paused; an hour later orders is resumed.
    await feature(sim, ['orders'])
    expect(await sim.office.pause('all', true)).toBe('all: paused')
    busy.open()
    await sim.settle()
    expect(sim.compactions).toEqual([])
    await sim.pass(60 * MINUTE)
    sim.knobs.compactGate = summing.opened
    expect(await sim.office.pause('orders', false)).toBe('orders: resumed')
    await sim.settle()
    // The compaction is at work, and nothing else: no run of the team is younger than an hour.
    expect(sim.compactions).toEqual(['orders'])
    expect(sim.row('orders')).toMatchObject({ phase: 'working' })
    // It takes its time: longer than a cold start's hold.
    await sim.tick(20 * SECOND)

    // Two orders leave now. A compaction's stream shows no answer to wait for: the first mail run starts beside it.
    sim.knobs.slowAnswer.set('payments', thinks.opened)
    expect(await sim.office.pause('payments', false)).toBe('payments: resumed')
    expect(await sim.office.pause('inventory', false)).toBe('inventory: resumed')
    await sim.boss(async manager => {
      for (const name of ['payments', 'inventory']) expect(await manager.send({ kind: 'order', to: name, work: 'W-1', text: `Build the ${name} part.` })).toStartWith('sent #m')
    })
    expect(sim.runs.map(run => run.seat)).toEqual(['orders', 'payments'])
    // And the second one waits for the first one's answer, as in any cold start: the old compaction changes nothing.
    await sim.tick(2 * SECOND)
    expect(sim.runs.map(run => run.seat)).toEqual(['orders', 'payments'])
    thinks.open()
    await sim.settle()
    expect(sim.runs.map(run => run.seat)).toEqual(['orders', 'payments', 'inventory'])

    summing.open()
    await sim.settle()
    expect(sim.open()).toEqual([])
  })
})

describe('a command of the boss is not kept waiting behind the team’s own exchange (found by the review)', () => {
  test('a boss action asked for while a busy chain runs is answered before the chain is over', async () => {
    const sim = await simOf({ members: ['orders', 'payments'], policy: { workMessageBudget: 200, askBudgetPerPair: 40 } })
    let askedAt = -1
    let answeredAt = -1
    let answer = ''

    // orders asks ten questions, one a run; payments answers each in a run of its own.
    sim.script('orders', async run => {
      if (run.nth <= 10) return void expect(await run.send({ kind: 'ask', to: 'payments', text: `Question ${run.nth}?` })).toStartWith('sent #')

      return void expect(await run.send({ kind: 'report', status: 'done', text: 'Built.' })).toStartWith('sent #')
    })
    sim.script('payments', async run => {
      // During its first run the boss presses stop on orders.
      if (run.nth === 1) {
        askedAt = sim.runs.length
        void sim.office.halt('orders').then(text => {
          answer = text
          answeredAt = sim.runs.length
        })
      }

      await diligent(run)
    })
    await feature(sim, ['orders'])
    await sim.settle()

    // The claim: the stop takes effect within a run or two of being asked for, not after the whole chain.
    expect(answeredAt - askedAt).toBeLessThanOrEqual(2)
  })
})
