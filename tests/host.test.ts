import { describe, expect, test } from 'claude-code/testing'

import { addMember, budgetOf, newCrew } from '../src/core/config'
import { NOT_SENT } from '../src/core/frames'
import type { CrewFile, Envelope, HostFile, OpenItem } from '../src/core/types'
import { createOffice } from '../src/host/host'
import type { Office } from '../src/host/host'
import { appendOutbox, loadCrew, loadHost, newHost, officePaths, readOutbox, saveCrew, saveHost } from '../src/io/office'
import { createMember } from '../src/member/member'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys, SpawnAnswer, SpawnRequest } from './helpers/fakesys'

// The office on an in-memory machine: what the cycle does with the pure modules (docs/HOST.md), for the points where
// another module depends on how the office does it.

const OFFICE = '/Users/b/crew/shop'
const PLUGIN_ROOT = '/Users/b/tools/crew'
const HOME = '/Users/b'
const NOON = Date.UTC(2026, 10, 10, 12, 0, 0)
const DAY = '2026-11-10'
const SID_ORDERS = '11111111-1111-4111-8111-111111111111'
const SID_PAYMENTS = '22222222-2222-4222-8222-222222222222'
const PATHS = officePaths(OFFICE)

function crewOf(): CrewFile {
  let crew = newCrew('shop', 'mmmmmmmm-0000-4000-8000-000000000000', NOON)

  for (const [name, sessionId] of [
    ['orders', SID_ORDERS],
    ['payments', SID_PAYMENTS],
  ] as const) {
    const made = addMember(crew, { name, kind: 'service', root: `/code/${name}`, office: OFFICE, protect: [PLUGIN_ROOT, HOME], sessionId, now: NOON })

    if ('error' in made) throw new Error(made.error)

    crew = made.crew
  }

  // Both have run before: a run resumes its conversation.
  return { ...crew, members: crew.members.map(member => ({ ...member, started: true })) }
}

/** The stdout of a run that loaded the mod and ended well. */
function ranWell(root: string, text = 'ok'): string[] {
  return [
    JSON.stringify({ type: 'system', subtype: 'init', cwd: root, model: 'claude-sonnet-5', plugins: [{ name: 'crew' }], tools: ['Bash', 'Read', 'mcp__crew__send', 'mcp__crew__card'] }) + '\n',
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }], usage: { input_tokens: 10, cache_read_input_tokens: 9000, cache_creation_input_tokens: 0, output_tokens: 5 } }, parent_tool_use_id: null }) + '\n',
    // As every recorded result has it (tests/fixtures/stream.ts): the conversation's running total, and beside it what
    // this wake spent, per model, with that model's window.
    JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: text, total_cost_usd: 0.25, usage: { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 9000, output_tokens: 5 }, model_usage_since_last_result: { 'claude-sonnet-5': { inputTokens: 10, outputTokens: 5, cacheReadInputTokens: 9000, cacheCreationInputTokens: 0, costUSD: 0.01, contextWindow: 1_000_000 } } }) + '\n',
  ]
}

type Run = { req: SpawnRequest; seat: string; frame: string; at: number; host: HostFile | undefined; n: number }

/**
 * An office with `orders` and `payments`, no timer. `behave` is what a member's process does in a run: it gets the
 * run (its frame, the host.json it finds on disk) and may act through the member side of the mod on the same machine.
 */
async function officeOf(behave: (run: Run, sys: FakeSys) => Promise<SpawnAnswer | undefined> | SpawnAnswer | undefined = () => undefined, seed: (host: HostFile) => void = () => {}): Promise<{ sys: FakeSys; office: Office; runs: Run[]; told: string[] }> {
  const sys = fakeSys({ home: HOME, files: { '/code/orders/go.mod': 'module orders\n', '/code/payments/go.mod': 'module payments\n' } })
  const runs: Run[] = []
  const told: string[] = []
  const host = newHost()

  seed(host)
  await saveCrew(sys, OFFICE, crewOf())
  if (JSON.stringify(host) !== JSON.stringify(newHost())) await saveHost(sys, OFFICE, host)

  sys.onExec(argv => (argv.includes('--version') ? { code: 0, stdout: '2.1.321 (Claude Code)\n', stderr: '' } : { code: 0, stdout: '[]', stderr: '' }))
  sys.onSpawn(async req => {
    const seat = req.env.CREW_SEAT ?? ''
    const loaded = await loadHost(sys, OFFICE)
    const frame = (JSON.parse(req.input) as { message: { content: string } }).message.content
    const run: Run = { req, seat, frame, at: sys.clock.now, host: loaded.state === 'ok' ? loaded.host : undefined, n: runs.length + 1 }

    runs.push(run)

    return (await behave(run, sys)) ?? { stdout: ranWell(req.cwd), code: 0 }
  })

  const office = createOffice({
    sys,
    office: OFFICE,
    pluginRoot: PLUGIN_ROOT,
    nonce: 'manager-session@1',
    sessionId: async () => 'mmmmmmmm-0000-4000-8000-000000000000',
    submit: async () => undefined,
    ui: { changed: () => undefined, toast: text => void told.push(text), notify: () => undefined, line: () => undefined },
    autoTick: false,
  })

  await office.start()
  await office.settled()

  return { sys, office, runs, told }
}

/** The member's side of the mod inside a run the office started. */
async function memberIn(sys: FakeSys, run: Run): Promise<ReturnType<typeof createMember>> {
  const side = createMember({ sys, office: OFFICE, seat: run.seat, cwd: run.req.cwd, pluginRoot: PLUGIN_ROOT, sessionId: run.seat === 'orders' ? SID_ORDERS : SID_PAYMENTS, hosted: true })

  if (!(await side.start())) throw new Error(`${run.seat} is no member`)

  return side
}

const openOf = (office: Office): OpenItem[] => office.input().host.ledger.open
const sentBy = (sys: FakeSys, owner: string): Promise<Envelope[]> => readOutbox(sys, OFFICE, owner, [DAY])

describe('a run the office starts (PROTOCOL 6 Member runs)', () => {
  test('the batch ids are in host.json before the child starts: the member’s send tool reads them there', async () => {
    const { office, runs } = await officeOf()

    expect(await office.work({ action: 'open', title: 'checkout' })).toContain('W-1 opened')
    expect(await office.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the checkout endpoint.' })).toBe('sent #m1 to orders')
    await office.settled()

    expect(runs[0]?.seat).toBe('orders')
    expect(runs[0]?.host?.inflight).toEqual({ orders: ['m1'] })
    expect(runs[0]?.req.env).toMatchObject({ CREW_SEAT: 'orders', CREW_OFFICE: OFFICE })
    expect(runs[0]?.req.cwd).toBe('/code/orders')
    expect(runs[0]?.frame.startsWith('[crew] 1 message\n\n#m1 order from manager · W-1\n  Build the checkout endpoint.')).toBe(true)
    expect(office.input().host.inflight).toEqual({})
  })

  test('PROTOCOL 3 Reports, end to end: an order replaced while the member worked is not closed by its report', async () => {
    let office: Office | undefined
    const made = await officeOf(async (run, sys) => {
      if (run.n !== 1) return undefined

      // While orders works on m1 the manager revises the order; the office takes it in and saves its files.
      await office?.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the checkout endpoint, with idempotency keys.' })
      await new Promise<void>(resolve => {
        const poll = (): void => (office?.input().host.ledger.open.some(item => item.id === 'm2') === true ? resolve() : void Promise.resolve().then(poll))

        poll()
      })

      // The model types no id: the tool knows the run read m1.
      expect(await (await memberIn(sys, run)).send({ kind: 'report', status: 'done', text: 'Endpoint built.' })).toBe('sent #or1 to manager')

      return undefined
    })

    office = made.office
    await office.work({ action: 'open', title: 'checkout' })
    await office.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the checkout endpoint.' })
    await office.settled()

    const [report] = await sentBy(made.sys, 'orders')

    expect(report).toMatchObject({ id: 'or1', kind: 'report', work: 'W-1', status: 'done', re: 'm1' })
    // The second run was started with the replacing order, which is still to be reported on.
    expect(made.runs[1]?.frame).toContain('#m2 order from manager · W-1')
    expect(made.runs.map(run => run.host?.inflight.orders)).toEqual([['m1'], ['m2'], ['o1']])
    expect(openOf(office).map(item => [item.id, item.state])).toEqual([['m2', 'blocked']])
  })

  test('PROTOCOL 6 Obligations: an item is delivered at the start of the run that read it, not when the run ended', async () => {
    const starts: number[] = []
    const seen: (number | undefined)[] = []
    let office: Office | undefined
    const made = await officeOf((run, sys) => {
      starts.push(sys.clock.now)
      seen.push(office?.input().host.ledger.open.find(item => item.id === 'pa1')?.deliveredAt)
      // A run takes its time.
      sys.clock.now += 60_000

      return undefined
    })

    office = made.office
    await appendOutbox(made.sys, OFFICE, 'payments', 'pa', { from: 'payments', to: 'orders', kind: 'ask', text: 'Which currency do you price in?' })
    office.kick()
    await office.settled()

    // Run 1 read the ask and did not answer; run 2 is the nudge. In between the ask counts as delivered at T1.
    expect(made.runs.map(run => run.seat)).toEqual(['orders', 'orders', 'payments'])
    expect(seen[0]).toBeUndefined()
    expect(seen[1]).toBe(starts[0])
    expect((starts[1] ?? 0) - (starts[0] ?? 0) >= 60_000).toBe(true)
  })

  test('PROTOCOL 6 Failures: a conversation that was lost starts again with its open orders, their attachments and the directory', async () => {
    let office: Office | undefined
    const made = await officeOf(async (run, sys) => {
      // Run 1: orders reads the order and reports partial, so nothing more is due.
      if (run.n === 1) expect(await (await memberIn(sys, run)).send({ kind: 'report', status: 'partial', text: 'Half of it.' })).toBe('sent #or1 to manager; nothing else is open — end your turn with the word done')
      // Run 2: its transcript is gone.
      if (run.n === 2) return { stdout: [JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: [`No conversation found with session ID: ${SID_ORDERS}`] }) + '\n'], code: 1 }

      return undefined
    })

    office = made.office
    made.sys.files.set(`${OFFICE}/work/W-1/contracts/orders.md`, 'POST /orders returns 201 with the order id.\n')
    await office.work({ action: 'open', title: 'checkout' })
    expect(await office.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the checkout endpoint.', attach: ['work/W-1/contracts/orders.md'], with: ['payments'] })).toBe('sent #m1 to orders')
    await office.settled()
    expect(made.runs).toHaveLength(1)

    // A colleague's ask wakes it again.
    await appendOutbox(made.sys, OFFICE, 'payments', 'pa', { from: 'payments', to: 'orders', kind: 'ask', text: 'Which currency do you price in?' })
    office.kick()
    await office.settled()

    const again = made.runs[2]

    expect(made.runs[1]?.req.argv).toContain('--resume')
    expect(again?.req.argv).toContain('--session-id')
    // G10: what the lost conversation left stands before the head and its open orders.
    expect(again?.frame.split('\n\n')[0]).toStartWith('[crew] left by your last conversation (2026-11-10)\n  task     W-1 Build the checkout endpoint.\n  last     Half of it.')
    expect(again?.frame.split('\n\n')[1]).toBe('[crew] your earlier conversation is gone; re-read .crew/SERVICE.md. Your open orders:')
    expect(again?.frame).toContain('#m1 order from manager · W-1\n  Build the checkout endpoint.\n--- file work/W-1/contracts/orders.md\n  POST /orders returns 201 with the order id.\n--- card payments\n  payments — (no card yet)')
    expect(again?.frame).toContain('[crew] 1 message\n\n#pa1 ask from payments — answer with send kind=reply re=pa1')
    expect(again?.frame.endsWith('[crew] directory\n  orders — (no card yet)\n  payments — (no card yet)\n  manager — plans and coordinates')).toBe(true)
  })
})

describe('the boss raises a budget (PROTOCOL 4 Totals, PROTOCOL 10 `budget <work|today> +<n>`)', () => {
  const KEY = `day:${DAY}`

  test('today: the day scope gets the extra and is open again; what was sent stays counted', async () => {
    const { sys, office } = await officeOf(undefined, host => {
      host.ledger = { ...host.ledger, scopes: { [KEY]: { total: 80, asks: {}, tells: {}, escalations: {}, orders: {}, paused: true } } }
    })

    expect(await office.send({ kind: 'tell', to: 'orders', text: 'The staging database moved.' })).toContain(`${NOT_SENT}today's mail outside a work item is paused`)
    expect(await office.budget('today', 20)).toBe('today: budget 100')

    const crew = await loadCrew(sys, OFFICE)

    expect(crew.state === 'ok' ? budgetOf(crew.crew, KEY) : 0).toBe(100)
    expect(office.input().host.ledger.scopes[KEY]).toMatchObject({ total: 80, paused: false })
    expect(office.view().works).toEqual([])
    expect(await office.send({ kind: 'tell', to: 'orders', text: 'The staging database moved.' })).toBe('sent #m1 to orders')
    expect(await office.budget('today', 0)).toBe('usage: /crew budget <work|today> +<n>')
    await office.settled()
  })

  test('a work item: its extra budget, and its scope is open again', async () => {
    const { office } = await officeOf(undefined, host => {
      host.ledger = { ...host.ledger, scopes: { 'W-1': { total: 80, asks: {}, tells: {}, escalations: {}, orders: {}, paused: true } } }
    })

    await office.work({ action: 'open', title: 'checkout' })
    expect(await office.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build it.' })).toContain(`${NOT_SENT}W-1 is paused`)
    expect(await office.budget('W-1', 20)).toBe('W-1: budget 100')
    expect(await office.budget('W-7', 20)).toBe('No work item W-7.')
    expect(await office.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build it.' })).toBe('sent #m1 to orders')
    await office.settled()
  })
})

describe('the manager’s guard context (PROTOCOL 9)', () => {
  test('service roots are their owners’; a turn the office started is a mail turn', async () => {
    const { office } = await officeOf()
    const ctx = office.guardCtx('/Users/b')

    expect(ctx).toMatchObject({ role: 'manager', seat: 'manager', office: OFFICE, home: HOME, pluginRoot: PLUGIN_ROOT, readRepos: false, mailTurn: false })
    expect(ctx.roots).toEqual([{ name: 'orders', root: '/code/orders' }, { name: 'payments', root: '/code/payments' }])
    expect(ctx.sessionNames).toEqual(['shop-orders', 'shop-payments'])

    office.turnStart('office')
    expect(office.guardCtx('/Users/b').mailTurn).toBe(true)
    office.turnEnd()
    office.turnStart('boss')
    expect(office.guardCtx('/Users/b').mailTurn).toBe(false)
    office.turnEnd()
    await office.settled()
    expect(PATHS.crew).toBe(`${OFFICE}/crew.json`)
  })
})
