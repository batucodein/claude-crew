import { describe, expect, test } from 'claude-code/testing'

import { MANAGER } from '../src/core/types'
import type { WindowLine } from '../src/core/types'
import { loadHost, readSpend } from '../src/io/office'
import { appendWindow, writeBeat } from '../src/io/window'
import { HOME, MINUTE, OFFICE, SECOND, latch, simOf as wired } from './helpers/sim'
import type { MemberRun, Sim } from './helpers/sim'
import { wake } from './helpers/wake'

// The controls in the office (design E10 to E13, and the `/clear` of E20), with the real office on the machine in
// memory (tests/helpers/sim.ts). The pure rules are in tests/controls.test.ts; the typed commands and the manager's
// own compaction (the wiring's side) in tests/register.test.tsx.

const simOf = (init: Parameters<typeof wired>[0] = {}): Promise<Sim> => wired({ ...init, readings: false })

const SCRIPT = `${OFFICE}/.crew/open/orders.command`
const TYPED = 'cccccccc-0000-4000-8000-000000000000'

/** The machine is a Mac and `chmod` works: a member's window script can be written. A terminal start is on record. */
function machine(sim: Sim): string[][] {
  const ran: string[][] = []

  sim.knobs.exec = argv => {
    if (argv[0] === 'uname') return { code: 0, stdout: 'Darwin 25.2.0\n', stderr: '' }
    if (argv[0] === 'chmod') return { code: 0, stdout: '', stderr: '' }
    if (argv[0] === 'claude' || argv[0] === 'git' || argv[0] === 'ps' || argv[0] === 'kill' || argv.includes('--version') || argv.includes('agents')) return undefined

    ran.push(argv)

    return { code: 0, stdout: '', stderr: '' }
  }

  return ran
}

/** The member's own session reports: it has the role under this conversation, and it is open. */
const beats = (sim: Sim, seat: string, sessionId = sim.member(seat).sessionId): Promise<void> => writeBeat(sim.sys, OFFICE, seat, { sessionId, at: sim.sys.clock.now, open: true })

/** A turn of the boss in the member's window ended: its line, as the session writes it. */
const turnOf = (sim: Sim, seat: string, more: Partial<WindowLine> = {}): Promise<WindowLine> =>
  appendWindow(sim.sys, OFFICE, seat, { ts: sim.sys.clock.now, sessionId: sim.member(seat).sessionId, usd: 0.1, total: 0.1, in: 100, out: 20, model: 'claude-sonnet-5', context: 30_000, window: 200_000, changed: false, text: 'Done.', branch: '', commit: '', files: null, ...more })

const cents = (usd: number | undefined): number => Math.round((usd ?? 0) * 100)

async function booked(sim: Sim): Promise<string[]> {
  const read = await readSpend(sim.sys, OFFICE, '2026-11')

  if ('unreadable' in read) throw new Error(`${read.unreadable} cannot be read`)

  return read.lines.map(line => `${line.seat} ${line.kind} ${cents(line.usd)}`)
}

/** What is on disk: the books a member's own window reads. */
async function onDisk(sim: Sim): Promise<string[]> {
  const got = await loadHost(sim.sys, OFFICE)

  if (got.state !== 'ok') throw new Error('no host.json')

  return got.host.compacting
}

const has = (run: MemberRun, kind: string): boolean => run.mail.some(one => one.kind === kind)
const frameOf = (sim: Sim, seat: string, nth: number): string => sim.runs.find(run => run.seat === seat && run.nth === nth)?.frame ?? ''
const starts = (sim: Sim, seat: string): string[] => sim.sys.spawned.filter(req => req.env.CREW_SEAT === seat).map(req => (req.argv.includes('--session-id') ? '--session-id' : '--resume'))
const said = (sim: Sim, line: string): boolean[] => [sim.shown.toasts.includes(line), sim.shown.lines.includes(line)]
const moves = (sim: Sim): string[] => sim.trace.filter(step => !step.startsWith('manager'))

describe('compact now (E10): Office.compact', () => {
  test('a member at rest: `compacting`; its conversation is compacted in a run of its own, the boss is told the outcome, the price is the seat’s', async () => {
    const sim = await simOf({ members: ['orders'] })

    expect(await sim.office.compact('orders')).toBe('orders: compacting')
    await sim.settle()

    expect(sim.compactions).toEqual(['orders'])
    expect(sim.sys.spawned.map(req => [req.input.includes('"/compact '), req.argv.includes('--resume')])).toEqual([[true, true]])
    // 3,000 tokens of the 200k the engine compacts the member at: the engine's own count, for a seat that never ran
    // (the books have no first request of its conversation to add).
    expect(said(sim, 'orders: compacted, 2%')).toEqual([true, true])
    expect(sim.office.input().runtime.compactAsked).toEqual({})
    expect(sim.host().seats.orders).toMatchObject({ contextTokens: 3000, baseline: 0, attempts: 0 })
    expect(await booked(sim)).toEqual(['orders compact 2'])

    // Asked once, compacted once.
    await sim.pass(MINUTE)
    expect(sim.compactions).toEqual(['orders'])
  })

  test('a member at work: `compacts when its run ends`, and it is compacted before the mail that waits is read', async () => {
    const sim = await simOf({ members: ['orders'] })
    const gate = latch()

    sim.script('orders', async run => void (run.nth === 1 && (await gate.opened)))
    await wake(sim, 'orders')
    await sim.until(() => sim.sys.spawned.length === 1, 'the run of orders')

    expect(await sim.office.compact('orders')).toBe('orders: compacts when its run ends')
    await wake(sim, 'orders', 'And this.')
    gate.open()
    await sim.settle()

    expect(moves(sim)).toEqual(['run orders o1', 'end orders', 'compact orders', 'run orders o2', 'end orders'])
    // The 3,000 the engine counts as kept and the head of the conversation would be more than it weighed: what it weighed.
    expect(said(sim, 'orders: compacted, 5%')).toEqual([true, true])
  })

  test('what the engine counts as kept is the messages alone: the books add what the conversation weighed at its first request, and never say more than it weighed before', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    // A run that fills the conversation. Its first request is the baseline: the system prompt, the tools, the frame.
    sim.script('orders', run => run.work({ tokens: 60_000 }))
    await wake(sim, 'orders')
    await sim.settle()

    const head = sim.host().seats.orders?.baseline ?? 0

    expect(head).toBeGreaterThan(9000)
    expect(await sim.office.compact('orders')).toBe('orders: compacting')
    await sim.settle()
    // The engine says 3,000 (`post_tokens`); the next request will carry the head again.
    expect(sim.host().seats.orders).toMatchObject({ contextTokens: 3000 + head, baseline: 0 })
    expect(said(sim, `orders: compacted, ${Math.round(((3000 + head) / 200_000) * 100)}%`)).toEqual([true, true])

    // A conversation that holds little more than its head: the sum would be more than it weighed before.
    await wake(sim, 'payments')
    await sim.settle()

    const before = sim.host().seats.payments?.contextTokens ?? 0

    expect(before).toBeLessThan(3000 + (sim.host().seats.payments?.baseline ?? 0))
    expect(await sim.office.compact('payments')).toBe('payments: compacting')
    await sim.settle()
    expect(sim.host().seats.payments?.contextTokens).toBeLessThanOrEqual(before + 40)
    expect(sim.host().seats.payments?.contextTokens).toBeGreaterThan(3000)
  })

  test('a paused member is compacted all the same', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.pause('orders', true)
    expect(await sim.office.compact('orders')).toBe('orders: compacting')
    await sim.settle()
    expect(sim.compactions).toEqual(['orders'])
    expect(sim.member('orders').paused).toBe(true)
  })

  test('`stop` takes the request back: a compaction he asked for is not started after he stopped the seat', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => void (await run.stopped))
    await wake(sim, 'orders')
    await sim.until(() => sim.sys.spawned.length === 1, 'the run of orders')
    expect(await sim.office.compact('orders')).toBe('orders: compacts when its run ends')
    expect(await sim.office.halt('orders')).toBe('orders: stopped and paused')
    await sim.settle()
    await sim.pass(MINUTE)

    expect(sim.office.input().runtime.compactAsked).toEqual({})
    expect(sim.compactions).toEqual([])
  })

  test('the answers that set no mark: nobody of that name, nothing to compact, its window, its limit, a hold', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    machine(sim)
    expect(await sim.office.compact('billing')).toBe('no member billing')

    // A hire that has not run yet (no session can be checked, so nobody is started).
    sim.knobs.agentsDown = true
    expect(await sim.office.hire({ custom: true, name: 'backlog', job: 'Keep the backlog in order.', cwd: HOME })).toStartWith('hired backlog')
    expect(await sim.office.compact('backlog')).toBe('backlog has nothing to compact')
    sim.knobs.agentsDown = false

    await beats(sim, 'orders')
    await sim.tick(5 * SECOND)
    expect(await sim.office.compact('orders')).toBe('orders is open in a window: type /compact there')

    await sim.office.limit('payments', '1')
    sim.script('payments', () => ({ costUsd: 1.2 }))
    await wake(sim, 'payments')
    await sim.settle()
    expect(sim.row('payments').note).toBe('limit reached ($1.00)')
    expect(await sim.office.compact('payments')).toBe('payments: limit reached ($1.00). Raise it: /crew limit payments <usd>')

    await sim.office.limit('payments', 'none')
    sim.knobs.noMod.add('payments')
    await wake(sim, 'payments')
    await sim.settle()
    expect(sim.host().seats.payments?.hold).toBeDefined()
    expect(await sim.office.compact('payments')).toBe(`payments cannot run: ${sim.host().seats.payments?.hold ?? ''}`)

    expect(sim.office.input().runtime.compactAsked).toEqual({})
    await sim.settle()
    expect(sim.compactions).toEqual([])
  })

  test('a compaction that fails: the boss is told why, and nothing is tried again', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.knobs.compactFails = true
    expect(await sim.office.compact('orders')).toBe('orders: compacting')
    await sim.settle()

    expect(said(sim, 'orders: not compacted: Compaction failed: the summary request was refused')).toEqual([true, true])
    expect(sim.host().seats.orders).toMatchObject({ attempts: 0 })
    await sim.pass(MINUTE)
    expect(sim.compactions).toEqual(['orders'])
  })

  test('a conversation that turns out to be lost while the mark waits: the mark goes, the boss is told, and the seat runs', async () => {
    const sim = await simOf({ members: ['orders'] })
    let answer: Promise<string> | undefined

    // The transcript is gone, and he presses while the run that will find that out is being started.
    sim.forget('orders')
    sim.knobs.onAgents = () => void (answer ??= sim.office.compact('orders'))
    await wake(sim, 'orders')
    await sim.settle()

    expect(await answer).toBe('orders: compacts when its run ends')
    expect(starts(sim, 'orders')).toEqual(['--resume', '--session-id'])
    expect(sim.compactions).toEqual([])
    expect(sim.office.input().runtime.compactAsked).toEqual({})
    expect(sim.shown.lines.filter(line => line.startsWith('orders: not compacted: No conversation found'))).toHaveLength(1)
    expect(sim.pending('orders')).toEqual([])
  })
})

describe('the seats a compaction is running for (`host.compacting`)', () => {
  test('in the books on disk while it runs, with the row at work; gone when it is settled', async () => {
    const sim = await simOf({ members: ['orders'] })
    const gate = latch()

    sim.knobs.compactGate = gate.opened
    expect(await sim.office.compact('orders')).toBe('orders: compacting')
    await sim.until(() => sim.compactions.length === 1, 'the compaction of orders')

    expect(await onDisk(sim)).toEqual(['orders'])
    expect(sim.row('orders')).toMatchObject({ phase: 'working', note: 'compacting', canOpen: false })

    gate.open()
    await sim.settle()
    expect(await onDisk(sim)).toEqual([])
    expect(sim.compactions).toEqual(['orders'])
  })

  test('an office that starts drops what the one before it left: that compaction ended with its office', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.knobs.compactGate = latch().opened
    await sim.office.compact('orders')
    await sim.until(() => sim.compactions.length === 1, 'the compaction of orders')
    expect(await onDisk(sim)).toEqual(['orders'])

    sim.knobs.compactGate = undefined
    await sim.restart()
    expect(await onDisk(sim)).toEqual([])
    expect(sim.row('orders')).toMatchObject({ phase: 'idle', canOpen: true })
    expect(sim.host().seats.orders?.attempts ?? 0).toBe(0)
  })
})

describe('compact at (E11): /crew set <name> compactat=<n|default>', () => {
  test('a member’s value is kept in crew.json, and the answer names it', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim)
    expect(await sim.office.set('orders', ['compactat=40'])).toBe('orders: compact at 40%')
    expect(sim.member('orders').settings).toEqual({ compactAt: 40 })
    expect(sim.sys.files.get(`${OFFICE}/crew.json`)).toContain('"compactAt": 40')
    expect(sim.row('orders').compactAt).toBe(40)
    expect(await sim.office.set('orders', ['model=opus', 'compactat=60'])).toBe('orders: opus·medium from its next wake · compact at 60%')
    expect(await sim.office.set('orders', ['compactat=default'])).toBe('orders: compact at default')
    expect(sim.member('orders').settings).toEqual({ model: 'opus' })
    expect(await sim.office.set('orders', ['compactat=5'])).toBe('compactAt is a whole percentage from 10 to 95, or default.')
    expect(sim.compactions).toEqual([])
  })

  test('a value at or below the current percentage also asks for a compaction, once', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim)
    // A run that leaves the conversation at about 35% of the 200k the engine compacts at.
    sim.script('orders', run => run.work({ tokens: 60_000 }))
    await wake(sim, 'orders')
    await sim.settle()
    expect(sim.row('orders').contextPercent).toBe(35)

    expect(await sim.office.set('orders', ['compactat=60'])).toBe('orders: compact at 60%')
    await sim.settle()
    expect(sim.compactions).toEqual([])

    expect(await sim.office.set('orders', ['compactat=35'])).toBe('orders: compact at 35%')
    await sim.settle()
    expect(sim.compactions).toEqual(['orders'])
    // 3,000 kept messages and the 9,400 and some the conversation weighed at its first request.
    expect(said(sim, 'orders: compacted, 6%')).toEqual([true, true])
    await sim.pass(MINUTE)
    expect(sim.compactions).toEqual(['orders'])
  })

  test('the manager’s: `crew.manager.compactAt`, and whether its commands ask; it has no other setting here', async () => {
    const sim = await simOf({ members: ['orders'] })

    expect(await sim.office.set(MANAGER, ['compactat=60'])).toBe('manager: compact at 60%')
    expect(sim.crew().manager.compactAt).toBe(60)
    expect(sim.row(MANAGER).compactAt).toBe(60)
    expect(await sim.office.set(MANAGER, ['compactat=default'])).toBe('manager: compact at default')
    expect(sim.crew().manager.compactAt).toBeUndefined()
    expect(await sim.office.set(MANAGER, ['ask=off'])).toBe('manager: ask off · fire, clear, uninstruct, drop, back, allow, limit and budget still ask')
    expect([sim.crew().manager.ask, sim.row(MANAGER).asks]).toEqual([false, false])
    expect(await sim.office.set(MANAGER, ['ask=on'])).toBe('manager: ask on')
    expect([sim.crew().manager.ask, sim.row(MANAGER).asks]).toEqual([undefined, true])

    const before = JSON.stringify(sim.crew())

    expect(await sim.office.set(MANAGER, ['model=opus'])).toBe('nothing set: the manager takes compactat= and ask= · its spend limit: /crew limit manager <usd|none>')
    expect(await sim.office.set(MANAGER, ['compactat=40', 'paused=true'])).toStartWith('nothing set: ')
    expect(await sim.office.set('orders', ['ask=off', 'compactat=40'])).toBe("ask is the manager's: /crew set manager ask=on|off")
    expect(JSON.stringify(sim.crew())).toBe(before)
  })
})

describe('clear (E12): Office.clear', () => {
  /** `orders` holds an order it reported `partial` on and has read an ask of payments it did not answer; it is paused, so nobody nudges it. */
  async function busy(): Promise<Sim> {
    const sim = await simOf({ members: ['orders', 'payments'] })

    machine(sim)
    sim.script('orders', async run => {
      if (run.nth === 1) expect(await run.send({ kind: 'report', status: 'partial', text: 'The endpoint is in, the webhook is not.' })).toStartWith('sent #or1 to manager')
      if (run.nth === 2) expect(await sim.office.pause('orders', true)).toBe('orders: paused')
      if (run.nth === 3) expect(await run.send({ kind: 'reply', re: 'pa1', text: 'EUR.' })).toStartWith('sent #')
    })
    sim.script('payments', async run => {
      if (has(run, 'notice')) expect(await run.send({ kind: 'ask', to: 'orders', text: 'Which currency do you price in?' })).toStartWith('sent #pa1 to orders')
    })
    await sim.boss(async manager => {
      expect(await manager.work({ action: 'open', title: 'checkout' })).toStartWith('W-1 opened.')
      await sim.sys.write(`${OFFICE}/work/W-1/contracts/orders.md`, 'POST /orders returns 201 with the order id.\n')
      expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the checkout endpoint.', attach: ['work/W-1/contracts/orders.md'] })).toStartWith('sent #m1 to orders')
    })
    await wake(sim, 'payments', 'Ask orders which currency they price in.')
    await sim.settle()
    expect(sim.runs.filter(run => run.seat === 'orders')).toHaveLength(2)
    expect(sim.open()).toEqual(['m1', 'pa1'])

    return sim
  }

  test('a new conversation: a new session id that never ran, its registry row and none for the old one, a new window script, the seat’s figures at zero; a pause stays', async () => {
    const sim = await busy()
    const old = sim.member('orders').sessionId

    sim.left.set(4242, old)
    expect(sim.host().seats.orders?.contextTokens).toBeGreaterThan(0)

    expect(await sim.office.clear('orders')).toBe('orders: cleared')
    await sim.settle()

    const now = sim.member('orders').sessionId

    expect(now).not.toBe(old)
    expect(now).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/)
    expect(sim.member('orders')).toMatchObject({ started: false, paused: true })
    expect(sim.sys.store.get(`seat:${now}`)).toEqual({ office: OFFICE, seat: 'orders' })
    expect(sim.sys.store.has(`seat:${old}`)).toBe(false)
    expect(sim.sys.files.get(SCRIPT)).toContain(now)
    expect(sim.sys.files.get(SCRIPT)).not.toContain(old)
    expect(sim.host().seats.orders).toMatchObject({ runs: 2, contextTokens: 0, baseline: 0, directorySeen: 0, sessionUsd: 0, fresh: false, cleared: true, attempts: 0 })
    // What the old conversation left running is ended.
    expect(sim.ended).toEqual([4242])
    // Nothing of the books is touched: the order and the ask are still open to it.
    expect(sim.open()).toEqual(['m1', 'pa1'])
    expect(await sim.office.compact('orders')).toBe('orders has nothing to compact')
  })

  test('the first frame after it is headed like a lost conversation: every open order with its attachments and every ask it had read and not answered, with its text; `cleared` leaves with that run', async () => {
    const sim = await busy()

    expect(await sim.office.clear('orders')).toBe('orders: cleared')
    expect(await sim.office.pause('orders', false)).toBe('orders: resumed')
    await sim.settle()

    const first = frameOf(sim, 'orders', 3)

    expect(starts(sim, 'orders')).toEqual(['--resume', '--resume', '--session-id'])
    expect(sim.sys.spawned.filter(req => req.env.CREW_SEAT === 'orders').at(-1)?.argv).toContain(sim.member('orders').sessionId)
    // G10: what the cleared conversation left stands before the head and its open orders.
    expect(first).toStartWith('[crew] left by your last conversation (2026-11-10)\n  task     W-1 Build the checkout endpoint.\n  last     ok\n  changed  0 files · main · fef4adb\n\n[crew] your earlier conversation is gone; re-read .crew/SERVICE.md. Your open orders:\n\n')
    expect(first).toContain('\n\n#m1 order from manager · W-1\n  Build the checkout endpoint.\n--- file work/W-1/contracts/orders.md\n  POST /orders returns 201 with the order id.\n\n')
    expect(first).toContain('\n\n#pa1 ask from payments — answer with send kind=reply re=pa1\n  Which currency do you price in?\n\n[crew] 1 message\n\n')
    expect(first).toContain('\n\n[crew] directory\n')
    expect(sim.host().seats.orders).toMatchObject({ runs: 3, fresh: false })
    expect(sim.host().seats.orders?.cleared).toBeUndefined()
    expect(sim.member('orders').started).toBe(true)
    expect(sim.open()).toEqual(['m1'])

    // Its next frame is a frame like any other.
    await wake(sim, 'orders')
    await sim.settle()
    expect(frameOf(sim, 'orders', 4)).toStartWith('[crew] 1 message')
  })

  test('`cleared` leaves only where a run succeeded: a first run that fails is headed again', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim)
    expect(await sim.office.clear('orders')).toBe('orders: cleared')
    sim.script('orders', run => (run.nth === 1 ? { fail: { stderr: 'boom' } } : undefined))
    await wake(sim, 'orders')
    await sim.settle()
    expect(sim.host().seats.orders).toMatchObject({ attempts: 1, cleared: true })

    // The wait over, the mail goes again: to a conversation that still has not been told what is open.
    await sim.pass(MINUTE)
    expect(frameOf(sim, 'orders', 2)).toStartWith('[crew] your earlier conversation is gone; re-read .crew/SERVICE.md\n\n[crew] 1 message (sent again: your last run was cut off)')
    expect(sim.host().seats.orders?.cleared).toBeUndefined()
  })

  test('it drops the seat’s hold, its failed attempts and its wait, and what the compaction rules remember', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim)
    sim.knobs.noMod.add('orders')
    await wake(sim, 'orders')
    await sim.settle()
    expect(sim.row('orders')).toMatchObject({ phase: 'needs you', action: 'retry' })

    sim.knobs.noMod.clear()
    expect(await sim.office.clear('orders')).toBe('orders: cleared')
    await sim.settle()

    // Not held any more: the mail that waited is read, in the new conversation.
    expect(sim.host().seats.orders?.hold).toBeUndefined()
    expect(sim.host().seats.orders).toMatchObject({ attempts: 0, runs: 1 })
    expect(sim.host().seats.orders?.doneOrder).toBeUndefined()
    expect(sim.row('orders')).toMatchObject({ phase: 'idle', action: 'pause' })
    expect(sim.shown.lines.some(line => line.startsWith('orders: not compacted'))).toBe(false)
  })

  test('refused: nobody of that name, a seat at work, its window open or opening, its session open in a terminal', async () => {
    const sim = await simOf({ members: ['orders', 'payments', 'inventory'] })
    const gate = latch()

    machine(sim)
    expect(await sim.office.clear('billing')).toBe('no member billing')

    sim.script('orders', async () => void (await gate.opened))
    await wake(sim, 'orders')
    await sim.until(() => sim.sys.spawned.length === 1, 'the run of orders')
    expect(await sim.office.clear('orders')).toBe('orders is working')
    gate.open()
    await sim.settle()

    // A window that reported a moment ago: known before the office's next look.
    await beats(sim, 'orders')
    expect(await sim.office.clear('orders')).toBe('orders: its window is open')

    expect(await sim.office.open('payments')).toBe('payments: opening its window')
    expect(await sim.office.clear('payments')).toBe('payments: its window is opening')

    // A session somebody opened by hand, without the mod: it keeps no beat.
    sim.elsewhere.add(sim.member('inventory').sessionId)
    expect(await sim.office.clear('inventory')).toBe('inventory is open in a terminal')

    expect(['orders', 'payments', 'inventory'].map(name => sim.host().seats[name]?.cleared)).toEqual([undefined, undefined, undefined])
  })
})

describe('a `/clear` typed in a member’s own window is followed (E20)', () => {
  test('a fresh beat under another conversation: the seat takes that id as a clear gives one, and the boss is told once', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim)

    const old = sim.member('orders').sessionId

    await sim.office.set('orders', ['effort=low'])
    await beats(sim, 'orders')
    await sim.tick(5 * SECOND)
    expect(sim.row('orders')).toMatchObject({ phase: 'elsewhere', note: 'window open' })
    expect(sim.member('orders').sessionId).toBe(old)

    // He types /clear there: the session keeps its role, and its beat carries the new id.
    await beats(sim, 'orders', TYPED)
    await sim.tick(5 * SECOND)

    expect(sim.member('orders')).toMatchObject({ sessionId: TYPED, started: false })
    expect(said(sim, 'orders: cleared in its window')).toEqual([true, true])
    expect(sim.sys.store.get(`seat:${TYPED}`)).toEqual({ office: OFFICE, seat: 'orders' })
    expect(sim.sys.store.has(`seat:${old}`)).toBe(false)
    expect(sim.sys.files.get(SCRIPT)).toContain(TYPED)
    expect(sim.host().seats.orders).toMatchObject({ contextTokens: 0, baseline: 0, cleared: true })
    // What that conversation has cost so far is not known: its first total is the one the books go on from.
    expect(sim.host().seats.orders?.sessionUsd).toBeUndefined()
    expect(sim.row('orders')).toMatchObject({ phase: 'elsewhere', note: 'window open' })

    // A turn he has there is the member's own: its total is kept, and the conversation exists.
    await turnOf(sim, 'orders', { sessionId: TYPED, usd: 0.1, total: 0.25 })
    await beats(sim, 'orders', TYPED)
    await sim.tick(5 * SECOND)
    expect(sim.member('orders').started).toBe(true)
    expect(sim.host().seats.orders).toMatchObject({ sessionUsd: 0.25, cleared: true })
    expect(await booked(sim)).toEqual(['orders window 10'])
    expect(sim.shown.lines.filter(line => line === 'orders: cleared in its window')).toHaveLength(1)
  })

  test('not while the office still settles a run of the seat, and never onto a conversation that is another seat’s', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    machine(sim)
    await beats(sim, 'orders', sim.member('payments').sessionId)
    await sim.tick(5 * SECOND)
    expect(sim.member('orders').sessionId).not.toBe(sim.member('payments').sessionId)
    expect(sim.row('orders')).toMatchObject({ phase: 'elsewhere', note: 'window open' })
    expect(sim.shown.lines).toEqual([])
  })
})

describe('two buttons (E13) and the answers that know of a window', () => {
  test('`stop` on a seat whose window is open: it is paused, and the answer says the window stays', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    machine(sim)
    await beats(sim, 'orders')
    await sim.tick(5 * SECOND)

    expect(await sim.office.halt('orders')).toBe('orders: paused; its window stays open')
    expect(sim.member('orders').paused).toBe(true)
    expect(await sim.office.halt('payments')).toBe('payments: stopped and paused')
  })

  test('`/crew talk` on a seat at its limit answers the limit line and starts nothing', async () => {
    const sim = await simOf({ members: ['orders'] })
    const ran = machine(sim)

    await sim.office.limit('orders', '1')
    sim.script('orders', () => ({ costUsd: 1.2 }))
    await wake(sim, 'orders')
    await sim.settle()

    expect(sim.row('orders')).toMatchObject({ action: '', canOpen: false })
    expect(await sim.office.open('orders')).toBe('orders: limit reached ($1.00). Raise it: /crew limit orders <usd>')
    await sim.settle()
    expect(ran).toEqual([])
    expect(sim.office.input().runtime.opening).toEqual({})
  })
})

describe('found by the review of M3', () => {
  test('compact asked again while that compaction runs: one compaction, not a second one behind it', async () => {
    const sim = await simOf({ members: ['orders'] })
    const gate = latch()

    sim.knobs.compactGate = gate.opened
    expect(await sim.office.compact('orders')).toBe('orders: compacting')
    await sim.until(() => sim.compactions.length === 1, 'the compaction of orders')

    expect(await sim.office.compact('orders')).toBe('orders: compacting')
    expect(sim.office.input().runtime.compactAsked).toEqual({})

    sim.knobs.compactGate = undefined
    gate.open()
    await sim.settle()
    await sim.pass(MINUTE)
    expect(sim.compactions).toEqual(['orders'])
  })

  test('asked while the office compacts the seat by its own rule: that compaction is the one he asked for, and he is told how it ended', async () => {
    const sim = await simOf({ members: ['orders'] })
    const gate = latch()

    sim.knobs.compactGate = gate.opened
    sim.script('orders', async run => {
      // Reading the code fills the conversation.
      run.work({ ms: 5 * MINUTE, tokens: 40_000 })
      if (has(run, 'order')) expect(await run.send({ kind: 'report', status: 'done', text: 'Built.' })).toStartWith('sent #')
    })
    await sim.boss(async manager => {
      expect(await manager.work({ action: 'open', title: 'checkout' })).toStartWith('W-1 opened.')
      expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the checkout endpoint.' })).toStartWith('sent #m1 to orders')
    })
    await sim.until(() => sim.compactions.length === 1, 'the compaction of orders')

    expect(await sim.office.compact('orders')).toBe('orders: compacting')
    sim.knobs.compactGate = undefined
    gate.open()
    await sim.settle()
    expect(sim.compactions).toEqual(['orders'])
    expect(sim.shown.lines.filter(line => line.startsWith('orders: compacted, '))).toHaveLength(1)
  })

  test('a request that still waited when another terminal took the folder is forgotten: it is not carried out when this office holds the folder again', async () => {
    const sim = await simOf({ members: ['orders'] })

    // Which sessions are open cannot be checked: nobody is started, and the request waits.
    sim.knobs.agentsDown = true
    expect(await sim.office.compact('orders')).toBe('orders: compacting')
    await sim.pass(10 * SECOND)
    expect(sim.office.input().runtime.compactAsked).toEqual({ orders: true })

    sim.sys.clock.now += MINUTE

    const other = await sim.another('another-terminal')

    sim.office.kick()
    await sim.rest()
    expect(sim.office.view().halted).toBe('the office is running in another terminal')
    other.office.stop()
    await sim.rest()

    sim.knobs.agentsDown = false
    await sim.pass(MINUTE)
    expect(sim.office.view().halted).toBe('')
    expect(sim.office.input().runtime.compactAsked).toEqual({})
    expect(sim.compactions).toEqual([])
  })

  test('the books cannot be saved in the look that would start the compaction he asked for: nothing is started, and the request is still there for the next look', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.knobs.diskFull = path => path.endsWith('host.json')
    expect(await sim.office.compact('orders')).toBe('orders: compacting')
    await sim.rest()
    expect(sim.compactions).toEqual([])
    expect(sim.office.input().runtime.compactAsked).toEqual({ orders: true })

    sim.knobs.diskFull = undefined
    await sim.pass(MINUTE)
    expect(sim.compactions).toEqual(['orders'])
    expect(said(sim, 'orders: compacted, 2%')).toEqual([true, true])
  })

  test('clear, and the roster cannot be written: the seat the file still names keeps its registry row', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim)

    const old = sim.member('orders').sessionId

    sim.sys.store.set(`seat:${old}`, { office: OFFICE, seat: 'orders' })
    sim.knobs.diskFull = path => path.endsWith('crew.json')
    expect(await sim.office.clear('orders')).toStartWith('failed: ')
    // On disk the member is still the old conversation: an office that starts from that file must find its row.
    expect(sim.sys.files.get(`${OFFICE}/crew.json`)).toContain(old)
    expect(sim.sys.store.get(`seat:${old}`)).toEqual({ office: OFFICE, seat: 'orders' })
  })

  test('a line of the conversation he left, found by the look that follows the clear, says nothing of the new one’s size', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim)

    const old = sim.member('orders').sessionId

    await beats(sim, 'orders')
    await sim.tick(5 * SECOND)
    // His last turn in the old conversation ends, and inside the same five seconds he types /clear and a prompt:
    // the line of the old conversation and the beat of the new one are found by one look.
    await turnOf(sim, 'orders', { sessionId: old, context: 56_734, usd: 0.1, total: 0.5 })
    await beats(sim, 'orders', TYPED)
    await sim.tick(5 * SECOND)

    expect(sim.member('orders').sessionId).toBe(TYPED)
    expect(sim.host().seats.orders).toMatchObject({ contextTokens: 0, cleared: true })
    // What the turn cost is booked all the same.
    expect(await booked(sim)).toEqual(['orders window 10'])
  })

  test('typed while no office looked, and the window closed since: the seat follows by the window’s last line and its closing beat', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim)

    const old = sim.member('orders').sessionId

    await sim.tick(5 * SECOND)
    // No look of the office falls between these (an office that was closed does all of it in its first look): a turn
    // in the old conversation, /clear, a turn that changed files in the new one, and the window is closed.
    await turnOf(sim, 'orders', { usd: 0.2, total: 0.2, context: 40_000 })
    await turnOf(sim, 'orders', { sessionId: TYPED, context: 12_000, usd: 0.1, total: 0.1, changed: true, text: 'Fixed.', branch: 'crew/orders/direct', commit: 'abc1234', files: 0 })
    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId: TYPED, at: sim.sys.clock.now, open: false })
    await sim.tick(5 * SECOND)

    expect(sim.member('orders')).toMatchObject({ sessionId: TYPED, started: true })
    expect(said(sim, 'orders: cleared in its window')).toEqual([true, true])
    expect(sim.sys.store.get(`seat:${TYPED}`)).toEqual({ office: OFFICE, seat: 'orders' })
    expect(sim.sys.store.has(`seat:${old}`)).toBe(false)
    expect(sim.sys.files.get(SCRIPT)).toContain(TYPED)
    // The new conversation's figures: its size, its total, and its next run is headed with the open orders.
    expect(sim.host().seats.orders).toMatchObject({ contextTokens: 12_000, sessionUsd: 0.1, cleared: true })
    expect(await booked(sim)).toEqual(['orders window 20', 'orders window 10'])
    expect(sim.row('orders').phase).toBe('idle')

    // Once: later looks find nothing new.
    await sim.pass(MINUTE)
    expect(sim.shown.lines.filter(line => line === 'orders: cleared in its window')).toHaveLength(1)
  })

  test('a window that went without saying so (its beat grew old) is followed the same way', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim)
    await sim.tick(5 * SECOND)
    await turnOf(sim, 'orders', { sessionId: TYPED, context: 12_000, usd: 0.1, total: 0.1 })
    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId: TYPED, at: sim.sys.clock.now - 10 * MINUTE, open: true })
    await sim.tick(5 * SECOND)

    expect(sim.member('orders')).toMatchObject({ sessionId: TYPED, started: true })
    expect(sim.row('orders').phase).toBe('idle')
  })

  test('a last line of another conversation is not followed without the closing beat that names it, and never while the window is open', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim)

    const old = sim.member('orders').sessionId

    // No beat at all.
    await turnOf(sim, 'orders', { sessionId: TYPED })
    await sim.tick(5 * SECOND)
    expect(sim.member('orders').sessionId).toBe(old)

    // A closing beat that names the member's own conversation (he came back to it by the script).
    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId: old, at: sim.sys.clock.now, open: false })
    await turnOf(sim, 'orders', { sessionId: TYPED })
    await sim.tick(5 * SECOND)
    expect(sim.member('orders').sessionId).toBe(old)
    expect(sim.shown.lines).toEqual([])

    // An open window: its fresh beat is what is followed (the test above), never a line. Here it names the member's own.
    await beats(sim, 'orders')
    await turnOf(sim, 'orders', { sessionId: TYPED })
    await sim.tick(5 * SECOND)
    expect(sim.member('orders').sessionId).toBe(old)
  })

  test('`/crew clear` takes the lines the window left first: a line of the conversation the seat left is never followed back to', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim)

    const old = sim.member('orders').sessionId

    await sim.tick(5 * SECOND)
    // The window's last turn ends and the window is closed; before the office's next look, he presses clear.
    await turnOf(sim, 'orders', { usd: 0.2, total: 0.2, context: 40_000 })
    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId: old, at: sim.sys.clock.now, open: false })
    expect(await sim.office.clear('orders')).toBe('orders: cleared')

    const fresh = sim.member('orders').sessionId

    expect(fresh).not.toBe(old)
    expect(await booked(sim)).toEqual(['orders window 20'])
    await sim.tick(5 * SECOND)
    await sim.pass(MINUTE)
    expect(sim.member('orders').sessionId).toBe(fresh)
    expect(sim.host().seats.orders).toMatchObject({ contextTokens: 0, sessionUsd: 0, cleared: true })
    expect(await booked(sim)).toEqual(['orders window 20'])
  })

  test('a beat that names no conversation id of the engine’s shape is an open window, and is not followed', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim)

    const old = sim.member('orders').sessionId

    await beats(sim, 'orders', ' ')
    await sim.tick(5 * SECOND)
    await beats(sim, 'orders', 'not-an-id')
    await sim.tick(5 * SECOND)

    expect(sim.member('orders').sessionId).toBe(old)
    expect(sim.row('orders')).toMatchObject({ phase: 'elsewhere', note: 'window open' })
    expect(sim.shown.lines).toEqual([])
  })
})
