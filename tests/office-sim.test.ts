import { describe, expect, test } from 'claude-code/testing'

import { newLoad } from '../src/io/office'
import { createMember } from '../src/member/member'
import { DAY, fire, HOME, latch, MINUTE, NOON, OFFICE, PLUGIN_ROOT, SECOND, simOf } from './helpers/sim'
import type { MemberRun, Sim } from './helpers/sim'
import { SLOW } from './helpers/slow'
import { wake } from './helpers/wake'
import { KEEP } from './helpers/lines'

// The whole crew at work: the real office and the real member side of the mod on one machine in memory, with a script
// in the place of every model (tests/helpers/sim.ts). Each test is a rule of docs/PROTOCOL.md seen from end to end.
//
// What a test holds the office to, word for word: what PROTOCOL quotes, the layout of a frame (PROTOCOL 7), and the
// answers of the office's own actions (docs/HOST.md). The rest of a text belongs to the module that writes it (the
// tail of a receipt, the advice in a refusal, the wording of a notice) and is checked for what it has to carry, so
// those words can be tuned without a change here.

/** PROTOCOL 6 Failures: how a batch that goes again after a failed run is marked. */
const AGAIN = '(sent again: your last run was cut off)'
/** PROTOCOL 6: the end of every answer the office writes in a seat's name. */
const DECIDE = 'decide without it and state the assumption'
/** PROTOCOL 1 One office: why a second terminal runs no office. */
const OTHER = 'the office is running in another terminal'

/** A new hire that does what the onboarding order says: it saves its card, then reports. */
function onboards(purpose: string, provides: string[] = []): (run: MemberRun) => Promise<void> {
  return async run => {
    expect(await run.card({ purpose, provides })).toContain('saved')
    expect(await run.send({ kind: 'report', status: 'done', text: 'Read the repo and saved my card.' })).toStartWith('sent #')
  }
}

/** A member that does what its rules say and nothing else: it answers every ask and reports `done` on every order. */
async function diligent(run: MemberRun): Promise<void> {
  for (const one of run.mail) {
    if (one.kind === 'ask') expect(await run.send({ kind: 'reply', re: one.id, text: `Answer to ${one.id}.` })).toStartWith('sent #')
    if (one.kind === 'order') expect(await run.send({ kind: 'report', status: 'done', text: `Did what ${one.id} asked.` })).toStartWith('sent #')
  }
}

/** The boss asks for a feature: the manager opens W-1 and orders each of `members`. Answers when the crew is at rest. */
async function feature(sim: Sim, members: string[]): Promise<void> {
  await sim.boss(async manager => {
    expect(await manager.work({ action: 'open', title: 'checkout' })).toStartWith('W-1 opened.')

    for (const name of members) expect(await manager.send({ kind: 'order', to: name, work: 'W-1', text: `Build the ${name} part of checkout.` })).toStartWith('sent #m')
  })
}

const has = (run: MemberRun, kind: string): boolean => run.mail.some(one => one.kind === kind)

/** What the office wrote itself, one line each: `nudge office→payments`, `reply payments→orders (auto)`. */
async function wrote(sim: Sim): Promise<string[]> {
  return (await sim.sent('office')).map(env => `${env.kind} ${env.from}→${env.to}${env.auto === true ? ' (auto)' : ''}${env.urgent === true ? ' (urgent)' : ''}`)
}

/** Two spaces before every line: how a frame shows text the office did not write (PROTOCOL 7). */
const indented = (text: string): string => text.replace(/^/gm, '  ')

const cents = (usd: number | undefined): number => Math.round((usd ?? 0) * 100)

const frameOf = (sim: Sim, seat: string, nth: number): string => sim.runs.find(run => run.seat === seat && run.nth === nth)?.frame ?? ''

/** `--session-id` or `--resume` of every child started for a seat, in order. */
const starts = (sim: Sim, seat: string): string[] => sim.sys.spawned.filter(req => req.env.CREW_SEAT === seat).map(req => (req.argv.includes('--session-id') ? '--session-id' : '--resume'))

describe('hiring (PROTOCOL 6 Onboarding)', () => {
  test('a hire is onboarded by a run that starts its conversation; when every hire has reported the manager gets one notice with the cards', async () => {
    const sim = await simOf()
    const hired = latch()
    const read: string[] = []

    for (const name of ['orders', 'payments', 'inventory']) {
      sim.script(name, async run => {
        // The boss hires three in a row: nobody has finished before the last one is hired.
        await hired.opened
        await onboards(`Owns ${name}`, [`GET /${name}`])(run)
      })
    }

    sim.onMail(async turn => {
      // The manager's model reads the team with its own tools; none of them spends a member's tokens.
      read.push(await turn.card({}), await turn.card({ of: 'payments' }), await turn.card({ of: 'nobody' }), turn.status())
    })

    expect(await sim.office.hire({ path: '/code/orders', cwd: HOME })).toBe('hired orders · sonnet·medium')
    expect(await sim.office.hire({ path: 'payments', cwd: '/code' })).toBe('hired payments · sonnet·medium')
    expect(await sim.office.hire({ path: '/code/inventory', cwd: HOME })).toBe('hired inventory · sonnet·medium')
    await sim.until(() => sim.runs.length === 3, 'the three hires are running')

    // The onboarding order is the office's own, written once to the work folder `onboard`.
    expect((await sim.sent('office')).map(env => [env.id, env.kind, env.to, env.work])).toEqual([
      ['o1', 'order', 'orders', 'onboard'],
      ['o2', 'order', 'payments', 'onboard'],
      ['o3', 'order', 'inventory', 'onboard'],
    ])
    expect(sim.host().onboardPending).toEqual(['orders', 'payments', 'inventory'])
    expect(sim.crew().members.map(member => member.started)).toEqual([false, false, false])
    // PROTOCOL 8: the first run names the conversation.
    expect(sim.runs.map(run => [run.seat, run.fresh, run.batch.join(' ')])).toEqual([
      ['orders', true, 'o1'],
      ['payments', true, 'o2'],
      ['inventory', true, 'o3'],
    ])
    expect(sim.runs[0]?.argv.join(' ')).toContain(`--session-id ${sim.member('orders').sessionId} -n shop-orders`)
    // PROTOCOL 7: one message, its text indented. A hire reading its own repo is not sent a list of colleagues who
    // have no cards yet: the directory comes with its first real mail.
    expect(sim.runs[0]?.frame).toBe(`[crew] 1 message\n\n#o1 order from office · onboard\n${indented(sim.sys.files.get(sim.paths.order('onboard', 'orders', 'o1')) ?? 'no copy of the order')}`)
    expect(sim.host().seats.orders?.directorySeen ?? 0).toBe(0)
    // Nothing reaches the manager while a hire has yet to report.
    expect(sim.handed).toEqual([])

    hired.open()
    await sim.settle()

    expect(sim.crew().members.map(member => [member.name, member.started])).toEqual([
      ['orders', true],
      ['payments', true],
      ['inventory', true],
    ])
    expect(sim.host().onboardPending).toEqual([])
    expect(sim.open()).toEqual([])
    // The reports on `onboard` are the office's own business: hiring three starts one manager turn, and it carries the cards.
    expect(sim.handed.map(one => one.ids)).toEqual([['o4']])
    expect(sim.handed[0]?.frame).toStartWith('[crew] 1 message\n\n#o4 notice from office\n')
    expect(sim.handed[0]?.frame).toContain(`${OFFICE}/ARCHITECTURE.md`)
    expect(sim.handed[0]?.frame).toEndWith('  orders — Owns orders\n  provides:\n  - GET /orders\n  payments — Owns payments\n  provides:\n  - GET /payments\n  inventory — Owns inventory\n  provides:\n  - GET /inventory')
    expect(sim.runs).toHaveLength(3)
    expect(read.slice(0, 3)).toEqual(['orders — Owns orders\npayments — Owns payments\ninventory — Owns inventory\nmanager — plans and coordinates', 'payments — Owns payments\nprovides:\n- GET /payments', 'no member nobody'])
    // The status tool: one line per seat.
    expect(read[3]?.split('\n').map(row => row.split(' ')[0])).toEqual(['manager', 'orders', 'payments', 'inventory'])
    // PROTOCOL 1: a member's session, opened by hand, finds its seat in the registry.
    expect(sim.sys.store.get(`seat:${sim.member('orders').sessionId}`)).toEqual({ office: OFFICE, seat: 'orders' })

    // A later hire: the notice carries the one card that changed.
    sim.onMail(undefined)
    sim.script('shipping', onboards('Ships parcels'))
    expect(await sim.office.hire({ path: '/code/shipping', cwd: HOME })).toBe('hired shipping · sonnet·medium')
    await sim.settle()

    expect(sim.handed.slice(1).map(one => one.ids)).toEqual([['o6']])
    expect(sim.handed[1]?.frame).toEndWith('  shipping — Ships parcels')
    expect(sim.handed[1]?.frame).not.toContain('Owns orders')
    expect(sim.runs).toHaveLength(4)
    expect(sim.trace.filter(step => step.startsWith('manager'))).toEqual(['manager o4', 'manager o6'])
  })

  test('a custom member: its desk and JOB.md are made, its onboarding order is its job, and it runs with the engine’s own tools and nothing of the boss’s that was not assigned', async () => {
    const sim = await simOf()

    sim.script('backlog', async run => {
      expect(run.frame).toStartWith('[crew] 1 message\n\n#o1 order from office · onboard\n')
      expect(run.frame).toContain('\n  Keep the product backlog in order.\n')
      expect(await run.card({ purpose: 'Keeps the backlog', ask_me: ['what is planned next'] })).toContain('saved')
      expect(await run.send({ kind: 'report', status: 'done', text: 'Ready.' })).toStartWith('sent #ba1 to manager')
    })
    expect(await sim.office.hire({ custom: true, name: 'backlog', job: 'Keep the product backlog in order.', cwd: HOME })).toBe('hired backlog · sonnet·medium')
    await sim.settle()

    const argv = sim.runs[0]?.argv.join(' ') ?? ''

    // Design E24: a custom member's desk is its folder in the office.
    expect(sim.sys.files.get(`${OFFICE}/members/backlog/JOB.md`)).toBe('Keep the product backlog in order.\n')
    expect(sim.member('backlog')).toMatchObject({ kind: 'custom', root: `${OFFICE}/members/backlog`, started: true })
    expect(sim.sys.spawned[0]?.cwd).toBe(`${OFFICE}/members/backlog`)
    // PROTOCOL 8: no lean tool list, and the messaging and scheduling tools taken away instead.
    expect(argv).toContain('--disallowedTools SendMessage,ListAgents,CronCreate,CronDelete,CronList,ScheduleWakeup,RemoteTrigger,PushNotification,Skill')
    expect(argv).not.toContain('--tools')
    // PROTOCOL 19: the boss's settings, MCP servers, skills and plugins only once they are assigned to it.
    expect(argv).toContain('--setting-sources project,local')
    expect(argv).toContain('--strict-mcp-config')
    expect(sim.handed.map(one => one.ids)).toEqual([['o2']])
    expect(sim.handed[0]?.frame).toEndWith('  backlog — Keeps the backlog\n  ask me:\n  - what is planned next')
    expect(await sim.office.hire({ custom: true, name: 'backlog', cwd: HOME })).toBe('usage: /crew hire --custom <name> [--under <submanager>] <job>')
    expect(await sim.office.hire({ path: '/code/nowhere', cwd: HOME })).toBe('no such folder: /code/nowhere')
    // Typed without quotes, `/code/my work/orders` is a folder and a name.
    expect(await sim.office.hire({ path: '/code/my', name: 'work/orders', cwd: HOME })).toBe('no such folder: /code/my · a folder with a space goes in quotes')
  })

  test('an onboarding report that is not done: the hire is no longer waited for, the boss reads why, and the order stays open without keeping the seat awake', async () => {
    const sim = await simOf()

    sim.script('orders', async run => {
      expect(await run.send({ kind: 'report', status: 'blocked', text: 'No README and no tests: I cannot tell what this service does.' })).toStartWith('sent #or1 to manager')
    })
    expect(await sim.office.hire({ path: '/code/orders', cwd: HOME })).toBe('hired orders · sonnet·medium')
    await sim.settle()
    await sim.pass(2 * MINUTE)

    expect(sim.host().onboardPending).toEqual([])
    expect(sim.shown.lines).toEqual(['orders: onboarding blocked — No README and no tests: I cannot tell what this service does.'])
    expect(sim.host().ledger.open.map(item => `${item.id} ${item.state ?? 'no report'}`)).toEqual(['o1 blocked'])
    expect(sim.row('orders')).toMatchObject({ phase: 'needs you' })
    // Nobody follows the order up, and the manager is told the team changed (there is no card to show).
    expect(sim.runs).toHaveLength(1)
    expect(await wrote(sim)).toEqual(['order office→orders', 'notice office→manager'])
    expect(sim.handed.map(one => one.ids)).toEqual([['o2']])
  })

  test('after a mere card update the notice starts no turn of its own: it rides along with the next delivery', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })
    const held = latch()

    sim.script('orders', async run => {
      // Its surface changed: the card first, then the report (member rules).
      expect(await run.card({ purpose: 'Takes orders', provides: ['POST /orders'] })).toContain('saved')
      await run.seen()
      expect(await run.send({ kind: 'report', status: 'done', text: 'POST /orders is in.' })).toStartWith('sent #or1 to manager')
    })
    sim.script('payments', async run => {
      await held.opened
      await diligent(run)
    })
    await feature(sim, ['orders', 'payments'])

    // The card changed and orders has reported, but payments is still at work: nothing is due, so no notice is written.
    expect(sim.host().directory).toBe(1)
    expect(await wrote(sim)).toEqual([])
    expect(sim.handed).toEqual([])

    held.open()
    await sim.settle()
    expect(sim.handed.map(one => one.ids)).toEqual([['or1', 'pa1', 'o1']])
    expect(sim.handed[0]?.frame).toEndWith('  orders — Takes orders\n  provides:\n  - POST /orders')
  })
})

/** The feature of the next two describes: three services, one of which has to ask a colleague. */
async function checkout(): Promise<Sim> {
  const sim = await simOf({ members: ['orders', 'payments', 'inventory'], policy: { maxParallel: 2 } })

  sim.script('orders', async run => {
    if (has(run, 'order')) {
      // PROTOCOL 7: the order's text, the attached contract and the colleague's card are in the prompt.
      expect(run.frame).toBe(`[crew] 1 message\n\n#m1 order from manager · W-1\n  Build POST /orders.\n--- file work/W-1/contracts/payments.md\n  POST /charges { amount, currency }\n--- card payments\n  payments — (no card yet)\n\n${KEEP}`)
      // The team's first run in an hour went alone until the model answered it; payments runs beside it from then on.
      await sim.until(() => sim.runs.some(one => one.seat === 'payments'), 'the run of payments starts once this one has its first answer')
      expect(await run.send({ kind: 'ask', to: 'payments', text: 'Which currency does a charge take?' })).toStartWith('sent #or1 to payments')
      await run.seen()
      // PROTOCOL 5 step 4: the ask is in the books, and it waits until this run has ended.
      expect(sim.open()).toContain('or1')
      expect(sim.host().outgoing.orders?.map(env => env.id)).toEqual(['or1'])
      expect(sim.pending('payments')).not.toContain('or1')

      return { text: 'Asked payments about the currency.' }
    }

    // PROTOCOL 7: a reply carries no instruction; nothing invites an answer to it.
    expect(run.frame).toStartWith('[crew] 1 message\n\n#pa2 reply from payments')
    expect(run.frame).toEndWith('\n  Minor units, with the ISO 4217 code beside them.')
    expect(run.frame).not.toContain('answer with')
    expect(await run.send({ kind: 'report', status: 'done', text: 'POST /orders charges through payments.' })).toStartWith('sent #or2 to manager')

    return undefined
  })
  sim.script('payments', async run => {
    for (const one of run.mail) {
      if (one.kind === 'order') expect(await run.send({ kind: 'report', status: 'done', text: 'POST /charges takes an idempotency key.' })).toStartWith('sent #pa1 to manager')

      if (one.kind === 'ask') {
        expect(run.frame).toBe('[crew] 1 message\n\n#or1 ask from orders · W-1 — answer with send kind=reply re=or1\n  Which currency does a charge take?')
        expect(await run.send({ kind: 'reply', re: one.id, text: 'Minor units, with the ISO 4217 code beside them.' })).toStartWith('sent #pa2 to orders')
      }
    }
  })
  sim.script('inventory', async run => {
    expect(await run.send({ kind: 'report', status: 'done', text: 'Stock is reserved on order.created.' })).toStartWith('sent #in1 to manager')
  })
  sim.onMail(async turn => {
    // PROTOCOL 3 Work items: mail cannot start a work item; closing one is the manager's to do.
    expect(sim.office.guardCtx(HOME).mailTurn).toBe(true)
    expect(await turn.work({ action: 'open', title: 'refunds' })).toBe('Work items are opened only in a turn the boss started. Tell them what you would open.')
    expect(await turn.work({ action: 'list' })).toBe('W-1 checkout — 3/3 reported, 8/80 messages')
    expect(await turn.work({ action: 'close', work: 'W-1' })).toBe('W-1 closed')
  })

  await sim.boss(async manager => {
    expect(sim.office.guardCtx(HOME).mailTurn).toBe(false)
    expect(await manager.work({ action: 'open', title: 'checkout' })).toBe(`W-1 opened. Write PLAN.md and contracts/<provider>.md in ${OFFICE}/work/W-1, then send kind=order to each member (attach the contract files; name counterparties in with).`)
    await sim.sys.write(`${OFFICE}/work/W-1/contracts/payments.md`, 'POST /charges { amount, currency }\n')
    expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build POST /orders.', attach: ['work/W-1/contracts/payments.md'], with: ['payments'] })).toStartWith('sent #m1 to orders')
    expect(await manager.send({ kind: 'order', to: 'payments', work: 'W-1', text: 'Build POST /charges.' })).toStartWith('sent #m2 to payments')
    expect(await manager.send({ kind: 'order', to: 'inventory', work: 'W-1', text: 'Reserve stock on order.created.' })).toStartWith('sent #m3 to inventory')
    await sim.rest()
    // PROTOCOL 5 step 4: a plan's orders leave together, after the manager has finished its turn.
    expect(sim.host().outgoing.manager?.map(env => env.id)).toEqual(['m1', 'm2', 'm3'])
    expect(sim.sys.spawned).toEqual([])
  })

  return sim
}

describe('a feature across three services (PROTOCOL 5 Ingest, PROTOCOL 6 Scheduler)', () => {
  test('the orders leave together, an ask is routed when its sender’s run has ended, and the manager gets the three done reports as one prompt', async () => {
    const sim = await checkout()

    // PROTOCOL 6 Member runs: never more than maxParallel children at one time, and everybody ran.
    expect(sim.peak).toBe(2)
    expect(sim.runs.slice(0, 2).map(run => run.seat).sort()).toEqual(['orders', 'payments'])
    expect(sim.woke('orders')).toEqual(['m1', 'pa2'])
    expect(sim.woke('payments')).toEqual(['m2', 'or1'])
    expect(sim.woke('inventory')).toEqual(['m3'])
    // The ask reached payments in a run that started after the run of orders that sent it had ended.
    expect(sim.trace.indexOf('run payments or1')).toBeGreaterThan(sim.trace.indexOf('end orders'))
    // PROTOCOL 6 Manager delivery: held until all three had reported, then one prompt with the three of them.
    expect(sim.handed.map(one => [...one.ids].sort())).toEqual([['in1', 'or2', 'pa1']])
    expect(sim.handed[0]?.frame).toStartWith('[crew] 3 messages\n\n#')
    for (const said of ['POST /charges takes an idempotency key.', 'Stock is reserved on order.created.', 'POST /orders charges through payments.']) expect(sim.handed[0]?.frame).toContain(`\n  ${said}`)
    // PROTOCOL 5 step 3: the order and the report are written once to the work folder.
    expect(sim.sys.files.get(sim.paths.order('W-1', 'orders', 'm1'))).toBe('Build POST /orders.')
    expect(sim.sys.files.get(sim.paths.report('W-1', 'orders', 'or2'))).toBe('POST /orders charges through payments.')
    // The manager closed the work item in the turn the reports started.
    expect(sim.office.view().works).toMatchObject([{ id: 'W-1', open: false, orders: 3, reported: 3, blocked: 0, messages: 8 }])
    expect(sim.open()).toEqual([])
    expect(sim.host().pending).toMatchObject({ orders: [], payments: [], inventory: [], manager: [] })
  })

  test('PROTOCOL 5 step 4: what a run sends to one seat arrives as one batch in the order it was sent, also what the office took in only when the run had ended', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('orders', async run => {
      if (has(run, 'reply')) return void expect(await run.send({ kind: 'report', status: 'done', text: 'Built.' })).toStartWith('sent #or4 to manager')

      expect(await run.send({ kind: 'tell', to: 'payments', text: 'First: the endpoint is POST /orders.' })).toStartWith('sent #or1 to payments')
      expect(await run.send({ kind: 'tell', to: 'payments', text: 'Second: it wants an idempotency key.' })).toStartWith('sent #or2 to payments')
      // The office has taken these two in. The ask is the run's last word: the office reads it when the run is over.
      await run.seen()
      expect(await run.send({ kind: 'ask', to: 'payments', text: 'Third: can you take that key?' }, 'late')).toStartWith('sent #or3 to payments')

      return undefined
    })
    sim.script('payments', diligent)
    await feature(sim, ['orders'])

    // PROTOCOL 6 Member runs: two tells alone woke nobody; they came along with the ask, in the order they were written.
    expect(sim.woke('payments')).toEqual(['or1 or2 or3'])
    expect(sim.woke('orders')).toEqual(['m1', 'pa1'])
    expect(sim.open()).toEqual([])
  })

  test('PROTOCOL 5 step 4: mail from a member session the boss opened by hand is routed at once, and the answer waits until that session is closed', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })
    const session = sim.member('orders').sessionId
    // The boss opens the session of orders in its repo: the same member side of the mod, not started by the office.
    const byHand = createMember({ sys: sim.sys, office: OFFICE, seat: 'orders', cwd: '/code/orders', pluginRoot: PLUGIN_ROOT, sessionId: session, hosted: false })

    sim.script('orders', () => ({ text: 'Good to know.' }))
    sim.script('payments', diligent)
    sim.elsewhere.add(session)
    expect(await byHand.start()).toBe(true)
    expect(await byHand.send({ kind: 'ask', to: 'payments', text: 'Which currency does a charge take?' })).toStartWith('sent #or1 to payments')
    await sim.tick(5 * SECOND)

    // No run of orders is in progress, so its mail did not wait for one to end.
    expect(sim.woke('payments')).toEqual(['or1'])
    // PROTOCOL 6 Member runs: the reply is for a seat whose session is open in a terminal: it waits.
    expect(sim.pending('orders')).toEqual(['pa1'])
    expect(sim.woke('orders')).toEqual([])
    sim.elsewhere.clear()
    await sim.tick(5 * SECOND)
    expect(sim.woke('orders')).toEqual(['pa1'])
    expect(sim.open()).toEqual([])
  })
})

describe('the price of a feature (PROTOCOL 11 Cost rules)', () => {
  test('three orders with one question between two members cost five member runs and one manager turn; a change that adds a wake fails here', async () => {
    const sim = await checkout()

    // One run per order, one for the ask and one for its reply. Nothing else woke anybody.
    expect(sim.runs.map(run => `${run.seat} ${run.batch.join(' ')}`).sort()).toEqual(['inventory m3', 'orders m1', 'orders pa2', 'payments m2', 'payments or1'])
    expect(sim.sys.spawned).toHaveLength(5)
    expect(sim.handed).toHaveLength(1)
    expect(sim.compactions).toEqual([])
    // The office wrote nothing of its own: no nudge, no notice, no answer in anybody's name.
    expect(await wrote(sim)).toEqual([])
    // PROTOCOL 4 Totals: three orders, an ask, its reply, three reports.
    expect(sim.host().ledger.scopes['W-1']).toMatchObject({ total: 8, asks: { 'orders|payments': 1 }, orders: { orders: 1, payments: 1, inventory: 1 }, paused: false })
    // PROTOCOL 10 Spend: each run's own cost (not the conversation's running total) is booked to its seat and its work.
    expect(sim.host().seats).toMatchObject({ orders: { runs: 2 }, payments: { runs: 2 }, inventory: { runs: 1 } })
    expect(['orders', 'payments', 'inventory'].map(name => cents(sim.host().seats[name]?.costUsd))).toEqual([2, 2, 1])
    expect(cents(sim.host().works['W-1']?.costUsd)).toBe(5)
  })

  test('PROTOCOL 10 Spend: a run’s cost is split evenly over the works in its batch; what its permission mode refused is shown to the boss', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      // Two orders in one batch: the work has to be named.
      expect(await run.send({ kind: 'report', status: 'done', text: 'Done.' })).toStartWith('NOT SENT: ')
      expect(await run.send({ kind: 'report', status: 'done', work: 'W-1', text: 'Checkout is in.' })).toStartWith('sent #or1 to manager')
      expect(await run.send({ kind: 'report', status: 'done', work: 'W-2', text: 'Refunds are in.' })).toStartWith('sent #or2 to manager')

      return { costUsd: 0.5, denied: ['git push origin crew/W-1'] }
    })
    await sim.boss(async manager => {
      expect(await manager.work({ action: 'open', title: 'checkout' })).toStartWith('W-1 opened.')
      expect(await manager.work({ action: 'open', title: 'refunds' })).toStartWith('W-2 opened.')
      expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build checkout.' })).toStartWith('sent #m1 to orders')
      expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-2', text: 'Build refunds.' })).toStartWith('sent #m2 to orders')
    })

    expect(sim.woke('orders')).toEqual(['m1 m2'])
    expect(cents(sim.host().seats.orders?.costUsd)).toBe(50)
    expect([cents(sim.host().works['W-1']?.costUsd), cents(sim.host().works['W-2']?.costUsd)]).toEqual([25, 25])
    expect(sim.shown.lines).toHaveLength(1)
    expect(sim.shown.lines[0]).toStartWith('orders: denied — ')
    expect(sim.shown.lines[0]).toContain('git push origin crew/W-1')
    expect(sim.handed.map(one => one.ids)).toEqual([['or1', 'or2']])
  })
})

describe('what the manager gets at once (PROTOCOL 6 Manager delivery)', () => {
  test('an escalate goes to the manager at once, while another order is still open; the reply wakes the member', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })
    const long = `Charges are in. ${'The ledger table has one row per attempt. '.repeat(20)}`.trim()

    sim.script('orders', async run => {
      if (has(run, 'order')) return void expect(await run.send({ kind: 'escalate', category: 'contract', text: 'The contract has no refund path. Add one, or leave refunds out?' })).toStartWith('sent #or1 to manager')

      expect(run.frame).toStartWith('[crew] 1 message\n\n#m3 reply from manager')
      expect(run.frame).toEndWith('\n  Leave refunds out of this work item.')
      expect(await run.send({ kind: 'report', status: 'done', text: 'POST /orders is in, without refunds.' })).toStartWith('sent #or2 to manager')

      return undefined
    })
    sim.script('payments', async run => {
      // payments is still at work on its own order when the escalation is handed over.
      await sim.until(() => sim.handed.length > 0, 'the escalation reaches the manager')
      expect(await run.send({ kind: 'report', status: 'done', text: long })).toStartWith('sent #pa1 to manager')
    })
    sim.onMail(async turn => {
      if (turn.mail.some(one => one.kind === 'escalate')) expect(await turn.send({ kind: 'reply', re: 'or1', text: 'Leave refunds out of this work item.' })).toStartWith('sent #m3 to orders')
    })
    await feature(sim, ['orders', 'payments'])

    const [first, ...rest] = sim.handed

    expect(first?.ids).toEqual(['or1'])
    expect(first?.frame).toStartWith('[crew] 1 message\n\n#or1 escalate from orders · W-1')
    expect(first?.frame).toEndWith('\n  The contract has no refund path. Add one, or leave refunds out?')
    // Both orders were open and unreported then: an escalation does not wait for the work to come in.
    expect(first?.open.filter(item => item.kind === 'order').map(item => `${item.id} ${item.state ?? 'no report'}`)).toEqual(['m1 no report', 'm2 no report'])
    expect(sim.woke('orders')).toEqual(['m1', 'm3'])
    // The two done reports came later, each handed over once.
    expect(rest.flatMap(one => one.ids).sort()).toEqual(['or2', 'pa1'])
    // PROTOCOL 7: of a done report the manager reads the first 600 chars and where the whole of it is.
    expect(long.length).toBeGreaterThan(700)
    expect(rest.map(one => one.frame).join('\n\n')).toContain(`\n  ${long.slice(0, 600).trimEnd()}`)
    expect(rest.map(one => one.frame).join('\n\n')).not.toContain(long.slice(0, 640))
    expect(rest.map(one => one.frame).join('\n\n')).toContain('work/W-1/reports/payments-pa1.md')
    expect(sim.sys.files.get(sim.paths.report('W-1', 'payments', 'pa1'))).toBe(long)
    expect(sim.open()).toEqual([])
  })

  test('an escalate the manager bounces: the member is woken with where to take it, and takes it there', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('orders', async run => {
      if (has(run, 'order')) expect(await run.send({ kind: 'escalate', category: 'contract', text: 'Should a charge carry its currency?' })).toStartWith('sent #or1 to manager')
      if (has(run, 'bounce')) expect(await run.send({ kind: 'ask', to: 'payments', text: 'Should a charge carry its currency?' })).toStartWith('sent #or2 to payments')
      if (has(run, 'reply')) expect(await run.send({ kind: 'report', status: 'done', text: 'It does.' })).toStartWith('sent #or3 to manager')
    })
    sim.script('payments', diligent)
    sim.onMail(async turn => {
      if (turn.mail.some(one => one.kind === 'escalate')) expect(await turn.send({ kind: 'bounce', re: 'or1', colleague: 'payments' })).toStartWith('sent #m2 to orders')
    })
    await feature(sim, ['orders'])

    expect(frameOf(sim, 'orders', 2)).toStartWith('[crew] 1 message\n\n#m2 bounce from manager')
    expect(frameOf(sim, 'orders', 2)).toContain('payments')
    expect(sim.woke('orders')).toEqual(['m1', 'm2', 'pa1'])
    expect(sim.woke('payments')).toEqual(['or2'])
    expect(sim.handed.map(one => one.ids)).toEqual([['or1'], ['or3']])
    expect(sim.open()).toEqual([])
  })

  test('a blocked report goes to the manager at once and whole; a later message in that work lets the member report again', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })
    const why = `No sandbox key for the card processor.\n${'I asked for it twice and got no answer. '.repeat(20)}`.trim()

    sim.script('orders', async run => {
      if (has(run, 'order')) return void expect(await run.send({ kind: 'report', status: 'blocked', text: why })).toStartWith('sent #or1 to manager')

      expect(run.frame).toStartWith('[crew] 1 message\n\n#m3 tell from manager')
      expect(run.frame).toEndWith('\n  The key is in the vault now: go on.')
      expect(await run.send({ kind: 'report', status: 'done', text: 'Charges go through the sandbox.' })).toStartWith('sent #or2 to manager')

      return undefined
    })
    sim.script('payments', async run => {
      await sim.until(() => sim.handed.length > 0, 'the blocked report reaches the manager')
      await diligent(run)
    })
    sim.onMail(async turn => {
      if (!turn.mail.some(one => one.id === 'or1')) return

      expect(sim.row('orders')).toMatchObject({ phase: 'needs you' })
      expect(await turn.send({ kind: 'tell', to: 'orders', work: 'W-1', text: 'The key is in the vault now: go on.' })).toStartWith('sent #m3 to orders')
    })
    await feature(sim, ['orders', 'payments'])

    expect(why.length).toBeGreaterThan(700)
    expect(sim.handed[0]?.ids).toEqual(['or1'])
    expect(sim.handed[0]?.frame).toStartWith('[crew] 1 message\n\n#or1 report from orders · W-1')
    expect(sim.handed[0]?.frame).toEndWith(`\n${indented(why)}`)
    expect(sim.handed[0]?.open.map(item => `${item.id} ${item.state ?? 'no report'}`)).toEqual(['m1 blocked', 'm2 no report'])
    // PROTOCOL 3 Reports: the order stayed open, and the tell in its work cleared the state: the member reported again.
    expect(sim.woke('orders')).toEqual(['m1', 'm3'])
    expect(sim.handed.flatMap(one => one.ids).sort()).toEqual(['or1', 'or2', 'pa1'])
    expect(sim.open()).toEqual([])
  })

  test('PROTOCOL 4 rule 7: the triage refuses an implementation question; forced past it, the escalation is not urgent and waits out the hold', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.knobs.triage = () => 'implementation detail'
    sim.script('orders', async run => {
      if (!has(run, 'order')) return

      expect(await run.send({ kind: 'escalate', category: 'contract', text: 'Which JSON field holds the currency?' })).toBe(
        'NOT SENT: this reads as an implementation question; ask the colleague who owns it. If it needs a decision from whoever gave you the work, send it again with force=true and one sentence why.',
      )
      expect(await run.send({ kind: 'escalate', category: 'contract', force: true, text: 'Which JSON field holds the currency? Two contracts disagree, so it is yours to decide.' })).toStartWith('sent #or1 to manager')
    })
    await feature(sim, ['orders'])

    // Its own order is still open, so more is expected in that work: the escalation is held like a report.
    expect(sim.handed).toEqual([])
    expect(sim.pending('manager')).toEqual(['or1'])
    await sim.tick(10 * MINUTE - 30 * SECOND)
    expect(sim.handed).toEqual([])
    // … for managerHoldMs at most.
    await sim.tick(30 * SECOND)
    expect(sim.handed.map(one => one.ids)).toEqual([['or1']])
    expect(sim.handed[0]?.frame).toStartWith('[crew] 1 message\n\n#or1 escalate (forced past triage) from orders · W-1')
    // PROTOCOL 6: an item addressed to the manager is never nudged and never answered for it.
    await sim.pass(2 * MINUTE)
    expect(await wrote(sim)).toEqual([])
    expect(sim.open()).toEqual(['m1', 'or1'])
    expect(sim.runs).toHaveLength(1)
  })

  test('a hand-over the engine refuses leaves the mail pending; it goes again on a later look', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', diligent)
    sim.knobs.refuseMail = 'prompt dropped: the session is compacting'
    await feature(sim, ['orders'])
    expect(sim.handed).toEqual([])
    expect(sim.pending('manager')).toEqual(['or1'])
    expect(sim.sys.logs.some(text => text.includes('manager delivery failed'))).toBe(true)

    // Not on every look: the manager's whole queue is behind one prompt, so a refused one is tried again after a
    // wait that grows (as a failed run is), and the next look alone does not try.
    sim.knobs.refuseMail = undefined
    await sim.tick(5 * SECOND)
    expect(sim.handed).toEqual([])
    await sim.tick(30 * SECOND)
    expect(sim.handed.map(one => one.ids)).toEqual([['or1']])
    expect(sim.pending('manager')).toEqual([])
  })
})

describe('loop breakers (PROTOCOL 4)', () => {
  test('rule 3 and rule 5: a reply is never answered, and the 7th ask between two seats in one work is refused at the tool', async () => {
    const sim = await simOf({ members: ['orders', 'payments'], policy: { maxParallel: 1 } })
    const refused: string[] = []
    // Two members that would never stop: each answers what it was asked, then asks two more questions.
    const chatty = (peer: string) => async (run: MemberRun): Promise<void> => {
      for (const one of run.mail) {
        if (one.kind === 'ask') expect(await run.send({ kind: 'reply', re: one.id, text: `Answer to ${one.id}.` })).toStartWith('sent #')

        // Nothing invites an answer to a reply, and none gets through.
        if (one.kind === 'reply' && run.seat === 'orders' && run.nth === 2) {
          const thanks = await run.send({ kind: 'reply', re: one.id, text: 'Thanks!' })

          expect(thanks).toStartWith('NOT SENT: ')
          expect(thanks).toContain('nothing open with that id — a tell or a reply is never answered')
        }
      }

      const asked = [await run.send({ kind: 'ask', to: peer, text: `Question ${run.nth}.1 of ${run.seat}?` }), await run.send({ kind: 'ask', to: peer, text: `Question ${run.nth}.2 of ${run.seat}?` })]
      const no = asked.filter(answer => answer.startsWith('NOT SENT: '))

      refused.push(...no.map(answer => `${run.seat}: ${answer}`))

      // The refusal says what to do instead, and a member does it.
      if (no.length > 0) expect(await run.send({ kind: 'report', status: 'done', text: 'Decided with what I had.' })).toStartWith('sent #')
    }

    sim.script('orders', chatty('payments'))
    sim.script('payments', chatty('orders'))
    await feature(sim, ['orders', 'payments'])

    // Six asks went through, three each way. The seventh and all after it were refused, with what to do instead.
    expect(sim.host().ledger.scopes['W-1']?.asks).toEqual({ 'orders|payments': 6 })
    expect(refused.map(line => line.split(':')[0])).toEqual(['payments', 'payments', 'orders', 'orders'])
    for (const line of refused) expect(line).toContain('decide with what you have and state the assumption in your report, or escalate')
    // PROTOCOL 5 step 4: all a run sends to one seat arrives as one batch.
    expect(sim.woke('orders')).toEqual(['m1', 'pa1 pa2 pa3 pa4', 'pa5 pa6'])
    expect(sim.woke('payments')).toEqual(['m2 or1 or2', 'or3 or4 or5 or6'])
    expect(sim.open()).toEqual([])
    expect(sim.handed.map(one => one.ids)).toEqual([['pa7', 'or7']])
  })

  test('PROTOCOL 4 Totals: at its message budget the work pauses, the boss is told once, and /crew budget lets mail flow again', async () => {
    const sim = await simOf({ members: ['orders', 'payments'], policy: { workMessageBudget: 4 } })
    const answers: string[] = []
    // `sent #or1`, or `NOT SENT` for a refusal.
    const short = (answer: string): string => answer.split(/ to |: /)[0] ?? ''

    sim.script('orders', async run => {
      if (run.nth === 1) answers.push(await run.send({ kind: 'ask', to: 'payments', text: 'Which currency?' }))
      if (run.nth === 2) answers.push(await run.send({ kind: 'ask', to: 'payments', text: 'Which rounding?' }))

      if (run.nth === 3) {
        answers.push(await run.send({ kind: 'ask', to: 'payments', text: 'And refunds?' }))
        answers.push(await run.send({ kind: 'report', status: 'partial', text: 'Charges work. Refunds are open: I could not ask.' }))
      }

      if (run.nth === 4) answers.push(await run.send({ kind: 'ask', to: 'payments', text: 'And refunds?' }))
      if (run.nth === 5) answers.push(await run.send({ kind: 'report', status: 'done', text: 'Refunds too.' }))
    })
    sim.script('payments', diligent)
    sim.onMail(async turn => {
      if (turn.mail.some(one => one.id === 'or3')) answers.push(await turn.send({ kind: 'tell', to: 'orders', work: 'W-1', text: 'Go on without refunds.' }))
    })
    await feature(sim, ['orders'])

    // m1, or1, pa1, or2: the fourth envelope used the budget up. From then on only a reply and a report went out
    // (rule 4): the ask of orders and the tell of the manager were refused.
    expect(answers.map(short)).toEqual(['sent #or1', 'sent #or2', 'NOT SENT', 'sent #or3', 'NOT SENT'])
    for (const answer of answers.filter(one => one.startsWith('NOT SENT: '))) expect(answer).toContain('paused')
    expect(sim.woke('payments')).toEqual(['or1', 'or2'])
    expect(sim.host().ledger.scopes['W-1']).toMatchObject({ total: 6, paused: true })
    expect(sim.office.view().works).toMatchObject([{ id: 'W-1', messages: 6, budget: 4, paused: true }])
    expect(sim.row('orders')).toMatchObject({ phase: 'needs you' })
    // Told once, though two more envelopes were taken in while the work was paused.
    expect(sim.shown.toasts).toEqual(['W-1: message budget used up (4) — /crew budget W-1 +20'])
    expect(sim.shown.notified).toEqual(['W-1: message budget used up (4) — /crew budget W-1 +20'])

    expect(await sim.office.budget('W-1', 20)).toBe('W-1: budget 24')
    await sim.boss(async manager => {
      expect(await manager.send({ kind: 'tell', to: 'orders', work: 'W-1', text: 'The budget is raised: ask what you need.' })).toStartWith('sent #m2 to orders')
    })

    expect(answers.slice(5).map(short)).toEqual(['sent #or4', 'sent #or5'])
    expect(sim.woke('orders')).toEqual(['m1', 'pa1', 'pa2', 'm2', 'pa3'])
    expect(sim.office.view().works).toMatchObject([{ id: 'W-1', messages: 10, budget: 24, paused: false }])
    expect(sim.shown.toasts).toHaveLength(1)
    expect(sim.open()).toEqual([])
    expect(await sim.office.budget('W-1', 0)).toBe('usage: /crew budget <work|today> +<n>')
  })
})

describe('obligations (PROTOCOL 6 Obligations)', () => {
  test('1. Unanswered: a member that ends its run without answering a delivered ask gets one nudge; after the nudged run the office answers in its name', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('orders', async run => {
      if (has(run, 'order')) return void expect(await run.send({ kind: 'ask', to: 'payments', text: 'Which currency?' })).toStartWith('sent #or1 to payments')

      // PROTOCOL 7: an envelope the office wrote in a seat's name says so.
      expect(run.frame).toStartWith('[crew] 1 message\n\n#o2 reply from payments (written by the office)')
      expect(run.frame).toEndWith(`\n  no answer from payments; ${DECIDE}`)
      expect(await run.send({ kind: 'report', status: 'done', text: 'Assumed EUR.' })).toStartWith('sent #or2 to manager')

      return undefined
    })
    // payments reads its mail and never answers.
    sim.script('payments', () => ({ text: 'Noted.' }))
    await feature(sim, ['orders'])

    expect(sim.woke('payments')).toEqual(['or1', 'o1'])
    // The nudge names what is unanswered.
    expect(frameOf(sim, 'payments', 2)).toStartWith('[crew] 1 message\n\n#o1 nudge from office')
    expect(frameOf(sim, 'payments', 2)).toContain('#or1 from orders')
    expect(await wrote(sim)).toEqual(['nudge office→payments', 'reply payments→orders (auto)'])
    // orders waited on its question all along: nobody asked it for a report meanwhile.
    expect(sim.woke('orders')).toEqual(['m1', 'o2'])
    expect(sim.open()).toEqual([])
    expect(sim.handed.map(one => one.ids)).toEqual([['or2']])
  })

  test('2. Unreported: a member that ends its run without a report gets one nudge, then the office reports blocked in its name, at once', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', () => ({ text: 'I had a look around.' }))
    await feature(sim, ['orders'])

    expect(sim.woke('orders')).toEqual(['m1', 'o1'])
    expect(frameOf(sim, 'orders', 2)).toBe('[crew] 1 message\n\n#o1 nudge from office · W-1\n  report on W-1: done, blocked or partial')
    expect(await wrote(sim)).toEqual(['nudge office→orders', 'report orders→manager (auto)'])
    expect(sim.handed.map(one => one.ids)).toEqual([['o2']])
    expect(sim.handed[0]?.frame).toStartWith('[crew] 1 message\n\n#o2 report from orders (written by the office)')
    expect(sim.handed[0]?.frame).toEndWith('\n  stopped without reporting')
    expect(sim.host().ledger.open.map(item => `${item.id} ${item.state ?? 'no report'}`)).toEqual(['m1 blocked'])
    // That is the end of it: the order has a state, and nobody is woken again.
    await sim.pass(2 * MINUTE)
    expect(sim.runs).toHaveLength(2)
    expect(await wrote(sim)).toHaveLength(2)
  })

  test('1. Unanswered, the exemption: a member that asked a colleague after it read the ask is waiting, and is not nudged while that colleague has not answered', async () => {
    const sim = await simOf({ members: ['orders', 'payments', 'inventory'] })

    sim.script('orders', async run => {
      if (has(run, 'order')) return void expect(await run.send({ kind: 'ask', to: 'payments', text: 'Which currency?' })).toStartWith('sent #or1 to payments')

      expect(await run.send({ kind: 'report', status: 'done', text: 'EUR it is.' })).toStartWith('sent #or2 to manager')

      return undefined
    })
    sim.script('payments', async run => {
      // It cannot answer orders before it knows what the warehouses do.
      if (has(run, 'ask')) expect(await run.send({ kind: 'ask', to: 'inventory', text: 'Which currency do the warehouses price in?' })).toStartWith('sent #pa1 to inventory')
      if (has(run, 'reply')) expect(await run.send({ kind: 'reply', re: 'or1', text: 'EUR, as the warehouses do.' })).toStartWith('sent #pa2 to orders')
    })
    sim.script('inventory', diligent)
    // inventory is not there to answer for a while.
    expect(await sim.office.pause('inventory', true)).toBe('inventory: paused')
    await feature(sim, ['orders'])
    await sim.pass(2 * MINUTE)

    expect(await wrote(sim)).toEqual([])
    expect(sim.woke('payments')).toEqual(['or1'])
    expect(sim.open()).toEqual(['m1', 'or1', 'pa1'])
    expect(sim.row('payments')).toMatchObject({ phase: 'waiting' })
    expect(sim.row('orders')).toMatchObject({ phase: 'waiting' })

    // inventory answers: the chain unwinds by itself.
    expect(await sim.office.pause('inventory', false)).toBe('inventory: resumed')
    await sim.settle()
    expect(sim.woke('inventory')).toEqual(['pa1'])
    expect(sim.woke('payments')).toEqual(['or1', 'in1'])
    expect(sim.woke('orders')).toEqual(['m1', 'pa2'])
    expect(await wrote(sim)).toEqual([])
    expect(sim.open()).toEqual([])
  })

  test('1. Unanswered: two seats that ask each other are not both waiting; the one that asked first is nudged and the chain ends', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('orders', async run => {
      if (run.nth === 1) expect(await run.send({ kind: 'ask', to: 'payments', text: 'Which currency?' })).toStartWith('sent #or1 to payments')
      // nth 2: it reads the counter-question, wants its own answer first and says nothing.
      if (has(run, 'nudge')) expect(await run.send({ kind: 'reply', re: 'pa1', text: 'The shop prices in EUR.' })).toStartWith('sent #or2 to payments')
      if (run.nth === 4) expect(await run.send({ kind: 'report', status: 'done', text: 'Charges in EUR.' })).toStartWith('sent #or3 to manager')
    })
    sim.script('payments', async run => {
      // A question instead of an answer.
      if (run.nth === 1) expect(await run.send({ kind: 'ask', to: 'orders', text: 'Which currency does the shop price in?' })).toStartWith('sent #pa1 to orders')
      if (run.nth === 2) expect(await run.send({ kind: 'reply', re: 'or1', text: 'Then a charge takes EUR.' })).toStartWith('sent #pa2 to orders')
    })
    await feature(sim, ['orders'])

    // payments asked after it had read the ask of orders: it waits. orders asked before it read the one of payments: it owes.
    expect(await wrote(sim)).toEqual(['nudge office→orders'])
    expect(frameOf(sim, 'orders', 3)).toContain('#pa1 from payments')
    expect(sim.woke('orders')).toEqual(['m1', 'pa1', 'o1', 'pa2'])
    expect(sim.woke('payments')).toEqual(['or1', 'or2'])
    expect(sim.open()).toEqual([])
    expect(sim.handed.map(one => one.ids)).toEqual([['or3']])
  })
})

describe('failed runs (PROTOCOL 6 Failures)', () => {
  const OVERLOADED = 'API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'

  test('a failed run is retried after retryMs, then 5 min, then 30 min; its batch goes again, marked; the boss is told at the third failure', async () => {
    const sim = await simOf({ members: ['orders'] })
    // How long the seat still has to wait, as the office has it.
    const wait = (): number => (sim.office.input().runtime.retryAt.orders ?? 0) - sim.sys.clock.now

    sim.script('orders', async run => {
      if (run.nth <= 3) return { fail: { stderr: `${OVERLOADED}\n` } }

      expect(await run.send({ kind: 'report', status: 'done', text: 'Built.' })).toStartWith('sent #or1 to manager')

      return undefined
    })
    await feature(sim, ['orders'])

    // The first failure: nothing was delivered, and the seat waits out retryMs.
    expect(sim.host().seats.orders).toMatchObject({ runs: 0, attempts: 1, lastError: OVERLOADED })
    expect(sim.pending('orders')).toEqual(['m1'])
    expect(sim.host().inflight).toEqual({})
    expect(wait()).toBe(30 * SECOND)
    expect(sim.row('orders')).toMatchObject({ phase: 'retrying' })
    await sim.tick(30 * SECOND - 1)
    expect(sim.runs).toHaveLength(1)
    await sim.tick(1)
    expect(sim.runs).toHaveLength(2)
    expect(sim.runs[1]?.frame).toBe(`[crew] 1 message ${AGAIN}\n\n#m1 order from manager · W-1\n  Build the orders part of checkout.\n\n${KEEP}`)

    // The second: five minutes.
    expect(wait()).toBe(5 * MINUTE)
    expect(sim.shown.toasts).toEqual([])
    await sim.tick(5 * MINUTE - 1)
    expect(sim.runs).toHaveLength(2)
    await sim.tick(1)
    expect(sim.runs).toHaveLength(3)

    // The third: thirty minutes, and the boss is told, once.
    expect(wait()).toBe(30 * MINUTE)
    expect(sim.host().seats.orders).toMatchObject({ runs: 0, attempts: 3 })
    expect(sim.shown.toasts).toEqual([`orders failed 3 times: ${OVERLOADED}`])
    await sim.tick(30 * MINUTE)

    // The fourth run goes through: the books are clean again.
    expect(sim.runs.map(run => run.frame.split('\n')[0])).toEqual(['[crew] 1 message', `[crew] 1 message ${AGAIN}`, `[crew] 1 message ${AGAIN}`, `[crew] 1 message ${AGAIN}`])
    expect(starts(sim, 'orders')).toEqual(['--resume', '--resume', '--resume', '--resume'])
    expect(sim.host().seats.orders).toMatchObject({ runs: 1, attempts: 0 })
    expect(sim.host().seats.orders?.lastError).toBeUndefined()
    expect(sim.host().told).toEqual([])
    expect(sim.office.input().runtime.retryAt).toEqual({})
    expect(sim.shown.toasts).toHaveLength(1)
    expect(sim.handed.map(one => one.ids)).toEqual([['or1']])
    expect(sim.open()).toEqual([])
  })

  test('a failed run goes again minus what was closed meanwhile', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('orders', async run => {
      if (run.nth === 1) return { fail: { stderr: `${OVERLOADED}\n` } }

      await diligent(run)

      return undefined
    })
    sim.script('payments', async run => {
      if (has(run, 'notice')) expect(await run.send({ kind: 'ask', to: 'orders', text: 'Which currency?' })).toStartWith('sent #pa1 to orders')
    })
    // An ask and an order have come in for orders by the time it runs, and that run fails.
    expect(await sim.office.pause('orders', true)).toBe('orders: paused')
    await wake(sim, 'payments', 'Ask orders about the currency.')
    // The ask is in before the boss goes on (a command of his is not kept waiting behind the team's own mail).
    await sim.settle()
    await feature(sim, ['orders'])
    expect(await sim.office.pause('orders', false)).toBe('orders: resumed')
    await sim.settle()
    expect(sim.woke('orders')).toEqual(['pa1 m1'])
    expect(sim.host().seats.orders).toMatchObject({ attempts: 1 })

    // While it waits out the retry, the manager replaces the order.
    await sim.boss(async manager => {
      expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the orders part of checkout, with idempotency keys.' })).toStartWith('sent #m2 to orders')
    })
    expect(sim.runs.filter(run => run.seat === 'orders')).toHaveLength(1)
    await sim.tick(30 * SECOND)

    expect(sim.woke('orders')).toEqual(['pa1 m1', 'pa1 m2'])
    expect(frameOf(sim, 'orders', 2)).toBe(
      `[crew] 2 messages ${AGAIN}\n\n#pa1 ask from payments — answer with send kind=reply re=pa1\n  Which currency?\n\n#m2 order from manager · W-1\n  Build the orders part of checkout, with idempotency keys.\n\n${KEEP}`,
    )
    expect(sim.open()).toEqual([])
  })

  test('PROTOCOL 6 Undeliverable: an order that has waited askPatienceMs on a seat that keeps failing is the manager’s and the boss’s to know', SLOW, async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', () => ({ fail: { stderr: `${OVERLOADED}\n` } }))
    await feature(sim, ['orders'])
    // 30 s, 5 min: the third failure starts the long wait.
    await sim.pass(6 * MINUTE)
    expect(sim.runs).toHaveLength(3)
    expect(sim.handed).toEqual([])
    await sim.pass(15 * MINUTE)

    expect(sim.runs).toHaveLength(3)
    expect(sim.handed.map(one => one.ids)).toEqual([['o1']])
    expect(sim.handed[0]?.frame).toContain('orders is in error')
    expect(sim.handed[0]?.frame).toContain('#m1')
    expect(sim.shown.toasts).toHaveLength(2)
    expect(sim.shown.toasts[1]).toContain('orders is in error')
    // Told once: the order goes on waiting, and the seat goes on trying.
    await sim.pass(5 * MINUTE)
    expect(await wrote(sim)).toEqual(['notice office→manager (urgent)'])
    expect(sim.shown.toasts).toHaveLength(2)
    expect(sim.pending('orders')).toEqual(['m1'])
  })

  test('“No conversation found”: the conversation is started again at once, headed by the member’s open orders', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('orders', async run => {
      if (run.nth === 1) return void expect(await run.send({ kind: 'report', status: 'partial', text: 'The endpoint is in; the webhook is not.' })).toStartWith('sent #or1 to manager')

      // The new conversation answers the ask and finishes the order it was reminded of.
      expect(await run.send({ kind: 'reply', re: 'pa1', text: 'EUR.' })).toStartWith('sent #or2 to payments')
      expect(await run.send({ kind: 'report', status: 'done', text: 'The webhook is in too.' })).toStartWith('sent #or3 to manager')

      return undefined
    })
    sim.script('payments', async run => {
      if (has(run, 'notice')) expect(await run.send({ kind: 'ask', to: 'orders', text: 'Which currency do you price in?' })).toStartWith('sent #pa1 to orders')
    })
    await sim.boss(async manager => {
      expect(await manager.work({ action: 'open', title: 'checkout' })).toStartWith('W-1 opened.')
      await sim.sys.write(`${OFFICE}/work/W-1/contracts/orders.md`, 'POST /orders returns 201 with the order id.\n')
      expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the checkout endpoint.', attach: ['work/W-1/contracts/orders.md'], with: ['payments'] })).toStartWith('sent #m1 to orders')
    })
    expect(sim.host().ledger.open.map(item => `${item.id} ${item.state ?? 'no report'}`)).toEqual(['m1 partial'])

    // The transcript is lost; a colleague's ask wakes the member.
    sim.forget('orders')
    await wake(sim, 'payments', 'Ask orders which currency they price in.')
    await sim.settle()

    const again = frameOf(sim, 'orders', 2)

    expect(starts(sim, 'orders')).toEqual(['--resume', '--resume', '--session-id'])
    expect(sim.trace).toContain('refused orders: no conversation')
    // G10: what the lost conversation left stands before the head and its open orders.
    expect(again).toStartWith('[crew] left by your last conversation (2026-11-10)\n  task     W-1 Build the checkout endpoint.\n  last     The endpoint is in; the webhook is not.\n  changed  0 files · main · fef4adb\n\n[crew] your earlier conversation is gone; re-read .crew/SERVICE.md')
    expect(again).toContain('\n\n#m1 order from manager · W-1\n  Build the checkout endpoint.\n--- file work/W-1/contracts/orders.md\n  POST /orders returns 201 with the order id.\n--- card payments\n  payments — (no card yet)\n\n')
    expect(again).toContain('\n\n[crew] 1 message\n\n#pa1 ask from payments — answer with send kind=reply re=pa1\n  Which currency do you price in?\n\n')
    expect(again).toEndWith('  orders — (no card yet)\n  payments — (no card yet)\n  manager — plans and coordinates')
    // Not a failure of the seat: no attempt counted, no wait, nobody told.
    expect(sim.host().seats.orders).toMatchObject({ runs: 2, attempts: 0, fresh: false })
    expect(sim.shown.toasts.filter(text => text.includes('failed'))).toEqual([])
    expect(sim.open()).toEqual([])
  })

  test('“already in use”: a first run that was cut off left a conversation behind; the next start resumes it', async () => {
    const sim = await simOf()

    sim.script('orders', async run => {
      // The boss stops the new hire in the middle of its first run.
      if (run.nth === 1) return void (await run.stopped)

      await onboards('Takes orders')(run)

      return undefined
    })
    expect(await sim.office.hire({ path: '/code/orders', cwd: HOME })).toBe('hired orders · sonnet·medium')
    await sim.settle()
    expect(await sim.office.halt('orders')).toBe('orders: stopped and paused')
    await sim.settle()
    expect(sim.member('orders')).toMatchObject({ started: false, paused: true })

    expect(await sim.office.run('orders')).toBe('orders: running')
    await sim.settle()
    expect(starts(sim, 'orders')).toEqual(['--session-id', '--session-id', '--resume'])
    expect(sim.trace).toEqual(['run orders o1', 'stopped orders', 'refused orders: already in use', 'run orders o1', 'end orders', 'manager o2'])
    expect(sim.member('orders')).toMatchObject({ started: true, paused: false })
    expect(sim.host().seats.orders).toMatchObject({ runs: 1, attempts: 0 })
    expect(sim.host().onboardPending).toEqual([])
  })

  test('a lost conversation whose new start was cut off is there by then: “already in use” resumes it, though the seat was still marked for a new start', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      // The first run of the new conversation is stopped by the boss.
      if (run.nth === 1) return void (await run.stopped)

      await diligent(run)

      return undefined
    })
    sim.forget('orders')
    await feature(sim, ['orders'])
    expect(starts(sim, 'orders')).toEqual(['--resume', '--session-id'])
    expect(frameOf(sim, 'orders', 1)).toStartWith('[crew] your earlier conversation is gone; re-read .crew/SERVICE.md')
    expect(await sim.office.halt('orders')).toBe('orders: stopped and paused')
    await sim.settle()

    expect(await sim.office.run('orders')).toBe('orders: running')
    await sim.settle()
    // The new start is refused (the conversation exists since the run that was stopped), and the office resumes it.
    expect(starts(sim, 'orders')).toEqual(['--resume', '--session-id', '--session-id', '--resume'])
    expect(sim.woke('orders')).toEqual(['m1', 'm1'])
    expect(sim.host().seats.orders).toMatchObject({ runs: 1, attempts: 0, fresh: false })
    expect(sim.open()).toEqual([])
  })

  test('the two moves that start a conversation the other way are taken at most three times in a row; the next such failure is an ordinary one', async () => {
    const sim = await simOf({ members: ['orders'] })

    // Its transcript is there and cannot be read: it can neither be resumed nor started.
    sim.knobs.unreadable.add('orders')
    sim.script('orders', diligent)
    await feature(sim, ['orders'])

    // Not found, in use, not found: three moves, each run again at once. The fourth failure waits like any other.
    expect(starts(sim, 'orders')).toEqual(['--resume', '--session-id', '--resume', '--session-id'])
    expect(sim.runs).toEqual([])
    expect(sim.host().seats.orders).toMatchObject({ runs: 0, attempts: 1 })
    expect((sim.office.input().runtime.retryAt.orders ?? 0) - sim.sys.clock.now).toBe(30 * SECOND)
    await sim.tick(30 * SECOND)
    expect(starts(sim, 'orders')).toHaveLength(5)
    expect(sim.host().seats.orders).toMatchObject({ runs: 0, attempts: 2 })

    // The transcript is repaired and the boss presses run: the count starts again, and the move works.
    sim.knobs.unreadable.clear()
    expect(await sim.office.run('orders')).toBe('orders: running')
    await sim.settle()
    expect(starts(sim, 'orders').slice(5)).toEqual(['--session-id', '--resume'])
    expect(sim.woke('orders')).toEqual(['m1'])
    expect(sim.host().seats.orders).toMatchObject({ runs: 1, attempts: 0 })
    expect(sim.open()).toEqual([])
  })

  test('a run without the mod is ended at once: the seat is held, the boss and the manager are told, and /crew run clears the hold', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.knobs.noMod.add('orders')
    sim.script('orders', diligent)
    sim.script('payments', diligent)
    await feature(sim, ['orders', 'payments'])

    // The child was ended at its init: no model ever read the order.
    expect(sim.trace).toContain('no mod orders')
    expect(sim.woke('orders')).toEqual([])
    expect(sim.row('orders')).toMatchObject({ phase: 'needs you', pending: 1 })
    expect(sim.host().seats.orders?.hold).toBe('no mod')
    expect(sim.shown.toasts).toEqual(['orders cannot run: no mod'])
    expect(sim.handed.map(one => one.frame).join('\n\n')).toContain('#o1 notice from office\n  orders cannot run: no mod. Waiting on it: #m1 order from manager.')
    expect(await wrote(sim)).toEqual(['notice office→manager (urgent)'])
    // A hold is the boss's to clear: nothing is tried again by itself.
    await sim.pass(2 * MINUTE)
    expect(starts(sim, 'orders')).toEqual(['--resume'])

    sim.knobs.noMod.delete('orders')
    expect(await sim.office.run('orders')).toBe('orders: running')
    await sim.settle()
    expect(sim.woke('orders')).toEqual(['m1'])
    expect(sim.row('orders')).toMatchObject({ phase: 'idle', pending: 0 })
    expect(sim.host().seats.orders?.hold).toBeUndefined()
    expect(sim.host().told).toEqual([])
    expect(sim.handed.flatMap(one => one.ids).sort()).toEqual(['o1', 'or1', 'pa1'])
    expect(await sim.office.run('orders')).toBe('orders: nothing waiting')
    expect(await sim.office.run('nobody')).toBe('no member nobody')
  })

  test('a child that cannot be started holds the seat the same way', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.knobs.cannotStart.set('orders', 'spawn /Users/b/.local/bin/claude ENOENT')
    sim.script('orders', diligent)
    await feature(sim, ['orders'])

    expect(sim.row('orders')).toMatchObject({ phase: 'needs you' })
    expect(sim.host().seats.orders?.hold).toBe('cannot start: spawn /Users/b/.local/bin/claude ENOENT')
    expect(sim.shown.toasts).toEqual(['orders cannot run: cannot start: spawn /Users/b/.local/bin/claude ENOENT'])
    expect(sim.handed.map(one => one.frame)).toEqual(['[crew] 1 message\n\n#o1 notice from office\n  orders cannot run: cannot start: spawn /Users/b/.local/bin/claude ENOENT. Waiting on it: #m1 order from manager.'])

    sim.knobs.cannotStart.clear()
    expect(await sim.office.run('orders')).toBe('orders: running')
    await sim.settle()
    expect(sim.woke('orders')).toEqual(['m1'])
    expect(sim.open()).toEqual([])
  })

  test('a run with no result after runTimeoutMs is stopped and is a failed run', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      if (run.nth === 1) return void (await run.stopped)

      await diligent(run)

      return undefined
    })
    await feature(sim, ['orders'])
    expect(sim.row('orders')).toMatchObject({ phase: 'working' })
    await sim.tick(44 * MINUTE)
    expect(sim.runs[0]?.ended).toBe('running')
    await sim.tick(MINUTE + SECOND)
    expect(sim.runs[0]?.ended).toBe('stopped')
    expect(sim.host().seats.orders).toMatchObject({ runs: 0, attempts: 1, lastError: 'timeout' })

    await sim.tick(30 * SECOND)
    expect(sim.runs[1]?.frame).toStartWith(`[crew] 1 message ${AGAIN}`)
    expect(sim.open()).toEqual([])
  })
})

describe('one writer per session (PROTOCOL 6 Member runs)', () => {
  test('a seat whose session is open in another terminal is not started: its mail waits, and the boss is told on the second sighting', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('orders', diligent)
    sim.script('payments', () => ({ text: 'All good here.' }))
    sim.elsewhere.add(sim.member('orders').sessionId)
    await feature(sim, ['orders'])

    expect(sim.sys.spawned).toEqual([])
    expect(sim.pending('orders')).toEqual(['m1'])
    expect(sim.row('orders')).toMatchObject({ phase: 'elsewhere', pending: 1 })
    // One sighting may be a process on its way out: the boss hears of the second.
    expect(sim.shown.toasts).toEqual([])
    await sim.tick(5 * SECOND)
    expect(sim.shown.toasts).toEqual(['orders is open in a terminal: 1 waiting'])
    await sim.pass(MINUTE)
    expect(sim.shown.toasts).toHaveLength(1)
    // The others are started as ever.
    await wake(sim, 'payments', 'How is it going?')
    await sim.settle()
    expect(sim.sys.spawned.map(req => req.env.CREW_SEAT)).toEqual(['payments'])

    // The boss closes that terminal.
    sim.elsewhere.clear()
    await sim.tick(5 * SECOND)
    expect(sim.woke('orders')).toEqual(['m1'])
    expect(frameOf(sim, 'orders', 1)).toStartWith('[crew] 1 message\n\n#m1 order')
    expect(sim.host().told).toEqual([])
    expect(sim.open()).toEqual([])
  })

  test('the session is looked for again right before the spawn: one that opened in between is not started, and nothing counts against the seat', async () => {
    const sim = await simOf({ members: ['orders'] })
    const session = sim.member('orders').sessionId

    sim.script('orders', diligent)
    // The office looks (nobody there), picks the seat, and the boss opens the member's session in that moment.
    sim.knobs.onAgents = asked => {
      if (asked === 2) sim.elsewhere.add(session)
    }
    await feature(sim, ['orders'])

    expect(sim.sys.spawned).toEqual([])
    expect(sim.pending('orders')).toEqual(['m1'])
    expect(sim.host().inflight).toEqual({})
    expect(sim.host().seats.orders).toMatchObject({ runs: 0, attempts: 0 })
    expect(sim.row('orders')).toMatchObject({ phase: 'elsewhere' })

    sim.elsewhere.clear()
    await sim.tick(5 * SECOND)
    expect(sim.runs.map(run => run.frame.split('\n')[0])).toEqual(['[crew] 1 message'])
    expect(sim.open()).toEqual([])
  })

  test('a liveness check that fails starts nobody; the mail waits until it answers again', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', diligent)
    sim.knobs.agentsDown = true
    await feature(sim, ['orders'])
    await sim.pass(MINUTE)

    expect(sim.sys.spawned).toEqual([])
    expect(sim.row('orders')).toMatchObject({ phase: 'queued', pending: 1 })
    // A check that keeps failing tells nobody that a seat is gone, and the office writes nothing in anybody's name.
    // The boss is told once that nothing can be started.
    expect(sim.shown.toasts).toEqual(['cannot check which sessions are open (`claude agents` fails): no member is started'])
    expect(await wrote(sim)).toEqual([])

    sim.knobs.agentsDown = false
    await sim.tick(5 * SECOND)
    expect(sim.woke('orders')).toEqual(['m1'])
    expect(sim.open()).toEqual([])
  })
})

describe('the office starts again (PROTOCOL 1 Lifecycle, PROTOCOL 6 Failures)', () => {
  test('a run in flight when the office stopped was cut off: its batch goes again, what was read and answered does not, and nothing is lost', async () => {
    const sim = await simOf({ members: ['orders', 'payments', 'inventory'] })

    sim.script('orders', async run => {
      // In the middle of its work when the manager's session ends.
      if (run.nth === 1) return void (await run.stopped)

      await diligent(run)

      return undefined
    })
    sim.script('payments', diligent)
    sim.script('inventory', async run => {
      // It has reported and is writing its last line when the session ends.
      await diligent(run)
      await run.seen()
      await run.stopped
    })
    await feature(sim, ['orders', 'payments', 'inventory'])

    // What the office wrote down before it started the runs is all a new office knows of them.
    expect((JSON.parse(sim.sys.files.get(sim.paths.hostFile) ?? '{}') as { inflight: unknown }).inflight).toEqual({ orders: ['m1'], inventory: ['m3'] })
    expect(sim.handed).toEqual([])

    // The session is reloaded: the same nonce, a new office.
    await sim.restart()

    expect(sim.runs.map(run => `${run.seat} ${run.ended}`).sort()).toEqual(['inventory stopped', 'orders stopped', 'payments ok'])
    expect(sim.host().inflight).toEqual({})
    expect(sim.host().seats).toMatchObject({ orders: { attempts: 1, lastError: 'the office stopped during its run' }, inventory: { attempts: 1 }, payments: { attempts: 0 } })
    // inventory had answered its order before it was cut off: the order is closed and does not go again.
    expect(sim.pending('inventory')).toEqual([])
    expect(sim.pending('orders')).toEqual(['m1'])
    expect(sim.row('orders')).toMatchObject({ phase: 'retrying' })

    await sim.tick(30 * SECOND)
    expect(sim.woke('orders')).toEqual(['m1', 'm1'])
    expect(frameOf(sim, 'orders', 2)).toBe(`[crew] 1 message ${AGAIN}\n\n#m1 order from manager · W-1\n  Build the orders part of checkout.\n\n${KEEP}`)
    expect(sim.woke('payments')).toEqual(['m2'])
    expect(sim.woke('inventory')).toEqual(['m3'])
    // Every report reached the manager, each one once.
    expect(sim.handed.flatMap(one => one.ids).sort()).toEqual(['in1', 'or1', 'pa1'])
    expect(sim.open()).toEqual([])
    expect(sim.host().pending).toMatchObject({ orders: [], payments: [], inventory: [], manager: [] })
    expect(sim.host().outgoing).toEqual({})
  })

  test('PROTOCOL 1 One office: a new session waits out the beat of a session that died, then is the office', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', diligent)
    await sim.restart('another-session:1', 'died')
    // For all the new office knows the old one is still there: its beat is younger than 45 s.
    expect(sim.office.view().halted).toBe(OTHER)
    await sim.pass(30 * SECOND)
    expect(sim.office.view().halted).toBe(OTHER)
    await sim.pass(20 * SECOND)
    expect(sim.office.view().halted).toBe('')

    await feature(sim, ['orders'])
    expect(sim.woke('orders')).toEqual(['m1'])
    expect(sim.handed.map(one => one.ids)).toEqual([['or1']])
  })
})

describe('one office per office folder (PROTOCOL 1)', () => {
  test('a second terminal runs no office while the first one beats: view only, send refused; it takes over when the beat goes stale, with the books as they are then', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('orders', diligent)
    sim.script('payments', diligent)

    const second = await sim.another('another-session:1')

    expect(second.office.view().halted).toBe(OTHER)
    expect(second.office.status()).toContain(OTHER)
    expect(await second.office.send({ kind: 'tell', to: 'orders', text: 'Hello from the other terminal.' })).toBe(`NOT SENT: the office is not ready: ${OTHER}`)
    expect(await second.office.pause('orders', true)).toBe(`the office is not ready: ${OTHER}`)
    expect(await second.office.work({ action: 'open', title: 'elsewhere' })).toBe(`the office is not ready: ${OTHER}`)
    expect((await second.office.bossContext()).blocks).toEqual([])
    expect(await sim.sent('manager')).toEqual([])
    expect(await sim.sent('boss')).toEqual([])
    expect(sim.member('orders').paused).toBe(false)

    // The first office goes on with its work; the second one looks on.
    sim.knobs.turnUsd = 0.05
    await feature(sim, ['orders', 'payments'])
    second.office.kick()
    await sim.rest()
    expect(sim.runs).toHaveLength(2)
    expect(sim.handed.flatMap(one => one.ids).sort()).toEqual(['or1', 'pa1'])
    expect(second.handed).toEqual([])
    expect(second.office.view().halted).toBe(OTHER)
    // View only: what it shows is what the running office has booked, the manager's own turn among it.
    expect(second.office.view().works).toMatchObject([{ id: 'W-1', orders: 2, reported: 2, messages: 4 }])
    expect(second.office.view().rows.map(row => `${row.name} ${cents(row.costUsd)}`)).toEqual(['manager 5', 'orders 1', 'payments 1'])

    // The first terminal is closed. Its beat goes stale and the second one is the office.
    sim.office.stop()
    sim.sys.clock.now += MINUTE
    second.office.kick()
    await sim.rest()
    expect(second.office.view().halted).toBe('')
    // It read the books again: nothing is handed to the manager a second time, and nobody is woken again.
    expect(second.handed).toEqual([])
    expect(sim.runs).toHaveLength(2)
    expect(second.office.input().host.ledger.seq).toMatchObject({ manager: 2, orders: 1, payments: 1 })

    // And it works: the boss goes on in this terminal.
    second.office.turnStart('boss')
    expect(await second.office.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'One more endpoint.' })).toStartWith('sent #m3 to orders')
    second.office.turnEnd()
    await sim.rest()
    expect(sim.woke('orders')).toEqual(['m1', 'm3'])
    expect(second.handed.map(one => one.ids)).toEqual([['or2']])
  })

  test('a running office that finds another one holding the folder stops and ends its children', async () => {
    const sim = await simOf({ members: ['orders'] })
    const first = sim.office

    sim.script('orders', async run => {
      if (run.nth === 1) return void (await run.stopped)

      await diligent(run)

      return undefined
    })
    await feature(sim, ['orders'])
    expect(sim.runs[0]?.ended).toBe('running')

    // The first terminal hangs for a while; a second one finds a stale beat and takes the folder.
    sim.sys.clock.now += MINUTE

    const second = await sim.another('another-session:1')

    expect(second.office.view().halted).toBe('')
    // PROTOCOL 6 Member runs: the member's session is still held by the first office's child, so it is not started twice.
    expect(sim.sys.spawned).toHaveLength(1)

    first.kick()
    await sim.rest()
    expect(first.view().halted).toBe(OTHER)
    expect(sim.runs[0]?.ended).toBe('stopped')
    // It shows no run of its own any more, and it says it has settled.
    expect(first.view().rows.find(row => row.name === 'orders')?.phase).not.toBe('working')
    await first.settled()

    // For the new office the run was cut off: it sends the batch again.
    sim.sys.clock.now += 30 * SECOND
    second.office.kick()
    await sim.rest()
    expect(sim.runs[1]?.frame).toStartWith(`[crew] 1 message ${AGAIN}`)
    expect(second.handed.map(one => one.ids)).toEqual([['or1']])
    // The office that lost the folder handed nothing over and took nothing in.
    expect(sim.handed).toEqual([])
    expect(await first.send({ kind: 'tell', to: 'orders', text: 'Still here?' })).toBe(`NOT SENT: the office is not ready: ${OTHER}`)
  })

  test('after a hot reload the office of the old code ends without a word, and the office of the new code goes on with its work', async () => {
    const OLD = newLoad(NOON)
    const NEW = newLoad(NOON + 1000)
    const sim = await simOf({ members: ['orders', 'payments'], load: OLD })
    const first = sim.office
    const nonce = String((sim.sys.store.get(`office:${OFFICE}`) as { nonce: string }).nonce)

    sim.script('orders', async run => {
      if (run.nth === 1) return void (await run.stopped)

      await diligent(run)

      return undefined
    })
    await feature(sim, ['orders'])
    // A process a member left behind carries the marks of the team: the old office must not take it for its own to end.
    sim.left.set(9002, sim.member('payments').sessionId)

    // The code is loaded again in the same process, and nothing told the old office that it is over.
    const second = await sim.another(nonce, NEW)

    expect(second.office.view().halted).toBe('')
    expect(sim.sys.store.get(`office:${OFFICE}`)).toMatchObject({ nonce, load: NEW })

    const files = new Map(sim.sys.files)
    const shown = JSON.stringify(sim.shown)
    const row = sim.sys.store.get(`office:${OFFICE}`)
    const redraws = sim.redraws

    // Neither its next look at the files nor what a hook of the old code still brings reaches a book or the screen.
    sim.sys.clock.now += 20 * SECOND
    first.kick()
    await sim.rest()
    expect(await first.pause('payments', true)).toStartWith('the office is not ready')
    await first.stop()
    await sim.rest()
    expect([...sim.sys.files]).toEqual([...files])
    expect(sim.sys.store.get(`office:${OFFICE}`)).toEqual(row)
    expect(JSON.stringify(sim.shown)).toBe(shown)
    expect(sim.redraws).toBe(redraws)
    expect(sim.ended).toEqual([])
    expect(sim.handed).toEqual([])
    // Its child ended with it, as at every reload.
    expect(sim.runs[0]?.ended).toBe('stopped')

    // It cannot be brought back either.
    await first.start()
    await sim.rest()
    expect(sim.sys.store.get(`office:${OFFICE}`)).toEqual(row)

    // The new office finds the run cut off, and sends its batch again.
    sim.sys.clock.now += 30 * SECOND
    second.office.kick()
    await sim.rest()
    expect(sim.runs[1]?.frame).toStartWith(`[crew] 1 message ${AGAIN}`)
    expect(second.handed.map(one => one.ids)).toEqual([['or1']])
    expect(await second.office.pause('payments', true)).toBe('payments: paused')
  })

  describe('the new load begins while the old office is in the middle of something', () => {
    const OLD = newLoad(1000)
    const NEW = newLoad(2000)

    /** From the first write whose path `at` names, the folder's row is that of the new load; `after`: what the old office wrote behind it. */
    async function between(at: (path: string) => boolean): Promise<{ sim: Sim; after: string[] }> {
      const sim = await simOf({ members: ['orders'], load: OLD })
      const row = sim.sys.store.get(`office:${OFFICE}`) as object
      const after: string[] = []
      let begun = false

      sim.knobs.diskFull = path => {
        if (begun) after.push(path)
        else if (at(path)) {
          begun = true
          sim.sys.store.set(`office:${OFFICE}`, { ...row, load: NEW })
        }

        return false
      }

      return { sim, after }
    }

    test('it is putting mail for the manager together: the mail is the new office’s to hand over, and comes once', async () => {
      for (const reloaded of [false, true]) {
        const sim = await simOf({ members: ['orders'], load: OLD })
        const row = sim.sys.store.get(`office:${OFFICE}`) as object
        let asked = false

        sim.script('orders', async run => {
          expect(await run.send({ kind: 'escalate', category: 'contract', text: 'The contract has no refund path. Add one, or leave refunds out?' })).toStartWith('sent #or1 to manager')
          asked = true
        })
        // The cards are read for the frame the mail goes in, right before it is handed over.
        sim.sys.onRead((path, text) => {
          if (reloaded && asked && path.startsWith(`${OFFICE}/cards/`)) sim.sys.store.set(`office:${OFFICE}`, { ...row, load: NEW })

          return text
        })
        await feature(sim, ['orders'])
        expect(sim.handed.map(one => one.ids)).toEqual(reloaded ? [] : [['or1']])
        expect(sim.sys.store.get(`office:${OFFICE}`)).toMatchObject({ load: reloaded ? NEW : OLD })
        expect(sim.shown.toasts).toEqual([])
      }
    })

    test('it is hiring somebody: nothing more is written, and the books stay the new office’s', async () => {
      const { sim, after } = await between(path => path === `${OFFICE}/.crew/outbox/office/${DAY}.jsonl`)
      const books = sim.sys.files.get(`${OFFICE}/crew.json`)

      await sim.office.hire({ custom: true, name: 'backlog', job: 'Keep the product backlog in order.', cwd: HOME })
      await sim.rest()
      expect(after).toEqual([])
      expect(sim.sys.files.get(`${OFFICE}/crew.json`)).toBe(books)
    })

    test('it is giving a member a new conversation: crew.json is not its to write any more, so the row of the conversation that stands there stays', async () => {
      const sim = await simOf({ members: ['orders'], load: OLD })
      const { store } = sim.sys
      const row = store.get(`office:${OFFICE}`) as object
      const before = sim.member('orders').sessionId

      // He saved crew.json by hand, so the command reads it before it changes anything: the new load begins there.
      sim.sys.clock.now += SECOND
      await sim.sys.write(`${OFFICE}/crew.json`, `${sim.sys.files.get(`${OFFICE}/crew.json`) ?? ''}\n`)
      sim.sys.onRead((path, text) => {
        if (path === `${OFFICE}/crew.json`) store.set(`office:${OFFICE}`, { ...row, load: NEW })

        return text
      })
      await sim.office.clear('orders')
      await sim.rest()
      expect(store.get(`office:${OFFICE}`)).toMatchObject({ load: NEW })
      expect(sim.sys.files.get(`${OFFICE}/crew.json`)).toContain(before)
      expect(store.get(`seat:${before}`)).toEqual({ office: OFFICE, seat: 'orders' })
    })

    test('it lets somebody go, and the new load begins as the run ends: what that member left running is not its to end any more, and nobody goes', async () => {
      const sim = await simOf({ members: ['orders'], load: OLD })
      const row = sim.sys.store.get(`office:${OFFICE}`) as object

      sim.script('orders', async run => {
        await run.stopped
        sim.sys.store.set(`office:${OFFICE}`, { ...row, load: NEW })
      })
      await feature(sim, ['orders'])
      sim.left.set(9002, sim.member('orders').sessionId)
      expect(await fire(sim.office, 'orders')).toBe('orders is not fired: its run could not be ended · type /crew fire orders again')
      await sim.rest()
      expect(sim.sys.store.get(`office:${OFFICE}`)).toMatchObject({ load: NEW })
      expect(sim.ended).toEqual([])
      expect(sim.sys.files.get(`${OFFICE}/crew.json`)).toContain('"orders"')
    })
  })

  test('an old office that is stopped before it has found the new one gives nothing up and ends nobody’s processes', async () => {
    const sim = await simOf({ members: ['orders'], load: newLoad(NOON) })
    const nonce = (sim.sys.store.get(`office:${OFFICE}`) as { nonce: string }).nonce

    sim.left.set(9002, sim.member('orders').sessionId)
    await sim.another(nonce, newLoad(NOON + 1000))

    const row = sim.sys.store.get(`office:${OFFICE}`)

    await sim.office.stop()
    await sim.rest()
    expect(sim.sys.store.get(`office:${OFFICE}`)).toEqual(row)
    expect(sim.ended).toEqual([])
  })

  test('`stop` resolves when the folder is given up, also when a beat was on its way: the next office holds it at once', async () => {
    const sim = await simOf({ members: ['orders'], load: newLoad(NOON) })

    sim.sys.clock.now += 20 * SECOND
    sim.office.kick()
    await sim.office.stop()
    expect(sim.sys.store.get(`office:${OFFICE}`)).toMatchObject({ beat: 0 })
    await sim.rest()
    expect(sim.sys.store.get(`office:${OFFICE}`)).toMatchObject({ beat: 0 })

    const second = await sim.another('another-session:1', newLoad(NOON + 1000))

    expect(second.office.view().halted).toBe('')
  })

  test('an office that takes hold of its folder puts the registry right for everybody in crew.json', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })
    const orders = sim.member('orders').sessionId
    const payments = sim.member('payments').sessionId

    await sim.office.stop()
    await sim.rest()
    sim.sys.store.delete(`seat:${orders}`)
    sim.sys.store.set(`seat:${payments}`, { office: '/elsewhere', seat: 'payments' })
    sim.sys.store.delete('crew:shop')
    sim.sys.store.set('crews', { bank: '/Users/b/crew/bank' })
    await sim.restart()
    expect(sim.sys.store.get(`seat:${orders}`)).toEqual({ office: OFFICE, seat: 'orders' })
    expect(sim.sys.store.get(`seat:${payments}`)).toEqual({ office: OFFICE, seat: 'payments' })
    expect(sim.sys.store.get(`seat:${sim.crew().manager.sessionId}`)).toEqual({ office: OFFICE, seat: 'manager' })
    expect(sim.sys.store.get('crew:shop')).toEqual({ office: OFFICE })
    // The other crews of this computer stay in the list.
    expect(sim.sys.store.get('crews')).toEqual({ bank: '/Users/b/crew/bank', shop: OFFICE })
  })
})

describe('mail of the direct line that an office from before review 1 left in the outboxes (E18)', () => {
  test('an unread say of the boss and an unread answer written for him are passed over: nobody is woken for them, and the mail behind them is taken in', async () => {
    const sim = await simOf({ members: ['orders'] })
    const old = (id: string, more: object): string => `${JSON.stringify({ id, n: 1, ts: NOON, ...more })}\n`

    await sim.sys.write(`${OFFICE}/.crew/outbox/boss/${DAY}.jsonl`, old('b1', { from: 'boss', to: 'orders', kind: 'say', text: 'Which branch are you on?' }))
    await sim.sys.write(`${OFFICE}/.crew/outbox/office/${DAY}.jsonl`, old('o1', { from: 'orders', to: 'boss', kind: 'answer', re: 'b0', auto: true, text: 'On crew/W-1.' }))
    await sim.tick(5 * SECOND)

    expect(sim.runs).toEqual([])
    expect(sim.pending('orders')).toEqual([])
    expect(sim.open()).toEqual([])
    expect(sim.shown).toEqual({ toasts: [], notified: [], lines: [] })

    await wake(sim, 'orders')
    await sim.settle()

    expect(sim.woke('orders')).toEqual(['o2'])
    expect(sim.host().mail.map(line => line.id)).toEqual(['o2'])
    // The boss's outbox has no reader any more; the office's own cursor went past the answer.
    expect(sim.host().ledger.seq).toEqual({ office: 2 })
    expect(sim.host().ledger.scopes[`day:${DAY}`]?.total).toBe(1)
  })

  test('an office that stopped during a run for the boss’s say: the new office drops the say, starts no run for it, and the seat takes the next mail as new', SLOW, async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.office.stop()
    await sim.rest()

    const say = { id: 'b1', n: 1, ts: NOON, from: 'boss', to: 'orders', kind: 'say', text: 'Which branch are you on?' }
    const books = JSON.parse(sim.sys.files.get(sim.paths.hostFile) ?? '{}') as { ledger: { seq: object; open: object[] }; pending: object; inflight: object; bossLog?: object[] }

    books.ledger.seq = { boss: 1 }
    books.ledger.open = [{ id: 'b1', kind: 'say', from: 'boss', to: 'orders', scope: `day:${DAY}`, ts: NOON, first: 'Which branch are you on?', reminded: false }]
    books.pending = { orders: [say] }
    books.inflight = { orders: ['b1'] }
    books.bossLog = [{ ts: NOON, from: 'orders', text: 'An older answer.', re: 'b0' }]
    await sim.sys.write(sim.paths.hostFile, JSON.stringify(books))
    await sim.sys.write(sim.paths.hostBak, JSON.stringify(books))
    await sim.sys.write(`${OFFICE}/.crew/outbox/boss/${DAY}.jsonl`, `${JSON.stringify(say)}\n`)

    await sim.restart()
    await sim.pass(2 * 60 * MINUTE)

    expect(sim.runs).toEqual([])
    expect(sim.open()).toEqual([])
    expect(sim.pending('orders')).toEqual([])
    expect(sim.host().inflight).toEqual({})
    // The cut-off run is on the seat's record like any other; the boss's cursor is kept, his outbox is not read again.
    expect(sim.host().seats.orders).toMatchObject({ attempts: 1, lastError: 'the office stopped during its run' })
    expect(sim.host().ledger.seq).toEqual({ boss: 1 })
    expect(sim.shown).toEqual({ toasts: [], notified: [], lines: [] })
    expect(sim.row('orders')).toMatchObject({ phase: 'idle' })
    expect(sim.sys.files.get(sim.paths.hostFile)).not.toContain('bossLog')

    await wake(sim, 'orders')
    await sim.settle()

    expect(sim.runs.map(run => run.frame)).toEqual(['[crew] 1 message\n\n#o1 notice from office\n  Look at this now.'])
    expect(sim.host().seats.orders).toMatchObject({ attempts: 0 })
    expect(sim.row('orders')).toMatchObject({ phase: 'idle' })
  })
})

describe('a test’s own wake (tests/helpers/wake.ts)', () => {
  test('an urgent notice of the office wakes the member, opens nothing and expects nothing', SLOW, async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', () => ({ text: 'Seen.', costUsd: 0.03 }))
    await wake(sim, 'orders', 'Look at the build.')
    await sim.settle()

    expect(sim.runs.map(run => run.frame)).toEqual(['[crew] 1 message\n\n#o1 notice from office\n  Look at the build.'])
    expect(await wrote(sim)).toEqual(['notice office→orders (urgent)'])
    // Nothing is open, nobody is nudged or reported to, and the manager's model sees none of it.
    expect(sim.open()).toEqual([])
    expect(sim.handed).toEqual([])
    expect(sim.pending('manager')).toEqual([])
    expect(sim.row('orders')).toMatchObject({ phase: 'idle' })
    await sim.pass(2 * 60 * MINUTE)
    expect(sim.runs).toHaveLength(1)
    expect(await wrote(sim)).toEqual(['notice office→orders (urgent)'])
  })
})

describe('the boss’s hand on the team (PROTOCOL 6 Roster, PROTOCOL 10 Commands)', () => {
  test('fire: the seats that asked it and the manager are told, its open items are closed, its mail is dropped and its name is retired', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })
    const session = sim.member('payments').sessionId

    sim.script('orders', async run => {
      if (has(run, 'order')) return void expect(await run.send({ kind: 'ask', to: 'payments', text: 'Which currency?' })).toStartWith('sent #or1 to payments')

      // PROTOCOL 7: the roster changed since its last run, so the frame ends with the directory.
      expect(run.frame).toStartWith('[crew] 1 message\n\n#o1 notice from office\n  payments was let go; decide without it.\n\n')
      expect(run.frame).toEndWith('  orders — (no card yet)\n  manager — plans and coordinates')
      expect(run.frame).not.toContain('payments —')

      const gone = await run.send({ kind: 'ask', to: 'payments', text: 'Are you still there?' })

      expect(gone).toStartWith('NOT SENT: ')
      expect(gone).toContain('payments was let go')
      expect(await run.send({ kind: 'report', status: 'done', text: 'Assumed EUR.' })).toStartWith('sent #or2 to manager')

      return undefined
    })
    // payments never gets to its mail.
    expect(await sim.office.pause('payments', true)).toBe('payments: paused')
    await feature(sim, ['orders', 'payments'])
    expect(sim.open()).toEqual(['m1', 'm2', 'or1'])
    expect(sim.pending('payments')).toEqual(['m2', 'or1'])

    expect(await fire(sim.office, 'payments')).toBe('payments was let go · its files are deleted · its conversation stays with yours of /code/payments')
    await sim.settle()

    expect(sim.crew().members.map(member => member.name)).toEqual(['orders'])
    expect(sim.crew().retired).toEqual([{ name: 'payments', tag: 'pa' }])
    expect(sim.host().pending.payments).toBeUndefined()
    expect(sim.sys.store.has(`seat:${session}`)).toBe(false)
    expect(await wrote(sim)).toEqual(['notice office→orders', 'notice office→manager (urgent)', 'notice office→manager'])
    // The manager hears of the order that is gone at once, and with it that the team changed.
    expect(sim.handed[0]?.ids).toEqual(['o2', 'o3'])
    expect(sim.handed[0]?.frame).toStartWith('[crew] 2 messages\n\n#o2 notice from office\n  payments was let go. Give its open orders to somebody else: W-1 #m2.\n\n#o3 notice from office\n  the team changed')
    expect(sim.woke('orders')).toEqual(['m1', 'o1'])
    expect(sim.handed.flatMap(one => one.ids)).toEqual(['o2', 'o3', 'or2'])
    expect(sim.open()).toEqual([])
    expect(sim.sys.spawned.map(req => req.env.CREW_SEAT)).toEqual(['orders', 'orders'])

    // PROTOCOL 1 Names: a fired member's name is not used again.
    expect(await sim.office.hire({ path: '/code/payments', name: 'payments', cwd: HOME })).not.toStartWith('hired')
    expect(sim.crew().members.map(member => member.name)).toEqual(['orders'])
    expect(await fire(sim.office, 'payments')).toBe('no member payments')
  })

  test('fire ends the member’s run', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => void (await run.stopped))
    await feature(sim, ['orders'])
    expect(sim.runs[0]?.ended).toBe('running')
    expect(await fire(sim.office, 'orders')).toBe('orders was let go · its files are deleted · its conversation stays with yours of /code/orders')
    await sim.settle()

    expect(sim.runs[0]?.ended).toBe('stopped')
    expect(sim.office.view().rows.map(row => row.name)).toEqual(['manager'])
    expect(sim.open()).toEqual([])
    expect(sim.host().inflight).toEqual({})
    expect(sim.handed[0]?.frame).toStartWith('[crew] 2 messages\n\n#o1 notice from office\n  orders was let go. Give its open orders to somebody else: W-1 #m1.')
  })

  test('pause: a paused seat’s mail waits; resume runs it', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('orders', diligent)
    sim.script('payments', diligent)
    expect(await sim.office.pause('all', true)).toBe('all: paused')
    await feature(sim, ['orders', 'payments'])
    await sim.pass(MINUTE)

    expect(sim.sys.spawned).toEqual([])
    expect(sim.row('orders')).toMatchObject({ phase: 'paused', paused: true, pending: 1 })
    expect(sim.member('orders').paused).toBe(true)

    expect(await sim.office.pause('orders', false)).toBe('orders: resumed')
    await sim.settle()
    expect(sim.sys.spawned.map(req => req.env.CREW_SEAT)).toEqual(['orders'])
    // Nothing more is expected of a paused member: what is in goes to the manager.
    expect(sim.handed.map(one => one.ids)).toEqual([['or1']])
    expect(await sim.office.pause('nobody', true)).toContain('nobody')
    expect(sim.member('payments').paused).toBe(true)

    expect(await sim.office.pause('all', false)).toBe('all: resumed')
    await sim.settle()
    expect(sim.woke('payments')).toEqual(['m2'])
    expect(sim.open()).toEqual([])
  })

  test('PROTOCOL 6 Undeliverable: mail that has waited askPatienceMs on a paused seat is answered for it, and the manager and the boss are told of the order', SLOW, async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('orders', async run => {
      if (has(run, 'order')) return void expect(await run.send({ kind: 'ask', to: 'payments', text: 'Which currency?' })).toStartWith('sent #or1 to payments')

      expect(run.frame).toStartWith('[crew] 1 message\n\n#o2 reply from payments (written by the office)')
      expect(run.frame).toEndWith(`\n  payments is paused; ${DECIDE}`)
      expect(await run.send({ kind: 'report', status: 'done', text: 'Assumed EUR.' })).toStartWith('sent #or2 to manager')

      return undefined
    })
    sim.script('payments', diligent)
    expect(await sim.office.pause('payments', true)).toBe('payments: paused')
    await feature(sim, ['orders', 'payments'])
    await sim.pass(14 * MINUTE)
    expect(await wrote(sim)).toEqual([])
    expect(sim.handed).toEqual([])
    await sim.pass(2 * MINUTE)

    // The order was sent first, so its wait ended first.
    expect(await wrote(sim)).toEqual(['notice office→manager (urgent)', 'reply payments→orders (auto)'])
    expect(sim.shown.toasts).toHaveLength(1)
    expect(sim.shown.toasts[0]).toContain('payments is paused')
    expect(sim.handed[0]?.ids).toEqual(['o1'])
    expect(sim.handed[0]?.frame).toContain('payments is paused')
    expect(sim.handed[0]?.frame).toContain('#m2')
    expect(sim.woke('orders')).toEqual(['m1', 'o2'])
    // The order still waits for the day payments is resumed; the ask was answered and is not delivered any more.
    expect(sim.pending('payments')).toEqual(['m2'])
    expect(await sim.office.pause('payments', false)).toBe('payments: resumed')
    await sim.settle()
    expect(sim.woke('payments')).toEqual(['m2'])
    expect(sim.open()).toEqual([])
  })

  test('stop: the member’s run is ended and the seat paused; nothing counts against it, and run sends the batch again', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => {
      if (run.nth === 1) return void (await run.stopped)

      await diligent(run)

      return undefined
    })
    await feature(sim, ['orders'])
    expect(sim.row('orders')).toMatchObject({ phase: 'working' })

    expect(await sim.office.halt('orders')).toBe('orders: stopped and paused')
    await sim.settle()
    expect(sim.runs[0]?.ended).toBe('stopped')
    expect(sim.member('orders').paused).toBe(true)
    expect(sim.host().seats.orders).toMatchObject({ runs: 0, attempts: 0 })
    expect(sim.host().inflight).toEqual({})
    expect(sim.pending('orders')).toEqual(['m1'])
    expect(sim.row('orders')).toMatchObject({ phase: 'paused', pending: 1 })
    expect(sim.shown.toasts).toEqual([])
    await sim.pass(MINUTE)
    expect(sim.sys.spawned).toHaveLength(1)

    expect(await sim.office.run('orders')).toBe('orders: running')
    await sim.settle()
    expect(sim.woke('orders')).toEqual(['m1', 'm1'])
    expect(sim.open()).toEqual([])
    expect(await sim.office.halt('nobody')).toContain('nobody')
  })

  test('close: the work item’s open items and queued mail are dropped, and mail that names it is refused', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('orders', async run => void expect(await run.send({ kind: 'ask', to: 'payments', text: 'Which currency?' })).toStartWith('sent #or1 to payments'))
    sim.script('payments', diligent)
    expect(await sim.office.pause('payments', true)).toBe('payments: paused')
    await feature(sim, ['orders', 'payments'])
    expect(sim.open()).toEqual(['m1', 'm2', 'or1'])
    expect(sim.pending('payments')).toEqual(['m2', 'or1'])

    expect(await sim.office.close('W-1')).toBe('W-1 closed')
    await sim.settle()
    expect(sim.open()).toEqual([])
    expect(sim.pending('payments')).toEqual([])
    expect(sim.office.view().works).toMatchObject([{ id: 'W-1', open: false }])

    // Nobody is woken for a work that is closed, and nobody is asked for a report on it.
    expect(await sim.office.pause('payments', false)).toBe('payments: resumed')
    await sim.pass(2 * MINUTE)
    expect(sim.runs).toHaveLength(1)
    expect(await wrote(sim)).toEqual([])

    await sim.boss(async manager => {
      expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'One more thing.' })).toStartWith('NOT SENT: ')
      expect(await manager.work({ action: 'list' })).toBe('No open work.')
      expect(await manager.work({ action: 'close', work: 'W-1' })).toContain('closed')
    })
    expect(await sim.sent('manager')).toHaveLength(2)
    expect(await sim.office.close('W-9')).toContain('W-9')
  })
})

describe('crew.json edited by hand (PROTOCOL 2 Files, PROTOCOL 6 Roster)', () => {
  test('a member that goes missing from the file is kept, and the boss is told how to let it go: a hand edit changes settings, never the roster', async () => {
    // Found by the correctness review: a save from an older copy in an editor, or one typo in an entry, ended a run
    // and closed its work without a word.
    const sim = await simOf({ members: ['orders', 'payments', 'inventory'] })

    sim.script('orders', diligent)
    sim.script('payments', diligent)
    // inventory is at work when the boss saves the file.
    sim.script('inventory', async run => void (await run.stopped))
    expect(await sim.office.pause('payments', true)).toBe('payments: paused')
    await feature(sim, ['orders', 'payments', 'inventory'])
    expect(sim.pending('payments')).toEqual(['m2'])
    expect(sim.runs.find(run => run.seat === 'inventory')?.ended).toBe('running')

    const crew = sim.crew()

    await sim.sys.write(sim.paths.crew, `${JSON.stringify({ ...crew, members: crew.members.filter(member => member.name === 'orders') }, null, 2)}\n`)
    await sim.tick(5 * SECOND)

    // Nobody was let go: the roster is whole again on disk, the run goes on, the mail waits where it was.
    expect(sim.crew().members.map(member => member.name).sort()).toEqual(['inventory', 'orders', 'payments'])
    expect((JSON.parse(sim.sys.files.get(sim.paths.crew) ?? '{}') as { members: { name: string }[] }).members.map(member => member.name).sort()).toEqual(['inventory', 'orders', 'payments'])
    expect(sim.runs.find(run => run.seat === 'inventory')?.ended).toBe('running')
    expect(sim.pending('payments')).toEqual(['m2'])
    expect(sim.open()).toContain('m2')
    expect(sim.shown.toasts).toEqual([
      'payments is missing from crew.json, or its entry there is not valid: kept. /crew fire payments lets it go and deletes its files.',
      'inventory is missing from crew.json, or its entry there is not valid: kept. /crew fire inventory lets it go and deletes its files.',
    ])

    // A setting changed in the same edit still holds.
    await sim.sys.write(sim.paths.crew, `${JSON.stringify({ ...sim.crew(), defaults: { ...sim.crew().defaults, service: { ...sim.crew().defaults.service, model: 'opus' } } }, null, 2)}\n`)
    await sim.tick(5 * SECOND)
    expect(sim.crew().defaults.service.model).toBe('opus')
    expect(sim.crew().members).toHaveLength(3)
  })

  /** The boss saves the file, and the office looks a few times. */
  async function byHand(sim: Sim, change: Partial<ReturnType<Sim['crew']>> | string): Promise<void> {
    await sim.sys.write(sim.paths.crew, typeof change === 'string' ? change : `${JSON.stringify({ ...sim.crew(), ...change }, null, 2)}\n`)
    for (let looks = 0; looks < 3; looks++) await sim.tick(5 * SECOND)
  }

  test('a slip in the file: what it said when it could be used last holds, the boss reads so once, and mended it counts', async () => {
    const sim = await simOf({ members: ['orders'] })
    const said = (): string[] => sim.shown.lines.filter(line => line.includes('cannot be used'))

    await byHand(sim, { serviceDoc: 'docs/ONE.md' })
    await byHand(sim, '{ "v": 1, "product": "shop",, }')
    expect(said()).toEqual([`${sim.paths.crew} cannot be used: the settings before it hold, and the next change of one writes over it.`])
    // The setting of the edit before, not the one the office itself wrote last.
    expect(sim.crew().serviceDoc).toBe('docs/ONE.md')
    expect(sim.sys.files.get(sim.paths.crew)).toBe('{ "v": 1, "product": "shop",, }')
    await byHand(sim, { serviceDoc: 'docs/TWO.md' })
    expect([sim.crew().serviceDoc, said().length]).toEqual(['docs/TWO.md', 1])
    await byHand(sim, 'no')
    expect(said()).toHaveLength(2)
    // A command changes a setting: the file is whole again, and nothing more is said.
    expect(await sim.office.pause('orders', true)).toBe('orders: paused')
    await sim.tick(5 * SECOND)
    expect(JSON.parse(sim.sys.files.get(sim.paths.crew) ?? '')).toMatchObject({ serviceDoc: 'docs/TWO.md', members: [{ name: 'orders' }] })
    expect(said()).toHaveLength(2)
  })

  test('held by another program in the moment it is looked at: the edit counts from the next look on, and nothing is said', async () => {
    const sim = await simOf({ members: ['orders'] })
    let closed = true

    await byHand(sim, { serviceDoc: 'docs/ONE.md' })
    sim.sys.onRead((path, stored) => (closed && path === sim.paths.crew ? undefined : stored))
    await sim.sys.write(sim.paths.crew, JSON.stringify({ ...sim.crew(), serviceDoc: 'docs/TWO.md' }))
    await sim.tick(5 * SECOND)
    expect(sim.crew().serviceDoc).toBe('docs/ONE.md')
    closed = false
    await sim.tick(5 * SECOND)
    expect(sim.crew().serviceDoc).toBe('docs/TWO.md')
    expect(sim.shown.lines.filter(line => line.includes('cannot be used'))).toEqual([])
  })

  test('a work item closed in the file is settled the same way: its open items are closed, its mail is dropped, nobody is woken for it', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('orders', async run => void expect(await run.send({ kind: 'ask', to: 'payments', text: 'Which currency?' })).toStartWith('sent #or1 to payments'))
    sim.script('payments', diligent)
    expect(await sim.office.pause('payments', true)).toBe('payments: paused')
    await feature(sim, ['orders', 'payments'])
    expect(sim.open()).toEqual(['m1', 'm2', 'or1'])

    const crew = sim.crew()

    await sim.sys.write(sim.paths.crew, `${JSON.stringify({ ...crew, works: crew.works.map(work => ({ ...work, closedAt: sim.sys.clock.now })) }, null, 2)}\n`)
    await sim.tick(5 * SECOND)
    expect(sim.open()).toEqual([])
    expect(sim.pending('payments')).toEqual([])
    expect(sim.office.view().works).toMatchObject([{ id: 'W-1', open: false }])

    expect(await sim.office.pause('payments', false)).toBe('payments: resumed')
    await sim.pass(2 * MINUTE)
    expect(sim.runs).toHaveLength(1)
    expect(await wrote(sim)).toEqual([])
    expect(sim.handed).toEqual([])
  })

  test('what the boss changed in the file is not undone by the next command: both hold from the members’ next runs', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })
    const flagsOf = (seat: string): string => sim.sys.spawned.find(req => req.env.CREW_SEAT === seat)?.argv.join(' ') ?? ''

    sim.script('orders', diligent)
    sim.script('payments', diligent)

    const crew = sim.crew()

    // The boss saves the file and types a command before the office's timer has looked at the folder again.
    await sim.sys.write(sim.paths.crew, `${JSON.stringify({ ...crew, members: crew.members.map(member => (member.name === 'orders' ? { ...member, settings: { model: 'opus', effort: 'high' } } : member)) }, null, 2)}\n`)
    expect(await sim.office.set('payments', ['model=haiku', 'effort', 'low', 'push=on'])).toBe('payments: haiku·low from its next wake\npayments may now: push its own branches, never with force · /crew allow payments push')
    expect(await sim.office.set('payments', ['effort=ultra'])).toContain('effort')
    await feature(sim, ['orders', 'payments'])

    expect(flagsOf('orders')).toContain('-n shop-orders --model opus --effort high --permission-mode auto --permission-prompts none')
    expect(flagsOf('payments')).toContain('-n shop-payments --model haiku --effort low --permission-mode auto --permission-prompts none')
    // PROTOCOL 8: unless the member may push, its environment makes a push fail.
    expect(sim.sys.spawned.map(req => `${req.env.CREW_SEAT} ${req.env.GH_TOKEN ?? 'may push'}`).sort()).toEqual(['orders crew-no-push', 'payments may push'])
    expect(sim.office.view().rows.map(row => `${row.name} ${row.model}·${row.effort}`)).toEqual(['manager ·', 'orders opus·high', 'payments haiku·low'])
  })
})

describe('files the office cannot work with (PROTOCOL 2 Reader rules, PROTOCOL 8 Executable)', () => {
  test('a crew.json that cannot be read, with no copy that can: the office holds (no run, no write, the file is named) until the file is whole again', async () => {
    const sim = await simOf({ members: ['orders'] })
    const whole = sim.sys.files.get(sim.paths.crew) ?? ''
    const stopped = `${sim.paths.crew} cannot be read`

    sim.script('orders', diligent)
    await sim.sys.write(sim.paths.crew, whole.slice(0, 200))
    await sim.sys.write(sim.paths.crewBak, whole.slice(0, 200))
    await sim.tick(5 * SECOND)

    const books = sim.sys.files.get(sim.paths.hostFile)

    expect(sim.office.view().halted).toBe(stopped)
    expect(await sim.office.send({ kind: 'tell', to: 'orders', text: 'Hello?' })).toBe(`NOT SENT: the office is not ready: ${stopped}`)
    expect(await sim.office.pause('orders', true)).toBe(`the office is not ready: ${stopped}`)
    await sim.pass(MINUTE)
    expect(sim.sys.spawned).toEqual([])
    expect(sim.sys.files.get(sim.paths.crew)).toBe(whole.slice(0, 200))
    expect(sim.sys.files.get(sim.paths.hostFile)).toBe(books)
    expect(await sim.sent('boss')).toEqual([])

    await sim.sys.write(sim.paths.crew, whole)
    await sim.tick(5 * SECOND)
    expect(sim.office.view().halted).toBe('')
    await feature(sim, ['orders'])
    expect(sim.woke('orders')).toEqual(['m1'])
    expect(sim.open()).toEqual([])
  })

  test('with no claude to start, mail is taken in and nobody runs; a claudePath the boss puts in crew.json is tried when the file is read again', async () => {
    const sim = await simOf({ members: ['orders'], claude: '/opt/claude/bin/claude' })

    sim.script('orders', diligent)
    expect(sim.office.view().halted).toBe('claude not found — set claudePath in crew.json')
    await feature(sim, ['orders'])
    await sim.pass(MINUTE)
    expect(sim.sys.spawned).toEqual([])
    expect(sim.pending('orders')).toEqual(['m1'])
    expect(sim.open()).toEqual(['m1'])

    const crew = sim.crew()

    await sim.sys.write(sim.paths.crew, `${JSON.stringify({ ...crew, claudePath: '/opt/claude/bin/claude' }, null, 2)}\n`)
    await sim.tick(5 * SECOND)
    expect(sim.office.view().halted).toBe('')
    expect(sim.sys.spawned.map(req => req.argv[0])).toEqual(['/opt/claude/bin/claude'])
    expect(sim.woke('orders')).toEqual(['m1'])
    expect(sim.open()).toEqual([])
  })

  test('a claude that did not answer at the start is asked again within a minute, and not at every look', async () => {
    const init: Parameters<typeof simOf>[0] = { members: ['orders'], claude: '/opt/claude/bin/claude' }
    const sim = await simOf(init)

    sim.script('orders', diligent)
    await feature(sim, ['orders'])
    expect(sim.office.view().halted).toBe('claude not found — set claudePath in crew.json')

    delete init.claude
    await sim.tick(5 * SECOND)
    expect(sim.sys.spawned).toEqual([])
    await sim.pass(MINUTE)
    expect(sim.office.view().halted).toBe('')
    expect(sim.woke('orders')).toEqual(['m1'])
    expect(sim.open()).toEqual([])
  })
})

describe('compaction (PROTOCOL 6 Obligations 3)', () => {
  test('after a done order, a member whose context grew more than compactAboveTokens gets one compaction run; the baseline is what it leaves; it is not repeated for that order', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })
    const seat = (name: string) => sim.host().seats[name]
    const grown = (name: string): number => (seat(name)?.contextTokens ?? 0) - (seat(name)?.baseline ?? 0)

    sim.script('orders', async run => {
      // Reading the code fills the conversation.
      run.work({ ms: 5 * MINUTE, tokens: 40_000 })
      await diligent(run)
    })
    sim.script('payments', async run => {
      if (has(run, 'notice')) expect(await run.send({ kind: 'ask', to: 'orders', text: 'Which currency do you price in?' })).toStartWith('sent #pa2 to orders')

      await diligent(run)
    })
    await feature(sim, ['orders', 'payments'])

    // One compaction, after the run that reported done had ended, in the member's own conversation.
    expect(sim.compactions).toEqual(['orders'])
    expect(sim.trace.indexOf('compact orders')).toBeGreaterThan(sim.trace.indexOf('end orders'))
    expect(sim.sys.spawned.filter(req => req.input.includes('"/compact ')).map(req => `${req.env.CREW_SEAT} ${req.argv.includes('--resume')}`)).toEqual(['orders true'])
    expect(seat('orders')).toMatchObject({ runs: 1, baseline: 0, doneOrder: 'm1', compactedFor: 'm1', attempts: 0 })
    // What is left: the 3,000 the engine counts as kept (the messages alone) and what the conversation weighed at its
    // first request (9,400 and the frame).
    expect(seat('orders')?.contextTokens).toBeGreaterThan(12_400)
    expect(seat('orders')?.contextTokens).toBeLessThan(13_400)
    // payments finished an order too, but its conversation hardly grew.
    expect(seat('payments')).toMatchObject({ runs: 1, doneOrder: 'm2' })
    expect(seat('payments')?.compactedFor).toBeUndefined()
    expect(grown('payments')).toBeLessThan(30_000)
    // PROTOCOL 10 Spend: a compaction is a run, and its price is the seat's (0.01 for the order, 0.02 for the summary).
    expect(cents(seat('orders')?.costUsd)).toBe(3)
    expect(cents(sim.host().works['W-1']?.costUsd)).toBe(2)

    // The conversation grows again while it answers a colleague, but no order was finished: nothing is compacted.
    await wake(sim, 'payments', 'Ask orders which currency they price in.')
    await sim.settle()
    expect(sim.woke('orders')).toEqual(['m1', 'pa2'])
    expect(grown('orders')).toBeGreaterThan(30_000)
    expect(sim.compactions).toEqual(['orders'])

    // The next finished order is compacted for again.
    await sim.boss(async manager => {
      expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'One more endpoint.' })).toStartWith('sent #m3 to orders')
    })
    expect(sim.compactions).toEqual(['orders', 'orders'])
    expect(seat('orders')).toMatchObject({ runs: 3, baseline: 0, doneOrder: 'm3', compactedFor: 'm3' })
    // The first request after the first compaction weighed what that one left: it is counted once more (the high side).
    expect(seat('orders')?.contextTokens).toBeGreaterThan(15_400)
    expect(seat('orders')?.contextTokens).toBeLessThan(17_400)
    expect(sim.open()).toEqual([])
  })

  test('a compaction that fails is logged and dropped: no retry, no attempt counted, nobody told', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.knobs.compactFails = true
    sim.script('orders', async run => {
      run.work({ tokens: 40_000 })
      await diligent(run)
    })
    await feature(sim, ['orders'])
    await sim.pass(10 * MINUTE)

    expect(sim.compactions).toEqual(['orders'])
    expect(sim.host().seats.orders).toMatchObject({ runs: 1, attempts: 0, compactedFor: 'm1' })
    expect(sim.host().seats.orders?.lastError).toBeUndefined()
    expect((sim.host().seats.orders?.contextTokens ?? 0) - (sim.host().seats.orders?.baseline ?? 0)).toBeGreaterThan(30_000)
    expect(sim.sys.logs).toContain('compaction of orders failed: Compaction failed: the summary request was refused')
    expect(sim.shown.toasts).toEqual([])
    expect(sim.row('orders')).toMatchObject({ phase: 'idle' })
  })

  test('a compaction takes one of the maxParallel places, and a member with mail is run, not compacted', async () => {
    const sim = await simOf({ members: ['orders', 'payments'], policy: { maxParallel: 1 } })

    sim.script('orders', async run => {
      run.work({ tokens: 40_000 })
      await diligent(run)
    })
    sim.script('payments', diligent)
    await feature(sim, ['orders', 'payments'])

    // One place: orders ran, then payments (it had mail), and only then the compaction of orders.
    expect(sim.peak).toBe(1)
    expect(sim.trace.filter(step => !step.startsWith('manager'))).toEqual(['run orders m1', 'end orders', 'run payments m2', 'end payments', 'compact orders'])
  })
})

describe('the boss’s prompt carries held mail (PROTOCOL 6 Manager delivery)', () => {
  const OWED = 'waiting on you: #pa1 escalate from payments'

  /** orders has reported done; payments escalated and waits for the manager, so its order is open and the report is held. */
  async function held(): Promise<Sim> {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('orders', async run => {
      await sim.until(() => sim.handed.length > 0, 'the escalation reaches the manager')
      await diligent(run)
    })
    sim.script('payments', async run => {
      if (has(run, 'order')) expect(await run.send({ kind: 'escalate', category: 'scope', text: 'Refunds too, or charges only?' })).toStartWith('sent #pa1 to manager')
      if (has(run, 'reply')) expect(await run.send({ kind: 'report', status: 'done', text: 'Charges only.' })).toStartWith('sent #pa2 to manager')
    })
    await feature(sim, ['orders', 'payments'])
    // The manager's model read the escalation and did not answer it; the done report came in afterwards.
    expect(sim.handed.map(one => one.ids)).toEqual([['pa1']])
    expect(sim.pending('manager')).toEqual(['or1'])

    return sim
  }

  // The first block: the line the protocol gives it, then the held report as a frame shows a message.
  const carries = (block: string | undefined): void => {
    expect(block).toStartWith('Team mail the boss has not seen; their message does not answer it.\n\n#or1 report from orders · W-1')
    expect(block).toEndWith('\n  Did what m1 asked.')
  }

  test('entered(): what rode the prompt is delivered and is not handed over again; items the manager owes are listed', async () => {
    const sim = await held()
    const blocks = await sim.boss(async manager => {
      // PROTOCOL 6: an item addressed to the manager is never nudged or answered for it; the boss's prompt lists it.
      expect(await manager.send({ kind: 'reply', re: 'pa1', text: 'Charges only.' })).toStartWith('sent #m3 to payments')
    })

    expect(blocks).toHaveLength(2)
    carries(blocks[0])
    expect(blocks[1]).toBe(OWED)
    // payments went on and reported; only that report was handed over.
    expect(sim.handed.map(one => one.ids)).toEqual([['pa1'], ['pa2']])
    expect(sim.pending('manager')).toEqual([])
    expect(sim.open()).toEqual([])
    // With nothing held and nothing owed a prompt carries nothing (the manager rules are in the system prompt).
    expect(await sim.boss()).toEqual([])
  })

  test('a prompt of the boss that carries no mail does not let go of what the office is handing over at that moment: nothing reaches the manager twice', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })
    const slow = latch()

    sim.script('payments', async run => {
      if (has(run, 'order')) expect(await run.send({ kind: 'escalate', category: 'scope', text: 'Refunds too, or charges only?' })).toStartWith('sent #pa1 to manager')
    })
    sim.script('orders', async run => {
      await sim.until(() => sim.handed.length > 0, 'the escalation reaches the manager')
      // From here on the engine takes its time with a prompt of the office.
      sim.knobs.mailGate = slow.opened
      expect(await run.send({ kind: 'report', status: 'blocked', text: 'No sandbox key.' })).toStartWith('sent #or1 to manager')
    })
    await feature(sim, ['orders', 'payments'])
    // The blocked report is on its way to the manager's model: handed over, not yet taken.
    expect(sim.handed.map(one => one.ids)).toEqual([['pa1'], ['or1']])
    expect(sim.office.input().runtime.submitting).toEqual(['or1'])

    // The boss types a prompt in that moment. Nothing may ride it, but an escalation waits on the manager.
    const riding = await sim.office.bossContext()

    expect(riding.blocks).toEqual(['waiting on you: #pa1 escalate from payments'])
    expect(sim.office.input().runtime.submitting).toEqual(['or1'])
    sim.office.kick()
    await sim.rest()
    riding.entered()
    sim.office.kick()
    await sim.rest()
    expect(sim.handed.map(one => one.ids)).toEqual([['pa1'], ['or1']])

    slow.open()
    sim.knobs.mailGate = undefined
    await sim.settle()
    expect(sim.handed.map(one => one.ids)).toEqual([['pa1'], ['or1']])
    expect(sim.pending('manager')).toEqual([])
    expect(sim.office.input().runtime.submitting).toEqual([])
  })

  test('dropped(): the mail stays held; while a prompt has it, the scheduler does not hand it over too', async () => {
    const sim = await held()
    const riding = await sim.office.bossContext()

    carries(riding.blocks[0])
    expect(riding.blocks[1]).toBe(OWED)
    // While the prompt is on its way in, the held report falls due (payments is paused: nothing more is expected).
    expect(await sim.office.pause('payments', true)).toBe('payments: paused')
    sim.sys.clock.now += 5 * SECOND
    sim.office.kick()
    await sim.rest()
    expect(sim.handed.map(one => one.ids)).toEqual([['pa1']])

    // The engine dropped the prompt (a hook above refused it): nothing was read.
    riding.dropped()
    expect(sim.pending('manager')).toEqual(['or1'])
    await sim.tick(5 * SECOND)
    expect(sim.handed.map(one => one.ids)).toEqual([['pa1'], ['or1']])
    expect(sim.pending('manager')).toEqual([])
  })
})

describe('what a member knows of its colleagues (PROTOCOL 7)', () => {
  test('the directory a frame ended with is the one the member has: a card that changed while it ran comes with its next mail', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('payments', async run => {
      if (run.nth === 1) return void expect(await run.card({ purpose: 'Charges cards' })).toContain('saved')

      // Its second card is saved while orders is at work with the first one in its prompt.
      await sim.until(() => sim.runs.some(other => other.seat === 'orders'), 'orders is at work')
      expect(await run.card({ purpose: 'Charges cards and wallets' })).toContain('saved')

      return undefined
    })
    sim.script('orders', async run => {
      if (run.nth === 1) await sim.until(() => sim.host().directory === 2, 'the office notices the new card')

      await diligent(run)
    })
    await wake(sim, 'payments', 'Save your card.')
    await sim.settle()
    expect(sim.host().directory).toBe(1)

    await wake(sim, 'payments', 'You take wallets now: update your card.')
    await feature(sim, ['orders'])
    expect(frameOf(sim, 'orders', 1)).toEndWith('\n  orders — (no card yet)\n  payments — Charges cards\n  manager — plans and coordinates')
    expect(sim.host().directory).toBe(2)

    await sim.boss(async manager => {
      expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Take wallets at checkout.' })).toStartWith('sent #m2 to orders')
    })
    expect(frameOf(sim, 'orders', 2)).toEndWith('\n  orders — (no card yet)\n  payments — Charges cards and wallets\n  manager — plans and coordinates')
    // And once it has it, it is not sent again.
    await sim.boss(async manager => {
      expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'And gift cards.' })).toStartWith('sent #m3 to orders')
    })
    expect(frameOf(sim, 'orders', 3)).toBe(`[crew] 1 message\n\n#m3 order from manager · W-1\n  And gift cards.\n\n${KEEP}`)
  })
})

describe('the manager’s session (PROTOCOL 1 Lifecycle)', () => {
  test('after /clear the office goes on, and the manager’s seat follows the new session id when its next turn starts', async () => {
    const sim = await simOf({ members: ['orders'] })
    const next = 'cccccccc-0000-4000-8000-000000000000'

    sim.script('orders', diligent)
    sim.knobs.managerSession = next
    await feature(sim, ['orders'])

    expect(sim.crew().manager.sessionId).toBe(next)
    expect((JSON.parse(sim.sys.files.get(sim.paths.crew) ?? '{}') as { manager: { sessionId: string } }).manager.sessionId).toBe(next)
    expect(sim.sys.store.get(`seat:${next}`)).toEqual({ office: OFFICE, seat: 'manager' })
    expect(sim.handed.map(one => one.ids)).toEqual([['or1']])
  })
})

test('PROTOCOL 6 Failures: “sent again” marks a batch that goes again, not new mail for a seat whose cut-off run left nothing to send again', async () => {
  // The mark follows the batch, not the seat's count of failed runs: a run that was cut off after its member had
  // answered everything (here: the office restarts while the run writes its last line) leaves nothing to send again,
  // so the next new mail, whenever it comes, is not headed "(sent again: your last run was cut off)".
  const sim = await simOf({ members: ['orders'] })

  sim.script('orders', async run => {
    await diligent(run)

    if (run.nth === 1) {
      await run.seen()
      await run.stopped
    }
  })
  await feature(sim, ['orders'])
  await sim.restart()
  await sim.tick(30 * SECOND)
  // Its order was answered before the cut: nothing went again, and the report reached the manager.
  expect(sim.runs).toHaveLength(1)
  expect(sim.handed.map(one => one.ids)).toEqual([['or1']])

  await sim.boss(async manager => {
    expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'One more endpoint.' })).toStartWith('sent #m2 to orders')
  })
  expect(sim.runs).toHaveLength(2)

  expect(sim.runs[1]?.frame).toBe(`[crew] 1 message\n\n#m2 order from manager · W-1\n  One more endpoint.\n\n${KEEP}`)
})

describe('a step that fails halfway leaves nothing half done (found by the correctness review: one refused write each)', () => {
  test('the books cannot be saved as a run is picked: no seat reads "working" for good, the boss is told once, and the run starts when the disk writes again', async () => {
    const sim = await simOf({ members: ['orders'] })
    let full = false

    sim.script('orders', diligent)
    sim.knobs.diskFull = path => full && path.endsWith('host.json')
    await sim.boss(async manager => {
      expect(await manager.work({ action: 'open', title: 'checkout' })).toStartWith('W-1 opened.')
      full = true
      expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the orders part of checkout.' })).toStartWith('sent #m1')
    })
    await sim.pass(MINUTE)

    expect(sim.sys.spawned).toEqual([])
    expect(sim.row('orders').phase).not.toBe('working')
    expect(sim.shown.toasts.filter(text => text.includes('ENOSPC'))).toHaveLength(1)

    full = false
    await sim.tick(5 * SECOND)
    expect(sim.woke('orders')).toEqual(['m1'])
    expect(sim.open()).toEqual([])
  })

  test('the copy of an order cannot be written: the order is still queued and reaches its member', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', diligent)
    sim.knobs.diskFull = path => path.includes('/work/W-1/orders/')
    await feature(sim, ['orders'])

    expect(sim.woke('orders')).toEqual(['m1'])
    expect(sim.open()).toEqual([])
    expect(sim.shown.toasts.filter(text => text.includes('the copy of #m1 could not be written'))).toHaveLength(1)
  })

})

describe('a cold start (PROTOCOL 6 Member runs; found by the cost review: three hires each paid for the same 5,900 tokens)', () => {
  const TEAM = ['orders', 'payments', 'inventory']
  const started = (sim: Sim): string[] => sim.runs.map(run => run.seat)

  /** One more feature: the manager opens the nth work item and orders the whole team. */
  async function ordered(sim: Sim, nth: number): Promise<void> {
    await sim.boss(async manager => {
      expect(await manager.work({ action: 'open', title: `feature ${nth}` })).toStartWith(`W-${nth} opened.`)

      for (const name of TEAM) expect(await manager.send({ kind: 'order', to: name, work: `W-${nth}`, text: `Build the ${name} part of it.` })).toStartWith('sent #m')
    })
  }

  test('the team’s first run in an hour goes alone until the model begins to answer it; the others start then', async () => {
    const sim = await simOf({ members: TEAM })
    const thinks = latch()

    for (const name of TEAM) sim.script(name, diligent)

    sim.knobs.slowAnswer.set('orders', thinks.opened)
    await feature(sim, TEAM)

    // Three orders at once, and nothing of this team is in the provider's cache: one run writes it.
    expect(started(sim)).toEqual(['orders'])
    expect(sim.pending('payments')).toEqual(['m2'])
    expect(sim.row('payments')).toMatchObject({ phase: 'queued' })
    // The timer looks again, and holds them still: no answer has begun.
    await sim.tick(2 * SECOND)
    expect(started(sim)).toEqual(['orders'])

    thinks.open()
    await sim.settle()
    expect(started(sim)).toEqual(TEAM)
    // The other two left together, in the look the first answer asked for: one was at work when the other got its prompt.
    expect(sim.runs[2]?.beside).toContain(sim.runs[1]?.seat ?? '')
    expect(sim.open()).toEqual([])
  })

  test('a first run that gets no answer holds the others up for ten seconds, not longer', async () => {
    const sim = await simOf({ members: TEAM })

    for (const name of TEAM) sim.script(name, diligent)

    // The provider is slow today: the first request of orders is never answered.
    sim.knobs.slowAnswer.set('orders', latch().opened)
    await feature(sim, TEAM)
    await sim.tick(9 * SECOND)
    expect(started(sim)).toEqual(['orders'])
    await sim.tick(SECOND)
    expect(started(sim)).toEqual(TEAM)
  })

  test('a team that ran within the hour is not held: its orders leave together; 55 minutes after its last run the next start is a cold one again', async () => {
    const sim = await simOf({ members: TEAM })
    const gates = TEAM.map(() => latch())

    for (const name of TEAM) sim.script(name, diligent)

    await feature(sim, ['orders'])
    expect(started(sim)).toEqual(['orders'])

    // Ten minutes later: what the run of orders wrote is still there to read, so nobody waits for anybody.
    await sim.tick(10 * MINUTE)
    TEAM.forEach((name, at) => sim.knobs.slowAnswer.set(name, gates[at]?.opened ?? Promise.resolve()))
    await ordered(sim, 2)
    expect(started(sim).slice(1).sort()).toEqual([...TEAM].sort())
    for (const gate of gates) gate.open()
    await sim.settle()

    // Nobody ran for 55 minutes: the cache is taken to be gone, and the first run goes alone again.
    await sim.tick(55 * MINUTE)

    const again = latch()

    sim.knobs.slowAnswer.clear()
    sim.knobs.slowAnswer.set('orders', again.opened)
    await ordered(sim, 3)
    expect(started(sim).slice(4)).toEqual(['orders'])
    again.open()
    await sim.settle()
    expect(started(sim).slice(4).sort()).toEqual([...TEAM].sort())
  })

  test('a busy crew is not taken for a loop: twelve runs in one go, each of which makes the office look again', async () => {
    const sim = await simOf({ members: ['orders', 'payments'], policy: { workMessageBudget: 40 } })

    // orders asks six questions, one a run; payments answers each in a run of its own.
    sim.script('orders', async run => {
      if (run.nth <= 6) return void expect(await run.send({ kind: 'ask', to: 'payments', text: `Question ${run.nth}?` })).toStartWith('sent #')

      return void expect(await run.send({ kind: 'report', status: 'done', text: 'Built.' })).toStartWith('sent #')
    })
    sim.script('payments', diligent)
    await feature(sim, ['orders'])

    expect(sim.runs).toHaveLength(13)
    expect(sim.shown.toasts).toEqual([])
    expect(sim.sys.logs.filter(text => text.includes('passes in one go'))).toEqual([])
    expect(sim.open()).toEqual([])
  })
})

describe('a wake after a run that left a background task (PROTOCOL 6 Failures: "A run is finished at its `result` event")', () => {
  test('the result that closes the old task’s notification is not the run’s: the member’s answer is the one of its own turn', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('orders', () => ({ text: 'Port 4002.', costUsd: 0.02 }))
    sim.knobs.staleTask.add('orders')
    await wake(sim, 'orders', 'Which port do you listen on?')
    await sim.settle()

    // Taken at the first result, the run had cost nothing (seen with real sessions).
    expect(sim.runs.map(run => run.ended)).toEqual(['ok'])
    expect(cents(sim.host().seats.orders?.costUsd)).toBe(2)
  })

  test('an order that arrives with it is read, worked on and reported in that one run', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('orders', diligent)
    sim.knobs.staleTask.add('orders')
    await feature(sim, ['orders'])

    expect(sim.woke('orders')).toEqual(['m1'])
    expect(await wrote(sim)).toEqual([])
    expect(sim.open()).toEqual([])
    expect(sim.handed.map(one => one.ids)).toEqual([['or1']])
  })
})

describe('what a run left running (PROTOCOL 6 Leftovers)', () => {
  /** A server the member started in a run and did not stop: it carries the mark of the member's session. */
  const leaves = (sim: Sim, seat: string, pid: number): void => void sim.left.set(pid, sim.member(seat).sessionId)

  test('closing a work item ends what its members left running; a member at work, and one with an order left, keep theirs', async () => {
    const sim = await simOf({ members: ['orders', 'payments', 'inventory'] })
    const busy = latch()

    sim.script('orders', diligent)
    sim.script('payments', diligent)
    sim.script('inventory', async run => {
      await busy.opened
      await diligent(run)
    })
    await feature(sim, ['orders', 'payments'])
    leaves(sim, 'orders', 9001)
    leaves(sim, 'payments', 9002)
    leaves(sim, 'inventory', 9003)

    // A second work item: inventory is at work in it, and an order for payments waits there (payments is paused).
    expect(await sim.office.pause('payments', true)).toBe('payments: paused')
    await sim.boss(async manager => {
      expect(await manager.work({ action: 'open', title: 'refunds' })).toStartWith('W-2 opened.')
      for (const name of ['inventory', 'payments']) expect(await manager.send({ kind: 'order', to: name, work: 'W-2', text: 'Build your part of refunds.' })).toStartWith('sent #m')
    })
    expect(sim.row('inventory')).toMatchObject({ phase: 'working' })

    expect(await sim.office.close('W-1')).toBe('W-1 closed')
    await sim.rest()
    // Only orders is done with everything. The run of inventory itself carries the mark too, and is left alone.
    expect(sim.ended).toEqual([9001])

    expect(await sim.office.pause('payments', false)).toBe('payments: resumed')
    busy.open()
    await sim.settle()
    expect(await sim.office.close('W-2')).toBe('W-2 closed')
    await sim.rest()
    expect([...sim.ended].sort()).toEqual([9001, 9002, 9003])
    expect(sim.runs.every(run => run.ended === 'ok')).toBe(true)
  })

  test('stop and fire end the member’s run and what it left running; nothing of a colleague’s', async () => {
    const sim = await simOf({ members: ['orders', 'payments', 'inventory'] })

    leaves(sim, 'orders', 9001)
    leaves(sim, 'payments', 9002)
    leaves(sim, 'inventory', 9003)

    expect(await sim.office.halt('orders')).toBe('orders: stopped and paused')
    await sim.rest()
    expect(sim.ended).toEqual([9001])

    expect(await fire(sim.office, 'payments')).toBe('payments was let go · its files are deleted · its conversation stays with yours of /code/payments')
    await sim.rest()
    expect(sim.ended).toEqual([9001, 9002])
    expect([...sim.left.keys()]).toEqual([9003])
  })

  test('the office that stops takes with it what its members started; an office that only watched ends nothing', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    // A run that does not end by itself.
    sim.script('orders', run => run.stopped)
    await feature(sim, ['orders'])
    leaves(sim, 'payments', 9002)
    expect(sim.row('orders')).toMatchObject({ phase: 'working' })

    // A second terminal on the same folder: the first office holds it, this one shows the team.
    const second = await sim.another('another-session:1')

    expect(second.office.view().halted).toBe(OTHER)
    second.office.stop()
    await sim.rest()
    // The runs carry the same marks whoever looks: closing the terminal that only watched must not end them.
    expect(sim.ended).toEqual([])
    expect(sim.runs[0]?.ended).toBe('running')

    sim.office.stop()
    await sim.rest()
    expect(sim.runs[0]?.ended).toBe('stopped')
    expect(sim.ended).toContain(9002)
  })
})

describe('one manager turn right after another (PROTOCOL 5 step 4; found by the correctness review)', () => {
  test('what the turn that ended wrote leaves, also when the next turn has already started: a member is not kept waiting through it', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', diligent)

    // Turn 1: the manager opens the work and orders. A prompt the boss had queued starts turn 2 in the same moment.
    sim.office.turnStart('boss')
    expect(await sim.office.work({ action: 'open', title: 'checkout' })).toStartWith('W-1 opened.')
    expect(await sim.office.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the orders part of checkout.' })).toStartWith('sent #m1')
    sim.office.turnEnd()
    sim.office.turnStart('boss')

    // Turn 2 is still going: the order of turn 1 has left and its member has run.
    await sim.until(() => sim.runs.length === 1, 'the order of the turn that ended reaches its member while the next turn runs')
    expect(sim.woke('orders')).toEqual(['m1'])

    // What turn 2 writes waits for turn 2 to end.
    expect(await sim.office.send({ kind: 'tell', to: 'orders', work: 'W-1', text: 'Prices are in cents.' })).toStartWith('sent #m2')
    await sim.tick(5 * SECOND)
    expect(sim.pending('orders')).toEqual([])
    sim.office.turnEnd()
    await sim.tick(SECOND)
    expect(sim.pending('orders')).toEqual(['m2'])
  })
})
