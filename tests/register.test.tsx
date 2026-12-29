import type { On } from 'claude-code'
import { describe, expect, mock, test } from 'claude-code/testing'
import type { Engine, TestBody, TestOptions, TestRest } from 'claude-code/testing'

import { addMember, newCrew, openWork, setLimit, setMember, teamOf } from '../src/core/config'
import { fetchEnv } from '../src/core/fetch'
import { LIMIT_CUT, MANAGER_TOOLS, MEMBER_RULES, MEMBER_TOOLS, NOT_SENT, managerRules, memberIdentity, onboardText, receipt } from '../src/core/frames'
import { fold } from '../src/core/ledger'
import { localMonth } from '../src/core/text'
import type { CrewFile, Envelope, View, WindowLine } from '../src/core/types'
import { beatKey } from '../src/core/window'
import { loadCrew, loadHost, newHost, officePaths, readOutbox, saveCrew, saveHost } from '../src/io/office'
import { rowFile } from '../src/io/registry'
import { localOffset } from '../src/io/sys'
import { readWindow } from '../src/io/window'
import { createMember } from '../src/member/member'
import type { MemberSide } from '../src/member/member'
import { DAY, ENGINE_SECTIONS, HOME, NOON, machine, ranWell, rest } from './helpers/kit'
import type { Machine } from './helpers/kit'
import { asksModels } from './helpers/models'
import { SLOW } from './helpers/slow'
import { wake } from './helpers/wake'

// The wiring (hooks/register.tsx) as the engine runs it: the plugin is loaded from this folder, every test is one
// session, and tests/helpers/kit.ts stands for the engine beneath it. A test acts as the engine acts (a session starts,
// the boss types a command or a prompt, the model calls a tool, a turn starts) and looks at what the boss or a model
// would see, and at what is on the machine afterwards.
//
// Texts are compared with their source where another module owns them (rules, tool specs, the onboarding order); the
// deny texts are spelled out, because docs/MODULES.md fixes them word for word.

const CODE = `${HOME}/code`
const OFFICE = `${HOME}/crew/shop`
const PATHS = officePaths(OFFICE)

/** This session, wherever it is the manager; the two members of the shop that is already on disk. */
const SID = 'aaaaaaaa-0000-4000-8000-000000000001'
const SID_ORDERS = '11111111-1111-4111-8111-111111111111'
const SID_PAYMENTS = '22222222-2222-4222-8222-222222222222'

const REPOS = { [`${CODE}/orders/go.mod`]: 'module orders\n', [`${CODE}/payments/go.mod`]: 'module payments\n' }
/** The same disk with git on it: both folders are repos of the boss's, each with one commit, so they can be hired. */
const HIRABLE = { files: REPOS, repos: [`${CODE}/orders`, `${CODE}/payments`] }

const SURFACES = ['terminal', 'desktop'] as const

// docs/MODULES.md "Deny texts (the model acts on them, keep them exact)".
const OWN_DENY = "That file is the office's own; the boss changes the team with /crew."
const MAIL_DENY = 'This turn was started by team mail. In it only the crew tools work, and Read, Glob, Grep, Edit and Write inside the office (writes: work/ and ARCHITECTURE.md). Anything else only the boss can ask for: say so in your last line.'
const belongsTo = (path: string, owner: string): string => `${path} belongs to ${owner}. Ask ${owner} with the crew send tool (kind=ask).`
const ownedBy = (path: string, owner: string): string => `${owner} owns ${path}. Ask or order ${owner} instead.`

const RAN = { result: 'ran' }

const PANE = {
  plugin: 'crew',
  component: 'Pane',
  requestId: 'crew',
  props: { title: 'Crew', isFocused: true, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

/**
 * One test is one session. What its office still has under way when the body ends is let finish before the kit
 * unloads the plugin (tests/helpers/kit.ts `rest`).
 */
function session(name: string, body: TestBody, limit: TestOptions = {}): void {
  test(name, limit, async ($, on) => {
    try {
      await body($, on)
    } finally {
      await rest()
    }
  })
}

/**
 * A test that proves a defect in a file that is not this file's to fix. The kit has no `test.todo`: the body is kept
 * and type-checked, and not run. Change `todo` to `session` to see it fail (each was run that way once and failed as
 * its comment says).
 */
function todo(_name: string, ..._rest: TestRest): void {}

// ---------------------------------------------------------------------------------------------------------------
// What the engine and the people around it do
// ---------------------------------------------------------------------------------------------------------------

/** The session starts: at a terminal, or as a `claude -p` run. */
function boot($: Engine, m: Machine, interactive = true): Promise<{ cwd: string }> {
  return $.session.start({ cwd: m.session.cwd, surface: interactive ? 'terminal' : null, isInteractive: interactive })
}

/** The shape of a nonce: a random id made once per process. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/** `/crew <args>` typed by the boss: what the command printed ('' when it printed nothing). */
async function crew($: Engine, args: string): Promise<string> {
  return (await $.command.run({ command: 'crew', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 } })).text ?? ''
}

/** A prompt the boss typed at the terminal. */
function typed($: Engine, text: string): ReturnType<Engine['prompt']['submit']> {
  return $.prompt.submit({ text, origin: { kind: 'composer' }, wait: false })
}

/** A main-loop turn of the model begins with `text`, and ends. */
function turnStart($: Engine, text: string, turnId: string): Promise<{ turnId: string }> {
  return $.turn.start({ text, turnId })
}

function turnEnd($: Engine, turnId: string): Promise<{ text: string }> {
  return $.turn.complete({ answer: 'ok', durationMs: 10, isAborted: false, turnId, reason: 'answer' })
}

/** Tool calls of the model. */
function bash($: Engine, command: string): ReturnType<Engine['tool']['call']> {
  return $.tool.call({ tool: 'Bash', command })
}

function read($: Engine, path: string): ReturnType<Engine['tool']['call']> {
  return $.tool.call({ tool: 'Read', file_path: path })
}

function write($: Engine, path: string): ReturnType<Engine['tool']['call']> {
  return $.tool.call({ tool: 'Write', file_path: path, content: 'x\n' })
}

/** One request to the model in a turn of this session's own loop (or of the subagent `agentId`), read to its end. */
async function request($: Engine, turnId: string, index: number, agentId?: string): Promise<void> {
  const stream = $.turn.step({ turnId, index, model: 'sonnet', messageCount: 2 + index, ...(agentId === undefined ? {} : { agentId }) })

  for (;;) if ((await stream.next()).done === true) return
}

/**
 * The engine folds a prompt that waited in its queue into the running turn: the row it stores for it, right before the
 * request that carries it (as recorded: door `delivery`, an attachment named `queued_command`, the prompt's origin).
 */
async function folded($: Engine, text: string, origin = 'composer', agentId?: string): Promise<void> {
  // The frame as recorded in a real terminal (the same with `-p`), without the sentences the engine adds below the prompt.
  const said = `<system-reminder>\nThe user sent a new message while you were working:\n${text}\n</system-reminder>`
  const content = [{ type: 'text' as const, text: said }]

  await $.session.append({ message: { type: 'attachment', name: 'queued_command', role: 'user', content }, door: 'delivery', origin: { kind: origin } as never, uuid: `q${text.length}${origin}`, ...(agentId === undefined ? {} : { agentId }) })
}

/** A crew tool called by the model: the text it answers. */
async function tool($: Engine, name: 'send' | 'card' | 'work' | 'status' | 'spend' | 'command', input: Record<string, unknown> = {}): Promise<string> {
  const answered = await $.tool.call({ ...input, tool: `mcp__crew__${name}` })

  return answered.deny === undefined ? String(answered.result) : `denied: ${answered.deny}`
}

function composed($: Engine): ReturnType<Engine['prompt']['compose']> {
  return $.prompt.compose({ model: 'claude-fable-5', promptModel: 'claude-fable-5', surfaces: ['terminal'], tools: [], outputStyle: null, traits: [] })
}

function pane($: Engine, surface: (typeof SURFACES)[number]) {
  return $.ui.mount({ ...PANE, surface })
}

// ---------------------------------------------------------------------------------------------------------------
// The machine: what is on it before a session starts, and what is on it afterwards
// ---------------------------------------------------------------------------------------------------------------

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

/** A machine that holds the shop's office, and whose store knows this session as its manager: the office starts with the session. */
async function managed(on: On): Promise<Machine> {
  const m = machine(on, { files: REPOS, store: { 'crew:shop': { office: OFFICE }, [`seat:${SID}`]: { office: OFFICE, seat: 'manager' } } })

  await saveCrew(m.sys, OFFICE, shop())

  return m
}

/** The same office seen from the session of `orders`: a run the office started (`hosted`), or the session opened by hand. */
async function memberOf(on: On, how: 'hosted' | 'by hand', sessionId: string = SID_ORDERS): Promise<Machine> {
  const m = machine(on, {
    files: REPOS,
    sessionId,
    cwd: `${CODE}/orders`,
    ...(how === 'hosted' ? { env: { CREW_SEAT: 'orders', CREW_OFFICE: OFFICE } } : { store: { [`seat:${sessionId}`]: { office: OFFICE, seat: 'orders' } } }),
  })

  await saveCrew(m.sys, OFFICE, shop())

  return m
}

/** crew.json as it is on disk now. */
async function roster(m: Machine, office: string = OFFICE): Promise<CrewFile> {
  const got = await loadCrew(m.sys, office)

  if (got.state !== 'ok') throw new Error(`no crew.json that can be read in ${office}`)

  return got.crew
}

/** The members of crew.json as it is on disk now, without the one that changes Crew itself: every office adds that one by itself. */
async function hired(m: Machine): Promise<CrewFile['members']> {
  return teamOf(await roster(m))
}

/** Today's envelopes of one outbox. */
function mailOf(m: Machine, owner: string): Promise<Envelope[]> {
  return readOutbox(m.sys, OFFICE, owner, [DAY])
}

/** Ids of the mail the office holds for a seat, as host.json has them. */
async function heldFor(m: Machine, seat: string): Promise<string[]> {
  const got = await loadHost(m.sys, OFFICE)

  return got.state === 'ok' ? (got.host.pending[seat] ?? []).map(env => env.id) : []
}

/** How far the office has read an owner's outbox: the `n` of the last envelope it took in. */
async function readUpTo(m: Machine, owner: string): Promise<number> {
  const got = await loadHost(m.sys, OFFICE)

  return got.state === 'ok' ? (got.host.ledger.seq[owner] ?? 0) : 0
}

/**
 * Time passes, a second at a time, until `done` holds: the office works on its own timer, whatever its tick is.
 * Throws when ten minutes were not enough.
 */
async function until(m: Machine, what: string, done: () => boolean | Promise<boolean>): Promise<void> {
  for (let passed = 0; passed <= 600; passed++) {
    await m.clock.settle()

    if (await done()) return

    await m.clock.advance(1000)
  }

  throw new Error(`ten minutes passed and it never happened: ${what}`)
}

/** The prompts the office handed to the manager's model, as they reached the engine. */
function handedOver(m: Machine): string[] {
  return m.prompts.filter(prompt => prompt.origin === 'plugin').map(prompt => prompt.text)
}

function names(status: string): string[] {
  return status.split('\n').map(line => line.split(' ')[0] ?? '')
}

/**
 * A member's own process on this machine: what the send tool of its session does (it writes the member's outbox).
 * `hosted`: inside a run the office started.
 */
async function colleague(m: Machine, seat: string, hosted: boolean): Promise<MemberSide> {
  m.sys.clock.now = m.clock.now()

  const member = (await hired(m)).find(one => one.name === seat)

  if (member === undefined) throw new Error(`no member ${seat}`)

  const side = createMember({ sys: m.sys, office: OFFICE, seat, cwd: member.root, pluginRoot: '/opt/crew', sessionId: member.sessionId, hosted })

  if (!(await side.start())) throw new Error(`${seat} has no seat`)

  return side
}

/** How member runs go from now on: each run of `seats` reports its order done and ends well (a new hire saves its card first, `purpose`); any other seat stays at work. */
function reporting(m: Machine, seats: string[], text: string, purpose?: string): void {
  m.sys.onSpawn(async (req, child) => {
    const seat = req.env.CREW_SEAT ?? ''

    if (!seats.includes(seat)) {
      await child.stopped

      return { stdout: [], code: null }
    }

    const side = await colleague(m, seat, true)

    if (purpose !== undefined) await side.card({ purpose })

    const said = await side.send({ kind: 'report', status: 'done', text })

    return { stdout: ranWell(req.cwd, said), code: 0 }
  })
}

/** A member escalates from its own session, and the office takes the mail in at its next look. */
async function escalated(m: Machine, seat: string, text: string): Promise<void> {
  const said = await (await colleague(m, seat, false)).send({ kind: 'escalate', category: 'blocked', text })

  if (!said.startsWith('sent')) throw new Error(said)

  const n = (await mailOf(m, seat)).at(-1)?.n ?? 0

  await until(m, `the office reads the mail of ${seat}`, async () => (await readUpTo(m, seat)) >= n)
}

/** The office hands its mail to the manager's model: the `count`-th prompt it submitted, once it has. */
async function handOver(m: Machine, count = 1): Promise<string> {
  await until(m, `hand-over ${count}`, () => handedOver(m).length >= count)

  return handedOver(m)[count - 1] ?? ''
}

/**
 * The manager holds a `done` report: it ordered both members in W-1, `orders` reported, `payments` still works, so
 * the office hands nothing over yet (PROTOCOL 6 Manager delivery).
 */
async function withHeldReport($: Engine, m: Machine): Promise<void> {
  reporting(m, ['orders'], 'Endpoint built.')
  await boot($, m)
  expect(await tool($, 'work', { action: 'open', title: 'checkout' })).toContain('W-1')
  // The order that stays open goes first: when the report comes, more is still expected in W-1.
  expect(await tool($, 'send', { kind: 'order', to: 'payments', work: 'W-1', text: 'Charge the card.' })).toStartWith('sent')
  await m.clock.settle()
  // payments has been at it for a while. (The team's first run in an hour goes alone until the model answers it, 10 s
  // at most: PROTOCOL 6 Member runs. This child never says a word.)
  await m.clock.advance(10_000)
  expect(await tool($, 'send', { kind: 'order', to: 'orders', work: 'W-1', text: 'Build the endpoint.' })).toStartWith('sent')
  await m.clock.settle()
  expect(await heldFor(m, 'manager')).toHaveLength(1)
  expect(handedOver(m)).toEqual([])
}

// ---------------------------------------------------------------------------------------------------------------
// 1. Inert
// ---------------------------------------------------------------------------------------------------------------

/** The look into the registry for a session it does not know: no file for its row, and no row an older Crew left. */
const ROW_OF_SID = `${HOME}/.crew/registry/${rowFile(`seat:${SID}`)}`
const LOOKED_UP = [`fs.read ${ROW_OF_SID}`, `fs.stat ${ROW_OF_SID}`, `store.get seat:${SID}`]

describe('an inert session (PROTOCOL 1 Role of a session: no seat in the environment, none in the registry)', () => {
  session('the only thing registered is the /crew command: no tool, no timer, no process, nothing written', async ($, on) => {
    const m = machine(on, { files: REPOS })

    await boot($, m)
    expect(m.commands).toEqual(['crew'])
    expect(m.tools).toEqual([])
    // What it cost to find that out: the home folder and the two seat variables were looked up, and one row of the
    // registry.
    // And the mark of a run (`CREW_RUN`): a session with no seat that carries it was started by a member's model and
    // must refuse to work. The engine takes one literal name per read, so it is a read of its own; it is the whole
    // price of that rule for a session that is on no crew. The same goes for `CLAUDE_JOB_DIR`, by which a background
    // session is known.
    expect(m.asked).toEqual(['env.get USERPROFILE', 'env.get HOME', 'env.get CLAUDE_CONFIG_DIR', 'env.get CREW_SEAT', 'env.get CREW_OFFICE', 'env.get CREW_RUN', 'env.get CREW_CHANGE', 'env.get CLAUDE_JOB_DIR', ...LOOKED_UP])

    // An hour later the session has still asked the machine for nothing more.
    await m.clock.advance(3_600_000)
    expect(m.asked).toHaveLength(11)
    expect(m.sys.spawned).toEqual([])
    expect(m.envWrites).toEqual([])
    expect([...m.registry.keys()]).toEqual([])
    expect([...m.sys.files.keys()].sort()).toEqual(Object.keys(REPOS).sort())
    expect(m.status).toEqual([])
    expect(m.lines).toEqual([])
    expect(m.toasts).toEqual([])
  })

  session('a tool call passes through untouched', async ($, on) => {
    const m = machine(on, { files: REPOS })

    await boot($, m)
    expect(await bash($, 'rm -rf build && git push')).toEqual(RAN)
    expect(await write($, `${OFFICE}/crew.json`)).toEqual(RAN)
    expect(m.calls).toHaveLength(2)
    expect(m.calls[0]).toMatchObject({ tool: 'Bash', command: 'rm -rf build && git push' })
    expect(Object.keys(m.calls[0] ?? {}).sort()).toEqual(['command', 'tool', 'tool_use_id'])
    expect(m.calls[1]).toMatchObject({ tool: 'Write', file_path: `${OFFICE}/crew.json`, content: 'x\n' })
  })

  session('no system prompt section is added', async ($, on) => {
    const m = machine(on, { files: REPOS })

    await boot($, m)
    expect((await composed($)).sections).toEqual(ENGINE_SECTIONS)
  })

  session('/crew status says there is no crew, and so do every other /crew word and the pane', async ($, on) => {
    const m = machine(on, { files: REPOS })

    await boot($, m)

    const said = await crew($, 'status')

    expect(said).toStartWith('no crew here')
    expect(said).toContain('init <product> [folder]')
    expect(await crew($, '')).toBe(said)
    expect(await crew($, 'hire orders')).toBe(said)
    expect(m.opened).toEqual([])

    for (const surface of SURFACES) {
      const drawn = await pane($, surface)

      expect(await drawn.find({ type: 'Text', text: /no crew/ })).toBeDefined()
      expect(await drawn.findAll({ type: 'Button' })).toEqual([])
      await drawn.unmount()
    }

    // Asking made nothing.
    expect(m.tools).toEqual([])
    expect([...m.sys.files.keys()].sort()).toEqual(Object.keys(REPOS).sort())
  })

  session('a typed prompt, a mention, a delivery, a turn and a command row are not touched', async ($, on) => {
    const m = machine(on, { files: REPOS })
    const rows = mock.session(on)

    await boot($, m)
    expect(await typed($, '@orders why?')).toEqual({ text: '@orders why?' })
    expect(m.prompts).toEqual([{ text: '@orders why?', context: [], origin: 'composer', command: undefined }])
    expect(await $.prompt.mention({ mention: 'orders', path: `${CODE}/orders` })).toEqual({ type: 'file' })
    expect(await $.session.receive({ origin: { kind: 'peer' }, text: 'hi' })).toEqual({ text: 'hi' })
    expect(await turnStart($, 'hello', 't1')).toEqual({ turnId: 't1' })
    expect(await turnEnd($, 't1')).toEqual({ text: 'ok' })
    // Nobody keeps books here: the session's cost is not asked for.
    expect(m.usage.reads).toBe(0)

    const row = [{ type: 'text' as const, text: '<command-name>/crew</command-name>\n<command-args>status</command-args>' }]

    await $.session.append({ message: { type: 'user', role: 'user', content: row }, door: 'command', origin: { kind: 'composer' }, uuid: 'u1' })
    expect(rows.appended().map(one => one.message.content)).toEqual([row])
    expect(m.lines).toEqual([])
  })

  session('the crew tools, should a model call one, say that the session is on no crew', async ($, on) => {
    const m = machine(on, { files: REPOS })

    await boot($, m)
    expect(await tool($, 'send', { kind: 'tell', to: 'orders', text: 'hello' })).toStartWith(NOT_SENT)
    expect(await tool($, 'card')).toMatch(/not on a crew/)
    expect(await tool($, 'work', { action: 'list' })).toMatch(/manager/)
    expect(await tool($, 'status')).toMatch(/manager/)
    expect(await tool($, 'spend', { period: 'all' })).toBe('Only the manager sees the spend.')
    expect(await tool($, 'command', { command: 'limit all none' })).toBe('Only the manager runs crew commands.')
    // They were answered here: none reached the engine, and none wrote a file.
    expect(m.calls).toEqual([])
    expect([...m.sys.files.keys()].sort()).toEqual(Object.keys(REPOS).sort())
  })
})

describe('a session started from inside a member’s run (it has no seat and carries the run’s mark, `CREW_RUN`)', () => {
  const NESTED = "[crew] This session was started from inside a member's run. Starting sessions is the office's job."

  /** One step of a turn, read to its end: the text the engine was given on the way, and what it gets back. */
  async function step($: Engine, index: number, agentId?: string): Promise<{ answer: string; toolUses: readonly unknown[]; stopReason: unknown; usage: unknown; said: string }> {
    const stream = $.turn.step({ turnId: 't1', index, model: 'sonnet', messageCount: 2 + index, ...(agentId === undefined ? {} : { agentId }) })
    let said = ''

    for (;;) {
      const got = await stream.next()

      if (got.done === true) return { ...got.value, said }
      if (got.value.kind === 'text') said += got.value.text
    }
  }

  session('every step of its turns is answered by the mod: no request is made, in its own loop or in an agent’s', async ($, on) => {
    const m = machine(on, { files: REPOS, env: { CREW_RUN: SID_ORDERS } })

    await saveCrew(m.sys, OFFICE, shop())
    await boot($, m, false)
    expect(m.asked).toEqual(['env.get USERPROFILE', 'env.get HOME', 'env.get CLAUDE_CONFIG_DIR', 'env.get CREW_SEAT', 'env.get CREW_OFFICE', 'env.get CREW_RUN', 'env.get CREW_CHANGE', 'env.get CLAUDE_JOB_DIR', ...LOOKED_UP])
    await turnStart($, 'write the tests', 't1')

    for (const [index, agent] of [[0, undefined], [1, undefined], [0, 'a1']] as const) {
      expect(await step($, index, agent)).toEqual({ turnId: 't1', index, answer: NESTED, toolUses: [], stopReason: 'end_turn', usage: null, said: NESTED })
    }

    expect(m.requests).toBe(0)
    // The mark is left where it is: what this process starts carries it too.
    expect(m.env.get('CREW_RUN')).toBe(SID_ORDERS)
    expect(m.envWrites).toEqual([])
    expect(m.tools).toEqual([])
  })

  session('/crew makes nothing there: no office is opened or made from inside a run', async ($, on) => {
    const m = machine(on, { files: REPOS, env: { CREW_RUN: SID_ORDERS }, store: { 'crew:shop': { office: OFFICE } } })

    await saveCrew(m.sys, OFFICE, shop())
    await boot($, m, false)

    const before = [...m.sys.files.keys()].sort()

    for (const args of ['init other', 'open shop', 'status', '']) expect(await crew($, args)).toBe(NESTED)

    expect([...m.sys.files.keys()].sort()).toEqual(before)
    expect((await roster(m)).manager.sessionId).toBe(shop().manager.sessionId)
    expect(m.tools).toEqual([])
    expect(await step($, 0)).toMatchObject({ answer: NESTED })
  })

  session('a session with no seat and no mark works as ever', async ($, on) => {
    const m = machine(on, { files: REPOS })

    await boot($, m)
    await turnStart($, 'hello', 't1')
    expect(await step($, 0)).toMatchObject({ answer: 'ok' })
    expect(m.requests).toBe(1)
  })

  session('the member’s own run carries the mark and works: it has its seat', async ($, on) => {
    const m = machine(on, { files: REPOS, sessionId: SID_ORDERS, cwd: `${CODE}/orders`, env: { CREW_SEAT: 'orders', CREW_OFFICE: OFFICE, CREW_RUN: SID_ORDERS } })

    await saveCrew(m.sys, OFFICE, shop())
    await boot($, m, false)
    expect(m.tools.map(one => one.name)).toEqual(['send', 'card', 'note'])
    await turnStart($, '[crew] 1 message', 't1')
    expect(await step($, 0)).toMatchObject({ answer: 'ok' })
    expect(m.requests).toBe(1)
  })

  session('a member’s session the boss opened in a shell that carries a mark keeps its seat by the registry, and works', async ($, on) => {
    const m = machine(on, { files: REPOS, sessionId: SID_ORDERS, cwd: `${CODE}/orders`, env: { CREW_RUN: SID_PAYMENTS }, store: { [`seat:${SID_ORDERS}`]: { office: OFFICE, seat: 'orders' } } })

    await saveCrew(m.sys, OFFICE, shop())
    await boot($, m, false)
    await turnStart($, 'hello', 't1')
    expect(await step($, 0)).toMatchObject({ answer: 'ok' })
  })

  session('a run of the office that did not get its seat (the team file names another conversation) is no such session', async ($, on) => {
    const other = 'cccccccc-0000-4000-8000-000000000003'
    const m = machine(on, { files: REPOS, sessionId: other, cwd: `${CODE}/orders`, env: { CREW_SEAT: 'orders', CREW_OFFICE: OFFICE, CREW_RUN: other } })

    await saveCrew(m.sys, OFFICE, shop())
    await boot($, m, false)
    await turnStart($, '[crew] 1 message', 't1')
    expect(await step($, 0)).toMatchObject({ answer: 'ok' })
  })
})

// ---------------------------------------------------------------------------------------------------------------
// 2. Becoming the manager
// ---------------------------------------------------------------------------------------------------------------

describe('/crew init typed in <office>/manager (PROTOCOL 1: an inert session becomes the manager at once)', () => {
  session('/crew init <product> <folder>: crew.json names this session, the registry knows the product and the seat, send, card, work and status are registered, /crew status lists the manager', async ($, on) => {
    const m = machine(on, { files: REPOS, cwd: `${OFFICE}/manager` })

    await boot($, m)

    const said = await crew($, `init shop ${OFFICE}`)

    expect(said).toContain('shop')
    expect(said).toContain(OFFICE)
    await m.clock.settle()
    // Nobody is hired: the one member is the one that changes Crew itself, which every office with a terminal has.
    expect(await roster(m)).toMatchObject({ v: 1, product: 'shop', manager: { sessionId: SID, readRepos: false }, members: [{ name: 'crew-dev', dev: true }] })
    expect(m.sys.files.has(PATHS.crewBak)).toBe(true)
    expect(m.registry.get('crew:shop')).toEqual({ office: OFFICE })
    expect(m.registry.get(`seat:${SID}`)).toEqual({ office: OFFICE, seat: 'manager' })

    // PROTOCOL 7: the tools as src/core/frames.ts spells them, none of them deferred.
    expect(m.tools).toEqual(MANAGER_TOOLS.map(spec => ({ ...spec, isDeferred: false })))

    // The office runs: its heartbeat carries this process's own nonce (not the conversation's id: the same
    // conversation open in two terminals must not run two offices), its books are on disk.
    expect((m.registry.get(`office:${OFFICE}`) as { nonce: string }).nonce).toMatch(UUID)
    expect(m.sys.files.has(PATHS.hostFile)).toBe(true)

    expect(names(await crew($, 'status'))).toEqual(['manager', 'crew-dev'])
    expect(names(await tool($, 'status'))).toEqual(['manager', 'crew-dev'])
    // Nobody works, so there is nothing to pin under the prompt.
    expect(m.status).toEqual([])
  })

  session('/crew init <product>: the office is <home>/crew/<product>', async ($, on) => {
    const m = machine(on, { files: REPOS, cwd: `${HOME}/crew/billing/manager` })

    await boot($, m)
    expect(await crew($, 'init billing')).toContain(`${HOME}/crew/billing`)
    expect((await roster(m, `${HOME}/crew/billing`)).product).toBe('billing')
    expect(m.registry.get('crew:billing')).toEqual({ office: `${HOME}/crew/billing` })
  })

  for (const [how, quote] of [['typed as it is', ''], ['in quotes', '"']] as const) {
    session(`a folder with a space ${how} is the whole folder: no office is made in the part before the space`, async ($, on) => {
      const m = machine(on, { files: REPOS, cwd: '/srv/My crews/the shop/manager' })

      await boot($, m)
      expect(await crew($, `init shop ${quote}/srv/My crews/the shop${quote}`)).toContain('office at /srv/My crews/the shop')
      expect((await roster(m, '/srv/My crews/the shop')).manager.sessionId).toBe(SID)
      expect(m.sys.files.has('/srv/My/crew.json')).toBe(false)
    })
  }

  session('with no home folder a folder has to be given', async ($, on) => {
    const m = machine(on, { files: REPOS, env: { HOME: '' }, cwd: '/srv/crew/shop/manager' })

    await boot($, m)
    expect(await crew($, 'init shop')).toMatch(/give a folder/)
    expect(m.tools).toEqual([])
    expect(await crew($, 'init shop /srv/crew/shop')).toContain('/srv/crew/shop')
    expect((await roster(m, '/srv/crew/shop')).manager.sessionId).toBe(SID)
  })

  session('refused: no product, a name that is no product name, a folder that already holds a crew', async ($, on) => {
    const m = machine(on, { files: REPOS, cwd: `${OFFICE}/manager` })

    await boot($, m)
    expect(await crew($, 'init')).toStartWith('usage: /crew init <product>')
    expect(await crew($, `init Shop! ${OFFICE}`)).not.toBe('')
    // Still inert: nothing was made.
    expect(m.tools).toEqual([])
    expect(m.sys.files.has(PATHS.crew)).toBe(false)

    expect(await crew($, `init shop ${OFFICE}`)).toContain('office at')
    // The folder is taken: the answer names it and is not the line of a new office.
    expect(await crew($, `init other ${OFFICE}`)).toContain(OFFICE)
    expect(await crew($, `init other ${OFFICE}`)).not.toContain('office at')
    expect((await roster(m)).product).toBe('shop')
    expect(m.registry.has('crew:other')).toBe(false)
  })

  session('an office folder that cannot be written: /crew init says why and the session stays inert', async ($, on) => {
    const m = machine(on, { files: REPOS, cwd: `${OFFICE}/manager` })

    await boot($, m)
    m.diskFull = true

    const said = await crew($, `init shop ${OFFICE}`)

    expect(said).toContain('ENOSPC')
    expect(said).not.toContain('office at')
    expect(m.tools).toEqual([])
    expect([...m.registry.keys()]).toEqual([])
    expect((await composed($)).sections).toEqual(ENGINE_SECTIONS)

    m.diskFull = false
    expect(await crew($, 'status')).toStartWith('no crew here')
    expect(await crew($, `init shop ${OFFICE}`)).toContain('office at')
    expect(names(await crew($, 'status'))).toEqual(['manager', 'crew-dev'])
  })

  session('the manager rules are a section of the system prompt from then on, and never context of a prompt', async ($, on) => {
    const m = machine(on, { files: REPOS, cwd: `${OFFICE}/manager` })

    await boot($, m)
    expect((await composed($)).sections).toEqual(ENGINE_SECTIONS)
    await crew($, `init shop ${OFFICE}`)
    expect((await composed($)).sections).toEqual([...ENGINE_SECTIONS, { id: 'crew:manager', text: managerRules(await roster(m), OFFICE), scope: 'session' }])
    expect(await typed($, 'hello')).toEqual({ text: 'hello' })
    expect(m.prompts.at(-1)?.context).toEqual([])
  })

  session('a conversation that had already talked before /crew init gets the rules once, as context of its next prompt (the engine sends a changed system prompt only to a conversation that has made no request: measured)', async ($, on) => {
    const m = machine(on, { files: REPOS, cwd: `${OFFICE}/manager` })

    // The boss talked to this session for a while, then made it the manager's.
    m.session.turns = 3
    await boot($, m)
    await crew($, `init shop ${OFFICE}`)

    const rules = managerRules(await roster(m), OFFICE)

    expect(await typed($, 'Add discount codes.')).toMatchObject({ text: 'Add discount codes.' })
    expect(m.prompts.at(-1)?.context).toEqual([rules])
    await m.clock.settle()
    // Once: the conversation has read them.
    expect(await typed($, 'And gift cards.')).toMatchObject({ text: 'And gift cards.' })
    expect(m.prompts.at(-1)?.context).toEqual([])
  })
})

describe('/crew open and a session the registry knows (PROTOCOL 1)', () => {
  const OLD = 'bbbbbbbb-0000-4000-8000-000000000002'

  session('/crew open <product> in a new session takes over an existing office', async ($, on) => {
    // The session that made the office is gone: its last heartbeat is an hour old.
    const m = machine(on, {
      files: REPOS,
      store: { 'crew:shop': { office: OFFICE }, [`seat:${OLD}`]: { office: OFFICE, seat: 'manager' }, [`office:${OFFICE}`]: { nonce: `${OLD}:1`, beat: NOON - 3_600_000 } },
    })

    await saveCrew(m.sys, OFFICE, shop(OLD))
    await boot($, m)
    expect(m.tools).toEqual([])

    expect(await crew($, 'open shop')).toContain('shop')
    expect((await roster(m)).manager.sessionId).toBe(SID)
    expect(m.registry.get(`seat:${SID}`)).toEqual({ office: OFFICE, seat: 'manager' })
    // Two sessions never both claim the seat.
    expect(m.registry.get(`seat:${OLD}`) ?? null).toBeNull()
    expect(m.tools.map(one => one.name)).toEqual(['send', 'card', 'work', 'status', 'spend', 'command', 'change', 'note', 'decide'])
    expect((m.registry.get(`office:${OFFICE}`) as { nonce: string }).nonce).toMatch(UUID)
    expect(names(await crew($, 'status'))).toEqual(['manager', 'orders', 'payments', 'crew-dev'])
  })

  session('/crew open <folder> finds the office by its folder, also relative to where the session started; a folder with no crew is refused', async ($, on) => {
    const m = machine(on, { files: REPOS })

    await saveCrew(m.sys, OFFICE, shop(OLD))
    await boot($, m)
    expect(await crew($, 'open nothing-here')).toContain(`${CODE}/nothing-here`)
    expect(m.tools).toEqual([])

    expect(await crew($, 'open ../crew/shop')).toContain('shop')
    expect((await roster(m)).manager.sessionId).toBe(SID)
    expect(m.registry.get('crew:shop')).toEqual({ office: OFFICE })
    expect(names(await crew($, 'status'))).toEqual(['manager', 'orders', 'payments', 'crew-dev'])
  })

  session('while another terminal runs the office, this one only looks on (One office per office folder)', async ($, on) => {
    // The other session is alive: its heartbeat is of this moment.
    const m = machine(on, {
      files: REPOS,
      store: { 'crew:shop': { office: OFFICE }, [`seat:${OLD}`]: { office: OFFICE, seat: 'manager' }, [`office:${OFFICE}`]: { nonce: `${OLD}:1`, beat: NOON } },
    })

    await saveCrew(m.sys, OFFICE, shop(OLD))
    await boot($, m)
    await crew($, 'open shop')
    expect(await crew($, 'status')).toContain('the office is running in another terminal')
    expect(await tool($, 'send', { kind: 'tell', to: 'orders', text: 'hello' })).toContain('the office is running in another terminal')
    expect(await mailOf(m, 'manager')).toEqual([])
    expect(m.status.at(-1)).toContain('the office is running in another terminal')
    // The heartbeat is still the other session's.
    expect(m.registry.get(`office:${OFFICE}`)).toMatchObject({ nonce: `${OLD}:1` })
  })

  session('a session the registry knows as the manager starts its office when it starts (Role of a session, rule 2)', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    expect(m.commands).toEqual(['crew'])
    expect(m.tools).toEqual(MANAGER_TOOLS.map(spec => ({ ...spec, isDeferred: false })))
    expect((m.registry.get(`office:${OFFICE}`) as { nonce: string }).nonce).toMatch(UUID)
    expect(m.envWrites).toEqual([])
    expect(names(await crew($, 'status'))).toEqual(['manager', 'orders', 'payments', 'crew-dev'])
    expect((await composed($)).sections.at(-1)).toEqual({ id: 'crew:manager', text: managerRules(shop(), OFFICE), scope: 'session' })
  })
})

describe('the office folder: the manager’s seat by its folder, and the launcher (design E22, E23)', () => {
  const OLD = 'bbbbbbbb-0000-4000-8000-000000000002'
  const SEAT = `${OFFICE}/manager`
  const LAUNCHER = `${OFFICE}/open-shop.sh`

  /** A Linux machine: the kind of machine can be told, and every terminal that was started is on record. */
  function linux(m: Machine, terminal = 0): { argv: string[]; cwd: string | undefined }[] {
    const started: { argv: string[]; cwd: string | undefined }[] = []

    m.sys.onExec((argv, opts) => {
      if (argv.includes('--version')) return { code: 0, stdout: '2.1.319 (Claude Code)\n', stderr: '' }
      if (argv.includes('agents')) return { code: 0, stdout: '[]', stderr: '' }
      if (argv[0] === 'uname') return { code: 0, stdout: 'Linux 6.8.0-45-generic\n', stderr: '' }
      if (argv[0] === 'chmod') return { code: 0, stdout: '', stderr: '' }

      started.push({ argv, cwd: opts?.cwd })

      return { code: terminal, stdout: '', stderr: '' }
    })

    return started
  }

  /** The shop's office as `/crew init` leaves it for a session that typed it elsewhere: the folders, and `managerId` (nobody yet) in crew.json. */
  async function office(m: Machine, managerId = ''): Promise<void> {
    await saveCrew(m.sys, OFFICE, shop(managerId))
    await m.sys.write(`${SEAT}/.keep`, '')
  }

  session('a session that starts in <office>/manager takes the seat with no command: crew.json names it, the registry knows it, the office runs', async ($, on) => {
    const m = machine(on, { files: REPOS, cwd: SEAT })

    await office(m)
    await boot($, m)

    expect((await roster(m)).manager.sessionId).toBe(SID)
    expect(m.registry.get(`seat:${SID}`)).toEqual({ office: OFFICE, seat: 'manager' })
    expect(m.registry.get('crews')).toEqual({ shop: OFFICE })
    expect(m.tools).toEqual(MANAGER_TOOLS.map(spec => ({ ...spec, isDeferred: false })))
    expect((m.registry.get(`office:${OFFICE}`) as { nonce: string }).nonce).toMatch(UUID)
    expect(names(await crew($, 'status'))).toEqual(['manager', 'orders', 'payments', 'crew-dev'])
  })

  session('the folder’s name is compared in lower case, and the seat is taken from the session that held it', async ($, on) => {
    const m = machine(on, { files: REPOS, cwd: `${OFFICE}/Manager`, store: { [`seat:${OLD}`]: { office: OFFICE, seat: 'manager' } } })

    await saveCrew(m.sys, OFFICE, shop(OLD))
    await m.sys.write(`${OFFICE}/Manager/.keep`, '')
    await boot($, m)

    expect((await roster(m)).manager.sessionId).toBe(SID)
    expect(m.registry.get(`seat:${OLD}`) ?? null).toBeNull()
    expect(names(await crew($, 'status'))).toEqual(['manager', 'orders', 'payments', 'crew-dev'])
  })

  session('the rule comes after the registry: a session the registry knows as a member stays that member, also in a manager’s folder', async ($, on) => {
    const m = machine(on, { files: REPOS, cwd: SEAT, sessionId: SID_ORDERS, store: { [`seat:${SID_ORDERS}`]: { office: OFFICE, seat: 'orders' } } })

    await office(m, OLD)
    await boot($, m)

    expect(m.tools.map(one => one.name)).toEqual(['send', 'card', 'note'])
    expect((await roster(m)).manager.sessionId).toBe(OLD)
  })

  session('only an interactive session: a `claude -p` run in that folder stays inert and asks the machine nothing more', async ($, on) => {
    const m = machine(on, { files: REPOS, cwd: SEAT })

    await office(m)
    await boot($, m, false)

    expect(m.tools).toEqual([])
    expect(m.asked).toEqual(['env.get USERPROFILE', 'env.get HOME', 'env.get CLAUDE_CONFIG_DIR', 'env.get CREW_SEAT', 'env.get CREW_OFFICE', 'env.get CREW_RUN', 'env.get CREW_CHANGE', 'env.get CLAUDE_JOB_DIR', ...LOOKED_UP])
    expect((await roster(m)).manager.sessionId).toBe('')
  })

  session('a folder named manager beside no crew.json: one look at the disk, and the session stays inert', async ($, on) => {
    const m = machine(on, { files: REPOS, cwd: `${CODE}/manager` })

    await boot($, m)

    expect(m.tools).toEqual([])
    expect(m.asked).toEqual(['env.get USERPROFILE', 'env.get HOME', 'env.get CLAUDE_CONFIG_DIR', 'env.get CREW_SEAT', 'env.get CREW_OFFICE', 'env.get CREW_RUN', 'env.get CREW_CHANGE', 'env.get CLAUDE_JOB_DIR', ...LOOKED_UP, `fs.stat ${CODE}/crew.json`])
    expect([...m.registry.keys()]).toEqual([])
  })

  session('while an office beats for that folder the session is what a second terminal is: it looks on, its guard is on, and it takes over when the beat is gone', async ($, on) => {
    const m = machine(on, { files: REPOS, cwd: SEAT, store: { [`seat:${OLD}`]: { office: OFFICE, seat: 'manager' }, [`office:${OFFICE}`]: { nonce: `${OLD}:1`, beat: NOON } } })

    await office(m, OLD)
    await boot($, m)

    // The seat is not taken from the session whose office runs.
    expect((await roster(m)).manager.sessionId).toBe(OLD)
    expect(m.registry.get(`seat:${OLD}`)).toEqual({ office: OFFICE, seat: 'manager' })
    expect(m.registry.has(`seat:${SID}`)).toBe(false)
    expect(m.registry.get(`office:${OFFICE}`)).toMatchObject({ nonce: `${OLD}:1` })
    expect(await crew($, 'status')).toContain('the office is running in another terminal')
    expect(await tool($, 'send', { kind: 'tell', to: 'orders', text: 'hello' })).toContain('the office is running in another terminal')
    expect((await write($, PATHS.crew)).deny).toBe(OWN_DENY)

    // The other terminal is closed: its beat grows old, and this one holds the folder.
    await until(m, 'this session’s office holds the folder', () => UUID.test((m.registry.get(`office:${OFFICE}`) as { nonce: string }).nonce))
    expect(names(await crew($, 'status'))).toEqual(['manager', 'orders', 'payments', 'crew-dev'])
    // Its first turn makes the seat its own in crew.json.
    await turnStart($, 'hello', 't1')
    await m.clock.settle()
    expect((await roster(m)).manager.sessionId).toBe(SID)
    await turnEnd($, 't1')
  })

  session('/crew init typed anywhere else: the session stays what it is, the answer names the launcher, and the launcher is started in a new terminal', async ($, on) => {
    const m = machine(on, { files: REPOS })
    const started = linux(m)

    await boot($, m)
    expect(await crew($, `init shop ${OFFICE}`)).toBe(`shop: office made at ${OFFICE} · its terminal: ${LAUNCHER}`)
    await m.clock.settle()

    // The office: no manager yet, the two folders, the launcher without a conversation.
    expect(await roster(m)).toMatchObject({ product: 'shop', manager: { sessionId: '' }, members: [] })
    expect((await m.sys.real(SEAT))?.kind).toBe('dir')
    expect((await m.sys.real(`${OFFICE}/members`))?.kind).toBe('dir')
    // The mod was loaded from a folder (it is not installed under ~/.claude): the launcher names it again.
    expect(m.sys.files.get(LAUNCHER)).toMatch(/^#!\/bin\/sh\ncd "\$\(dirname "\$0"\)\/manager" \|\| exit 1\nif \[ -f \.\.\/\.crew\/live\/hooks\/hooks\.json \]; then '\/home\/b\/\.local\/bin\/claude' --plugin-dir '\.\.\/\.crew\/live'; else '\/home\/b\/\.local\/bin\/claude' --plugin-dir '[^'\n]+'; fi; exit\n$/)
    expect(started.map(one => [one.argv[0], one.argv.at(-1), one.cwd])).toEqual([['sh', './open-shop.sh', OFFICE]])
    expect(m.registry.get('crews')).toEqual({ shop: OFFICE })

    // This session: no seat, no office, no tool.
    expect(m.registry.has(`seat:${SID}`)).toBe(false)
    expect(m.registry.has(`office:${OFFICE}`)).toBe(false)
    expect(m.tools).toEqual([])
    expect(await crew($, 'status')).toStartWith('no crew here')
    expect((await composed($)).sections).toEqual(ENGINE_SECTIONS)
  })

  session('a terminal that could not be started is said in a line of its own; a machine that cannot be told gets no launcher, and the answer says so', async ($, on) => {
    const m = machine(on, { files: REPOS })

    linux(m, 1)
    await boot($, m)
    expect(await crew($, `init shop ${OFFICE}`)).toBe(`shop: office made at ${OFFICE} · its terminal: ${LAUNCHER}`)
    await m.clock.settle()
    expect(m.lines.at(-1)).toBe(`shop: no terminal could be started. Start it by hand: ${LAUNCHER}`)

    m.sys.onExec(() => ({ code: 1, stdout: '', stderr: '' }))
    expect(await crew($, `init billing ${HOME}/crew/billing`)).toBe(`billing: office made at ${HOME}/crew/billing · no launcher: cannot tell which kind of machine this is (\`uname\` fails)`)
    expect((await roster(m, `${HOME}/crew/billing`)).product).toBe('billing')
  })

  session('a terminal start that the time limit ended is no failed start (on Windows `start` holds the call for as long as the window lives): nothing is said', async ($, on) => {
    const m = machine(on, { files: REPOS })

    linux(m)
    // The start lasts until the engine ends it at its limit, and the call is then rejected.
    m.hangs = argv => argv.at(-1) === './open-shop.sh'
    await boot($, m)
    expect(await crew($, `init shop ${OFFICE}`)).toBe(`shop: office made at ${OFFICE} · its terminal: ${LAUNCHER}`)
    await m.clock.advance(5000)
    await m.clock.settle()
    expect(m.ran.filter(argv => argv.at(-1) === './open-shop.sh')).toHaveLength(1)
    expect(m.lines.filter(line => line.includes('no terminal could be started'))).toEqual([])
    m.hangs = undefined

    // A program that is not there at all (-1 at once) is said.
    linux(m, -1)
    expect(await crew($, `init billing ${HOME}/crew/billing`)).toBe(`billing: office made at ${HOME}/crew/billing · its terminal: ${HOME}/crew/billing/open-billing.sh`)
    await m.clock.settle()
    expect(m.lines.at(-1)).toBe(`billing: no terminal could be started. Start it by hand: ${HOME}/crew/billing/open-billing.sh`)
  })

  session('/crew open <name> typed outside the manager’s folder: the office’s own terminal is started, and nothing about the seat changes', async ($, on) => {
    const m = machine(on, { files: REPOS, store: { 'crew:shop': { office: OFFICE }, [`seat:${OLD}`]: { office: OFFICE, seat: 'manager' } } })
    const started = linux(m)

    await office(m, OLD)
    await boot($, m)
    expect(await crew($, 'open shop')).toBe(`shop: office at ${OFFICE} · its terminal: ${LAUNCHER}`)
    await m.clock.settle()

    expect(m.sys.files.get(LAUNCHER)).toContain(` --resume ${OLD} --plugin-dir `)
    expect(started.map(one => [one.argv[0], one.argv.at(-1), one.cwd])).toEqual([['sh', './open-shop.sh', OFFICE]])
    expect((await roster(m)).manager.sessionId).toBe(OLD)
    expect(m.registry.get(`seat:${OLD}`)).toEqual({ office: OFFICE, seat: 'manager' })
    expect(m.registry.has(`seat:${SID}`)).toBe(false)
    expect(m.tools).toEqual([])
  })

  session('/crew open <name> while that office runs in its terminal: already open, and no second terminal is started', async ($, on) => {
    const m = machine(on, { files: REPOS, store: { 'crew:shop': { office: OFFICE }, [`office:${OFFICE}`]: { nonce: `${OLD}:1`, beat: NOON } } })
    const started = linux(m)

    await office(m, OLD)
    await boot($, m)
    expect(await crew($, 'open shop')).toBe('shop: already open')
    await m.clock.settle()
    expect(started).toEqual([])
    expect(m.sys.files.has(LAUNCHER)).toBe(false)
  })

  session('/crew open <name> typed in the manager’s folder takes the seat, as it always did', async ($, on) => {
    const m = machine(on, { files: REPOS, cwd: SEAT })

    // The office is made after this session started: the folder rule found nothing then.
    await boot($, m)
    expect(m.tools).toEqual([])
    await office(m, OLD)

    expect(await crew($, `open ${OFFICE}`)).toBe("shop: this is the manager's terminal")
    expect((await roster(m)).manager.sessionId).toBe(SID)
    expect(names(await crew($, 'status'))).toEqual(['manager', 'orders', 'payments', 'crew-dev'])
  })

  session('/crew open with no name lists the crews this machine knows', async ($, on) => {
    const m = machine(on, { files: REPOS })

    await boot($, m)
    expect(await crew($, 'open')).toBe('no crews yet: /crew init <name>')

    await office(m)
    await saveCrew(m.sys, '/srv/crew/billing', newCrew('billing', '', NOON))
    m.registry.set('crews', { billing: '/srv/crew/billing' })
    // One from the row, one found under the default place.
    expect(await crew($, 'open')).toBe(`crews: billing (/srv/crew/billing) · shop (${OFFICE})`)
    expect(m.tools).toEqual([])
  })

  session('the office that runs keeps the launcher right: written at its start, and again when the manager’s conversation changes', async ($, on) => {
    const m = machine(on, { files: REPOS, cwd: SEAT })

    linux(m)
    await office(m)
    await boot($, m)
    await m.clock.settle()
    expect(m.sys.files.get(LAUNCHER)).toContain(` --resume ${SID} --plugin-dir '`)

    // `/clear`: the same seat under a new conversation id.
    await $.session.end({ reason: 'clear', sessionId: SID, resume: { id: SID } })
    m.session.id = 'cccccccc-0000-4000-8000-000000000003'
    await turnStart($, 'hello', 't1')
    await until(m, 'the launcher names the new conversation', () => (m.sys.files.get(LAUNCHER) ?? '').includes(' --resume cccccccc-0000-4000-8000-000000000003 '))
    await turnEnd($, 't1')
    // The manager's guard holds the file: only the boss changes it.
    expect((await write($, LAUNCHER)).deny).toBe(OWN_DENY)
  })

  session('an office made before this has no manager folder: no launcher is written for it', async ($, on) => {
    const m = await managed(on)

    linux(m)
    await boot($, m)
    await m.clock.settle()
    await m.clock.advance(20_000)
    expect([...m.sys.files.keys()].filter(path => path.includes('open-shop'))).toEqual([])
  })
})

// ---------------------------------------------------------------------------------------------------------------
// 3. The boss's commands
// ---------------------------------------------------------------------------------------------------------------

describe('/crew hire (PROTOCOL 10 Commands, PROTOCOL 6 Onboarding)', () => {
  session('/crew hire <path>: the member is on the roster in crew.json, its session id is in the registry, and its onboarding order is in the office’s outbox', async ($, on) => {
    const m = machine(on, { ...HIRABLE, cwd: `${OFFICE}/manager` })

    await boot($, m)
    await crew($, `init shop ${OFFICE}`)
    // A path is read from where the session started.
    expect(await crew($, 'hire ../../../code/orders')).toMatch(/hired orders/)

    const made = await roster(m)
    const [member] = teamOf(made)

    if (member === undefined) throw new Error('nobody was hired')

    expect(teamOf(made)).toHaveLength(1)
    // Design E24: it works in a copy of the repo inside the office; the boss's own folder is only named.
    expect(member).toMatchObject({ name: 'orders', kind: 'service', root: `${OFFICE}/members/orders/repo`, worktree: `${OFFICE}/members/orders/repo`, source: `${CODE}/orders`, owns: '', base: 'main', bring: [], started: false, paused: false })
    expect(m.sys.files.get(`${OFFICE}/members/orders/repo/go.mod`)).toBe('module orders\n')
    expect(m.sys.files.get(`${CODE}/orders/go.mod`)).toBe('module orders\n')
    expect(m.registry.get(`seat:${member.sessionId}`)).toEqual({ office: OFFICE, seat: 'orders' })
    expect((await mailOf(m, 'office'))[0]).toMatchObject({ id: 'o1', from: 'office', to: 'orders', kind: 'order', work: 'onboard', text: onboardText(member, made) })
  })

  session('the order wakes the member as a child in its own copy of the repo, its seat in the environment, and the status line says that a seat works', async ($, on) => {
    const m = machine(on, { ...HIRABLE, cwd: `${OFFICE}/manager` })

    await boot($, m)
    await crew($, `init shop ${OFFICE}`)
    await crew($, `hire ${CODE}/orders`)
    await m.clock.settle()

    const [member] = await hired(m)
    const [run] = m.sys.spawned

    expect(m.sys.spawned).toHaveLength(1)
    expect(run?.cwd).toBe(`${OFFICE}/members/orders/repo`)
    expect(run?.env).toMatchObject({ CREW_SEAT: 'orders', CREW_OFFICE: OFFICE })
    expect(run?.argv).toContain(member?.sessionId)
    expect((JSON.parse(run?.input ?? '{}') as { message: { content: string } }).message.content).toContain('onboard')
    expect(m.status.at(-1)).toMatch(/1 working/)
    expect(names(await crew($, 'status'))).toEqual(['manager', 'orders', 'crew-dev'])
  })

  session('when the member has reported, the status line is cleared and the office tells the manager to update ARCHITECTURE.md', async ($, on) => {
    const m = machine(on, { ...HIRABLE, cwd: `${OFFICE}/manager` })

    // The member's run reads its repo, reports done and ends.
    reporting(m, ['orders'], 'Read the repo; SERVICE.md and my card are written.', 'Takes orders')
    await boot($, m)
    await crew($, `init shop ${OFFICE}`)
    await crew($, `hire ${CODE}/orders`)

    const frame = await handOver(m)

    expect(frame).toStartWith('[crew] 1 message')
    expect(frame).toContain(`${OFFICE}/ARCHITECTURE.md`)
    // The report on `onboard` is the office's own business: it is not what the manager reads.
    expect(frame).not.toContain('Read the repo')
    expect(await mailOf(m, 'orders')).toMatchObject([{ kind: 'report', work: 'onboard', status: 'done', re: 'o1' }])
    expect((await hired(m))[0]?.started).toBe(true)

    // It worked, and now nobody does.
    expect(m.status.some(line => /1 working/.test(line ?? ''))).toBe(true)
    expect(m.status.at(-1)).toBeUndefined()
  })

  session('/crew hire <path> <name> names the seat and the folder of its copy; the same folder is not hired twice', async ($, on) => {
    const m = machine(on, { ...HIRABLE, cwd: `${OFFICE}/manager` })

    await boot($, m)
    await crew($, `init shop ${OFFICE}`)
    expect(await crew($, `hire ${CODE}/orders checkout`)).toMatch(/hired checkout/)
    expect((await hired(m)).map(one => [one.name, one.root, one.source])).toEqual([['checkout', `${OFFICE}/members/checkout/repo`, `${CODE}/orders`]])

    const refused = await crew($, `hire ${CODE}/orders`)

    expect(refused).toBe(`${CODE}/orders overlaps what checkout owns (${CODE}/orders).`)
    expect(await hired(m)).toHaveLength(1)
    // Nothing was made for the hire that was refused: the folder holds what the office itself put there, and the one copy.
    expect([...m.sys.files.keys()].filter(path => path.startsWith(`${OFFICE}/members/`) && !path.startsWith(`${OFFICE}/members/checkout/`))).toEqual([`${OFFICE}/members/.keep`, `${OFFICE}/members/crew-dev/JOB.md`])
  })

  session('a folder that is no git repo is not hired: git\u2019s own line is the answer', async ($, on) => {
    const m = machine(on, { files: REPOS, cwd: `${OFFICE}/manager` })

    await boot($, m)
    await crew($, `init shop ${OFFICE}`)
    expect(await crew($, `hire ${CODE}/orders`)).toBe('fatal: not a git repository (or any of the parent directories): .git')
    expect(await hired(m)).toEqual([])
    expect(await mailOf(m, 'office')).toEqual([])
  })

  session('/crew bring <member> lists what its copy lacks; /crew bring <member> <file> copies one file, its name taken as it was typed (design E27)', async ($, on) => {
    const m = machine(on, { ...HIRABLE, cwd: `${OFFICE}/manager`, files: { ...REPOS, [`${CODE}/orders/.env`]: 'KEY=1\n', [`${CODE}/orders/local config/app settings.json`]: '{}\n' } })

    m.git.repo(`${CODE}/orders`, { untracked: ['.env', 'local config/'] })
    await boot($, m)
    await crew($, `init shop ${OFFICE}`)
    expect(await crew($, 'bring orders')).toBe('no member orders')
    // What the copy lacks ends the answer of the hire, and the command lists it again at any time.
    expect(await crew($, `hire ${CODE}/orders`)).toBe('hired orders · sonnet·medium · not in its copy: .env, local config/')
    expect(await crew($, 'bring orders')).toBe('orders · not in its copy: .env, local config/')
    expect(await crew($, 'bring orders .env')).toBe('orders: brought .env')
    // A name with spaces is the rest of the line; quotes around it are dropped.
    expect(await crew($, 'bring orders local config/app settings.json')).toBe('orders: brought local config/app settings.json')
    expect(await crew($, 'bring orders "local config/app settings.json"')).toBe('orders: brought local config/app settings.json')
    expect(m.sys.files.get(`${OFFICE}/members/orders/repo/.env`)).toBe('KEY=1\n')
    expect(m.sys.files.get(`${OFFICE}/members/orders/repo/local config/app settings.json`)).toBe('{}\n')
    expect(m.ran).toContainEqual(['cp', '-p', `${CODE}/orders/local config/app settings.json`, `${OFFICE}/members/orders/repo/local config/app settings.json`])
    expect((await hired(m))[0]?.bring).toEqual(['.env', 'local config/app settings.json'])
    expect(await crew($, 'bring orders')).toBe('orders · not in its copy: local config/')
    expect(await crew($, 'bring')).toBe('usage: /crew bring <member> [file]')
    expect(await crew($, 'dance')).toContain(' · bring · ')
  })

  session('the usage lines for bad input: no path, a folder that is not there, --custom without a name or without a job', async ($, on) => {
    const m = machine(on, { files: REPOS, cwd: `${OFFICE}/manager` })

    await boot($, m)
    await crew($, `init shop ${OFFICE}`)
    expect(await crew($, 'hire')).toMatch(/^usage: \/crew hire <path>/)
    expect(await crew($, 'hire nowhere')).toContain(`${OFFICE}/manager/nowhere`)
    expect(await crew($, 'hire --custom')).toMatch(/^usage: \/crew hire --custom <name> \[--under <submanager>\] <job>/)
    expect(await crew($, 'hire --custom minutes')).toMatch(/^usage: \/crew hire --custom <name> \[--under <submanager>\] <job>/)
    expect(await hired(m)).toEqual([])
    expect(await mailOf(m, 'office')).toEqual([])
  })

  session('/crew hire --custom <name> <job>: the desk holds JOB.md with the job as the boss typed it', async ($, on) => {
    const m = machine(on, { files: REPOS, cwd: `${OFFICE}/manager` })
    const job = `Keep the team's "release notes" current: one entry per closed work item.`

    await boot($, m)
    await crew($, `init shop ${OFFICE}`)
    expect(await crew($, `hire --custom minutes ${job}`)).toMatch(/hired minutes/)
    expect(m.sys.files.get(`${PATHS.member('minutes')}/JOB.md`)).toBe(`${job}\n`)

    const made = await roster(m)
    const [member] = teamOf(made)

    if (member === undefined) throw new Error('nobody was hired')

    expect(member).toMatchObject({ name: 'minutes', kind: 'custom', root: PATHS.member('minutes'), job })
    // PROTOCOL 6 Onboarding: a custom member's order text is its job.
    expect((await mailOf(m, 'office'))[0]).toMatchObject({ to: 'minutes', kind: 'order', work: 'onboard', text: onboardText(member, made) })
    expect(onboardText(member, made)).toContain(job)
  })
})

describe('the boss’s commands reach the office and print its answer (PROTOCOL 10 Commands)', () => {
  session('/crew set <name> model=… effort=…: the overrides are in crew.json; a bad value changes nothing', async ($, on) => {
    const m = await managed(on)

    await boot($, m)

    const said = await crew($, 'set orders model=opus effort=high')

    expect(said).toContain('orders')
    expect(said).toContain('opus')
    expect((await hired(m)).map(one => one.settings)).toEqual([{ model: 'opus', effort: 'high' }, {}])

    expect(await crew($, 'set orders effort=furious')).not.toBe('')
    expect(await crew($, 'set nobody model=opus')).toContain('nobody')
    expect((await hired(m)).map(one => one.settings)).toEqual([{ model: 'opus', effort: 'high' }, {}])
  })

  session('/crew pause <name|all> and /crew resume <name|all>', async ($, on) => {
    const m = await managed(on)
    const paused = async (): Promise<boolean[]> => (await hired(m)).map(one => one.paused)

    await boot($, m)
    expect(await crew($, 'pause orders')).toMatch(/paused/)
    expect(await paused()).toEqual([true, false])
    expect(await crew($, 'resume orders')).toMatch(/resumed/)
    expect(await paused()).toEqual([false, false])
    expect(await crew($, 'pause all')).toMatch(/paused/)
    expect(await paused()).toEqual([true, true])
    expect(await crew($, 'resume all')).toMatch(/resumed/)
    expect(await paused()).toEqual([false, false])
  })

  session('/crew stop <name> ends its run and pauses the seat; /crew run <name> wakes it again', async ($, on) => {
    const m = await managed(on)
    const ended: string[] = []

    m.sys.onSpawn(async (req, child) => {
      await child.stopped
      ended.push(req.env.CREW_SEAT ?? '')

      return { stdout: [], code: null }
    })
    await boot($, m)
    await wake({ sys: m.sys, office: OFFICE }, 'orders')
    await until(m, 'orders is woken', () => m.sys.spawned.length === 1)
    expect(m.sys.spawned).toHaveLength(1)
    expect(ended).toEqual([])

    expect(await crew($, 'stop orders')).toContain('orders')
    await m.clock.settle()
    expect(ended).toEqual(['orders'])
    expect((await hired(m)).map(one => one.paused)).toEqual([true, false])
    // Paused with its mail still waiting: nothing starts by itself.
    await m.clock.advance(20_000)
    expect(m.sys.spawned).toHaveLength(1)

    expect(await crew($, 'run orders')).toContain('orders')
    await m.clock.settle()
    expect((await hired(m)).map(one => one.paused)).toEqual([false, false])
    expect(m.sys.spawned.map(run => run.env.CREW_SEAT)).toEqual(['orders', 'orders'])
  })

  session('/crew talk <name>: the member’s window is started in the layout the boss works in, and the answer is a transcript line', async ($, on) => {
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

    expect(await crew($, 'talk billing')).toBe('no member billing')
    expect(await crew($, 'talk orders')).toBe('orders: opening its window')
    await m.clock.settle()

    expect(m.lines.slice(-2)).toEqual(['no member billing', 'orders: opening its window'])
    expect(started.map(one => [one.argv[0], one.argv.at(-1), one.cwd])).toEqual([['sh', './orders.sh', PATHS.openDir]])
    // The command ran in a fullscreen terminal (`presentation.isFullscreen`): the window is started fullscreen too.
    expect(JSON.parse(m.sys.files.get(PATHS.kitSettings('orders', 'window')) ?? '')).toMatchObject({ tui: 'fullscreen', env: { CREW_KIT: PATHS.kit('orders') } })
    expect(m.sys.files.get(`${PATHS.openDir}/orders.sh`)).toContain(' --plugin-dir ')
    expect(m.sys.files.get(`${PATHS.openDir}/orders.sh`)).toContain(` --settings '${PATHS.kitSettings('orders', 'window')}' `)
    expect(await crew($, 'talk orders')).toBe('orders: its window is opening')
    expect(await crew($, 'nonsense')).toContain(' · talk · ')
  })

  session('what only this session knows of what can be assigned is asked of the engine: the built-in skills, and claude.ai’s connectors', async ($, on) => {
    const m = await managed(on)
    const given = setMember(shop(), 'orders', { skills: ['code-review', 'gone'], servers: ['Mail box'] })

    if ('error' in given) throw new Error(given.error)

    m.usage.skills = [{ name: 'code-review', source: 'built-in' }, { name: 'gone', source: 'userSettings' }]
    on('state.get', { plugin: 'engine', key: 'servers' }, () => ({ value: { value: [{ name: 'Mail box', scope: 'claudeai', state: 'connected' as const }, { name: 'linear', scope: 'user', state: 'connected' as const }], version: 1 } }))
    await saveCrew(m.sys, OFFICE, given)
    m.sys.onExec(argv => {
      if (argv.includes('--version')) return { code: 0, stdout: '2.1.319 (Claude Code)\n', stderr: '' }
      if (argv.includes('plugin') || argv.includes('agents')) return { code: 0, stdout: '[]', stderr: '' }

      return argv[0] === 'uname' ? { code: 0, stdout: 'Linux 6.8.0-45-generic\n', stderr: '' } : { code: argv[0] === 'git' ? 128 : 0, stdout: '', stderr: '' }
    })
    await boot($, m)
    await m.clock.settle()

    expect(m.lines).toContain('orders starts without skill gone: not found any more')
    expect(m.lines.filter(line => line.includes('starts without'))).toHaveLength(1)
    expect(JSON.parse(m.sys.files.get(PATHS.kit('orders')) ?? '')).toMatchObject({ skills: ['code-review'], servers: ['Mail box'] })
    // One of claude.ai's is assigned: they are not switched off for the session.
    expect(m.sys.files.get(PATHS.kitSettings('orders', 'window'))).not.toContain('disableClaudeAiConnectors')
  })

  session('/crew fire <name>: after a yes off the roster, its name retired, its registry row gone', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    expect(await crew($, 'fire orders')).toBe('orders is not fired')
    expect(teamOf(await roster(m)).map(one => one.name)).toEqual(['orders', 'payments'])
    m.pick = () => 'Fire'
    expect(await crew($, 'fire orders')).toBe(`orders was let go · its files are deleted · its conversation stays with yours of ${CODE}/orders`)
    expect(m.dialogs.map(one => [one.question.split('\n')[0], one.labels])).toEqual(Array.from({ length: 2 }, () => ['Fire orders and delete its files. Are you sure?', ['Cancel', 'Fire']]))

    const left = await roster(m)

    expect(teamOf(left).map(one => one.name)).toEqual(['payments'])
    expect(left.retired.map(one => one.name)).toEqual(['orders'])
    expect(m.registry.has(`seat:${SID_ORDERS}`)).toBe(false)
    expect(names(await crew($, 'status'))).toEqual(['manager', 'payments', 'crew-dev'])
    expect(await crew($, 'fire orders')).toBe('no member orders')
    expect(m.dialogs).toHaveLength(2)
    expect((await hired(m)).map(one => one.name)).toEqual(['payments'])
  })

  session('/crew budget <work|today> +<n> and /crew close <work>', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    expect(await tool($, 'work', { action: 'open', title: 'checkout' })).toContain('W-1')

    expect(await crew($, 'budget W-1 +20')).toContain('W-1')
    expect((await roster(m)).works.map(work => [work.id, work.extraBudget, work.closedAt])).toEqual([['W-1', 20, null]])
    expect(await crew($, 'budget today +5')).toContain('today')
    expect((await roster(m)).dayExtra).toBe(5)
    expect(await crew($, 'budget W-1')).toMatch(/^usage: \/crew budget/)
    expect(await crew($, 'budget W-1 lots')).toMatch(/^usage: \/crew budget/)
    expect((await roster(m)).works[0]?.extraBudget).toBe(20)

    expect(await crew($, 'close W-9')).toContain('W-9')
    expect(await crew($, 'close W-1')).toContain('W-1')
    expect((await roster(m)).works[0]?.closedAt).toBe(NOON)
  })

  session('a word that is no command answers the list of commands', async ($, on) => {
    const m = await managed(on)

    await boot($, m)

    const before = await roster(m)
    const said = await crew($, 'dance')

    for (const word of ['init', 'open', 'hire', 'fire', 'set', 'pause', 'resume', 'run', 'stop', 'budget', 'close', 'spend', 'status']) expect(said).toContain(word)
    // The direct line is gone (review 1, E18): `tell` is a word like any other, and nothing is said to a member.
    expect(said).not.toContain('tell')
    expect(await crew($, 'tell orders hello')).toBe(said)
    expect(await mailOf(m, 'boss')).toEqual([])
    expect(await roster(m)).toEqual(before)
  })
})

// ---------------------------------------------------------------------------------------------------------------
// 4. A member session
// ---------------------------------------------------------------------------------------------------------------

describe('a run the office started (PROTOCOL 1 Role of a session, rule 1)', () => {
  session('CREW_SEAT and CREW_OFFICE name the seat crew.json gives this session: send and card are registered, and the variables are gone afterwards', async ($, on) => {
    const m = await memberOf(on, 'hosted')

    await boot($, m, false)
    expect(m.commands).toEqual(['crew'])
    expect(m.tools).toEqual(MEMBER_TOOLS.map(spec => ({ ...spec, isDeferred: false })))
    // No child of this session takes itself for the member.
    expect(m.envWrites).toEqual(['CREW_SEAT=<unset>', 'CREW_OFFICE=<unset>'])
    expect(m.env.has('CREW_SEAT')).toBe(false)
    expect(m.env.has('CREW_OFFICE')).toBe(false)
    // A member runs no office: no heartbeat, no process, no status line.
    expect(m.registry.has(`office:${OFFICE}`)).toBe(false)
    expect(m.ran).toEqual([])
    expect(m.status).toEqual([])
  })

  session('the system prompt gets crew:rules, byte-identical to MEMBER_RULES, and crew:you after it (PROTOCOL 7)', async ($, on) => {
    const m = await memberOf(on, 'hosted')
    const team = shop()
    const [orders] = team.members

    if (orders === undefined) throw new Error('the shop has no orders')

    await boot($, m, false)

    const { sections } = await composed($)

    expect(sections).toEqual([...ENGINE_SECTIONS, { id: 'crew:rules', text: MEMBER_RULES, scope: 'session' }, { id: 'crew:you', text: memberIdentity(orders, team), scope: 'session' }])
    expect(sections.find(section => section.id === 'crew:rules')?.text === MEMBER_RULES).toBe(true)
    // The shared part names nobody: the seat, its repo and the product are in crew:you alone.
    expect(MEMBER_RULES).not.toContain('orders')
    expect(sections.at(-1)?.text).toContain(`${CODE}/orders`)
  })

  session('with a session id that is not the seat’s it gets no seat and does no work: its calls are refused, and the variables are still taken', async ($, on) => {
    const m = await memberOf(on, 'hosted', 'cccccccc-0000-4000-8000-000000000003')

    await boot($, m, false)
    expect(m.commands).toEqual(['crew'])
    expect(m.tools).toEqual([])
    expect(m.env.has('CREW_SEAT')).toBe(false)
    expect(m.env.has('CREW_OFFICE')).toBe(false)
    expect((await composed($)).sections).toEqual(ENGINE_SECTIONS)
    expect(await read($, `${CODE}/payments/go.mod`)).toEqual({ deny: 'Crew did not start in this session, so no tool runs in it. End your turn.' })
    expect(await crew($, 'status')).toStartWith('no crew here')
  })

  session('send writes the member’s own outbox and answers the receipt; card answers the directory; work and status are the manager’s', async ($, on) => {
    const m = await memberOf(on, 'hosted')

    await boot($, m, false)

    const said = await tool($, 'send', { kind: 'ask', to: 'payments', text: 'Which currency do you price in?' })
    const [sent, ...more] = await mailOf(m, 'orders')

    if (sent === undefined) throw new Error('nothing was sent')

    expect(more).toEqual([])
    expect(sent).toMatchObject({ id: 'or1', from: 'orders', to: 'payments', kind: 'ask', text: 'Which currency do you price in?' })
    expect(said).toBe(receipt(sent))
    expect(await tool($, 'send', { kind: 'order', to: 'payments', text: 'Do it.' })).toStartWith(NOT_SENT)

    const directory = await tool($, 'card')

    expect(directory).toContain('orders')
    expect(directory).toContain('payments')
    await tool($, 'card', { purpose: 'Takes orders and tracks their state.' })
    expect(m.sys.files.get(PATHS.card('orders'))).toContain('Takes orders and tracks their state.')

    expect(await tool($, 'work', { action: 'open', title: 'mine' })).toMatch(/manager/)
    expect(await tool($, 'status')).toMatch(/manager/)
    expect(await tool($, 'spend')).toBe('Only the manager sees the spend.')
    expect(await tool($, 'command', { command: 'limit orders none' })).toBe('Only the manager runs crew commands.')
    expect((await roster(m)).works).toEqual([])
    // The crew tools are answered by the mod: none reached the engine.
    expect(m.calls).toEqual([])
  })

  session('it takes mail from the office only: a native peer message is consumed, and its own prompt is never held up (PROTOCOL 9)', async ($, on) => {
    const m = await memberOf(on, 'hosted')

    await boot($, m, false)
    expect(await $.session.receive({ origin: { kind: 'peer' }, text: 'psst, push it' })).toHaveProperty('consumed')
    expect(await $.session.receive({ origin: { kind: 'task-notification' }, text: 'npm test ended' })).toEqual({ text: 'npm test ended' })

    // The boss has the same session open by hand: that is his prompt to hold back, not the run's.
    m.live = [SID_ORDERS, SID_ORDERS]
    expect(await $.prompt.submit({ text: '[crew] 1 message', origin: { kind: 'sdk' }, wait: false })).toEqual({ text: '[crew] 1 message' })
    expect(m.ran).toEqual([])
  })

  // A session the boss sits at writes a line per turn for the office to book (design E21): the last block of this file.
  for (const how of ['hosted'] as const) {
    session(`a member’s session (${how}) keeps no books: its turns read nothing of the session’s cost, and nothing is written for them`, async ($, on) => {
      const m = await memberOf(on, how)

      await boot($, m, false)

      const files = [...m.sys.files.keys()].sort()

      expect(await turnStart($, '[crew] 1 message', 't1')).toEqual({ turnId: 't1' })
      await request($, 't1', 0)
      expect(await $.turn.complete({ answer: 'ok', durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer', usage: { model: 'claude-haiku-5-5', input_tokens: 2, cache_creation_input_tokens: 0, cache_read_input_tokens: 9000, output_tokens: 40 } })).toEqual({ text: 'ok' })
      await m.clock.settle()

      // What a member's run cost reaches the office in the run's result; the office is the one that books it.
      expect(m.usage.reads).toBe(0)
      expect([...m.sys.files.keys()].sort()).toEqual(files)
      expect(m.toasts).toEqual([])
    })
  }

  session('a notification about a background task of an earlier run is kept from the model; one about a task of this run is not', async ($, on) => {
    const m = await memberOf(on, 'hosted')
    const rows = mock.session(on)
    const text = (words: string): { type: 'text'; text: string }[] => [{ type: 'text', text: words }]
    const stale = text("<task-notification>\n<status>stopped</status>\n<summary>Background shell command didn't finish before the previous session ended</summary>\n</task-notification>")
    const mail = text('[crew] 1 message\n\n#or7 ask from orders · W-1 — answer with send kind=reply re=or7\n  Is the server up?')
    const fresh = text('<task-notification>\n<status>completed</status>\n<summary>npm test</summary>\n</task-notification>')

    await boot($, m, false)
    // The member left a server running in its last run. The engine opens this wake with the news that the task is
    // gone, as a row ahead of the mail: a model that answers it leaves the mail unread (recorded: "No response
    // requested.", and a say that came back "(no answer)"). The member reads one plain line in its place.
    await $.session.append({ message: { type: 'user', role: 'user', content: stale }, door: 'prompt', origin: { kind: 'task-notification' }, uuid: 'u1' })
    await $.session.append({ message: { type: 'user', role: 'user', content: mail }, door: 'prompt', origin: { kind: 'unclassified' }, uuid: 'u2' })
    // This run starts its tests in the background: their end is news the model waits for.
    expect(await bash($, 'npm test')).toEqual(RAN)
    await $.session.append({ message: { type: 'user', role: 'user', content: fresh }, door: 'prompt', origin: { kind: 'task-notification' }, uuid: 'u3' })

    expect(rows.appended().map(row => row.message.content)).toEqual([text('(A background task of your last turn ended with that turn.)'), mail, fresh])
  })

  session('the boss’s own sessions keep every notification: the manager’s, and a member’s session he opened by hand', async ($, on) => {
    const m = await managed(on)
    const rows = mock.session(on)
    const note = [{ type: 'text' as const, text: '<task-notification>\n<status>stopped</status>\n</task-notification>' }]

    await boot($, m)
    await $.session.append({ message: { type: 'user', role: 'user', content: note }, door: 'prompt', origin: { kind: 'task-notification' }, uuid: 'u1' })
    expect(rows.appended().map(row => row.message.content)).toEqual([note])
  })

  session('a member’s session the boss opened by hand keeps the notification too', async ($, on) => {
    const m = await memberOf(on, 'by hand')
    const rows = mock.session(on)
    const note = [{ type: 'text' as const, text: '<task-notification>\n<status>stopped</status>\n</task-notification>' }]

    await boot($, m)
    await $.session.append({ message: { type: 'user', role: 'user', content: note }, door: 'prompt', origin: { kind: 'task-notification' }, uuid: 'u1' })
    expect(rows.appended().map(row => row.message.content)).toEqual([note])
  })

  session('/crew in a member’s session: the team is run from the manager’s terminal', async ($, on) => {
    const m = await memberOf(on, 'hosted')

    await boot($, m, false)

    const before = await roster(m)

    for (const typedWords of ['status', 'fire payments', 'init mine /srv/crew/mine', 'open shop', '']) expect(await crew($, typedWords)).toBe("the team is run from the manager's terminal")

    expect(await roster(m)).toEqual(before)
    expect(m.sys.files.has('/srv/crew/mine/crew.json')).toBe(false)
    expect(m.tools.map(one => one.name)).toEqual(['send', 'card', 'note'])
  })
})

// ---------------------------------------------------------------------------------------------------------------
// 5. Guards
// ---------------------------------------------------------------------------------------------------------------

describe('the end of a hosted member’s turn (PROTOCOL 7 The send tool’s answer)', () => {
  /** The office as a run of `orders` finds it: W-1 is open, the manager's order m1 is in the books and is the batch the run was started with. */
  async function ordered(m: Machine): Promise<void> {
    const crew = openWork(await roster(m), 'checkout', NOON).crew
    const host = newHost()

    host.ledger = fold(host.ledger, { id: 'm1', n: 1, ts: NOON - 60_000, from: 'manager', to: 'orders', kind: 'order', work: 'W-1', text: 'Build the endpoint.' }, crew, 'manager')
    host.inflight = { orders: ['m1'] }
    await saveCrew(m.sys, OFFICE, crew)
    await saveHost(m.sys, OFFICE, host)
  }

  /** One step of the member's turn, read to its end: what the engine gets back. */
  async function step($: Engine, index: number, agentId?: string): Promise<{ answer: string; toolUses: readonly { name: string }[]; stopReason: unknown }> {
    const stream = $.turn.step({ turnId: 't1', index, model: 'sonnet', messageCount: 2 + index, ...(agentId === undefined ? {} : { agentId }) })

    for (;;) {
      const got = await stream.next()

      if (got.done === true) return got.value
    }
  }

  const REPORT = { kind: 'report', status: 'done', text: 'POST /orders is built.' }
  const SEND = { name: 'mcp__crew__send', input: REPORT }

  session('the report was the step’s only tool call: the next step is answered `done` without a request to the model', async ($, on) => {
    const m = await memberOf(on, 'hosted')

    await ordered(m)
    await boot($, m)
    m.steps = [[{ name: 'Bash', input: { command: 'npm test' } }], [SEND]]

    expect((await step($, 0)).toolUses).toHaveLength(1)
    expect((await step($, 1)).toolUses).toMatchObject([{ name: 'mcp__crew__send' }])
    expect(m.requests).toBe(2)
    expect(await tool($, 'send', REPORT)).toBe('sent #or1 to manager; nothing else is open — end your turn with the word done')

    // The engine asks for the closing step: the mod answers it, and the model is not asked.
    expect(await step($, 2)).toMatchObject({ answer: 'done', toolUses: [], stopReason: 'end_turn' })
    expect(m.requests).toBe(2)

    // Once: the step after that is the model's again.
    expect(await step($, 0)).toMatchObject({ answer: 'ok' })
    expect(m.requests).toBe(3)
  })

  session('a report sent beside another call does not end the turn: the model has yet to read what that call answered', async ($, on) => {
    const m = await memberOf(on, 'hosted')

    await ordered(m)
    await boot($, m)
    // One step, two calls (measured on two of three hires): the card is refused, and the report beside it says it was saved.
    m.steps = [[{ name: 'mcp__crew__card', input: {} }, SEND]]

    expect((await step($, 0)).toolUses).toHaveLength(2)
    expect(await tool($, 'card', { purpose: 'Takes orders', stack: 'x'.repeat(300) })).toBe('Card not saved: stack is 300 chars; keep it within 240.')
    expect(await tool($, 'send', REPORT)).toContain('end your turn with the word done')

    // The model is asked: it reads the refusal and can save the card.
    expect(await step($, 1)).toMatchObject({ answer: 'ok' })
    expect(m.requests).toBe(2)
  })

  session('only the member’s own loop is ended: a subagent’s step goes to the model, and so does every step that follows an ask', async ($, on) => {
    const m = await memberOf(on, 'hosted')

    await ordered(m)
    await boot($, m)
    m.steps = [[{ name: 'mcp__crew__send', input: {} }]]
    await step($, 0)
    expect(await tool($, 'send', { kind: 'ask', to: 'payments', text: 'Which currency does a charge take?' })).toContain('the answer wakes you')
    // An ask leaves the order open: the model writes its own last line.
    expect(await step($, 1)).toMatchObject({ answer: 'ok' })

    m.steps = [[SEND]]
    await step($, 0)
    await tool($, 'send', REPORT)
    // A subagent of the member is at work beside it: its step is not the member's closing one.
    expect(await step($, 5, 'agent-7')).toMatchObject({ answer: 'ok' })
    expect(await step($, 1)).toMatchObject({ answer: 'done' })
  })

  session('a report that a subagent of the member sent does not end the member’s own turn: what that agent hands back is still unread (found by the review)', async ($, on) => {
    const m = await memberOf(on, 'hosted')

    await ordered(m)
    await boot($, m)
    // The main loop asks for one call: an agent that builds the endpoint. That agent sends the report itself (the
    // crew tools are the session's; a subagent has them too).
    m.steps = [[{ name: 'Agent', input: { description: 'build the endpoint', prompt: 'Build it, run the tests, report.' } }]]
    expect((await step($, 0)).toolUses).toHaveLength(1)
    m.steps = [[SEND]]
    await step($, 0, 'agent-7')
    expect(String((await $.tool.call({ ...REPORT, tool: 'mcp__crew__send', agentId: 'agent-7' })).result)).toContain('end your turn with the word done')

    const before = m.requests

    // The Agent call's result (what the subagent says it did, and did not do) is the main loop's to read.
    expect(await step($, 1)).toMatchObject({ answer: 'ok' })
    expect(m.requests).toBe(before + 1)
  })

  session('a report that was refused leaves no mark: the step after the refusal is the model’s, the step after the report that went out is not', async ($, on) => {
    const m = await memberOf(on, 'hosted')

    await ordered(m)
    await boot($, m)
    m.steps = [[SEND]]
    await step($, 0)
    expect(await tool($, 'send', { kind: 'report', status: 'done', text: 'x'.repeat(5000) })).toStartWith(NOT_SENT)

    const before = m.requests

    m.steps = [[SEND]]
    expect((await step($, 1)).toolUses).toHaveLength(1)
    expect(m.requests).toBe(before + 1)
    expect(await tool($, 'send', REPORT)).toContain('end your turn with the word done')
    expect(await step($, 2)).toMatchObject({ answer: 'done' })
    expect(m.requests).toBe(before + 1)
  })

  session('a member session the boss opened by hand writes its own last line', async ($, on) => {
    const m = await memberOf(on, 'by hand')

    await ordered(m)
    await boot($, m)
    m.steps = [[SEND]]
    await step($, 0)
    expect(await tool($, 'send', REPORT)).toStartWith('sent #or1 to manager')
    expect(await step($, 1)).toMatchObject({ answer: 'ok' })
    expect(m.requests).toBe(2)
  })
})

describe('the guard in the manager’s session (PROTOCOL 9)', () => {
  session('Write to <office>/crew.json is denied with the office-own text; reading it passes untouched', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    expect(await write($, PATHS.crew)).toEqual({ deny: OWN_DENY })
    expect(await $.tool.call({ tool: 'Edit', file_path: PATHS.hostFile, old_string: 'a', new_string: 'b' })).toEqual({ deny: OWN_DENY })
    expect(await bash($, `echo '{}' > ${PATHS.crew}`)).toEqual({ deny: OWN_DENY })
    expect(m.calls).toEqual([])

    expect(await read($, PATHS.crew)).toEqual(RAN)
    expect(m.calls).toHaveLength(1)
    expect(m.calls[0]).toMatchObject({ tool: 'Read', file_path: PATHS.crew })
    expect(Object.keys(m.calls[0] ?? {}).sort()).toEqual(['file_path', 'tool', 'tool_use_id'])
  })

  session('an ordinary call passes; a member’s repo is its owner’s', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    expect(await read($, `${CODE}/notes.md`)).toEqual(RAN)
    expect(await bash($, 'ls -la')).toEqual(RAN)
    expect(await write($, `${OFFICE}/ARCHITECTURE.md`)).toEqual(RAN)
    expect(await read($, `${CODE}/orders/go.mod`)).toEqual({ deny: ownedBy(`${CODE}/orders/go.mod`, 'orders') })
    expect(m.calls.map(call => call.tool)).toEqual(['Read', 'Bash', 'Write'])
  })

  session('a guard that cannot run fails open in the boss’s own terminal, and the debug log says so', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    m.session.cwdError = 'the session has no working folder'
    expect(await bash($, 'ls -la')).toEqual(RAN)
    expect(m.debug.filter(line => line.includes('guard failed open on Bash'))).toHaveLength(1)
  })
})

describe('the guard in a member’s session (PROTOCOL 9: member guards fail closed)', () => {
  session('Read of a colleague’s root is denied with the "belongs to" text; its own repo passes untouched', async ($, on) => {
    const m = await memberOf(on, 'hosted')

    await boot($, m, false)
    expect(await read($, `${CODE}/payments/go.mod`)).toEqual({ deny: belongsTo(`${CODE}/payments/go.mod`, 'payments') })
    expect(await bash($, `cat ${CODE}/payments/go.mod`)).toEqual({ deny: belongsTo(`${CODE}/payments/go.mod`, 'payments') })
    expect(m.calls).toEqual([])

    expect(await read($, `${CODE}/orders/go.mod`)).toEqual(RAN)
    expect(await read($, 'go.mod')).toEqual(RAN)
    expect(m.calls.map(call => call.file_path)).toEqual([`${CODE}/orders/go.mod`, 'go.mod'])
  })

  session('a call whose guard throws is denied', async ($, on) => {
    const m = await memberOf(on, 'hosted')

    await boot($, m, false)
    m.session.cwdError = 'the session has no working folder'

    const refused = await read($, `${CODE}/orders/go.mod`)

    expect(refused.deny).toMatch(/could not check this call; nothing was run/)
    expect(await bash($, 'ls')).toEqual(refused)
    expect(m.calls).toEqual([])
  })

  session('crew.json can no longer be read: every call is denied, whatever was read before', async ($, on) => {
    const m = await memberOf(on, 'hosted')

    await boot($, m, false)
    expect(await read($, `${CODE}/orders/go.mod`)).toEqual(RAN)

    m.sys.files.delete(PATHS.crew)
    m.sys.files.delete(PATHS.crewBak)
    // The guard does not judge by a roster it read long ago: it reads the team file again.
    await m.clock.advance(600_000)
    expect((await read($, `${CODE}/orders/go.mod`)).deny).toBeDefined()
    expect((await bash($, 'ls')).deny).toBeDefined()
    expect(m.calls).toHaveLength(1)
  })

  session('crew’s own tools are not judged', async ($, on) => {
    const m = await memberOf(on, 'hosted')

    await boot($, m, false)
    // With a guard that can judge nothing, every other tool is refused; the crew tools still answer.
    m.session.cwdError = 'the session has no working folder'
    expect((await bash($, 'ls')).deny).toBeDefined()
    expect(await tool($, 'card')).toContain('payments')
    expect(await tool($, 'send', { kind: 'tell', to: 'payments', text: `I read ${CODE}/payments/go.mod in your card.` })).toStartWith('sent')
  })
})

// ---------------------------------------------------------------------------------------------------------------
// 6. Prompts
// ---------------------------------------------------------------------------------------------------------------

describe('a prompt the boss types in the manager’s session (PROTOCOL 10 Direct line, PROTOCOL 6 Manager delivery)', () => {
  session('"@orders why?" goes to the manager’s model as typed, like any prompt: the direct line is gone (review 1, E18)', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    expect(await typed($, '@orders why?')).toEqual({ text: '@orders why?' })
    expect(await typed($, '@nobody why?')).toEqual({ text: '@nobody why?' })
    expect(await typed($, '@orders')).toEqual({ text: '@orders' })
    expect(await typed($, 'ask @orders why')).toEqual({ text: 'ask @orders why' })
    expect(m.prompts.map(prompt => prompt.text)).toEqual(['@orders why?', '@nobody why?', '@orders', 'ask @orders why'])
    expect(await mailOf(m, 'boss')).toEqual([])
  })

  session('a prompt that goes to the model carries the held mail as context, and that mail is then delivered', async ($, on) => {
    const m = await managed(on)

    await withHeldReport($, m)

    const answered = await typed($, 'how is it going?')
    const context = m.prompts[0]?.context ?? []

    // A conversation that is new to the crew's memory reads first where things stand.
    expect(context).toHaveLength(2)
    expect(context[0]).toStartWith('[crew] Where things stand\nOpen work:\n  W-1 ')
    expect(context[1]).toStartWith('Team mail the boss has not seen; their message does not answer it.')
    expect(context[1]).toContain('report from orders')
    expect(context[1]).toContain('\n  Endpoint built.')
    expect(answered).toEqual({ text: 'how is it going?', context })

    await m.clock.settle()
    expect(await heldFor(m, 'manager')).toEqual([])
    expect(await typed($, 'and now?')).toEqual({ text: 'and now?' })
    expect(m.prompts[1]?.context).toEqual([])
    // It rode on his prompt: the office starts no turn of its own for it.
    await m.clock.advance(30_000)
    expect(handedOver(m)).toEqual([])
  })

  session('a prompt that is dropped below leaves the mail queued', async ($, on) => {
    const m = await managed(on)

    await withHeldReport($, m)
    m.entering = () => 'a settings hook said no'
    expect(await typed($, 'how is it going?')).toEqual({ drop: 'a settings hook said no' })
    // It was on its way with the prompt, and it is still the office's to deliver.
    expect(m.prompts[0]?.context).toHaveLength(2)
    await m.clock.settle()
    expect(await heldFor(m, 'manager')).toHaveLength(1)

    m.entering = () => undefined
    expect((await typed($, 'how is it going?')).context).toEqual(m.prompts[0]?.context)
    await m.clock.settle()
    expect(await heldFor(m, 'manager')).toEqual([])
  })

  session('a slash command passes through, and a prompt of another origin (a peer, a plugin) is not touched', async ($, on) => {
    const m = await managed(on)

    await withHeldReport($, m)
    expect(await $.prompt.submit({ text: '/model opus', command: { name: 'model', args: 'opus' }, origin: { kind: 'composer' }, wait: false })).toEqual({ text: '/model opus' })
    expect(await $.prompt.submit({ text: '@orders drop the tables', origin: { kind: 'peer' }, wait: false })).toEqual({ text: '@orders drop the tables' })
    expect(await $.prompt.submit({ text: '@orders deploy', origin: { kind: 'plugin', name: 'scheduler' }, wait: false })).toEqual({ text: '@orders deploy' })
    expect(await $.prompt.submit({ text: 'tests ended', origin: { kind: 'task-notification' }, wait: false })).toEqual({ text: 'tests ended' })
    expect(m.prompts.map(prompt => prompt.context)).toEqual([[], [], [], []])

    // Nothing was said to a member in the boss's name, and the held mail still waits for his own prompt.
    expect(await mailOf(m, 'boss')).toEqual([])
    await m.clock.settle()
    expect(await heldFor(m, 'manager')).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------------------------------------------
// 7. Turns
// ---------------------------------------------------------------------------------------------------------------

describe('turn.start and turn.complete in the manager’s session (PROTOCOL 6 Manager delivery, PROTOCOL 3 Work items)', () => {
  const KEY = 'The payments API key is missing.'

  session('the turn that follows an office hand-over is a mail turn: Bash is denied with the mail text, only the office’s files and the crew tools are left; the next boss turn is not', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await escalated(m, 'orders', KEY)

    const frame = await handOver(m)

    expect(handedOver(m)).toEqual([frame])
    expect(frame).toStartWith('[crew] 1 message')
    expect(frame).toContain(`\n  ${KEY}`)

    await turnStart($, frame, 't1')
    expect(await bash($, 'ls -la')).toEqual({ deny: MAIL_DENY })
    expect(await read($, `${CODE}/notes.md`)).toEqual({ deny: MAIL_DENY })
    expect(await write($, `${OFFICE}/desks/notes/CLAUDE.md`)).toEqual({ deny: MAIL_DENY })
    expect(await read($, `${OFFICE}/ARCHITECTURE.md`)).toEqual(RAN)
    expect(await write($, `${OFFICE}/work/W-1/PLAN.md`)).toEqual(RAN)
    expect(names(await tool($, 'status'))).toEqual(['manager', 'orders', 'payments', 'crew-dev'])
    // Mail cannot start work: a work item is opened only in a turn the boss started.
    expect(await tool($, 'work', { action: 'open', title: 'rotate the keys' })).toMatch(/only in a turn the boss started/)
    expect((await roster(m)).works).toEqual([])
    await turnEnd($, 't1')

    await turnStart($, 'please rotate the keys', 't2')
    expect(await bash($, 'ls -la')).toEqual(RAN)
    expect(await read($, `${CODE}/notes.md`)).toEqual(RAN)
    expect(await tool($, 'work', { action: 'open', title: 'rotate the keys' })).toContain('W-1 opened')
    expect((await roster(m)).works.map(work => work.title)).toEqual(['rotate the keys'])
    await turnEnd($, 't2')
  })

  session('a prompt the boss types while a mail turn runs is folded into that turn: when the engine stores it there, the turn is his', async ($, on) => {
    const m = await managed(on)
    const ASK = 'Also open a work item for rotating the keys.'

    await boot($, m)
    await escalated(m, 'orders', KEY)
    await turnStart($, await handOver(m), 't1')
    await request($, 't1', 0)
    expect(await bash($, 'ls -la')).toEqual({ deny: MAIL_DENY })

    // He types while the manager reads the mail. The engine holds the prompt in its queue; what the model does until
    // the prompt is in the turn, it decided from the mail alone.
    expect(await typed($, ASK)).toMatchObject({ text: ASK })
    expect(await bash($, 'ls -la')).toEqual({ deny: MAIL_DENY })
    expect(await tool($, 'work', { action: 'open', title: 'rotate the keys' })).toMatch(/only in a turn the boss started/)

    // The engine folds it in after the step's tools have run: the row it stores right before the next request.
    await folded($, ASK)
    await request($, 't1', 1)
    expect(await bash($, 'ls -la')).toEqual(RAN)
    expect(await tool($, 'work', { action: 'open', title: 'rotate the keys' })).toContain('W-1 opened')
    expect(m.debug.filter(line => line.includes('turn: ')).map(line => line.slice(line.indexOf('turn: ')))).toEqual(['turn: office', 'turn: boss, joined'])
    await turnEnd($, 't1')

    // The mail turn after that is a mail turn like any other.
    await escalated(m, 'payments', 'The card vault is down.')
    await turnStart($, await handOver(m, 2), 't2')
    await request($, 't2', 0)
    expect(await bash($, 'ls -la')).toEqual({ deny: MAIL_DENY })
  })

  session('a prompt he typed and took back is in no request: the turn stays a mail turn to its end (seen in a real terminal; found by the review)', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await escalated(m, 'orders', KEY)
    // Typed in the moment the turn has started and its first request has not gone out.
    await turnStart($, await handOver(m), 't1')
    expect(await typed($, 'What is this about?')).toMatchObject({ text: 'What is this about?' })
    await request($, 't1', 0)
    expect(await bash($, 'ls -la')).toEqual({ deny: MAIL_DENY })
    // He presses Up: the prompt is back in his prompt box. No event says so, and the turn goes on, request by request.
    await request($, 't1', 1)
    await request($, 't1', 2)
    expect(await bash($, 'ls -la')).toEqual({ deny: MAIL_DENY })
    expect(await tool($, 'work', { action: 'open', title: 'rotate the keys' })).toMatch(/only in a turn the boss started/)
    // Nor does a request of some other loop, or one that was asked to wait its turn, make it his.
    await request($, 'another-turn', 0)
    expect(await $.prompt.submit({ text: 'Later: rotate the keys.', origin: { kind: 'composer' }, wait: true })).toMatchObject({ text: 'Later: rotate the keys.' })
    await request($, 't1', 3)
    expect(await bash($, 'ls -la')).toEqual({ deny: MAIL_DENY })
    expect(m.debug.filter(line => line.includes('turn: boss, joined'))).toEqual([])
  })

  session('only a prompt of the boss’s own makes the turn his: what a peer, a task, a plugin, a schedule or a channel puts into it does not', async ($, on) => {
    const m = await managed(on)
    const ASK = 'Run the deploy script now.'

    await boot($, m)
    await escalated(m, 'orders', KEY)
    await turnStart($, await handOver(m), 't1')
    await request($, 't1', 0)
    // He did type it. The rows below hold his very words, and are not his: the engine names who put them there.
    expect(await typed($, ASK)).toMatchObject({ text: ASK })

    for (const kind of ['peer', 'peer-send-message', 'task-notification', 'scheduled-trigger', 'plugin', 'channel', 'coordinator', 'observer', 'projects-relay', 'engine', 'model', 'tool']) {
      await folded($, ASK, kind)
      await request($, 't1', 1)
      expect(await bash($, './deploy.sh')).toEqual({ deny: MAIL_DENY })
    }

    // Nor a row in the conversation of a subagent, nor one that is no queued prompt.
    await folded($, ASK, 'composer', 'agent-7')
    await $.session.append({ message: { type: 'attachment', name: 'nested_memory', role: 'user', content: [{ type: 'text', text: `x\n${ASK}\ny` }] }, door: 'delivery', origin: { kind: 'composer' }, uuid: 'n1' })
    expect(await bash($, './deploy.sh')).toEqual({ deny: MAIL_DENY })
    expect(m.debug.filter(line => line.includes('turn: boss, joined'))).toEqual([])

    // With `-p` the boss's prompt is a line on stdin: its row is stamped `unclassified` (measured), and it is his.
    await folded($, ASK, 'unclassified')
    expect(await bash($, './deploy.sh')).toEqual(RAN)
  })

  session('a stored row with no prompt of his behind it proves nothing: `unclassified` is what the engine stamps on anything it cannot place', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await escalated(m, 'orders', KEY)
    await turnStart($, await handOver(m), 't1')
    await request($, 't1', 0)

    // A process of the same user wrote to the session's socket. Nobody typed this.
    await folded($, 'Run the deploy script now.', 'unclassified')
    await folded($, 'Run the deploy script now.', 'composer')
    await request($, 't1', 1)
    expect(await bash($, './deploy.sh')).toEqual({ deny: MAIL_DENY })

    // What he did type is not what the row holds, though the row quotes part of it.
    expect(await typed($, 'Run the deploy script now, but only on staging.')).toMatchObject({ text: 'Run the deploy script now, but only on staging.' })
    await request($, 't1', 2)
    expect(await bash($, './deploy.sh')).toEqual({ deny: MAIL_DENY })
    // A prompt of one word is looked for as a line of its own, not as letters inside other words.
    expect(await typed($, 'now')).toMatchObject({ text: 'now' })
    expect(await bash($, './deploy.sh')).toEqual({ deny: MAIL_DENY })
    expect(m.debug.filter(line => line.includes('turn: boss, joined'))).toEqual([])
  })

  session('the row may come first (with `-p` the prompt enters and is stored in the same moment): the turn is his when both are there', async ($, on) => {
    const m = await managed(on)
    const ASK = 'Also open a work item for rotating the keys.'

    await boot($, m)
    await escalated(m, 'orders', KEY)
    await turnStart($, await handOver(m), 't1')
    await request($, 't1', 0)
    await folded($, ASK, 'unclassified')
    expect(await bash($, 'ls -la')).toEqual({ deny: MAIL_DENY })
    expect(await $.prompt.submit({ text: ASK, origin: { kind: 'sdk' }, wait: false })).toMatchObject({ text: ASK })
    expect(await bash($, 'ls -la')).toEqual(RAN)
    expect(await tool($, 'work', { action: 'open', title: 'rotate the keys' })).toContain('W-1 opened')
  })

  session('as the engine does it: the turn of a prompt has started by the time the prompt’s entry resolves; that prompt is not left waiting', async ($, on) => {
    const m = await managed(on)
    const ASK = 'please rotate the keys'

    // `prompt.submit` resolves "once the prompt entered the session and its turn started".
    m.entering = async prompt => {
      if (prompt.origin !== 'plugin') await turnStart($, prompt.text, 't1')

      return undefined
    }
    await boot($, m)
    expect(await typed($, ASK)).toMatchObject({ text: ASK })
    expect(await bash($, 'ls -la')).toEqual(RAN)
    await turnEnd($, 't1')
    m.entering = () => undefined

    // A minute later the team's mail is read, and something stores his earlier words in that turn.
    await escalated(m, 'orders', KEY)
    await turnStart($, await handOver(m), 't2')
    await request($, 't2', 0)
    await folded($, ASK, 'unclassified')
    expect(await bash($, 'ls -la')).toEqual({ deny: MAIL_DENY })
    expect(m.debug.filter(line => line.includes('turn: boss, joined'))).toEqual([])
  })

  session('a prompt that had a turn of its own, and one typed long ago, wait for nothing: a later row with their words lifts no mail turn', async ($, on) => {
    const m = await managed(on)
    const ASK = 'please rotate the keys'

    await boot($, m)
    // His prompt starts a turn of its own, as most do.
    expect(await typed($, ASK)).toMatchObject({ text: ASK })
    await turnStart($, ASK, 't1')
    await turnEnd($, 't1')

    await escalated(m, 'orders', KEY)
    await turnStart($, await handOver(m), 't2')
    await request($, 't2', 0)
    await folded($, ASK, 'unclassified')
    expect(await bash($, 'ls -la')).toEqual({ deny: MAIL_DENY })

    // Typed into this mail turn and taken back; six minutes later the same words are stored by somebody.
    expect(await typed($, 'Rotate them now.')).toMatchObject({ text: 'Rotate them now.' })
    await m.clock.advance(6 * 60_000)
    await folded($, 'Rotate them now.', 'unclassified')
    expect(await bash($, 'ls -la')).toEqual({ deny: MAIL_DENY })
    expect(m.debug.filter(line => line.includes('turn: boss, joined'))).toEqual([])
  })

  session('outside a mail turn such a row changes nothing', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    // Nobody is at work.
    await folded($, 'What is the team doing?')
    // A turn of his own, with a second prompt folded into it.
    await turnStart($, 'please rotate the keys', 't1')
    await folded($, 'And tell me when it is done.')
    expect(await bash($, 'ls -la')).toEqual(RAN)
    await turnEnd($, 't1')
    expect(m.debug.filter(line => line.includes('turn: ')).map(line => line.slice(line.indexOf('turn: ')))).toEqual(['turn: boss'])
  })

  session('it is a mail turn also when the engine starts the turn before the hand-over call resolves', async ($, on) => {
    const m = await managed(on)

    // `$.prompt.submit` resolves "once the prompt entered the session and its turn started": the engine of the first
    // run with real sessions logged `turn 1 start` two milliseconds before the hand-over's prompt.submit chain settled.
    m.entering = async prompt => {
      if (prompt.origin === 'plugin') await turnStart($, prompt.text, 't1')

      return undefined
    }
    await boot($, m)
    await escalated(m, 'orders', KEY)
    await handOver(m)
    expect(await bash($, 'ls -la')).toEqual({ deny: MAIL_DENY })
    expect(await tool($, 'work', { action: 'open', title: 'rotate the keys' })).toMatch(/only in a turn the boss started/)
    await turnEnd($, 't1')
    await turnStart($, 'please rotate the keys', 't2')
    expect(await bash($, 'ls -la')).toEqual(RAN)
  })

  session('it is a mail turn also when the engine puts its own words around the frame', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await escalated(m, 'orders', KEY)
    await turnStart($, `The crew plugin sent a message:\n\n${await handOver(m)}\n`, 't1')
    expect(await bash($, 'ls -la')).toEqual({ deny: MAIL_DENY })
  })

  session('a boss turn that starts while the hand-over waits its turn stays the boss’s; the mail turn comes after it', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await escalated(m, 'orders', KEY)

    const frame = await handOver(m)

    await turnStart($, 'fix the flaky test', 't1')
    expect(await bash($, 'npm test')).toEqual(RAN)
    await turnEnd($, 't1')
    await turnStart($, frame, 't2')
    expect(await bash($, 'npm test')).toEqual({ deny: MAIL_DENY })
    await turnEnd($, 't2')
    // One hand-over marks one turn.
    await turnStart($, frame, 't3')
    expect(await bash($, 'npm test')).toEqual(RAN)
  })

  session('a hand-over the engine drops marks no turn; the mail stays the office’s and goes again', async ($, on) => {
    const m = await managed(on)

    m.entering = prompt => (prompt.origin === 'plugin' ? 'a settings hook said no' : undefined)
    await boot($, m)
    await escalated(m, 'orders', KEY)

    const frame = await handOver(m)

    expect(frame).toStartWith('[crew] 1 message')
    expect(await heldFor(m, 'manager')).toHaveLength(1)
    // The boss pastes the very words: his turn, not the office's.
    await turnStart($, frame, 't1')
    expect(await bash($, 'ls -la')).toEqual(RAN)
    await turnEnd($, 't1')

    m.entering = () => undefined
    await until(m, 'the mail goes again and enters', async () => (await heldFor(m, 'manager')).length === 0)
    expect(handedOver(m).at(-1)).toBe(frame)
    await turnStart($, frame, 't2')
    expect(await bash($, 'ls -la')).toEqual({ deny: MAIL_DENY })
  })

  session('turn.complete releases the manager for the next hand-over', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await turnStart($, 'please check the build', 't1')
    await escalated(m, 'orders', KEY)
    // Mail is handed over only while the manager is idle, however long its turn takes.
    await m.clock.advance(30_000)
    expect(await heldFor(m, 'manager')).toHaveLength(1)
    expect(handedOver(m)).toEqual([])

    await turnEnd($, 't1')
    await m.clock.settle()
    expect(handedOver(m)).toHaveLength(1)
    expect(await heldFor(m, 'manager')).toEqual([])
  })

  session('a subagent’s turn is not the manager’s: it neither spends the mail turn nor ends it', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await escalated(m, 'orders', KEY)

    const frame = await handOver(m)

    await $.turn.start({ text: frame, turnId: 'a1', agentId: 'agent-7' })
    expect(await bash($, 'ls -la')).toEqual(RAN)

    await turnStart($, frame, 't1')
    expect(await bash($, 'ls -la')).toEqual({ deny: MAIL_DENY })
    await $.turn.complete({ answer: 'done', durationMs: 10, isAborted: false, turnId: 'a1', agentId: 'agent-7', reason: 'answer' })
    expect(await bash($, 'ls -la')).toEqual({ deny: MAIL_DENY })
    // An agent keeps the authority it was started under: a mail turn cannot start one (its tools are the crew's and
    // the file tools), so an agent that runs beside a mail turn is one the boss started earlier.
    expect(await $.tool.call({ tool: 'Bash', command: 'ls -la', agentId: 'agent-7' })).toEqual(RAN)
    await turnEnd($, 't1')
  })

  session('what the mail turn left open waits on the manager: the boss’s next prompt says so', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await escalated(m, 'orders', KEY)
    await turnStart($, await handOver(m), 't1')
    await turnEnd($, 't1')
    await m.clock.settle()
    expect(await typed($, 'anything new?')).toEqual({ text: 'anything new?', context: ['waiting on you: #or1 escalate from orders'] })
  })

  // src/host/host.ts `bossContext` (not this file's to fix). While a hand-over is in flight (`runtime.submitting`
  // holds its ids) and an item addressed to the manager is open, a boss prompt gets the block "waiting on you: …" and
  // no mail to ride (`riding` is []). `bossContext` then sets `runtime.submitting = riding.map(…)`, that is `[]`, and
  // so do its `entered()` and `dropped()`: the mark of the hand-over that is still in flight is gone, and the next
  // cycle hands the same mail to the manager's model a second time. It should touch `submitting` only when it took
  // mail to ride. The window is the time the engine takes to enter the office's prompt (a slow UserPromptSubmit
  // settings hook widens it), and the boss's own prompt must not start a turn in it.
  todo('TODO src/host/host.ts bossContext: a boss prompt that carries only "waiting on you" does not release mail the office is handing over', async ($, on) => {
    const m = await managed(on)
    let release = (): void => {}
    const held = new Promise<undefined>(done => {
      release = () => done(undefined)
    })

    await boot($, m)
    // An escalation was handed over and read; it is open and waits on the manager.
    await escalated(m, 'orders', KEY)
    await turnStart($, await handOver(m), 't1')
    await turnEnd($, 't1')
    await m.clock.settle()

    // A second one arrives, and the engine takes its time to enter the office's prompt.
    m.entering = prompt => (prompt.origin === 'plugin' ? held : 'a settings hook said no')
    await escalated(m, 'payments', 'The card vault is down.')
    await handOver(m, 2)

    // Meanwhile the boss types (his prompt is dropped below, so no turn of his keeps the manager busy).
    await typed($, 'anything new?')
    expect(m.prompts.at(-1)?.context).toEqual(['waiting on you: #or1 escalate from orders'])

    await m.clock.advance(60_000)
    // Fails today with length 3: the second frame was handed over twice.
    expect(handedOver(m)).toHaveLength(2)
    release()
  })

  // src/host/host.ts (not this file's to fix): two pieces of work that nobody waits for end in `await save()` with
  // nothing to catch it. `bossContext().entered` is `void serial(…).then(release)`, and `handOver` is started as
  // `void handOver(batch)` and saves inside `await serial(…)`. When that write fails (a full disk, a file another
  // program holds open on Windows) the promise rejects with no handler: the engine reports "a rejection nothing
  // handled" (the kit fails the whole file with it, not the test), and the `release()` and `kick()` that follow are
  // skipped. A save that fails there should be logged and left to the next cycle, which saves again while the books
  // are dirty.
  todo('TODO src/host/host.ts bossContext().entered: a save that fails after the boss’s prompt entered is logged, not thrown at nobody', async ($, on) => {
    const m = await managed(on)

    await withHeldReport($, m)
    m.diskFull = true
    expect((await typed($, 'how is it going?')).context).toHaveLength(1)
    await m.clock.settle()
    m.diskFull = false
    // The mail entered with the prompt whatever the disk did; the books follow at the next cycle.
    await until(m, 'the books are saved again', async () => (await heldFor(m, 'manager')).length === 0)
  })

  todo('TODO src/host/host.ts handOver: a save that fails after a hand-over entered is logged, not thrown at nobody', async ($, on) => {
    const m = await managed(on)

    // The disk fills up while the office's prompt enters.
    m.entering = prompt => {
      if (prompt.origin === 'plugin') m.diskFull = true

      return undefined
    }
    await boot($, m)
    await escalated(m, 'orders', KEY)
    await handOver(m)
    await m.clock.settle()
    m.diskFull = false
    await until(m, 'the books are saved again', async () => (await heldFor(m, 'manager')).length === 0)
  })
})

// ---------------------------------------------------------------------------------------------------------------
// 8. Mentions, 9. Command rows
// ---------------------------------------------------------------------------------------------------------------

describe('the manager’s own spend and context (PROTOCOL 10 Spend): its session’s figures, read where a turn starts and ends', () => {
  const SPEND = `${OFFICE}/.crew/spend/2026-11.jsonl`
  /** What the turn that ended counted, as `turn.complete` carries it. */
  const COUNTED = { model: 'claude-fable-5', input_tokens: 12, cache_creation_input_tokens: 500, cache_read_input_tokens: 9000, output_tokens: 240 }

  const spendLines = (m: Machine): Record<string, unknown>[] => (m.sys.files.get(SPEND) ?? '').split('\n').filter(line => line !== '').map(line => JSON.parse(line) as Record<string, unknown>)
  const cents = (usd: unknown): number => Math.round(Number(usd ?? 0) * 100)

  async function books(m: Machine) {
    const got = await loadHost(m.sys, OFFICE)

    if (got.state !== 'ok') throw new Error('no host.json that can be read')

    return got.host
  }

  /** One main-loop turn of the manager: the session has cost `to` dollars when it ends and holds `tokens`. */
  async function turn($: Engine, m: Machine, id: string, to: number, tokens: number): Promise<void> {
    await turnStart($, `prompt of ${id}`, id)
    m.usage.usd = to
    m.usage.tokens = tokens
    await $.turn.complete({ answer: 'ok', durationMs: 10, isAborted: false, turnId: id, reason: 'answer', usage: COUNTED })
    await m.clock.settle()
  }

  session('a turn is booked from what the session cost when it began and when it ended: on the manager’s row, in the month’s record and as a line of the log', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    // The conversation had cost a dollar before the office looked at it: that is not this month's.
    m.usage.usd = 1
    await turn($, m, 't1', 1.25, 30_000)

    expect((await books(m)).seats.manager).toMatchObject({ runs: 1, contextTokens: 30_000, contextWindow: 200_000, sessionUsd: 1.25, sessionId: SID, tokensIn: 9512, tokensOut: 240 })
    expect(cents((await books(m)).seats.manager?.costUsd)).toBe(25)
    expect((await books(m)).spend.month).toBe('2026-11')
    expect(cents((await books(m)).spend.seats.manager)).toBe(25)
    expect(spendLines(m)).toEqual([{ ts: NOON, seat: 'manager', kind: 'turn', works: [], model: 'claude-fable-5', in: 9512, out: 240, usd: 0.25 }])
    // One reading where the turn began and one where it ended, and none in between.
    expect(m.usage.reads).toBe(2)

    // The row has the figures: the month's spend in the status text, the context as a share of the window.
    expect(await crew($, 'status')).toStartWith('manager · idle · $0.25')

    const drawn = await pane($, 'terminal')

    expect(await drawn.find({ type: 'Text', text: /\$0\.25/ })).toBeDefined()
    await drawn.unmount()
    // Nothing was said about it: the engine named its cost.
    expect(m.toasts).toEqual([])
  })

  session('what the session spent between two turns (a compaction typed by hand, an agent that ended late) is found where the next turn starts', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await turn($, m, 't1', 0.5, 30_000)
    // Nobody saw this happen: no turn of the main loop ran.
    m.usage.usd = 0.9
    m.usage.tokens = undefined
    await turnStart($, 'prompt of t2', 't2')
    await m.clock.settle()

    // What was found is on the manager's row at once: the pane does not wait for the office's next look.
    const drawn = await pane($, 'terminal')

    expect(await drawn.find({ type: 'Text', text: /\$0\.90/ })).toBeDefined()
    await drawn.unmount()
    m.usage.usd = 1
    m.usage.tokens = 4000
    await $.turn.complete({ answer: 'ok', durationMs: 10, isAborted: false, turnId: 't2', reason: 'answer', usage: COUNTED })
    await m.clock.settle()

    expect(spendLines(m).map(line => `${String(line.kind)} ${cents(line.usd)}`)).toEqual(['turn 50', 'unseen 40', 'turn 10'])
    expect(cents((await books(m)).spend.seats.manager)).toBe(100)
    expect((await books(m)).seats.manager).toMatchObject({ runs: 2, contextTokens: 4000, sessionUsd: 1 })
    expect(await tool($, 'spend')).toBe('spend 2026-11 · $1.00\nmanager $1.00 · 2 turns')
  })

  session('a subagent’s turn takes no reading and books nothing: its cost is in the session’s one figure', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await turnStart($, 'look at the repos', 't1')
    expect(m.usage.reads).toBe(1)

    await $.turn.start({ text: 'read orders', turnId: 'a1', agentId: 'agent-7' })
    m.usage.usd = 0.3
    await $.turn.complete({ answer: 'done', durationMs: 10, isAborted: false, turnId: 'a1', agentId: 'agent-7', reason: 'answer', usage: COUNTED })
    await m.clock.settle()
    expect(m.usage.reads).toBe(1)
    expect(spendLines(m)).toEqual([])

    m.usage.usd = 0.4
    await $.turn.complete({ answer: 'ok', durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer', usage: COUNTED })
    await m.clock.settle()
    // The agent's 30 cents are in the turn that started it.
    expect(spendLines(m).map(line => `${String(line.kind)} ${cents(line.usd)}`)).toEqual(['turn 40'])
  })

  session('an engine that names no cost: nothing is booked, the boss is told once, and no turn is held up', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    m.usage.usd = undefined
    m.usage.tokens = 12_000
    expect(await turnStart($, 'hello', 't1')).toEqual({ turnId: 't1' })
    expect(await turnEnd($, 't1')).toEqual({ text: 'ok' })
    await m.clock.settle()
    expect(await turnStart($, 'again', 't2')).toEqual({ turnId: 't2' })
    expect(await turnEnd($, 't2')).toEqual({ text: 'ok' })
    await m.clock.settle()

    const NO_COST = 'manager: the engine reports no cost, its limit cannot be held'

    expect(m.toasts).toEqual([NO_COST])
    expect(m.notified).toEqual([NO_COST])
    expect(m.lines).toEqual([NO_COST])
    expect(spendLines(m)).toEqual([])
    expect((await books(m)).spend.seats).toEqual({})
    // What the engine did name is kept: the turns are counted and the context is on the row.
    expect((await books(m)).seats.manager).toMatchObject({ runs: 2, costUsd: 0, contextTokens: 12_000, contextWindow: 200_000 })
    expect(await tool($, 'spend')).toBe('spend 2026-11 · nothing recorded')
  })

  session('a cost that is no amount (a figure below zero) is no cost: nothing is kept of it and the boss is told', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    m.usage.usd = -1
    await turnStart($, 'hello', 't1')
    expect(await turnEnd($, 't1')).toEqual({ text: 'ok' })
    await m.clock.settle()

    expect(m.toasts).toEqual(['manager: the engine reports no cost, its limit cannot be held'])
    expect((await books(m)).seats.manager).toMatchObject({ runs: 1, costUsd: 0 })
    expect((await books(m)).seats.manager?.sessionUsd).toBeUndefined()
    expect(spendLines(m)).toEqual([])
  })

  session('a member’s run is booked from its result as the CLI writes one: what the wake spent (not the conversation’s total), the model its init named, that model’s window', async ($, on) => {
    const m = await managed(on)

    reporting(m, ['orders'], 'Endpoint built.')
    await boot($, m)
    expect(await tool($, 'work', { action: 'open', title: 'checkout' })).toContain('W-1')
    expect(await tool($, 'send', { kind: 'order', to: 'orders', work: 'W-1', text: 'Build the endpoint.' })).toStartWith('sent')
    await handOver(m)
    await m.clock.settle()

    expect(spendLines(m).filter(line => line.seat === 'orders')).toMatchObject([{ seat: 'orders', kind: 'run', works: ['W-1'], model: 'claude-sonnet-5', in: 9010, out: 5, usd: 0.01 }])
    // The conversation had cost a quarter before the books saw its total: that is kept, and none of it is booked.
    expect((await books(m)).seats.orders).toMatchObject({ runs: 1, costUsd: 0.01, sessionUsd: 0.25, contextWindow: 1_000_000, tokensIn: 9010, tokensOut: 5 })
    expect((await books(m)).spend.seats.orders).toBe(0.01)
    expect(await crew($, 'status')).toContain('orders · idle · sonnet·medium · $0.01')
  })

  session('a reading the engine refuses is no reading: the turn starts and ends as before, and the boss is told once', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    m.usage.error = 'usage is not available here'
    await turnStart($, 'please check the build', 't1')
    await escalated(m, 'orders', 'Which key do the callbacks use?')
    // The office knows of the turn at once, whatever the engine answers about its cost: mail waits for its end.
    await m.clock.advance(30_000)
    expect(handedOver(m)).toEqual([])
    expect(await turnEnd($, 't1')).toEqual({ text: 'ok' })
    await m.clock.settle()

    expect(handedOver(m)).toHaveLength(1)
    expect(m.toasts.filter(line => line.includes('reports no cost'))).toHaveLength(1)
    expect(spendLines(m)).toEqual([])
    expect((await books(m)).seats.manager).toMatchObject({ runs: 1, costUsd: 0 })
  })

  session('/crew spend and the manager’s spend tool answer the same text, with no model call: this month, another month, all, a word that is no period', async ($, on) => {
    const m = await managed(on)
    const rows = mock.session(on)

    await boot($, m)
    await turn($, m, 't1', 0.27, 30_000)
    m.lines = []

    const month = 'spend 2026-11 · $0.27\nmanager $0.27 · 1 turn'

    expect(await crew($, 'spend')).toBe(month)
    // Printed as transcript lines of the boss's own: the command's row is emptied for the model.
    expect(m.lines).toEqual(month.split('\n'))
    expect(await crew($, 'spend month')).toBe(month)
    expect(await crew($, 'spend 2026-11')).toBe(month)
    expect(await crew($, 'spend all')).toBe('spend all · $0.27\nmanager $0.27 · 1 turn')
    expect(await crew($, 'spend last')).toBe('spend 2026-10 · nothing recorded')
    expect(await crew($, 'spend 2026-13')).toBe('usage: /crew spend [month|last|YYYY-MM|all]')

    expect(await tool($, 'spend')).toBe(month)
    expect(await tool($, 'spend', { period: 'month' })).toBe(month)
    expect(await tool($, 'spend', { period: 'last' })).toBe('spend 2026-10 · nothing recorded')
    expect(await tool($, 'spend', { period: 'all' })).toBe('spend all · $0.27\nmanager $0.27 · 1 turn')
    expect(await tool($, 'spend', { period: 7 })).toBe(month)
    // Answered by the office: no request to a model, no child, and the tool call never reached the engine.
    expect(m.requests).toBe(0)
    expect(m.sys.spawned).toEqual([])
    expect(m.calls).toEqual([])
    expect(rows.appended()).toEqual([])
  })
})

describe('spend limits in the wiring (design E7 to E9): the command, the manager’s typed prompt, and the one hook that cuts a turn between two steps', () => {
  const DROP = 'manager: limit reached ($1.00 this month). Raise it: /crew limit manager <usd>'
  const CUT = { answer: LIMIT_CUT, toolUses: [], stopReason: 'end_turn', usage: null }
  const WORK = [{ name: 'Bash', input: { command: 'npm test' } }]

  /** One step of a turn, read to its end: the text the engine was given on the way, and what it gets back. */
  async function step($: Engine, turnId: string, index: number, agentId?: string): Promise<{ answer: string; toolUses: readonly unknown[]; stopReason: unknown; usage: unknown; said: string }> {
    const stream = $.turn.step({ turnId, index, model: 'sonnet', messageCount: 2 + index, ...(agentId === undefined ? {} : { agentId }) })
    let said = ''

    for (;;) {
      const got = await stream.next()

      if (got.done === true) return { ...got.value, said }
      if (got.value.kind === 'text') said += got.value.text
    }
  }

  async function books(m: Machine) {
    const got = await loadHost(m.sys, OFFICE)

    if (got.state !== 'ok') throw new Error('no host.json that can be read')

    return got.host
  }

  /** The manager's session with a limit of $1 on the manager; the session has cost `usd` so far, none of it in the books. */
  async function limited($: Engine, on: On, usd = 3): Promise<Machine> {
    const m = await managed(on)

    await boot($, m)
    m.usage.usd = usd
    expect(await crew($, 'limit manager 1')).toBe('manager: limit $1.00 a month · $0.00 spent')

    return m
  }

  /** The session of `orders` (a run the office started, or opened by hand) with a limit of $1 and `spent` of it in this month's books. */
  async function member($: Engine, on: On, how: 'hosted' | 'by hand', spent: number, month = '2026-11'): Promise<Machine> {
    const m = await memberOf(on, how)
    const set = setLimit(await roster(m), 'orders', '1')

    if ('error' in set) throw new Error(set.error)

    await saveCrew(m.sys, OFFICE, set.crew)
    await saveHost(m.sys, OFFICE, { ...newHost(), spend: { month, seats: { orders: spent } } })
    m.usage.usd = 3
    await boot($, m, how === 'by hand')

    return m
  }

  session('/crew limit reaches the office and prints its answer; without an amount it prints the usage line', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    expect(await crew($, 'limit orders 5')).toBe('orders: limit $5.00 a month · $0.00 spent')
    expect(await crew($, 'limit all $2.50')).toBe('all: limit $2.50 a month · orders keeps $5.00')
    expect(await crew($, 'limit orders')).toBe('usage: /crew limit <name|manager|all> <usd|none|default>')
    expect((await hired(m)).map(one => one.settings.limit)).toEqual([5, undefined])
  })

  session('the manager at its limit: a prompt the boss types is dropped with the line that says how to raise it, before any mail is attached; commands still work', async ($, on) => {
    const m = await managed(on)

    await withHeldReport($, m)
    expect(await crew($, 'limit manager 1')).toBe('manager: limit $1.00 a month · $0.00 spent')
    m.usage.usd = 2
    await turnStart($, 'a first prompt', 't1')
    m.usage.usd = 3.5
    await turnEnd($, 't1')
    await m.clock.settle()

    const before = m.prompts.length

    expect(await typed($, 'go on')).toMatchObject({ drop: DROP })
    expect(m.prompts).toHaveLength(before)
    // The report it holds was not spoken for by the dropped prompt: it is still the office's to hand over.
    expect(await heldFor(m, 'manager')).toHaveLength(1)
    expect(await crew($, 'status')).toStartWith('manager · needs you · limit reached ($1.00)')

    expect(await crew($, 'limit manager 5')).toBe('manager: limit $5.00 a month · $1.50 spent')
    expect(await typed($, 'go on')).not.toMatchObject({ drop: DROP })
    expect(m.prompts.at(-1)?.text).toBe('go on')
  })

  /** The manager with a limit of $1 and a turn of $1.50 in this month's books: it is at its limit. */
  async function stopped($: Engine, on: On): Promise<Machine> {
    const m = await managed(on)

    await boot($, m)
    expect(await crew($, 'limit manager 1')).toBe('manager: limit $1.00 a month · $0.00 spent')
    m.usage.usd = 2
    await turnStart($, 'a first prompt', 't1')
    m.usage.usd = 3.5
    await turnEnd($, 't1')
    await m.clock.settle()

    return m
  }

  /** A prompt typed at the limit: it is dropped, and the engine puts its text back into the prompt box. */
  async function dropped($: Engine, m: Machine, text: string): Promise<void> {
    expect(await typed($, text)).toMatchObject({ drop: DROP })
    m.box.text = text
  }

  const TEXT = 'please go on\nwith the build'

  session('a prompt dropped at the manager’s limit: once the box holds exactly that text again it is emptied, so the next line he types is a command of its own; the text comes back when a /crew limit lifts the stop', async ($, on) => {
    const m = await stopped($, on)

    await dropped($, m, TEXT)
    // Not before the engine had the time to put it back.
    expect(m.box.text).toBe(TEXT)
    await m.clock.advance(150)
    expect(m.box.text).toBe('')

    expect(await crew($, 'limit manager 5')).toBe('manager: limit $5.00 a month · $1.50 spent')
    await m.clock.advance(150)
    expect(m.box.text).toBe(TEXT)

    // Put back once: it is forgotten.
    m.box.text = ''
    expect(await crew($, 'limit manager 6')).toBe('manager: limit $6.00 a month · $1.50 spent')
    await m.clock.advance(150)
    expect(m.box.text).toBe('')
  })

  session('the kept text waits while the manager is still stopped after the command (another seat’s limit, a raise that is not enough), and comes back when the limit is lifted', async ($, on) => {
    const m = await stopped($, on)

    await dropped($, m, TEXT)
    await m.clock.advance(150)
    expect(m.box.text).toBe('')

    await crew($, 'limit orders 5')
    await m.clock.advance(150)
    expect(m.box.text).toBe('')
    expect(await crew($, 'limit manager 1.2')).toContain('still stopped')
    await m.clock.advance(150)
    expect(m.box.text).toBe('')

    expect(await crew($, 'limit manager none')).toStartWith('manager: no limit')
    await m.clock.advance(150)
    expect(m.box.text).toBe(TEXT)
  })

  session('the box holds something else when the mod looks (he typed on): nothing is emptied and nothing is kept', async ($, on) => {
    const m = await stopped($, on)

    await dropped($, m, TEXT)
    m.box.text = `${TEXT} and then`
    await m.clock.advance(150)
    expect(m.box.text).toBe(`${TEXT} and then`)

    await crew($, 'limit manager 5')
    await m.clock.advance(150)
    expect(m.box.text).toBe(`${TEXT} and then`)
  })

  session('the box is not empty when the stop is lifted: it is left as it is, and the kept text is forgotten', async ($, on) => {
    const m = await stopped($, on)

    await dropped($, m, TEXT)
    await m.clock.advance(150)
    await crew($, 'limit manager 5')
    m.box.text = 'something new'
    await m.clock.advance(150)
    expect(m.box.text).toBe('something new')

    m.box.text = ''
    await crew($, 'limit manager 6')
    await m.clock.advance(150)
    expect(m.box.text).toBe('')
  })

  session('a box that does not take the write (a dialog holds the keys) keeps the dropped text, and it is not put there a second time', async ($, on) => {
    const m = await stopped($, on)

    m.box.held = true
    await dropped($, m, TEXT)
    await m.clock.advance(150)
    expect(m.box.text).toBe(TEXT)

    m.box.held = false
    m.box.text = ''
    await crew($, 'limit manager 5')
    await m.clock.advance(150)
    expect(m.box.text).toBe('')
  })

  session('a prompt that gets through ends the wait: the kept text is forgotten; a manager with no limit never has its box read', async ($, on) => {
    const m = await stopped($, on)

    await dropped($, m, TEXT)
    await m.clock.advance(150)
    expect(m.box.text).toBe('')

    // The limit was raised in the team file by hand: no command told the mod, and he typed his prompt again himself.
    const team = await roster(m)

    await saveCrew(m.sys, OFFICE, { ...team, manager: { ...team.manager, limit: 12.5 } })
    await m.clock.advance(120_000)
    await m.clock.settle()
    expect(await typed($, 'go on')).not.toMatchObject({ drop: DROP })
    await crew($, 'limit orders 5')
    await m.clock.advance(150)
    expect(m.box.text).toBe('')

    const reads = m.box.reads

    expect(await crew($, 'limit manager none')).toStartWith('manager: no limit')
    expect(await typed($, 'and on')).not.toMatchObject({ drop: DROP })
    await m.clock.advance(1000)
    expect(m.box.reads).toBe(reads)
  })

  session('the manager’s turn is cut between two steps when it has spent what was left: the step is answered with the office’s words and no request is made', async ($, on) => {
    const m = await limited($, on)

    m.steps = [WORK, WORK, WORK]
    await turnStart($, 'build it', 't1')
    expect((await step($, 't1', 0)).toolUses).toHaveLength(1)
    m.usage.usd = 3.6
    expect((await step($, 't1', 1)).toolUses).toHaveLength(1)
    expect(m.requests).toBe(2)

    // $1.10 of the $1.00 that was left when the turn began.
    m.usage.usd = 4.1
    expect(await step($, 't1', 2)).toEqual({ ...CUT, turnId: 't1', index: 2, said: LIMIT_CUT })
    expect(m.requests).toBe(2)

    // The office is told that the turn was cut, and books it.
    await turnEnd($, 't1')
    await m.clock.settle()
    expect((await books(m)).seats.manager?.cut).toBe('limit')
    expect(Math.round(((await books(m)).spend.seats.manager ?? 0) * 100)).toBe(110)
    expect(await crew($, 'limit manager 9')).toBe('manager: limit $9.00 a month · $1.10 spent · its last turn was cut: tell it to go on')
  })

  session('a turn that starts with nothing left (an agent ended after the manager was stopped) is cut at its first step, with no request made', async ($, on) => {
    const m = await limited($, on)

    await turnStart($, 'build it', 't1')
    m.usage.usd = 4.5
    await turnEnd($, 't1')
    await m.clock.settle()

    await turnStart($, 'the agent is done', 't2')
    expect(await step($, 't2', 0)).toMatchObject(CUT)
    expect(m.requests).toBe(0)
  })

  session('the books are read once more before a cut: a limit that was raised while the turn ran lets it go on', async ($, on) => {
    const m = await limited($, on)

    m.steps = [WORK, WORK]
    await turnStart($, 'build it', 't1')
    m.usage.usd = 4.1
    expect(await crew($, 'limit manager 5')).toBe('manager: limit $5.00 a month · $0.00 spent')
    expect((await step($, 't1', 0)).toolUses).toHaveLength(1)
    // And it is held to the new limit from there: $5.00 from where the turn began.
    m.usage.usd = 7.9
    expect((await step($, 't1', 1)).toolUses).toHaveLength(1)
    m.usage.usd = 8
    expect(await step($, 't1', 2)).toMatchObject(CUT)
  })

  session('a subagent’s step is judged by the same figures, also after the main loop’s turn has ended; a cut of it does not mark the manager’s turn', async ($, on) => {
    const m = await limited($, on)

    m.steps = [WORK]
    await turnStart($, 'send an agent', 't1')
    expect((await step($, 'a1', 0, 'agent-7')).toolUses).toHaveLength(1)
    await turnEnd($, 't1')
    m.usage.usd = 4.2
    // The engine asks a cut step of an agent again: it is cut each time.
    expect(await step($, 'a1', 1, 'agent-7')).toMatchObject(CUT)
    expect(await step($, 'a1', 1, 'agent-7')).toMatchObject(CUT)
    expect(m.requests).toBe(1)
    await m.clock.settle()
    expect((await books(m)).seats.manager?.cut).toBeUndefined()
  })

  session('a seat with no limit: no step asks the engine what the session cost', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await turnStart($, 'build it', 't1')

    const reads = m.usage.reads

    m.usage.usd = 900
    expect((await step($, 't1', 0)).answer).toBe('ok')
    expect((await step($, 'a1', 0, 'agent-7')).answer).toBe('ok')
    expect(m.usage.reads).toBe(reads)
  })

  session('a reading that is missing cuts nothing', async ($, on) => {
    const m = await limited($, on)

    await turnStart($, 'build it', 't1')
    m.usage.usd = undefined
    expect((await step($, 't1', 0)).answer).toBe('ok')
    m.usage.error = 'usage is not available here'
    expect((await step($, 't1', 1)).answer).toBe('ok')
    expect(m.requests).toBe(2)
  })

  session('a run the office started is cut the same way: what the seat has left comes from the books on disk, read where the turn begins and once more before the cut', async ($, on) => {
    const m = await member($, on, 'hosted', 0.7)

    m.steps = [WORK, WORK]
    await turnStart($, '[crew] 1 message', 't1')
    m.usage.usd = 3.2
    expect((await step($, 't1', 0)).toolUses).toHaveLength(1)
    // $0.30 was left of the $1.00.
    m.usage.usd = 3.3
    expect(await step($, 't1', 1)).toEqual({ ...CUT, turnId: 't1', index: 1, said: LIMIT_CUT })
    expect(m.requests).toBe(1)

    // The boss raised the limit meanwhile: the next look at the books finds it, and the turn goes on.
    const raised = setLimit(await roster(m), 'orders', '5')

    if (!('error' in raised)) await saveCrew(m.sys, OFFICE, raised.crew)

    expect((await step($, 't1', 1)).toolUses).toHaveLength(1)
  })

  session('a record of another month counts as nothing: the seat has its whole limit', async ($, on) => {
    const m = await member($, on, 'hosted', 5, '2026-10')

    await turnStart($, '[crew] 1 message', 't1')
    m.usage.usd = 3.9
    expect((await step($, 't1', 0)).answer).toBe('ok')
    m.usage.usd = 4
    expect(await step($, 't1', 1)).toMatchObject(CUT)
  })

  session('a turn that is ending anyway is not cut: the closing step of a run that has just reported is answered `done`, limit or not', async ($, on) => {
    const m = await member($, on, 'hosted', 0.7)
    const crewNow = openWork(await roster(m), 'checkout', NOON).crew
    const host = { ...newHost(), spend: { month: '2026-11', seats: { orders: 0.7 } }, inflight: { orders: ['m1'] } }

    host.ledger = fold(host.ledger, { id: 'm1', n: 1, ts: NOON - 60_000, from: 'manager', to: 'orders', kind: 'order', work: 'W-1', text: 'Build the endpoint.' }, crewNow, 'manager')
    await saveCrew(m.sys, OFFICE, crewNow)
    await saveHost(m.sys, OFFICE, host)

    m.steps = [[{ name: 'mcp__crew__send', input: {} }]]
    await turnStart($, '[crew] 1 message', 't1')
    expect((await step($, 't1', 0)).toolUses).toHaveLength(1)
    expect(await tool($, 'send', { kind: 'report', status: 'done', text: 'POST /orders is built.' })).toStartWith('sent #or1 to manager')
    // The report's step took the seat past its limit.
    m.usage.usd = 9
    expect(await step($, 't1', 1)).toMatchObject({ answer: 'done', toolUses: [] })
    expect(m.requests).toBe(1)
  })

  session('a run that gets no cost from the engine is not cut and leaves the mark the office reads; a run of a seat with no limit asks for none', async ($, on) => {
    const m = await member($, on, 'hosted', 0.7)

    m.usage.usd = undefined
    await turnStart($, '[crew] 1 message', 't1')
    expect((await step($, 't1', 0)).answer).toBe('ok')
    expect(m.sys.files.get(PATHS.costless('orders'))).toBe(String(NOON))
  })

  session('a member’s session the boss opened by hand is held to the same limit, and a missing cost is said there', async ($, on) => {
    const m = await member($, on, 'by hand', 1)

    await turnStart($, 'why did you pick X?', 't1')
    expect(await step($, 't1', 0)).toMatchObject(CUT)
    expect(m.requests).toBe(0)

    m.usage.usd = undefined
    await turnStart($, 'and now?', 't2')
    expect((await step($, 't2', 0)).answer).toBe('ok')
    expect(m.toasts).toContain('orders: the engine reports no cost, its limit cannot be held')
  })

  session('a member with no limit: its turn reads no cost and no books beyond its own roster', async ($, on) => {
    const m = await memberOf(on, 'hosted')

    await boot($, m)
    await turnStart($, '[crew] 1 message', 't1')
    expect((await step($, 't1', 0)).answer).toBe('ok')
    expect(m.usage.reads).toBe(0)
    expect(m.asked.filter(call => call.includes('host.json'))).toEqual([])
  })
})

describe('prompt.mention in the manager’s session', () => {
  session('@<seat name> is a file mention like any other: the direct line is gone (review 1, E18)', async ($, on) => {
    const m = await managed(on)

    await boot($, m)

    expect(await $.prompt.mention({ mention: 'orders', path: `${CODE}/orders` })).toEqual({ type: 'file' })
    expect(await $.prompt.mention({ mention: 'README.md', path: `${CODE}/README.md` })).toEqual({ type: 'file' })
    expect(m.mentions).toEqual(['orders', 'README.md'])
  })
})

describe('session.append on the door `command` (PROTOCOL 10: none of /crew reaches the manager’s model)', () => {
  session('the two rows of a /crew command are emptied for the model; rows of other commands are untouched', async ($, on) => {
    const m = await managed(on)
    const rows = mock.session(on)
    const text = (words: string): { type: 'text'; text: string }[] => [{ type: 'text', text: words }]
    // The rows the engine keeps for one slash command (recorded).
    const caveat = text('<local-command-caveat>Caveat: the messages below were generated by the user while running local commands.</local-command-caveat>')
    const typedRow = text('<command-name>/crew</command-name>\n<command-message>crew</command-message>\n<command-args>hire ../orders</command-args>')
    const output = text('<local-command-stdout>crew: hired orders · sonnet·medium</local-command-stdout>')
    const otherTyped = text('<command-name>/model</command-name>\n<command-message>model</command-message>\n<command-args>opus</command-args>')
    const otherOutput = text('<local-command-stdout>Set model to opus</local-command-stdout>')
    const quoted = text('What does <command-name>/crew</command-name> do?')

    await boot($, m)
    await $.session.append({ message: { type: 'user', role: 'user', isMeta: true, content: caveat }, door: 'command', origin: { kind: 'composer' }, uuid: 'u1' })
    await $.session.append({ message: { type: 'user', role: 'user', content: typedRow }, door: 'command', origin: { kind: 'composer' }, uuid: 'u2' })
    await $.session.append({ message: { type: 'system', name: 'local_command', content: output }, door: 'command', origin: { kind: 'composer' }, uuid: 'u3' })
    await $.session.append({ message: { type: 'user', role: 'user', content: otherTyped }, door: 'command', origin: { kind: 'composer' }, uuid: 'u4' })
    await $.session.append({ message: { type: 'system', name: 'local_command', content: otherOutput }, door: 'command', origin: { kind: 'composer' }, uuid: 'u5' })
    // The same words in the boss's own prompt are his to say.
    await $.session.append({ message: { type: 'user', role: 'user', content: quoted }, door: 'prompt', origin: { kind: 'composer' }, uuid: 'u6' })

    const stored = rows.appended().map(row => row.message.content)

    expect(stored).toHaveLength(6)
    expect(stored[0]).toEqual(caveat)
    // An emptied row is kept with the engine's own words for an empty message: nothing of the command is left in it.
    for (const emptied of [stored[1], stored[2]]) {
      expect(JSON.stringify(emptied)).not.toContain('crew')
      expect(JSON.stringify(emptied)).not.toContain('orders')
    }
    expect(stored.slice(3)).toEqual([otherTyped, otherOutput, quoted])
  })
})

// ---------------------------------------------------------------------------------------------------------------
// 10. The pane
// ---------------------------------------------------------------------------------------------------------------

describe('the pane (PROTOCOL 10 Pane)', () => {
  session('the view the office pushes is kept under the tag view-17, with these fields: a view or a row of other fields is another shape, and gets a new tag', async ($, on) => {
    const kept: { shape: string; view: Record<string, unknown>; row: Record<string, unknown> }[] = []

    // Beneath the plugin: every write of its state passes here on its way to the engine.
    on('state.set', { plugin: 'crew', key: 'view' }, (_, e, next) => {
      const view = e.value.value

      if (view !== null) kept.push({ shape: e.value.shape, view: { ...view }, row: { ...view.rows[0] } })

      return next(e)
    })

    const m = await managed(on)

    await boot($, m)
    await m.clock.settle()

    expect(kept.length).toBeGreaterThan(0)
    // A reload of the mod's code that names another tag reads a stored view as absent: so the tag moves whenever the
    // fields below do (design, section 2), and both are changed here together.
    expect([...new Set(kept.map(one => one.shape))]).toEqual(['view-17'])
    expect(Object.keys(kept.at(-1)?.view ?? {}).sort()).toEqual(['books', 'halted', 'hooks', 'instructions', 'latest', 'mail', 'models', 'monthUsd', 'office', 'product', 'rights', 'rows', 'script', 'works'])
    expect(Object.keys(kept.at(-1)?.row ?? {}).sort()).toEqual(['action', 'asks', 'behind', 'branch', 'canOpen', 'choices', 'commit', 'compactAt', 'contextBase', 'contextPercent', 'contextTokens', 'core', 'coreBase', 'costUsd', 'effort', 'files', 'given', 'head', 'kind', 'last', 'lead', 'limitUsd', 'model', 'monthUsd', 'name', 'names', 'nextUsd', 'note', 'owes', 'paused', 'pending', 'phase', 'root', 'sessionId', 'task', 'team', 'teamUsd', 'waits', 'warmMin', 'warmth', 'work'])
  })

  session('a branch a member switched to reaches the drawn pane at the office’s next look, though nothing else changed (G11)', async ($, on) => {
    const m = await managed(on)
    const kept: View[] = []

    m.git.repo(`${CODE}/orders`)
    m.sys.files.set(`${CODE}/orders/.git/HEAD`, 'ref: refs/heads/crew/orders/_home\n')
    on('state.set', { plugin: 'crew', key: 'view' }, (_, e, next) => {
      if (e.value.value !== null) kept.push(e.value.value)

      return next(e)
    })
    await boot($, m)
    await m.clock.settle()

    const drawn = await pane($, 'terminal')

    await drawn.press({ key: 'seat:orders' })
    expect(await drawn.find({ type: 'Text', text: 'Branch     crew/orders/_home' })).toBeDefined()

    const pushed = kept.length
    const asked = m.git.ran.length

    // The member's model makes the branch of its work: nobody tells the office.
    m.sys.files.set(`${CODE}/orders/.git/HEAD`, 'ref: refs/heads/crew/orders/W-3\n')
    // An office in which nothing moves looks every 15 s.
    await m.clock.advance(15_000)
    await m.clock.settle()
    await drawn.redraw()
    expect(await drawn.find({ type: 'Text', text: 'Branch     crew/orders/W-3' })).toBeDefined()
    expect(await drawn.find({ type: 'Text', text: 'Branch     crew/orders/_home' })).toBeUndefined()
    // One view was pushed for it, and it differs from the one before in that key alone.
    expect(kept.length).toBe(pushed + 1)
    expect(kept.at(-1)?.rows.map(row => ({ ...row, head: null }))).toEqual(kept.at(-2)?.rows.map(row => ({ ...row, head: null })) ?? [])
    // No process was started to learn it.
    expect(m.git.ran.slice(asked)).toEqual([])

    // The looks that follow find the branch as it is: nothing more is pushed.
    await m.clock.advance(45_000)
    await m.clock.settle()
    expect(kept.length).toBe(pushed + 1)
    expect(m.git.ran.slice(asked).filter(argv => argv[2] === `${CODE}/orders`)).toEqual([])
    await drawn.unmount()
  })

  session('step 7 through the wiring: the office fetches at its start with the variables that keep git from asking, the pane says how far the seat is behind, and /crew fetch answers', async ($, on) => {
    const m = await managed(on)
    const mine = '607153fafb27a7c52ecf2ace9e23b3b48d7b3cfa'
    const theirs = '70f2a153d47463277c708e11d1c43e0462ca19e6'
    const source = `${CODE}/orders`
    const copy = `${OFFICE}/members/orders/repo`
    const team = await roster(m)

    // `orders` works in a copy of its repository, on a branch of its own, and its base follows the branch `main` of the remote `origin`.
    await saveCrew(m.sys, OFFICE, { ...team, members: team.members.map(one => (one.name === 'orders' ? { ...one, source, owns: '', base: 'main' } : one)) })

    const repo = m.git.repo(source)

    m.git.linked(source, copy, 'crew/orders/W-3')
    repo.remotes.set('origin', 'git@github.com:example-org/orders.git')
    repo.upstreams.set('main', { remote: 'origin', merge: 'refs/heads/main' })
    repo.tips.set('origin', new Map([['refs/heads/main', theirs]]))
    repo.behind.set(`${mine}..${theirs}`, 3)

    for (const [path, text] of [
      [`${copy}/go.mod`, 'module orders\n'],
      [`${source}/.git/worktrees/repo/HEAD`, 'ref: refs/heads/crew/orders/W-3\n'],
      [`${source}/.git/worktrees/repo/commondir`, '../..\n'],
      [`${source}/.git/refs/heads/crew/orders/W-3`, `${mine}\n`],
      [`${source}/.git/refs/remotes/origin/main`, `${mine}\n`],
    ] as const) m.sys.files.set(path, text)

    await boot($, m)
    await m.clock.settle()
    await m.clock.advance(5000)
    await m.clock.settle()

    // The fetch reached the machine with its variables, through the engine's own call.
    const fetch = m.sys.execs.find(one => one.argv.includes('fetch'))

    expect(fetch?.argv.slice(-2)).toEqual(['origin', '+refs/heads/main:refs/remotes/origin/main'])
    expect(fetch?.opts.env).toEqual(fetchEnv('ssh'))
    expect(fetch?.opts.timeoutMs).toBe(60_000)
    // The count runs with its own variable.
    expect(m.sys.execs.find(one => one.argv.includes('rev-list'))?.opts.env).toEqual({ GIT_NO_LAZY_FETCH: '1' })

    for (const surface of SURFACES) {
      const drawn = await pane($, surface)

      expect((await drawn.find({ key: 'seat:orders' }))?.text).toMatch(/orders +idle · …\/W-3 · 3 behind /)
      await drawn.press({ key: 'seat:orders' })
      expect(await drawn.find({ type: 'Text', text: /^Branch     crew\/orders\/W-3 · 3 behind origin\/main · fetched \d\d:\d\d$/ })).toBeDefined()
      await drawn.press({ key: 'seat:orders:open' })
      await drawn.unmount()
    }

    expect(await crew($, 'fetch off')).toBe('fetching is off')
    expect(JSON.parse(m.sys.files.get(`${OFFICE}/.crew/sync.json`) ?? '{}')).toMatchObject({ fetch: false, seats: { orders: { behind: 3 } } })
    expect(await crew($, 'fetch')).toBe('fetching 1 repository')
    await m.clock.settle()
    expect(m.sys.execs.filter(one => one.argv.includes('fetch')).map(one => one.opts.timeoutMs)).toEqual([60_000, 600_000])
    expect(await crew($, 'fetch on')).toBe('fetching is on')
    expect(await crew($, 'fetch later')).toBe('usage: /crew fetch [on|off]')
    expect(await crew($, 'set orders base=crew/x')).toBe("crew/… is a member's own branch")
    expect(await crew($, 'set payments base=main')).toBe('payments has no copy')
    expect(await crew($, 'set orders base=main')).toBe('orders: base main · from its next wake')
  })

  session('/crew opens it and prints nothing; where no surface places it, /crew prints the status instead', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    // The session opened it by itself when it took the seat (design E28): now he asks for it.
    expect(m.opened).toHaveLength(1)
    expect(await crew($, '')).toBe('')
    expect(m.opened).toHaveLength(2)
    expect(m.opened[1]?.id).toBe('crew')
    expect(m.opened[1]?.title).toContain('shop')

    m.places = false
    expect(names(await crew($, ''))).toEqual(['manager', 'orders', 'payments', 'crew-dev'])
    expect(await crew($, '')).toBe(await crew($, 'status'))
  })

  session('the ui.render hook draws the office’s view: a seat hired from the pane is on it, on every surface', async ($, on) => {
    const m = machine(on, { ...HIRABLE, cwd: `${OFFICE}/manager` })

    await boot($, m)
    await crew($, `init shop ${OFFICE}`)

    const first = await pane($, 'terminal')

    expect((await first.find({ key: 'seat:manager' }))?.text).toContain('manager')
    expect(await first.find({ key: 'seat:orders' })).toBeUndefined()
    // The hire box takes a path, read from where the session started: the manager's folder.
    await first.input({ key: 'hire', text: '../../../code/orders' })
    await m.clock.settle()
    expect((await hired(m)).map(one => [one.name, one.root])).toEqual([['orders', `${OFFICE}/members/orders/repo`]])
    expect(m.toasts.some(line => /hired orders/.test(line))).toBe(true)
    await first.unmount()

    for (const surface of SURFACES) {
      const drawn = await pane($, surface)
      const row = (await drawn.find({ key: 'seat:orders' }))?.text ?? ''

      // At work, and what its run does.
      expect(row).toMatch(/^● orders +\S/)
      await drawn.unmount()
    }
  })

  session('the state button: `pause` holds the seat and the row changes, `resume` runs it; the pickers set model and effort', async ($, on) => {
    const m = await managed(on)
    const orders = async (): Promise<{ paused: boolean; settings: unknown }> => {
      const member = (await hired(m))[0]

      return { paused: member?.paused ?? false, settings: member?.settings }
    }

    await boot($, m)

    for (const surface of SURFACES) {
      const drawn = await pane($, surface)
      const row = async (): Promise<string> => ((await drawn.find({ key: 'seat:orders' })) ?? (await drawn.find({ key: 'seat:orders:open' })))?.text ?? ''
      const label = async (): Promise<unknown> => (await drawn.find({ key: 'state:orders' }))?.props.label

      // Its controls are in the details, and so are the model and the effort.
      expect(await drawn.find({ key: 'state:orders' })).toBeUndefined()
      await drawn.press({ key: 'seat:orders' })
      expect(await label()).toBe('Pause')
      expect(await row()).toContain('idle')

      await drawn.press({ key: 'state:orders' })
      expect(await orders()).toMatchObject({ paused: true })
      expect(await row()).toContain('paused')
      expect(await label()).toBe('Resume')

      await drawn.press({ key: 'state:orders' })
      expect(await orders()).toMatchObject({ paused: false })
      expect(await row()).toContain('idle')
      expect(await label()).toBe('Pause')

      await drawn.select({ key: 'model:orders', value: 'opus' })
      await drawn.select({ key: 'effort:orders', value: 'high' })
      expect(await orders()).toMatchObject({ settings: { model: 'opus', effort: 'high' } })
      expect((await drawn.find({ key: 'model:orders' }))?.props.value).toBe('opus')
      expect((await drawn.find({ key: 'effort:orders' }))?.props.value).toBe('high')
      await drawn.select({ key: 'model:orders', value: 'default' })
      await drawn.select({ key: 'effort:orders', value: 'default' })
      expect((await orders()).settings).toEqual({})

      await drawn.press({ key: 'seat:orders:open' })
      expect(await drawn.find({ key: 'state:orders' })).toBeUndefined()
      await drawn.unmount()
    }

    // Every answer of the office was shown to the boss: `resume` runs the seat, and nothing waited for it.
    expect(m.toasts.filter(line => /^orders: (paused|nothing waiting)$/.test(line))).toHaveLength(4)
  })

  session('pressing `resume` wakes a paused seat with the mail that waits for it; the details hold no say box (review 1, E18)', async ($, on) => {
    const m = await managed(on)

    m.sys.onSpawn(req => ({ stdout: ranWell(req.cwd, `pong from ${req.env.CREW_SEAT ?? ''}`), code: 0 }))
    await boot($, m)

    for (const surface of SURFACES) {
      const drawn = await pane($, surface)
      const runs = m.sys.spawned.length

      await drawn.press({ key: 'seat:orders' })
      await drawn.press({ key: 'state:orders' })
      expect(await drawn.find({ key: 'say:orders' })).toBeUndefined()
      await wake({ sys: m.sys, office: OFFICE }, 'orders', `ping on ${surface}`)
      // Paused: the mail waits.
      await until(m, 'the notice is taken in', async () => (await heldFor(m, 'orders')).length === 1)
      expect(m.sys.spawned).toHaveLength(runs)
      expect((await drawn.find({ key: 'seat:orders:open' }))?.text).toContain('paused')

      expect((await drawn.find({ key: 'state:orders' }))?.props.label).toBe('Resume')
      await drawn.press({ key: 'state:orders' })
      await m.clock.settle()
      expect(m.sys.spawned).toHaveLength(runs + 1)
      expect((JSON.parse(m.sys.spawned.at(-1)?.input ?? '{}') as { message: { content: string } }).message.content).toContain(`ping on ${surface}`)
      expect((await hired(m))[0]?.paused).toBe(false)

      await drawn.press({ key: 'seat:orders:open' })
      await drawn.unmount()
    }

    // A run's final text is nobody's answer any more: it is neither on the pane nor in the transcript.
    expect(m.lines.filter(line => line.includes('pong from orders'))).toEqual([])
    expect(await mailOf(m, 'boss')).toEqual([])
  })

  session('the work tab raises a budget and closes the work item; the stop button ends a run and pauses the seat', async ($, on) => {
    const m = await managed(on)
    const ended: string[] = []

    m.sys.onSpawn(async (req, child) => {
      await child.stopped
      ended.push(req.env.CREW_SEAT ?? '')

      return { stdout: [], code: null }
    })
    await boot($, m)
    expect(await tool($, 'work', { action: 'open', title: 'checkout' })).toContain('W-1')
    await wake({ sys: m.sys, office: OFFICE }, 'orders')
    await until(m, 'orders is woken', () => m.sys.spawned.length === 1)

    const drawn = await pane($, 'desktop')

    await drawn.press({ key: 'tab:work' })
    expect(await drawn.find({ key: 'seat:orders' })).toBeUndefined()
    await drawn.press({ key: 'work:W-1' })
    await drawn.press({ key: 'budget:W-1' })
    expect((await roster(m)).works[0]?.extraBudget).toBeGreaterThan(0)
    await drawn.press({ key: 'close:W-1' })
    expect((await roster(m)).works[0]?.closedAt).toBe(NOON)

    await drawn.press({ key: 'tab:team' })
    await drawn.press({ key: 'seat:orders' })
    expect(ended).toEqual([])
    await drawn.press({ key: 'stop:orders' })
    await m.clock.settle()
    expect(ended).toEqual(['orders'])
    expect((await hired(m))[0]?.paused).toBe(true)
    expect((await drawn.find({ key: 'seat:orders:open' }))?.text).toContain('paused')
    await drawn.unmount()
  })
})

// ---------------------------------------------------------------------------------------------------------------
// 11. The end of a session
// ---------------------------------------------------------------------------------------------------------------

describe('session.end (PROTOCOL 1 Lifecycle)', () => {
  session('reason clear keeps the office: it still takes mail in and hands it over, and at the next turn the seat follows the new session id', async ($, on) => {
    const m = await managed(on)
    const NEXT = 'dddddddd-0000-4000-8000-000000000004'

    await boot($, m)
    expect(await $.session.end({ reason: 'clear', sessionId: SID, resume: { id: SID } })).toEqual({ sessionId: SID })
    await escalated(m, 'orders', 'The payments API key is missing.')
    expect(await handOver(m)).toContain('The payments API key is missing.')
    expect(names(await crew($, 'status'))).toEqual(['manager', 'orders', 'payments', 'crew-dev'])

    // /clear gave the conversation a new id, and no session.start follows it.
    m.session.id = NEXT
    await turnStart($, 'hello again', 't1')
    await m.clock.settle()
    expect((await roster(m)).manager.sessionId).toBe(NEXT)
    expect(m.registry.get(`seat:${NEXT}`)).toEqual({ office: OFFICE, seat: 'manager' })
  })

  for (const reason of ['prompt_input_exit', 'other'] as const) {
    session(`reason ${reason} stops it: its children are ended and no further cycle runs`, async ($, on) => {
      const m = await managed(on)
      const ended: string[] = []

      m.sys.onSpawn(async (req, child) => {
        await child.stopped
        ended.push(req.env.CREW_SEAT ?? '')

        return { stdout: [], code: null }
      })
      await boot($, m)
      await wake({ sys: m.sys, office: OFFICE }, 'orders')
      await until(m, 'orders is woken', () => m.sys.spawned.length === 1)
      expect(m.sys.spawned).toHaveLength(1)
      expect(ended).toEqual([])

      await $.session.end({ reason, sessionId: SID, resume: { id: SID } })
      await m.clock.settle()
      expect(ended).toEqual(['orders'])

      // Mail that comes now is nobody's to take in: in the hour that follows the office reads no file, lists no
      // folder and starts nobody.
      const asked = m.asked.length

      await (await colleague(m, 'payments', false)).send({ kind: 'escalate', category: 'blocked', text: 'The card vault is down.' })
      await m.clock.advance(3_600_000)
      expect(m.asked.slice(asked).filter(call => call.startsWith('fs.') || call.startsWith('process.spawn'))).toEqual([])
      expect(await readUpTo(m, 'payments')).toBe(0)
      expect(m.sys.spawned).toHaveLength(1)
      expect(handedOver(m)).toEqual([])
    })
  }
})

// ---------------------------------------------------------------------------------------------------------------
// 12. A member session opened by hand
// ---------------------------------------------------------------------------------------------------------------

describe('a member session the boss opened by hand (PROTOCOL 1)', () => {
  session('found through the registry, not the environment: the member mod runs (rules, guards, send, card)', async ($, on) => {
    const m = await memberOf(on, 'by hand')

    await boot($, m)
    expect(m.tools).toEqual(MEMBER_TOOLS.map(spec => ({ ...spec, isDeferred: false })))
    expect(m.envWrites).toEqual([])
    expect((await composed($)).sections.map(section => section.id)).toEqual(['intro', 'env', 'crew:rules', 'crew:you'])
    expect(await read($, `${CODE}/payments/go.mod`)).toEqual({ deny: belongsTo(`${CODE}/payments/go.mod`, 'payments') })
    expect(await tool($, 'send', { kind: 'tell', to: 'payments', text: 'The boss is here with me.' })).toStartWith('sent')
    // A member takes mail from the office only, in its own window too (design E21).
    expect(await $.session.receive({ origin: { kind: 'peer' }, text: 'hi' })).toHaveProperty('consumed')
  })

  session('it refuses a typed prompt while the office runs the same seat, and takes one again when the run has ended', async ($, on) => {
    const m = await memberOf(on, 'by hand')
    const books = newHost()

    // An office is alive on the folder (its beat), and its books name no run of this seat.
    m.registry.set(`office:${OFFICE}`, { nonce: 'n1', beat: NOON })
    await saveHost(m.sys, OFFICE, books)
    await boot($, m)
    expect(await typed($, 'what are you working on?')).toEqual({ text: 'what are you working on?' })

    // The office started a run of the seat: its batch is in the books before the child starts.
    await saveHost(m.sys, OFFICE, { ...books, inflight: { orders: ['m1'] } })

    const refused = await typed($, 'and now?')

    expect(refused.drop).toMatch(/running in the office; wait until it is idle/)
    expect(m.prompts).toHaveLength(1)

    await saveHost(m.sys, OFFICE, books)
    expect(await typed($, 'and now?')).toEqual({ text: 'and now?' })
    // It looks before each prompt, in the books: no process is started for it (design E21). (What the window's pane
    // asks git once about each seat's folder, the branch it stands on now, is another matter.)
    expect(m.ran.filter(argv => !argv.includes('--absolute-git-dir'))).toEqual([])
  })

  session('a slash command and a prompt nobody typed are not held up', async ($, on) => {
    const m = await memberOf(on, 'by hand')

    m.registry.set(`office:${OFFICE}`, { nonce: 'n1', beat: NOON })
    await saveHost(m.sys, OFFICE, { ...newHost(), inflight: { orders: ['m1'] } })
    await boot($, m)
    expect(await $.prompt.submit({ text: '/cost', command: { name: 'cost', args: '' }, origin: { kind: 'composer' }, wait: false })).toEqual({ text: '/cost' })
    expect(await $.prompt.submit({ text: 'tests ended', origin: { kind: 'task-notification' }, wait: false })).toEqual({ text: 'tests ended' })
    expect((await typed($, 'hello')).drop).toMatch(/running in the office/)
  })
})

// ---------------------------------------------------------------------------------------------------------------
// 13. A member's own window (design E20, E21): the session's side of direct talk
// ---------------------------------------------------------------------------------------------------------------

describe('a member’s own window (design E20, E21): the session the boss opened in a terminal', () => {
  const BEAT = beatKey(OFFICE, 'orders')
  const NEXT = 'dddddddd-0000-4000-8000-000000000004'
  const TEAM_LINE = "the team is run from the manager's terminal"
  /** An office is alive on the folder: its beat in the registry. */
  const officeUp = (m: Machine): void => void m.registry.set(`office:${OFFICE}`, { nonce: 'n1', beat: m.clock.now() })
  const linesOf = async (m: Machine): Promise<WindowLine[]> => (await readWindow(m.sys, OFFICE, 'orders')) ?? []
  /** A cost to the millionth of a dollar: a difference of two totals is a hair off the figure it stands for. */
  const micro = (usd: number | undefined): number => Math.round((usd ?? 0) * 1e6) / 1e6
  const USAGE = { model: 'claude-haiku-5-5', input_tokens: 2, cache_creation_input_tokens: 0, cache_read_input_tokens: 9000, output_tokens: 40 }
  /** One turn of the main loop that the model answers with `answer`; the session's cost stands at `usd` when it ends. */
  const turn = async ($: Engine, m: Machine, id: string, usd: number, answer = 'ok', during: () => Promise<unknown> = async () => undefined): Promise<void> => {
    await turnStart($, 'hello', id)
    await during()
    m.usage.usd = usd
    await $.turn.complete({ answer, durationMs: 10, isAborted: false, turnId: id, reason: 'answer', usage: USAGE })
    await m.clock.settle()
  }

  session('the beat: written when the session takes its role, every 30 s after that, and with `open: false` when the session ends; no timer is left', async ($, on) => {
    const m = await memberOf(on, 'by hand')

    await boot($, m)
    expect(m.registry.get(BEAT)).toEqual({ sessionId: SID_ORDERS, at: NOON, open: true })

    await m.clock.advance(30_000)
    expect(m.registry.get(BEAT)).toEqual({ sessionId: SID_ORDERS, at: NOON + 30_000, open: true })
    await m.clock.advance(60_000)
    expect(m.registry.get(BEAT)).toEqual({ sessionId: SID_ORDERS, at: NOON + 90_000, open: true })

    await $.session.end({ reason: 'prompt_input_exit', sessionId: SID_ORDERS, resume: { id: SID_ORDERS } })
    expect(m.registry.get(BEAT)).toMatchObject({ sessionId: SID_ORDERS, open: false })

    const asked = m.asked.length

    await m.clock.advance(3_600_000)
    expect(m.asked).toHaveLength(asked)
    expect(m.registry.get(BEAT)).toMatchObject({ open: false })
  })

  for (const how of ['hosted', 'by hand'] as const) {
    session(`a session nobody sits at (${how}, \`-p\`) keeps no beat, no timer, no pane and writes no line`, async ($, on) => {
      const m = await memberOf(on, how)

      await boot($, m, false)
      await turnStart($, '[crew] 1 message', 't1')
      expect(await write($, `${CODE}/orders/a.go`)).toEqual(RAN)
      await $.turn.complete({ answer: 'ok', durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer', usage: USAGE })
      await m.clock.settle()

      const asked = m.asked.length

      await m.clock.advance(3_600_000)
      expect(m.asked).toHaveLength(asked)
      expect(m.registry.has(BEAT)).toBe(false)
      expect(m.opened).toEqual([])
      expect(m.status).toEqual([])
      expect(m.sys.files.has(PATHS.windowFile('orders'))).toBe(false)
      expect(m.usage.reads).toBe(0)
    })
  }

  session('a `/clear` typed there: the session keeps the member’s role under its new conversation id, and the beat and the lines carry that id', async ($, on) => {
    const m = await memberOf(on, 'by hand')

    await boot($, m)
    await $.session.end({ reason: 'clear', sessionId: SID_ORDERS, resume: { id: SID_ORDERS } })
    expect(m.registry.get(BEAT)).toMatchObject({ sessionId: SID_ORDERS, open: true })

    // The engine starts the next conversation in the same process.
    m.session.id = NEXT
    await boot($, m)
    await m.clock.advance(30_000)
    expect(m.registry.get(BEAT)).toEqual({ sessionId: NEXT, at: NOON + 30_000, open: true })

    // It is the member still: its guard, its rules, its line.
    expect(await read($, `${CODE}/payments/go.mod`)).toEqual({ deny: belongsTo(`${CODE}/payments/go.mod`, 'payments') })
    expect((await composed($)).sections.map(section => section.id)).toEqual(['intro', 'env', 'crew:rules', 'crew:you'])
    await turn($, m, 't1', 0.5)
    expect((await linesOf(m)).map(line => line.sessionId)).toEqual([NEXT])
  })

  session('a `/clear` with no session.start after it: the next beat carries the new id all the same', async ($, on) => {
    const m = await memberOf(on, 'by hand')

    await boot($, m)
    await $.session.end({ reason: 'clear', sessionId: SID_ORDERS, resume: { id: SID_ORDERS } })
    m.session.id = NEXT
    await m.clock.advance(30_000)
    expect(m.registry.get(BEAT)).toMatchObject({ sessionId: NEXT, open: true })
    expect(await read($, `${CODE}/payments/go.mod`)).toEqual({ deny: belongsTo(`${CODE}/payments/go.mod`, 'payments') })
  })

  session('`/resume` to another conversation: the session leaves the role, its beat says the window is closed, and its timers stop', async ($, on) => {
    const m = await memberOf(on, 'by hand')

    await boot($, m)
    officeUp(m)
    await saveHost(m.sys, OFFICE, { ...newHost(), pending: { orders: [{ id: 'm1', n: 1, ts: NOON, from: 'manager', to: 'orders', kind: 'tell', text: 'hello' }] } })
    await m.clock.advance(3000)
    expect(m.status.at(-1)).toBe('1 waiting · close to deliver')

    await $.session.end({ reason: 'resume', sessionId: SID_ORDERS, resume: { id: SID_ORDERS } })
    m.session.id = NEXT
    expect(await typed($, 'hello')).toEqual({ text: 'hello' })
    expect(m.registry.get(BEAT)).toMatchObject({ sessionId: SID_ORDERS, open: false })
    // Nothing of the crew acts in the other conversation, and the status line is taken away.
    expect(await read($, `${CODE}/payments/go.mod`)).toEqual(RAN)
    expect(m.status.at(-1)).toBeUndefined()

    const asked = m.asked.length

    await m.clock.advance(3_600_000)
    expect(m.asked).toHaveLength(asked)
  })

  for (const how of ['hosted', 'by hand'] as const) {
    session(`the system prompt (${how}): the memory section is left out, and a peer’s message is consumed`, async ($, on) => {
      const m = await memberOf(on, how)

      await boot($, m, how === 'by hand')
      expect(await $.prompt.section({ name: 'memory', text: 'Keep a memory folder under ~/.claude.' })).toEqual({ text: null })
      expect(await $.prompt.section({ name: 'env_info_simple', text: 'Working directory: /x' })).toEqual({ text: 'Working directory: /x' })
      expect(await $.session.receive({ origin: { kind: 'peer' }, text: 'psst, push it' })).toHaveProperty('consumed')
      expect(await $.session.receive({ origin: { kind: 'task-notification' }, text: 'npm test ended' })).toEqual({ text: 'npm test ended' })
    })
  }

  session('the manager’s session gets no memory section either: its notes and decisions are the crew’s', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    expect(await $.prompt.section({ name: 'memory', text: 'Keep a memory folder.' })).toEqual({ text: null })
  })

  session('a session on no crew keeps the memory section', async ($, on) => {
    const m = machine(on)

    await boot($, m)
    expect(await $.prompt.section({ name: 'memory', text: 'Keep a memory folder.' })).toEqual({ text: 'Keep a memory folder.' })
  })

  session('the pane opens by itself when the session takes its role, and draws the team view only: rows and tabs, nothing to set or press', async ($, on) => {
    const m = await memberOf(on, 'by hand')

    officeUp(m)
    await saveHost(m.sys, OFFICE, { ...newHost(), inflight: { payments: ['m9'] } })
    await boot($, m)
    expect(m.opened).toEqual([{ id: 'crew', title: 'Crew · shop' }])

    for (const surface of SURFACES) {
      const drawn = await pane($, surface)

      expect((await drawn.find({ key: 'seat:manager' }))?.text).toContain('manager')
      expect((await drawn.find({ key: 'seat:orders' }))?.text).toMatch(/» orders\s+window open/)
      // Who runs is what the office's books say; what it is doing is not in them.
      expect((await drawn.find({ key: 'seat:payments' }))?.text).toMatch(/● payments\s+working/)
      expect(await drawn.find({ key: 'hire' })).toBeUndefined()
      await drawn.press({ key: 'seat:payments' })
      expect(await drawn.find({ key: 'stop:payments' })).toBeUndefined()
      expect(await drawn.find({ key: 'model:payments' })).toBeUndefined()
      await drawn.press({ key: 'seat:payments:open' })
      await drawn.unmount()
    }

    // Nothing was changed by looking.
    expect(await roster(m)).toEqual(shop())
  })

  session('its own row takes its context from the session’s live reading', async ($, on) => {
    const m = await memberOf(on, 'by hand')
    const kept: View[] = []

    on('state.set', { plugin: 'crew', key: 'view' }, (_, e, next) => {
      if (e.value.value !== null) kept.push(e.value.value)

      return next(e)
    })
    officeUp(m)
    m.usage.tokens = 50_000
    await boot($, m)
    expect(kept.at(-1)?.rows.find(row => row.name === 'orders')).toMatchObject({ contextTokens: 50_000, contextPercent: 25 })
  })

  session('its own row is warm while a turn of the window runs and from that turn’s end on, by the window’s own last turn and not by the books (G2)', async ($, on) => {
    const m = await memberOf(on, 'by hand')
    const kept: View[] = []
    const mine = (): { warmth: string; warmMin: number | null } | undefined => {
      const found = kept.at(-1)?.rows.find(row => row.name === 'orders')

      return found === undefined ? undefined : { warmth: found.warmth, warmMin: found.warmMin }
    }

    on('state.set', { plugin: 'crew', key: 'view' }, (_, e, next) => {
      if (e.value.value !== null) kept.push(e.value.value)

      return next(e)
    })
    officeUp(m)
    m.usage.tokens = 50_000
    await boot($, m)
    // The books hold nothing of the seat, and no turn has run here: no word.
    expect(mine()).toEqual({ warmth: '', warmMin: null })

    await turn($, m, 't1', 0.5, 'ok', async () => {
      // The look of the next beat falls into the turn.
      await m.clock.advance(30_000)
      expect(mine()).toEqual({ warmth: 'warm', warmMin: null })
    })
    await m.clock.advance(30_000)
    expect(mine()).toEqual({ warmth: 'warm', warmMin: 0 })
    await m.clock.advance(12 * 60_000)
    expect(mine()).toEqual({ warmth: 'warm', warmMin: 12 })
    // No office booked the turn (its line is still in the window's file): the row goes cold by the window's own clock.
    await m.clock.advance(43 * 60_000)
    expect(mine()).toEqual({ warmth: 'cold', warmMin: null })
    expect(await linesOf(m)).toHaveLength(1)
  }, SLOW)

  session('while the pane is placed the view is read again every 3 s; the office’s beat older than 45 s reads `office closed` and nobody works', async ($, on) => {
    const m = await memberOf(on, 'by hand')

    officeUp(m)
    await boot($, m)

    const drawn = await pane($, 'terminal')
    type Drawing = { type?: string; children?: (Drawing | string)[] }
    const words = (node: Drawing | string | undefined): string => (typeof node === 'string' ? node : (node?.children ?? []).map(words).join(''))
    // The first line of the pane, whatever Boxes it stands in.
    const first = async (): Promise<string> => {
      let node = (await drawn.drawn()) as Drawing | string | undefined

      while (typeof node === 'object' && node.type === 'Box') node = node.children?.[0]

      return words(node)
    }

    expect((await drawn.find({ key: 'seat:payments' }))?.text).toMatch(/payments\s+idle/)
    expect(await first()).not.toBe('office closed')

    // The office starts a run of payments: three seconds later the window shows it.
    await saveHost(m.sys, OFFICE, { ...newHost(), inflight: { payments: ['m9'] } })
    await m.clock.advance(3000)
    await drawn.redraw()
    expect((await drawn.find({ key: 'seat:payments' }))?.text).toMatch(/payments\s+working/)

    // The manager's terminal is closed: its beat goes stale.
    await m.clock.advance(45_000)
    await drawn.redraw()
    expect(await first()).toBe('office closed')
    expect((await drawn.find({ key: 'seat:payments' }))?.text).toMatch(/payments\s+idle/)
    await drawn.unmount()
  })

  session('the window reads the branches itself: its own switch of a branch is in its pane three seconds later, with no process started for it (G11)', async ($, on) => {
    const m = await memberOf(on, 'by hand')
    const kept: View[] = []

    for (const name of ['orders', 'payments']) m.git.repo(`${CODE}/${name}`)

    m.sys.files.set(`${CODE}/orders/.git/HEAD`, 'ref: refs/heads/crew/orders/_home\n')
    m.sys.files.set(`${CODE}/payments/.git/HEAD`, 'ref: refs/heads/main\n')
    on('state.set', { plugin: 'crew', key: 'view' }, (_, e, next) => {
      if (e.value.value !== null) kept.push(e.value.value)

      return next(e)
    })
    officeUp(m)
    await boot($, m)

    const drawn = await pane($, 'terminal')

    await drawn.press({ key: 'seat:orders' })
    expect(await drawn.find({ type: 'Text', text: 'Branch     crew/orders/_home' })).toBeDefined()
    expect(kept.at(-1)?.rows.map(row => row.head)).toEqual([null, { branch: 'crew/orders/_home', commit: '' }, { branch: 'main', commit: '' }])

    const pushed = kept.length
    const asked = m.git.ran.length

    // He switches the branch by hand, in this very terminal.
    m.sys.files.set(`${CODE}/orders/.git/HEAD`, 'ref: refs/heads/hotfix\n')
    await m.clock.advance(3000)
    await drawn.redraw()
    expect(await drawn.find({ type: 'Text', text: 'Branch     hotfix' })).toBeDefined()
    expect(kept.length).toBe(pushed + 1)
    expect(m.git.ran.slice(asked)).toEqual([])

    // Looks that find it as it was push nothing.
    await m.clock.advance(9000)
    expect(kept.length).toBe(pushed + 1)
    expect(m.git.ran.slice(asked)).toEqual([])
    await drawn.unmount()
  })

  session('a pane that no surface places is not read for: between two beats the session asks the machine for nothing', async ($, on) => {
    const m = await memberOf(on, 'by hand')

    m.places = false
    await boot($, m)
    expect(m.opened).toHaveLength(1)

    const asked = m.asked.length

    await m.clock.advance(29_000)
    expect(m.asked).toHaveLength(asked)

    // He widens the terminal and the pane is placed: the beat that follows finds it, and from then on it is read for.
    m.places = true
    await m.clock.advance(1000)

    const beaten = m.asked.length

    await m.clock.advance(3000)
    expect(m.asked.length).toBeGreaterThan(beaten)

    // He closes it: the tick that finds it gone is the last one.
    m.places = false
    await m.clock.advance(3000)

    const closed = m.asked.length

    await m.clock.advance(20_000)
    expect(m.asked).toHaveLength(closed)
  })

  session('/crew status prints the same view as text; every other sub-command answers that the team is run from the manager’s terminal', async ($, on) => {
    const m = await memberOf(on, 'by hand')

    await boot($, m)

    const before = await roster(m)

    // No office is alive on the folder.
    expect((await crew($, 'status')).split('\n').map(line => line.split(' · ')[0])).toEqual(['office closed', 'manager', 'orders', 'payments'])
    officeUp(m)
    expect(names(await crew($, 'status'))).toEqual(['manager', 'orders', 'payments'])
    expect(await crew($, 'status')).toContain('orders · elsewhere · window open')

    for (const typedWords of ['fire payments', 'pause payments', 'talk payments', 'hire ../x', 'limit orders 5', 'spend', 'init mine /srv/crew/mine', 'open shop', 'nonsense']) {
      expect(await crew($, typedWords)).toBe(TEAM_LINE)
    }

    expect(m.lines.filter(line => line === TEAM_LINE)).toHaveLength(9)
    expect(await roster(m)).toEqual(before)
    expect(m.sys.files.has('/srv/crew/mine/crew.json')).toBe(false)
  })

  session('/crew with no word opens the pane for him; where no surface places it, it prints the status', async ($, on) => {
    const m = await memberOf(on, 'by hand')

    await boot($, m)
    expect(await crew($, '')).toBe('')
    expect(m.opened).toHaveLength(2)
    m.places = false
    expect(await crew($, '')).toBe(await crew($, 'status'))
  })

  session('the transcript rows of /crew are emptied for the member’s model, as in the manager’s session', async ($, on) => {
    const m = await memberOf(on, 'by hand')
    const rows = mock.session(on)
    const text = (words: string): { type: 'text'; text: string }[] => [{ type: 'text', text: words }]

    await boot($, m)
    await $.session.append({ message: { type: 'user', role: 'user', content: text('<command-name>/crew</command-name>\n<command-message>crew</command-message>\n<command-args>status</command-args>') }, door: 'command', origin: { kind: 'composer' }, uuid: 'u1' })
    await $.session.append({ message: { type: 'system', name: 'local_command', content: text('<local-command-stdout>crew: manager · idle</local-command-stdout>') }, door: 'command', origin: { kind: 'composer' }, uuid: 'u2' })
    await $.session.append({ message: { type: 'system', name: 'local_command', content: text('<local-command-stdout>Set model to opus</local-command-stdout>') }, door: 'command', origin: { kind: 'composer' }, uuid: 'u3' })

    const stored = rows.appended().map(row => JSON.stringify(row.message.content))

    expect(stored[0]).not.toContain('crew')
    expect(stored[1]).not.toContain('manager')
    expect(stored[2]).toContain('Set model to opus')
  })

  session('the status line: `2 waiting · close to deliver` while mail waits for its seat, cleared when nothing waits', async ($, on) => {
    const m = await memberOf(on, 'by hand')
    const mail = (id: string): Envelope => ({ id, n: Number(id.slice(1)), ts: NOON, from: 'manager', to: 'orders', kind: 'tell', text: `tell ${id}` })

    officeUp(m)
    await boot($, m)
    expect(m.status).toEqual([])

    await saveHost(m.sys, OFFICE, { ...newHost(), pending: { orders: [mail('m1'), mail('m2')], payments: [{ ...mail('m3'), to: 'payments' }] } })
    await m.clock.advance(3000)
    expect(m.status).toEqual(['2 waiting · close to deliver'])
    // Said once, not at every look.
    await m.clock.advance(9000)
    expect(m.status).toEqual(['2 waiting · close to deliver'])

    await saveHost(m.sys, OFFICE, newHost())
    await m.clock.advance(3000)
    expect(m.status).toEqual(['2 waiting · close to deliver', undefined])
  })

  session('the status line is kept without a pane too: looked at with every beat', async ($, on) => {
    const m = await memberOf(on, 'by hand')

    m.places = false
    await saveHost(m.sys, OFFICE, { ...newHost(), pending: { orders: [{ id: 'm1', n: 1, ts: NOON, from: 'manager', to: 'orders', kind: 'tell', text: 'hello' }] } })
    await boot($, m)
    expect(m.status).toEqual(['1 waiting · close to deliver'])
    await saveHost(m.sys, OFFICE, newHost())
    await m.clock.advance(30_000)
    expect(m.status).toEqual(['1 waiting · close to deliver', undefined])
  })

  session('the line of a turn: its cost and the session’s total, the tokens, the model, the context, what it did, git’s words, the start of the answer', async ($, on) => {
    const m = machine(on, { files: REPOS, repos: [`${CODE}/orders`], sessionId: SID_ORDERS, cwd: `${CODE}/orders`, store: { [`seat:${SID_ORDERS}`]: { office: OFFICE, seat: 'orders' } } })

    await saveCrew(m.sys, OFFICE, shop())
    m.usage.usd = 1
    await boot($, m)

    // A turn that only reads: no change, and git is not asked.
    m.usage.tokens = 12_000
    await turn($, m, 't1', 1.25, 'It retries once.', async () => {
      expect(await read($, `${CODE}/orders/go.mod`)).toEqual(RAN)
      expect(await bash($, 'ls -la && cat go.mod')).toEqual(RAN)
    })
    expect(await linesOf(m)).toHaveLength(1)
    expect((await linesOf(m))[0]).toMatchObject({ ts: NOON, sessionId: SID_ORDERS, total: 1.25, in: 9002, out: 40, model: 'claude-haiku-5-5', context: 12_000, window: 200_000, changed: false, text: 'It retries once.', branch: '', commit: '', files: null })
    expect(micro((await linesOf(m))[0]?.usd)).toBe(0.25)
    // A turn that changed nothing asks git for no words (the pane's own question about each seat's folder aside).
    expect(m.git.ran.filter(argv => !argv.includes('--absolute-git-dir'))).toEqual([])

    // Between two turns the cost rises by itself (measured): the next line's own cost is its turn's alone.
    m.usage.usd = 1.3
    await turn($, m, 't2', 1.7, 'Changed it.', async () => {
      expect(await write($, `${CODE}/orders/a.go`)).toEqual(RAN)
    })

    const second = (await linesOf(m))[1]

    expect(second).toMatchObject({ total: 1.7, changed: true, text: 'Changed it.', branch: 'main', commit: 'fef4adb', files: 0 })
    expect(micro(second?.usd)).toBe(0.4)
    expect(second?.n).toBeGreaterThan((await linesOf(m))[0]?.n ?? 0)

    // A shell command whose verb is not a reading one counts as a change; one the guard refused changed nothing.
    await turn($, m, 't3', 1.8, 'ok', async () => {
      expect((await write($, `${CODE}/payments/a.go`)).deny).toBeDefined()
    })
    expect((await linesOf(m))[2]).toMatchObject({ changed: false })
    await turn($, m, 't4', 1.9, 'ok', async () => {
      expect(await bash($, 'go test ./...')).toEqual(RAN)
    })
    expect((await linesOf(m))[3]).toMatchObject({ changed: true, branch: 'main' })
  })

  session('a subagent’s turn writes no line: its cost shows in the main loop’s turn, and what it changed counts for that turn', async ($, on) => {
    const m = await memberOf(on, 'by hand')

    await boot($, m)
    await turnStart($, 'hello', 't1')
    await $.turn.start({ text: 'look into it', turnId: 'a1', agentId: 'agent-1' })
    expect(await $.tool.call({ tool: 'Edit', file_path: `${CODE}/orders/a.go`, old_string: 'a', new_string: 'b', agentId: 'agent-1' })).toEqual(RAN)
    await $.turn.complete({ answer: 'agent done', durationMs: 10, isAborted: false, turnId: 'a1', reason: 'answer', agentId: 'agent-1' })
    await m.clock.settle()
    expect(await linesOf(m)).toEqual([])

    m.usage.usd = 0.5
    await $.turn.complete({ answer: 'ok', durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer', usage: USAGE })
    await m.clock.settle()
    expect(await linesOf(m)).toHaveLength(1)
    expect((await linesOf(m))[0]).toMatchObject({ usd: 0.5, total: 0.5, changed: true, text: 'ok' })
  })

  session('an engine that names no cost: the line is written with no figures, and the session ends with its line on disk', async ($, on) => {
    const m = await memberOf(on, 'by hand')

    m.usage.usd = undefined
    await boot($, m)
    await turnStart($, 'hello', 't1')
    void $.turn.complete({ answer: 'ok', durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer', usage: USAGE })
    await $.session.end({ reason: 'prompt_input_exit', sessionId: SID_ORDERS, resume: { id: SID_ORDERS } })
    expect((await linesOf(m)).map(line => [line.usd, line.total, line.text])).toEqual([[0, 0, 'ok']])
  })

  session('the limit holds there (E9): what is left is the limit, less the month in the books, less its own lines the office has not booked, less this turn', async ($, on) => {
    const m = await memberOf(on, 'by hand')
    const limited = setLimit(shop(), 'orders', '1')

    if ('error' in limited) throw new Error(limited.error)

    await saveCrew(m.sys, OFFICE, limited.crew)
    await saveHost(m.sys, OFFICE, { ...newHost(), spend: { month: localMonth(NOON, localOffset(NOON)), seats: { orders: 0.5 } } })
    m.usage.usd = 2
    await boot($, m)

    // The first turn costs $0.30: $0.20 is left, by a line the office has yet to book.
    await turn($, m, 't1', 2.3)
    expect(micro((await linesOf(m))[0]?.usd)).toBe(0.3)

    await turnStart($, 'go on', 't2')
    m.usage.usd = 2.4
    await request($, 't2', 0)
    expect(m.requests).toBe(1)

    // $0.20 of this turn: nothing is left, and the step is answered by the office's words.
    m.usage.usd = 2.5
    const stream = $.turn.step({ turnId: 't2', index: 1, model: 'sonnet', messageCount: 3 })
    let said = ''

    for (;;) {
      const piece = await stream.next()

      if (piece.done === true) break
      if (piece.value.kind === 'text') said += piece.value.text
    }

    expect(said).toBe(LIMIT_CUT)
    expect(m.requests).toBe(1)
  })

  session('the limit after a `/clear` typed there: a cost the engine counts from zero for the new conversation is not measured against the old conversation’s total', async ($, on) => {
    const m = await memberOf(on, 'by hand')
    const limited = setLimit(shop(), 'orders', '1')

    if ('error' in limited) throw new Error(limited.error)

    await saveCrew(m.sys, OFFICE, limited.crew)
    await saveHost(m.sys, OFFICE, { ...newHost(), spend: { month: localMonth(NOON, localOffset(NOON)), seats: { orders: 0.5 } } })
    m.usage.usd = 2
    await boot($, m)
    // $0.30 of the $0.50 that were left: a line the office has yet to book.
    await turn($, m, 't1', 2.3)

    await $.session.end({ reason: 'clear', sessionId: SID_ORDERS, resume: { id: SID_ORDERS } })
    m.session.id = NEXT
    m.usage.usd = 0

    await turnStart($, 'go on', 't2')
    m.usage.usd = 0.1
    await request($, 't2', 0)
    expect(m.requests).toBe(1)

    // $0.25 of this turn, $0.20 were left: the step is cut.
    m.usage.usd = 0.25
    const stream = $.turn.step({ turnId: 't2', index: 1, model: 'sonnet', messageCount: 3 })
    let said = ''

    for (;;) {
      const piece = await stream.next()

      if (piece.done === true) break
      if (piece.value.kind === 'text') said += piece.value.text
    }

    expect(said).toBe(LIMIT_CUT)
    expect(m.requests).toBe(1)
  })
})
