import { describe, expect, test } from 'claude-code/testing'

import { addMember, addSub, newCrew } from '../src/core/config'
import { noteText } from '../src/core/notes'
import type { NoteDraft, What } from '../src/core/notes'
import type { CrewFile, HostFile, Modules, OpenItem, WindowLine } from '../src/core/types'
import { loadCrew, newHost, officePaths, readOutbox, saveCrew, saveHost, saveModules } from '../src/io/office'
import { notesPaths } from '../src/io/notes'
import { readWindow } from '../src/io/window'
import { createMember } from '../src/member/member'
import type { MemberSide } from '../src/member/member'
import { entriesOf } from '../src/member/notes'
import { fakeGit } from '../tests/helpers/fakegit'
import { fakeSys } from '../tests/helpers/fakesys'
import type { FakeSys } from '../tests/helpers/fakesys'

// The crew's memory in a member's own session (PROTOCOL 22), on a machine in memory: the tools, what a prompt typed in the
// member's window carries, and what is put back after a compaction, for a member, a submanager and the member that changes
// Crew. The office's side is in tests-modules/office-notes.test.ts, the hooks in tests-modules/register-notes.test.tsx.

const OFFICE = '/Users/b/crew/shop'
const HOME = '/Users/b'
const NOON = Date.UTC(2026, 10, 10, 12, 0, 0)
const DAY = '2026-11-10'
const SID = { orders: '11111111-1111-4111-8111-111111111111', payments: '22222222-2222-4222-8222-222222222222', billing: '33333333-3333-4333-8333-333333333333' }
const NEXT = '44444444-4444-4444-8444-444444444444'
const PATHS = officePaths(OFFICE)
const NOTES = notesPaths(OFFICE)
const LINES = 'Discounts are rounded per line, not per order.'
const HEAD = '[crew] Your notes, newest first. A whole one: note(read="1"). Where a note and the code disagree, the code is right; say so in your report.'
const TURN = { usd: 0.1, total: 1, in: 1, out: 1, model: 'm', context: 1, window: 2, changed: false, text: 'ok' }
const BY = { typed: [], agent: false }

function crewOf(modules?: Modules): CrewFile {
  let crew = newCrew('shop', 'mmmmmmmm-0000-4000-8000-000000000000', NOON)

  for (const name of ['orders', 'payments'] as const) {
    const made = addMember(crew, { name, kind: 'service', root: `/code/${name}`, office: OFFICE, protect: [HOME], sessionId: SID[name], now: NOON })

    if ('error' in made) throw new Error(made.error)

    crew = made.crew
  }

  if (modules !== undefined) {
    const made = addSub(crew, { name: 'billing', office: OFFICE, sessionId: SID.billing, now: NOON })

    if ('error' in made) throw new Error(made.error)

    crew = { ...made.crew, modules }
  }

  return { ...crew, members: crew.members.map(member => ({ ...member, started: true })) }
}

type Seat = keyof typeof SID

async function machine(init: { modules?: Modules; host?: Partial<HostFile>; open?: OpenItem[] } = {}): Promise<FakeSys> {
  const sys = fakeSys({ home: HOME, now: NOON, files: { '/code/orders/src/pricing.ts': 'a\n', '/code/payments/go.mod': 'b\n' } })
  const git = fakeGit(sys)

  for (const name of ['orders', 'payments']) git.repo(`/code/${name}`)

  sys.onExec((argv, opts) => git.exec(argv, opts) ?? { code: -1, stdout: '', stderr: 'no such command' })
  await saveCrew(sys, OFFICE, crewOf(init.modules))
  if (init.modules !== undefined) await saveModules(sys, OFFICE, init.modules)

  const host = { ...newHost(), ...init.host }

  await saveHost(sys, OFFICE, { ...host, ledger: { ...host.ledger, open: init.open ?? [] } })

  return sys
}

async function sideOf(sys: FakeSys, seat: Seat, how: 'run' | 'window', more: { sessionId?: string; from?: string[]; moved?: string } = {}): Promise<MemberSide> {
  const side = createMember({ sys, office: OFFICE, seat, cwd: `/code/${seat}`, pluginRoot: '/opt/crew', sessionId: SID[seat], hosted: how === 'run', offsetMin: () => 0, ...more })

  expect(await side.start()).toBe(true)

  return side
}

function put(sys: FakeSys, what: What, seat: string, n: number, says: string, more: Partial<NoteDraft> = {}): void {
  sys.files.set(`${NOTES.book(what, seat)}/${n}.md`, noteText(what, { says, why: '', where: '', for: [], said: '', had: [], from: { seat: seat === '' ? 'manager' : seat, work: '', at: NOON, commit: '', by: '' }, ...more }))
}

const order = (id: string, to: string, work: string, from = 'manager'): OpenItem => ({ id, kind: 'order', from, to, work, scope: work, ts: NOON, first: 'Do it', reminded: false })
const fileOf = (sys: FakeSys, seat: string, n: number): string => sys.files.get(`${NOTES.book('own', seat)}/${n}.md`) ?? ''
const lines = async (sys: FakeSys, seat: string): Promise<WindowLine[]> => (await readWindow(sys, OFFICE, seat)) ?? []

/** What the next prompt typed there carries, and that prompt goes in. */
async function prompt(side: MemberSide): Promise<string | undefined> {
  const due = await side.noted()

  due?.entered()

  return due?.texts.join('\n\n')
}

describe('the tool note in a member’s session', () => {
  test('in a run: the work item of the order it carries, the commit of its copy, and that mail started it', async () => {
    const sys = await machine({ open: [order('m1', 'orders', 'W-1'), order('m2', 'orders', 'W-2')], host: { inflight: { orders: ['m2', 'o3'] } } })
    const side = await sideOf(sys, 'orders', 'run')

    expect(await side.note({ says: LINES, why: 'The provider refuses a cent.', where: 'src/pricing.ts · roundLine', for: ['payments'] }, BY)).toBe('Note 1 is kept. It is proposed to the manager, for everybody, naming payments.')
    expect(fileOf(sys, 'orders', 1)).toBe(`${LINES}\n\nwhy       The provider refuses a cent.\nwhere     src/pricing.ts · roundLine\nfor       payments\nfrom      orders · W-2 · 2026-11-10 12:00Z · fef4adb · mail\n`)
    expect(await side.note({ says: 'Two.', where: 'src/gone.ts' }, BY)).toBe('Note 2 is kept. src/gone.ts is not in your copy, so Crew cannot tell when it changes.')
    // Nothing of it goes through the office.
    expect(await readOutbox(sys, OFFICE, 'orders', [DAY])).toEqual([])
  })

  test('which work item: of two orders in one mail, and of two open ones in a window, none is meant; the only one is', async () => {
    const both = await machine({ open: [order('m1', 'orders', 'W-1'), order('m2', 'orders', 'W-2')], host: { inflight: { orders: ['m1', 'm2'] } } })

    await (await sideOf(both, 'orders', 'run')).note({ says: LINES }, BY)
    expect(fileOf(both, 'orders', 1)).toContain('from      orders · - · ')

    const only = await machine({ open: [order('m1', 'orders', 'W-1'), order('m2', 'payments', 'W-2'), order('o1', 'orders', 'onboard', 'office')] })

    await (await sideOf(only, 'orders', 'window')).note({ says: LINES }, BY)
    expect(fileOf(only, 'orders', 1)).toContain('from      orders · W-1 · 2026-11-10 12:00Z · fef4adb · boss')
  })

  test('a session that is not on the team any more, and a team file that cannot be read, keep nothing', async () => {
    const sys = await machine()
    const side = await sideOf(sys, 'orders', 'run')

    sys.files.set(PATHS.crew, '{')
    sys.files.set(PATHS.crewBak, '{')
    expect(await side.note({ says: LINES }, BY)).toBe('Not kept: this session is not on the team, or the team file cannot be read right now.')
    await saveCrew(sys, OFFICE, { ...crewOf(), members: crewOf().members.filter(one => one.name !== 'orders') })
    expect(await side.note({ says: LINES }, BY)).toStartWith('Not kept')
    expect(fileOf(sys, 'orders', 1)).toBe('')
  })

  test('a member decides nothing for others, and opens what it is given', async () => {
    const sys = await machine({ modules: { billing: ['payments'] } })

    put(sys, 'shared', '', 1, 'Cents everywhere.', { for: ['all'] })
    put(sys, 'shared', '', 2, 'Charges first.', { for: ['billing'] })

    const side = await sideOf(sys, 'orders', 'run')

    expect(await side.decide({ what: 'It is so.' }, BY)).toStartWith('Decisions are made by the manager')
    expect(await side.note({ read: 'shared 1' }, BY)).toStartWith('shared 1: Cents everywhere.')
    expect(await side.note({ read: 'shared 2' }, BY)).toBe('shared 2 is in the list of billing. Ask billing.')
    // (Reading asks git nothing.)
    expect(sys.execs.filter(one => one.argv.includes('--short'))).toEqual([])
  })

  test('the disk takes nothing: the model is told', async () => {
    const sys = await machine()
    const side = await sideOf({ ...sys, create: async () => Promise.reject(new Error('ENOSPC: no space left on device')) } as FakeSys, 'orders', 'run')

    expect(await side.note({ says: LINES }, BY)).toBe('Not kept: ENOSPC: no space left on device')
  })
})

describe('a submanager’s session', () => {
  const MODULES = { billing: ['payments'] }

  test('what its module is given goes to the office as a line of its outbox; its own note is its own to write', async () => {
    const sys = await machine({ modules: MODULES, open: [order('m1', 'billing', 'W-1')], host: { inflight: { billing: ['m1'] } } })
    const side = await sideOf(sys, 'billing', 'run')

    expect(await side.note({ says: LINES, for: ['billing'] }, BY)).toBe('Handed to the office. It becomes a shared note for billing.')
    expect(await side.note({ says: 'Mine alone.' }, BY)).toBe('Note 1 is kept.')
    expect(fileOf(sys, 'billing', 1)).toContain('from      billing · W-1 · 2026-11-10 12:00Z · - · mail')

    const sent = await readOutbox(sys, OFFICE, 'billing', [DAY])

    expect(sent.map(env => [String(env.kind), env.to, JSON.parse(env.text) as unknown])).toEqual([['keep', 'office', { do: 'share', says: LINES, why: '', where: '', for: ['billing'], work: 'W-1', turn: 'mail' }]])
    expect(sys.files.has(`${NOTES.dir}/_shared/1.md`)).toBe(false)
  })

  test('the boss’s words: typed in its window in this turn, or passed on with an open order; nothing else proves them', async () => {
    const sys = await machine({ modules: MODULES, open: [order('m1', 'billing', 'W-1')] })
    const decision = { what: 'Old codes stay valid.', for: ['payments'], said: 'keep them until January' }

    // Under `work` the manager's model writes: such a file proves nothing.
    await sys.write(`${OFFICE}/work/W-1/orders/billing-m1.json`, JSON.stringify({ said: 'Please keep them until January, then stop.' }))

    const run = await sideOf(sys, 'billing', 'run')
    const kept = officePaths(OFFICE).itemOrder('W-1', 'billing', 'm1')

    expect(kept).toBe(`${OFFICE}/.crew/items/W-1.order.billing-m1.json`)
    expect(await run.decide(decision, BY)).toStartWith('said: no words of the boss came with this turn')
    await sys.write(kept, JSON.stringify({ said: 'Please keep them until January, then stop.' }))
    expect(await run.decide(decision, BY)).toBe('Handed to the office. It holds for payments, as the boss said it.')
    await sys.write(kept, '{ half')
    expect(await run.decide(decision, BY)).toStartWith('said: no words of the boss came with this turn')

    const window = await sideOf(sys, 'billing', 'window')

    // Nobody is there to take it: it waits in the outbox, and the window says so.
    expect(await window.decide(decision, { typed: ['ok, keep them until January'], agent: false })).toBe('Handed to the office. It holds for payments, as the boss said it. No office is running: that is done when the crew is open again.')
    // A member's own call has no such words, whatever is handed in.
    expect(await (await sideOf(sys, 'payments', 'window')).decide(decision, { typed: ['keep them until January'], agent: false })).toStartWith('Decisions are made by')
  })

  test('a subagent of its shares nothing; what cannot be handed over is said', async () => {
    const sys = await machine({ modules: MODULES })
    const side = await sideOf(sys, 'billing', 'run')

    expect(await side.note({ says: LINES, for: ['billing'] }, { typed: [], agent: true })).toStartWith('An agent reads notes')
    expect(await readOutbox(sys, OFFICE, 'billing', [DAY])).toEqual([])

    const full = await sideOf({ ...sys, write: async () => Promise.reject(new Error('ENOSPC')) } as FakeSys, 'billing', 'run')

    expect(await full.note({ says: LINES, for: ['billing'] }, BY)).toBe('Not kept: ENOSPC')
  })
})

describe('a prompt typed in the member’s own window', () => {
  test('a conversation that read nothing gets all of it, once; the line of the turn says so, once', async () => {
    const sys = await machine()

    put(sys, 'own', 'orders', 1, LINES)
    put(sys, 'shared', '', 1, 'Cents everywhere.', { for: ['all'] })

    const side = await sideOf(sys, 'orders', 'window')

    // A prompt that was dropped told nothing.
    expect((await side.noted())?.texts).toHaveLength(1)
    sys.clock.now += 1000
    expect(await prompt(side)).toBe(`${HEAD}\n  1 ${LINES}\n\n[crew] Shared notes, for everybody.\n  shared 1 Cents everywhere.`)
    expect(await prompt(side)).toBeUndefined()
    sys.clock.now += 60_000
    await side.turn(TURN)
    await side.turn(TURN)

    const [first, second] = await lines(sys, 'orders')

    expect(first).toMatchObject({ sessionId: SID.orders, notes: expect.stringMatching(/^manager\|/), notesAt: NOON + 1000 })
    expect(second?.notes).toBeUndefined()
    // Known from the line while no office has taken it, by a load of the code that knows nothing else.
    expect(await prompt(await sideOf(sys, 'orders', 'window'))).toBeUndefined()
  })

  test('nothing to give is remembered too, and a run carries nothing here: the office heads its mail', async () => {
    const sys = await machine()
    const side = await sideOf(sys, 'orders', 'window')

    expect((await side.noted())?.texts).toEqual([])
    expect(await prompt(side)).toBe('')
    expect(await prompt(side)).toBeUndefined()
    await side.turn(TURN)
    expect((await lines(sys, 'orders'))[0]?.notes).toMatch(/^manager\|/)

    const run = await machine()

    put(run, 'own', 'orders', 1, LINES)
    expect(await (await sideOf(run, 'orders', 'run')).noted()).toBeUndefined()
  })

  test('what the office gave the conversation counts, and what came since is told; another conversation’s entry counts for nothing', async () => {
    const plain = await machine()

    put(plain, 'own', 'orders', 1, LINES)

    const read = await sideOf(plain, 'orders', 'window')

    await prompt(read)
    await read.turn(TURN)

    const digest = (await lines(plain, 'orders'))[0]?.notes ?? ''
    const seats = (sessionId: string): Partial<HostFile> => ({ seats: { orders: { runs: 1, costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: 0, baseline: 0, lastRunAt: 0, attempts: 0, directorySeen: 0, lastRequestAt: 0, model: '', cacheShort: false, launchKey: '', notesSeen: { sessionId, digest, at: NOON - 5000 } } } })
    const sys = await machine({ host: seats(SID.orders) })

    put(sys, 'own', 'orders', 1, LINES)
    expect(await prompt(await sideOf(sys, 'orders', 'window'))).toBeUndefined()
    sys.files.set(NOTES.state, JSON.stringify({ v: 1, gone: { 'orders 1': { at: NOON - 1000, by: 'boss' } }, refused: {}, asked: {} }))
    expect(await prompt(await sideOf(sys, 'orders', 'window'))).toBe(`[crew] The boss dropped your note 1:\n  ${LINES}`)

    const other = await machine({ host: seats(NEXT) })

    put(other, 'own', 'orders', 1, LINES)
    expect(await prompt(await sideOf(other, 'orders', 'window'))).toBe(`${HEAD}\n  1 ${LINES}`)
    // Moved here from that conversation, it is the same one.
    expect(await prompt(await sideOf(other, 'orders', 'window', { sessionId: SID.orders, from: [NEXT], moved: NEXT }))).toBeUndefined()
  })

  test('a clear typed there begins anew', async () => {
    const sys = await machine()

    put(sys, 'own', 'orders', 1, LINES)

    const side = await sideOf(sys, 'orders', 'window')

    await prompt(side)
    side.adopt(NEXT)
    await side.turn(TURN)
    // The line is of the new conversation, which was given nothing yet.
    expect((await lines(sys, 'orders'))[0]).toMatchObject({ sessionId: NEXT })
    expect((await lines(sys, 'orders'))[0]?.notes).toBeUndefined()
    expect(await prompt(side)).toBe(`${HEAD}\n  1 ${LINES}`)
  })

  test('what cannot be read is no reason to say anything, and the next prompt asks again', async () => {
    const sys = await machine()

    put(sys, 'own', 'orders', 1, LINES)

    const side = await sideOf(sys, 'orders', 'window')

    for (const paths of [[PATHS.hostFile, PATHS.hostBak], [NOTES.state], [PATHS.crew, PATHS.crewBak]]) {
      const kept = paths.map(path => sys.files.get(path))

      for (const path of paths) sys.files.set(path, '{ half')
      expect([paths[0], await side.noted()]).toEqual([paths[0], undefined])
      paths.forEach((path, at) => (kept[at] === undefined ? sys.files.delete(path) : sys.files.set(path, kept[at] ?? '')))
    }

    expect(await prompt(side)).toContain(LINES)
  })

  test('a submanager is told of a proposal there, and its line says which', async () => {
    const sys = await machine({ modules: { billing: ['payments'] } })
    const side = await sideOf(sys, 'billing', 'window')

    await prompt(side)
    await side.turn(TURN)
    put(sys, 'own', 'payments', 9, 'A charge can stay pending.', { for: ['billing'] })
    expect(await prompt(side)).toBe('[crew] Proposed to you:\n  payments 9 "A charge can stay pending." for billing. note(accept="payments 9"), or note(refuse="payments 9", why=…)')
    await side.turn(TURN)
    expect((await lines(sys, 'billing')).map(line => line.asked)).toEqual([undefined, ['payments 9']])
  })

  test('its pane: the books, the newest notes and one book', async () => {
    const sys = await machine()

    put(sys, 'own', 'payments', 1, LINES)

    const side = await sideOf(sys, 'orders', 'window')
    const view = (await side.view())?.view

    expect(view?.books.map(row => [row.book, row.count])).toEqual([['*shared', 0], ['*decisions', 0], ['orders', 0], ['payments', 1]])
    expect(view?.latest.map(row => row.says)).toEqual([LINES])
    expect(await side.book('payments')).toMatchObject({ book: 'payments', all: [{ ref: '1' }] })
    sys.files.set(NOTES.state, '[]')
    expect((await side.view())?.view.broken).toBe(`notes unreadable: ${NOTES.state}`)
  })
})

describe('after a compaction', () => {
  test('in a run: all of it again, and the file that tells the office', async () => {
    const sys = await machine()

    put(sys, 'own', 'orders', 1, LINES)

    const side = await sideOf(sys, 'orders', 'run')

    sys.clock.now += 5000
    expect(await side.compacted()).toBe(`${HEAD}\n  1 ${LINES}`)
    expect(JSON.parse(sys.files.get(NOTES.given('orders')) ?? '')).toEqual({ sessionId: SID.orders, digest: expect.stringMatching(/^manager\|/), at: NOON + 5000 })
  })

  test('a submanager: its sheet and its document too, and what it was told of', async () => {
    const sys = await machine({ modules: { billing: ['payments'] } })

    put(sys, 'own', 'payments', 9, 'A charge can stay pending.', { for: ['billing'] })
    await sys.write(`${OFFICE}/members/billing/MODULE.md`, '# Billing\n')

    const text = await (await sideOf(sys, 'billing', 'run')).compacted()

    expect(text).toStartWith('[crew] Where things stand\nYour module:\n  payments')
    expect(text).toContain('[crew] Your MODULE.md:\n  # Billing')
    expect(JSON.parse(sys.files.get(NOTES.given('billing')) ?? '')).toMatchObject({ asked: ['payments 9'] })
  })

  test('in the window: the next prompt repeats nothing, and the line of the turn carries it', async () => {
    const sys = await machine()

    put(sys, 'own', 'orders', 1, LINES)

    const side = await sideOf(sys, 'orders', 'window')

    await prompt(side)
    await side.turn(TURN)
    sys.clock.now += 5000
    expect(await side.compacted()).toBe(`${HEAD}\n  1 ${LINES}`)
    // Also for a load of the code that knows of it from the file alone.
    expect(await prompt(await sideOf(sys, 'orders', 'window'))).toBeUndefined()
    expect(await prompt(side)).toBeUndefined()
    await side.turn(TURN)
    expect((await lines(sys, 'orders')).map(line => line.notesAt)).toEqual([NOON, NOON + 5000])
  })

  test('nothing could be put back: the next prompt brings all of it, here and in a session that begins later', async () => {
    const sys = await machine()

    put(sys, 'own', 'orders', 1, LINES)

    const side = await sideOf(sys, 'orders', 'window')

    await prompt(side)
    await side.turn(TURN)
    sys.clock.now += 5000
    sys.files.set(NOTES.state, '{ half')
    expect(await side.compacted()).toBeUndefined()
    sys.files.delete(NOTES.state)
    expect(JSON.parse(sys.files.get(NOTES.given('orders')) ?? '')).toMatchObject({ digest: '' })
    expect(await prompt(await sideOf(sys, 'orders', 'window'))).toBe(`${HEAD}\n  1 ${LINES}`)
    expect(await prompt(side)).toBe(`${HEAD}\n  1 ${LINES}`)
    expect(await prompt(side)).toBeUndefined()
  })

  test('a member that was let go while it ran leaves no new folder behind', async () => {
    const sys = await machine()
    const side = await sideOf(sys, 'orders', 'run')

    await saveCrew(sys, OFFICE, { ...crewOf(), members: crewOf().members.filter(one => one.name !== 'orders') })
    expect(await side.compacted()).toBeUndefined()
    expect(await side.note({ says: LINES }, BY)).toStartWith('Not kept')
    expect([...sys.files.keys()].filter(path => path.startsWith(NOTES.dir))).toEqual([])
  })

  test('nor could that be written down: this session knows it all the same', async () => {
    const sys = await machine()

    put(sys, 'own', 'orders', 1, LINES)

    const side = await sideOf({ ...sys, write: (path, text) => (path.includes('given.json') ? Promise.reject(new Error('ENOSPC')) : sys.write(path, text)) } as FakeSys, 'orders', 'window')

    await prompt(side)
    await side.turn(TURN)
    sys.files.set(NOTES.state, '{ half')
    expect(await side.compacted()).toBeUndefined()
    sys.files.delete(NOTES.state)
    expect(await prompt(side)).toBe(`${HEAD}\n  1 ${LINES}`)
    expect(await prompt(side)).toBeUndefined()
  })
})

describe('a text as entries of context', () => {
  test('whole parts together as far as they fit, a part alone where it does not, and one that is too long at a line’s end', () => {
    expect(entriesOf('')).toEqual([])
    expect(entriesOf('a\n b\n\nc', 100)).toEqual(['a\n b\n\nc'])
    expect(entriesOf('aaaa\n\nbbbb\n\ncc', 10)).toEqual(['aaaa\n\nbbbb', 'cc'])
    expect(entriesOf('aaaa\nbbbb\ncccc\n\ndd', 9)).toEqual(['aaaa\nbbbb', 'cccc\n\ndd'])
    expect(entriesOf('aaaa\n\nbbbb', 9)).toEqual(['aaaa', 'bbbb'])
  })
})

test('a team that is read with the positions is the one a call is judged by', async () => {
  const sys = await machine({ modules: { billing: ['payments'] } })
  const got = await loadCrew(sys, OFFICE)

  expect(got.state === 'ok' ? got.crew.modules : undefined).toEqual({ billing: ['payments'] })
  expect(await (await sideOf(sys, 'payments', 'run')).note({ says: LINES, for: ['payments', 'billing'] }, BY)).toBe('Note 1 is kept. It is proposed to billing, for billing.')
  sys.files.set(PATHS.modules, '{')
  sys.files.set(PATHS.modulesBak, '{')
  expect(await (await sideOf(sys, 'payments', 'run')).note({ says: 'Another.' }, BY)).toBe('The notes cannot be read right now; try again later.')
})
