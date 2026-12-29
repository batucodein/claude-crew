import { describe, expect, test } from 'claude-code/testing'

import { leadOf, membersOf } from '../src/core/circles'
import { appendOutbox } from '../src/io/office'
import { broken, busy, dying, leads, modularSim, ordered, readers, typedIn, windowOf, wrote } from '../tests/helpers/positions'
import { fire, HOME, MINUTE, OFFICE, SECOND, simOf } from '../tests/helpers/sim'
import type { Sim } from '../tests/helpers/sim'
import { SLOW } from '../tests/helpers/slow'
import { wake } from '../tests/helpers/wake'

// What is left when the office ends in the middle of a change of position (src/host/modules.ts, PROTOCOL 21): between
// any two of its writes, once for each of them, and another one starts on what is on the disk.

const order = (sim: Sim, to: string, work: string): { from: string } | undefined => sim.host().ledger.open.find(item => item.kind === 'order' && item.to === to && item.work === work)
const handed = (sim: Sim): string => sim.handed.map(one => one.frame).join('\n\n')

describe('an office that ends between any two writes', () => {
  /** Everything that is owed is said, and read by whoever has to. */
  async function through(sim: Sim, died: number): Promise<void> {
    busy(sim)
    for (const { name, paused } of sim.crew().members) if (paused) await sim.office.run(name)
    await sim.settle()
    // Past the wait after a run that was cut off.
    for (let n = 0; n < 3; n++) await sim.tick(MINUTE)

    const owed = sim.host().ledger.open.filter(item => item.state === undefined).map(item => `${item.id} ${item.from}>${item.to}`)

    expect([died, broken(sim), owed]).toEqual([died, [], []])
    for (const seat of sim.crew().members.map(one => one.name)) for (const env of await wrote(sim, seat, 'report')) if (env.work !== 'onboard') expect([died, env.id, readers(sim, env.id).length > 0]).toEqual([died, env.id, true])
  }

  /** `orders` has a piece of W-1 from `sales`, unread. */
  async function split(): Promise<Sim> {
    const sim = await modularSim()

    sim.script('sales', leads(sim))
    await sim.office.pause('orders', true)
    await ordered(sim, 'W-1', ['sales'])

    return sim
  }

  test('a submanager is made: the same command does the rest', SLOW, async () => {
    const make = (sim: Sim): Promise<string> => sim.office.submanager('billing', ['payments', 'inventory'])

    expect(
      await dying(() => modularSim({ bare: true }), make, async (sim, died) => {
        const there = sim.crew().members.some(one => one.name === 'billing')

        if (!there) expect([died, await make(sim)]).toEqual([died, 'billing leads payments and inventory. It costs nothing until its first work.'])
        else await sim.office.move(['payments', 'inventory'], 'billing')

        expect([died, membersOf(sim.crew(), 'billing')]).toEqual([died, ['payments', 'inventory']])
        await ordered(sim, 'W-1', ['billing'])
        await through(sim, died)
      }),
    ).toBeGreaterThan(6)
  })

  test('one is made again under the name of one that went: its messages are not taken for old ones', SLOW, async () => {
    const before = async (): Promise<Sim> => {
      const sim = await modularSim()

      sim.script('billing', async run => void (await run.send({ kind: 'tell', to: 'sales', text: 'Here I am.' })))
      await wake(sim, 'billing')
      await sim.settle()
      await fire(sim.office, 'billing')

      return sim
    }

    await dying(before, sim => sim.office.submanager('billing', ['payments']), async (sim, died) => {
      busy(sim)
      if (!sim.crew().members.some(one => one.name === 'billing')) await sim.office.submanager('billing', ['payments'])
      else await sim.office.move(['payments'], 'billing')

      busy(sim)
      await ordered(sim, 'W-1', ['billing'])
      await through(sim, died)
      expect([died, handed(sim).includes('billing is through with W-1.')]).toEqual([died, true])
    })
  })

  test('a move', SLOW, async () => {
    expect(
      await dying(split, sim => sim.office.move(['orders'], 'billing'), async (sim, died) => {
        expect([died, ['sales', 'billing'].includes(leadOf(sim.crew(), 'orders'))]).toEqual([died, true])
        expect([died, sim.host().stood?.orders?.lead]).toEqual([died, leadOf(sim.crew(), 'orders')])
        await through(sim, died)
      }),
    ).toBeGreaterThan(1)
  })

  test('work is handed over', SLOW, async () => {
    const before = async (): Promise<Sim> => {
      const sim = await split()

      await sim.office.move(['orders'], 'billing')

      return sim
    }

    expect(await dying(before, sim => sim.office.hand('orders', 'W-1'), through)).toBeGreaterThan(2)
  })

  for (const to of ['billing', 'manager'])
    test(`a submanager is let go, ${to} takes over`, SLOW, async () => {
      const go = async (sim: Sim): Promise<void> => {
        const asked = await sim.office.fire('sales', to)

        if ('go' in asked) await asked.go()
      }

      expect(
        await dying(split, go, async (sim, died) => {
          if (sim.crew().members.some(one => one.name === 'sales')) await go(sim)

          expect([died, sim.crew().members.some(one => one.name === 'sales'), leadOf(sim.crew(), 'orders')]).toEqual([died, false, to])
          await through(sim, died)
          expect([died, handed(sim).includes('orders did W-1.') || handed(sim).includes('billing is through with W-1.')]).toEqual([died, true])
        }),
      ).toBeGreaterThan(6)
    })

  test('the manager’s order takes along what it began', SLOW, async () => {
    const before = async (): Promise<Sim> => {
      const sim = await modularSim()

      await sim.office.pause('payments', true)
      await ordered(sim, 'W-1', ['payments'])
      await appendOutbox(sim.sys, OFFICE, 'manager', 'm', { from: 'manager', to: 'billing', kind: 'order', work: 'W-1', text: 'Do W-1, billing.' })

      return sim
    }

    await dying(before, sim => sim.tick(SECOND), async (sim, died) => {
      expect([died, order(sim, 'billing', 'W-1')?.from, order(sim, 'payments', 'W-1')?.from]).toEqual([died, 'manager', 'billing'])
      await through(sim, died)
      // Never more than twenty for one part, however often the order was read again.
      expect([died, (sim.crew().works[0]?.extraBudget ?? 0) <= 40]).toEqual([died, true])
    })
  })

  test('a talk opens its item once', SLOW, async () => {
    const before = async (): Promise<Sim> => {
      const sim = await modularSim()

      busy(sim)
      await sim.office.pause('payments', true)

      const side = await windowOf(sim, 'billing')

      typedIn(side, 'Split refunds.', sim.sys.clock.now)
      await side.send({ kind: 'order', to: 'payments', text: 'Split them.' })
      await side.beat(false)

      return sim
    }

    expect(
      await dying(before, sim => sim.tick(SECOND), async (sim, died) => {
        await sim.tick(SECOND)
        expect([died, sim.crew().works.map(work => work.title)]).toEqual([died, ['Split refunds.']])
        await through(sim, died)
        expect([died, handed(sim).includes('billing is through with W-1.')]).toEqual([died, true])
      }),
    ).toBeGreaterThan(3)
  })

  test('a hire into a module', SLOW, async () => {
    const before = async (): Promise<Sim> => {
      const sim = await simOf({ members: ['orders'] })

      await sim.office.submanager('billing', [])

      return sim
    }
    const hire = (sim: Sim): Promise<string> => sim.office.hire({ path: '/code/payments', cwd: HOME, under: 'billing' })

    await dying(before, hire, async (sim, died) => {
      if (sim.crew().members.some(one => one.name === 'payments')) expect([died, leadOf(sim.crew(), 'payments')]).toEqual([died, 'billing'])
      expect([died, broken(sim)]).toEqual([died, []])
    })
  })
})
