import { describe, expect, test } from 'claude-code/testing'

import { openWork } from '../src/core/config'
import { MEMBER_RULES, SUB_RULES, subIdentity } from '../src/core/frames'
import { newLedger } from '../src/core/ledger'
import { JOIN_WINDOW_MS, SAME_MOMENT_MS } from '../src/core/typed'
import type { CrewFile, OpenItem } from '../src/core/types'
import { beat, newHost, officePaths, readOutbox, saveCrew, saveHost, saveModules } from '../src/io/office'
import { createMember } from '../src/member/member'
import type { MemberSide } from '../src/member/member'
import { asTalk, createTalk, saidIn } from '../src/member/talk'
import { fakeSys } from '../tests/helpers/fakesys'
import type { FakeSys } from '../tests/helpers/fakesys'
import { OFFICE, modular, order } from '../tests/helpers/modules'

// The session of a submanager (src/member/member.ts, PROTOCOL 21): its rules, what it may touch by the books as they are
// now, whom its mail goes to, and what the boss types in its own window. With no office beside it: what the office makes
// of it is tests-modules/office-submanagers.test.ts.

const DAY = '2026-11-10'
const NOW = Date.UTC(2026, 10, 10, 12)
const PATHS = officePaths(OFFICE)
const DESK = `${OFFICE}/members/billing`

type Desk = { sys: FakeSys; crew: CrewFile; write: (open: OpenItem[]) => Promise<void> }

/** The crew of tests/helpers/modules.ts on a disk, with W-1 and W-2 open and these orders in the books. */
async function deskOf(open: OpenItem[] = []): Promise<Desk> {
  const sys = fakeSys({ home: '/Users/b', files: Object.fromEntries(['orders', 'payments', 'invoices', 'catalog'].map(name => [`/Users/b/code/${name}/go.mod`, 'module x\n'])) })
  const crew = openWork(openWork(modular(), 'refunds', 1).crew, 'totals', 2).crew
  const write = async (items: OpenItem[]): Promise<void> => saveHost(sys, OFFICE, { ...newHost(), ledger: { ...newLedger(), open: items } })

  await saveModules(sys, OFFICE, crew.modules ?? {})
  await saveCrew(sys, OFFICE, crew)
  await write(open)

  return { sys, crew, write }
}

async function sideOf({ sys, crew }: Desk, seat = 'billing', hosted = true): Promise<MemberSide> {
  const member = crew.members.find(one => one.name === seat)
  const side = createMember({ sys, office: OFFICE, seat, cwd: member?.root ?? '', pluginRoot: '/Users/b/tools/crew', sessionId: member?.sessionId ?? '', hosted, offsetMin: () => 0 })

  expect(await side.start()).toBe(true)

  return side
}

const PART = order('manager', 'billing', 'W-1')

describe('who it is', () => {
  test('a submanager has the rules and the identity of one; a member of its module has not', async () => {
    const desk = await deskOf()
    const billing = await sideOf(desk)
    const payments = await sideOf(desk, 'payments')
    const member = desk.crew.members.find(one => one.name === 'billing')

    if (member === undefined) throw new Error('no billing')

    expect([billing.isSub(), payments.isSub(), (await sideOf(desk, 'crew-dev')).isSub()]).toEqual([true, false, false])
    expect(billing.sections()).toEqual({ rules: SUB_RULES, identity: subIdentity(member, desk.crew) })
    expect(payments.sections().rules).toBe(MEMBER_RULES)
  })

  test('what a session reads as its rules stays the same as long as it lives, whatever becomes of the positions', async () => {
    const desk = await deskOf()
    const side = await sideOf(desk)
    const before = side.sections()

    for (const path of [PATHS.modules, PATHS.modulesBak]) await desk.sys.write(path, 'no')
    desk.sys.clock.now += 60_000
    await side.guard('Read', { file_path: `${DESK}/JOB.md` })
    expect([side.sections(), side.isSub()]).toEqual([before, true])
  })
})

describe('what it may touch', () => {
  const read = (side: MemberSide, path: string): Promise<string | undefined> => side.guard('Read', { file_path: path })
  const write = (side: MemberSide, path: string): Promise<string | undefined> => side.guard('Write', { file_path: path, content: 'x' })

  test('its folder, the folders of its members, the items it has a part in; nothing of the others', async () => {
    const side = await sideOf(await deskOf([PART]))

    for (const path of [`${DESK}/MODULE.md`, `${OFFICE}/members/payments/repo/main.go`, `${OFFICE}/members/payments/SERVICE.md`, '/Users/b/code/invoices/go.mod', `${OFFICE}/work/W-1/PLAN.md`, `${OFFICE}/work/modules/sales.md`]) expect([path, await read(side, path)]).toEqual([path, undefined])
    for (const path of [`${OFFICE}/members/orders/repo/main.go`, `${OFFICE}/work/W-2/PLAN.md`, `${OFFICE}/crew.json`, `${OFFICE}/.crew/ledger.json`]) expect([path, typeof (await read(side, path))]).toEqual([path, 'string'])
    for (const path of [`${DESK}/MODULE.md`, `${OFFICE}/work/W-1/modules/billing/refunds.md`]) expect([path, await write(side, path)]).toEqual([path, undefined])
    for (const path of [`${OFFICE}/members/payments/repo/main.go`, `${OFFICE}/work/W-1/orders/payments-m1.md`, `${OFFICE}/work/W-1/modules/sales/x.md`]) expect([path, typeof (await write(side, path))]).toEqual([path, 'string'])
  })

  test('an order that came a moment ago opens its folder with the next call, and a member of another module that works for it', async () => {
    const desk = await deskOf()
    const side = await sideOf(desk)
    const paths = [`${OFFICE}/work/W-1/PLAN.md`, `${OFFICE}/members/orders/repo/main.go`]

    for (const path of paths) expect(await read(side, path)).toBeDefined()
    // No time goes by: the team file is not read again, the books are.
    await desk.write([PART, order('billing', 'orders', 'W-1')])
    for (const path of paths) expect([path, await read(side, path)]).toEqual([path, undefined])
    await desk.write([])
    for (const path of paths) expect(await read(side, path)).toBeDefined()
  })

  test('a plain member reads no colleague, whatever the books say', async () => {
    const side = await sideOf(await deskOf([order('manager', 'payments', 'W-1')]), 'payments')

    expect(await read(side, '/Users/b/code/invoices/go.mod')).toBeDefined()
    expect(await read(side, `${OFFICE}/work/W-1/PLAN.md`)).toBeDefined()
  })
})

describe('its mail', () => {
  test('it orders its members, reports to the manager, and is told whom to ask for the rest', async () => {
    const side = await sideOf(await deskOf([PART]))

    expect(await side.send({ kind: 'order', to: 'payments', work: 'W-1', text: 'Your part.' })).toBe('sent #bi1 to payments')
    expect(await side.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Yours.' })).toBe('NOT SENT: orders does not stand under you: ask sales, its submanager.')
    // Its own line counts before the office has read it.
    expect(await side.send({ kind: 'report', status: 'done', text: 'Done.' })).toStartWith('NOT SENT: payments has not reported on W-1 yet.')
    expect(await side.send({ kind: 'report', status: 'partial', text: 'Half.' })).toStartWith('sent #bi2 to manager')
  })

  test('a member reports to whoever gave the work', async () => {
    const side = await sideOf(await deskOf([PART, order('sales', 'payments', 'W-1')]), 'payments')

    expect(await side.send({ kind: 'report', status: 'done', text: 'Done.' })).toStartWith('sent #pa1 to sales')
    expect(await side.send({ kind: 'escalate', category: 'scope', text: 'What next?' })).toStartWith('sent #pa2 to billing')
  })
})

describe('what is typed in its window', () => {
  async function open(desk: Desk): Promise<void> {
    await beat(desk.sys, OFFICE, 'nonce', await desk.sys.now())
  }

  test('an order without an item is written with the mark of the talk and their words', async () => {
    const desk = await deskOf()
    const side = await sideOf(desk, 'billing', false)

    await open(desk)
    side.spoken('  Split refunds.\n', NOW)
    side.begins('Split refunds.', NOW)
    side.spoken('By line.', NOW + 5)
    // The engine has yet to fold that one in.
    expect(side.words()).toEqual(['Split refunds.'])
    side.joined('By line.', NOW + 9)
    expect(side.words()).toEqual(['Split refunds.', 'By line.'])
    await side.send({ kind: 'order', to: 'payments', text: 'Split.' })
    await side.send({ kind: 'order', to: 'invoices', text: 'Count.' })

    const [first, second] = await readOutbox(desk.sys, OFFICE, 'billing', [DAY])

    expect(first).toMatchObject({ kind: 'order', to: 'payments', said: 'Split refunds.\n\nBy line.' })
    expect(first?.work).toMatch(/^talk-[a-z0-9]+$/)
    expect(second?.work).toBe(first?.work)
    // Another prompt, another talk.
    side.ends()
    expect(side.words()).toEqual([])
    side.spoken('Now totals.', NOW + 20)
    side.begins('Now totals.', NOW + 21)
    await side.send({ kind: 'order', to: 'payments', text: 'Totals.' })
    expect((await readOutbox(desk.sys, OFFICE, 'billing', [DAY]))[2]?.work).not.toBe(first?.work)
  })

  test('files cannot go along with such an order: the item has no folder yet, and nobody is sent to one that will never be there', async () => {
    const desk = await deskOf()
    const side = await sideOf(desk, 'billing', false)

    await open(desk)
    side.spoken('Split refunds.', NOW)
    side.begins('Split refunds.', NOW)
    expect(await side.send({ kind: 'order', to: 'payments', text: 'Your part.', attach: ['members/billing/refunds.md'] })).toBe('NOT SENT: attach: the office opens the work item with this order, so it has no folder yet. Put what has to go along into the text.')
    expect(await side.send({ kind: 'order', to: 'payments', text: 'Your part: as I say here.' })).toStartWith('sent #bi1 to payments')
  })

  test('with a part in an item already: one that names none is still a talk, one that names it goes there', async () => {
    const desk = await deskOf([PART])
    const side = await sideOf(desk, 'billing', false)

    await open(desk)
    side.spoken('Now totals.', NOW)
    side.begins('Now totals.', NOW)
    expect(await side.send({ kind: 'order', to: 'payments', text: 'Totals.' })).toEndWith(', in the work item the office opens for what the boss typed; you lead it')
    expect(await side.send({ kind: 'order', to: 'payments', work: 'W-1', text: 'And this.' })).toBe('sent #bi2 to payments')
    expect((await readOutbox(desk.sys, OFFICE, 'billing', [DAY])).map(env => [env.work?.replace(/-.*/, ''), env.said])).toEqual([['talk', 'Now totals.'], ['W', 'Now totals.']])
  })

  test('an agent’s call, and one another plugin made, are not on the boss’s word: no item is opened, and an order that names one carries none of it', async () => {
    const desk = await deskOf([PART])
    const side = await sideOf(desk, 'billing', false)

    await open(desk)
    side.spoken('Now totals.', NOW)
    side.begins('Now totals.', NOW)
    expect(await side.send({ kind: 'order', to: 'payments', text: 'Totals.' }, true)).toBe('NOT SENT: an order needs work=<id>. You have a part in W-1. For something new the boss has to type it here.')
    expect(await side.send({ kind: 'order', to: 'payments', work: 'W-1', text: 'And this.' }, true)).toBe('sent #bi1 to payments')
    expect((await readOutbox(desk.sys, OFFICE, 'billing', [DAY])).map(env => [env.work, env.said])).toEqual([['W-1', undefined]])
  })

  test('refused: a run of the office’s, no office, another member’s window', async () => {
    const desk = await deskOf()
    const run = await sideOf(desk)
    const side = await sideOf(desk, 'billing', false)
    const plain = await sideOf(desk, 'payments', false)

    for (const one of [run, side, plain]) {
      one.spoken('Split refunds.', NOW)
      one.begins('Split refunds.', NOW)
    }

    expect(await side.send({ kind: 'order', to: 'payments', text: 'Split.' })).toBe("NOT SENT: no office is running, and only the office opens a work item for what the boss gave you here. Tell them to open the manager's terminal, then send it again.")
    await open(desk)
    // In a run nobody types anything: it is told to escalate.
    expect(await run.send({ kind: 'order', to: 'payments', text: 'Split.' })).toBe('NOT SENT: an order needs work=<id>, and you have a part in no work item: escalate what has to be done.')
    expect(await plain.send({ kind: 'order', to: 'invoices', text: 'Split.' })).toStartWith('NOT SENT: a member sends')
    expect(await readOutbox(desk.sys, OFFICE, 'billing', [DAY])).toEqual([])
  })
})

describe('which prompts are in a turn (src/member/talk.ts)', () => {
  const made = (): (() => string) => {
    let n = 0

    return () => `m${++n}`
  }

  test('those it begins with, and those the engine folds in while it runs; a turn nobody typed for has none', () => {
    const talk = createTalk(made())

    expect(talk.now()).toBe(undefined)
    talk.spoken('One', 1)
    // On its way in, and in no turn yet.
    expect(talk.now()).toBe(undefined)
    talk.begins('One', 2)
    expect(talk.now()).toEqual({ mark: 'm1', words: ['One'] })
    talk.spoken('Two', 3)
    expect(talk.now()?.words).toEqual(['One'])
    talk.joined('Two', 4)
    // One talk goes on: what comes of it is the same piece of work.
    expect(talk.now()).toEqual({ mark: 'm1', words: ['One', 'Two'] })
    talk.spoken('Three', 5)
    // The engine did not fold it in: it has a turn of its own.
    talk.begins('Three', 6)
    expect(talk.now()).toEqual({ mark: 'm2', words: ['Three'] })
    talk.begins('A task of yours ended.', 7)
    expect(talk.now()).toBe(undefined)
    // The same text again, from a schedule: nobody typed it for this turn.
    talk.spoken('Four', 8)
    talk.begins('Four', 9)
    talk.begins('Four', 10)
    expect(talk.now()).toBe(undefined)
  })

  test('a text that only has their words in it is not theirs', () => {
    const talk = createTalk(made())

    talk.spoken('ok', 1)
    talk.begins('A task ended: look at the ok list.', 2)
    expect(talk.now()).toBe(undefined)
    talk.joined('The task says ok.', 3)
    expect(talk.now()).toBe(undefined)
    // A row the engine folded it in with: their prompt stands on lines of its own.
    talk.joined('While you worked, they typed:\nok\nGo on after it.', 4)
    expect(talk.now()?.words).toEqual(['ok'])
    // Nobody typed anything, and the row is somebody else's.
    talk.begins('ok', 5)
    talk.joined('ok', 6)
    expect(talk.now()).toBe(undefined)
  })

  test('several that waited enter as one text; their order counts, and one that is missing', () => {
    const talk = createTalk(made())
    const three = (): void => ['One', 'Two\nlines', 'Three'].forEach((text, n) => talk.spoken(text, n))

    three()
    talk.begins('One\nTwo lines\n\nThree', 5)
    expect(talk.now()?.words).toEqual(['One', 'Two\nlines', 'Three'])
    three()
    talk.begins('Two lines Three', 6)
    expect(talk.now()?.words).toEqual(['Two\nlines', 'Three'])

    for (const text of ['Three One', 'One Three', 'One Two lines Three and more', '']) {
      const other = createTalk(made())

      for (const [n, one] of ['One', 'Two lines', 'Three'].entries()) other.spoken(one, n)

      other.begins(text, 7)
      expect([text, other.now()]).toEqual([text, undefined])
    }
  })

  test('several that waited for the turn before each have a row, and the last one alone is the turn’s text', () => {
    const talk = createTalk(made())

    talk.spoken('Think.', 0)
    talk.stored('Think.', 1)
    talk.begins('Think.', 2)
    for (const [n, text] of ['Sort the\nlines.', 'Taken back.', 'ok', 'Number them.', 'ok'].entries()) talk.spoken(text, 3 + n)
    expect(talk.now()?.words).toEqual(['Think.'])
    talk.ends()
    // The one that was taken back has no row; the row of a text that nobody typed is somebody else's.
    for (const row of ['Sort the lines.', 'ok', 'A task ended.', 'Number them.', 'ok']) talk.stored(row, 10)
    talk.begins('ok', 11)
    expect(talk.now()).toEqual({ mark: 'm2', words: ['Sort the\nlines.', 'ok', 'Number them.', 'ok'] })
    // Rows are of the turn that comes, and of none after it.
    talk.stored('Taken back.', 12)
    talk.begins('mail', 13)
    expect(talk.now()?.words).toEqual(['Taken back.'])
    talk.spoken('Last', 14)
    talk.begins('mail', 15)
    expect(talk.now()).toBe(undefined)
  })

  test('five minutes later it is no proof any more, and none after the turn', () => {
    const talk = createTalk(made())

    talk.spoken('One', 0)
    talk.begins('One', JOIN_WINDOW_MS)
    expect(talk.now()).toBe(undefined)
    talk.spoken('One', JOIN_WINDOW_MS)
    talk.begins('One', 2 * JOIN_WINDOW_MS - 1)
    expect(talk.now()?.words).toEqual(['One'])
    // A long turn: a prompt that was typed long ago is not what this row holds.
    talk.spoken('Two', 2 * JOIN_WINDOW_MS)
    talk.joined('Two', 3 * JOIN_WINDOW_MS)
    expect(talk.now()?.words).toEqual(['One'])
    talk.ends()
    expect(talk.now()).toBe(undefined)
    // Typed while it ran: the turn that comes.
    talk.begins('go', 3 * JOIN_WINDOW_MS)
    talk.spoken('Three', 3 * JOIN_WINDOW_MS)
    talk.ends()
    talk.joined('Three', 3 * JOIN_WINDOW_MS)
    expect(talk.now()).toBe(undefined)
    talk.begins('Three', 3 * JOIN_WINDOW_MS + 1)
    expect(talk.now()?.words).toEqual(['Three'])
  })

  test('the row can come first, in the same moment; one from well before is another delivery', () => {
    const talk = createTalk(made())

    talk.begins('mail', 0)
    talk.joined('One', 10)
    talk.spoken('One', 10 + SAME_MOMENT_MS)
    expect(talk.now()).toEqual({ mark: 'm1', words: ['One'] })
    talk.begins('mail', 0)
    talk.joined('One', 10)
    talk.spoken('One', 11 + SAME_MOMENT_MS)
    expect(talk.now()).toBe(undefined)
    // One row, one prompt: the same words typed again wait for their own.
    talk.begins('mail', 20_000)
    talk.spoken('Two', 20_001)
    talk.joined('Two', 20_002)
    talk.spoken('Two', 20_003)
    expect(talk.now()?.words).toEqual(['Two'])
  })

  test('one that was dropped is none, nor is an empty one; the words of an order are parted by a line', () => {
    const talk = createTalk(made())

    talk.spoken('One', 1)()
    talk.spoken('  \n', 2)
    talk.begins('One', 3)
    expect(talk.now()).toBe(undefined)

    // Dropped after its turn had begun.
    const back = talk.spoken('Two', 4)

    talk.begins('Two', 5)
    back()
    expect(talk.now()).toBe(undefined)
    expect(saidIn(['One', 'Two'])).toBe('One\n\nTwo')
  })

  test('two sessions never make the same mark', () => {
    const marks = Array.from({ length: 50 }, () => {
      const talk = createTalk()

      talk.spoken('One', 1)
      talk.begins('One', 2)

      return talk.now()?.mark ?? ''
    })

    expect(new Set(marks).size).toBe(50)
    for (const mark of marks) expect(mark).toMatch(/^[a-z0-9]{1,40}$/)
  })

  test('the books an order of a talk is judged by: the item is open and it has its part in it', () => {
    const crew = modular()
    const as = asTalk('billing', 'm1', crew, newLedger(), 5)

    expect(as.work).toBe('talk-m1')
    expect(as.crew.works.map(work => [work.id, work.closedAt])).toEqual([['talk-m1', null]])
    expect(as.ledger.open).toMatchObject([{ kind: 'order', from: 'manager', to: 'billing', work: 'talk-m1' }])
    expect(crew.works).toEqual([])
  })
})
