import type { On } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'
import type { Engine, TestBody } from 'claude-code/testing'

import { leadOf, membersOf } from '../src/core/circles'
import { NOT_HIS } from '../src/core/commands'
import { addMember, addSub, newCrew, openWork } from '../src/core/config'
import { SAID_NO } from '../src/core/asks'
import { MANAGER_TOOLS, MEMBER_RULES, MEMBER_TOOLS, SUB_RULES, SUB_TOOLS } from '../src/core/frames'
import { newLedger } from '../src/core/ledger'
import type { CrewFile, Envelope, OpenItem } from '../src/core/types'
import { loadCrew, newHost, readOutbox, saveCrew, saveHost, saveModules } from '../src/io/office'
import { pickerKey } from '../src/ui/keys'
import { DAY, HOME, NOON, machine, rest } from '../tests/helpers/kit'
import type { Machine } from '../tests/helpers/kit'
import { order, placed } from '../tests/helpers/modules'

// Positions and submanagers in the wiring (hooks/register.tsx, src/ui/places.ts; PROTOCOL 21): the commands as the boss
// types them and as the manager runs them for him, with their questions; the words of a turn that go with an order; the
// presses in the pane; and the session of a submanager, its run and its own window. What the office makes of each is in
// tests-modules/office-submanagers.test.ts.

const CODE = `${HOME}/code`
const OFFICE = `${HOME}/crew/shop`
const SID = 'aaaaaaaa-0000-4000-8000-000000000001'
const IDS = { orders: '11111111-1111-4111-8111-111111111111', payments: '22222222-2222-4222-8222-222222222222', invoices: '33333333-3333-4333-8333-333333333333', billing: '44444444-4444-4444-8444-444444444444', sales: '55555555-5555-4555-8555-555555555555' }

const PANE = {
  plugin: 'crew',
  component: 'Pane',
  requestId: 'crew',
  props: { title: 'Crew', isFocused: true, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
} as const

function session(name: string, body: TestBody): void {
  test(name, { timeoutMs: 30_000 }, async ($, on) => {
    try {
      await body($, on)
    } finally {
      await rest()
    }
  })
}

/** `payments` and `invoices` under `billing`, `orders` under `sales`; everybody has run before. `subs`: only these are there. */
function shop(subs: readonly ('billing' | 'sales')[] = ['billing', 'sales']): CrewFile {
  let made = newCrew('shop', SID, NOON)

  for (const name of ['orders', 'payments', 'invoices'] as const) {
    const added = addMember(made, { name, kind: 'service', root: `${CODE}/${name}`, office: OFFICE, protect: [], sessionId: IDS[name], now: NOON })

    if ('error' in added) throw new Error(added.error)

    made = added.crew
  }

  for (const name of subs) {
    const added = addSub(made, { name, office: OFFICE, sessionId: IDS[name], now: NOON })

    if ('error' in added) throw new Error(added.error)

    made = added.crew
  }

  if (subs.includes('billing')) made = placed(made, ['payments', 'invoices'], 'billing')
  if (subs.includes('sales')) made = placed(made, ['orders'], 'sales')

  return { ...openWork(made, 'refunds', NOON).crew, members: made.members.map(member => ({ ...member, started: true })) }
}

/** The shop's office on a machine; `seat`: whose session this is. `open`: the orders in the books. */
async function managed(on: On, { crew = shop(), open = [], seat = 'manager', env = {} }: { crew?: CrewFile; open?: OpenItem[]; seat?: 'manager' | keyof typeof IDS; env?: Record<string, string> } = {}): Promise<Machine> {
  const id = seat === 'manager' ? SID : IDS[seat]
  const m = machine(on, {
    files: Object.fromEntries(['orders', 'payments', 'invoices'].map(name => [`${CODE}/${name}/go.mod`, `module ${name}\n`])),
    store: { 'crew:shop': { office: OFFICE }, [`seat:${SID}`]: { office: OFFICE, seat: 'manager' }, [`seat:${id}`]: { office: OFFICE, seat } },
    sessionId: id,
    env,
    ownDrive: true,
  })

  if (crew.modules !== undefined) await saveModules(m.sys, OFFICE, crew.modules)
  await saveCrew(m.sys, OFFICE, crew)
  await saveHost(m.sys, OFFICE, { ...newHost(), ledger: { ...newLedger(), open: open.map(item => ({ ...item, deliveredAt: NOON - 1000, state: 'partial' as const })) } })

  return m
}

const boot = async ($: Engine, m: Machine): Promise<void> => {
  await $.session.start({ cwd: m.session.cwd, surface: 'terminal', isInteractive: true })
  await m.clock.settle()
}

async function crew($: Engine, args: string): Promise<string> {
  return (await $.command.run({ command: 'crew', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 } })).text ?? ''
}

async function command($: Engine, text: string): Promise<string> {
  return String((await $.tool.call({ tool: 'mcp__crew__command', command: text } as never)).result)
}

/** A prompt the boss typed starts a turn of its own. */
async function his($: Engine, text: string, turnId: string): Promise<void> {
  await $.prompt.submit({ text, origin: { kind: 'composer' }, wait: false })
  await $.turn.start({ text, turnId })
}

const turnEnd = ($: Engine, turnId: string): Promise<{ text: string }> => $.turn.complete({ answer: 'ok', durationMs: 10, isAborted: false, turnId, reason: 'answer' })

async function roster(m: Machine): Promise<CrewFile> {
  const got = await loadCrew(m.sys, OFFICE)

  if (got.state !== 'ok') throw new Error('no crew.json that can be read')

  return got.crew
}

const wrote = (m: Machine, owner: string): Promise<Envelope[]> => readOutbox(m.sys, OFFICE, owner, [DAY])
/** The pane that was mounted last. */
let screen: { find: (query: { key: string }) => Promise<unknown> } | undefined

async function pane($: Engine) {
  const drawn = await $.ui.mount({ ...PANE, surface: 'terminal' })

  screen = drawn

  return drawn
}

/** Time enough for a press to reach the office, be answered and be drawn. */
async function settled(m: Machine): Promise<void> {
  for (const ms of [10, 50, 250, 50, 600]) {
    await m.clock.advance(ms)
    await m.clock.settle()
  }
}

describe('typed by the boss', () => {
  session('a submanager, a move, a hand-over: nothing is asked; the words that are none of theirs answer the usage', async ($, on) => {
    const m = await managed(on, { crew: shop([]), open: [order('manager', 'orders', 'W-1', { id: 'm1' })] })

    await boot($, m)
    expect(await crew($, 'submanager billing payments,invoices')).toBe('billing leads payments and invoices. It costs nothing until its first work.')
    expect(await crew($, 'move orders billing')).toBe('orders stands under billing. W-1 stays with the manager: /crew hand orders W-1.')
    expect(await crew($, 'hand orders W-1')).toBe('billing leads W-1 of orders now.')
    expect(await crew($, 'submanager')).toBe('usage: /crew submanager <name> [member[,member…]]')
    expect(await crew($, 'move orders')).toBe('usage: /crew move <member[,member…]> <submanager|manager>')
    expect(await crew($, 'hand orders')).toBe('usage: /crew hand <member> <W-n>')
    expect(m.dialogs).toEqual([])
    expect(membersOf(await roster(m), 'billing')).toEqual(['orders', 'payments', 'invoices'])
  })

  session('hire --under: somewhere among the words; with nobody behind it the usage', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    expect(await crew($, `hire --under nobody ${CODE}/x`)).toStartWith('no submanager nobody')
    expect(await crew($, `hire --under billing ${CODE}/x`)).toContain('no such folder')
    expect(await crew($, `hire ${CODE}/orders --under nobody`)).toStartWith('no submanager nobody')
    expect(await crew($, `hire ${CODE}/orders --under`)).toBe('usage: /crew hire <path> [name] [--under <submanager>]')
  })

  session('hire --custom --under: right behind the name; the job is the rest of the line as typed', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    for (const line of ['hire --custom qa --under', 'hire --custom qa --under billing']) expect(await crew($, line)).toBe('usage: /crew hire --custom <name> [--under <submanager>] <job>')
    expect(await crew($, 'hire --custom qa --under billing Test  the app --under load')).toStartWith('hired qa')
    expect(m.sys.files.get(`${OFFICE}/members/qa/JOB.md`)).toBe('Test  the app --under load\n')
    expect(membersOf(await roster(m), 'billing')).toContain('qa')
  })

  session('fire with who takes over: the question names it, and a yes does it', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    expect(await crew($, 'fire orders billing')).toBe('orders is no submanager: nobody takes over from it · /crew fire orders')
    expect(await crew($, 'fire billing nobody')).toStartWith('no submanager nobody')
    expect(m.dialogs).toEqual([])
    m.pick = () => 'Cancel'
    expect(await crew($, 'fire billing sales')).toBe('billing is not fired')
    expect(m.dialogs[0]?.question).toContain('sales takes over: payments, invoices.')
    m.pick = () => 'Fire'

    const said = crew($, 'fire billing sales')

    for (let n = 0; n < 20; n++) await settled(m)
    expect(await said).toStartWith('billing was let go · payments, invoices stand under sales now')
    expect(leadOf(await roster(m), 'payments')).toBe('sales')
  })

  session('close asks when somebody still works on it, and closes on a yes', async ($, on) => {
    const m = await managed(on)

    // Without a state: `payments` has said nothing yet.
    await saveHost(m.sys, OFFICE, { ...newHost(), ledger: { ...newLedger(), open: [order('manager', 'payments', 'W-1', { deliveredAt: NOON })] } })
    await boot($, m)
    m.pick = () => undefined
    expect(await crew($, 'close W-1')).toBe('W-1 is not closed')
    expect(m.dialogs).toEqual([{ question: 'payments still has to report on W-1. Close it all the same?', labels: ['Cancel', 'Close'] }])
    m.pick = () => 'Close'
    expect(await crew($, 'close W-1')).toBe('W-1 closed')
    expect(await crew($, 'close W-1')).not.toBe('W-1 closed')
    expect(m.dialogs).toHaveLength(2)
  })
})

describe('through the manager’s tool', () => {
  session('each asks, with what stays as it is under the question; what would do nothing is answered and not asked', async ($, on) => {
    const m = await managed(on, { open: [order('sales', 'orders', 'W-1', { id: 'sa1' }), order('manager', 'sales', 'W-1', { id: 'm1' })] })

    await boot($, m)
    await his($, 'orders belongs to billing', 't1')
    m.pick = () => 'Run'
    expect(await command($, 'move orders sales')).toBe('orders stands under sales already')
    expect(await command($, 'submanager billing')).not.toContain('leads')
    expect(await command($, 'hand orders W-1')).toBe('orders works on W-1 for sales already')
    expect(await command($, `hire ${CODE}/orders --under nobody`)).toStartWith('no submanager nobody')
    expect(m.dialogs).toEqual([])
    expect(await command($, 'move orders billing')).toStartWith('orders stands under billing.')
    expect(await command($, 'hand orders W-1')).toBe('billing leads W-1 of orders now.')
    expect(m.dialogs.map(one => one.question)).toEqual(['Run /crew move orders billing?\nW-1 stays with sales.', 'Run /crew hand orders W-1?\nbilling leads it then, and gets the report.'])
    expect(m.lines.filter(line => line.startsWith('manager ran')).map(line => line.split(' · ')[0])).toEqual(['manager ran /crew move orders billing', 'manager ran /crew hand orders W-1'])

    await turnEnd($, 't1')
    await his($, 'and a new one', 't2')
    m.pick = () => 'Cancel'
    expect(await command($, 'submanager stock orders')).toBe(SAID_NO)
    expect(m.dialogs.at(-1)?.question).toBe('Run /crew submanager stock orders?\nA session of its own, on opus. It costs nothing until its first work.')
    expect((await roster(m)).members.map(one => one.name)).not.toContain('stock')
  })

  session('fire with who takes over: the question is the one it has when it is typed', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await his($, 'billing is not needed', 't1')
    m.pick = () => 'Fire'

    const said = command($, 'fire billing sales')

    for (let n = 0; n < 20; n++) await settled(m)
    expect(await said).toStartWith('billing was let go')
    expect(m.dialogs.map(one => one.question.split('\n')[0])).toEqual(['Fire billing and delete its files. Are you sure?'])
    expect(m.dialogs[0]?.question).toContain('sales takes over: payments, invoices.')
    expect(leadOf(await roster(m), 'payments')).toBe('sales')
  })

  session('not in a turn that nobody typed for', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await $.turn.start({ text: 'a task ended', turnId: 't1' })
    expect(await command($, 'move orders billing')).toBe(NOT_HIS)
    expect(leadOf(await roster(m), 'orders')).toBe('sales')
  })

  session('close: the names first, the second call closes', async ($, on) => {
    const m = await managed(on)

    await saveHost(m.sys, OFFICE, { ...newHost(), ledger: { ...newLedger(), open: [order('manager', 'payments', 'W-1', { deliveredAt: NOON })] } })
    await boot($, m)
    await his($, 'close it', 't1')
    expect(await command($, 'close W-1')).toBe('payments still has to report on W-1. Close it again to close it all the same.')
    expect(await command($, 'close W-1')).toBe('W-1 closed')
    expect(m.dialogs).toEqual([])
  })
})

/** The row the engine stores for a prompt that a turn begins with, before that turn starts (door `prompt`). */
async function waited($: Engine, text: string): Promise<void> {
  await $.session.append({ message: { type: 'user', role: 'user', content: [{ type: 'text', text }] }, door: 'prompt', origin: { kind: 'composer' }, uuid: `w${text}` } as never)
}

describe('the words of the turn go with an order', () => {
  const words = (m: Machine, work: string): string[] => (JSON.parse(m.sys.files.get(`${OFFICE}/.crew/items/${work}.boss.json`) ?? '[]') as { text: string }[]).map(one => one.text)
  const send = async ($: Engine, more: Record<string, unknown> = {}): Promise<string> => String((await $.tool.call({ tool: 'mcp__crew__send', kind: 'order', to: 'billing', work: 'W-1', text: 'Do refunds.', ...more } as never)).result)

  session('those the turn began with and those that were folded into it; none of an earlier turn, and none where a task began it', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await his($, 'What does sales do?', 't1')
    await turnEnd($, 't1')
    await his($, 'Let refunds be split.', 't2')
    expect(await send($)).toStartWith('sent #m1 to billing')
    expect(words(m, 'W-1')).toEqual(['Let refunds be split.'])
    // Typed while the turn runs: the engine stores the row it carries it into the turn with.
    await $.prompt.submit({ text: 'By line.', origin: { kind: 'composer' }, wait: false })
    await $.session.append({ message: { type: 'attachment', name: 'queued_command', role: 'user', content: [{ type: 'text', text: '<system-reminder>\nThe user sent a new message while you were working:\nBy line.\n</system-reminder>' }] }, door: 'delivery', origin: { kind: 'composer' }, uuid: 'q1' } as never)
    expect(await send($, { text: 'By line.' })).toStartWith('sent #m2')
    expect(words(m, 'W-1')).toEqual(['Let refunds be split.', 'By line.'])
    await turnEnd($, 't2')
    await $.turn.start({ text: 'a task ended', turnId: 't3' })
    expect(await send($, { text: 'Once more.' })).toStartWith('sent #m3')
    // A subagent's call is not the model of his turn.
    await turnEnd($, 't3')
    await his($, 'Something else.', 't4')
    expect(await send($, { text: 'From an agent.', agentId: 'agent-1' })).toStartWith('sent #m4')
    expect(words(m, 'W-1')).toEqual(['Let refunds be split.', 'By line.'])
    expect(String((await $.tool.call({ tool: 'mcp__crew__work', action: 'open', title: 'More' } as never)).result)).toStartWith('W-2 opened')
    expect(words(m, 'W-2')).toEqual(['Something else.'])
  })

  session('two that were typed while a turn ran, with no tool round after them: the next turn holds both', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await his($, 'What does sales do?', 't1')
    for (const text of ['Let refunds be split.', 'By line.']) await $.prompt.submit({ text, origin: { kind: 'composer' }, wait: false })
    expect(await send($)).toStartWith('sent #m1 to billing')
    expect(words(m, 'W-1')).toEqual(['What does sales do?'])
    await turnEnd($, 't1')
    // As the engine does it: a row for each, then the turn, named after the last one.
    for (const text of ['Let refunds be split.', 'By line.']) await waited($, text)
    await $.turn.start({ text: 'By line.', turnId: 't2' })
    expect(await send($, { text: 'Split.' })).toStartWith('sent #m2')
    expect(words(m, 'W-1')).toEqual(['What does sales do?', 'Let refunds be split.', 'By line.'])
  })
})

describe('the pane', () => {
  /** What the engine is asked to give the keyboard to; `denies`: how often it says no before it does. */
  function keyboard(on: On, denies = 0): string[] {
    const asked: string[] = []

    on('ui.focus', { plugin: '*' }, async (_, e) => {
      if (e.origin.kind !== 'plugin') return {}

      asked.push(String(e.element))

      // The engine answers once that button is drawn.
      for (let turn = 0; turn < 200 && (await screen?.find({ key: String(e.element) })) === undefined; turn += 1) await Promise.resolve()

      return asked.length <= denies ? { deny: 'a dialog has the keyboard' } : {}
    })

    return asked
  }

  // What is typed goes to whoever has the keyboard: left with the prompt, the name of a submanager went to the manager's model.
  session('new…: the field gets the keyboard, a name that cannot be stands there to be corrected', async ($, on) => {
    const asked = keyboard(on)
    const m = await managed(on)

    await boot($, m)

    const drawn = await pane($)

    await drawn.press({ key: 'seat:orders' })
    await drawn.select({ key: 'under:orders', value: '*new' })
    await settled(m)
    expect(asked.at(-1)).toBe('naming:orders')

    const typed = async (): Promise<unknown> => (await drawn.find({ key: 'naming:orders' }))?.props.value

    expect(await typed()).toBeUndefined()
    await drawn.input({ key: 'naming:orders', text: 'sales' })
    await settled(m)
    expect(await typed()).toBe('sales')
    // The engine empties the field at Enter, and fills it again only with another text.
    await drawn.input({ key: 'naming:orders', text: 'sales' })
    await settled(m)
    expect(await typed()).toBe('sales ')
    await drawn.press({ key: 'unname:orders' })
    await settled(m)
    expect(asked.at(-1)).toBe(pickerKey('orders', 'under', 2))
    await drawn.select({ key: pickerKey('orders', 'under', 2), value: '*new' })
    await settled(m)
    expect(await typed()).toBeUndefined()
  })

  session('a question that is closed gives the keyboard back to the button it was asked from, also when its dialog is slow to go', async ($, on) => {
    const asked = keyboard(on, 2)
    const m = await managed(on)

    await boot($, m)

    const drawn = await pane($)

    await drawn.press({ key: 'seat:billing' })
    await settled(m)
    asked.length = 0
    await $.ui.focus({ component: 'Pane', requestId: 'crew', plugin: 'crew', element: 'fire:billing', origin: { kind: 'person' } })
    m.pick = () => undefined
    await drawn.press({ key: 'fire:billing' })
    await settled(m)
    expect(m.dialogs).toHaveLength(1)
    expect(asked.slice(0, 3)).toEqual(['fire:billing', 'fire:billing', 'fire:billing'])
  })

  session('two quick presses on a button that asks put one question; once it is answered the button asks again', async ($, on) => {
    const m = await managed(on)
    let answer = (_: string): void => undefined

    await boot($, m)

    const drawn = await pane($)

    await drawn.press({ key: 'seat:billing' })
    m.pick = () => new Promise<string>(resolve => (answer = resolve))
    void drawn.press({ key: 'fire:billing' })
    void drawn.press({ key: 'fire:billing' })
    await settled(m)
    expect(m.dialogs).toHaveLength(1)
    answer('Cancel')
    await settled(m)
    expect(m.dialogs).toHaveLength(1)
    void drawn.press({ key: 'fire:billing' })
    await settled(m)
    expect(m.dialogs).toHaveLength(2)
    answer('Cancel')
    await settled(m)
  })

  session('a question from a click, with the keyboard elsewhere, does not take it', async ($, on) => {
    const asked = keyboard(on)
    const m = await managed(on)

    await boot($, m)

    const drawn = await pane($)

    await drawn.press({ key: 'seat:billing' })
    await settled(m)
    asked.length = 0
    await $.ui.focus({ component: 'Pane', requestId: 'crew', plugin: 'crew', element: undefined, origin: { kind: 'person' } } as never)
    m.pick = () => undefined
    await drawn.press({ key: 'fire:billing' })
    await settled(m)
    expect(m.dialogs).toHaveLength(1)
    expect(asked).toEqual([])
  })

  session('Under: a pick moves the member at once; new… opens a field, Cancel closes it, a name that cannot be leaves it open', async ($, on) => {
    const m = await managed(on)

    await boot($, m)

    const drawn = await pane($)

    await drawn.press({ key: 'seat:orders' })
    await drawn.select({ key: 'under:orders', value: 'billing' })
    await settled(m)
    expect(leadOf(await roster(m), 'orders')).toBe('billing')
    expect(m.dialogs).toEqual([])

    await drawn.select({ key: pickerKey('orders', 'under', 0), value: '*new' })
    await settled(m)
    expect(await drawn.find({ key: 'naming:orders' })).toBeDefined()
    // A name that is taken: the field stays, and the answer says why.
    await drawn.input({ key: 'naming:orders', text: 'sales' })
    await settled(m)
    expect(await drawn.find({ key: 'naming:orders' })).toBeDefined()
    expect(m.toasts.at(-1)).toContain('sales')
    await drawn.press({ key: 'unname:orders' })
    await settled(m)
    expect(await drawn.find({ key: 'naming:orders' })).toBeUndefined()

    await drawn.select({ key: pickerKey('orders', 'under', 2), value: '*new' })
    await settled(m)
    await drawn.input({ key: 'naming:orders', text: ' stock ' })
    await settled(m)
    expect(await drawn.find({ key: 'naming:orders' })).toBeUndefined()
    expect(membersOf(await roster(m), 'stock')).toEqual(['orders'])
    expect(m.toasts.at(-1)).toBe('stock leads orders. It costs nothing until its first work.')
  })

  session('Members: a box puts one under it, a second press brings it back to where it was; another row closes the list', async ($, on) => {
    const m = await managed(on)

    await boot($, m)

    const drawn = await pane($)

    await drawn.press({ key: 'seat:billing' })
    await drawn.press({ key: 'team:billing' })
    await settled(m)
    await drawn.press({ key: 'tick:billing-orders' })
    await settled(m)
    expect(leadOf(await roster(m), 'orders')).toBe('billing')
    await drawn.press({ key: 'tick:billing-orders' })
    await settled(m)
    expect(leadOf(await roster(m), 'orders')).toBe('sales')
    await drawn.press({ key: 'tick:billing-payments' })
    await settled(m)
    expect(leadOf(await roster(m), 'payments')).toBe('manager')
    // Two quick ones, pressed on one drawing: there and back, and not the same move twice.
    void drawn.press({ key: 'tick:billing-orders' })
    void drawn.press({ key: 'tick:billing-orders' })
    await settled(m)
    expect(leadOf(await roster(m), 'orders')).toBe('sales')
    void drawn.press({ key: 'tick:billing-orders' })
    await settled(m)
    expect(leadOf(await roster(m), 'orders')).toBe('billing')
    await drawn.press({ key: 'tick:billing-orders' })
    await settled(m)
    await drawn.press({ key: 'seat:sales' })
    await settled(m)
    expect(await drawn.find({ key: 'tick:sales-orders' })).toBeUndefined()
    expect(m.dialogs).toEqual([])
  })

  session('Hand to: the piece goes to whom the member stands under, and nothing is asked', async ($, on) => {
    const m = await managed(on, { open: [order('sales', 'payments', 'W-1', { id: 'sa1' }), order('manager', 'sales', 'W-1', { id: 'm1' })] })

    await boot($, m)

    const drawn = await pane($)

    await drawn.press({ key: 'seat:payments' })
    await drawn.press({ key: 'hand:payments-W-1' })
    await settled(m)
    expect(m.toasts.at(-1)).toBe('billing leads W-1 of payments now.')
    expect(m.dialogs).toEqual([])
  })

  session('Fire: who takes over first, then whether; a closed question fires nobody', async ($, on) => {
    const m = await managed(on)

    await boot($, m)

    const drawn = await pane($)

    await drawn.press({ key: 'seat:billing' })
    m.pick = () => undefined
    await drawn.press({ key: 'fire:billing' })
    await settled(m)
    expect(m.dialogs).toEqual([{ question: 'Fire billing. Who takes over payments, invoices?', labels: ['Cancel', 'the manager', 'sales'] }])
    m.pick = question => (question.includes('Who takes over') ? 'sales' : 'Cancel')
    await drawn.press({ key: 'fire:billing' })
    await settled(m)
    expect(m.dialogs.at(-1)?.question).toContain('sales takes over: payments, invoices.')
    expect((await roster(m)).members.map(one => one.name)).toContain('billing')
    // A name that is typed there and is no submanager's is answered, and nobody is fired.
    m.pick = question => (question.includes('Who takes over') ? 'salez' : 'Fire')
    await drawn.press({ key: 'fire:billing' })
    await settled(m)
    expect(m.toasts.at(-1)).toBe('no submanager salez · submanagers: billing, sales')
    m.pick = question => (question.includes('Who takes over') ? 'the manager' : 'Fire')
    await drawn.press({ key: 'fire:billing' })
    for (let n = 0; n < 20; n++) await settled(m)
    expect((await roster(m)).members.map(one => one.name)).not.toContain('billing')
    expect(leadOf(await roster(m), 'payments')).toBe('manager')
  })

  session('the last submanager goes: nobody else could take over, so only whether is asked', async ($, on) => {
    const m = await managed(on, { crew: shop(['billing']) })

    await boot($, m)

    const drawn = await pane($)

    await drawn.press({ key: 'seat:billing' })
    await drawn.press({ key: 'fire:billing' })
    await settled(m)
    expect(m.dialogs).toHaveLength(1)
    expect(m.dialogs[0]?.question).toContain('The manager takes over: payments, invoices.')
  })

  session('Close asks while somebody works on it; positions that cannot be read stand on top', async ($, on) => {
    const m = await managed(on)

    await saveHost(m.sys, OFFICE, { ...newHost(), ledger: { ...newLedger(), open: [order('manager', 'payments', 'W-1', { deliveredAt: NOON })] } })
    await boot($, m)

    const drawn = await pane($)

    await drawn.press({ key: 'tab:work' })
    await drawn.press({ key: 'work:W-1' })
    await drawn.press({ key: 'close:W-1' })
    await settled(m)
    expect(m.dialogs).toEqual([{ question: 'payments still has to report on W-1. Close it all the same?', labels: ['Cancel', 'Close'] }])
    expect((await roster(m)).works[0]?.closedAt).toBe(null)
    m.pick = () => 'Close'
    await drawn.press({ key: 'close:W-1' })
    await settled(m)
    expect((await roster(m)).works[0]?.closedAt).not.toBe(null)

    for (const file of ['modules.json', 'modules.bak.json']) m.sys.files.set(`${OFFICE}/.crew/${file}`, 'no')
    m.sys.clock.now = m.clock.now()
    await m.sys.write(`${OFFICE}/.crew/modules.json`, 'not')
    await m.clock.advance(20_000)
    await m.clock.settle()
    expect((await drawn.findAll({ type: 'Text' })).map(one => one.text).join('\n')).toContain('positions unreadable: ')
  })
})

describe('the session of a submanager', () => {
  const RUN = { CREW_SEAT: 'billing', CREW_OFFICE: OFFICE }

  session('a run: its rules, and the tools of a submanager in place of a member’s', async ($, on) => {
    const m = await managed(on, { seat: 'billing', env: RUN, open: [order('manager', 'billing', 'W-1')] })

    await $.session.start({ cwd: m.session.cwd, surface: null, isInteractive: false })
    await m.clock.settle()
    expect(m.tools.map(tool => [tool.name, tool.description])).toEqual(SUB_TOOLS.map(tool => [tool.name, tool.description]))
    expect((await $.prompt.compose({ model: 'claude-opus-5', promptModel: 'claude-opus-5', surfaces: ['terminal'], tools: [], outputStyle: null, traits: [] })).sections.find(one => one.id === 'crew:rules')?.text).toBe(SUB_RULES)
    expect(String((await $.tool.call({ tool: 'mcp__crew__send', kind: 'order', to: 'payments', work: 'W-1', text: 'Your part.' } as never)).result)).toStartWith('sent #bi1 to payments')
    // In a run the office started nothing is typed, and an order needs its item.
    expect(String((await $.tool.call({ tool: 'mcp__crew__send', kind: 'order', to: 'payments', text: 'More.' } as never)).result)).toStartWith('NOT SENT: an order needs work=<id>.')
  })

  session('a member of its module has a member’s', async ($, on) => {
    const m = await managed(on, { seat: 'payments', env: { CREW_SEAT: 'payments', CREW_OFFICE: OFFICE } })

    await $.session.start({ cwd: m.session.cwd, surface: null, isInteractive: false })
    await m.clock.settle()
    expect(m.tools.find(tool => tool.name === 'send')?.description).toBe(MEMBER_TOOLS[0]?.description ?? '')
    expect(m.tools.map(tool => tool.name)).not.toContain('decide')
    expect((await $.prompt.compose({ model: 'claude-opus-5', promptModel: 'claude-opus-5', surfaces: ['terminal'], tools: [], outputStyle: null, traits: [] })).sections.find(one => one.id === 'crew:rules')?.text).toBe(MEMBER_RULES)
    expect(MANAGER_TOOLS.map(tool => tool.name)).toContain('decide')
  })

  session('its own window: what the boss types there becomes work when it gives out an order; a dropped prompt does not', async ($, on) => {
    const m = await managed(on, { seat: 'billing' })
    const send = async (text: string): Promise<string> => String((await $.tool.call({ tool: 'mcp__crew__send', kind: 'order', to: 'payments', text } as never)).result)

    m.registry.set(`office:${OFFICE}`, { nonce: 'other:1', beat: NOON })
    await boot($, m)
    m.entering = () => 'no'
    await $.prompt.submit({ text: 'Split refunds.', origin: { kind: 'composer' }, wait: false })
    expect(await send('Split.')).toStartWith('NOT SENT: an order needs work=<id>')
    m.entering = () => undefined
    await his($, 'Split refunds.', 't1')
    expect(await send('Split.')).toBe('sent #bi1 to payments, in the work item the office opens for what the boss typed; you lead it')
    await turnEnd($, 't1')
    await $.turn.start({ text: 'a task ended', turnId: 't2' })
    expect(await send('More.')).toStartWith('NOT SENT: an order needs work=<id>')

    const [line] = await wrote(m, 'billing')

    expect(line).toMatchObject({ to: 'payments', said: 'Split refunds.' })
    expect(line?.work).toStartWith('talk-')
  })

  session('its own window: an agent’s call is not on the boss’s word; what they type while it works counts once the engine has folded it in', async ($, on) => {
    const m = await managed(on, { seat: 'billing' })
    const send = async (more: Record<string, unknown> = {}): Promise<string> => String((await $.tool.call({ tool: 'mcp__crew__send', kind: 'order', to: 'payments', text: 'Split.', ...more } as never)).result)
    const typed = (text: string) => $.prompt.submit({ text, origin: { kind: 'composer' }, wait: false })
    const row = (text: string, origin = 'composer', agentId?: string) =>
      $.session.append({ message: { type: 'attachment', name: 'queued_command', role: 'user', content: [{ type: 'text', text: `<system-reminder>\nThe user sent a new message while you were working:\n${text}\n</system-reminder>` }] }, door: 'delivery', origin: { kind: origin }, uuid: `q${text.length}${origin}${agentId ?? ''}`, ...(agentId === undefined ? {} : { agentId }) } as never)

    m.registry.set(`office:${OFFICE}`, { nonce: 'other:1', beat: NOON })
    await boot($, m)
    await $.turn.start({ text: 'a task ended: Split refunds.', turnId: 't1' })
    await typed('Split refunds.')
    expect(await send()).toStartWith('NOT SENT: an order needs work=<id>')
    // A row of an agent’s conversation, and one that somebody else sent.
    await row('Split refunds.', 'composer', 'a1')
    await row('Split refunds.', 'peer')
    expect(await send()).toStartWith('NOT SENT: an order needs work=<id>')
    await row('Split refunds.')
    expect(await send({ agentId: 'a1' })).toStartWith('NOT SENT: an order needs work=<id>')
    expect(await send()).toBe('sent #bi1 to payments, in the work item the office opens for what the boss typed; you lead it')
    await turnEnd($, 't1')
    expect(await send()).toStartWith('NOT SENT: an order needs work=<id>')
    expect((await wrote(m, 'billing')).map(env => env.said)).toEqual(['Split refunds.'])
  })

  session('its own window: two prompts that waited for the turn before go with the order together', async ($, on) => {
    const m = await managed(on, { seat: 'billing' })

    m.registry.set(`office:${OFFICE}`, { nonce: 'other:1', beat: NOON })
    await boot($, m)
    await his($, 'Only think.', 't1')
    for (const text of ['Split refunds.', 'By line.']) await $.prompt.submit({ text, origin: { kind: 'composer' }, wait: false })
    await turnEnd($, 't1')
    for (const text of ['Split refunds.', 'By line.']) await waited($, text)
    await $.turn.start({ text: 'By line.', turnId: 't2' })
    expect(String((await $.tool.call({ tool: 'mcp__crew__send', kind: 'order', to: 'payments', text: 'Split.' } as never)).result)).toStartWith('sent #bi1')
    expect((await wrote(m, 'billing')).map(env => env.said)).toEqual(['Split refunds.\n\nBy line.'])
  })
})
