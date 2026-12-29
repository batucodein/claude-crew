// A crew with submanagers on the machine in memory (tests/helpers/sim.ts), for the tests of the office around positions
// (PROTOCOL 21): `payments` and `inventory` stand under `billing`, `orders` under `sales`, `shipping` under the manager.
// What a member and a submanager do that only follow their rules, and what has to hold whenever the crew is at rest.

import { giverOf, isSub, leadOf, membersOf, subsOf, unsaid } from '../../src/core/circles'
import { MANAGER, ONBOARD } from '../../src/core/types'
import type { Envelope, Policy } from '../../src/core/types'
import { createMember } from '../../src/member/member'
import type { MemberSide } from '../../src/member/member'
import { OFFICE, PLUGIN_ROOT, simOf } from './sim'
import type { MemberRun, Sim } from './sim'

export async function modularSim(init: { policy?: Partial<Policy>; bare?: boolean } = {}): Promise<Sim> {
  const sim = await simOf({ members: ['orders', 'payments', 'inventory', 'shipping'], ...(init.policy === undefined ? {} : { policy: init.policy }) })

  if (init.bare === true) return sim

  await sim.office.submanager('billing', ['payments', 'inventory'])
  await sim.office.submanager('sales', ['orders'])
  await sim.settle()

  return sim
}

/** The manager, in a turn of the boss's: opens an item when `work` is not there yet, and orders each of these. The answers of the sends. */
export async function ordered(sim: Sim, work: string, to: readonly string[], words = `Let us do ${work}.`): Promise<string[]> {
  const answers: string[] = []

  await sim.boss(async () => {
    if (!sim.crew().works.some(one => one.id === work)) await sim.office.work({ action: 'open', title: `work ${work}` }, [words])

    for (const name of to) answers.push(await sim.office.send({ kind: 'order', to: name, work, text: `Do ${work}, ${name}.` }, true, [words]))
  })

  return answers
}

/** A member that does its orders: each is reported `done`, each ask answered. `held`: it waits for this before it says anything. */
export function does(held?: () => Promise<void> | undefined) {
  return async (run: MemberRun): Promise<void> => {
    await Promise.race([held?.(), run.stopped])

    for (const one of run.mail) if (one.kind === 'ask') await run.send({ kind: 'reply', re: one.id, text: `Answer to ${one.id}.` })

    await reports(run)
  }
}

/** Reports `done` on every open order the member has read. */
export async function reports(run: MemberRun): Promise<void> {
  for (const work of worksOf(run)) await run.send({ kind: 'report', status: 'done', work, text: `${run.seat} did ${work}.` })
}

/** The items a frame names in the heads of orders, those of a conversation that was lost too. */
export function worksOf(run: MemberRun): string[] {
  return [...new Set([...run.frame.matchAll(/^#[a-z]+\d+ order from [^\n]* · (W-\d+)$/gm)].map(found => found[1] ?? ''))]
}

/** A submanager that follows its rules: it gives each member of its module a part of every item it is ordered, answers each question, and reports when all have. */
export function leads(sim: Sim) {
  return async (run: MemberRun): Promise<void> => {
    const books = (): ReturnType<Sim['host']>['ledger'] => sim.host().ledger

    for (const one of run.mail) if (one.kind === 'escalate' || one.kind === 'ask') await run.send({ kind: 'reply', re: one.id, text: 'Take the first.' })

    for (const work of worksOf(run)) {
      if (!run.mail.some(one => one.kind === 'order' && one.from === MANAGER)) continue
      for (const to of membersOf(sim.crew(), run.seat)) if (!books().open.some(item => item.kind === 'order' && item.to === to && item.work === work)) await run.send({ kind: 'order', to, work, text: `Your part of ${work}.` })
    }

    await taken(sim, run)

    for (const item of books().open.filter(one => one.kind === 'order' && one.to === run.seat && one.work !== undefined)) if (unsaid(books(), run.seat, item.work ?? '').length === 0) await run.send({ kind: 'report', status: 'done', work: item.work, text: `${run.seat} is through with ${item.work ?? ''}.` })
  }
}

/** The office has taken in what this run has sent. By the lines themselves: a write that failed leaves a number nobody uses. An office that has ended takes in nothing (`dying`), and the run goes on all the same. */
async function taken(sim: Sim, run: MemberRun): Promise<void> {
  const last = (await sim.sent(run.seat)).at(-1)?.n ?? 0

  sim.office.kick()
  await Promise.race([run.stopped, sim.until(() => (sim.host().ledger.seq[run.seat] ?? 0) >= last, `the office takes in what ${run.seat} sent`).catch(() => undefined)])
}

/** Everybody works by the rules. */
export function busy(sim: Sim): void {
  for (const member of sim.crew().members) if (member.dev !== true) sim.script(member.name, isSub(sim.crew(), member.name) ? leads(sim) : does())
}

/** What is wrong with the books of a crew at rest: work with no line up to the manager, a question or a report nobody will read. Empty: nothing. */
export function broken(sim: Sim): string[] {
  const { crew, host } = sim.office.input()
  const { ledger, pending, outgoing } = host
  const leads = [MANAGER, ...subsOf(crew)]
  const wrong: string[] = []
  const queued = (seat: string, id: string): boolean => [...(pending[seat] ?? []), ...Object.values(outgoing).flat().filter(env => env.to === seat)].some(env => env.id === id)

  for (const item of ledger.open) {
    if (item.kind === 'order' && item.work !== ONBOARD) {
      const giver = giverOf(item)

      if (!leads.includes(giver)) wrong.push(`#${item.id}: ${giver} leads ${item.work ?? ''} of ${item.to} and leads nobody`)
      if (giver !== MANAGER && !ledger.open.some(one => one.kind === 'order' && one.to === giver && one.work === item.work)) wrong.push(`#${item.id}: ${giver} has no part in ${item.work ?? ''}`)
      if (item.deliveredAt === undefined && !queued(item.to, item.id)) wrong.push(`#${item.id}: the order is in no queue of ${item.to}`)
    }

    if (item.kind === 'escalate') {
      if (!leads.includes(item.to)) wrong.push(`#${item.id}: a question to ${item.to}, who leads nobody`)
      if (item.deliveredAt === undefined && !queued(item.to, item.id)) wrong.push(`#${item.id}: the question is in no queue of ${item.to}`)
    }
  }

  for (const [seat, queue] of Object.entries(pending)) for (const env of queue) if ((env.kind === 'report' || env.kind === 'escalate') && !leads.includes(seat)) wrong.push(`#${env.id}: a ${env.kind} in the queue of ${seat}`)
  for (const [seat, queue] of Object.entries(pending)) for (const env of queue) if (env.to !== seat) wrong.push(`#${env.id}: for ${env.to}, in the queue of ${seat}`)
  for (const name of Object.keys(crew.modules ?? {})) for (const one of membersOf(crew, name)) if (leadOf(crew, one) !== name) wrong.push(`${one} is listed under ${name} and stands elsewhere`)

  return wrong
}

/** Who was given a message, by its id: the seats whose run carried it, the manager's turns too. */
export function readers(sim: Sim, id: string): string[] {
  const seats = sim.runs.filter(run => run.batch.includes(id) && run.ended === 'ok').map(run => run.seat)

  return [...new Set([...seats, ...(sim.handed.some(one => one.ids.includes(id)) ? [MANAGER] : [])])]
}

/** What a seat wrote of one kind today. */
export async function wrote(sim: Sim, seat: string, kind: Envelope['kind']): Promise<Envelope[]> {
  return (await sim.sent(seat)).filter(env => env.kind === kind)
}

/** The office's own lines to a seat, oldest first. */
export async function toldTo(sim: Sim, seat: string): Promise<string[]> {
  return (await sim.sent('office')).filter(env => env.kind === 'notice' && env.to === seat).map(env => env.text)
}

/** A seat's own window, as the boss opens it: its session's side of the mod, with a beat that says it is open. */
export async function windowOf(sim: Sim, seat: string): Promise<MemberSide> {
  const { root, sessionId } = sim.member(seat)
  const side = createMember({ sys: sim.sys, office: OFFICE, seat, cwd: root, pluginRoot: PLUGIN_ROOT, sessionId, hosted: false, offsetMin: () => 0 })

  if (!(await side.start())) throw new Error(`${seat} has no window`)
  await side.beat(true)

  return side
}

/** The boss types this in a member's own window, and a turn begins with it. */
export function typedIn(side: MemberSide, text: string, at: number): void {
  side.spoken(text, at)
  side.begins(text, at)
}

/**
 * The office ends between any two writes of what `act` does, once for each of them, and one starts again on what is on the
 * disk. `after` is asked each time; `died`: after how many writes. Answers how many there were (second copies and the numbers of lines are not counted).
 */
export async function dying(made: () => Promise<Sim>, act: (sim: Sim) => Promise<unknown>, after: (sim: Sim, died: number) => Promise<void>): Promise<number> {
  for (let writes = 0; ; writes++) {
    const sim = await made()
    let left = writes
    let dead = false

    sim.knobs.diskFull = path => {
      // The second copy of a file is read when the first cannot be: to end before it is to end after the first. And the
      // number of a line is written right before the line: without that it is a number nobody uses.
      if (!dead && (path.endsWith('.bak.json') || path.endsWith('seq.json'))) return false
      if (left === 0) dead = true
      left -= 1

      return dead
    }
    await act(sim).catch(() => undefined)
    await sim.rest()

    if (!dead) return writes
    if (writes > 80) throw new Error('more than eighty writes')

    sim.knobs.diskFull = undefined
    await sim.restart(undefined, 'died')
    await after(sim, writes)
  }
}
