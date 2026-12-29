import type { On } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'
import type { Engine, TestBody } from 'claude-code/testing'

import { addMember, newCrew } from '../src/core/config'
import { MANAGER_TOOLS, MEMBER_RULES, MEMBER_TOOLS, managerRules, memberIdentity } from '../src/core/frames'
import { HARNESS_BACK, harnessDigest, harnessText } from '../src/core/harness'
import type { Instruction } from '../src/core/harness'
import type { CrewFile, Envelope, HostFile, SeatRecord, SeatStats } from '../src/core/types'
import { loadCrew, loadHost, newHost, readOutbox, saveCrew, saveHost } from '../src/io/office'
import { readWindow } from '../src/io/window'
import { createMember } from '../src/member/member'
import { DAY, ENGINE_SECTIONS, HOME, NOON, machine, ranWell, rest } from './helpers/kit'
import type { Machine } from './helpers/kit'

// The boss's harness in the wiring (hooks/register.tsx; G7): the three typed commands, and the manager's prompts as
// the engine receives them, with the instructions beside them. The office's side is in tests/office-harness.test.ts.

const CODE = `${HOME}/code`
const OFFICE = `${HOME}/crew/shop`
const FILE = `${OFFICE}/harness.json`
const COPY = `${OFFICE}/.crew/harness.json`
const SID = 'aaaaaaaa-0000-4000-8000-000000000001'
const SID_ORDERS = '11111111-1111-4111-8111-111111111111'

const PLAN = 'Write a plan before every order.'

function session(name: string, body: TestBody): void {
  test(name, async ($, on) => {
    try {
      await body($, on)
    } finally {
      await rest()
    }
  })
}

/** The shop's crew file: one member for each of `names`, all of which have run before. */
function shop(names: string[] = ['orders', 'payments']): CrewFile {
  let made = newCrew('shop', SID, NOON)

  for (const [at, name] of names.entries()) {
    const added = addMember(made, { name, kind: 'service', root: `${CODE}/${name}`, office: OFFICE, protect: [], sessionId: at === 0 ? SID_ORDERS : `${String(at + 1).repeat(8)}-0000-4000-8000-000000000000`, now: NOON })

    if ('error' in added) throw new Error(added.error)

    made = added.crew
  }

  return { ...made, members: made.members.map(member => ({ ...member, started: true })) }
}

const repos = (names: string[]): Record<string, string> => Object.fromEntries(names.map(name => [`${CODE}/${name}/go.mod`, `module ${name}\n`]))

/** A machine that holds the shop's office, with this session as its manager. */
async function managed(on: On, names: string[] = ['orders', 'payments'], files: Record<string, string> = {}): Promise<Machine> {
  const m = machine(on, { files: { ...repos(names), ...files }, store: { 'crew:shop': { office: OFFICE }, [`seat:${SID}`]: { office: OFFICE, seat: 'manager' } } })

  await saveCrew(m.sys, OFFICE, shop(names))

  return m
}

const boot = ($: Engine, m: Machine, interactive = true): Promise<{ cwd: string }> => $.session.start({ cwd: m.session.cwd, surface: interactive ? 'terminal' : null, isInteractive: interactive })

/** `/crew <args>` typed by the boss: what the command printed. */
async function crew($: Engine, args: string): Promise<string> {
  return (await $.command.run({ command: 'crew', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 } })).text ?? ''
}

/** A prompt the boss typed at the terminal. */
const typed = ($: Engine, text: string): ReturnType<Engine['prompt']['submit']> => $.prompt.submit({ text, origin: { kind: 'composer' }, wait: false })

const fileOf = (m: Machine): unknown => (m.sys.files.has(FILE) ? (JSON.parse(m.sys.files.get(FILE) ?? '') as unknown) : undefined)

async function books(m: Machine): Promise<HostFile> {
  const got = await loadHost(m.sys, OFFICE)

  if (got.state !== 'ok') throw new Error('no host.json that can be read')

  return got.host
}

async function until(m: Machine, what: string, done: () => boolean | Promise<boolean>): Promise<void> {
  for (let passed = 0; passed <= 600; passed++) {
    await m.clock.settle()

    if (await done()) return

    await m.clock.advance(1000)
  }

  throw new Error(`ten minutes passed and it never happened: ${what}`)
}

/** `orders` escalates from its own session, and the office hands that mail to the manager's model: the prompt as the engine received it. */
async function handOver(m: Machine, text: string, count = 1): Promise<{ text: string; context: string[] }> {
  m.sys.clock.now = m.clock.now()

  const crewFile = await loadCrew(m.sys, OFFICE)
  const orders = crewFile.state === 'ok' ? crewFile.crew.members.find(one => one.name === 'orders') : undefined

  if (orders === undefined) throw new Error('no member orders')

  const side = createMember({ sys: m.sys, office: OFFICE, seat: 'orders', cwd: orders.root, pluginRoot: '/opt/crew', sessionId: orders.sessionId, hosted: false })

  if (!(await side.start())) throw new Error('orders has no seat')

  const said = await side.send({ kind: 'escalate', category: 'blocked', text })

  if (!said.startsWith('sent')) throw new Error(said)

  const handed = (): { text: string; context: string[] }[] => m.prompts.filter(prompt => prompt.origin === 'plugin')

  await until(m, `hand-over ${count}`, () => handed().length >= count)

  return handed()[count - 1] ?? { text: '', context: [] }
}

const mailOf = (m: Machine, owner: string): Promise<Envelope[]> => readOutbox(m.sys, OFFICE, owner, [DAY])

describe('/crew instruct, /crew instructions, /crew uninstruct as the boss types them (G7 Commands)', () => {
  session('each answers with one transcript line; the instruction is in his harness.json and in the office’s copy', async ($, on) => {
    const m = await managed(on)

    await boot($, m)

    expect(await crew($, 'instruct all Never change a file under migrations/.')).toBe('instruction 1 · all · 10 tokens')
    expect(await crew($, 'instruct orders,payments Answer the boss in Turkish.')).toBe('instruction 2 · orders, payments · 7 tokens')
    expect(await crew($, `instruct manager ${PLAN}`)).toBe('instruction 3 · manager · 8 tokens')
    expect(await crew($, 'instructions')).toBe('1 · all · Never change a file under migrations/.\n2 · orders, payments · Answer the boss in Turkish.\n3 · manager · Write a plan before every order.')
    // What he wrote goes for good, so he is asked. An id there is none of is said at once.
    expect(await crew($, 'uninstruct 2')).toBe('instruction 2 is not dropped')
    m.pick = () => 'Drop'
    expect(await crew($, 'uninstruct 2')).toBe('instruction 2 dropped · orders, payments')
    expect(await crew($, 'uninstruct 2')).toBe('no instruction 2')
    expect(m.dialogs).toEqual(Array.from({ length: 2 }, () => ({ question: 'Drop instruction 2? Are you sure?\norders, payments · Answer the boss in Turkish.', labels: ['Cancel', 'Drop'] })))

    expect(m.lines.slice(-9)).toEqual([
      'instruction 1 · all · 10 tokens',
      'instruction 2 · orders, payments · 7 tokens',
      'instruction 3 · manager · 8 tokens',
      '1 · all · Never change a file under migrations/.',
      '2 · orders, payments · Answer the boss in Turkish.',
      '3 · manager · Write a plan before every order.',
      'instruction 2 is not dropped',
      'instruction 2 dropped · orders, payments',
      'no instruction 2',
    ])
    expect(fileOf(m)).toEqual({ v: 1, instructions: [{ id: 1, for: 'all', text: 'Never change a file under migrations/.' }, { id: 3, for: 'manager', text: PLAN }] })
    expect(JSON.parse(m.sys.files.get(COPY) ?? '{}')).toEqual({ v: 1, nextInstruction: 4, instructions: [{ id: 1, for: 'all', text: 'Never change a file under migrations/.' }, { id: 3, for: 'manager', text: PLAN }] })
  })

  session('the text is the rest of the line as he typed it: its quotes, its apostrophes, its spaces inside and its line breaks', async ($, on) => {
    const m = await managed(on)

    await boot($, m)

    expect(await crew($, `instruct   orders    Don't  "push";  ask first.`)).toStartWith('instruction 1 · orders · ')
    expect(await crew($, 'instruct payments Before a commit:\n  run the tests\n\n  then ask')).toStartWith('instruction 2 · payments · ')
    expect(fileOf(m)).toEqual({
      v: 1,
      instructions: [
        { id: 1, for: ['orders'], text: `Don't  "push";  ask first.` },
        { id: 2, for: ['payments'], text: 'Before a commit:\nrun the tests\nthen ask' },
      ],
    })
  })

  session('the first word after `instruct` is whom, never a command of its own: a seat may be named like the words of other commands', async ($, on) => {
    const m = await managed(on, ['orders', 'status', 'drop', 'instructions'])

    await boot($, m)

    expect(await crew($, 'instruct status Say when you are blocked.')).toBe('instruction 1 · status · 7 tokens')
    // Not "drop instruction 1": an instruction for the seat `drop`, whose text is `1`.
    expect(await crew($, 'instruct drop 1')).toBe('instruction 2 · drop · 1 tokens')
    expect(await crew($, 'instruct instructions List what you did.')).toBe('instruction 3 · instructions · 5 tokens')
    expect(await crew($, 'instruct status,drop Both of you.')).toBe('instruction 4 · status, drop · 3 tokens')
    expect((fileOf(m) as { instructions: { id: number }[] }).instructions.map(one => one.id)).toEqual([1, 2, 3, 4])
    // A word that is no seat is no command either.
    expect(await crew($, 'instruct uninstruct 1')).toBe('no member uninstruct')
    expect(await crew($, 'instruct list')).toBe('usage: /crew instruct <all|manager|name[,name]> <text>')
  })

  session('what cannot be an instruction is answered in one line and changes nothing', async ($, on) => {
    const m = await managed(on)

    await boot($, m)

    expect(await crew($, 'instruct')).toBe('usage: /crew instruct <all|manager|name[,name]> <text>')
    expect(await crew($, 'instruct orders')).toBe('usage: /crew instruct <all|manager|name[,name]> <text>')
    expect(await crew($, 'instruct orders, payments Never push.')).toBe('usage: /crew instruct <all|manager|name[,name]> <text>')
    expect(await crew($, 'instruct billing Never push.')).toBe('no member billing')
    expect(await crew($, `instruct all ${'x'.repeat(601)}`)).toBe('instruction: 601 of 600 characters')
    expect(await crew($, 'uninstruct')).toBe('usage: /crew uninstruct <id>')
    expect(await crew($, 'uninstruct all')).toBe('usage: /crew uninstruct <id>')
    expect(await crew($, 'instructions')).toBe('no instructions')
    expect(m.sys.files.has(FILE)).toBe(false)
    expect(m.sys.files.has(COPY)).toBe(false)
  })

  session('the help line of /crew names the three, and the three for hooks behind them (G8)', async ($, on) => {
    const m = machine(on, { files: repos(['orders']) })

    await boot($, m)

    const help = await crew($, 'status')

    expect(help).toStartWith('no crew here — ')
    expect(help).toContain(' · limit · spend · notes [name|shared|decisions] · sheet · share <name> <n> · refuse <name> <n> · drop <name|shared|decision> <n> · instruct · instructions · uninstruct · hook · hooks · unhook · changes · back · now · status')
    // Without a crew none of them does anything.
    expect(await crew($, 'instruct all Never push.')).toBe(help)
    expect(await crew($, 'instructions')).toBe(help)
    expect(await crew($, 'uninstruct 1')).toBe(help)
  })

  session('in a member’s own session the three change nothing: the team is run from the manager’s terminal', async ($, on) => {
    const m = machine(on, { files: repos(['orders', 'payments']), sessionId: SID_ORDERS, cwd: `${CODE}/orders`, store: { [`seat:${SID_ORDERS}`]: { office: OFFICE, seat: 'orders' } } })

    await saveCrew(m.sys, OFFICE, shop())
    await boot($, m)

    for (const typedLine of ['instruct all Never push.', 'instructions', 'uninstruct 1']) expect(await crew($, typedLine)).toBe("the team is run from the manager's terminal")

    expect(m.sys.files.has(FILE)).toBe(false)
    expect(m.sys.files.has(COPY)).toBe(false)
  })
})

describe('/crew hook, /crew hooks, /crew unhook as the boss types them (G8 Commands)', () => {
  session('each answers with one transcript line; the hook is in his harness.json and in the office’s copy, its command as words', async ($, on) => {
    const m = await managed(on)

    await boot($, m)

    expect(await crew($, 'hook orders,payments guard before Bash node check-commit.js')).toBe('hook 1 · orders, payments · guard before Bash · node check-commit.js')
    expect(await crew($, 'hook all help after * node log.js')).toBe('hook 2 · all · help after * · node log.js')
    expect(await crew($, 'hooks')).toBe('1 · orders, payments · guard before Bash · node check-commit.js\n2 · all · help after * · node log.js')
    expect(await crew($, 'unhook 2')).toBe('hook 2 is not dropped')
    m.pick = () => 'Drop'
    expect(await crew($, 'unhook 2')).toBe('hook 2 dropped · all')
    expect(await crew($, 'unhook 2')).toBe('no hook 2')
    expect(m.dialogs).toEqual(Array.from({ length: 2 }, () => ({ question: 'Drop hook 2? Are you sure?\nall · help after * · node log.js', labels: ['Cancel', 'Drop'] })))

    expect(m.lines.slice(-7)).toEqual([
      'hook 1 · orders, payments · guard before Bash · node check-commit.js',
      'hook 2 · all · help after * · node log.js',
      '1 · orders, payments · guard before Bash · node check-commit.js',
      '2 · all · help after * · node log.js',
      'hook 2 is not dropped',
      'hook 2 dropped · all',
      'no hook 2',
    ])

    const hooks = [{ id: 1, for: ['orders', 'payments'], kind: 'guard', when: 'before', tool: 'Bash', run: ['node', 'check-commit.js'] }]

    expect(fileOf(m)).toEqual({ v: 1, instructions: [], hooks })
    expect(JSON.parse(m.sys.files.get(COPY) ?? '{}')).toEqual({ v: 1, nextInstruction: 1, instructions: [], nextHook: 3, hooks })
  })

  session('the command is the rest of the line as he typed it, split without a shell: double quotes keep a path with a space in one word, and every other character is itself', async ($, on) => {
    const m = await managed(on)

    await boot($, m)

    expect(await crew($, 'hook   orders   guard   before   Bash   "C:\\Program Files\\nodejs\\node.exe"   "C:\\my tools\\check.js"  --strict')).toBe('hook 1 · orders · guard before Bash · "C:\\Program Files\\nodejs\\node.exe" "C:\\my tools\\check.js" --strict')
    expect(await crew($, "hook all help after * sh -c 'echo $HOME | cat'")).toBe("hook 2 · all · help after * · sh -c 'echo $HOME | cat'")
    expect((fileOf(m) as { hooks: { run: string[] }[] }).hooks.map(one => one.run)).toEqual([
      ['C:\\Program Files\\nodejs\\node.exe', 'C:\\my tools\\check.js', '--strict'],
      ['sh', '-c', "'echo", '$HOME', '|', "cat'"],
    ])
  })

  session('whom is the first word after `hook`, never a command of its own; a typed name must be a seat', async ($, on) => {
    const m = await managed(on, ['orders', 'hooks', 'drop'])

    await boot($, m)

    expect(await crew($, 'hook hooks help after * node log.js')).toBe('hook 1 · hooks · help after * · node log.js')
    expect(await crew($, 'hook drop,orders guard before Edit node check.js')).toBe('hook 2 · drop, orders · guard before Edit · node check.js')
    expect(await crew($, 'hook billing guard before Bash node check.js')).toBe('no member billing')
    expect(await crew($, 'hook unhook 1')).toBe('usage: /crew hook <all|manager|name[,name]> <guard|help> <before|after> <tool|*> <command>')
  })

  session('what cannot be a hook is answered in one line and changes nothing: a guard `after` gets the usage line', async ($, on) => {
    const m = await managed(on)

    await boot($, m)

    const usage = 'usage: /crew hook <all|manager|name[,name]> <guard|help> <before|after> <tool|*> <command>'

    expect(await crew($, 'hook')).toBe(usage)
    expect(await crew($, 'hook orders guard before Bash')).toBe(usage)
    expect(await crew($, 'hook orders guard after Bash node check.js')).toBe(usage)
    expect(await crew($, 'hook orders guard before Bash node "check.js')).toBe(usage)
    expect(await crew($, 'hook orders, payments guard before Bash node check.js')).toBe(usage)
    expect(await crew($, 'unhook')).toBe('usage: /crew unhook <id>')
    expect(await crew($, 'unhook all')).toBe('usage: /crew unhook <id>')
    expect(await crew($, 'hooks')).toBe('no hooks')
    expect(m.sys.files.has(FILE)).toBe(false)
    expect(m.sys.files.has(COPY)).toBe(false)
  })

  session('without a crew, and in a member’s own session, the three change nothing', async ($, on) => {
    const m = machine(on, { files: repos(['orders', 'payments']), sessionId: SID_ORDERS, cwd: `${CODE}/orders`, store: { [`seat:${SID_ORDERS}`]: { office: OFFICE, seat: 'orders' } } })

    await saveCrew(m.sys, OFFICE, shop())
    await boot($, m)

    for (const typedLine of ['hook all help after * node log.js', 'hooks', 'unhook 1']) expect(await crew($, typedLine)).toBe("the team is run from the manager's terminal")

    expect(m.sys.files.has(FILE)).toBe(false)
    expect(m.sys.files.has(COPY)).toBe(false)
  })
})

describe('the manager reads the boss’s instructions as context beside a prompt (G7)', () => {
  const BLOCK = harnessText([{ id: 1, for: 'manager', text: PLAN }])

  session('beside the boss’s own prompt: once, and again only when the list changed; the prompt itself is as he typed it', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await crew($, `instruct manager ${PLAN}`)
    await crew($, 'instruct orders Not for the manager.')

    expect(await typed($, 'Add discount codes.')).toMatchObject({ text: 'Add discount codes.' })
    expect(m.prompts.at(-1)).toMatchObject({ text: 'Add discount codes.', context: [`[crew] the boss's instructions for you (they hold until the boss changes them)\n  1. ${PLAN}`] })
    await m.clock.settle()
    expect((await books(m)).seats.manager?.harnessSeen?.sessionId).toBe(SID)

    expect(await typed($, 'And gift cards.')).toMatchObject({ text: 'And gift cards.' })
    expect(m.prompts.at(-1)?.context).toEqual([])

    await crew($, 'instruct all Never change a file under migrations/.')
    await typed($, 'Go on.')
    expect(m.prompts.at(-1)?.context).toEqual([harnessText([{ id: 1, for: 'manager', text: PLAN }, { id: 3, for: 'all', text: 'Never change a file under migrations/.' }])])
    await m.clock.settle()

    m.pick = () => 'Drop'
    await crew($, 'uninstruct 1')
    await crew($, 'uninstruct 3')
    await typed($, 'And now?')
    expect(m.prompts.at(-1)?.context).toEqual(['[crew] the boss took the instructions for you back'])
    await m.clock.settle()
    await typed($, 'Still there?')
    expect(m.prompts.at(-1)?.context).toEqual([])
  })

  session('it is set only when the prompt entered: a prompt the engine dropped has told the conversation nothing, and the next one carries the list', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await crew($, `instruct manager ${PLAN}`)

    m.entering = () => 'the queue is full'
    expect(await typed($, 'Add discount codes.')).toMatchObject({ drop: 'the queue is full' })
    await m.clock.settle()
    expect((await books(m)).seats.manager?.harnessSeen).toBeUndefined()

    m.entering = () => undefined
    await typed($, 'Add discount codes.')
    expect(m.prompts.at(-1)?.context).toEqual([BLOCK])
    await m.clock.settle()
    await typed($, 'And gift cards.')
    expect(m.prompts.at(-1)?.context).toEqual([])
  })

  session('a hand-over of team mail is headed with the block, and nothing is put beside it: the list is read once, whether or not the mod’s own prompt hook sees the hand-over', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await crew($, `instruct manager ${PLAN}`)

    const first = await handOver(m, 'The schema changed under me.')

    expect(first.text).toStartWith(`${BLOCK}\n\n[crew] 1 message\n\n#or1 escalate from orders`)
    expect(first.context).toEqual([])
    await m.clock.settle()
    expect((await books(m)).seats.manager?.harnessSeen?.sessionId).toBe(SID)

    // The turn it starts is a mail turn all the same: the office knows its own prompt by its start.
    await $.turn.start({ text: `The crew plugin sent a message: ${first.text}`, turnId: 't1' })
    expect((await $.tool.call({ tool: 'Bash', command: 'ls' })).deny).toStartWith('This turn was started by team mail.')
    await $.turn.complete({ answer: 'ok', durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer' })
    await m.clock.settle()

    // The conversation has read them: the next hand-over is the frame alone, and so is the boss's next prompt.
    expect((await handOver(m, 'And the index is gone.', 2)).text).toStartWith('[crew] 1 message\n\n#or2 escalate from orders')
    expect((await mailOf(m, 'orders')).map(env => env.id)).toEqual(['or1', 'or2'])
    await typed($, 'What happened?')
    expect(m.prompts.at(-1)?.context?.filter(text => text.startsWith('[crew] the boss'))).toEqual([])
  })

  session('a hand-over the engine drops has delivered nothing: the one that enters is headed with the block', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await crew($, `instruct manager ${PLAN}`)

    let drops = 1

    m.entering = prompt => (prompt.origin === 'plugin' && drops-- > 0 ? 'busy' : undefined)
    expect((await handOver(m, 'The schema changed under me.', 1)).text).toStartWith(BLOCK)
    await m.clock.settle()
    expect((await books(m)).seats.manager?.harnessSeen).toBeUndefined()

    // The office tries again after its wait: the same mail, headed with the block again.
    expect((await handOver(m, 'And the index is gone.', 2)).text).toStartWith(BLOCK)
    await m.clock.settle()
    expect((await books(m)).seats.manager?.harnessSeen?.sessionId).toBe(SID)
  })

  session('a conversation that reads the manager rules as context reads the instructions behind them', async ($, on) => {
    const m = machine(on, { files: repos(['orders']), cwd: `${OFFICE}/manager` })

    // The boss talked to this session for a while, then made it the manager's.
    m.session.turns = 3
    await boot($, m)
    await crew($, `init shop ${OFFICE}`)
    await crew($, `instruct manager ${PLAN}`)

    const team = await loadCrew(m.sys, OFFICE)

    if (team.state !== 'ok') throw new Error('no crew.json')

    await typed($, 'Add discount codes.')
    expect(m.prompts.at(-1)?.context).toEqual([managerRules(team.crew, OFFICE), BLOCK])
  })
})

describe('a member’s run reads them at the head of its mail, and nowhere else (G7)', () => {
  session('the run’s prompt is the office’s frame with the block first; the member’s own session attaches nothing to it', async ($, on) => {
    const m = await managed(on)
    const inputs: string[] = []

    m.sys.onSpawn(req => {
      inputs.push((JSON.parse(req.input) as { message: { content: string } }).message.content)

      return { stdout: ranWell(req.cwd, 'Seen.'), code: 0 }
    })
    await boot($, m)
    await crew($, 'instruct orders Answer the boss in Turkish.')
    expect(String((await $.tool.call({ tool: 'mcp__crew__work', action: 'open', title: 'checkout' })).result)).toStartWith('W-1 opened')
    expect((await $.tool.call({ tool: 'mcp__crew__send', kind: 'order', to: 'orders', work: 'W-1', text: 'Build the endpoint.' })).result).toBe('sent #m1 to orders')
    await until(m, 'the run of orders', () => inputs.length > 0)

    expect(inputs[0]).toStartWith("[crew] the boss's instructions for you (they hold until the boss changes them)\n  1. Answer the boss in Turkish.\n\n[crew] 1 message\n\n#m1 order from manager · W-1\n  Build the endpoint.")
  })

  session('in the run itself the prompt passes as the office wrote it: no context is put beside it', async ($, on) => {
    const m = machine(on, { files: { ...repos(['orders', 'payments']), [FILE]: '{"v":1,"instructions":[{"id":1,"for":"all","text":"Never push."}]}\n', [COPY]: '{"v":1,"nextInstruction":2,"instructions":[{"id":1,"for":"all","text":"Never push."}]}\n' }, sessionId: SID_ORDERS, cwd: `${CODE}/orders`, env: { CREW_SEAT: 'orders', CREW_OFFICE: OFFICE } })

    await saveCrew(m.sys, OFFICE, shop())
    await boot($, m, false)

    const frame = "[crew] the boss's instructions for you (they hold until the boss changes them)\n  1. Never push.\n\n[crew] 1 message\n\n#m1 order from manager · W-1\n  Build the endpoint."

    await $.prompt.submit({ text: frame, origin: { kind: 'sdk' }, wait: false })
    expect(m.prompts.at(-1)).toMatchObject({ text: frame, context: [] })
  })
})

describe('with no harness.json the wiring is what it was (G7)', () => {
  session('the manager’s tools, its system prompt and its prompts: the same lists and the same bytes, with a harness or without', async ($, on) => {
    const m = await managed(on)

    await boot($, m)

    const without = { tools: JSON.stringify(m.tools), sections: JSON.stringify((await $.prompt.compose({ model: 'claude-fable-5', promptModel: 'claude-fable-5', surfaces: ['terminal'], tools: [], outputStyle: null, traits: [] })).sections) }

    expect(m.tools.map(tool => tool.name)).toEqual(['send', 'card', 'work', 'status', 'spend', 'command', 'change', 'note', 'decide'])
    expect(m.tools.map(tool => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema }))).toEqual(MANAGER_TOOLS.map(spec => ({ name: spec.name, description: spec.description, inputSchema: spec.inputSchema })))
    expect(without.sections).toBe(JSON.stringify([...ENGINE_SECTIONS, { id: 'crew:manager', text: managerRules(shop(), OFFICE), scope: 'session' }]))
    expect(await typed($, 'hello')).toEqual({ text: 'hello' })
    expect(m.prompts.at(-1)).toEqual({ text: 'hello', context: [], origin: 'composer', command: undefined })
    await m.clock.settle()
    expect([...m.sys.files.keys()].filter(path => path.includes('harness'))).toEqual([])
    expect(JSON.stringify(await books(m))).not.toContain('harness')

    // With a harness: no tool more, no section more, no changed word in either. What changes is beside a prompt.
    await crew($, `instruct all ${PLAN}`)
    expect(JSON.stringify(m.tools)).toBe(without.tools)
    expect(JSON.stringify((await $.prompt.compose({ model: 'claude-fable-5', promptModel: 'claude-fable-5', surfaces: ['terminal'], tools: [], outputStyle: null, traits: [] })).sections)).toBe(without.sections)
  })

  const HELD = { [FILE]: '{"v":1,"instructions":[{"id":1,"for":"all","text":"Never push."}]}\n', [COPY]: '{"v":1,"nextInstruction":2,"instructions":[{"id":1,"for":"all","text":"Never push."}]}\n' }

  for (const [what, files] of [
    ['in an office without a harness', {}],
    ['in an office that holds one', HELD],
  ] as const) {
    session(`a member’s run ${what}: its two tools and its two sections are the bytes they always were`, async ($, on) => {
      const team = shop()
      const [orders] = team.members

      if (orders === undefined) throw new Error('the shop has no orders')

      const m = machine(on, { files: { ...repos(['orders', 'payments']), ...files }, sessionId: SID_ORDERS, cwd: `${CODE}/orders`, env: { CREW_SEAT: 'orders', CREW_OFFICE: OFFICE } })

      await saveCrew(m.sys, OFFICE, team)
      await boot($, m, false)

      expect(m.tools.map(tool => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema }))).toEqual(MEMBER_TOOLS.map(spec => ({ name: spec.name, description: spec.description, inputSchema: spec.inputSchema })))
      expect((await $.prompt.compose({ model: 'claude-sonnet-5', promptModel: 'claude-sonnet-5', surfaces: ['terminal'], tools: [], outputStyle: null, traits: [] })).sections).toEqual([...ENGINE_SECTIONS, { id: 'crew:rules', text: MEMBER_RULES, scope: 'session' }, { id: 'crew:you', text: memberIdentity(orders, team), scope: 'session' }])
    })
  }
})

// ---------------------------------------------------------------------------------------------------------------
// A member's own window (G7): the session itself puts the list beside the boss's prompt
// ---------------------------------------------------------------------------------------------------------------

describe('a member’s own window: the boss’s instructions ride his prompt as context, attached by the member’s own session (G7)', () => {
  const PUSH: Instruction = { id: 1, for: 'all', text: 'Never push.' }
  const TURKISH: Instruction = { id: 2, for: ['orders'], text: 'Answer the boss in Turkish.' }
  const CARDS: Instruction = { id: 3, for: ['payments'], text: 'Never log a card number.' }
  const copyText = (...instructions: Instruction[]): string => `${JSON.stringify({ v: 1, nextInstruction: 4, instructions })}\n`
  const USAGE = { model: 'claude-haiku-5-5', input_tokens: 2, cache_creation_input_tokens: 0, cache_read_input_tokens: 9000, output_tokens: 40 }

  /** The session of `orders` that the boss opened by hand in a terminal, in an office that holds `files`. */
  async function windowed(on: On, files: Record<string, string> = {}): Promise<Machine> {
    const m = machine(on, { files: { ...repos(['orders', 'payments']), ...files }, sessionId: SID_ORDERS, cwd: `${CODE}/orders`, store: { [`seat:${SID_ORDERS}`]: { office: OFFICE, seat: 'orders' } } })

    await saveCrew(m.sys, OFFICE, shop())

    return m
  }

  /** A prompt the boss types in the window and the turn it starts, to its end: the context the engine received beside it. */
  async function said($: Engine, m: Machine, text: string, turnId: string): Promise<string[]> {
    await typed($, text)

    const context = m.prompts.at(-1)?.context ?? []

    await $.turn.start({ text, turnId })
    await $.turn.complete({ answer: 'ok', durationMs: 10, isAborted: false, turnId, reason: 'answer', usage: USAGE })
    await m.clock.settle()

    return context
  }

  const linesOf = async (m: Machine): Promise<(string | undefined)[]> => ((await readWindow(m.sys, OFFICE, 'orders')) ?? []).map(line => line.harness)

  session('the first prompt carries the seat’s list beside it, the prompt itself is as he typed it, and the turn’s line carries the digest of that list', async ($, on) => {
    const m = await windowed(on, { [COPY]: copyText(PUSH, TURKISH, CARDS) })

    await boot($, m)
    await typed($, 'hello')
    expect(m.prompts.at(-1)).toEqual({ text: 'hello', context: ["[crew] the boss's instructions for you (they hold until the boss changes them)\n  1. Never push.\n  2. Answer the boss in Turkish."], origin: 'composer', command: undefined })
    await $.turn.start({ text: 'hello', turnId: 't1' })
    await $.turn.complete({ answer: 'ok', durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer', usage: USAGE })
    await m.clock.settle()
    expect(await linesOf(m)).toEqual([harnessDigest([PUSH, TURKISH])])
  })

  session('an unchanged list is not attached again; a changed list is, whole; a dropped list is said to be taken back, once', async ($, on) => {
    const m = await windowed(on, { [COPY]: copyText(PUSH) })

    await boot($, m)
    expect(await said($, m, 'one', 't1')).toEqual([harnessText([PUSH])])
    expect(await said($, m, 'two', 't2')).toEqual([])
    expect(await said($, m, 'three', 't3')).toEqual([])

    await m.sys.write(COPY, copyText(PUSH, TURKISH))
    expect(await said($, m, 'four', 't4')).toEqual([harnessText([PUSH, TURKISH])])
    expect(await said($, m, 'five', 't5')).toEqual([])

    await m.sys.write(COPY, copyText(CARDS))
    expect(await said($, m, 'six', 't6')).toEqual([HARNESS_BACK])
    expect(await said($, m, 'seven', 't7')).toEqual([])
    expect(await linesOf(m)).toEqual([harnessDigest([PUSH]), undefined, undefined, harnessDigest([PUSH, TURKISH]), undefined, '', undefined])
  })

  session('a prompt the engine dropped told the conversation nothing: the next prompt carries the list', async ($, on) => {
    const m = await windowed(on, { [COPY]: copyText(PUSH) })

    await boot($, m)
    m.entering = () => 'the queue is full'
    expect(await typed($, 'one')).toMatchObject({ drop: 'the queue is full' })
    expect(m.prompts.at(-1)?.context).toEqual([harnessText([PUSH])])
    m.entering = () => undefined
    expect(await said($, m, 'two', 't1')).toEqual([harnessText([PUSH])])
    expect(await said($, m, 'three', 't2')).toEqual([])
  })

  session('the office closed for the whole life of the window: the seat is told once, and the window opened again does not tell it a second time', async ($, on) => {
    const m = await windowed(on, { [COPY]: copyText(PUSH) })

    // No office beat in the registry: nobody takes a line, nobody writes the books.
    await boot($, m)
    expect(await said($, m, 'one', 't1')).toEqual([harnessText([PUSH])])
    expect(await said($, m, 'two', 't2')).toEqual([])
    await $.session.end({ reason: 'prompt_input_exit', sessionId: SID_ORDERS, resume: { id: SID_ORDERS } })
    await m.clock.settle()

    // The boss opens it again: the session starts anew, with nothing in its memory.
    await boot($, m)
    expect(await said($, m, 'three', 't3')).toEqual([])
    expect(await linesOf(m)).toEqual([harnessDigest([PUSH]), undefined, undefined])
    expect([...m.sys.files.keys()].filter(path => path.endsWith('host.json'))).toEqual([])
  })

  session('a session of the member that nobody sits at (`-p`, started by hand) attaches nothing: it writes no line that could say so', async ($, on) => {
    const m = await windowed(on, { [COPY]: copyText(PUSH) })

    await boot($, m, false)
    await $.prompt.submit({ text: 'hello', origin: { kind: 'sdk' }, wait: false })
    expect(m.prompts.at(-1)).toMatchObject({ text: 'hello', context: [] })
  })

  session('with no harness in the office the window’s prompt passes as typed, and nothing of a harness is written', async ($, on) => {
    const m = await windowed(on)

    await boot($, m)
    expect(await typed($, 'hello')).toEqual({ text: 'hello' })
    expect(m.prompts.at(-1)).toEqual({ text: 'hello', context: [], origin: 'composer', command: undefined })
    expect(await said($, m, 'again', 't1')).toEqual([])
    expect(await linesOf(m)).toEqual([undefined])
    expect(m.sys.files.get(`${OFFICE}/.crew/window/orders.jsonl`)).not.toContain('harness')
    expect([...m.sys.files.keys()].filter(path => path.includes('harness'))).toEqual([])
  })
})

// ---------------------------------------------------------------------------------------------------------------
// A member's own window (G9, G10): the session itself puts what a new conversation is given beside the first prompt
// ---------------------------------------------------------------------------------------------------------------

describe('a member’s own window: the first prompt of a new conversation carries its service document and what the last one left, as one block of context (G9, G10)', () => {
  const ROOT = `${OFFICE}/members/orders/repo`
  const DOC = `${OFFICE}/members/orders/SERVICE.md`
  const PUSH: Instruction = { id: 1, for: 'all', text: 'Never push.' }
  const COPY_TEXT = `${JSON.stringify({ v: 1, nextInstruction: 2, instructions: [PUSH] })}\n`
  const USAGE = { model: 'claude-haiku-5-5', input_tokens: 2, cache_creation_input_tokens: 0, cache_read_input_tokens: 9000, output_tokens: 40 }
  const RECORD: SeatRecord = { at: NOON - 2 * 24 * 3_600_000, task: 'W-3 Add discount codes to checkout', last: 'Discount codes are validated in checkout.ts; tests pass', branch: 'crew/orders/W-3', commit: 'bff67ce', files: 3, names: [] }
  const LEFT_HEAD = '[crew] left by your last conversation ('
  const LEFT_LINES = '\n  task     W-3 Add discount codes to checkout\n  last     Discount codes are validated in checkout.ts; tests pass\n  changed  3 files · crew/orders/W-3 · bff67ce'
  const HANDED = '[crew] your conversation is new. Your service document:\n--- your service document\n  # orders\n  Takes orders.'

  /** The shop with `orders` in a copy of the boss's repo; `started`: it has run before. */
  function copies(started = true): CrewFile {
    let made = newCrew('shop', SID, NOON)

    for (const input of [
      { name: 'orders', root: `${CODE}/shop`, source: `${CODE}/shop`, sessionId: SID_ORDERS },
      { name: 'payments', root: `${CODE}/payments`, sessionId: '22222222-0000-4000-8000-000000000000' },
    ]) {
      const added = addMember(made, { ...input, kind: 'service', office: OFFICE, protect: [], now: NOON })

      if ('error' in added) throw new Error(added.error)

      made = added.crew
    }

    return { ...made, members: made.members.map(member => ({ ...member, started: member.name === 'orders' ? started : true })) }
  }

  /** The session of `orders` that the boss opened by hand, in an office whose books hold `seat` for it and whose folder holds `files`. */
  async function windowed(on: On, seat: Partial<SeatStats> | undefined, files: Record<string, string> = { [DOC]: '# orders\nTakes orders.\n' }, env?: Record<string, string>, crew: CrewFile = copies()): Promise<Machine> {
    const m = machine(on, { files: { [`${ROOT}/go.mod`]: 'module shop\n', ...repos(['payments']), ...files }, sessionId: SID_ORDERS, cwd: ROOT, ...(env === undefined ? { store: { [`seat:${SID_ORDERS}`]: { office: OFFICE, seat: 'orders' } } } : { env }) })

    await saveCrew(m.sys, OFFICE, crew)
    if (seat !== undefined) await saveHost(m.sys, OFFICE, { ...newHost(), seats: { orders: seat as SeatStats } })

    return m
  }

  /** A prompt the boss types in the window and the turn it starts, to its end: the context the engine received beside it. */
  async function said($: Engine, m: Machine, text: string, turnId: string): Promise<string[]> {
    await typed($, text)

    const context = m.prompts.at(-1)?.context ?? []

    await $.turn.start({ text, turnId })
    await $.turn.complete({ answer: 'Looked at it.', durationMs: 10, isAborted: false, turnId, reason: 'answer', usage: USAGE })
    await m.clock.settle()

    return context
  }

  const marks = async (m: Machine): Promise<(true | undefined)[]> => ((await readWindow(m.sys, OFFICE, 'orders')) ?? []).map(line => line.arrival)
  const NEW = { arrival: { sessionId: SID_ORDERS, left: RECORD }, cleared: true }

  session('the first prompt with no mail first: the prompt is as he typed it, one block stands beside it (what was left, then the document), and the turn’s line says so', async ($, on) => {
    const m = await windowed(on, NEW)

    await boot($, m)
    expect(await typed($, 'hello')).toEqual({ text: 'hello', context: [expect.stringContaining(LEFT_HEAD)] })

    const [block = '', ...more] = m.prompts.at(-1)?.context ?? []

    expect(more).toEqual([])
    expect(block).toMatch(/^\[crew\] left by your last conversation \(2026-11-0[78]\)\n/)
    expect(block.slice(block.indexOf('\n'))).toBe(`${LEFT_LINES}\n\n${HANDED}`)
    expect(m.prompts.at(-1)).toMatchObject({ text: 'hello', origin: 'composer', command: undefined })
    await $.turn.start({ text: 'hello', turnId: 't1' })
    await $.turn.complete({ answer: 'ok', durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer', usage: USAGE })
    await m.clock.settle()
    expect(await marks(m)).toEqual([true])
  })

  session('told once: the second prompt of the conversation, and every later one, passes as typed', async ($, on) => {
    const m = await windowed(on, NEW)

    await boot($, m)
    expect(await said($, m, 'one', 't1')).toHaveLength(1)
    expect(await said($, m, 'two', 't2')).toEqual([])
    expect(await typed($, 'three')).toEqual({ text: 'three' })
    expect(await marks(m)).toEqual([true, undefined])
  })

  session('with the boss’s instructions due as well they are two blocks: the instructions’ own first, as it always reads, then the block of the new conversation', async ($, on) => {
    const m = await windowed(on, NEW, { [DOC]: '# orders\nTakes orders.\n', [COPY]: COPY_TEXT })

    await boot($, m)

    const context = await said($, m, 'hello', 't1')

    expect(context).toHaveLength(2)
    expect(context[0]).toBe(harnessText([PUSH]))
    expect(context[1]).toStartWith(LEFT_HEAD)
    expect(context[1]).toEndWith(HANDED)
    expect(await said($, m, 'again', 't2')).toEqual([])
    expect(((await readWindow(m.sys, OFFICE, 'orders')) ?? []).map(line => [line.harness, line.arrival])).toEqual([[harnessDigest([PUSH]), true], [undefined, undefined]])
  })

  session('mail came first (the books hold no mark for the conversation): a prompt typed afterwards carries nothing', async ($, on) => {
    const m = await windowed(on, { record: RECORD })

    await boot($, m)
    expect(await typed($, 'hello')).toEqual({ text: 'hello' })
    expect(await said($, m, 'again', 't1')).toEqual([])
    expect(await marks(m)).toEqual([undefined])
  })

  session('a prompt the engine dropped told the conversation nothing: the next prompt carries the block', async ($, on) => {
    const m = await windowed(on, NEW)

    await boot($, m)
    m.entering = () => 'the queue is full'
    expect(await typed($, 'one')).toMatchObject({ drop: 'the queue is full' })
    m.entering = () => undefined
    expect(await said($, m, 'two', 't1')).toHaveLength(1)
    expect(await said($, m, 'three', 't2')).toEqual([])
  })

  session('the office closed for the whole life of the window: the conversation is told once, and the window opened again does not tell it a second time', async ($, on) => {
    const m = await windowed(on, NEW)

    // No office beat in the registry: nobody takes a line, and the mark stays in the books.
    await boot($, m)
    expect(await said($, m, 'one', 't1')).toHaveLength(1)
    expect(await said($, m, 'two', 't2')).toEqual([])
    await $.session.end({ reason: 'prompt_input_exit', sessionId: SID_ORDERS, resume: { id: SID_ORDERS } })
    await m.clock.settle()

    await boot($, m)
    expect(await said($, m, 'three', 't3')).toEqual([])
    expect(await marks(m)).toEqual([true, undefined, undefined])
    expect((await books(m)).seats.orders?.arrival?.sessionId).toBe(SID_ORDERS)
  })

  session('a new hire’s first prompt in its window carries its service document, and nothing of a last conversation', async ($, on) => {
    const m = await windowed(on, undefined, { [DOC]: '# orders\nTakes orders.\n' }, undefined, copies(false))

    await boot($, m)
    expect(await said($, m, 'hello', 't1')).toEqual([HANDED])
    expect(await said($, m, 'again', 't2')).toEqual([])
  })

  session('never in a run the office started: the frame passes as the office wrote it, with no context beside it', async ($, on) => {
    const m = await windowed(on, NEW, undefined, { CREW_SEAT: 'orders', CREW_OFFICE: OFFICE })

    await boot($, m, false)
    await $.prompt.submit({ text: '[crew] 1 message\n\n#m1 order from manager · W-1\n  Build the endpoint.', origin: { kind: 'sdk' }, wait: false })
    expect(m.prompts.at(-1)).toMatchObject({ context: [] })
  })

  session('a session of the member that nobody sits at (`-p`, started by hand) attaches nothing: it writes no line that could say so', async ($, on) => {
    const m = await windowed(on, NEW)

    await boot($, m, false)
    await $.prompt.submit({ text: 'hello', origin: { kind: 'sdk' }, wait: false })
    expect(m.prompts.at(-1)).toMatchObject({ text: 'hello', context: [] })
  })

  session('a plain Claude Code session in the boss’s repository holds no seat: its prompt passes as typed, whatever the office holds for the member that works on that folder', async ($, on) => {
    const m = machine(on, { files: { [`${CODE}/shop/go.mod`]: 'module shop\n', [DOC]: '# orders\nTakes orders.\n' }, sessionId: '99999999-0000-4000-8000-000000000000', cwd: `${CODE}/shop` })

    await saveCrew(m.sys, OFFICE, copies())
    await saveHost(m.sys, OFFICE, { ...newHost(), seats: { orders: NEW as SeatStats } })
    await boot($, m)
    expect(await typed($, 'hello')).toEqual({ text: 'hello' })
    expect(m.prompts.at(-1)).toMatchObject({ text: 'hello', context: [] })
    expect(await readWindow(m.sys, OFFICE, 'orders')).toEqual([])
  })

  session('with no service document and no record the window’s prompt passes byte for byte as typed, in a new conversation too', async ($, on) => {
    const m = await windowed(on, { arrival: { sessionId: SID_ORDERS }, cleared: true }, {})

    await boot($, m)
    expect(await typed($, 'hello')).toEqual({ text: 'hello' })
    expect(m.prompts.at(-1)).toEqual({ text: 'hello', context: [], origin: 'composer', command: undefined })
    expect(await said($, m, 'again', 't1')).toEqual([])
    expect(await said($, m, 'once more', 't2')).toEqual([])
  })
})
