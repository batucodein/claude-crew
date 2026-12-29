import { describe, expect, test } from 'claude-code/testing'

import { isGiven, membersOf, subsOf, workersOf } from '../src/core/circles'
import { LIMIT_CUT } from '../src/core/frames'
import { noteText, readState } from '../src/core/notes'
import type { NoteDraft, What } from '../src/core/notes'
import type { Card, HostFile, Modules, SeatStats, WindowLine } from '../src/core/types'
import { loadHost, readOutbox, saveCard, saveCrew, saveHost, saveModules } from '../src/io/office'
import { notesPaths } from '../src/io/notes'
import { appendWindow, writeBeat } from '../src/io/window'
import { KEEP } from '../tests/helpers/lines'
import { DAY, fire, latch, MANAGER_SESSION, NOON, OFFICE, SECOND, simOf } from '../tests/helpers/sim'
import type { Sim } from '../tests/helpers/sim'
import { SLOW } from '../tests/helpers/slow'
import { wake } from '../tests/helpers/wake'

// The crew's memory in the office (PROTOCOL 22), with the real office and the real member side on the machine in memory
// (tests/helpers/sim.ts): what a run, a window and the manager's prompts carry of the notes, what the books keep of it,
// the manager's tools and a submanager's requests, the boss's commands, and an office that ends between any two writes.
// The rules of the notes themselves are in tests-modules/notes*.test.ts, the wiring in tests-modules/register-notes.test.tsx.

const PATHS = notesPaths(OFFICE)
const LINES = 'Discounts are rounded per line, not per order.'
const HEAD = '[crew] Your notes, newest first. A whole one: note(read="1"). Where a note and the code disagree, the code is right; say so in your report.'
const MODULES: Modules = { billing: ['payments', 'inventory'] }

/** A note's file as a process wrote it before the test began. */
function put(sim: Sim, what: What, seat: string, n: number, says: string, more: Partial<NoteDraft> = {}): void {
  const draft: NoteDraft = { says, why: '', where: '', for: [], said: '', had: [], from: { seat: seat === '' ? 'manager' : seat, work: '', at: NOON, commit: '', by: 'mail' }, ...more }

  sim.sys.files.set(`${PATHS.book(what, seat)}/${n}.md`, noteText(what, draft))
}

const frames = (sim: Sim, seat: string): string[] => sim.runs.filter(run => run.seat === seat).map(run => run.frame)

/** One run of `seat` for a notice of the office's: the frame it was started with, up to its messages. */
async function woken(sim: Sim, seat: string): Promise<string> {
  sim.sys.clock.now += SECOND
  await wake(sim, seat, 'Look at the build.')
  await sim.settle()

  return headOf(frames(sim, seat).at(-1) ?? '')
}

/** What stands in front of the messages of a mail. */
function headOf(frame: string): string {
  return frame.slice(0, frame.search(/\[crew\] \d+ messages?/)).trimEnd()
}

const seen = (sim: Sim, seat: string): SeatStats['notesSeen'] => sim.host().seats[seat]?.notesSeen

/** Everything the sim's boss reads beside a prompt of theirs. */
async function asked(sim: Sim, turn?: Parameters<Sim['boss']>[0]): Promise<string> {
  sim.sys.clock.now += SECOND

  return (await sim.boss(turn)).join('\n\n')
}

async function booksOf(sim: Sim): Promise<HostFile> {
  const got = await loadHost(sim.sys, OFFICE)

  if (got.state !== 'ok') throw new Error('no host.json')

  return got.host
}

const stateOf = (sim: Sim) => readState(JSON.parse(sim.sys.files.get(PATHS.state) ?? 'null'))
const notesIn = (sim: Sim, what: What, seat = ''): string[] => [...sim.sys.files.keys()].filter(path => path.startsWith(`${PATHS.book(what, seat)}/`) && path.endsWith('.md')).map(path => (sim.sys.files.get(path) ?? '').split('\n')[0] ?? '')

const card = (name: string, purpose: string): Card => ({ name, kind: 'service', purpose, stack: '', owns: [], provides: [], consumes: [], askMe: [], updatedAt: 1 })

describe('what a run is given', () => {
  test('a crew without notes: no frame changes, and that nothing was there to read is remembered', async () => {
    const sim = await simOf({ members: ['orders'] })

    expect(await woken(sim, 'orders')).toBe('')
    expect(seen(sim, 'orders')).toMatchObject({ sessionId: sim.member('orders').sessionId, digest: expect.stringMatching(/^manager\|[0-9a-f]{16}$/) })
    expect(await woken(sim, 'orders')).toBe('')
  })

  test('a conversation that read nothing yet gets its own notes and the common lists; the next mail repeats none of it', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    put(sim, 'own', 'orders', 1, LINES, { where: 'src/pricing.ts · roundLine' })
    put(sim, 'shared', '', 1, 'Amounts are in cents.', { for: ['all'] })
    put(sim, 'decision', '', 1, 'Old codes stay valid.', { for: ['payments'], said: 'they stay valid until January' })
    expect(await woken(sim, 'orders')).toBe(`${HEAD}\n  1 ${LINES} (src/pricing.ts)\n\n[crew] Shared notes, for everybody.\n  shared 1 Amounts are in cents.`)
    expect(await woken(sim, 'orders')).toBe('')
    expect(await woken(sim, 'payments')).toBe('[crew] Shared notes, for everybody.\n  shared 1 Amounts are in cents.\n\n[crew] Decisions that hold for you.\n  decision 1 Old codes stay valid. (the boss)')
  })

  test('what is new comes whole with the next mail, and nobody is woken for it', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    await woken(sim, 'orders')
    await asked(sim, async tools => {
      expect(await tools.note({ says: 'Amounts are in cents.' }, ['amounts are in cents, always'])).toBe('shared 1 is kept, for everybody.')
      expect(await tools.decide({ what: 'No new table without a plan.' })).toBe('decision 1 holds for everybody.')
    })
    await sim.pass(60_000)
    expect(sim.runs).toHaveLength(1)
    expect(await woken(sim, 'orders')).toBe(`[crew] Shared notes, for everybody.\n  shared 1 Amounts are in cents.\n\n[crew] Decisions that hold for you.\n  decision 1 No new table without a plan.`)
    expect(await woken(sim, 'orders')).toBe('')

    // Its own new note is no news to it.
    sim.script('orders', async run => {
      if (run.nth === 4) expect(await run.note({ says: LINES, for: ['payments'] })).toBe('Note 1 is kept. It is proposed to the manager, for everybody, naming payments.')
    })
    await woken(sim, 'orders')
    expect(await woken(sim, 'orders')).toBe('')
  })

  test('a run that never reached its model was given nothing; one that failed after an answer is given all of it again', async () => {
    const sim = await simOf({ members: ['orders'] })

    put(sim, 'own', 'orders', 1, LINES)
    sim.knobs.cannotStart.set('orders', 'no such program')

    const first = `${HEAD}\n  1 ${LINES}`

    sim.sys.clock.now += SECOND
    await wake(sim, 'orders')
    await sim.settle()
    expect(seen(sim, 'orders')).toBeUndefined()

    sim.knobs.cannotStart.clear()
    sim.script('orders', run => (run.nth === 1 ? { fail: { result: 'API Error: overloaded' } } : undefined))
    await sim.office.run('orders')
    await sim.pass(120_000)
    expect(frames(sim, 'orders').map(headOf)).toEqual([first, first])
    expect(seen(sim, 'orders')).toBeDefined()
  })

  test('what it had read before stands when a mail fails that carried nothing new', async () => {
    const sim = await simOf({ members: ['orders'] })

    put(sim, 'own', 'orders', 1, LINES)
    sim.script('orders', run => (run.nth === 2 ? { fail: { result: 'API Error: overloaded' } } : undefined))
    await woken(sim, 'orders')
    await woken(sim, 'orders')
    await sim.pass(120_000)
    expect(frames(sim, 'orders').map(headOf)).toEqual([`${HEAD}\n  1 ${LINES}`, '', ''])
  })

  test('new lists that a run carried: of one that never reached its model they come again, of one that failed after an answer everything does', async () => {
    const sim = await simOf({ members: ['orders'] })
    const lists = `[crew] Shared notes, for everybody.\n  shared 1 Amounts are in cents.`

    put(sim, 'own', 'orders', 1, LINES)
    await woken(sim, 'orders')
    put(sim, 'shared', '', 1, 'Amounts are in cents.', { for: ['all'] })
    sim.knobs.cannotStart.set('orders', 'no such program')
    sim.sys.clock.now += SECOND
    await wake(sim, 'orders')
    await sim.settle()
    sim.knobs.cannotStart.clear()
    sim.script('orders', run => (run.nth === 2 ? { fail: { result: 'API Error: overloaded' } } : undefined))
    await sim.office.run('orders')
    await sim.pass(120_000)
    expect(frames(sim, 'orders').slice(1).map(headOf)).toEqual([lists, `${HEAD}\n  1 ${LINES}\n\n[crew] Shared notes, for everybody.\n  shared 1 Amounts are in cents.`])
  })

  test('the file of what was put back counts for its own conversation alone', async () => {
    const sim = await simOf({ members: ['orders'] })

    put(sim, 'own', 'orders', 1, LINES)
    sim.script('orders', run => void sim.sys.files.set(PATHS.given('orders'), JSON.stringify({ sessionId: 'ffffffff-0000-4000-8000-000000000000', digest: 'manager|x', at: sim.sys.clock.now + run.nth })))
    await woken(sim, 'orders')
    expect(seen(sim, 'orders')?.sessionId).toBe(sim.member('orders').sessionId)
    expect(await woken(sim, 'orders')).toBe('')
  })

  test('a run that was cut at the spend limit has read its mail', async () => {
    const sim = await simOf({ members: ['orders'] })

    put(sim, 'own', 'orders', 1, LINES)
    await sim.office.limit('orders', '1')
    sim.script('orders', run => (run.nth === 1 ? { text: LIMIT_CUT, costUsd: 1 } : undefined))
    expect(await woken(sim, 'orders')).toBe(`${HEAD}\n  1 ${LINES}`)
    await sim.office.limit('orders', '5')
    await sim.settle()
    expect(frames(sim, 'orders').map(headOf)).toEqual([`${HEAD}\n  1 ${LINES}`, ''])
  })

  test('a conversation that was compacted in the middle of a run: what its own process put back counts, else all of it comes again', async () => {
    const sim = await simOf({ members: ['orders'] })
    let back: string | undefined

    put(sim, 'own', 'orders', 1, LINES)
    sim.script('orders', async run => {
      if (run.nth === 2) back = await run.compactsWell()
      if (run.nth === 4) run.compacts()
    })
    await woken(sim, 'orders')
    await woken(sim, 'orders')
    expect(back).toBe(`${HEAD}\n  1 ${LINES}`)
    // Nothing is said twice.
    expect(await woken(sim, 'orders')).toBe('')
    expect(seen(sim, 'orders')?.at).toBeGreaterThan(sim.runs[1]?.startedAt ?? 0)
    // A compaction nobody put anything back into: the file of the one before says nothing of it.
    expect(await woken(sim, 'orders')).toBe('')
    expect(seen(sim, 'orders')).toBeUndefined()
    expect(await woken(sim, 'orders')).toBe(`${HEAD}\n  1 ${LINES}`)
  })

  test('a compaction of its own run: the same', async () => {
    const sim = await simOf({ members: ['orders'] })

    put(sim, 'own', 'orders', 1, LINES)
    await woken(sim, 'orders')
    await sim.office.compact('orders')
    await sim.settle()
    expect(sim.compactions).toEqual(['orders'])
    expect(await woken(sim, 'orders')).toBe('')

    sim.knobs.noHook = true
    await sim.office.compact('orders')
    await sim.settle()
    expect(await woken(sim, 'orders')).toBe(`${HEAD}\n  1 ${LINES}`)

    // One that failed changed nothing.
    sim.knobs.compactFails = true
    await sim.office.compact('orders')
    await sim.settle()
    expect(await woken(sim, 'orders')).toBe('')
  })

  test('a run that failed after it was compacted: what was put back stands', async () => {
    const sim = await simOf({ members: ['orders'] })

    put(sim, 'own', 'orders', 1, LINES)
    sim.script('orders', async run => {
      if (run.nth > 1) return undefined

      await run.compactsWell()

      return { fail: { result: 'API Error: overloaded' } }
    })
    await woken(sim, 'orders')
    await sim.pass(120_000)
    expect(frames(sim, 'orders').map(headOf)).toEqual([`${HEAD}\n  1 ${LINES}`, ''])
  })

  test('the member’s process cannot write down what it put back: all of it comes again', async () => {
    const sim = await simOf({ members: ['orders'] })

    put(sim, 'own', 'orders', 1, LINES)
    sim.knobs.diskFull = path => path.includes('given.json')
    sim.script('orders', async run => void (run.nth === 2 && (await run.compactsWell())))
    await woken(sim, 'orders')
    await woken(sim, 'orders')
    expect(await woken(sim, 'orders')).toBe(`${HEAD}\n  1 ${LINES}`)
  })

  test('a lost conversation, and a cleared one, are given all of it', async () => {
    const sim = await simOf({ members: ['orders'] })

    put(sim, 'own', 'orders', 1, LINES)
    await woken(sim, 'orders')
    sim.forget('orders')
    expect(await woken(sim, 'orders')).toContain(`${HEAD}\n  1 ${LINES}`)
    expect(await woken(sim, 'orders')).toBe('')
    expect(await sim.office.clear('orders')).toBe('orders: cleared')
    await sim.settle()
    expect(seen(sim, 'orders')).toBeUndefined()
    expect(await woken(sim, 'orders')).toContain(`${HEAD}\n  1 ${LINES}`)
  })

  test('what the boss drops is one line with the next mail, also when it was dropped while that mail was written', async () => {
    const sim = await simOf({ members: ['orders'] })

    put(sim, 'own', 'orders', 1, LINES)
    put(sim, 'own', 'orders', 2, 'The queue is slow on Mondays.')
    await woken(sim, 'orders')
    expect(await dropped(sim, { seat: 'orders' }, 1)).toBe('orders 1 holds no more.')
    expect(await woken(sim, 'orders')).toBe(`[crew] The boss dropped your note 1:\n  ${LINES}`)
    expect(await woken(sim, 'orders')).toBe('')

    // The office has read the notes for a run and is about to start it: this one is news to that run's conversation.
    let during: Promise<string> | undefined

    sim.knobs.onAgents = () => (during ??= dropped(sim, { seat: 'orders' }, 2))
    await sim.pass(10_000)
    await woken(sim, 'orders')
    sim.knobs.onAgents = undefined
    expect(await during).toBe('orders 2 holds no more.')
    expect(await woken(sim, 'orders')).toBe('[crew] The boss dropped your note 2:\n  The queue is slow on Mondays.')
  })

  test('the state of the notes cannot be read: mail goes on without them, nothing is written, and the pane says why; repaired, the lists come', async () => {
    const sim = await simOf({ members: ['orders'] })

    put(sim, 'own', 'orders', 1, LINES)
    sim.sys.files.set(PATHS.state, '{ half')
    expect(await woken(sim, 'orders')).toBe('')
    expect(seen(sim, 'orders')).toBeUndefined()
    expect(sim.office.view()).toMatchObject({ books: [], latest: [], broken: `notes unreadable: ${PATHS.state}` })
    expect(await sim.office.shareNote('orders', 1)).toBe(`The notes cannot be read: ${OFFICE}/.crew/notes/state.json`)
    expect(await asked(sim, async tools => expect(await tools.note({ says: 'x y' })).toBe('The notes cannot be read right now; try again later.'))).toBe('')
    expect(notesIn(sim, 'shared')).toEqual([])
    expect(sim.sys.files.get(PATHS.state)).toBe('{ half')

    sim.sys.files.delete(PATHS.state)
    expect(await woken(sim, 'orders')).toBe(`${HEAD}\n  1 ${LINES}`)
    expect(sim.office.view().broken).toBeUndefined()
  })

  test('the positions cannot be read: the same, with their file named', async () => {
    const sim = await simOf({ members: ['payments', 'inventory'], modules: MODULES })

    put(sim, 'own', 'payments', 1, LINES)
    sim.sys.files.set(`${OFFICE}/.crew/modules.json`, '{')
    sim.sys.files.set(`${OFFICE}/.crew/modules.bak.json`, '[]')
    await sim.restart()
    expect(await woken(sim, 'payments')).toBe('')
    expect(sim.office.view().broken).toBe(`positions unreadable: ${OFFICE}/.crew/modules.json`)
  })

  test('the member that changes Crew is given its own notes and nothing of the product’s', async () => {
    const sim = await simOf({ members: ['orders'], changes: true })

    put(sim, 'own', 'crew-dev', 1, 'The suite needs a clean home folder.')
    put(sim, 'shared', '', 1, 'Amounts are in cents.', { for: ['all'] })
    expect(await woken(sim, 'crew-dev')).toBe(`${HEAD}\n  1 The suite needs a clean home folder.`)
  })
})

/** `/crew drop …` and a yes to its question. */
async function dropped(sim: Sim, book: Parameters<Sim['office']['dropNote']>[0], n: number): Promise<string> {
  const got = await sim.office.dropNote(book, n)

  return 'said' in got ? got.said : got.go()
}

describe('a turn in a member’s own window', () => {
  const line = (sim: Sim, more: Partial<WindowLine>): Omit<WindowLine, 'n'> => ({ ts: sim.sys.clock.now, sessionId: sim.member('orders').sessionId, usd: 0, total: 0, in: 0, out: 0, model: 'm', context: 0, window: 0, changed: false, text: 'ok', branch: '', commit: '', files: null, ...more })

  test('its line says what the conversation was given there: the next mail repeats none of it, and tells what was dropped during the turn', async () => {
    const sim = await simOf({ members: ['orders'] })

    put(sim, 'own', 'orders', 1, LINES)
    await woken(sim, 'orders')

    const { digest } = seen(sim, 'orders') ?? { digest: '' }

    sim.sys.clock.now += 60_000

    const at = sim.sys.clock.now

    sim.sys.clock.now += SECOND
    await dropped(sim, { seat: 'orders' }, 1)
    sim.sys.clock.now += SECOND
    await appendWindow(sim.sys, OFFICE, 'orders', line(sim, { notes: digest, notesAt: at }))
    await sim.tick(SECOND)
    expect(seen(sim, 'orders')).toEqual({ sessionId: sim.member('orders').sessionId, digest, at })
    expect(await woken(sim, 'orders')).toBe(`[crew] The boss dropped your note 1:\n  ${LINES}`)
  })

  test('a line of another conversation says nothing of the seat’s own; a line without a word of it changes nothing', async () => {
    const sim = await simOf({ members: ['orders'] })

    await woken(sim, 'orders')

    const kept = seen(sim, 'orders')

    await appendWindow(sim.sys, OFFICE, 'orders', line(sim, { sessionId: 'ffffffff-0000-4000-8000-000000000000', notes: 'manager|x', notesAt: 5 }))
    await appendWindow(sim.sys, OFFICE, 'orders', line(sim, {}))
    await sim.tick(SECOND)
    expect(seen(sim, 'orders')).toEqual(kept)
  })

  test('a window that was moved to another session keeps what its conversation has read', async () => {
    const sim = await simOf({ members: ['orders'] })
    const NEXT = 'abababab-0000-4000-8000-000000000000'

    put(sim, 'own', 'orders', 1, LINES)
    await woken(sim, 'orders')

    const from = sim.member('orders').sessionId

    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId: NEXT, at: sim.sys.clock.now, open: true, from })
    await appendWindow(sim.sys, OFFICE, 'orders', line(sim, { sessionId: NEXT }))
    await sim.tick(SECOND)
    expect(sim.member('orders').sessionId).toBe(NEXT)
    expect(seen(sim, 'orders')?.sessionId).toBe(NEXT)
  })

  test('cleared there and moved between two looks: what the new conversation was given stays given', async () => {
    const [CLEARED, NEXT] = ['cdcdcdcd-0000-4000-8000-000000000000', 'abababab-0000-4000-8000-000000000000']
    const given = { sessionId: CLEARED, notes: 'manager|x', notesAt: 5, arrival: true as const }

    // `open`: the window is still there at the look. `turned`: a turn has ended in the moved session.
    for (const { open, turned } of [{ open: true, turned: false }, { open: true, turned: true }, { open: false, turned: true }, { open: false, turned: false }]) {
      const sim = await simOf({ members: ['orders'] })
      const beat = (): Promise<void> => writeBeat(sim.sys, OFFICE, 'orders', { sessionId: NEXT, at: sim.sys.clock.now, open, from: CLEARED })

      await woken(sim, 'orders')
      await appendWindow(sim.sys, OFFICE, 'orders', line(sim, given))
      if (turned) await appendWindow(sim.sys, OFFICE, 'orders', line(sim, { sessionId: NEXT }))
      await beat()
      await sim.tick(SECOND)
      // Only a conversation with a turn is on the disk: until the moved one has its first the seat holds the one before.
      expect([open, turned, sim.member('orders').sessionId]).toEqual([open, turned, turned ? NEXT : CLEARED])
      expect(seen(sim, 'orders')).toMatchObject({ sessionId: turned ? NEXT : CLEARED, digest: 'manager|x' })
      expect(sim.host().seats.orders?.arrival).toBe(undefined)
      if (!open || turned) continue
      await appendWindow(sim.sys, OFFICE, 'orders', line(sim, { sessionId: NEXT }))
      await beat()
      await sim.tick(SECOND)
      expect(sim.member('orders').sessionId).toBe(NEXT)
      expect(seen(sim, 'orders')).toMatchObject({ sessionId: NEXT, digest: 'manager|x' })
    }
  })
})

describe('what the manager is given', () => {
  test('a new conversation gets the sheet once; what comes later is told once, and a prompt that was dropped told nothing', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    put(sim, 'shared', '', 1, 'Amounts are in cents.', { for: ['all'] })
    await asked(sim, async tools => void (await tools.work({ action: 'open', title: 'Discount codes' })))

    sim.knobs.managerSession = 'nnnnnnnn-0000-4000-8000-000000000000'

    const prompt = await sim.office.bossContext()

    expect(prompt.blocks.at(-1)).toContain('Open work:\n  W-1 Discount codes · nobody works on it\nShared notes:\n  shared 1 Amounts are in cents.')
    prompt.dropped()
    expect((await sim.office.bossContext()).blocks.at(-1)).toContain('Open work:')
    expect(await asked(sim)).toContain('Open work:')
    expect(await asked(sim)).toBe('')

    // A member proposes something: one line, once, and no turn is started for it.
    const handed = sim.handed.length

    sim.script('orders', async run => void (await run.note({ says: LINES, for: ['payments'] })))
    await woken(sim, 'orders')
    await sim.pass(60_000)
    expect(sim.handed).toHaveLength(handed)
    expect(await asked(sim)).toBe(`[crew] Proposed to you:\n  orders 1 "${LINES}" for everybody, naming payments. note(accept="orders 1"), or note(refuse="orders 1", why=…)`)
    expect(await asked(sim)).toBe('')
    expect(stateOf(sim)?.asked).toEqual({ 'orders 1': ['manager'] })
  })

  test('mail the office hands over carries it in its own text, and counts only when it entered', async () => {
    const sim = await simOf({ members: ['orders'] })

    put(sim, 'shared', '', 1, 'Amounts are in cents.', { for: ['all'] })
    sim.knobs.refuseMail = 'the prompt box is busy'
    sim.script('orders', async run => void (await run.send({ kind: 'escalate', category: 'blocked', text: `Which table, for the ${run.nth}. time?` })))
    await woken(sim, 'orders')
    expect(seen(sim, 'manager')).toBeUndefined()

    sim.knobs.refuseMail = undefined
    await sim.pass(60_000)
    expect(sim.handed.map(one => headOf(one.frame))).toEqual(['[crew] Where things stand\nShared notes:\n  shared 1 Amounts are in cents.'])
    expect(seen(sim, 'manager')?.sessionId).toBe(MANAGER_SESSION)
    await woken(sim, 'orders')
    await sim.pass(60_000)
    expect(headOf(sim.handed.at(-1)?.frame ?? '')).toBe('')
    expect(sim.handed).toHaveLength(2)
  })

  test('a question it has not read comes with its mail and stands in no sheet; one it has read does', async () => {
    const sim = await simOf({ members: ['orders'] })

    sim.script('orders', async run => void (await run.send({ kind: 'escalate', category: 'blocked', text: 'Which table?' })))
    await woken(sim, 'orders')
    expect(sim.handed.map(one => one.frame)).toEqual([expect.stringMatching(/^\[crew\] 1 message\n/)])

    const back = await sim.office.compacted()

    expect(back).toBe('[crew] Where things stand\nWaits for you:\n  #or1 from orders: "Which table?"')
  })

  test('the boss goes to another conversation and comes back: each is told what it has not read', async () => {
    const sim = await simOf({ members: ['orders'] })

    put(sim, 'shared', '', 1, 'Amounts are in cents.', { for: ['all'] })
    await asked(sim)
    sim.knobs.managerSession = 'nnnnnnnn-0000-4000-8000-000000000000'
    expect(await asked(sim)).toContain('Where things stand')
    sim.knobs.managerSession = MANAGER_SESSION
    expect(await asked(sim)).toBe('')
    await dropped(sim, { list: 'shared' }, 1)
    expect(await asked(sim)).toBe('[crew] No shared note and no decision reaches you any more.')
    sim.knobs.managerSession = 'nnnnnnnn-0000-4000-8000-000000000000'
    expect(await asked(sim)).toBe('[crew] No shared note and no decision reaches you any more.')
    expect(sim.host().seats.manager?.notesBefore).toHaveLength(1)
  })

  test('twenty former conversations are kept, and no more', async () => {
    const sim = await simOf()

    for (let n = 0; n < 24; n++) {
      sim.knobs.managerSession = `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`
      await asked(sim)
    }

    const got = sim.host().seats.manager

    expect(got?.notesBefore?.map(one => Number(one.sessionId.slice(0, 8)))).toEqual(Array.from({ length: 20 }, (_, at) => at + 3))
    expect(got?.notesSeen?.sessionId).toStartWith('00000023')
  })

  test('at its spend limit nothing is given', async () => {
    const sim = await simOf()

    put(sim, 'shared', '', 1, 'Amounts are in cents.', { for: ['all'] })
    sim.knobs.turnUsd = 2
    await sim.boss()
    sim.knobs.managerSession = 'nnnnnnnn-0000-4000-8000-000000000000'
    await sim.office.limit('manager', '1')

    const prompt = await sim.office.bossContext()

    expect(prompt.blocks.filter(one => one.includes('shared 1'))).toEqual([])
    prompt.dropped()
    await sim.office.limit('manager', '9')
    expect(await asked(sim)).toContain('shared 1')
  })

  test('its conversation is compacted: the sheet and the lists go back at once, and the next prompt repeats none of it', async () => {
    const sim = await simOf({ members: ['orders'] })

    put(sim, 'shared', '', 1, 'Amounts are in cents.', { for: ['all'] })
    await asked(sim)
    expect(await sim.office.compacted()).toBe('[crew] Where things stand\nShared notes:\n  shared 1 Amounts are in cents.')
    sim.office.reading({ sessionId: MANAGER_SESSION, usd: 1, contextTokens: 10, contextWindow: 100, model: '' }, true)
    await sim.settle()
    expect(await asked(sim)).toBe('')

    // One the mod asked for where its own hook did not run.
    sim.office.reading({ sessionId: MANAGER_SESSION, usd: 1, contextTokens: 10, contextWindow: 100, model: '' })
    await sim.settle()
    expect(await asked(sim)).toBe('[crew] Where things stand\nShared notes:\n  shared 1 Amounts are in cents.')

    // Nothing can be put back: the next prompt brings it.
    sim.sys.files.set(PATHS.state, '{ half')
    expect(await sim.office.compacted()).toBeUndefined()
    sim.sys.files.delete(PATHS.state)
    expect(await asked(sim)).toContain('Where things stand')
  })

  test('it is compacted, or rewound, while the office still waits for the folder: the next prompt brings the lists', async () => {
    for (const how of ['compacted', 'rewound'] as const) {
      const sim = await simOf({ members: ['orders'] })

      put(sim, 'shared', '', 1, 'Amounts are in cents.', { for: ['all'] })
      expect(await asked(sim)).toContain('shared 1 Amounts are in cents.')
      expect(await asked(sim)).not.toContain('shared 1')

      // The terminal was killed, and its beat is not old yet when the conversation is opened again.
      await sim.restart('another-session', 'died')
      if (how === 'compacted') expect(await sim.office.compacted()).toBeUndefined()
      else sim.office.rewound(MANAGER_SESSION)
      await sim.pass(120_000)
      expect([how, await asked(sim)]).toEqual([how, expect.stringContaining('shared 1 Amounts are in cents.')])
      expect(await asked(sim)).not.toContain('shared 1')
    }
  })

  test('a conversation that began in this process has the manager’s rules in its system prompt: they do not ride its first prompt', async () => {
    const sim = await simOf()
    const NEXT = 'nnnnnnnn-0000-4000-8000-000000000000'
    const rules = async (): Promise<boolean> => (await sim.office.bossContext(false)).blocks.some(block => block.startsWith('# Crew'))

    sim.knobs.managerSession = NEXT
    expect(await rules()).toBe(true)
    sim.office.began(NEXT)
    await sim.settle()
    expect(await rules()).toBe(false)
    expect((await booksOf(sim)).briefed.some(one => one.startsWith(NEXT))).toBe(true)
    expect((await sim.office.mailContext(false)).blocks).toEqual([])

    // Its system prompt is made at its first prompt: with the rules as they are then.
    sim.knobs.managerSession = 'pppppppp-0000-4000-8000-000000000000'
    sim.office.began('pppppppp-0000-4000-8000-000000000000')
    await sim.settle()
    sim.sys.clock.now += SECOND
    await saveCrew(sim.sys, OFFICE, { ...sim.crew(), product: 'market' })
    await sim.tick(SECOND)
    expect(await rules()).toBe(false)
    expect(await rules()).toBe(false)

    // One it came to by itself still gets them.
    sim.knobs.managerSession = 'oooooooo-0000-4000-8000-000000000000'
    expect(await rules()).toBe(true)
  })
})

describe('the manager’s tools', () => {
  test('a decision of the boss needs words they typed; it says whose it is, and the manager cannot replace or drop it alone', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })
    const NOT = 'said: no words of the boss came with this turn, so leave said out: the decision is then yours.'

    await asked(sim, async tools => {
      expect(await tools.decide({ what: 'Old codes stay valid.', for: ['orders'], said: 'keep them until January' }, ['please keep them  until January'])).toBe('decision 1 holds for orders, as the boss said it.')
      expect(await tools.decide({ what: 'Codes are upper case.', said: 'keep them until January' })).toBe(NOT)
      expect(await tools.decide({ what: 'Codes end in March.', for: ['orders'], replaces: '1' })).toContain('It changes only with their own words')
      expect(await tools.note({ drop: 'decision 1' })).toContain('It goes only with their own words')
      expect(await tools.note({ drop: 'decision 1', said: 'forget the old codes' }, ['forget the old codes, all of them'])).toBe('decision 1 holds no more.')
    })
    expect(sim.sys.files.get(`${PATHS.dir}/_decisions/1.md`)).toContain('\nsaid      keep them until January\nhad       orders\nfrom      manager · - · 2026-11-10 12:00Z · - · boss\n')
    expect(sim.sys.files.has(`${PATHS.dir}/_decisions/2.md`)).toBe(false)
  })

  test('it accepts and refuses what a member proposed; its own change is no news to it, the member hears of a no', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('orders', async run => {
      if (run.nth > 1) return

      await run.note({ says: LINES, for: ['payments'] })
      await run.note({ says: 'The queue is slow on Mondays.', for: ['payments'] })
    })
    await woken(sim, 'orders')
    await asked(sim, async tools => {
      expect(await tools.note({ accept: 'orders 1' })).toBe('shared 1 is kept, for everybody, naming payments.')
      expect(await tools.note({ refuse: 'orders 2' })).toBe('refuse: say why. orders is told.')
      expect(await tools.note({ refuse: 'orders 2', why: 'Everybody knows.' })).toBe('orders is told with its next mail.')
    })
    expect(await asked(sim)).toBe('')
    expect(await woken(sim, 'payments')).toContain(`shared 1 ${LINES}`)
    expect(await woken(sim, 'orders')).toBe(`[crew] Shared notes, for everybody.\n  shared 1 ${LINES}\n\n[crew] The manager did not share your note 2:\n  Everybody knows.`)
  })

  test('a subagent reads, and changes nothing others are given', async () => {
    const sim = await simOf({ members: ['orders'] })

    put(sim, 'own', 'orders', 1, LINES, { for: ['all'] })
    await asked(sim, async tools => {
      const NO = 'An agent only reads notes. What is to be kept is for whoever started it: hand it back in your answer.'

      expect(await tools.note({ read: 'orders 1' }, [], 'agent')).toStartWith(`orders 1: ${LINES}`)
      for (const input of [{ says: 'A fact.' }, { accept: 'orders 1' }, { refuse: 'orders 1', why: 'no' }]) expect(await tools.note(input, [], 'agent')).toBe(NO)
      expect(await tools.decide({ what: 'It is so.' }, [], 'agent')).toBe(NO)
    })
    expect([notesIn(sim, 'shared'), notesIn(sim, 'decision'), stateOf(sim)?.refused ?? {}]).toEqual([[], [], {}])
    sim.script('orders', async run => {
      expect(await run.note({ says: 'Found by an agent.' }, 'agent')).toBe('Note 2 is kept.')
      expect(await run.note({ drop: '1' }, 'agent')).toStartWith('An agent reads')
    })
    await woken(sim, 'orders')
    expect(notesIn(sim, 'own', 'orders')).toEqual([LINES, 'Found by an agent.'])
  })

  test('an office that only looks on keeps nothing, and shows what is there', async () => {
    const sim = await simOf({ members: ['orders'] })

    put(sim, 'own', 'orders', 1, LINES)

    const other = await sim.another('another-terminal')

    expect(await other.office.note({ says: 'A fact.' }, { typed: [], turn: '', agent: false })).toStartWith('the office is not ready')
    expect(await other.office.compacted()).toBeUndefined()
    expect(other.office.view().books.find(row => row.book === 'orders')?.count).toBe(1)
    expect((await other.office.book('orders'))?.all.map(row => row.says)).toEqual([LINES])
    await other.office.stop()
  })
})

describe('a submanager', () => {
  const crewed = (more: Parameters<typeof simOf>[0] = {}): Promise<Sim> => simOf({ members: ['orders', 'payments', 'inventory'], modules: MODULES, ...more })

  test('its request is a line of its outbox: the office carries it out, and nothing of it is mail', async () => {
    const sim = await crewed()

    sim.script('billing', async run => {
      if (run.nth === 1) expect(await run.note({ says: LINES, for: ['billing'] })).toBe('Handed to the office. It becomes a shared note for billing.')
    })
    await woken(sim, 'billing')

    const sent = await sim.sent('billing')

    expect(sent).toMatchObject([{ kind: 'keep', to: 'office', n: 1 }])
    expect(notesIn(sim, 'shared')).toEqual([LINES])
    expect(sim.sys.files.get(`${PATHS.dir}/_shared/1.md`)).toContain('for       billing\nfrom      billing · - · ')
    expect(sim.host().ledger.seq.billing).toBe(1)
    expect([sim.host().mail.map(one => one.from), sim.host().ledger.open, Object.keys(sim.host().ledger.scopes).filter(one => one !== 'day:2026-11-10')]).toEqual([['office'], [], []])
    // Its own change is no news to it; its members get it, and nobody else.
    expect(await woken(sim, 'billing')).toBe('')
    expect(await woken(sim, 'payments')).toContain(`[crew] Notes of billing, your module.\n  shared 1 ${LINES}`)
    expect(await woken(sim, 'orders')).toBe('')
    await sim.pass(60_000)
    expect(sim.runs.map(run => run.seat)).toEqual(['billing', 'billing', 'payments', 'orders'])
  })

  test('what it asks for in the middle of a run is taken in then, and is no news to it afterwards', async () => {
    const sim = await crewed()

    sim.script('billing', async run => {
      if (run.nth > 1) return

      await run.note({ says: LINES, for: ['billing'] })
      await run.seen()
      expect(notesIn(sim, 'shared')).toEqual([LINES])
      await run.decide({ what: 'Cents everywhere.' })
      await run.seen()
    })
    await woken(sim, 'billing')
    expect(notesIn(sim, 'decision')).toEqual(['Cents everywhere.'])
    expect(await woken(sim, 'billing')).toBe('')
  })

  test('what the office cannot do any more is told to it with its next mail, and nobody is woken', async () => {
    const sim = await crewed()

    put(sim, 'own', 'payments', 1, LINES, { for: ['inventory'] })
    sim.script('billing', async run => {
      if (run.nth > 1) return

      expect(await run.note({ accept: 'payments 1' })).toStartWith('Handed to the office.')
      // Before the office reads it, its writer drops the note.
      sim.sys.files.set(PATHS.dropped('payments'), JSON.stringify({ '1': { at: sim.sys.clock.now } }))
    })
    await woken(sim, 'billing')
    await sim.pass(60_000)
    expect(sim.runs).toHaveLength(1)
    await woken(sim, 'billing')
    expect(frames(sim, 'billing').at(-1)).toContain('Not done: accept payments 1. payments 1 is not proposed. Nothing is proposed to you.')
  })

  test('it is let go and nobody stood in its module: the manager is told once what nobody is given any more', async () => {
    for (const [members, to, wanted] of [
      [[], 'manager', 'Nobody is given shared 1 and decision 1 any more: drop them, or write them again for others.'],
      [[], 'sales', 'Nobody is given shared 1 and decision 1 any more: drop them, or write them again for others.'],
      [['payments'], 'manager', undefined],
    ] as const) {
      const sim = await simOf({ members: ['orders', 'payments', 'inventory'], modules: { billing: [...members], sales: ['orders'] } })

      put(sim, 'shared', '', 1, LINES, { for: ['billing'] })
      put(sim, 'shared', '', 2, 'Cents everywhere.', { for: ['all'] })
      put(sim, 'shared', '', 3, 'Of the others.', { for: ['sales'] })
      put(sim, 'decision', '', 1, 'Codes stay.', { for: ['billing'] })
      put(sim, 'decision', '', 2, 'Orders first.', { for: ['billing', 'orders'] })

      const going = await sim.office.fire('billing', to)

      if ('said' in going) throw new Error(going.said)

      expect(await going.go()).toStartWith('billing was let go')
      await sim.settle()

      const lines = (await sim.sent('office')).filter(env => env.kind === 'notice').map(env => [env.to, env.text.split('\n').filter(line => line.startsWith('Nobody is given'))] as const)

      expect([to, members, lines.filter(([, some]) => some.length > 0)]).toEqual([to, members, wanted === undefined ? [] : [['manager', [wanted]]]])
      expect(lines.map(([seat]) => seat).sort()).toEqual(to === 'manager' ? ['manager'] : ['manager', 'sales'])
    }
  })

  test('a line that asks for nothing, and one of a seat that keeps nothing, are passed over; the cursor goes on', async () => {
    const sim = await crewed()
    const add = async (seat: string, tag: string, n: number, text: string): Promise<void> => {
      await sim.sys.write(`${OFFICE}/.crew/outbox/${seat}/${DAY}.jsonl`, `${JSON.stringify({ id: `${tag}${n}`, n, ts: NOON, from: seat, to: 'office', kind: 'keep', text })}\n`)
    }

    await add('billing', 'bi', 1, 'what?')
    await add('orders', 'or', 1, JSON.stringify({ do: 'share', says: LINES, why: '', where: '', for: ['all'] }))
    await sim.tick(SECOND)
    expect([sim.host().ledger.seq.billing, sim.host().ledger.seq.orders, notesIn(sim, 'shared')]).toEqual([1, 1, []])
    await woken(sim, 'orders')
    expect(frames(sim, 'orders').at(-1)).toContain('orders keeps no shared notes and no decisions.')
  })

  test('a line that is taken in a second time, by an office that lost its books in between, is done once and called done', async () => {
    const sim = await crewed()

    put(sim, 'own', 'payments', 1, LINES, { for: ['inventory'] })
    put(sim, 'own', 'payments', 2, 'The queue is slow.', { for: ['inventory'] })
    put(sim, 'shared', '', 1, 'Old.', { for: ['billing'] })
    sim.script('billing', async run => {
      if (run.nth > 1) return

      for (const input of [{ says: 'Charges first.', for: ['billing'] }, { accept: 'payments 1' }, { refuse: 'payments 2', why: 'Known.' }, { drop: 'shared 1' }]) expect(await run.note(input)).toStartWith('Handed to the office.')
      expect(await run.decide({ what: 'Cents everywhere.' })).toStartWith('Handed to the office.')
    })
    await woken(sim, 'billing')

    const kept = (): unknown => [notesIn(sim, 'shared'), notesIn(sim, 'decision'), Object.keys(stateOf(sim)?.gone ?? {}), Object.keys(stateOf(sim)?.refused ?? {})]
    const once = kept()

    expect(once).toEqual([['Old.', 'Charges first.', LINES], ['Cents everywhere.'], ['shared 1'], ['payments 2']])
    await sim.office.stop()

    const host = await booksOf(sim)

    await saveHost(sim.sys, OFFICE, { ...host, ledger: { ...host.ledger, seq: { ...host.ledger.seq, billing: 0 } }, sizes: {} })
    await sim.restart()
    expect(sim.host().ledger.seq.billing).toBe(5)
    expect(kept()).toEqual(once)
    await woken(sim, 'billing')
    expect(frames(sim, 'billing').at(-1)).not.toContain('Not done')
  })

  test('its new conversation: where things stand in its module, its document, its notes; a question to it; the cards of its members', async () => {
    const sim = await crewed()

    await saveCard(sim.sys, OFFICE, card('payments', 'Charges customers.'))
    put(sim, 'own', 'billing', 1, 'Ask payments first.')
    put(sim, 'own', 'inventory', 4, 'Stock is counted at night.', { for: ['payments'] })

    const first = await woken(sim, 'billing')

    expect(first).toBe(
      [
        '[crew] Where things stand\nYour module:\n  payments — Charges customers.\n  inventory — (no card yet)\nProposed to you:\n  inventory 4 "Stock is counted at night." for billing, naming payments. note(accept="inventory 4"), or note(refuse="inventory 4", why=…)',
        '[crew] MODULE.md is not written yet. Before you split any work: read the card, SERVICE.md and notes (note(read="<name>")) of each member, then write it: who does what, how the work runs through, what others get.',
        `${HEAD}\n  1 Ask payments first.`,
      ].join('\n\n'),
    )
    expect(stateOf(sim)?.asked).toEqual({ 'inventory 4': ['billing'] })
    expect(await woken(sim, 'billing')).toBe('')

    await sim.sys.write(`${OFFICE}/members/billing/MODULE.md`, '# Billing\n\npayments charges, inventory counts.\n')
    await sim.office.clear('billing')

    const again = await woken(sim, 'billing')

    expect(again).toContain('[crew] Your MODULE.md:\n  # Billing\n  \n  payments charges, inventory counts.')
    // Its document stands there once, and JOB.md is none.
    expect(again.split('payments charges, inventory counts.')).toHaveLength(2)
    expect(again).not.toContain('Leads its module')
  })

  test('a member that has not learned its repository yet joins its module when it has', async () => {
    const sim = await crewed()

    await saveCard(sim.sys, OFFICE, card('inventory', 'Counts the stock.'))
    sim.host().onboardPending.push('inventory')
    expect(await woken(sim, 'billing')).toContain('Your module:\n  payments — (no card yet)\n\n[crew] MODULE.md is not written yet.')
    sim.host().onboardPending.length = 0
    expect(await woken(sim, 'billing')).toBe('[crew] Your module: inventory joined.\n  inventory — Counts the stock.')
  })

  test('the positions changed: the member, both submanagers and the manager read it with their next mail, there and back nothing', async () => {
    const sim = await simOf({ members: ['orders', 'payments', 'inventory'], modules: { billing: ['payments'], sales: ['orders', 'inventory'] } })
    const place = async (modules: Modules): Promise<void> => {
      await saveModules(sim.sys, OFFICE, modules)
      await saveCrew(sim.sys, OFFICE, { ...sim.crew(), manager: { ...sim.crew().manager, limit: 100 + sim.runs.length } })
      sim.sys.clock.now += SECOND
      await sim.tick(SECOND)
    }

    put(sim, 'decision', '', 1, 'Stock is never negative.', { for: ['sales'] })
    for (const seat of ['orders', 'inventory', 'billing', 'sales']) await woken(sim, seat)
    await asked(sim)

    // As the office keeps it once it has seen a move.
    sim.host().stood = { inventory: { lead: 'billing', was: 'sales' } }
    await place({ billing: ['payments', 'inventory'], sales: ['orders'] })
    expect(await woken(sim, 'inventory')).toStartWith('[crew] You stand under billing now, your submanager: new work comes from it, and its orders count like the manager\'s.')
    expect(await woken(sim, 'billing')).toStartWith('[crew] Your module: inventory joined.\n  inventory — (no card yet)\n  decision 1 "Stock is never negative." holds in sales and does not come along with inventory.')
    expect(await woken(sim, 'sales')).toStartWith('[crew] Your module: inventory left.')
    expect(await asked(sim)).toStartWith('[crew] Modules: billing (payments, inventory) · sales (orders).')
    expect(await woken(sim, 'orders')).toBe('')

    // Taken back before anybody read it.
    await place({ billing: ['payments', 'orders', 'inventory'], sales: [] })
    await place({ billing: ['payments', 'inventory'], sales: ['orders'] })
    expect(await woken(sim, 'orders')).toBe('')
    expect(await woken(sim, 'billing')).toBe('')
  })
})

describe('the boss’s commands and the pane', () => {
  test('share, refuse and drop: what each answers, and what the member and the manager read of it', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    put(sim, 'own', 'orders', 1, LINES)
    put(sim, 'own', 'orders', 2, 'The queue is slow.', { for: ['payments'] })
    await woken(sim, 'orders')
    await asked(sim)
    expect(await sim.office.shareNote('orders', 1)).toBe('shared 1 is kept, for everybody.')
    expect(await sim.office.shareNote('orders', 1)).toBe('orders 1 is shared already: shared 1.')
    expect(await sim.office.refuseNote('orders', 2)).toBe('orders is told with its next mail.')
    expect(await sim.office.refuseNote('orders', 9)).toContain('orders 9 is not proposed.')
    expect(await sim.office.dropNote({ list: 'decision' }, 3)).toEqual({ said: 'There is no decision 3.' })
    expect(await sim.office.dropNote({ seat: 'nobody' }, 3)).toHaveProperty('said')
    expect(await sim.office.dropNote({ list: 'shared' }, 1)).toMatchObject({ ask: { question: `Drop shared note 1 (everybody)? Are you sure?\n${LINES}`, yes: 'Drop' } })
    // Asked is not dropped.
    expect(sim.office.view().books.find(row => row.book === '*shared')?.count).toBe(1)
    expect(await asked(sim)).toStartWith('[crew] Shared notes, for everybody.')
    expect(await woken(sim, 'orders')).toBe(`[crew] Shared notes, for everybody.\n  shared 1 ${LINES}\n\n[crew] The boss did not share your note 2.`)
  })

  test('notes, sheet, the rows and a book with its document', async () => {
    const sim = await simOf({ members: ['orders'], modules: { billing: [] } })

    expect(await sim.office.sheet()).toContain('Modules:\n  billing · nobody')
    put(sim, 'own', 'orders', 1, LINES, { why: 'The provider refuses a cent.' })
    put(sim, 'decision', '', 1, 'Old codes stay valid.', { for: ['all'], said: 'they stay valid' })
    await sim.sys.write('/code/orders/.crew/SERVICE.md', '# Orders\n')
    await sim.sys.write(`${OFFICE}/members/billing/MODULE.md`, '# Billing\n')
    await sim.tick(SECOND)
    expect(await sim.office.notes()).toBe('shared  0\ndecisions  1\nbilling  0\norders  1')
    expect(await sim.office.notes({ seat: 'orders' })).toBe(`1  ${LINES} · 12:00`)
    expect(await sim.office.notes({ list: 'decision' })).toBe('1  Old codes stay valid. · 12:00 · yours')
    expect(await sim.office.notes({ list: 'shared' })).toBe('no shared notes')
    expect(await sim.office.notes({ seat: 'nobody' })).toBe('no member named "nobody"')
    expect(sim.office.view().books.map(row => [row.book, row.count])).toEqual([['*shared', 0], ['*decisions', 1], ['billing', 0], ['orders', 1]])
    expect(sim.office.view().latest.map(row => [row.book, row.ref])).toEqual([['*decisions', '1'], ['orders', '1']])
    expect(await sim.office.book('orders')).toMatchObject({ book: 'orders', text: { name: 'SERVICE.md', when: '12:00', body: '# Orders\n' }, all: [{ ref: '1', says: LINES, why: 'The provider refuses a cent.' }] })
    expect((await sim.office.book('billing'))?.text).toEqual({ name: 'MODULE.md', when: '12:00', body: '# Billing\n' })
    expect((await sim.office.book('*decisions'))?.all.map(row => row.state)).toEqual(['yours'])
  })

  test('a member that is let go takes its notes with it, and what it shared stays; what an older Crew left of one goes at the start', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    put(sim, 'own', 'orders', 1, LINES, { for: ['all'] })
    put(sim, 'own', 'payments', 1, 'Mine.')
    await sim.office.shareNote('orders', 1)
    await woken(sim, 'orders')
    await fire(sim.office, 'orders')
    await sim.settle()
    expect([...sim.sys.files.keys()].filter(path => path.startsWith(`${PATHS.dir}/`)).sort()).toEqual([`${PATHS.dir}/_shared/1.md`, `${PATHS.dir}/payments/1.md`, ...[PATHS.state, PATHS.stateBak].filter(path => sim.sys.files.has(path)).sort()])
    expect(sim.office.view().books.map(row => [row.book, row.count])).toEqual([['*shared', 1], ['*decisions', 0], ['payments', 1]])
    expect(seen(sim, 'orders')).toBeUndefined()

    put(sim, 'own', 'orders', 1, LINES)
    put(sim, 'own', 'stranger', 1, 'A folder that was never a member.')
    await sim.restart()
    expect(notesIn(sim, 'own', 'orders')).toEqual([])
    expect(notesIn(sim, 'own', 'stranger')).toHaveLength(1)
    expect(notesIn(sim, 'own', 'payments')).toHaveLength(1)
  })
})

describe('the mark of a changed file', () => {
  /** Git on the machine as far as a mark needs it: the last commit of `orders`, and what is in it and on the disk. */
  function repo(sim: Sim): { head: { commit: string; files: Record<string, string> }; asked: string[]; down: boolean } {
    const git = { head: { commit: 'aaaaaaa', files: {} as Record<string, string> }, asked: [] as string[], down: false }
    const id = (text: string): string => [...text].map(char => char.charCodeAt(0).toString(16)).join('').padEnd(40, '0').slice(0, 40)

    sim.knobs.exec = argv => {
      const paths = argv.slice(argv.indexOf('--') + 1)

      if (argv.includes('log')) return { code: 0, stdout: `${git.head.commit}\n`, stderr: '' }
      if (!argv.includes('hash-object') && !argv.includes('ls-tree')) return undefined

      git.asked.push(argv.includes('hash-object') ? 'disk' : 'head')

      if (git.down) return { code: 128, stdout: '', stderr: 'fatal' }
      if (argv.includes('hash-object')) return { code: 0, stdout: paths.map(path => `${id(sim.sys.files.get(`/code/orders/${path}`) ?? '')}\n`).join(''), stderr: '' }

      return { code: 0, stdout: paths.flatMap(path => (git.head.files[path] === undefined ? [] : [`100644 blob ${id(git.head.files[path] ?? '')}\t${path}\0`])).join(''), stderr: '' }
    }

    return git
  }

  test('a note gets the id of its file when its run has ended, and is old once another file is committed there; mail waits for none of it', async () => {
    const sim = await simOf({ members: ['orders'] })
    const git = repo(sim)

    git.head.files['go.mod'] = 'module orders\n'
    // The office knows the commit its folder stands on from here on.
    await woken(sim, 'orders')
    await sim.tick(SECOND)
    sim.script('orders', async run => {
      if (run.nth !== 2) return

      expect(await run.note({ says: LINES, where: 'go.mod' })).toBe('Note 1 is kept.')
      await run.note({ says: 'No file.' })
      await run.seen()
      expect(git.asked).toEqual([])
      // Still the member's own work: the file changes after the note was written, and before the run ends.
      sim.sys.files.set('/code/orders/go.mod', 'module orders v2\n')
    })
    await woken(sim, 'orders')
    await sim.pass(10_000)
    expect(git.asked).toEqual(['disk', 'head', 'disk'])
    expect(sim.office.view().books.find(row => row.book === 'orders')?.old).toBe(0)

    // Committed: the file of the note.
    git.head = { commit: 'bbbbbbb', files: { 'go.mod': 'module orders v2\n' } }
    await woken(sim, 'orders')
    await sim.pass(10_000)
    expect(sim.office.view().books.find(row => row.book === 'orders')?.old).toBe(0)

    const quiet = git.asked.length

    await sim.pass(30_000)
    expect(git.asked).toHaveLength(quiet)

    // Changed by somebody, and committed.
    sim.sys.files.set('/code/orders/go.mod', 'module orders v3\n')
    git.head = { commit: 'ccccccc', files: { 'go.mod': 'module orders v3\n' } }
    await woken(sim, 'orders')
    await sim.pass(10_000)
    expect(sim.office.view().books.find(row => row.book === 'orders')?.old).toBe(1)
    // The mark is no news by itself: it is said where the list is given anyway.
    expect(await woken(sim, 'orders')).toBe('')
    await sim.office.clear('orders')
    expect(await woken(sim, 'orders')).toContain(`  1 ${LINES} (go.mod; its file changed since)`)
    // Kept across a new office.
    await sim.restart()
    expect(sim.office.view().books.find(row => row.book === 'orders')?.old).toBe(1)
  })

  test('git that does not answer: nothing is called old, and it is not asked again with every look', async () => {
    const sim = await simOf({ members: ['orders'] })
    const git = repo(sim)

    git.down = true
    sim.script('orders', async run => void (run.nth === 1 && (await run.note({ says: LINES, where: 'go.mod' }))))
    await woken(sim, 'orders')
    await sim.pass(60_000)
    expect(git.asked).toEqual(['disk'])
    git.down = false
    git.head.files['go.mod'] = 'module orders\n'
    await woken(sim, 'orders')
    await sim.pass(10_000)
    expect(git.asked).toEqual(['disk', 'disk', 'head'])
    expect(sim.office.view().books.find(row => row.book === 'orders')?.old).toBe(0)
  })

  test('in a window that stands open a note waits for the line of its turn', async () => {
    const sim = await simOf({ members: ['orders'] })
    const git = repo(sim)

    await woken(sim, 'orders')
    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId: sim.member('orders').sessionId, at: sim.sys.clock.now, open: true })
    put(sim, 'own', 'orders', 1, LINES, { where: 'go.mod', from: { seat: 'orders', work: '', at: sim.sys.clock.now, commit: '', by: 'boss' } })
    await sim.tick(SECOND)
    await sim.tick(SECOND)
    expect(git.asked).toEqual([])
    sim.sys.clock.now += 60_000
    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId: sim.member('orders').sessionId, at: sim.sys.clock.now, open: true })
    await appendWindow(sim.sys, OFFICE, 'orders', { ts: sim.sys.clock.now, sessionId: sim.member('orders').sessionId, usd: 0, total: 0, in: 0, out: 0, model: 'm', context: 0, window: 0, changed: true, text: 'ok', branch: 'main', commit: 'aaaaaaa', files: 1 })
    await sim.tick(SECOND)
    await sim.tick(SECOND)
    expect(git.asked[0]).toBe('disk')
  })
})

describe('an office that ends between any two writes', () => {
  /** A day in a crew that remembers: a proposal, a yes, a submanager's note, a decision, a no, and mail for all of them. */
  async function day(sim: Sim): Promise<void> {
    sim.script('orders', async run => void (run.nth === 1 && (await run.note({ says: LINES, for: ['all'] }))))
    sim.script('billing', async run => void (run.nth === 1 && (await run.note({ says: 'Payments charges first.', for: ['billing'] }))))
    await wake(sim, 'orders')
    await wake(sim, 'billing')
    await sim.settle()
    await sim.boss(async tools => {
      await tools.note({ accept: 'orders 1' })
      await tools.decide({ what: 'Cents everywhere.', said: 'cents, everywhere, please' }, ['cents, everywhere, please'])
    })
    await wake(sim, 'payments')
    await sim.settle()
  }

  test('nothing is kept twice, nothing asked for is lost, everybody is given all of it, and mail goes on', SLOW, async () => {
    let writes = 0
    let left = Infinity
    const cut = (): boolean => ++writes > left
    const whole = await simOf({ members: ['orders', 'payments', 'inventory'], modules: MODULES })

    whole.knobs.diskFull = cut
    await day(whole)

    const all = writes

    expect(all).toBeGreaterThan(40)

    // Every third write, to keep this short.
    for (let k = 1; k < all; k += 3) {
      const sim = await simOf({ members: ['orders', 'payments', 'inventory'], modules: MODULES })

      writes = 0
      left = k
      sim.knobs.diskFull = cut
      // From that write on the disk takes nothing: what the process still did in its memory is gone with it.
      await day(sim).catch(() => undefined)
      sim.knobs.diskFull = undefined
      left = Infinity
      await sim.restart(undefined, 'died')
      await sim.pass(120_000)
      // Everybody goes on: what was not asked for yet is asked for now.
      for (const seat of ['orders', 'billing']) sim.script(seat, () => undefined)
      if (!notesIn(sim, 'own', 'orders').includes(LINES)) put(sim, 'own', 'orders', 1, LINES, { for: ['all'] })
      await sim.boss(async tools => {
        await tools.note({ accept: 'orders 1' })
        await tools.decide({ what: 'Cents everywhere.', said: 'cents, everywhere, please' }, ['cents, everywhere, please'])
      })

      expect([k, notesIn(sim, 'own', 'orders')]).toEqual([k, [LINES]])
      expect([k, notesIn(sim, 'shared').filter(says => says === LINES)]).toEqual([k, [LINES]])
      expect([k, notesIn(sim, 'decision')]).toEqual([k, ['Cents everywhere.']])

      // What a submanager's model was told the office has, the office has kept.
      const handed = (await readOutbox(sim.sys, OFFICE, 'billing', [DAY])).filter(env => String(env.kind) === 'keep').length

      expect([k, notesIn(sim, 'shared').filter(says => says === 'Payments charges first.').length]).toEqual([k, Math.min(1, handed)])
      await woken(sim, 'payments')

      const given = frames(sim, 'payments').join('\n')

      expect([k, given.includes(LINES), given.includes('Cents everywhere. (the boss)')]).toEqual([k, true, true])
      expect([k, sim.runs.some(run => run.frame.includes('Not done:'))]).toEqual([k, false])
      expect([k, sim.office.view().broken]).toEqual([k, undefined])
    }
  })
})

describe('whatever happens in whatever order', () => {
  type Kept = { what: What; seat: string; n: number; for: string[]; had: string[]; of: string; by: string }

  /** What holds by the files themselves, read here without a rule of the code's: a name for each, whose it is, whom it is for. */
  function held(sim: Sim): Map<string, Kept> {
    const files = new Map<string, Kept & { replaces: number }>()
    const names = (text: string | undefined): string[] => (text ?? '').split(/ · |, /).filter(one => one !== '')

    for (const [path, text] of sim.sys.files) {
      const [, folder = '', n = ''] = /\/notes\/([^/]+)\/(\d+)\.md$/.exec(path) ?? []

      if (n === '') continue

      const field = (word: string): string | undefined => new RegExp(`^${word} +(.*)$`, 'm').exec(text)?.[1]
      const what: What = folder === '_shared' ? 'shared' : folder === '_decisions' ? 'decision' : 'own'
      const [writer = '', number] = (field('from') ?? '').split(' · ')[0]?.split(' ') ?? []

      files.set(`${what === 'own' ? folder : what} ${n}`, { what, seat: what === 'own' ? folder : '', n: Number(n), for: names(field('for')), had: names(field('had')), of: number === undefined ? '' : `${writer} ${number}`, by: writer, replaces: Number(field('replaces') ?? 0) })
    }

    const state = stateOf(sim)

    for (const [name, one] of [...files]) {
      const book = name.replace(/ \d+$/, '')

      if ([...files].some(([other, by]) => by.replaces === one.n && other.replace(/ \d+$/, '') === book)) one.what = 'gone' as What
      if (state?.gone[name] !== undefined) one.what = 'gone' as What
      if (one.seat !== '' && (JSON.parse(sim.sys.files.get(PATHS.dropped(one.seat)) ?? '{}') as Record<string, unknown>)[String(one.n)] !== undefined) one.what = 'gone' as What
    }

    return new Map([...files].filter(([, one]) => String(one.what) !== 'gone'))
  }

  const TEAM = ['payments', 'inventory']
  /** Whom a name in `for` stands for here: `billing` leads these two. */
  const stands = (name: string, seat: string): boolean => name === 'all' || name === seat || (name === 'billing' && [...TEAM, 'billing'].includes(seat))

  function reaches(one: Kept, seat: string): boolean {
    if (one.for.some(name => stands(name, seat)) || one.had.includes(seat)) return true

    // A submanager is given the decisions of its members too.
    return seat === 'billing' && one.what === 'decision' && TEAM.some(member => reaches(one, member))
  }

  /** One walk. `moves`: members move on the way, submanagers come and go, and there is work. Then whom a note reaches is asked of the rules, which have tests of their own (tests-modules/circles-play.test.ts). */
  async function walk(seed: number, moves: boolean): Promise<void> {
    {
      let dice = seed
      const roll = (n: number): number => {
        dice = (dice * 1103515245 + 12345) % 2147483648

        return Math.floor((dice / 2147483648) * n)
      }
      const pick = <T>(from: readonly T[]): T => from[roll(from.length)] as T
      const sim = await simOf({ members: ['orders', 'payments', 'inventory'], modules: MODULES })
      const names = ['orders', 'payments', 'inventory', 'billing', 'sales']
      const seats = (): string[] => names.filter(name => sim.crew().members.some(one => one.name === name))
      const workers = (): string[] => workersOf(sim.crew())
      const subs = (): string[] => subsOf(sim.crew())
      const given = (one: Kept, seat: string): boolean => (moves ? isGiven(sim.crew(), sim.host().ledger, seat, { what: one.what === 'decision' ? 'decision' : 'shared', for: one.for, had: one.had }) : reaches(one, seat))
      // What the conversation of each seat knows, from the texts it read and the notes it wrote.
      const knows = new Map(names.map(seat => [seat, new Set<string>()]))
      const trail: string[] = []
      let does: ((run: Parameters<Parameters<Sim['script']>[1]>[0]) => Promise<unknown>) | undefined
      let fails = false

      const read = (seat: string, text: string): void => {
        const all = knows.get(seat) ?? new Set<string>()
        const common = (): void => void [...all].forEach(one => /^(?:shared|decision) /.test(one) && all.delete(one))

        // After a clear or a lost conversation the frame says so, and a compaction gives everything.
        if (text.includes('This takes the place of the lists') || text.includes('reaches you any more')) common()

        for (const line of text.split('\n')) {
          // What a member that joined does not bring along is named to its submanager, and does not hold for it.
          const [, name] = line.includes('does not come along with') ? [] : (/^ {2}((?:shared |decision )?\d+) /.exec(line) ?? [])
          const [, gone] = /dropped your note (\d+):/.exec(line) ?? []

          if (name !== undefined) all.add(/^\d/.test(name) ? `${seat} ${name}` : name)
          const [, alone] = / no more\. Your note (\d+) (?:does|holds):/.exec(line) ?? []

          if (gone !== undefined) all.delete(`${seat} ${gone}`)
          if (alone !== undefined) all.add(`${seat} ${alone}`)
        }
      }

      for (const seat of names) {
        sim.script(seat, async run => {
          read(seat, headOf(run.frame))
          if (fails) {
            // What a run that failed left of it is not known: the office gives all of it again where it gave anything.
            if (headOf(run.frame) !== '') knows.get(seat)?.clear()
            fails = false

            return { fail: { result: 'API Error: overloaded' } }
          }

          const act = does

          does = undefined
          await act?.(run)

          return undefined
        })
      }

      const own = (seat: string): Kept[] => [...held(sim).values()].filter(one => one.what === 'own' && one.seat === seat)
      let written = 0
      const steps: Record<string, (seat: string) => Promise<unknown> | void> = {
        note: seat => void (does = async run => {
          const said = await run.note({ says: `Fact ${++written}.`, ...(roll(2) === 0 ? {} : { for: [pick(['all', 'orders', 'payments', 'billing'])] }) })
          const n = /^Note (\d+) is kept/.exec(said)?.[1]

          if (n !== undefined) knows.get(seat)?.add(`${seat} ${n}`)
        }),
        replace: seat => {
          const old = own(seat)[0]

          if (old !== undefined)
            does = async run => {
              const n = /^Note (\d+) is kept/.exec(await run.note({ says: `Fact ${++written}.`, replaces: String(old.n) }))?.[1]

              knows.get(seat)?.delete(`${seat} ${old.n}`)
              if (n !== undefined) knows.get(seat)?.add(`${seat} ${n}`)
            }
        },
        gone: seat => {
          const old = own(seat)[0]

          if (old !== undefined)
            does = async run => {
              await run.note({ drop: String(old.n) })
              knows.get(seat)?.delete(`${seat} ${old.n}`)
            }
        },
        decide: seat => void (subs().includes(seat) && (does = run => run.decide({ what: `Rule ${++written}.`, for: [pick([seat, 'payments'])] }))),
        manager: () => asked(sim, async tools => {
          const proposed = [...held(sim).entries()].filter(([, one]) => one.what === 'own' && one.for.length > 0).map(([name]) => name)
          const common = [...held(sim).entries()].filter(([, one]) => one.what !== 'own').map(([name]) => name)

          if (proposed.length > 0) await tools.note(roll(3) === 0 ? { refuse: pick(proposed), why: 'No.' } : { accept: pick(proposed) })
          if (common.length > 0 && roll(3) === 0) await tools.note({ drop: pick(common) })
          if (roll(2) === 0) await tools.decide({ what: `Rule ${++written}.`, for: [pick(['all', 'orders', 'billing', 'inventory'])], ...(roll(2) === 0 ? {} : { said: 'so it is then' }) }, ['so it is then'])
        }),
        boss: async seat => {
          const mine = own(seat)[0]

          if (mine !== undefined) await dropped(sim, { seat }, mine.n)
        },
        clear: async seat => {
          await sim.office.clear(seat)
          knows.get(seat)?.clear()
        },
        lost: seat => {
          sim.forget(seat)
          knows.get(seat)?.clear()
        },
        compact: seat => void (does = async run => {
          const back = await run.compactsWell()

          knows.get(seat)?.clear()
          read(seat, back ?? '')
        }),
        bare: seat => void (does = async run => {
          run.compacts()
          knows.get(seat)?.clear()
        }),
        fails: () => void (fails = true),
        restart: () => sim.restart(undefined, roll(2) === 0 ? 'died' : undefined),
        nothing: () => undefined,
      }
      const positions: typeof steps = {
        move: () => sim.office.move([pick(workers())], pick(['manager', ...subs()])),
        along: () => sim.office.move([pick(workers())], pick(['manager', ...subs()])),
        made: async () => {
          const name = pick(['billing', 'sales'])

          if (!subs().includes(name)) expect(await sim.office.submanager(name, [pick(workers())])).toStartWith(`${name} leads `)
        },
        gone: async () => {
          const name = pick(subs())
          const going = name === undefined ? undefined : await sim.office.fire(name, pick(['manager', ...subs().filter(one => one !== name)]))

          if (name === undefined || going === undefined || 'said' in going) return

          await going.go()
          knows.get(name)?.clear()
        },
        // Work of a module, whoever leads it by now: its members are given its notes as long as they work for it.
        order: seat => asked(sim, async () => {
          const work = sim.crew().works.find(one => one.closedAt === null)?.id ?? (await sim.office.work({ action: 'open', title: 'More' }), sim.crew().works.at(-1)?.id ?? '')

          await sim.office.send({ kind: 'order', to: seat, work, text: 'Do it.' }, true)
        }),
        part: seat => void (does = async run => {
          for (const item of sim.host().ledger.open) if (item.to === seat && item.kind === 'order' && item.work !== undefined) for (const to of membersOf(sim.crew(), seat)) await run.send({ kind: 'order', to, work: item.work, text: 'Your part.' })
        }),
        report: seat => void (does = async run => {
          for (const item of sim.host().ledger.open) if (item.to === seat && item.kind === 'order' && item.work !== undefined) await run.send({ kind: 'report', status: 'done', work: item.work, text: 'Done.' })
        }),
      }
      const all = moves ? { ...steps, ...Object.fromEntries(Object.entries(positions).map(([name, go]) => [name === 'gone' ? 'let go' : name, go])) } : steps

      for (let step = 0; step < 50; step++) {
        const seat = pick(seats())
        const name = pick(Object.keys(all))

        trail.push(`${name} ${seat}`)
        await all[name]?.(seat)
        await sim.settle()
        // It was let go in this step.
        if (!seats().includes(seat)) continue
        await woken(sim, seat)
        await sim.pass(60_000)
        // The mail after it: what the step changed has reached the conversation by then.
        does = undefined
        fails = false
        await woken(sim, seat)

        const now = held(sim)
        const mine = knows.get(seat) ?? new Set<string>()
        const due = [...now].filter(([, one]) => one.what !== 'own' && given(one, seat)).map(([one]) => one).sort()
        const has = [...mine].filter(one => /^(?:shared|decision) /.test(one)).sort()
        // Its own notes, but for those it has as a shared one.
        const missing = [...now].filter(([one, note]) => note.what === 'own' && note.seat === seat && !mine.has(one) && !due.some(common => now.get(common)?.of === one)).map(([one]) => one)
        const old = [...mine].filter(one => one.startsWith(`${seat} `) && !now.has(one))

        // What a submanager decided itself is no news to it.
        const unknown = due.filter(one => !has.includes(one) && now.get(one)?.by !== seat)
        const wrong = has.filter(one => !due.includes(one))

        expect([seed, trail.slice(-12), unknown, wrong, missing, old]).toEqual([seed, trail.slice(-12), [], [], [], []])
      }
    }
  }

  test('each conversation knows what holds for it after each mail, and nothing that does not', SLOW, async () => {
    for (const seed of [3, 18]) await walk(seed, false)
  })

  test('the same while members move, submanagers come and go, and work goes on', SLOW, async () => {
    for (const seed of [1, 57]) await walk(seed, true)
  })
})

describe('an older Crew runs the office for a while', () => {
  test('its books forget what each conversation has read: everybody is given all of it once more, and no note is lost', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    put(sim, 'own', 'orders', 1, LINES)
    await woken(sim, 'orders')
    await asked(sim)
    await sim.office.stop()

    const host = await booksOf(sim)

    for (const stats of Object.values(host.seats)) {
      delete stats.notesSeen
      delete stats.notesBefore
    }

    await saveHost(sim.sys, OFFICE, host)
    await sim.restart()
    expect(await woken(sim, 'orders')).toBe(`${HEAD}\n  1 ${LINES}`)
    expect(notesIn(sim, 'own', 'orders')).toEqual([LINES])
  })

  test('an office that takes over from one that was killed gives a run that was cut off all of it again', async () => {
    const sim = await simOf({ members: ['orders'] })
    const gate = latch()

    put(sim, 'own', 'orders', 1, LINES)
    await woken(sim, 'orders')
    sim.script('orders', async run => {
      if (run.nth === 2) await Promise.race([gate.opened, run.stopped])
    })
    await wake(sim, 'orders')
    await sim.rest()
    await sim.restart(undefined, 'died')
    await sim.pass(120_000)
    expect(headOf(frames(sim, 'orders').at(-1) ?? '')).toContain(`${HEAD}\n  1 ${LINES}`)
    gate.open()
  })
})

// `KEEP`, the line that asks for reasons under an order, belongs to the frames; it is what makes members write notes.
test('an order says when to keep a note', async () => {
  const sim = await simOf({ members: ['orders'] })

  sim.script('orders', async run => {
    await run.note({ says: LINES })
    await run.send({ kind: 'report', status: 'done', text: 'Built.' })
  })
  await asked(sim, async tools => {
    await tools.work({ action: 'open', title: 'Discount codes' })
    expect(await tools.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build it.' })).toStartWith('sent')
  })
  await sim.pass(60_000)
  expect(frames(sim, 'orders')[0]).toContain(KEEP)
  expect(sim.sys.files.get(`${PATHS.dir}/orders/1.md`)).toMatch(/\nfrom {6}orders · W-1 · 2026-11-10 12:\d\dZ · [0-9a-f]{7} · mail\n/)
})
