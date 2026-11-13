import type { On } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'
import type { Engine, TestBody } from 'claude-code/testing'

import { addMember, newCrew } from '../src/core/config'
import type { CrewFile } from '../src/core/types'
import { loadCrew, officePaths, saveCrew } from '../src/io/office'
import { createMember } from '../src/member/member'
import { HOME, NOON, machine, rest } from './helpers/kit'
import type { Machine } from './helpers/kit'

// The pane in the wiring (hooks/register.tsx; design E10 to E17 and E28): it opens by itself, a second terminal
// draws it view only, the open row's pickers and buttons reach the office, and `compact` and `clear` ask first. What
// the pane draws from a view is in tests/pane.test.tsx; the office's side of each action is in the office's tests.

const CODE = `${HOME}/code`
const OFFICE = `${HOME}/crew/shop`
const PATHS = officePaths(OFFICE)
const SID = 'aaaaaaaa-0000-4000-8000-000000000001'
const OLD = 'bbbbbbbb-0000-4000-8000-000000000002'
const SID_ORDERS = '11111111-1111-4111-8111-111111111111'
const SID_PAYMENTS = '22222222-2222-4222-8222-222222222222'
const REPOS = { [`${CODE}/orders/go.mod`]: 'module orders\n', [`${CODE}/payments/go.mod`]: 'module payments\n' }
const SURFACES = ['terminal', 'desktop'] as const
const MAIL_DENY = 'This turn was started by team mail. In it only the crew tools work, and Read, Glob, Grep, Edit and Write inside the office (writes: work/ and ARCHITECTURE.md). Anything else only the boss can ask for: say so in your last line.'

const COMPACT_ORDERS = 'Compact orders? Its chat history is replaced by a summary.'
const CLEAR_PAYMENTS = 'Clear payments? It forgets its chat history. Its notes, its card and its open orders stay.'

const PANE = {
  plugin: 'crew',
  component: 'Pane',
  requestId: 'crew',
  props: { title: 'Crew', isFocused: true, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

function session(name: string, body: TestBody): void {
  test(name, async ($, on) => {
    try {
      await body($, on)
    } finally {
      await rest()
    }
  })
}

/** The shop's crew file: `orders` and `payments`, both of which have run before. */
function shop(managerId: string = SID): CrewFile {
  let made = newCrew('shop', managerId, NOON)

  for (const [name, sessionId] of [
    ['orders', SID_ORDERS],
    ['payments', SID_PAYMENTS],
  ] as const) {
    const added = addMember(made, { name, kind: 'service', root: `${CODE}/${name}`, office: OFFICE, protect: [], sessionId, now: NOON })

    if ('error' in added) throw new Error(added.error)

    made = added.crew
  }

  return { ...made, members: made.members.map(member => ({ ...member, started: true })) }
}

/** A machine that holds the shop's office, with this session as its manager. */
async function managed(on: On): Promise<Machine> {
  const m = machine(on, { files: REPOS, store: { 'crew:shop': { office: OFFICE }, [`seat:${SID}`]: { office: OFFICE, seat: 'manager' } } })

  await saveCrew(m.sys, OFFICE, shop())

  return m
}

/** The same office while another terminal runs it (its beat is of this moment): this session's office only looks on. */
async function watching(on: On): Promise<Machine> {
  const m = machine(on, {
    files: REPOS,
    store: { 'crew:shop': { office: OFFICE }, [`seat:${SID}`]: { office: OFFICE, seat: 'manager' }, [`office:${OFFICE}`]: { nonce: `${OLD}:1`, beat: NOON } },
  })

  await saveCrew(m.sys, OFFICE, shop())

  return m
}

function boot($: Engine, m: Machine, interactive = true): Promise<{ cwd: string }> {
  return $.session.start({ cwd: m.session.cwd, surface: interactive ? 'terminal' : null, isInteractive: interactive })
}

async function crew($: Engine, args: string): Promise<string> {
  return (await $.command.run({ command: 'crew', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 } })).text ?? ''
}

function pane($: Engine, surface: (typeof SURFACES)[number] = 'terminal') {
  return $.ui.mount({ ...PANE, surface })
}

type Drawn = Awaited<ReturnType<typeof pane>>

/** Every control of the drawn pane, top to bottom, as `<tag> <key>`. */
async function keys(drawn: Drawn): Promise<string[]> {
  return [...(await drawn.findAll({ type: 'Button' })), ...(await drawn.findAll({ type: 'Select' })), ...(await drawn.findAll({ type: 'Input' }))].map(one => `${one.type} ${String(one.key)}`)
}

async function roster(m: Machine): Promise<CrewFile> {
  const got = await loadCrew(m.sys, OFFICE)

  if (got.state !== 'ok') throw new Error('no crew.json that can be read')

  return got.crew
}

const memberOf = async (m: Machine, name: string) => (await roster(m)).members.find(one => one.name === name)

/** Time passes, a second at a time, until `done` holds. */
async function until(m: Machine, what: string, done: () => boolean | Promise<boolean>): Promise<void> {
  for (let passed = 0; passed <= 600; passed++) {
    await m.clock.settle()

    if (await done()) return

    await m.clock.advance(1000)
  }

  throw new Error(`ten minutes passed and it never happened: ${what}`)
}

/** A turn of the manager that the office started: `orders` escalates, the office hands the mail over, the turn begins with it. */
async function mailTurn($: Engine, m: Machine, turnId: string): Promise<void> {
  m.sys.clock.now = m.clock.now()

  const side = createMember({ sys: m.sys, office: OFFICE, seat: 'orders', cwd: `${CODE}/orders`, pluginRoot: '/opt/crew', sessionId: SID_ORDERS, hosted: false })

  if (!(await side.start())) throw new Error('orders has no seat')

  const said = await side.send({ kind: 'escalate', category: 'blocked', text: 'The payments API key is missing.' })

  if (!said.startsWith('sent')) throw new Error(said)

  const handed = (): string[] => m.prompts.filter(prompt => prompt.origin === 'plugin').map(prompt => prompt.text)

  await until(m, 'the office hands the mail over', () => handed().length >= 1)
  await $.turn.start({ text: handed()[0] ?? '', turnId })
}

// ---------------------------------------------------------------------------------------------------------------

describe('the pane opens itself (design E28)', () => {
  session('a session that takes the manager’s seat opens it once, unasked: without the focus; /crew asks for it', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await m.clock.settle()
    expect(m.opened).toEqual([{ id: 'crew', title: 'Crew · shop' }])
    expect(m.focused).toBe(0)

    expect(await crew($, '')).toBe('')
    expect(m.opened).toHaveLength(2)
    expect(m.focused).toBe(1)
  })

  session('a `-p` run of the manager’s conversation opens none: nobody sits at it', async ($, on) => {
    const m = await managed(on)

    await boot($, m, false)
    await m.clock.settle()
    expect(await crew($, 'status')).toStartWith('manager')
    expect(m.opened).toEqual([])
  })

  session('a session with no seat opens none', async ($, on) => {
    const m = machine(on, { files: REPOS })

    await boot($, m)
    await m.clock.settle()
    expect(m.opened).toEqual([])
  })

  session('a pane that cannot be opened stops nothing: the seat is taken all the same', async ($, on) => {
    const m = await managed(on)

    m.openError = 'no screen'
    await boot($, m)
    await m.clock.settle()
    expect(m.opened).toEqual([])
    expect(await crew($, 'status')).toStartWith('manager')
  })
})

describe('a second terminal that looks on (design E16, E28)', () => {
  session('opens the pane too and draws it view only: why it is not working first, the rows under it, nothing to set or press', async ($, on) => {
    const m = await watching(on)

    await boot($, m)
    await m.clock.settle()
    expect(m.opened).toEqual([{ id: 'crew', title: 'Crew · shop' }])

    for (const surface of SURFACES) {
      const drawn = await pane($, surface)

      expect((await drawn.find({ type: 'Text', text: /another terminal/ }))?.text).toBe('the office is running in another terminal')
      await drawn.press({ key: 'seat:orders' })
      expect(await keys(drawn)).toEqual(['Button tab:team', 'Button tab:work', 'Button tab:mail', 'Button seat:manager', 'Button seat:orders', 'Button seat:payments'])
      await drawn.press({ key: 'seat:manager' })
      expect(await keys(drawn)).toEqual(['Button tab:team', 'Button tab:work', 'Button tab:mail', 'Button seat:manager', 'Button seat:orders', 'Button seat:payments'])
      await drawn.press({ key: 'seat:manager' })
      await drawn.unmount()
    }

    // The other terminal's office is gone: this one takes the folder, and its pane has its controls.
    await m.clock.advance(60_000)
    await until(m, 'this office takes the folder', async () => !(await crew($, 'status')).includes('another terminal'))

    const drawn = await pane($)

    await drawn.press({ key: 'seat:orders' })
    expect(await keys(drawn)).toContain('Button stop:orders')
    expect(await keys(drawn)).toContain('Input hire')
    await drawn.unmount()
  })
})

describe('the open row reaches the office (design E13, E15)', () => {
  session('compact at and limit: a pick sets the member’s own value, and the manager’s on its row; the answer is shown', async ($, on) => {
    const m = await managed(on)

    await boot($, m)

    const drawn = await pane($)

    await drawn.press({ key: 'seat:orders' })
    expect((await drawn.find({ key: 'compactat:orders' }))?.props.value).toBe('default')
    expect((await drawn.find({ key: 'limit:orders' }))?.props.value).toBe('none')

    await drawn.select({ key: 'compactat:orders', value: '40%' })
    await drawn.select({ key: 'limit:orders', value: '$5' })
    await m.clock.settle()
    expect((await memberOf(m, 'orders'))?.settings).toEqual({ compactAt: 40, limit: 5 })
    expect((await drawn.find({ key: 'compactat:orders' }))?.props.value).toBe('40%')
    expect((await drawn.find({ key: 'limit:orders' }))?.props.value).toBe('$5')
    expect(m.toasts.slice(-2)).toEqual(['orders: compact at 40%', 'orders: limit $5.00 a month · $0.00 spent'])

    await drawn.select({ key: 'compactat:orders', value: 'default' })
    await drawn.select({ key: 'limit:orders', value: 'default' })
    await m.clock.settle()
    expect((await memberOf(m, 'orders'))?.settings).toEqual({})

    await drawn.press({ key: 'seat:manager' })
    await drawn.select({ key: 'compactat:manager', value: '60%' })
    await drawn.select({ key: 'limit:manager', value: '$20' })
    await m.clock.settle()
    expect((await roster(m)).manager).toMatchObject({ compactAt: 60, limit: 20 })
    expect((await drawn.find({ key: 'compactat:manager' }))?.props.value).toBe('60%')
    expect((await drawn.find({ key: 'limit:manager' }))?.props.value).toBe('$20')
    await drawn.unmount()
  })

  session('`open` starts the member’s window and shows the office’s answer; a window that is opening has no `open`', async ($, on) => {
    const m = await managed(on)
    const started: { argv: string[]; cwd: string | undefined }[] = []

    m.sys.onExec((argv, opts) => {
      if (argv.includes('--version')) return { code: 0, stdout: '2.1.319 (Claude Code)\n', stderr: '' }
      if (argv.includes('agents')) return { code: 0, stdout: '[]', stderr: '' }
      if (argv[0] === 'uname') return { code: 0, stdout: 'Linux 6.8.0-45-generic\n', stderr: '' }
      if (argv[0] !== 'chmod') started.push({ argv, cwd: opts?.cwd })

      return { code: 0, stdout: '', stderr: '' }
    })
    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)

    await drawn.press({ key: 'seat:orders' })
    expect((await drawn.find({ key: 'open:orders' }))?.props.label).toBe('open')
    // The path of its window script is the last line of the row: what he starts by hand when no terminal comes.
    expect(await drawn.find({ type: 'Text', text: `${PATHS.openDir}/orders.sh` })).toBeDefined()

    await drawn.press({ key: 'open:orders' })
    await m.clock.settle()
    expect(m.toasts.at(-1)).toBe('orders: opening its window')
    expect(started.map(one => [one.argv[0], one.argv.at(-1), one.cwd])).toEqual([['sh', './orders.sh', PATHS.openDir]])
    expect(await drawn.find({ key: 'open:orders' })).toBeUndefined()
    expect(await drawn.find({ key: 'stop:orders' })).toBeDefined()
    await drawn.unmount()
  })
})

describe('`open` where no terminal can be started from here (Linux under Windows, design E19)', () => {
  session('the answer is the script’s path: a toast clips, so it is a transcript line too, whole', async ($, on) => {
    const m = await managed(on)

    m.sys.onExec(argv => {
      if (argv.includes('--version')) return { code: 0, stdout: '2.1.319 (Claude Code)\n', stderr: '' }
      if (argv.includes('agents')) return { code: 0, stdout: '[]', stderr: '' }
      if (argv[0] === 'uname') return { code: 0, stdout: 'Linux 5.15.167.4-microsoft-standard-WSL2\n', stderr: '' }

      return { code: 0, stdout: '', stderr: '' }
    })
    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)
    const lines = m.lines.length

    await drawn.press({ key: 'seat:orders' })
    await drawn.press({ key: 'open:orders' })
    await m.clock.settle()
    expect(m.toasts.at(-1)).toBe(`${PATHS.openDir}/orders.sh`)
    expect(m.lines.slice(lines)).toEqual([`${PATHS.openDir}/orders.sh`])

    // An answer about the seat is one short line: a toast alone.
    await drawn.press({ key: 'state:orders' })
    await m.clock.settle()
    expect(m.toasts.at(-1)).toBe('orders: paused')
    expect(m.lines.slice(lines)).toHaveLength(1)
    await drawn.unmount()
  })
})

describe('compact and clear ask first (design E10, E12)', () => {
  session('compact: the design’s question with `Compact` and `Cancel`; only `Compact` goes on, `Cancel` and a closed dialog do nothing', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)

    await drawn.press({ key: 'seat:orders' })

    // He closes the dialog, then picks Cancel.
    await drawn.press({ key: 'compact:orders' })
    await m.clock.settle()
    m.pick = () => 'Cancel'
    await drawn.press({ key: 'compact:orders' })
    await m.clock.settle()
    expect(m.dialogs).toEqual([
      { question: COMPACT_ORDERS, labels: ['Compact', 'Cancel'] },
      { question: COMPACT_ORDERS, labels: ['Compact', 'Cancel'] },
    ])
    expect(m.sys.spawned).toEqual([])
    expect(m.toasts).toEqual([])

    m.pick = () => 'Compact'
    await drawn.press({ key: 'compact:orders' })
    await m.clock.settle()
    expect(m.toasts).toEqual(['orders: compacting'])
    expect(m.sys.spawned.map(run => [run.env.CREW_SEAT, run.input.includes('"/compact ')])).toEqual([['orders', true]])
    await drawn.unmount()
  })

  session('clear: the design’s question with `Clear` and `Cancel`; only `Clear` gives the member a new conversation', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)

    await drawn.press({ key: 'seat:payments' })
    await drawn.press({ key: 'clear:payments' })
    await m.clock.settle()
    m.pick = () => 'Cancel'
    await drawn.press({ key: 'clear:payments' })
    await m.clock.settle()
    expect(m.dialogs).toEqual([
      { question: CLEAR_PAYMENTS, labels: ['Clear', 'Cancel'] },
      { question: CLEAR_PAYMENTS, labels: ['Clear', 'Cancel'] },
    ])
    expect((await memberOf(m, 'payments'))?.sessionId).toBe(SID_PAYMENTS)
    expect(m.toasts).toEqual([])

    m.pick = () => 'Clear'
    await drawn.press({ key: 'clear:payments' })
    await m.clock.settle()
    expect(m.toasts).toEqual(['payments: cleared'])
    expect((await memberOf(m, 'payments'))?.sessionId).not.toBe(SID_PAYMENTS)
    expect((await memberOf(m, 'payments'))?.started).toBe(false)
    await drawn.unmount()
  })

  session('a question that cannot be shown is said in a toast, and nothing is compacted or cleared', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await m.clock.settle()
    m.pick = () => {
      throw new Error('no dialog here')
    }

    const drawn = await pane($)

    await drawn.press({ key: 'seat:orders' })
    await drawn.press({ key: 'compact:orders' })
    await drawn.press({ key: 'clear:orders' })
    await m.clock.settle()
    expect(m.toasts).toHaveLength(2)
    expect(m.toasts[0]).toStartWith('orders: not compacted: ')
    expect(m.toasts[1]).toStartWith('orders: not cleared: ')
    expect(m.sys.spawned).toEqual([])
    expect((await memberOf(m, 'orders'))?.sessionId).toBe(SID_ORDERS)
    await drawn.unmount()
  })

  session('the manager’s row: its `compact` asks, then the wiring compacts this conversation itself; the office’s member compaction is not asked', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await m.clock.settle()
    m.usage.tokens = 150_000
    m.compaction.after = 18_000

    const drawn = await pane($)

    await drawn.press({ key: 'seat:manager' })
    await drawn.press({ key: 'compact:manager' })
    await m.clock.settle()
    expect(m.dialogs).toEqual([{ question: 'Compact manager? Its chat history is replaced by a summary.', labels: ['Compact', 'Cancel'] }])
    expect(m.compaction.asked).toBe(0)
    expect(m.toasts).toEqual([])

    m.pick = () => 'Compact'
    await drawn.press({ key: 'compact:manager' })
    await m.clock.advance(5000)
    await m.clock.settle()
    expect(m.compaction.asked).toBe(1)
    expect(m.toasts).toEqual(['manager: compacting', 'manager: compacted, 9%'])
    expect(m.lines.at(-1)).toBe('manager: compacted, 9%')
    expect(m.sys.spawned).toEqual([])

    // During a turn the engine is not asked.
    await $.turn.start({ text: 'a prompt', turnId: 't1' })
    await drawn.press({ key: 'compact:manager' })
    await m.clock.advance(5000)
    await m.clock.settle()
    expect(m.toasts.at(-1)).toBe('manager is working')
    expect(m.compaction.asked).toBe(1)
    await $.turn.complete({ answer: 'ok', durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer' })
    await m.clock.settle()
    await drawn.unmount()
  })

  session('while the manager reads team mail the guard still refuses a question of the model, and the pane’s own question is shown', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await mailTurn($, m, 't1')

    const question = { question: 'May I?', header: 'x', options: [{ label: 'Yes', description: '' }, { label: 'No', description: '' }], multiSelect: false }

    expect(await $.tool.call({ tool: 'AskUserQuestion', questions: [question] })).toEqual({ deny: MAIL_DENY })
    expect(m.dialogs).toEqual([])

    m.pick = () => 'Compact'

    const drawn = await pane($)

    await drawn.press({ key: 'seat:orders' })
    await drawn.press({ key: 'compact:orders' })
    await m.clock.settle()
    expect(m.dialogs).toEqual([{ question: COMPACT_ORDERS, labels: ['Compact', 'Cancel'] }])
    expect(m.toasts.at(-1)).toBe('orders: compacting')
    await drawn.unmount()
  })
})

describe('the stored tags (design E17)', () => {
  session('where the boss is in the pane is kept under the tag pane-3: the open row holds other controls than before', async ($, on) => {
    const kept: { shape: string; value: Record<string, unknown> }[] = []

    on('state.set', { plugin: 'crew', key: 'pane' }, (_, e, next) => {
      kept.push({ shape: e.value.shape, value: { ...e.value.value } })

      return next(e)
    })

    const m = await managed(on)

    await boot($, m)

    const drawn = await pane($)

    await drawn.press({ key: 'seat:orders' })
    await drawn.press({ key: 'tab:mail' })
    expect(kept).toEqual([
      { shape: 'pane-3', value: { tab: 'team', seat: 'orders', work: '' } },
      { shape: 'pane-3', value: { tab: 'mail', seat: 'orders', work: '' } },
    ])
    await drawn.unmount()
  })
})
