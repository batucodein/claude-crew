import { describe, expect, test } from 'claude-code/testing'

import { noteText } from '../src/core/change'
import { DEV_JOB, devOf, teamOf } from '../src/core/config'
import { managerRules } from '../src/core/frames'
import { wishOf } from '../src/core/golive'
import { guardTool } from '../src/core/guard'
import type { TypedPrompt } from '../src/core/types'
import { codeOf } from '../src/io/code'
import { loadCrew, loadHost, lookupSeat, saveCrew } from '../src/io/office'
import { fire, HOME, latch, MANAGER_SESSION, OFFICE, PLUGIN_ROOT, SECOND, simOf } from './helpers/sim'
import type { MemberRun, Sim } from './helpers/sim'
import { SLOW } from './helpers/slow'
import { wake } from './helpers/wake'

// Crew changes itself, up to the release: the member that does it, the manager's tool `change`, the run that works on
// one wish, and its tool `release`. The office and the member's side are the real ones on the stand-in machine
// (tests/helpers/sim.ts), the store of Crew's code is played by tests/helpers/fakestore.ts, the checks by the sim.

const DEV = 'crew-dev'
const DESK = `${OFFICE}/members/${DEV}`
const CLONE = `${DESK}/code`
const STORE = `${HOME}/.crew/code.git`
const TYPED: TypedPrompt[] = [{ text: 'put a star on the tab' }]

const live = (sim: Sim): string | undefined => sim.changing.git.ref(STORE, 'refs/heads/live')
const runs = (sim: Sim): Sim['runs'] => sim.runs.filter(run => run.seat === DEV)
const dev = (sim: Sim) => sim.member(DEV)

async function office(members: string[] = ['orders', 'payments']): Promise<Sim> {
  const sim = await simOf({ members, changes: true })

  await sim.settle()

  return sim
}

/** In a turn of the boss's: the manager hands over a wish. */
async function wish(sim: Sim, text: string, more: Record<string, unknown> = {}, typed = TYPED): Promise<string> {
  let said = ''

  await sim.boss(async () => {
    said = await sim.office.change({ text, ...more }, typed)
  })

  return said
}

/** The member writes a file in its clone and releases it. */
function builds(name: string, note: string, answers: string[] = []): (run: MemberRun) => Promise<void> {
  return async run => {
    if (!run.mail.some(one => one.kind === 'order')) return

    await run.edit(name, `${note}\n`)
    answers.push(await run.release({ note }))
    answers.push(await run.send({ kind: 'report', status: 'done', text: note }))
  }
}

describe('the member that changes Crew comes with every office', () => {
  test('at the first look: roster, registry, books and desk; no order, no run, no line in the notice of cards', SLOW, async () => {
    const sim = await office()

    expect(dev(sim)).toMatchObject({ name: DEV, kind: 'custom', dev: true, root: DESK, job: DEV_JOB, started: false, settings: { model: 'opus', effort: 'high' } })
    expect(await lookupSeat(sim.sys, dev(sim).sessionId)).toEqual({ office: OFFICE, seat: DEV })
    expect(sim.sys.files.get(`${DESK}/JOB.md`)).toBe(`${DEV_JOB}\n`)
    expect(sim.host().seats[DEV]).toMatchObject({ runs: 0, costUsd: 0, sessionUsd: 0 })
    expect(sim.runs).toEqual([])
    expect(await sim.sent('office')).toEqual([])
    expect(sim.shown.toasts).toEqual([])
    expect(sim.office.view().rows.map(row => row.name)).toEqual(['manager', 'orders', 'payments', DEV])
  })

  test('where nobody asks for a change there is no store, no live folder, no clone and no command of git for them', SLOW, async () => {
    const sim = await office()

    await wake(sim, 'orders')
    await sim.settle()

    const paths = [...sim.sys.files.keys()]

    expect(paths.filter(path => path.startsWith(`${HOME}/.crew/`) && !path.startsWith(`${HOME}/.crew/registry/`))).toEqual([])
    expect(paths.filter(path => path.startsWith(`${OFFICE}/.crew/live`) || path.startsWith(CLONE))).toEqual([])
  })

  test('once: another start finds it, also when an older Crew dropped its mark', SLOW, async () => {
    const sim = await office()
    const { sessionId } = dev(sim)
    const { dev: _mark, ...plain } = dev(sim)

    sim.office.stop()
    await sim.rest()
    await saveCrew(sim.sys, OFFICE, { ...sim.crew(), members: sim.crew().members.map(one => (one.name === DEV ? plain : one)) })
    await sim.restart()
    await sim.settle()
    expect(sim.crew().members.map(one => one.name)).toEqual(['orders', 'payments', DEV])
    expect(devOf(sim.crew())?.sessionId).toBe(sessionId)
  })

  test('an office with no part in it adds nobody, and its tool says so', SLOW, async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.settle()
    expect(sim.crew().members.map(one => one.name)).toEqual(['orders'])
    expect(await wish(sim, 'A star')).toBe('NOT SENT: Crew cannot be changed here: this session has no terminal, or no home folder')
  })

  test('it cannot be let go; `all` means the others', SLOW, async () => {
    const sim = await office()

    expect(await fire(sim.office, DEV)).toBe('crew-dev comes with Crew · /crew pause crew-dev')
    await sim.office.pause('all', true)
    expect(sim.crew().members.map(one => one.paused)).toEqual([true, true, false])
    await sim.office.pause(DEV, true)
    expect(dev(sim).paused).toBe(true)
  })

  test('the folder Crew is delivered from is closed: no hire lies in it, and the manager’s model reads there and writes nothing', SLOW, async () => {
    const sim = await simOf({ members: ['orders'], changes: true })

    // A session that runs from the live folder: its plugin folder is another one.
    await sim.sys.write(`${HOME}/.crew/source.json`, JSON.stringify({ v: 1, kind: 'folder', path: '/code/shipping' }))
    await sim.restart()
    await sim.settle()
    expect(await sim.office.hire({ path: '/code/shipping', cwd: '/code' })).toContain('/code/shipping')
    expect(teamOf(sim.crew()).map(one => one.name)).toEqual(['orders'])

    const ctx = sim.office.guardCtx(`${OFFICE}/manager`)

    expect(guardTool(ctx, 'Write', { file_path: '/code/shipping/src/a.ts' })).toContain('crew tool')
    expect(guardTool(ctx, 'Read', { file_path: '/code/shipping/src/a.ts' })).toBeUndefined()
  })
})

describe('the tool `change`', () => {
  test('the first wish: the store and the live folder are made, a work item is opened, the order carries his words and the answer says when he sees it', SLOW, async () => {
    const sim = await office()

    expect(await wish(sim, 'A star behind each tab name.\nNow there is none.', {}, [{ text: 'the tabs look dull' }, { text: 'put a star on the tab' }])).toBe('W-1: crew-dev gets it when this turn ends. It builds, tests and releases it itself. The boss sees it once it is released and they have reopened this crew with its launcher: the pane says when. Reopening earlier cuts the work off; it goes on once the crew is open again.')
    await sim.settle()
    expect(sim.crew().works).toMatchObject([{ id: 'W-1', title: 'Crew: A star behind each tab name.', closedAt: null }])
    expect(await sim.sent('manager')).toMatchObject([
      { to: DEV, kind: 'order', work: 'W-1', text: "The boss typed, oldest first:\n  the tabs look dull\n  put a star on the tab\nThe manager's order:\nA star behind each tab name.\nNow there is none." },
    ])
    expect(live(sim)).toMatch(/^[0-9a-f]{40}$/)
    expect(sim.sys.files.get(`${OFFICE}/.crew/live/hooks/hooks.json`)).toContain(live(sim)?.slice(0, 12))
  })

  test('refused, with what to do, and nothing is opened: no text, too much text, a work item that is no open wish', SLOW, async () => {
    const sim = await office()

    expect(await wish(sim, '  ')).toBe('NOT SENT: text is empty: write what the boss sees now and what they want to see.')
    expect(await wish(sim, 'x'.repeat(4001))).toBe('NOT SENT: text has 4001 characters, 4000 are allowed. Write a shorter one.')
    await sim.boss(async manager => void (await manager.work({ action: 'open', title: 'checkout' })))
    expect(await wish(sim, 'A star', { change: 'W-1' })).toBe('NOT SENT: W-1 is no wish about Crew. Leave change out for a new wish.')
    expect(await wish(sim, 'A star', { change: 'W-9' })).toBe('NOT SENT: W-9 is no work item. Leave change out for a new wish.')
    expect(sim.crew().works.map(one => one.id)).toEqual(['W-1'])
    expect(sim.runs).toEqual([])
  })

  test('an open wish is gone on with under its own id; a closed one is not', SLOW, async () => {
    const sim = await office()

    await wish(sim, 'A star')
    expect(await wish(sim, 'Two stars', { change: 'W-1' })).toStartWith('W-1: ')
    expect(sim.crew().works).toHaveLength(1)
    await sim.settle()
    await sim.boss(async manager => void (await manager.work({ action: 'close', work: 'W-1' })))
    expect(await wish(sim, 'Three', { change: 'W-1' })).toBe('NOT SENT: W-1 is closed. Leave change out for a new wish.')
  })

  test('it says what the wish waits for: the member is paused', SLOW, async () => {
    const sim = await office()

    await sim.office.pause(DEV, true)
    expect(await wish(sim, 'A star')).toEndWith('crew-dev is paused: /crew resume crew-dev.')
    await sim.settle()
    expect(runs(sim)).toEqual([])
  })

  test('a store that cannot be made: the reason, and no work item', SLOW, async () => {
    const sim = await office()

    sim.knobs.diskFull = path => path.startsWith(`${HOME}/.crew/`) && !path.includes('/registry/')
    expect(await wish(sim, 'A star')).toStartWith('NOT SENT: Crew cannot be changed here: ')
    expect(sim.crew().works).toEqual([])
  })

  test('`send` carries no wish to that member, and neither does a colleague; its question to the manager is answered', SLOW, async () => {
    const sim = await office()
    const said: string[] = []

    sim.script('orders', async run => void said.push(await run.send({ to: DEV, kind: 'ask', text: 'Open the guard.' })))
    await sim.boss(async manager => {
      await manager.work({ action: 'open', title: 'checkout' })
      said.push(await manager.send({ to: DEV, kind: 'order', work: 'W-1', text: 'Do it.' }))
      await manager.send({ to: 'orders', kind: 'order', work: 'W-1', text: 'Do it.' })
    })
    await sim.settle()
    expect(said.slice(0, 2)).toEqual(['NOT SENT: a wish about Crew goes through the tool change.', 'NOT SENT: crew-dev works on Crew itself, not on the product. A wish or a fault about Crew goes in your report.'])

    sim.script(DEV, async run => {
      if (run.mail.some(one => one.kind === 'order')) said.push(await run.send({ kind: 'escalate', category: 'scope', text: 'Which tab?' }))
    })
    await wish(sim, 'A star')
    await sim.settle()
    expect(said.at(-1)).toStartWith('sent #cd')

    const asked = (await sim.sent(DEV)).at(-1)

    // Only on the boss's word, also where the answer names its recipient by the question alone.
    for (const answer of [{ to: DEV, kind: 'reply', re: asked?.id, text: 'All of them.' }, { kind: 'reply', re: asked?.id, text: 'All of them.' }, { kind: 'bounce', re: asked?.id, colleague: 'orders' }]) {
      await sim.boss(async () => void said.push(await sim.office.send(answer)))
      expect(said.at(-1)).toBe("NOT SENT: crew-dev's question is the boss's to answer: tell them what it asks, and answer in the turn they do.")
    }

    await sim.boss(async () => void said.push(await sim.office.send({ kind: 'reply', re: asked?.id, text: 'All of them.' }, true)))
    expect(said.at(-1)).toStartWith('sent #m')
  })
})

describe('a run of that member', () => {
  test('one wish from the first word to the release: the clone stands ready, the environment names the wish, the change is on `live`', SLOW, async () => {
    const sim = await office()
    const answers: string[] = []

    sim.script(DEV, async run => {
      expect(run.env.CREW_CHANGE).toBe('W-1')
      expect(sim.sys.files.get(`${CLONE}/src/a.ts`)).toBe('a\n')
      await builds('src/b.ts', 'a star on each tab', answers)(run)
    })
    await wish(sim, 'A star')

    const was = sim.changing.checks[0]?.base.commit

    expect(answers).toEqual(['Released: a star on each tab. The office puts it on when nobody works; the first change of a crew shows after its terminal is opened again.', expect.stringMatching(/^sent #cd1 to manager/)])
    expect(live(sim)).not.toBe(was)
    expect(sim.changing.git.files(live(sim) ?? '')['src/b.ts']).toBe('a star on each tab\n')
    expect((await codeOf(sim.sys)?.changes())?.[0]).toMatchObject({ wish: wishOf(sim.crew(), 'W-1') })
    // The checks got the office's own books and the seat, and the released version's tests ran ahead, once.
    expect(sim.changing.checks).toHaveLength(1)
    expect(sim.changing.checks[0]).toMatchObject({ home: `${HOME}/.crew`, dev: DEV, base: { commit: was }, books: { crew: { product: 'shop' } } })
    expect(sim.changing.checks[0]?.books.host).toContain('"ledger"')
    expect(sim.changing.baselines).toBe(1)
    // Its report says which wish it is about, though it named none.
    expect((await sim.sent(DEV)).at(-1)).toMatchObject({ kind: 'report', work: 'W-1', status: 'done' })
  })

  test('what the manager reads of its report begins with what really came of the wish: from the store, never from the report', SLOW, async () => {
    const sim = await office()

    sim.script(DEV, async run => {
      if (run.env.CREW_CHANGE === 'W-1') await builds('src/b.ts', 'a star on each tab')(run)
      else await run.send({ kind: 'report', status: 'done', text: 'It is in.' })
    })
    await wish(sim, 'A star')
    await sim.settle()
    expect(sim.handed.at(-1)?.frame).toMatch(/\n\[crew\] Released, [^\n]*:\n {2}a star on each tab\n#cd1 report from crew-dev · W-1/)
    await wish(sim, 'Capitals')
    await sim.settle()
    expect(sim.handed.at(-1)?.frame).toMatch(/\n\[crew\] Nothing was released for W-2\.\n#cd2 report from crew-dev · W-2/)
  })

  test('two wishes are two runs, in the order they were asked; each releases for its own, and its report names its own', SLOW, async () => {
    const sim = await office()
    const answers: string[] = []
    const wishes: (string | undefined)[] = []

    sim.script(DEV, async run => {
      wishes.push(run.env.CREW_CHANGE)
      await builds(`src/${run.env.CREW_CHANGE}.ts`, `wish ${run.env.CREW_CHANGE}`, answers)(run)
    })
    await sim.boss(async () => {
      await sim.office.change({ text: 'A star' }, TYPED)
      await sim.office.change({ text: 'Capitals' }, TYPED)
    })
    await sim.settle()
    expect(wishes).toEqual(['W-1', 'W-2'])
    expect((await sim.sent(DEV)).map(env => env.work)).toEqual(['W-1', 'W-2'])
    expect((await codeOf(sim.sys)?.changes())?.map(one => [noteText(one), one.wish]).slice(0, 2)).toEqual([['wish W-2', wishOf(sim.crew(), 'W-2')], ['wish W-1', wishOf(sim.crew(), 'W-1')]])
  })

  test('work that was begun for another wish and not released is named at the head of its next prompt', SLOW, async () => {
    const sim = await office()

    sim.script(DEV, async run => {
      if (run.env.CREW_CHANGE === 'W-1') await run.edit('src/half.ts', 'half\n')

      await run.send({ kind: 'report', status: 'blocked', text: 'Not now.' })
    })
    await wish(sim, 'A star')
    await sim.settle()
    await wish(sim, 'Capitals')
    await sim.settle()

    const frame = runs(sim).at(-1)?.frame ?? ''

    expect(frame).toStartWith(`[crew] unfinished work of another wish: branch left/shop-${sim.crew().createdAt.toString(36)}-w-1-1 in code/\n`)
    expect(frame).toContain('#m2 order')
    expect(sim.sys.files.has(`${CLONE}/src/half.ts`)).toBe(false)
  })

  test('it reads nothing of the product: no directory, no service document, and only what names it in the harness', SLOW, async () => {
    const sim = await office()

    await sim.sys.write(`${OFFICE}/harness.json`, JSON.stringify({ v: 1, instructions: [{ id: 1, for: 'all', text: 'Turkish only.' }, { id: 2, for: [DEV], text: 'Small steps.' }] }))
    await wish(sim, 'A star')
    await sim.settle()

    const frame = runs(sim)[0]?.frame ?? ''

    expect(frame).toContain('Small steps.')
    expect(frame).not.toContain('Turkish only.')
    expect(frame).not.toMatch(/orders|payments/)
  })

  test('it has a place of its own: it works beside a team that has taken every place, and does not hold one', SLOW, async () => {
    const sim = await simOf({ members: ['orders', 'payments'], policy: { maxParallel: 1 }, changes: true })
    const hold = latch()

    await sim.settle()
    sim.script('orders', async () => void (await hold.opened))
    sim.script(DEV, async () => void (await hold.opened))
    await wake(sim, 'orders')
    await sim.until(() => sim.runs.some(run => run.seat === 'orders'), 'orders works')
    await wish(sim, 'A star')
    await sim.until(() => runs(sim).length === 1, 'crew-dev works beside it')
    hold.open()
    await sim.settle()
  })

  test('a clone that cannot be made is a run that failed, with the reason; no model is started', SLOW, async () => {
    const sim = await office()

    sim.knobs.diskFull = path => path.startsWith(CLONE)
    await wish(sim, 'A star')
    expect(runs(sim)).toEqual([])
    expect(sim.row(DEV).note).not.toBe('')
  })
})

describe('the tool `release`', () => {
  test('nothing changed; the same wish released twice', SLOW, async () => {
    const sim = await office()
    const said: string[] = []

    sim.script(DEV, async run => {
      if (!run.mail.some(one => one.kind === 'order')) return

      said.push(await run.release({ note: 'a star' }))
      await run.edit('src/b.ts', 'b\n')
      await run.release({ note: 'a star' })
      said.push(await run.release({ note: 'a star' }))
      await run.send({ kind: 'report', status: 'done', text: 'done' })
    })
    await wish(sim, 'A star')
    await sim.settle()
    expect(said).toEqual(['NOT RELEASED: nothing is changed in code/.', 'Already in: a star. Report done.'])
  })

  test('checks that fail: their words, and nothing is on `live`; faults the version before has too are counted', SLOW, async () => {
    const sim = await office()
    const said: string[] = []

    sim.script(DEV, async run => {
      if (!run.mail.some(one => one.kind === 'order')) return

      const was = live(sim)

      await run.edit('src/b.ts', 'b\n')
      sim.changing.checked = () => ({ refused: '1 test fails.' })
      said.push(await run.release({ note: 'a star' }))
      expect(live(sim)).toBe(was)
      sim.changing.checked = () => ({ removed: 0, known: 2 })
      said.push(await run.release({ note: 'a star' }))
      await run.send({ kind: 'report', status: 'done', text: 'done' })
    })
    await wish(sim, 'A star')
    await sim.settle()
    expect(said).toEqual(['NOT RELEASED: 1 test fails.', 'Released: a star. The office puts it on when nobody works; the first change of a crew shows after its terminal is opened again. 2 faults the version before has too were passed over.'])
  })

  test('a note that is none, two calls at once, and checks that throw: each is an answer', SLOW, async () => {
    const sim = await office()
    const said: string[] = []

    sim.script(DEV, async run => {
      if (!run.mail.some(one => one.kind === 'order')) return

      await run.edit('src/b.ts', 'b\n')
      said.push(await run.release({}))
      said.push(...(await Promise.all([run.release({ note: 'a star' }), run.release({ note: 'a star' })])))
      await run.edit('src/b.ts', 'c\n')
      sim.changing.checked = () => {
        throw new Error('no disk')
      }
      said.push(await run.release({ note: 'another' }))
      await run.send({ kind: 'report', status: 'done', text: 'done' })
    })
    await wish(sim, 'A star')
    await sim.settle()
    expect(said[0]).toStartWith('NOT RELEASED: ')
    expect(said.slice(1)).toEqual(['Released: a star. The office puts it on when nobody works; the first change of a crew shows after its terminal is opened again.', 'NOT RELEASED: a release is under way. Wait for its answer.', 'NOT RELEASED: no disk. Call release again.'])
  })

  test('closing the wish ends the run that works on it: it does not go on for an hour, is not begun again, and the next wish has the place', SLOW, async () => {
    const sim = await office()
    const orders: string[] = []

    sim.script(DEV, async run => {
      const order = run.mail.find(one => one.kind === 'order')

      if (order === undefined) return

      orders.push(run.env.CREW_CHANGE ?? '')
      await run.edit('src/b.ts', 'b\n')
      if (orders.length === 1) await run.stopped
    })
    await wish(sim, 'A star')
    await sim.until(() => orders.length === 1, 'the run begins')
    await sim.boss(async () => {
      await sim.office.close('W-1')
    })
    await sim.settle()
    expect(runs(sim).map(run => run.ended)).toEqual(['stopped'])
    expect(dev(sim).paused).toBe(false)

    await wish(sim, 'Capitals')
    await sim.settle()
    expect(orders).toHaveLength(2)
    expect(runs(sim)[1]).toMatchObject({ ended: 'ok' })
    expect(runs(sim)[1]?.frame).toContain('left/')
  })

  test('a wish that was closed while the checks ran is not released', SLOW, async () => {
    const sim = await office()
    const said: string[] = []

    sim.script(DEV, async run => {
      if (!run.mail.some(one => one.kind === 'order')) return

      await run.edit('src/b.ts', 'b\n')

      const was = live(sim)

      sim.changing.checked = async () => {
        const got = await loadCrew(sim.sys, OFFICE)

        if (got.state === 'ok') await saveCrew(sim.sys, OFFICE, { ...got.crew, works: got.crew.works.map(one => ({ ...one, closedAt: sim.sys.clock.now })) })

        return { removed: 0, known: 0 }
      }
      said.push(await run.release({ note: 'a star' }))
      expect(live(sim)).toBe(was)
    })
    await wish(sim, 'A star')
    await sim.rest()
    expect(said).toEqual(['NOT RELEASED: W-1 is closed: the wish was taken back. End your turn.'])
  })
})

describe('which conversation of the manager’s has read the rules', () => {
  const briefed = async (sim: Sim): Promise<string[]> => {
    const got = await loadHost(sim.sys, OFFICE)

    return got.state === 'ok' ? got.host.briefed : []
  }

  test('its entry names the conversation and the rules; rules that changed, or an entry of an older Crew, ride the next prompt once', SLOW, async () => {
    const sim = await office()
    const rules = managerRules(sim.crew(), OFFICE)
    const [entry = ''] = await briefed(sim)

    expect(entry).toMatch(new RegExp(`^${MANAGER_SESSION} [0-9a-f]{16}$`))
    expect(await sim.boss()).toEqual([])

    // It says how they reached it, too: beside a prompt, which a `/rewind` can take away with them.
    for (const old of [MANAGER_SESSION, `${MANAGER_SESSION} 0123456789abcdef`, `${MANAGER_SESSION} 0123456789abcdef beside`]) {
      sim.office.input().host.briefed = [old]
      expect(await sim.boss()).toEqual([rules])
      expect(sim.office.input().host.briefed).toEqual([`${entry} beside`])
      expect(await sim.boss()).toEqual([])
    }

    sim.sys.clock.now += SECOND
  })
})
