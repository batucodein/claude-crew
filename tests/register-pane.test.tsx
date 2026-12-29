import type { On } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'
import type { Engine, TestBody } from 'claude-code/testing'

import { addMember, newCrew } from '../src/core/config'
import { countWords, holdsWords, knownWords, pairWords } from '../src/core/coresync'
import { localMonth } from '../src/core/text'
import type { CrewFile, View } from '../src/core/types'
import { loadCrew, loadHost, newHost, officePaths, saveCrew, saveHost } from '../src/io/office'
import { localOffset } from '../src/io/sys'
import { createMember } from '../src/member/member'
import { HOME, NOON, machine, rest } from './helpers/kit'
import type { Machine } from './helpers/kit'
import { MODELS, answerOf, asksModels } from './helpers/models'

// The pane in the wiring (hooks/register.tsx; design E10 to E17 and E28): it opens by itself, a second terminal
// draws it view only, the pickers and buttons of the details reach the office, `compact` and `clear` ask first, and so
// does `sync` (step 7, part B), whose question has three answers; with it the command `/crew sync`. What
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
      screen = undefined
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

/** The pane that was mounted last. */
let screen: { find: (query: { key: string }) => Promise<unknown> } | undefined

async function pane($: Engine, surface: (typeof SURFACES)[number] = 'terminal') {
  const drawn = await $.ui.mount({ ...PANE, surface })

  screen = drawn

  return drawn
}

type Drawn = Awaited<ReturnType<typeof pane>>

/** The keyboard of the pane as the engine has it: a request for a button is answered once that button is drawn, and the boss's own step at once. Comes back with the keys that are asked for. */
function keyboard(on: On): string[] {
  const asked: string[] = []

  on('ui.focus', { plugin: '*' }, async (_, e) => {
    if (e.origin.kind !== 'plugin') return {}

    asked.push(String(e.element))

    for (let turn = 0; turn < 200 && screen !== undefined && (await screen.find({ key: String(e.element) })) === undefined; turn += 1) await Promise.resolve()

    return {}
  })

  return asked
}

const TABS = ['Button tab:team', 'Button tab:work', 'Button tab:mail', 'Button tab:notes', 'Button tab:rules']
/** The controls above each of the three tabs that stand under `Rules`. */
const RULES = [...TABS, 'Button tab:permissions', 'Button tab:instructions', 'Button tab:hooks']

/** What a seat's row says, open or not, with one blank where it has more. */
async function rowOf(drawn: Drawn, seat: string): Promise<string> {
  return ((await drawn.find({ key: `seat:${seat}` })) ?? (await drawn.find({ key: `seat:${seat}:open` })))?.text.replace(/\s+/g, ' ') ?? ''
}

/** Goes to one of the three. */
async function rules(drawn: Drawn, tab: 'permissions' | 'instructions' | 'hooks'): Promise<void> {
  await drawn.press({ key: 'tab:rules' })
  await drawn.press({ key: `tab:${tab}` })
}

/** Time enough for all three tries to put the keyboard back. One sleep begins where the one before it ends, so the clock goes on in steps. */
async function settled(m: Machine): Promise<void> {
  for (const ms of [10, 50, 250, 50]) {
    await m.clock.advance(ms)
    await m.clock.settle()
  }
}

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
      expect(await keys(drawn)).toEqual([...TABS, 'Button seat:manager', 'Button seat:orders:open', 'Button seat:payments', 'Button title:seat:orders'])
      await drawn.press({ key: 'seat:manager' })
      expect(await keys(drawn)).toEqual([...TABS, 'Button seat:manager:open', 'Button seat:orders', 'Button seat:payments', 'Button title:seat:manager'])
      await drawn.press({ key: 'seat:manager:open' })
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

describe('the details reach the office (design E13, E15)', () => {
  session('compact at and limit: a pick sets the member’s own value, and the manager’s on its row; the answer is shown', async ($, on) => {
    const m = await managed(on)

    await boot($, m)

    const drawn = await pane($)

    await drawn.press({ key: 'seat:orders' })
    expect((await drawn.find({ key: 'compactat:orders' }))?.props.value).toBe('default')
    expect((await drawn.find({ key: 'limit:orders' }))?.props.value).toBe('default')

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

  session('an amount that is typed: `other…` puts a field in the place of the picker; what the setting cannot have leaves it open and says why, what it can is set', async ($, on) => {
    const asked = keyboard(on)
    const m = await managed(on)

    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)
    // Until the keyboard is where it belongs a pick counts on that button alone.
    const type = async (key: string, text: string): Promise<void> => {
      await drawn.input({ key, text })
      await settled(m)
    }

    await drawn.press({ key: 'seat:orders' })
    await m.clock.settle()
    asked.length = 0
    await drawn.select({ key: 'limit:orders', value: 'other' })
    await m.clock.settle()
    // The keyboard goes to the field, and nothing is set yet.
    expect(asked).toEqual(['field:limit:orders'])
    expect(await drawn.find({ key: 'limit:orders' })).toBeUndefined()
    expect((await memberOf(m, 'orders'))?.settings).toEqual({})
    expect(m.toasts).toEqual([])

    await type('field:limit:orders', '0,5')
    expect(m.toasts.at(-1)).toBe('limit is US dollars a month above 0, like 5 or 12.50, or none.')
    // What was typed stands in the field, to be corrected; also when the same comes twice, for which the engine needs another text.
    expect((await drawn.find({ key: 'field:limit:orders' }))?.props.value).toBe('0,5')
    await type('field:limit:orders', '0,5')
    expect((await drawn.find({ key: 'field:limit:orders' }))?.props.value).toBe('0,5 ')
    await type('field:limit:orders', '0,5 ')
    expect((await drawn.find({ key: 'field:limit:orders' }))?.props.value).toBe('0,5')

    asked.length = 0
    await type('field:limit:orders', ' 12.50 ')
    expect(m.toasts.at(-1)).toBe('orders: limit $12.50 a month · $0.00 spent')
    expect((await memberOf(m, 'orders'))?.settings).toEqual({ limit: 12.5 })
    // The keyboard goes to the seat's name: in the menu of the picker that comes back one more Enter would take the amount
    // back. And the picker is a new one, since the engine goes on showing what was picked last in the old one, `other…`.
    expect([...new Set(asked)]).toEqual(['title:seat:orders'])
    expect(await drawn.find({ key: 'limit:orders' })).toBeUndefined()
    expect((await drawn.find({ key: 'limit:orders:1' }))?.props.value).toBe('$12.50')

    await drawn.select({ key: 'compactat:orders:1', value: 'other' })
    // Another field, or the same one opened anew, starts empty.
    expect((await drawn.find({ key: 'field:compactat:orders' }))?.props.value).toBeUndefined()
    await type('field:compactat:orders', '7')
    expect(m.toasts.at(-1)).toBe('compactAt is a whole percentage from 10 to 95, or default.')
    await type('field:compactat:orders', '45')
    expect((await memberOf(m, 'orders'))?.settings).toEqual({ limit: 12.5, compactAt: 45 })
    expect((await drawn.find({ key: 'compactat:orders:2' }))?.props.value).toBe('45%')

    // Left as it was: by `Cancel` and by an empty line, which lead back to the picker, and by going to another seat.
    const toasts = m.toasts.length

    asked.length = 0
    await drawn.select({ key: 'limit:orders:2', value: 'other' })
    await m.clock.settle()
    await drawn.press({ key: 'cancel:orders' })
    await settled(m)
    expect([...new Set(asked)]).toEqual(['field:limit:orders', 'limit:orders:3'])
    expect((await drawn.find({ key: 'limit:orders:3' }))?.props.value).toBe('$12.50')
    await drawn.select({ key: 'limit:orders:3', value: 'other' })
    await type('field:limit:orders', '  ')
    expect((await drawn.find({ key: 'limit:orders:4' }))?.props.value).toBe('$12.50')
    await drawn.select({ key: 'limit:orders:4', value: 'other' })
    await settled(m)
    await drawn.press({ key: 'seat:payments' })
    expect(await drawn.find({ key: 'field:limit:payments' })).toBeUndefined()
    expect(await drawn.find({ key: 'limit:payments:5' })).toBeDefined()
    expect(m.toasts).toHaveLength(toasts)

    await settled(m)
    await drawn.press({ key: 'seat:manager' })
    await settled(m)
    await drawn.select({ key: 'limit:manager:5', value: 'other' })
    await type('field:limit:manager', '30')
    expect((await roster(m)).manager).toMatchObject({ limit: 30 })
    await drawn.unmount()
  })

  session('the picker of the model writes the numbers this Claude Code has, and says what the default is', async ($, on) => {
    const m = await managed(on)

    m.sys.onExec(argv => {
      if (argv.includes('--version')) return { code: 0, stdout: '2.1.358 (Claude Code)\n', stderr: '' }
      if (asksModels(argv)) return { code: 0, stdout: answerOf(MODELS), stderr: '' }
      if (argv.includes('agents')) return { code: 0, stdout: '[]', stderr: '' }

      return { code: argv[0] === 'git' ? 128 : 0, stdout: '', stderr: '' }
    })
    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)
    const labels = async (): Promise<string[]> => ((await drawn.find({ key: 'model:orders' }))?.props.options as { label: string }[]).map(one => one.label)

    await drawn.press({ key: 'seat:orders' })
    expect(await labels()).toEqual(['default (sonnet 5.6)', 'haiku 5.5', 'sonnet 5.6', 'opus 5.6', 'fable 5.2'])
    await drawn.select({ key: 'model:orders', value: 'opus' })
    await m.clock.settle()
    // The word is what is kept: which model it stands for is Claude Code's to say.
    expect((await memberOf(m, 'orders'))?.settings).toEqual({ model: 'opus' })
    expect((await drawn.find({ key: 'model:orders' }))?.props.value).toBe('opus')
    await drawn.unmount()
  })

  session('`open` starts the member’s window and shows the office’s answer; while it is opening `open` is dim', async ($, on) => {
    const m = await managed(on)
    const started: { argv: string[]; cwd: string | undefined }[] = []

    m.sys.onExec((argv, opts) => {
      if (argv.includes('--version')) return { code: 0, stdout: '2.1.319 (Claude Code)\n', stderr: '' }
      if (argv.includes('agents')) return { code: 0, stdout: '[]', stderr: '' }
      if (argv[0] === 'uname') return { code: 0, stdout: 'Linux 6.8.0-45-generic\n', stderr: '' }
      // Where a seat's git folder lies (the branch it stands on now) is asked beside this, and is not what is counted.
      if (argv[0] === 'git') return { code: 128, stdout: '', stderr: 'fatal: not a git repository (or any of the parent directories): .git\n' }
      if (argv[0] !== 'chmod' && !asksModels(argv)) started.push({ argv, cwd: opts?.cwd })

      return { code: 0, stdout: '', stderr: '' }
    })
    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)

    await drawn.press({ key: 'seat:orders' })
    expect((await drawn.find({ key: 'open:orders' }))?.props.label).toBe('Open')
    // The path of its window script is the last line of the row: what he starts by hand when no terminal comes.
    expect(await drawn.find({ type: 'Text', text: `${PATHS.openDir}/orders.sh` })).toBeDefined()

    await drawn.press({ key: 'open:orders' })
    await m.clock.settle()
    expect(m.toasts.at(-1)).toBe('orders: opening its window')
    expect(started.map(one => [one.argv[0], one.argv.at(-1), one.cwd])).toEqual([['sh', './orders.sh', PATHS.openDir]])
    expect((await drawn.find({ key: 'open:orders' }))?.props.dimColor).toBe(true)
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
      { question: COMPACT_ORDERS, labels: ['Cancel', 'Compact'] },
      { question: COMPACT_ORDERS, labels: ['Cancel', 'Compact'] },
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
      { question: CLEAR_PAYMENTS, labels: ['Cancel', 'Clear'] },
      { question: CLEAR_PAYMENTS, labels: ['Cancel', 'Clear'] },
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

  session('a dialog closed with Esc (its reason holds the word `rejected`) is a silent cancel: no toast, nothing compacted or cleared', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await m.clock.settle()
    // Words of our own that hold the word a real terminal's reason holds.
    m.pick = () => {
      throw new Error('the person rejected the question')
    }

    const drawn = await pane($)

    await drawn.press({ key: 'seat:orders' })
    await drawn.press({ key: 'compact:orders' })
    await drawn.press({ key: 'clear:orders' })
    await m.clock.settle()
    expect(m.dialogs).toHaveLength(2)
    expect(m.toasts).toEqual([])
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
    expect(m.dialogs).toEqual([{ question: 'Compact manager? Its chat history is replaced by a summary.', labels: ['Cancel', 'Compact'] }])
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
    expect(m.dialogs).toEqual([{ question: COMPACT_ORDERS, labels: ['Cancel', 'Compact'] }])
    expect(m.toasts.at(-1)).toBe('orders: compacting')
    await drawn.unmount()
  })
})

describe('a sync of a member’s core in the wiring (step 7, part B): the button `sync` with its question, `no sync`, and `/crew sync`', () => {
  const OURS = '607153fafb27a7c52ecf2ace9e23b3b48d7b3cfa'
  const THEIRS = '70f2a153d47463277c708e11d1c43e0462ca19e6'
  const SOURCE = `${CODE}/orders`
  const QUESTION = 'Sync orders? It merges origin/main into crew/orders/W-3 and corrects its core.'
  const LABELS = ['no', 'now', 'with its next mail']

  /**
   * The shop, with `orders` in a copy of its repository on a branch of its own. Its base, the branch `main`, follows
   * the branch `main` of the remote `origin`, which is three commits ahead of both the member's folder and the
   * owner's local base; two of them changed the member's part. Git's answers about the core are declared, not worked
   * out (tests/helpers/fakegit.ts). `views` keeps every view the office pushes. `names`: the members that are set up
   * so, each in a copy of a repository of its own.
   */
  async function cored(on: On, names: string[] = ['orders']): Promise<{ m: Machine; views: View[] }> {
    const m = await managed(on)
    const team = await roster(m)
    const views: View[] = []

    await saveCrew(m.sys, OFFICE, { ...team, members: team.members.map(one => (names.includes(one.name) ? { ...one, source: `${CODE}/${one.name}`, owns: '', base: 'main' } : one)) })

    for (const name of names) {
      const source = `${CODE}/${name}`
      const copy = `${OFFICE}/members/${name}/repo`
      const repo = m.git.repo(source)

      m.git.linked(source, copy, `crew/${name}/W-3`)
      repo.remotes.set('origin', `git@github.com:example-org/${name}.git`)
      repo.upstreams.set('main', { remote: 'origin', merge: 'refs/heads/main' })
      repo.tips.set('origin', new Map([['refs/heads/main', THEIRS]]))
      repo.behind.set(`${OURS}..${THEIRS}`, 3)
      repo.core.set(knownWords([OURS]).join(' '), { code: 0, stdout: `${OURS}\n`, stderr: '' })
      repo.core.set(countWords([THEIRS], [OURS], '').join(' '), { code: 0, stdout: '2\n', stderr: '' })
      repo.core.set(pairWords(OURS, THEIRS).join(' '), { code: 0, stdout: '0\t3\n', stderr: '' })

      for (const [path, text] of [
        [`${copy}/go.mod`, `module ${name}\n`],
        [`${source}/.git/HEAD`, 'ref: refs/heads/main\n'],
        [`${source}/.git/worktrees/repo/HEAD`, `ref: refs/heads/crew/${name}/W-3\n`],
        [`${source}/.git/worktrees/repo/commondir`, '../..\n'],
        [`${source}/.git/refs/heads/crew/${name}/W-3`, `${OURS}\n`],
        [`${source}/.git/refs/heads/main`, `${OURS}\n`],
        [`${source}/.git/refs/remotes/origin/main`, `${OURS}\n`],
      ] as const) m.sys.files.set(path, text)
    }

    on('state.set', { plugin: 'crew', key: 'view' }, (_, e, next) => {
      if (e.value.value !== null) views.push(e.value.value)

      return next(e)
    })

    return { m, views }
  }

  const coreOf = (views: View[]): View['rows'][number]['core'] => views.at(-1)?.rows.find(row => row.name === 'orders')?.core ?? null
  const baseOf = (views: View[]): View['rows'][number]['coreBase'] => views.at(-1)?.rows.find(row => row.name === 'orders')?.coreBase ?? null
  const order = async (m: Machine): Promise<unknown> => {
    const books = await loadHost(m.sys, OFFICE)

    return books.state === 'ok' ? books.host.seats.orders?.coreSync : 'no books'
  }

  /** The office has fetched, counted and looked at the core of `orders`: its row reads `core behind`, and its line `base` is there. */
  async function looked($: Engine, m: Machine, views: View[]): Promise<void> {
    await boot($, m)
    await until(m, 'the office has looked at the core of orders', () => coreOf(views)?.state === 'behind' && baseOf(views) !== null)
  }

  session('the pane draws the sign in the row and the lines `Core` and `Base` in the details, on every surface', async ($, on) => {
    const { m, views } = await cored(on)

    await looked($, m, views)

    for (const surface of SURFACES) {
      const drawn = await pane($, surface)

      expect(await rowOf(drawn, 'orders')).toContain('orders idle · …/W-3 · 3 behind · core behind')
      await drawn.press({ key: 'seat:orders' })
      expect(await drawn.find({ type: 'Text', text: 'Core       2 commits behind origin/main' })).toBeDefined()
      expect(await drawn.find({ type: 'Text', text: `Base       main · 3 behind origin/main · pull in ${SOURCE}` })).toBeDefined()
      expect(await keys(drawn)).toContain('Button sync:orders')
      // A seat that works in the owner's own folder has no core to judge: no sign, no line, no button.
      expect(await rowOf(drawn, 'payments')).toMatch(/payments idle/)
      expect(await rowOf(drawn, 'payments')).not.toContain('core')
      expect(await keys(drawn)).not.toContain('Button sync:payments')
      await drawn.press({ key: 'seat:orders:open' })
      await drawn.unmount()
    }
  })

  session('`sync` asks once, with three answers: a closed dialog, `no` and a text of his own order nothing; `with its next mail` orders a sync and starts no run; `no sync` takes it back and asks nothing', async ($, on) => {
    const { m, views } = await cored(on)

    await looked($, m, views)

    const drawn = await pane($)

    await drawn.press({ key: 'seat:orders' })

    // He closes the dialog, picks `no`, and types a text of his own under "Other".
    await drawn.press({ key: 'sync:orders' })
    await m.clock.settle()
    m.pick = () => 'no'
    await drawn.press({ key: 'sync:orders' })
    await m.clock.settle()
    m.pick = () => 'now, and tell me when it is done'
    await drawn.press({ key: 'sync:orders' })
    await m.clock.settle()
    expect(m.dialogs).toEqual([
      { question: QUESTION, labels: LABELS },
      { question: QUESTION, labels: LABELS },
      { question: QUESTION, labels: LABELS },
    ])
    expect(m.toasts).toEqual([])
    expect(await order(m)).toBeUndefined()
    expect(m.sys.spawned).toEqual([])

    m.pick = () => 'with its next mail'
    await drawn.press({ key: 'sync:orders' })
    await m.clock.settle()
    expect(m.toasts).toEqual(['orders: sync ordered for its next mail'])
    expect(await order(m)).toMatchObject({ state: 'ordered', how: 'mail' })
    // Nothing is started for it, now or later: it waits for the member's next mail.
    await m.clock.advance(60_000)
    await m.clock.settle()
    expect(m.sys.spawned).toEqual([])

    await drawn.redraw()
    expect(await rowOf(drawn, 'orders')).toContain('…/W-3 · 3 behind · sync ordered')
    expect(await drawn.find({ type: 'Text', text: 'Core       sync ordered' })).toBeDefined()
    expect(await keys(drawn)).not.toContain('Button sync:orders')
    expect(await keys(drawn)).toContain('Button nosync:orders')

    // `no sync`: no question, and the order is gone.
    await drawn.press({ key: 'nosync:orders' })
    await m.clock.settle()
    expect(m.dialogs).toHaveLength(4)
    expect(m.toasts).toEqual(['orders: sync ordered for its next mail', 'orders: sync taken back'])
    expect(await order(m)).toBeUndefined()
    await drawn.redraw()
    expect(await keys(drawn)).toContain('Button sync:orders')
    expect(await keys(drawn)).not.toContain('Button nosync:orders')
    // None of these answers names a command: toasts alone, no transcript line.
    expect(m.lines.filter(line => line.includes('sync'))).toEqual([])
    await drawn.unmount()
  })

  session('the answer `now` orders the sync and the office starts a run of the member for it, whose prompt is the sync’s text; the row then reads `syncing` and has no button of either kind', async ($, on) => {
    const { m, views } = await cored(on)

    await looked($, m, views)

    const drawn = await pane($)

    await drawn.press({ key: 'seat:orders' })
    m.pick = () => 'now'
    await drawn.press({ key: 'sync:orders' })
    await until(m, 'the run for the sync is started', () => m.sys.spawned.length === 1)
    expect(m.dialogs).toEqual([{ question: QUESTION, labels: LABELS }])
    expect(m.toasts).toEqual(['orders: sync ordered'])
    expect(m.sys.spawned.map(run => [run.env.CREW_SEAT, run.input.includes('[crew] The boss asks for a sync. Do this first.'), run.input.includes(`git merge ${THEIRS}`)])).toEqual([['orders', true, true]])
    expect(await order(m)).toMatchObject({ state: 'sent', how: 'now', commit: THEIRS, branch: 'crew/orders/W-3' })
    await drawn.redraw()
    expect(await rowOf(drawn, 'orders')).toMatch(/3 behind · syncing/)
    expect(await keys(drawn)).not.toContain('Button sync:orders')
    expect(await keys(drawn)).not.toContain('Button nosync:orders')
    await drawn.unmount()
  })

  session('where no run can start (the seat is paused) the question has two answers and ends with the reason; an answer `now` that he could not have picked orders nothing', async ($, on) => {
    const { m, views } = await cored(on)

    await looked($, m, views)
    expect(await crew($, 'pause orders')).toBe('orders: paused')
    await m.clock.settle()

    const drawn = await pane($)

    await drawn.press({ key: 'seat:orders' })
    m.pick = () => 'now'
    await drawn.press({ key: 'sync:orders' })
    await m.clock.settle()
    expect(m.dialogs).toEqual([{ question: `${QUESTION} It is paused: the sync rides its next mail.`, labels: ['no', 'with its next mail'] }])
    expect(m.toasts).toEqual([])
    expect(await order(m)).toBeUndefined()

    m.pick = () => 'with its next mail'
    await drawn.press({ key: 'sync:orders' })
    await m.clock.settle()
    expect(m.toasts).toEqual(['orders: sync ordered for its next mail'])
    expect(m.sys.spawned).toEqual([])
    await drawn.unmount()
  })

  session('the office decides when it is called: a seat that was paused after the row was drawn refuses `now` with the step, and an answer that names a command is a transcript line too', async ($, on) => {
    const { m, views } = await cored(on)

    await looked($, m, views)

    const drawn = await pane($)

    await drawn.press({ key: 'seat:orders' })
    // The row on his screen still offers `now`.
    expect(await crew($, 'pause orders')).toBe('orders: paused')

    const lines = m.lines.length

    m.pick = () => 'now'
    await drawn.press({ key: 'sync:orders' })
    await m.clock.settle()
    expect(m.dialogs).toEqual([{ question: QUESTION, labels: LABELS }])
    expect(m.toasts).toEqual(['orders is paused · /crew sync orders later rides its next mail'])
    expect(m.lines.slice(lines)).toEqual(['orders is paused · /crew sync orders later rides its next mail'])
    expect(await order(m)).toBeUndefined()
    expect(m.sys.spawned).toEqual([])
    await drawn.unmount()
  })

  session('a question that cannot be shown is said in a toast, and nothing is ordered', async ($, on) => {
    const { m, views } = await cored(on)

    await looked($, m, views)
    m.pick = () => {
      throw new Error('no dialog here')
    }

    const drawn = await pane($)

    await drawn.press({ key: 'seat:orders' })
    await drawn.press({ key: 'sync:orders' })
    await m.clock.settle()
    expect(m.toasts).toHaveLength(1)
    expect(m.toasts[0]).toStartWith('orders: not synced: ')
    expect(await order(m)).toBeUndefined()
    expect(m.sys.spawned).toEqual([])
    await drawn.unmount()
  })

  session('/crew sync <name>, later, off, done: each form reaches the office and prints its answer, nothing is asked, and every other form prints the usage line', async ($, on) => {
    const { m, views } = await cored(on)

    await looked($, m, views)

    const USAGE = 'usage: /crew sync <name> [later|done|off]'

    expect(await crew($, 'sync')).toBe(USAGE)
    expect(await crew($, 'sync orders soon')).toBe(USAGE)
    expect(await crew($, 'sync orders later now')).toBe(USAGE)
    expect(await crew($, 'sync ghost')).toBe('no member ghost')
    expect(await crew($, 'sync payments')).toBe('payments has no copy')
    expect(await crew($, 'sync orders off')).toBe('orders: no sync is ordered')
    expect(await crew($, 'sync orders later')).toBe('orders: sync ordered for its next mail')
    expect(await crew($, 'sync orders')).toBe('orders: a sync is already ordered · /crew sync orders off takes it back')
    expect(await crew($, 'sync orders off')).toBe('orders: sync taken back')
    expect(await order(m)).toBeUndefined()

    // `done`: git is asked whether the member's folder holds the target's commit. No, then yes.
    m.git.repo(SOURCE).core.set(holdsWords(THEIRS, 'HEAD').join(' '), { code: 1, stdout: '', stderr: '' })
    expect(await crew($, 'sync orders done')).toBe('orders: its branch lacks origin/main (70f2a15)')
    m.git.repo(SOURCE).core.set(holdsWords(THEIRS, 'HEAD').join(' '), { code: 0, stdout: '', stderr: '' })
    expect(await crew($, 'sync orders done')).toBe('orders: core checked against origin/main (70f2a15), on your word')

    const books = await loadHost(m.sys, OFFICE)

    expect(books.state === 'ok' ? books.host.seats.orders?.coreMarks?.synced : undefined).toBe(THEIRS)

    // The command is its own yes: no dialog was shown, and no run was started for any of it.
    expect(m.dialogs).toEqual([])
    expect(m.sys.spawned).toEqual([])
    // Every answer is a transcript line, as the answers of the other commands are.
    expect(m.lines).toContain('orders: sync taken back')
    expect(await crew($, 'dance')).toContain(' · fetch [on|off] · sync <name> [later|done|off] · pause · ')
  })

  session('`/crew sync <name>` (now) starts a run as the button’s `now` does', async ($, on) => {
    const { m, views } = await cored(on)

    await looked($, m, views)
    expect(await crew($, 'sync orders')).toBe('orders: sync ordered')
    await until(m, 'the run for the sync is started', () => m.sys.spawned.length === 1)
    expect(m.sys.spawned[0]?.env.CREW_SEAT).toBe('orders')
    expect(await crew($, 'sync orders')).toBe('orders is syncing now')
    expect(await crew($, 'sync orders off')).toBe('orders is syncing now: stop its run first')
  })

  session('each row asks its own question: with two members whose cores are behind, the button of each names that member and orders its sync', async ($, on) => {
    const { m, views } = await cored(on, ['orders', 'payments'])

    await boot($, m)
    await until(m, 'the office has looked at both cores', () => ['orders', 'payments'].every(name => views.at(-1)?.rows.find(row => row.name === name)?.core?.state === 'behind'))

    const drawn = await pane($)

    m.pick = () => 'with its next mail'

    for (const name of ['payments', 'orders']) {
      await drawn.press({ key: `seat:${name}` })
      await drawn.press({ key: `sync:${name}` })
      await m.clock.settle()
      await drawn.press({ key: `seat:${name}:open` })
    }

    expect(m.dialogs).toEqual([
      { question: 'Sync payments? It merges origin/main into crew/payments/W-3 and corrects its core.', labels: LABELS },
      { question: QUESTION, labels: LABELS },
    ])
    expect(m.toasts).toEqual(['payments: sync ordered for its next mail', 'orders: sync ordered for its next mail'])
    await drawn.unmount()
  })

  session('another terminal takes the office while a core is behind: this one goes on drawing the sign and the two lines from what was stored, has no button, and orders nothing', async ($, on) => {
    const { m, views } = await cored(on)

    await looked($, m, views)

    // Another office holds the folder from now on: its beat is in the registry, and it is fresh.
    m.registry.set(`office:${OFFICE}`, { nonce: `${OLD}:1`, beat: m.clock.now() })
    await until(m, 'this office only looks', () => views.at(-1)?.halted === 'the office is running in another terminal')
    m.registry.set(`office:${OFFICE}`, { nonce: `${OLD}:1`, beat: m.clock.now() })
    await m.clock.settle()

    const asked = m.dialogs.length
    const drawn = await pane($)

    expect((await drawn.find({ type: 'Text', text: /another terminal/ }))?.text).toBe('the office is running in another terminal')
    expect(await rowOf(drawn, 'orders')).toContain('…/W-3 · 3 behind · core behind')
    await drawn.press({ key: 'seat:orders' })
    expect(await drawn.find({ type: 'Text', text: 'Core       2 commits behind origin/main' })).toBeDefined()
    expect(await drawn.find({ type: 'Text', text: `Base       main · 3 behind origin/main · pull in ${SOURCE}` })).toBeDefined()
    // The row still says what the office that holds the folder would offer; a pane that only looks offers nothing.
    expect(coreOf(views)?.offer).toBe('sync')
    expect((await keys(drawn)).filter(key => key.includes('sync'))).toEqual([])
    expect(await crew($, 'sync orders')).toStartWith('the office is not ready')
    expect(m.dialogs.length).toBe(asked)
    expect(await order(m)).toBeUndefined()
    expect(m.sys.spawned).toEqual([])
    await drawn.unmount()
  })

  session('a second terminal that looks on orders nothing: `/crew sync` answers that the office is not ready, and its pane has no button', async ($, on) => {
    const m = await watching(on)

    await boot($, m)
    await m.clock.settle()
    expect(await crew($, 'sync orders')).toStartWith('the office is not ready')
    expect(await crew($, 'sync orders later')).toStartWith('the office is not ready')
    expect(await crew($, 'sync orders off')).toStartWith('the office is not ready')
    expect(await crew($, 'sync orders done')).toStartWith('the office is not ready')
    expect(await crew($, 'sync orders maybe')).toBe('usage: /crew sync <name> [later|done|off]')

    const drawn = await pane($)

    await drawn.press({ key: 'seat:orders' })
    expect((await keys(drawn)).filter(key => key.includes('sync'))).toEqual([])
    await drawn.unmount()
  })
})

// Where the keyboard of a real pane stands was looked at in real sessions; here is what the engine is asked for.
describe('the keyboard after a press (PROTOCOL 10 Pane)', () => {
  session('a row that opens hands the keyboard to the name at the top of its details, in each tab; one that closes takes it back: always by a key that only the next drawing has', async ($, on) => {
    // The test engine has no window to scroll: what is asked of it is in tests/rights.test.ts.
    const asked = keyboard(on)
    const m = await managed(on)

    await boot($, m)
    await crew($, 'instruct all Never push.')
    await crew($, 'instruct all Answer in short sentences.')
    await crew($, 'hook all help after * node log.js')
    await m.clock.settle()

    const drawn = await pane($)
    const press = async (key: string): Promise<string[]> => {
      const before = await keys(drawn)

      asked.length = 0
      await drawn.press({ key })
      await settled(m)
      // The engine would look a key that is drawn already up in the old drawing.
      for (const one of asked) expect([before.includes(`Button ${one}`), (await keys(drawn)).includes(`Button ${one}`)]).toEqual([false, true])

      return [...new Set(asked)]
    }

    expect(await press('seat:orders')).toEqual(['title:seat:orders'])
    expect(await press('seat:payments')).toEqual(['title:seat:payments'])
    // The name closes what it stands over, as the row does.
    expect(await press('title:seat:payments')).toEqual(['seat:payments'])
    await press('seat:payments')
    expect(await press('seat:payments:open')).toEqual(['seat:payments'])
    // `May` leads to the member's name in the other tab, where Enter closes the entry and switches nothing.
    await press('seat:orders')
    expect(await press('may:orders')).toEqual(['title:rights:orders'])
    expect(await press('rights:payments')).toEqual(['title:rights:payments'])
    expect(await press('add:payments:skill')).toEqual(['add:payments:skill:open'])
    expect(await press('add:payments:skill:open')).toEqual(['add:payments:skill'])
    expect(await press('right:payments:push')).toEqual([])
    await press('tab:instructions')
    expect(await press('instruction:1')).toEqual(['title:instruction:1'])
    expect(await press('instruction:2')).toEqual(['title:instruction:2'])
    await press('tab:hooks')
    expect(await press('hook:1')).toEqual(['title:hook:1'])
    expect(await press('hook:1:open')).toEqual(['hook:1'])
    await drawn.unmount()
  })

  // Two presses in one drawing: the button of the first one is never drawn, and the engine waits 3 s for it in vain.
  session('the second of two quick presses waits until the first one’s button is drawn and has the keyboard, half a second at most', async ($, on) => {
    const drawnNow: (() => void)[] = []

    on('ui.focus', { plugin: '*' }, () => new Promise(done => void drawnNow.push(() => done({}))))

    const m = await managed(on)

    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)
    const row = async (): Promise<string | undefined> => (await keys(drawn)).find(key => key.startsWith('Button seat:orders'))

    void drawn.press({ key: 'seat:orders' })
    await until(m, 'the row is open', async () => (await row()) === 'Button seat:orders:open')
    void drawn.press({ key: 'seat:orders:open' })
    await m.clock.advance(400)
    expect(await row()).toBe('Button seat:orders:open')
    drawnNow.shift()?.()
    await until(m, 'the row is closed', async () => (await row()) === 'Button seat:orders')

    void drawn.press({ key: 'seat:orders' })
    await until(m, 'the row is open again', async () => (await row()) === 'Button seat:orders:open')
    void drawn.press({ key: 'seat:orders:open' })
    await m.clock.advance(501)
    await until(m, 'it did not wait for ever', async () => (await row()) === 'Button seat:orders')
    await drawn.unmount()
  })
})

// The engine keeps the keyboard by its place among the buttons, and the seats change theirs without a press.
describe('the keyboard stays on its button (PROTOCOL 10 Pane)', () => {
  /** What the engine was asked for, and the boss's own steps through the pane. */
  function watched($: Engine, on: On): { asked: string[]; step: (element: string) => Promise<unknown> } {
    return { asked: keyboard(on), step: element => $.ui.focus({ component: 'Pane', requestId: 'crew', plugin: 'crew', element, origin: { kind: 'person' } }) }
  }

  /** `orders` and `payments` have both spent what a limit of a dollar reaches. */
  async function spenders(on: On): Promise<Machine> {
    const m = await managed(on)

    await saveHost(m.sys, OFFICE, { ...newHost(), spend: { month: localMonth(NOON, localOffset(NOON)), seats: { orders: 2, payments: 2 } } })

    return m
  }

  session('a seat above gets buttons, or a row goes up: the button the keyboard was on is asked for by its own key, and nothing while no button moved', async ($, on) => {
    const { asked, step } = watched($, on)
    const m = await spenders(on)

    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)

    // In a session that starts the keyboard is on nothing of the pane, and nobody moves it.
    await settled(m)
    expect(asked).toEqual([])

    await step('seat:manager')
    await settled(m)
    asked.length = 0
    // `payments` reaches its limit: it goes to the top, and two buttons stand under it.
    await crew($, 'limit payments 1')
    await settled(m)
    expect((await keys(drawn)).slice(TABS.length, TABS.length + 4)).toEqual(['Button seat:payments', 'Button raise:payments', 'Button card-open:payments', 'Button seat:manager'])
    expect([...new Set(asked)]).toEqual(['seat:manager'])

    // A drawing with the same buttons moves nothing.
    asked.length = 0
    await crew($, 'limit payments 1.5')
    await settled(m)
    expect(asked).toEqual([])
    await drawn.unmount()
  })

  session('`Raise to …` on one of two seats at their limit: the keyboard goes to that seat’s row, so a second Enter does not raise the other one', async ($, on) => {
    const { asked, step } = watched($, on)
    const m = await spenders(on)

    await boot($, m)
    await m.clock.settle()
    await crew($, 'limit orders 1')
    await crew($, 'limit payments 1')
    await m.clock.settle()

    const drawn = await pane($)
    const before = await keys(drawn)

    await step('raise:orders')
    await settled(m)
    asked.length = 0
    await drawn.press({ key: 'raise:orders' })
    await settled(m)
    expect((await roster(m)).members.slice(0, 2).map(one => [one.name, one.settings.limit])).toEqual([['orders', 5], ['payments', 1]])

    const now = await keys(drawn)

    // Where the button was, the same button of the other seat stands now.
    expect(now[before.indexOf('Button raise:orders')]).toBe('Button raise:payments')
    expect([...new Set(asked)]).toEqual(['seat:orders'])
    await drawn.unmount()
  })

  session('for a third of a second after its button has moved nothing counts but that button: a second Enter that comes at once does not raise the other seat', async ($, on) => {
    const { step } = watched($, on)
    const m = await spenders(on)
    const limits = async (): Promise<unknown[]> => (await roster(m)).members.slice(0, 2).map(one => one.settings.limit)

    await boot($, m)
    await m.clock.settle()
    await crew($, 'limit orders 1')
    await crew($, 'limit payments 1')
    await m.clock.settle()

    const drawn = await pane($)

    await step('raise:orders')
    await settled(m)
    await drawn.press({ key: 'raise:orders' })
    await m.clock.settle()
    expect(await limits()).toEqual([5, 1])

    // `payments` stands where `orders` was, and the engine still has the keyboard at that place.
    await drawn.press({ key: 'raise:payments' })
    await m.clock.settle()
    expect(await limits()).toEqual([5, 1])
    // A pick is no other way in.
    await drawn.select({ key: 'limit:payments', value: '$50' }).catch(() => undefined)
    expect(await limits()).toEqual([5, 1])

    // The keyboard is back on its button, and every press counts again, one with the mouse too.
    await settled(m)
    await drawn.press({ key: 'raise:payments' })
    await m.clock.settle()
    expect(await limits()).toEqual([5, 5])
    await drawn.unmount()
  })

  session('an engine that refuses the keyboard shuts no button: after the tries every press counts again', async ($, on) => {
    on('ui.focus', { plugin: '*' }, (_, e) => (e.origin.kind === 'plugin' ? { deny: 'that site does not hold the keyboard' } : {}))

    const m = await spenders(on)

    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)

    await $.ui.focus({ component: 'Pane', requestId: 'crew', plugin: 'crew', element: 'seat:manager', origin: { kind: 'person' } })
    await crew($, 'limit payments 1')
    await settled(m)
    await drawn.press({ key: 'raise:payments' })
    await m.clock.settle()
    expect((await roster(m)).members[1]?.settings.limit).toBe(5)
    await drawn.unmount()
  })

  session('new code under a pane that has the keyboard, on nobody knows which button: it goes to the tab `Team`, which does nothing by itself', async ($, on) => {
    const { asked } = watched($, on)

    // What tells this process's office from another one is there before this code has begun: an office was open here.
    on('state.get', { plugin: 'crew', key: 'nonce' }, () => ({ value: { value: { shape: 'nonce-1', value: `${SID}:1` }, version: 1 } }))

    const m = await spenders(on)

    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)

    await settled(m)
    expect([...new Set(asked)]).toEqual(['tab:team'])
    await drawn.unmount()
  })

  session('the boss’s own step is what counts, also between two drawings; a pane that lost the keyboard is left alone', async ($, on) => {
    const { asked, step } = watched($, on)
    const m = await spenders(on)

    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)

    await step('seat:manager')
    await crew($, 'limit payments 1')
    await step('seat:orders')
    await settled(m)
    expect(asked.at(-1)).toBe('seat:orders')
    await drawn.unmount()

    // Esc: the engine draws the pane once more without the keyboard, and starts anew when it comes back.
    const away = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, isFocused: false } })

    asked.length = 0
    await crew($, 'limit payments none')
    await settled(m)
    expect(asked).toEqual([])
    await away.unmount()
  })

  session('the keyboard stays on a picker and in the field `Hire` too: another seat that needs the boss does not take it away', async ($, on) => {
    const { asked, step } = watched($, on)
    const m = await spenders(on)

    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)

    await drawn.press({ key: 'seat:orders' })

    for (const [key, limit] of [['effort:orders', '1'], ['hire', 'none']] as const) {
      await step(key)
      await settled(m)
      asked.length = 0
      await crew($, `limit payments ${limit}`)
      await settled(m)
      expect([...new Set(asked)]).toEqual([key])
    }

    await drawn.unmount()
  })

  session('the keyboard is put back three times, the last time a quarter of a second after the drawing: a busy computer has not drawn it before', async ($, on) => {
    const { asked, step } = watched($, on)
    const m = await spenders(on)

    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)

    await step('seat:manager')
    await settled(m)
    asked.length = 0
    await crew($, 'limit payments 1')

    // One sleep begins where the one before it ends, so the clock goes on in small steps.
    const at: number[] = []

    for (let ms = 10; ms <= 400; ms += 10) {
      const before = asked.length

      await m.clock.advance(10)
      await m.clock.settle()
      if (asked.length > before) at.push(ms)
    }

    expect(at).toHaveLength(3)
    expect(at.at(-1)).toBeGreaterThanOrEqual(300)
    expect([...new Set(asked)]).toEqual(['seat:manager'])
    await drawn.unmount()
  })

  session('while a step of the boss is under way the keyboard is not put back: it would undo the step', async ($, on) => {
    const asked: string[] = []
    let over = (): void => undefined

    on('ui.focus', { plugin: '*' }, async (_, e) => {
      if (e.origin.kind === 'plugin') asked.push(String(e.element))
      else if (e.element === 'seat:orders') await new Promise<void>(resolve => (over = resolve))

      return {}
    })

    const m = await spenders(on)
    const step = (element: string): Promise<unknown> => $.ui.focus({ component: 'Pane', requestId: 'crew', plugin: 'crew', element, origin: { kind: 'person' } })

    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)

    await step('seat:manager')
    await settled(m)
    asked.length = 0

    const tab = step('seat:orders')

    await crew($, 'limit payments 1')
    await settled(m)
    expect(asked).toEqual([])
    over()
    await tab
    await drawn.unmount()
  })
})

describe('the stored tags (design E17)', () => {
  session('where the boss is in the pane is kept under the tag pane-9: a fourth tab, and the instruction whose row is open', async ($, on) => {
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
      { shape: 'pane-9', value: { tab: 'team', seat: 'orders', typing: '', amount: '', turn: 0, work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [], book: '', note: '', picking: null, naming: false, older: 0, leaf: 0 } },
      { shape: 'pane-9', value: { tab: 'mail', seat: 'orders', typing: '', amount: '', turn: 0, work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [], book: '', note: '', picking: null, naming: false, older: 0, leaf: 0 } },
    ])
    await drawn.unmount()
  })
})

// ---------------------------------------------------------------------------------------------------------------
// The harness tab in the wiring (G7)
// ---------------------------------------------------------------------------------------------------------------

describe('the tabs `Instructions` and `Hooks` (G7, G8)', () => {
  const FILE = `${OFFICE}/harness.json`
  const COPY = `${OFFICE}/.crew/harness.json`
  const HELD = {
    [FILE]: '{"v":1,"instructions":[{"id":1,"for":"all","text":"Never push."},{"id":2,"for":["orders","ghost"],"text":"Answer the boss in Turkish."}]}\n',
    [COPY]: '{"v":1,"nextInstruction":3,"instructions":[{"id":1,"for":"all","text":"Never push."},{"id":2,"for":["orders","ghost"],"text":"Answer the boss in Turkish."}]}\n',
  }
  const rowsOf = async (drawn: Drawn): Promise<string[]> => (await drawn.findAll({ type: 'Button' })).filter(one => String(one.key).startsWith('instruction:')).map(one => String(one.text).replace(/ +/g, ' ').trim())

  session('the manager’s pane: a row for each instruction; `drop` on an open row does what `/crew uninstruct <id>` does, and the answer is shown', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    expect(await crew($, 'instruct all Never push.')).toBe('instruction 1 · all · 3 tokens')
    expect(await crew($, 'instruct orders Answer the boss in Turkish.')).toBe('instruction 2 · orders · 7 tokens')
    await m.clock.settle()

    const drawn = await pane($)

    await rules(drawn, 'instructions')
    expect(await rowsOf(drawn)).toEqual(['1 all Never push.', '2 orders Answer the boss in Turkish.'])
    expect(await keys(drawn)).toEqual([...RULES, 'Button instruction:1', 'Button instruction:2'])

    await drawn.press({ key: 'instruction:1' })
    expect(await keys(drawn)).toEqual([...RULES, 'Button instruction:1:open', 'Button instruction:2', 'Button title:instruction:1', 'Button drop:1'])
    await drawn.press({ key: 'drop:1' })
    // He closes the question: nothing goes, and nothing is said, as with the pane's other buttons.
    await until(m, 'he is asked', () => m.dialogs.length === 1)
    await m.clock.settle()
    expect(await rowsOf(drawn)).toHaveLength(2)
    expect(m.toasts).toEqual([])
    m.pick = () => 'Drop'
    await drawn.press({ key: 'drop:1' })
    await until(m, 'the instruction is dropped', () => m.toasts.includes('instruction 1 dropped · all'))
    expect(m.dialogs.at(-1)).toEqual({ question: 'Drop instruction 1? Are you sure?\nall · Never push.', labels: ['Cancel', 'Drop'] })
    await m.clock.settle()
    expect(JSON.parse(m.sys.files.get(FILE) ?? '')).toEqual({ v: 1, instructions: [{ id: 2, for: ['orders'], text: 'Answer the boss in Turkish.' }] })
    expect(await crew($, 'instructions')).toBe('2 · orders · Answer the boss in Turkish.')
    expect(await rowsOf(drawn)).toEqual(['2 orders Answer the boss in Turkish.'])
    expect(await keys(drawn)).toEqual([...RULES, 'Button instruction:2'])
    await drawn.unmount()
  })

  session('which instruction is open is kept with the tab, under the tag pane-9; a second press closes it', async ($, on) => {
    const kept: { shape: string; value: Record<string, unknown> }[] = []

    on('state.set', { plugin: 'crew', key: 'pane' }, (_, e, next) => {
      kept.push({ shape: e.value.shape, value: { ...e.value.value } })

      return next(e)
    })

    const m = await managed(on)

    Object.entries(HELD).forEach(([path, text]) => m.sys.files.set(path, text))
    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)

    await rules(drawn, 'instructions')
    await drawn.press({ key: 'instruction:2' })
    await drawn.press({ key: 'instruction:2:open' })
    expect(kept).toEqual([
      { shape: 'pane-9', value: { tab: 'permissions', seat: '', typing: '', amount: '', turn: 0, work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [], book: '', note: '', picking: null, naming: false, older: 0, leaf: 0 } },
      { shape: 'pane-9', value: { tab: 'instructions', seat: '', typing: '', amount: '', turn: 0, work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [], book: '', note: '', picking: null, naming: false, older: 0, leaf: 0 } },
      { shape: 'pane-9', value: { tab: 'instructions', seat: '', typing: '', amount: '', turn: 0, work: '', instruction: 2, hook: 0, member: '', list: '', page: 0, kept: [], book: '', note: '', picking: null, naming: false, older: 0, leaf: 0 } },
      { shape: 'pane-9', value: { tab: 'instructions', seat: '', typing: '', amount: '', turn: 0, work: '', instruction: 0, hook: 0, member: '', list: '', page: 0, kept: [], book: '', note: '', picking: null, naming: false, older: 0, leaf: 0 } },
    ])
    await drawn.unmount()
  })

  session('with no harness the tab is one short line, and the view the office pushes holds no instruction', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)

    await rules(drawn, 'instructions')
    expect((await drawn.find({ type: 'Text', text: 'no instructions' }))?.text).toBe('no instructions')
    expect(await keys(drawn)).toEqual(RULES)
    expect([...m.sys.files.keys()].filter(path => path.includes('harness'))).toEqual([])
    await drawn.unmount()
  })

  session('a second terminal that looks on: the rows are those of the office’s copy, a row opens to its text, and there is no `drop`', async ($, on) => {
    const m = await watching(on)

    Object.entries(HELD).forEach(([path, text]) => m.sys.files.set(path, text))
    // The boss's own file says something else by now: the office that holds the folder has not copied it, so it does not count here.
    m.sys.files.set(FILE, '{"v":1,"instructions":[{"id":9,"for":"all","text":"Not checked yet."}]}\n')
    await boot($, m)
    await m.clock.settle()

    for (const surface of SURFACES) {
      const drawn = await pane($, surface)

      await rules(drawn, 'instructions')
      expect(await rowsOf(drawn)).toEqual(['1 all Never push.', '2 orders, ghost (no such seat) Answer the boss in Turkish.'])
      await drawn.press({ key: 'instruction:2' })
      expect((await drawn.find({ type: 'Text', text: /^Answer the boss in Turkish\.$/ }))?.text).toBe('Answer the boss in Turkish.')
      expect(await keys(drawn)).toEqual([...RULES, 'Button instruction:1', 'Button instruction:2:open', 'Button title:instruction:2'])
      await drawn.press({ key: 'instruction:2:open' })
      await drawn.press({ key: 'tab:team' })
      await drawn.unmount()
    }

    // It changed nothing: both files are as they were.
    expect(m.sys.files.get(COPY)).toBe(HELD[COPY])
    expect(m.sys.files.get(FILE)).toContain('Not checked yet.')
  })

  const HOOK_ROWS = async (drawn: Drawn): Promise<string[]> => (await drawn.findAll({ type: 'Button' })).filter(one => String(one.key).startsWith('hook:')).map(one => String(one.text).replace(/ +/g, ' ').trim())
  const WITH_HOOKS = {
    [FILE]: '{"v":1,"instructions":[{"id":1,"for":"all","text":"Never push."}],"hooks":[{"id":1,"for":["orders"],"kind":"guard","when":"before","tool":"Bash","match":"git commit","run":["node","check-commit.js"]}]}\n',
    [COPY]: '{"v":1,"nextInstruction":2,"instructions":[{"id":1,"for":"all","text":"Never push."}],"nextHook":2,"hooks":[{"id":1,"for":["orders"],"kind":"guard","when":"before","tool":"Bash","match":"git commit","run":["node","check-commit.js"]}]}\n',
  }

  session('the manager’s pane: a row for each hook in a tab of their own; `drop` on an open hook does what `/crew unhook <id>` does, and the answer is shown (G8)', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    expect(await crew($, 'instruct all Never push.')).toBe('instruction 1 · all · 3 tokens')
    expect(await crew($, 'hook orders guard before Bash node check-commit.js')).toBe('hook 1 · orders · guard before Bash · node check-commit.js')
    expect(await crew($, 'hook all help after * node log.js')).toBe('hook 2 · all · help after * · node log.js')
    await m.clock.settle()

    const drawn = await pane($)

    await rules(drawn, 'hooks')
    expect(await rowsOf(drawn)).toEqual([])
    expect(await HOOK_ROWS(drawn)).toEqual(['1 orders guard before Bash node check-commit.js', '2 all help after * node log.js'])
    expect(await keys(drawn)).toEqual([...RULES, 'Button hook:1', 'Button hook:2'])

    // The hook with the id 1, not the instruction with the id 1.
    await drawn.press({ key: 'hook:1' })
    expect(await keys(drawn)).toEqual([...RULES, 'Button hook:1:open', 'Button hook:2', 'Button title:hook:1', 'Button unhook:1'])
    await drawn.press({ key: 'unhook:1' })
    await until(m, 'he is asked', () => m.dialogs.length === 1)
    await m.clock.settle()
    expect(m.toasts).toEqual([])
    m.pick = () => 'Drop'
    await drawn.press({ key: 'unhook:1' })
    await until(m, 'the hook is dropped', () => m.toasts.includes('hook 1 dropped · orders'))
    expect(m.dialogs.at(-1)).toEqual({ question: 'Drop hook 1? Are you sure?\norders · guard before Bash · node check-commit.js', labels: ['Cancel', 'Drop'] })
    await m.clock.settle()
    expect(JSON.parse(m.sys.files.get(FILE) ?? '')).toEqual({ v: 1, instructions: [{ id: 1, for: 'all', text: 'Never push.' }], hooks: [{ id: 2, for: 'all', kind: 'help', when: 'after', tool: '*', run: ['node', 'log.js'] }] })
    expect(await crew($, 'hooks')).toBe('2 · all · help after * · node log.js')
    expect(await crew($, 'instructions')).toBe('1 · all · Never push.')
    expect(await HOOK_ROWS(drawn)).toEqual(['2 all help after * node log.js'])
    expect(await keys(drawn)).toEqual([...RULES, 'Button hook:2'])
    await drawn.unmount()
  })

  session('which hook is open is kept with the tab, and so is the instruction that is open in the other one', async ($, on) => {
    const kept: Record<string, unknown>[] = []

    on('state.set', { plugin: 'crew', key: 'pane' }, (_, e, next) => {
      kept.push({ ...e.value.value })

      return next(e)
    })

    const m = await managed(on)

    await boot($, m)
    await crew($, 'instruct all Never push.')
    await crew($, 'hook all help after * node log.js')
    await m.clock.settle()

    const drawn = await pane($)

    await rules(drawn, 'instructions')
    await drawn.press({ key: 'instruction:1' })
    await drawn.press({ key: 'tab:hooks' })
    await drawn.press({ key: 'hook:1' })
    await drawn.press({ key: 'tab:instructions' })
    expect(await keys(drawn)).toContain('Button title:instruction:1')
    await drawn.press({ key: 'tab:hooks' })
    await drawn.press({ key: 'title:hook:1' })
    expect(kept.map(one => [one.tab, one.instruction, one.hook])).toEqual([
      ['permissions', 0, 0],
      ['instructions', 0, 0],
      ['instructions', 1, 0],
      ['hooks', 1, 0],
      ['hooks', 1, 1],
      ['instructions', 1, 1],
      ['hooks', 1, 1],
      ['hooks', 1, 0],
    ])
    await drawn.unmount()
  })

  session('a second terminal that looks on: the hook rows are those of the office’s copy, a row opens to the whole hook, and there is no `drop` (G8)', async ($, on) => {
    const m = await watching(on)

    Object.entries(WITH_HOOKS).forEach(([path, text]) => m.sys.files.set(path, text))
    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)

    await rules(drawn, 'hooks')
    expect(await HOOK_ROWS(drawn)).toEqual(['1 orders guard before Bash node check-commit.js'])
    await drawn.press({ key: 'hook:1' })
    expect(await drawn.find({ type: 'Text', text: 'Runs       guard before Bash · 30s' })).toBeDefined()
    expect(await drawn.find({ type: 'Text', text: 'Match      git commit' })).toBeDefined()
    expect(await keys(drawn)).toEqual([...RULES, 'Button hook:1:open', 'Button title:hook:1'])
    await drawn.press({ key: 'hook:1:open' })
    await drawn.press({ key: 'tab:team' })
    await drawn.unmount()
    expect(m.sys.files.get(COPY)).toBe(WITH_HOOKS[COPY])
    expect(m.sys.files.get(FILE)).toBe(WITH_HOOKS[FILE])
  })

  session('a member’s own window: the hook rows of the office’s copy, without the button (G8)', async ($, on) => {
    const m = machine(on, { files: { ...REPOS, ...WITH_HOOKS }, sessionId: SID_ORDERS, cwd: `${CODE}/orders`, store: { [`seat:${SID_ORDERS}`]: { office: OFFICE, seat: 'orders' } } })

    await saveCrew(m.sys, OFFICE, shop())
    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)

    await rules(drawn, 'hooks')
    expect(await HOOK_ROWS(drawn)).toEqual(['1 orders guard before Bash node check-commit.js'])
    await drawn.press({ key: 'hook:1' })
    expect((await drawn.find({ type: 'Text', text: /^node check-commit\.js$/ }))?.text).toBe('node check-commit.js')
    expect(await keys(drawn)).toEqual([...RULES, 'Button hook:1:open', 'Button title:hook:1'])
    expect(m.sys.files.get(FILE)).toBe(WITH_HOOKS[FILE])
    expect(m.sys.files.get(COPY)).toBe(WITH_HOOKS[COPY])
    await drawn.unmount()
  })

  session('a member’s own window: the tab shows the office’s copy and changes nothing (no `drop`)', async ($, on) => {
    const m = machine(on, { files: { ...REPOS, ...HELD }, sessionId: SID_ORDERS, cwd: `${CODE}/orders`, store: { [`seat:${SID_ORDERS}`]: { office: OFFICE, seat: 'orders' } } })

    await saveCrew(m.sys, OFFICE, shop())
    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)

    await rules(drawn, 'instructions')
    expect(await rowsOf(drawn)).toEqual(['1 all Never push.', '2 orders, ghost (no such seat) Answer the boss in Turkish.'])
    await drawn.press({ key: 'instruction:1' })
    expect((await drawn.find({ type: 'Text', text: /^Never push\.$/ }))?.text).toBe('Never push.')
    expect(await keys(drawn)).toEqual([...RULES, 'Button instruction:1:open', 'Button instruction:2', 'Button title:instruction:1'])
    expect(m.sys.files.get(FILE)).toBe(HELD[FILE])
    expect(m.sys.files.get(COPY)).toBe(HELD[COPY])
    await drawn.unmount()
  })
})

// ---------------------------------------------------------------------------------------------------------------
// The permissions tab in the wiring (PROTOCOL 19)
// ---------------------------------------------------------------------------------------------------------------

// Which words a press hands to the office is in tests/rights.test.ts, with an office that writes them down; here is
// that the pane, its state and the answer hang together in a session.
describe('the permissions tab (PROTOCOL 19)', () => {

  session('a row for each member; an open one has its lines, a press on one is answered in a toast, and where the boss is in the tab is kept under the tag pane-9', async ($, on) => {
    const kept: { shape: string; value: Record<string, unknown> }[] = []

    on('state.set', { plugin: 'crew', key: 'pane' }, (_, e, next) => {
      kept.push({ shape: e.value.shape, value: { ...e.value.value } })

      return next(e)
    })

    const m = await managed(on)

    await boot($, m)
    await m.clock.settle()

    for (const surface of SURFACES) {
      const drawn = await pane($, surface)

      kept.length = 0
      await rules(drawn, 'permissions')
      expect(await keys(drawn)).toEqual([...RULES, 'Button rights:orders', 'Button rights:payments', 'Button rights:crew-dev'])
      await drawn.press({ key: 'rights:orders' })
      expect((await drawn.find({ key: 'right:orders:push' }))?.text).toBe('[ ] push its own branches, never with force')
      expect(kept.map(one => [one.shape, one.value.tab, one.value.member, one.value.list, one.value.page])).toEqual([
        ['pane-9', 'permissions', '', '', 0],
        ['pane-9', 'permissions', '', '', 0],
        ['pane-9', 'permissions', 'orders', '', 0],
      ])

      const toasts = m.toasts.length

      await drawn.press({ key: 'right:orders:publish' })
      await until(m, 'the office answers the press', () => m.toasts.length > toasts)
      await drawn.press({ key: 'rights:orders:open' })
      await drawn.press({ key: 'tab:team' })
      await drawn.unmount()
    }
  })

  session('a list is read when it is opened and not before; 300 names draw 20', async ($, on) => {
    const stored: string[] = []

    // What the boss has is the office's to read: here the state takes 300 names in its place.
    on('state.set', { plugin: 'crew', key: 'gear' }, (_, e, next) => {
      stored.push(e.value.shape)

      return next({ ...e, value: { ...e.value, value: Array.from({ length: 300 }, (_none, at) => ({ kind: 'skill' as const, name: `s${at}`, from: 'yours' as const })) } })
    })

    const m = await managed(on)

    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)
    const names = async (): Promise<string[]> => (await keys(drawn)).filter(key => key.startsWith('Button give:'))

    await rules(drawn, 'permissions')
    await drawn.press({ key: 'rights:orders' })
    await m.clock.settle()
    expect(stored).toEqual([])
    expect(await names()).toEqual([])

    await drawn.press({ key: 'add:orders:skill' })
    await until(m, 'the list is there', async () => (await names()).length > 0)
    expect(stored).toEqual(['gear-1'])
    expect(await names()).toHaveLength(20)

    const first = await names()

    await drawn.press({ key: 'more:orders:0' })
    expect(await names()).toHaveLength(20)
    expect((await names()).filter(name => first.includes(name))).toEqual([])
    await drawn.press({ key: 'add:orders:skill:open' })
    expect(await names()).toEqual([])
    await drawn.unmount()
  })

  session('a second terminal that looks on: the rows open, and nothing can be switched or added', async ($, on) => {
    const m = await watching(on)

    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($)

    await rules(drawn, 'permissions')
    await drawn.press({ key: 'rights:orders' })
    expect(await keys(drawn)).toEqual([...RULES, 'Button rights:orders:open', 'Button rights:payments', 'Button title:rights:orders'])
    expect((await drawn.find({ type: 'Text', text: /^\[x\] run commands and programs$/ }))?.text).toBe('[x] run commands and programs')
    await drawn.unmount()
  })
})

session('the pane is laid out for the height the surface says: in a low one the seats at rest stand in columns', async ($, on) => {
  const m = await managed(on)

  await boot($, m)
  await m.clock.settle()

  for (const [bodyRows, idle] of [[40, true], [6, false]] as const) {
    const drawn = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: 60, scroll: { offset: 0, bodyRows } } })
    const rows = (await drawn.findAll({ type: 'Button' })).filter(one => String(one.key).startsWith('seat:'))

    expect(rows.map(one => one.key)).toContain('seat:orders')
    expect(rows.every(one => one.text.includes('idle') === idle)).toBe(true)
    await drawn.unmount()
  }
})

session('an open instruction and an open hook stay open beside each other, and a field that was left by going to another tab is closed', async ($, on) => {
  const m = await managed(on)

  await boot($, m)
  await crew($, 'instruct all Never push.')
  await crew($, 'hook all guard before Bash node check.js')
  await m.clock.settle()

  const drawn = await pane($)

  await rules(drawn, 'instructions')
  await drawn.press({ key: 'instruction:1' })
  await drawn.press({ key: 'tab:hooks' })
  await drawn.press({ key: 'hook:1' })
  expect(await drawn.find({ key: 'title:hook:1' })).toBeDefined()
  await drawn.press({ key: 'tab:instructions' })
  expect(await drawn.find({ key: 'title:instruction:1' })).toBeDefined()
  await drawn.press({ key: 'instruction:1:open' })
  await drawn.press({ key: 'tab:hooks' })
  expect(await drawn.find({ key: 'title:hook:1' })).toBeDefined()

  await drawn.press({ key: 'tab:team' })
  await drawn.press({ key: 'seat:orders' })
  await drawn.select({ key: 'limit:orders', value: 'other' })
  expect(await drawn.find({ key: 'field:limit:orders' })).toBeDefined()
  await drawn.press({ key: 'tab:mail' })
  await drawn.press({ key: 'tab:team' })
  expect(await drawn.find({ key: 'field:limit:orders' })).toBeUndefined()
  await drawn.unmount()
})
