import { describe, expect, test } from 'claude-code/testing'

import { giverOf, isSub, leadOf, membersOf, subsOf, unsaid, workersOf } from '../src/core/circles'
import { officePaths } from '../src/io/office'
import { broken, busy, modularSim, readers, typedIn, windowOf, worksOf } from '../tests/helpers/positions'
import { MINUTE, OFFICE, SECOND } from '../tests/helpers/sim'
import type { MemberRun, Sim } from '../tests/helpers/sim'
import { SLOW } from '../tests/helpers/slow'

// The real office with submanagers, walked through at random (PROTOCOL 21): orders, moves, hand-overs, submanagers that
// are made, let go and made again, pauses, clears, talks in their own windows, items that are closed, a hand in the file of
// positions, an office that starts anew or was killed. What each model does is drawn too. After every step the books are
// held against rules of their own (`broken`), and at the end, when everybody works by the rules again, against what was
// written: every report and every question had a reader, and no line was lost. Seeds are fixed; a failure names its own.

const PATHS = officePaths(OFFICE)
const SUBS = ['billing', 'sales', 'stock']

type Dice = { chance: (p: number) => boolean; pick: <T>(from: readonly T[]) => T | undefined; some: <T>(from: readonly T[]) => T[] }

function dice(seed: number): Dice {
  let at = seed >>> 0
  const next = (): number => {
    at = (at + 0x6d2b79f5) >>> 0

    let t = Math.imul(at ^ (at >>> 15), at | 1)

    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  return { chance: p => next() < p, pick: from => from[Math.floor(next() * from.length)], some: from => from.filter(() => next() < 0.5) }
}

/** What a member's model does in one run, at random: it reports one way or another, asks upwards or a colleague, or says nothing. */
const member = (sim: Sim, die: Dice) => async (run: MemberRun): Promise<void> => {
  for (const one of run.mail) if (one.kind === 'ask' && die.chance(0.7)) await run.send({ kind: 'reply', re: one.id, text: `Answer to ${one.id}.` })

  const works = [...new Set([...worksOf(run), ...sim.host().ledger.open.flatMap(item => (item.kind === 'order' && item.to === run.seat && item.deliveredAt !== undefined && item.work !== undefined ? [item.work] : []))])]

  for (const work of works) {
    const colleague = die.pick(workersOf(sim.crew()).filter(name => name !== run.seat))

    if (die.chance(0.2)) await run.send({ kind: 'escalate', category: 'scope', work, text: `A question of run ${run.n} about ${work}` })
    if (die.chance(0.15) && colleague !== undefined) await run.send({ kind: die.chance(0.5) ? 'ask' : 'tell', to: colleague, work, text: `To ${colleague} in run ${run.n}` })
    if (die.chance(0.7)) await run.send({ kind: 'report', status: die.pick(['done', 'done', 'partial', 'blocked']), work, text: `${run.seat} on ${work} in run ${run.n}` })
  }
}

/** And a submanager's: it answers or forgets, gives work out or not (less than its members report, or the crew would never rest), reports when it may. */
const lead = (sim: Sim, die: Dice) => async (run: MemberRun): Promise<void> => {
  for (const one of run.mail) if ((one.kind === 'escalate' || one.kind === 'ask') && die.chance(0.6)) await run.send(one.kind === 'escalate' && die.chance(0.3) ? { kind: 'bounce', re: one.id, text: 'Decide yourself.' } : { kind: 'reply', re: one.id, text: `Answer to ${one.id}.` })

  const mine = sim.host().ledger.open.filter(item => item.kind === 'order' && item.to === run.seat && item.work !== undefined)

  for (const { work = '' } of mine) {
    for (const to of die.some(membersOf(sim.crew(), run.seat))) if (die.chance(0.3)) await run.send({ kind: 'order', to, work, text: `Part of ${to} in run ${run.n}` })
    if (die.chance(0.15)) await run.send({ kind: 'escalate', category: 'scope', work, text: `A question of ${run.seat} in run ${run.n}` })
    if (unsaid(sim.host().ledger, run.seat, work).length === 0 ? die.chance(0.6) : die.chance(0.2)) await run.send({ kind: 'report', status: die.chance(0.7) ? 'done' : 'partial', work, text: `${run.seat} on ${work} in run ${run.n}` })
  }
}

function scripts(sim: Sim, die: Dice): void {
  for (const one of sim.crew().members) if (one.dev !== true) sim.script(one.name, isSub(sim.crew(), one.name) ? lead(sim, die) : member(sim, die))
}

/** What rode on a prompt of the boss's, by its ids: the manager read that too. */
const rode = new WeakMap<Sim, Set<string>>()

async function boss(sim: Sim, turn: () => Promise<void>): Promise<void> {
  const blocks = await sim.boss(turn)
  const ids = rode.get(sim) ?? new Set<string>()

  for (const found of blocks.join('\n').matchAll(/^#([a-z]+\d+) [a-z]+/gm)) ids.add(found[1] ?? '')
  rode.set(sim, ids)
}

type Step = { name: string; go: (sim: Sim, die: Dice) => Promise<string> }

const steps: Step[] = [
  {
    name: 'the manager orders',
    go: async (sim, die) => {
      const open = (): string[] => sim.crew().works.filter(work => work.closedAt === null).map(work => work.id)
      const said: string[] = []

      await boss(sim, async () => {
        if (open().length === 0 || (open().length < 4 && die.chance(0.4))) await sim.office.work({ action: 'open', title: 'More work' }, ['Do more.'])

        const work = die.pick(open()) ?? ''

        for (const to of die.some([...subsOf(sim.crew()), ...workersOf(sim.crew())]).slice(0, 3)) said.push(`${to}: ${await sim.office.send({ kind: 'order', to, work, text: `Do ${work}, ${to}, at ${sim.sys.clock.now}` }, true, ['Do more.'])}`)
        // The questions that came up to it.
        for (const item of sim.host().ledger.open) if (item.kind === 'escalate' && item.to === 'manager' && item.deliveredAt !== undefined && die.chance(0.7)) said.push(await sim.office.send({ kind: 'reply', re: item.id, text: 'The first.' }, true))
      })

      return said.join(' · ')
    },
  },
  { name: 'members move', go: async (sim, die) => sim.office.move(die.some(workersOf(sim.crew())).slice(0, 2), die.pick(['manager', ...subsOf(sim.crew())]) ?? 'manager') },
  {
    name: 'there and back',
    go: async (sim, die) => {
      const name = die.pick(workersOf(sim.crew())) ?? ''
      const was = leadOf(sim.crew(), name)
      const to = die.pick(['manager', ...subsOf(sim.crew())].filter(one => one !== was))

      if (to === undefined) return 'nobody to move to'

      const before = [sim.crew().members, sim.host().ledger, sim.host().pending, Object.fromEntries(Object.entries(sim.crew().modules ?? {}).map(([sub, list]) => [sub, [...list].sort()]))]

      await sim.office.move([name], to)
      await sim.office.move([name], was)

      const after = [sim.crew().members, sim.host().ledger, sim.host().pending, Object.fromEntries(Object.entries(sim.crew().modules ?? {}).map(([sub, list]) => [sub, [...list].sort()]))]

      expect(after).toEqual(before)

      return `${name} ${was} ${to} ${was}`
    },
  },
  {
    name: 'work is handed over',
    go: async (sim, die) => {
      const item = die.pick(sim.host().ledger.open.filter(one => one.kind === 'order' && !isSub(sim.crew(), one.to) && giverOf(one) !== leadOf(sim.crew(), one.to)))

      return item === undefined ? 'none' : sim.office.hand(item.to, item.work ?? '')
    },
  },
  {
    name: 'a submanager is made',
    go: async (sim, die) => {
      const name = die.pick(SUBS.filter(one => !sim.crew().members.some(member => member.name === one)))

      return name === undefined ? 'all are there' : sim.office.submanager(name, die.some(workersOf(sim.crew())).slice(0, 2))
    },
  },
  {
    name: 'a submanager is let go',
    go: async (sim, die) => {
      const name = die.pick(subsOf(sim.crew()))

      if (name === undefined || (subsOf(sim.crew()).length === 1 && die.chance(0.7))) return 'none'

      const asked = await sim.office.fire(name, die.pick(['manager', ...subsOf(sim.crew()).filter(one => one !== name)]))

      return 'said' in asked ? asked.said : asked.go()
    },
  },
  {
    name: 'a seat is paused, or goes on',
    go: async (sim, die) => {
      const paused = sim.crew().members.filter(one => one.paused && one.dev !== true)
      const name = (paused.length > 1 || die.chance(0.5) ? die.pick(paused) : die.pick(sim.crew().members.filter(one => one.dev !== true)))?.name

      if (name === undefined) return 'none'

      return sim.crew().members.find(one => one.name === name)?.paused === true ? sim.office.run(name) : sim.office.pause(name, true)
    },
  },
  { name: 'a seat is cleared', go: async (sim, die) => sim.office.clear(die.pick(sim.crew().members.filter(one => one.dev !== true))?.name ?? '') },
  {
    name: 'a talk',
    go: async (sim, die) => {
      const name = die.pick(subsOf(sim.crew()).filter(one => membersOf(sim.crew(), one).length > 0))

      if (name === undefined) return 'none'

      const side = await windowOf(sim, name)
      const said: string[] = []

      typedIn(side, `Do this too, at ${sim.sys.clock.now}.`, sim.sys.clock.now)
      for (const to of membersOf(sim.crew(), name).slice(0, 2)) said.push(await side.send({ kind: 'order', to, text: `Out of a talk with ${name}, ${to}` }))
      await sim.tick(SECOND)
      await side.beat(false)

      return `${name}: ${said.join(' · ')}`
    },
  },
  {
    name: 'an item is closed',
    go: async (sim, die) => {
      const work = die.pick(sim.crew().works.filter(one => one.closedAt === null))

      return work === undefined || die.chance(0.5) ? 'none' : sim.office.close(work.id, true)
    },
  },
  {
    name: 'a hand in the file of positions',
    go: async (sim, die) => {
      const subs = subsOf(sim.crew())
      const modules = { ...sim.crew().modules, ...Object.fromEntries(subs.map(sub => [sub, die.some(workersOf(sim.crew()))])) }

      if (subs.length === 0 || die.chance(0.5)) return 'none'

      sim.sys.clock.now += SECOND
      await sim.sys.write(PATHS.modules, JSON.stringify(modules))

      return JSON.stringify(modules)
    },
  },
  {
    name: 'the office starts anew',
    go: async (sim, die) => {
      const how = die.pick(['died', undefined] as const)

      await sim.restart(undefined, how)

      return how ?? 'ended'
    },
  },
  { name: 'a quarter of an hour goes by', go: async sim => (await sim.tick(16 * MINUTE), 'past') },
]

/** Everybody works by the rules, nobody is paused, and the manager answers and closes nothing: what is left is only what waits for the manager's own next step. */
async function end(sim: Sim): Promise<void> {
  busy(sim)
  for (const one of sim.crew().members) if (one.paused || sim.host().seats[one.name]?.hold !== undefined) await sim.office.run(one.name)

  for (let round = 0; round < 8; round++) {
    await sim.tick(6 * MINUTE)
    await boss(sim, async () => {
      for (const item of sim.host().ledger.open) if (item.kind === 'escalate' && item.to === 'manager' && item.deliveredAt !== undefined) await sim.office.send({ kind: 'reply', re: item.id, text: 'The first.' }, true)
    })
  }
}

/** What was written and not read, though it could be: the sender's items are open or were settled by it, and its work is not closed. */
async function lost(sim: Sim): Promise<string[]> {
  const { crew, host } = sim.office.input()
  const closed = new Set(crew.works.filter(work => work.closedAt !== null).map(work => work.id))
  const wrong: string[] = []
  const waits = new Set([...Object.values(host.pending), ...Object.values(host.outgoing)].flat().map(env => env.id))
  // Of a seat that was let go the outbox went with it: what was taken in of it stands in the ids that were read.
  for (const owner of ['manager', 'office', ...crew.members.map(one => one.name)]) {
    for (const env of await sim.sent(owner)) {
      if (env.n > (host.ledger.seq[owner] ?? 0)) wrong.push(`#${env.id} was never taken in`)
      if ((env.work !== undefined && closed.has(env.work)) || readers(sim, env.id).length > 0 || rode.get(sim)?.has(env.id) === true || waits.has(env.id)) continue
      if (env.kind === 'report' || env.kind === 'escalate') wrong.push(`#${env.id} ${env.kind} of ${env.from} about ${env.work ?? 'nothing'} was read by nobody`)
      if (env.kind === 'tell' && crew.members.some(one => one.name === env.to && one.hiredAt <= env.ts)) wrong.push(`#${env.id} ${env.kind} from ${env.from} to ${env.to} was read by nobody`)
    }
  }

  return wrong
}

describe('a crew with submanagers, walked through at random', () => {
  for (const seed of [356, 358])
    test(`seed ${seed}`, SLOW, async () => {
      const die = dice(seed)
      // No count ends a day here: what is looked at is who gets what.
      const sim = await modularSim({ policy: { orderBudget: 1000, escalateBudget: 1000, workMessageBudget: 100_000, askBudgetPerPair: 1000, tellBudgetPerPair: 1000, maxOpenAsksPerPair: 1000 } })
      const trail: string[] = []

      for (let n = 0; n < 40; n++) {
        const step = die.chance(0.25) ? steps[0] : die.pick(steps)

        if (step === undefined) continue

        scripts(sim, die)

        const said = await step.go(sim, die)

        await sim.settle()
        await sim.tick(5 * SECOND)
        trail.push(`${n} ${step.name}: ${said}`)

        const wrong = broken(sim)

        if (wrong.length > 0) throw new Error(`seed ${seed}\n${wrong.join('\n')}\n\n${trail.slice(-12).join('\n')}`)
      }

      await end(sim)

      const wrong = [...broken(sim), ...(await lost(sim))]
      const owed = sim.host().ledger.open.filter(item => item.kind === 'escalate' || (item.kind === 'order' && item.state === undefined)).map(item => `#${item.id} ${item.kind} ${item.from}>${item.to} ${item.work ?? ''} is still open`)

      if (wrong.length + owed.length > 0) throw new Error(`seed ${seed}, at the end\n${[...wrong, ...owed].join('\n')}\n\n${trail.join('\n')}`)
    })
})
