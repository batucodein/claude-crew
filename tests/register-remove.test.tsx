import type { On } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'
import type { Engine, TestBody } from 'claude-code/testing'

import { TYPED_BY_BOSS } from '../src/core/commands'
import { addMember, newCrew } from '../src/core/config'
import { loadCrew, saveCrew } from '../src/io/office'
import { HOME, NOON, machine, rest } from './helpers/kit'
import type { Machine } from './helpers/kit'
import { SLOW } from './helpers/slow'

// The commands that delete something, as the boss types them (hooks/register.tsx; PROTOCOL 10 and 20): who may type them, what
// is asked, and what he reads. What is deleted is in tests/office-remove.test.ts and tests/crew-remove.test.ts.

const CODE = `${HOME}/code`
const OFFICE = `${HOME}/crew/shop`
const SID = 'aaaaaaaa-0000-4000-8000-000000000001'
const OTHER = 'bbbbbbbb-0000-4000-8000-000000000002'
const SID_ORDERS = '11111111-1111-4111-8111-111111111111'
const COPY = `${OFFICE}/members/orders/repo`
const QUESTION = `Delete the crew shop and all its files. Are you sure?\nThis deletes ${OFFICE}: 1 member (orders), their copies and notes, all conversations, the cost history.\nYour own folders and branches are not touched.`

function session(name: string, body: TestBody, limit: { timeoutMs?: number } = {}): void {
  test(name, limit, async ($, on) => {
    try {
      await body($, on)
    } finally {
      await rest()
    }
  })
}

/** A machine with the office of the shop on it, whose one member works in a copy. The session is its manager's, or, with `elsewhere`, one that has nothing to do with a crew. */
async function shop(on: On, init: { elsewhere?: true; cwd?: string } = {}): Promise<Machine> {
  const m = machine(on, {
    files: { [`${CODE}/orders/go.mod`]: 'module orders\n', [`${COPY}/go.mod`]: 'module orders\n', [`${OFFICE}/cards/orders.md`]: 'x', [`${OFFICE}/manager/.keep`]: '', '/work/a.txt': 'x' },
    ...(init.elsewhere === true ? { sessionId: OTHER, cwd: init.cwd ?? '/work' } : {}),
  })
  const repo = m.git.repo(`${CODE}/orders`)

  repo.trees.set(COPY, 'crew/orders/_home')
  repo.branches.add('crew/orders/_home')
  m.registry.set('crew:shop', { office: OFFICE })
  m.registry.set('crews', { shop: OFFICE })
  m.registry.set(`seat:${SID}`, { office: OFFICE, seat: 'manager' })
  m.registry.set(`seat:${SID_ORDERS}`, { office: OFFICE, seat: 'orders' })

  const made = addMember(newCrew('shop', SID, NOON), { name: 'orders', kind: 'service', root: `${CODE}/orders`, source: `${CODE}/orders`, base: 'main', office: OFFICE, protect: [], sessionId: SID_ORDERS, now: NOON })

  if ('error' in made) throw new Error(made.error)

  await saveCrew(m.sys, OFFICE, { ...made.crew, members: made.crew.members.map(one => ({ ...one, started: true })) })

  return m
}

const boot = ($: Engine, m: Machine): Promise<{ cwd: string }> => $.session.start({ cwd: m.session.cwd, surface: 'terminal', isInteractive: true })

async function crew($: Engine, args: string, kind = 'composer'): Promise<string> {
  return (await $.command.run({ command: 'crew', args, origin: { kind } as never, presentation: { isFullscreen: true, columns: 160 } })).text ?? ''
}

const lying = (m: Machine): string[] => [...m.sys.files.keys()].filter(path => path.startsWith(`${OFFICE}/`)).sort()

describe('/crew delete <crew>, typed in a terminal that has nothing to do with that crew', () => {
  session('asked first; `Cancel` and a closed question delete nothing; after `Delete` the crew is gone, and the answer is there once', async ($, on) => {
    const m = await shop(on, { elsewhere: true })

    await boot($, m)

    const before = lying(m)

    for (const no of ['Cancel', undefined]) {
      m.pick = () => no
      expect(await crew($, 'delete shop')).toBe('shop is not deleted')
    }

    expect(m.dialogs).toEqual(Array.from({ length: 2 }, () => ({ question: QUESTION, labels: ['Cancel', 'Delete'] })))
    expect(lying(m)).toEqual(before)

    m.pick = () => 'Delete'
    expect(await crew($, 'delete shop')).toBe('shop is deleted')
    expect(lying(m)).toEqual([])
    expect(m.registry.keys()).toEqual([])
    expect([...m.git.repo(`${CODE}/orders`).trees.keys()]).toEqual([`${CODE}/orders`])
    expect(m.sys.files.get(`${CODE}/orders/go.mod`)).toBe('module orders\n')
    // Claude Code draws what a command answers in a session without a seat: a line of Crew's own would say it twice.
    expect(m.lines).toEqual([])
    expect(await crew($, 'delete shop')).toBe('no crew shop')
  })

  session('by its folder, in quotes too; without a name the crews there are', async ($, on) => {
    const m = await shop(on, { elsewhere: true })

    await boot($, m)
    expect(await crew($, 'delete')).toBe(`usage: /crew delete <crew> · crews: shop (${OFFICE})`)
    expect(m.dialogs).toEqual([])
    expect(await crew($, `delete "${OFFICE}"`)).toBe('shop is not deleted')
    expect(await crew($, 'delete bank')).toBe(`no crew bank · crews: shop (${OFFICE})`)
    expect(m.dialogs).toHaveLength(1)
  })

  session('something new would be lost since he was asked: nothing is deleted', async ($, on) => {
    const m = await shop(on, { elsewhere: true })

    await boot($, m)

    const before = lying(m)

    m.pick = () => {
      m.git.repo(`${CODE}/orders`).others.set(COPY, ['new.ts'])

      return 'Delete'
    }
    expect(await crew($, 'delete shop')).toBe('shop changed since you were asked · type this again')
    expect(lying(m)).toEqual(before)
    expect(await crew($, 'delete shop')).toBe('shop is deleted')
    expect(m.dialogs[1]?.question).toContain('\norders · not committed, will be lost: new.ts\n')
  })

  session('a question that cannot be shown is a no, with the reason', async ($, on) => {
    const m = await shop(on, { elsewhere: true })

    await boot($, m)

    const before = lying(m)

    m.pick = () => {
      throw new Error('no terminal to ask in')
    }
    expect(await crew($, 'delete shop')).toStartWith('shop is not deleted: ')
    expect(lying(m)).toEqual(before)
  })

  session('nobody but the boss: not a schedule, a peer or another plugin', async ($, on) => {
    const m = await shop(on, { elsewhere: true })

    await boot($, m)
    m.pick = () => 'Delete'
    for (const kind of ['scheduled-trigger', 'peer', 'plugin', 'channel']) expect([kind, await crew($, 'delete shop', kind)]).toEqual([kind, TYPED_BY_BOSS])
    expect([m.dialogs.length, lying(m).length > 0]).toEqual([0, true])
  })

  session('it takes long: he has an answer after six seconds, and a line when it is done', async ($, on) => {
    const m = await shop(on, { elsewhere: true })

    await boot($, m)
    m.pick = () => 'Delete'
    // The trash is a big one: the command that deletes it is still at it.
    m.hangs = argv => argv[0] === 'rm'

    const said = crew($, 'delete shop')

    for (let n = 0; n < 40; n++) {
      await m.clock.settle()
      await m.clock.advance(250)
    }

    expect(await said).toBe('shop: not done yet · a line says how it ended')
    expect(m.lines).toEqual([])
    m.hangs = undefined
    await m.clock.advance(1_200_000)
    await m.clock.settle()
    expect(m.lines).toEqual(['shop is deleted'])
    expect(lying(m)).toEqual([])
  })

  session('a deletion that was cut off goes on without a question', async ($, on) => {
    const m = await shop(on, { elsewhere: true })

    for (const name of ['crew.json', 'crew.bak.json']) m.sys.files.delete(`${OFFICE}/${name}`)
    m.sys.files.set(`${OFFICE}/.crew-gone-1/note.json`, JSON.stringify({ product: 'shop', who: [{ name: 'orders', source: `${CODE}/orders`, root: COPY }] }))
    await boot($, m)
    expect(await crew($, 'open shop')).toBe('shop is not deleted whole yet · /crew delete shop goes on')
    expect(await crew($, 'delete shop')).toBe('shop is deleted')
    expect([m.dialogs, lying(m)]).toEqual([[], []])
  })

  session('a folder that calls itself such a one, and that nobody here had a crew in, is asked about', async ($, on) => {
    const m = machine(on, { sessionId: OTHER, cwd: '/work', files: { '/work/a.txt': 'x', '/work/found/.crew-gone-1/note.json': JSON.stringify({ product: 'shop', who: [] }), '/work/found/cards/orders.md': 'x' } })

    await boot($, m)
    expect(await crew($, 'delete /work/found')).toBe('shop is not deleted')
    expect(m.dialogs).toEqual([{ question: 'Delete what is left of the crew shop in /work/found. Are you sure?', labels: ['Cancel', 'Delete'] }])
    expect(m.sys.files.has('/work/found/.crew-gone-1/note.json')).toBe(true)
  })
})

describe('two crews of one name', () => {
  session('in the manager’s own terminal the name means this crew: the line to paste names its folder, and the other one is not touched', async ($, on) => {
    const m = await shop(on)
    const other = `${HOME}/other/shop`

    await saveCrew(m.sys, other, newCrew('shop', OTHER, NOON))
    m.registry.set('crew:shop', { office: other })
    await boot($, m)
    await m.clock.settle()
    m.registry.set('crew:shop', { office: other })
    m.registry.set('crews', { shop: other })
    m.pick = () => 'Delete'

    for (const args of ['delete', 'delete shop']) {
      const [first, line] = (await crew($, args)).split('\n')

      expect(first).toStartWith('shop cannot be deleted from inside its own folder.')
      expect(line).toEndWith(`"/crew delete ${OFFICE}"`)
    }

    expect(m.dialogs).toEqual([])
    expect(m.sys.files.has(`${other}/crew.json`)).toBe(true)
  })
})

describe('/crew delete where it cannot be done', () => {
  session('in the manager’s own terminal: the line to run in another one, for the crew it is or by its name', async ($, on) => {
    const m = await shop(on)

    await boot($, m)
    await m.clock.settle()

    const before = lying(m)

    for (const args of ['delete', 'delete shop', `delete ${OFFICE}`]) {
      const [first, line = ''] = (await crew($, args)).split('\n')

      expect(first).toBe('shop cannot be deleted from inside its own folder. Close this terminal, open a new one and run:')
      expect(line).toMatch(/^claude (?:--plugin-dir "[^"]+" )?"\/crew delete shop"$/)
      // Here the row of the command is emptied for the model, so he reads it as lines.
      expect(m.lines.slice(-2)).toEqual([first ?? '', line])
    }

    expect(m.dialogs).toEqual([])
    expect(lying(m)).toEqual(before)
  })

  session('the name of a member: the command for a member', async ($, on) => {
    const m = await shop(on)

    await boot($, m)
    await m.clock.settle()
    expect(await crew($, 'delete orders')).toBe('orders is a member: /crew fire orders')
    expect(m.dialogs).toEqual([])
  })

  session('in a terminal that only stands in the folder', async ($, on) => {
    const m = await shop(on, { elsewhere: true, cwd: `${OFFICE}/cards` })

    await boot($, m)
    expect(await crew($, 'delete shop')).toStartWith('shop cannot be deleted from inside its own folder.')
    expect(m.dialogs).toEqual([])
  })
})

describe('/crew fire <name> as he types it', () => {
  session('the question, its two answers, and what is left on the disk', async ($, on) => {
    const m = await shop(on)

    await boot($, m)
    await m.clock.settle()
    m.git.repo(`${CODE}/orders`).others.set(COPY, ['c.txt'])
    expect(await crew($, 'fire orders')).toBe('orders is not fired')
    expect(m.dialogs).toEqual([{ question: `Fire orders and delete its files. Are you sure?\nThis deletes its copy of ${CODE}/orders, its notes, its card and its conversation.\nNot committed, will be lost: c.txt\nYour own folder is not touched.`, labels: ['Cancel', 'Fire'] }])
    m.pick = () => 'Fire'
    expect(await crew($, 'fire orders')).toBe('orders was let go · its files are deleted')
    expect(m.lines.slice(-2)).toEqual(['orders is not fired', 'orders was let go · its files are deleted'])
    expect(lying(m).filter(path => path.includes('orders'))).toEqual([])
    expect(m.registry.has(`seat:${SID_ORDERS}`)).toBe(false)
  })

  session('a question that cannot be shown fires nobody', async ($, on) => {
    const m = await shop(on)

    await boot($, m)
    await m.clock.settle()
    m.pick = () => {
      throw new Error('no terminal to ask in')
    }
    expect(await crew($, 'fire orders')).toStartWith('orders is not fired: ')
    const now = await loadCrew(m.sys, OFFICE)

    expect(now.state === 'ok' && now.crew.members.some(one => one.name === 'orders')).toBe(true)
  })

  session('it takes long: the answer says that a line will come, and the member is off the team already', async ($, on) => {
    const m = await shop(on)

    await boot($, m)
    await m.clock.settle()
    m.pick = () => 'Fire'
    m.hangs = argv => argv[0] === 'rm'

    const said = crew($, 'fire orders')

    for (let n = 0; n < 40; n++) {
      await m.clock.settle()
      await m.clock.advance(250)
    }

    expect(await said).toBe('orders: not done yet · a line says how it ended')

    const now = await loadCrew(m.sys, OFFICE)

    expect(now.state === 'ok' && now.crew.members.some(one => one.name === 'orders')).toBe(false)
    m.hangs = undefined
    await m.clock.advance(1_200_000)
    await m.clock.settle()
    expect(m.lines).toContain('orders was let go · its files are deleted')
    expect(lying(m).filter(path => path.includes('orders'))).toEqual([])
  }, SLOW)

  session('a member the older Crew let go: after a no nothing reads as if it were still on the team', async ($, on) => {
    const m = await shop(on)

    await boot($, m)
    await m.clock.settle()
    m.pick = () => 'Fire'
    expect(await crew($, 'fire orders')).toBe('orders was let go · its files are deleted')
    m.sys.files.set(`${OFFICE}/cards/orders.md`, 'x')
    m.pick = () => 'Cancel'
    expect(await crew($, 'fire orders')).toBe('nothing of orders was deleted')
  })
})

describe('/crew uninstruct <id>: the question is about the entry that goes', () => {
  session('typed with a zero in front, and for an entry he wrote into his file a moment ago', async ($, on) => {
    const m = await shop(on)

    await boot($, m)
    await m.clock.settle()
    expect(await crew($, 'instruct all Never push.')).toStartWith('instruction 1')
    expect(await crew($, 'uninstruct 01')).toBe('instruction 01 is not dropped')

    const file = `${OFFICE}/harness.json`
    const kept = JSON.parse(m.sys.files.get(file) ?? '') as { instructions: object[] }

    m.sys.files.set(file, JSON.stringify({ ...kept, instructions: [...kept.instructions, { id: 7, for: 'all', text: 'Mine by hand.' }] }))
    expect(await crew($, 'uninstruct 7')).toBe('instruction 7 is not dropped')
    expect(m.dialogs.map(one => one.question)).toEqual(['Drop instruction 1? Are you sure?\nall · Never push.', 'Drop instruction 7? Are you sure?\nall · Mine by hand.'])
    expect(await crew($, 'uninstruct 9')).toBe('no instruction 9')
    expect(m.dialogs).toHaveLength(2)
  })
})
