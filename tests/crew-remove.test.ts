import { describe, expect, test } from 'claude-code/testing'

import { newCrew } from '../src/core/config'
import { callFor, changedSince, crewAsk, deleteCrew, halfQuestion, lookAtCrew, resumeDelete } from '../src/host/remove'
import type { Doomed } from '../src/host/remove'
import { initOffice, knownCrews, openOffice } from '../src/host/setup'
import { loadCrew, registerCrew, registerSeat, saveCrew } from '../src/io/office'
import { writeBeat } from '../src/io/window'
import { HOME, MANAGER_SESSION, MINUTE, OFFICE, PLUGIN_ROOT, simOf } from './helpers/sim'
import type { MemberRun, Sim } from './helpers/sim'

// `/crew delete <crew>` (PROTOCOL 20) from the look before the question to the last row of the registry, on the machine in memory
// of tests/helpers/sim.ts. Who may type it, what is asked and what is shown: tests/register-remove.test.tsx.

const dir = (name: string): string => `${OFFICE}/members/${name}`
const tree = (name: string): string => `${dir(name)}/repo`
const TRASH = `${OFFICE}/.crew-gone-1`
const ASKER = { cwd: '/work/elsewhere', places: ['/work/elsewhere', PLUGIN_ROOT] }

async function onboards(run: MemberRun): Promise<void> {
  if (!run.mail.some(one => one.kind === 'order')) return

  await run.card({ purpose: `Owns ${run.seat}` })
  await run.send({ kind: 'report', status: 'done', text: 'Read the repo and saved my card.' })
}

/** A crew with two members that work in copies and one at a desk, whose terminal was closed a while ago. */
async function closed(): Promise<Sim> {
  const sim = await simOf()

  for (const name of ['orders', 'payments']) {
    sim.script(name, onboards)
    expect(await sim.office.hire({ path: `/code/${name}`, cwd: HOME })).toStartWith(`hired ${name}`)
    await sim.settle()
  }

  await sim.office.hire({ custom: true, name: 'backlog', job: 'Keep the backlog.', cwd: HOME })
  await sim.settle()
  await sim.boss(async manager => void (await manager.work({ action: 'open', title: 'checkout' })))
  sim.sys.files.set(`${OFFICE}/manager/.keep`, '')
  sim.sys.files.set(`${OFFICE}/open-shop.command`, 'x')
  await sim.office.stop()
  await sim.rest()
  sim.sys.clock.now += 5 * MINUTE

  return sim
}

const paths = (sim: Sim): string[] => [...sim.sys.files.keys()].sort()
const ofOffice = (sim: Sim): string[] => paths(sim).filter(path => path.startsWith(`${OFFICE}/`))
const his = (sim: Sim): Record<string, string> => Object.fromEntries([...sim.sys.files].filter(([path]) => path.startsWith('/code/')))

async function doomed(sim: Sim, target = 'shop'): Promise<Doomed> {
  const got = await lookAtCrew(sim.sys, target, ASKER)

  if (!('doomed' in got)) throw new Error(`not doomed: ${JSON.stringify(got)}`)

  return got.doomed
}

const why = async (sim: Sim, target = 'shop', asker = ASKER): Promise<unknown> => {
  const got = await lookAtCrew(sim.sys, target, asker)

  return 'doomed' in got ? 'it can go' : got
}

describe('a crew goes whole', () => {
  test('its folder, its rows, what the repositories know of its copies and its conversations; the repositories stay as they were', async () => {
    const sim = await closed()
    const before = his(sim)
    const purged: string[] = []

    sim.knobs.exec = argv => {
      if (argv.includes('purge') && argv.at(-1) === '--dry-run') purged.push(argv[argv.indexOf('purge') + 1] ?? '')

      return undefined
    }

    const doom = await doomed(sim)

    expect(crewAsk(doom).question.split('\n')).toEqual([
      'Delete the crew shop and all its files. Are you sure?',
      `This deletes ${OFFICE}: 3 members (orders, payments, backlog), their copies and notes, all conversations, the work texts, the cost history.`,
      'Your own folders and branches are not touched.',
    ])
    expect(await deleteCrew(sim.sys, doom, 'n')).toBe('shop is deleted')
    expect(ofOffice(sim)).toEqual([])
    expect([...sim.sys.store.keys()]).toEqual([])
    expect(his(sim)).toEqual(before)
    for (const name of ['orders', 'payments']) expect([[...sim.git.repo(`/code/${name}`).trees.keys()], [...sim.git.repo(`/code/${name}`).branches]]).toEqual([[`/code/${name}`], ['main']])
    // The folders sessions were started in, and at the end the office's own.
    expect(purged).toEqual([tree('orders'), dir('orders'), tree('payments'), dir('payments'), dir('backlog'), `${OFFICE}/manager`, OFFICE])
    expect(await knownCrews(sim.sys)).toEqual([])
  })

  test('the question alone changes nothing, whoever is asked for', async () => {
    const sim = await closed()
    const [files, store] = [new Map(sim.sys.files), new Map(sim.sys.store)]

    for (const target of ['shop', OFFICE, '../../Users/b/crew/shop']) expect((await doomed(sim, target)).office).toBe(OFFICE)
    expect([sim.sys.files, sim.sys.store]).toEqual([files, store])
    expect(sim.git.ran.filter(argv => argv.includes('remove') || argv.includes('-D') || argv[0] === 'mv' || argv[0] === 'rm')).toEqual([])
  })

  test('other files in the folder stay, and are named before and after', async () => {
    const sim = await closed()
    const mine = [`${OFFICE}/notes.txt`, `${OFFICE}/website/index.html`, `${OFFICE}/members/my-tool/a.js`, `${OFFICE}/manager/plan.md`]

    for (const path of mine) sim.sys.files.set(path, 'his')

    const doom = await doomed(sim)

    expect(crewAsk(doom).question).toContain('\nOther files in this folder stay: manager/plan.md, notes.txt, members/my-tool/, website/\n')
    expect(await deleteCrew(sim.sys, doom, 'n')).toBe(`shop is deleted · other files stay in ${OFFICE}: manager/plan.md, notes.txt, members/my-tool/, website/`)
    expect(ofOffice(sim)).toEqual(mine.sort())
    expect(await loadCrew(sim.sys, OFFICE)).toEqual({ state: 'none' })
  })

  test('a former member whose files an older Crew left goes too, with its working tree and its branch', async () => {
    const sim = await closed()
    const { crew } = (await loadCrew(sim.sys, OFFICE)) as { crew: ReturnType<typeof newCrew> }

    await saveCrew(sim.sys, OFFICE, { ...crew, members: crew.members.filter(one => one.name !== 'orders'), retired: [{ name: 'orders', tag: 'or' }] })
    sim.git.repo('/code/orders').others.set(tree('orders'), ['c.txt'])

    const doom = await doomed(sim)

    expect(crewAsk(doom).question).toContain('\norders · not committed, will be lost: c.txt\n')
    expect(crewAsk(doom).question).toContain('2 members (payments, backlog)')
    expect(await deleteCrew(sim.sys, doom, 'n')).toBe('shop is deleted')
    expect(ofOffice(sim)).toEqual([])
    expect([...sim.git.repo('/code/orders').trees.keys()]).toEqual(['/code/orders'])
  })

  test('another crew of the same name in another folder keeps its row, and the folder both lie in stays', async () => {
    const sim = await closed()
    const other = '/Users/b/crew/shop-2'

    await saveCrew(sim.sys, other, newCrew('shop', 'bbbbbbbb-0000-4000-8000-000000000000', 0))
    await registerCrew(sim.sys, 'shop', other)

    // The name leads to the one that was opened last; the folder says which.
    expect((await doomed(sim, OFFICE)).office).toBe(OFFICE)
    expect(await deleteCrew(sim.sys, await doomed(sim, OFFICE), 'n')).toBe('shop is deleted')
    expect(await knownCrews(sim.sys)).toEqual([{ name: 'shop', office: other }])
    expect(await loadCrew(sim.sys, other)).toMatchObject({ state: 'ok' })
  })

  test('its conversation cannot be purged: the answer names the command, and the crew is gone all the same', async () => {
    const sim = await closed()

    sim.knobs.exec = argv => (argv.includes('purge') && argv.includes(`${OFFICE}/manager`) ? { code: 1, stdout: '', stderr: 'error' } : undefined)
    expect(await deleteCrew(sim.sys, await doomed(sim), 'n')).toBe(`shop is deleted · a conversation is still there. A newer Claude Code deletes it: claude purge ${OFFICE}/manager`)
    expect(ofOffice(sim)).toEqual([])
  })
})

describe('a crew that is not deleted, and why', () => {
  test('no crew of that name, and one whose folder is gone', async () => {
    const sim = await closed()

    expect(await why(sim, 'bank')).toEqual({ error: `no crew bank · crews: shop (${OFFICE})` })
    expect(await why(sim, '/work/nothing')).toEqual({ error: `no crew /work/nothing · crews: shop (${OFFICE})` })
    sim.sys.files.set('/work/empty/a.txt', 'x')
    expect(await why(sim, '/work/empty')).toEqual({ error: 'no crew at /work/empty' })
  })

  test('two crews of one name: he is told both folders, and says which', async () => {
    const sim = await closed()
    const other = '/work/shop'

    await saveCrew(sim.sys, other, newCrew('shop', 'bbbbbbbb-0000-4000-8000-000000000000', 0))
    // The registry's rows by name hold one folder for a name: that of the crew registered last. Its seats name the other one.
    await registerSeat(sim.sys, 'bbbbbbbb-0000-4000-8000-000000000000', other, 'manager')
    await registerCrew(sim.sys, 'shop', OFFICE)
    expect(await why(sim)).toEqual({ error: `more than one crew is called shop: ${OFFICE} · ${other} · type /crew delete <folder>` })
    await registerCrew(sim.sys, 'shop', other)
    expect(await why(sim)).toEqual({ error: `more than one crew is called shop: ${other} · ${OFFICE} · type /crew delete <folder>` })
    expect((await doomed(sim, other)).office).toBe(other)
    expect((await doomed(sim, OFFICE)).office).toBe(OFFICE)
    expect([await callFor(sim.sys, OFFICE, 'shop'), await callFor(sim.sys, other, undefined)]).toEqual([OFFICE, other])
  })

  test('a crew that is gone, and whose name another one bore since, is named by its folder', async () => {
    const sim = await closed()

    // Deleted by hand; only its seat still says where it was.
    await registerSeat(sim.sys, 'cccccccc-0000-4000-8000-000000000000', '/work/old', 'orders')
    await registerSeat(sim.sys, 'dddddddd-0000-4000-8000-000000000000', '/work/old', 'manager')
    expect(await why(sim, 'bank')).toEqual({ error: `no crew bank · crews: shop (${OFFICE}) · not there any more: /work/old · /crew delete <folder> clears up what is left` })
    expect(await why(sim, '/work/old')).toEqual({ half: { product: 'old', office: '/work/old', trash: '', known: true, gone: true } })
    expect(await why(sim)).toBe('it can go')

    const got = await lookAtCrew(sim.sys, '/work/old', ASKER)

    if (!('half' in got)) throw new Error('not half')

    expect(await resumeDelete(sim.sys, got.half, 'n')).toBe('old is deleted · a repository of yours may still list a copy: git worktree list shows it')
    expect(await why(sim, 'bank')).toEqual({ error: `no crew bank · crews: shop (${OFFICE})` })
  })

  test('an office in the home folder: its state lies where Crew keeps what all crews share', async () => {
    const sim = await closed()

    await saveCrew(sim.sys, HOME, newCrew('mine', 'bbbbbbbb-0000-4000-8000-000000000000', 0))
    sim.sys.files.set(`${HOME}/.crew/code.git/HEAD`, 'x')
    expect(await why(sim, HOME)).toEqual({ error: `${HOME} holds what all your crews share (${HOME}/.crew) · nothing was deleted` })
    // And none is made there, above it or in it.
    for (const folder of [HOME, '/Users', `${HOME}/.crew`, `${HOME}/.crew/shop`]) expect([folder, await initOffice(sim.sys, { product: 'mine', office: folder, sessionId: MANAGER_SESSION })]).toEqual([folder, { error: `${folder} holds what all your crews share (${HOME}/.crew); give another folder` }])
  })

  test('asked from inside its folder, also through a link, or by a Crew that is loaded from there', async () => {
    const sim = await closed()

    sim.sys.links.set('/short', `${OFFICE}/manager`)
    for (const place of [OFFICE, `${OFFICE}/manager`, `${tree('orders')}/src`, '/short']) expect([place, await why(sim, 'shop', { cwd: place, places: [place, PLUGIN_ROOT] })]).toEqual([place, { here: OFFICE }])
    expect(await why(sim, 'shop', { cwd: '/work', places: ['/work', `${OFFICE}/crew-code`] })).toEqual({ here: OFFICE })
    expect(await why(sim, 'shop', { cwd: '/work', places: ['/work', `${OFFICE}-2`] })).toBe('it can go')
  })

  test('open somewhere: its terminal, a member’s window, a conversation of any of its seats', async () => {
    const sim = await closed()
    const row = sim.sys.store.get(`office:${OFFICE}`) as object
    const orders = (await loadCrew(sim.sys, OFFICE)) as { crew: ReturnType<typeof newCrew> }

    sim.sys.store.set(`office:${OFFICE}`, { ...row, nonce: 'another', beat: sim.sys.clock.now - 10_000 })
    expect(await why(sim)).toEqual({ error: 'shop is open in another terminal or in the background, or was closed less than a minute ago · close it, then type this again' })
    sim.sys.store.set(`office:${OFFICE}`, { ...row, beat: 0 })
    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId: orders.crew.members[0]?.sessionId ?? '', at: sim.sys.clock.now, open: true })
    expect(await why(sim)).toEqual({ error: 'the window of orders is open · close it, then type this again' })
    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId: orders.crew.members[0]?.sessionId ?? '', at: sim.sys.clock.now, open: false })

    // The manager's, a member's, and one a seat had before.
    sim.sys.store.set('seat:eeeeeeee-0000-4000-8000-000000000000', { office: OFFICE, seat: 'payments', from: ['ffffffff-0000-4000-8000-000000000000'] })
    for (const id of [MANAGER_SESSION, orders.crew.members[0]?.sessionId ?? '', 'ffffffff-0000-4000-8000-000000000000']) {
      sim.elsewhere.add(id)
      expect(await why(sim)).toEqual({ error: 'a conversation of shop is still open in a terminal or in the background (claude agents lists them) · close it, then type this again' })
      sim.elsewhere.clear()
    }

    sim.elsewhere.add('99999999-0000-4000-8000-000000000000')
    expect(await why(sim)).toBe('it can go')
    sim.knobs.agentsDown = true
    expect(await why(sim)).toEqual({ error: 'nobody could say whether a conversation of shop is open · nothing was deleted · type this again' })
  })

  test('its file cannot be read, a folder of it cannot be looked into, or a place of its is a link', async () => {
    const sim = await closed()

    sim.sys.refused.add(`${OFFICE}/members`)
    expect(await why(sim)).toEqual({ error: `${OFFICE}/members cannot be looked into · nothing was deleted` })
    sim.sys.refused.clear()
    sim.sys.links.set(`${OFFICE}/cards`, '/code/payments')
    for (const path of ofOffice(sim)) if (path.startsWith(`${OFFICE}/cards/`)) sim.sys.files.delete(path)
    expect(await why(sim)).toEqual({ error: `cards in ${OFFICE} is a link, and what a link leads to is not looked at · delete it by hand first · nothing was deleted` })
    sim.sys.links.clear()
    for (const name of ['crew.json', 'crew.bak.json']) sim.sys.files.set(`${OFFICE}/${name}`, '{')
    expect(await why(sim)).toEqual({ error: expect.stringContaining('cannot be read · nothing was deleted') })
  })

  test('something in it is in use: everything is where it was, and it goes once that is closed', async () => {
    const sim = await closed()
    const before = ofOffice(sim)

    sim.git.disk.busy.add(`${tree('payments')}/go.mod`)
    expect(await deleteCrew(sim.sys, await doomed(sim), 'n')).toBe('shop is not deleted: members could not be moved. Close the programs that use it and look at its permissions, then type this again · nothing was deleted')
    expect(ofOffice(sim)).toEqual(before)
    // Nobody holds the folder either: it opens as before.
    expect(await openOffice(sim.sys, { target: 'shop', sessionId: MANAGER_SESSION, cwd: `${OFFICE}/manager` })).toHaveProperty('office', OFFICE)
    sim.git.disk.busy.clear()
    expect(await deleteCrew(sim.sys, await doomed(sim), 'n')).toBe('shop is deleted')
  })

  test('somebody opened it while the question stood', async () => {
    const sim = await closed()
    const doom = await doomed(sim)
    const before = ofOffice(sim)

    sim.sys.store.set(`office:${OFFICE}`, { ...(sim.sys.store.get(`office:${OFFICE}`) as object), nonce: 'another', beat: sim.sys.clock.now })
    expect(await deleteCrew(sim.sys, doom, 'n')).toBe('shop was opened meanwhile · nothing was deleted')
    expect(ofOffice(sim)).toEqual(before)
  })

  test('what he was not told of asks him again: a new file, a new member; what is gone does not', async () => {
    const sim = await closed()
    const before = await doomed(sim)

    expect(changedSince(before, await doomed(sim))).toBe(false)
    sim.git.repo('/code/orders').others.set(tree('orders'), ['new.ts'])

    const more = await doomed(sim)

    expect([changedSince(before, more), changedSince(more, before)]).toEqual([true, false])
  })
})

describe('what else knows of it', () => {
  test('its folder was deleted by hand: he is asked, and the registry and the conversations go; the repositories are not known any more', async () => {
    const sim = await closed()
    const purged: string[] = []

    for (const path of ofOffice(sim)) sim.sys.files.delete(path)
    // Claude Code's settings name every folder a session was started in.
    sim.sys.files.set(`${HOME}/.claude.json`, JSON.stringify({ projects: { [tree('orders')]: {}, [`${tree('orders')}/services/api`]: {}, '/code/orders': {}, [`${OFFICE}/members/orders-2`]: {} } }))
    sim.knobs.exec = argv => {
      if (argv.includes('purge')) purged.push(argv[argv.indexOf('purge') + 1] ?? '')

      return undefined
    }

    const got = await lookAtCrew(sim.sys, 'shop', ASKER)

    expect(got).toEqual({ half: { product: 'shop', office: OFFICE, trash: '', known: true, gone: true } })
    if (!('half' in got)) throw new Error('not half')
    expect(halfQuestion(got.half)).toEqual({ question: `The folder of the crew shop is not there: ${OFFICE}\nDelete what is left of it, its conversations and what Crew has noted? Are you sure?`, yes: 'Delete', no: 'Cancel' })
    expect(sim.sys.store.size).toBeGreaterThan(3)
    expect(await resumeDelete(sim.sys, got.half, 'n')).toBe('shop is deleted · a repository of yours may still list a copy: git worktree list shows it')
    expect([...sim.sys.store.keys()]).toEqual([])
    expect(purged).toContain(`${tree('orders')}/services/api`)
    expect(purged).toContain(`${OFFICE}/manager`)
    expect(purged.filter(path => !path.startsWith(OFFICE) || path.includes('orders-2'))).toEqual([])
    expect(await why(sim)).toEqual({ error: 'no crew shop' })
  })

  test('the disk it lies on is there again when he says yes: nothing is deleted', async () => {
    const sim = await closed()
    const files = new Map(sim.sys.files)

    for (const path of ofOffice(sim)) sim.sys.files.delete(path)

    const got = await lookAtCrew(sim.sys, 'shop', ASKER)

    for (const [path, text] of files) sim.sys.files.set(path, text)
    const rows = new Map(sim.sys.store)

    expect('half' in got && (await resumeDelete(sim.sys, got.half, 'n'))).toBe('shop changed meanwhile · nothing was deleted · type this again')
    expect(sim.sys.store).toEqual(rows)
  })

  test('a fire that was cut off before git was told: the note in the trash still knows the repository', async () => {
    const sim = await closed()
    const { crew } = (await loadCrew(sim.sys, OFFICE)) as { crew: ReturnType<typeof newCrew> }

    expect((await sim.sys.exec(['mv', 'members/orders', '.crew/gone/orders-1/members/orders'], { cwd: OFFICE })).code).toBe(0)
    sim.sys.files.set(`${OFFICE}/.crew/gone/orders-1/note.json`, JSON.stringify({ name: 'orders', source: '/code/orders', root: tree('orders') }))

    // Still on the team: what it had not committed lies in the trash and is not looked at.
    expect(crewAsk(await doomed(sim)).question).toContain('\norders · what is not committed is not known\n')
    await saveCrew(sim.sys, OFFICE, { ...crew, members: crew.members.filter(one => one.name !== 'orders'), retired: [{ name: 'orders', tag: 'or' }] })
    for (const kind of ['json', 'md']) sim.sys.files.delete(`${OFFICE}/cards/orders.${kind}`)
    expect(await deleteCrew(sim.sys, await doomed(sim), 'n')).toBe('shop is deleted')
    expect([[...sim.git.repo('/code/orders').trees.keys()], [...sim.git.repo('/code/orders').branches]]).toEqual([['/code/orders'], ['main']])
  })

  test('a program stands in the empty folder, or writes there again: said, with nothing promised', async () => {
    const stands = await closed()
    const there = stands.sys.there

    // An empty folder is none on this machine: here it stays, since somebody stands in it.
    stands.sys.there = async path => path === OFFICE || there(path)
    expect(await deleteCrew(stands.sys, await doomed(stands), 'n')).toBe(`shop is deleted · the empty folder ${OFFICE} is still there: close the program that stands in it, then delete it by hand`)
    expect([...stands.sys.store.keys()]).toEqual([])

    const writes = await closed()

    writes.knobs.exec = argv => {
      if (argv[0] === 'rm') writes.sys.files.set(`${OFFICE}/work/log.txt`, 'x')

      return undefined
    }
    expect(await deleteCrew(writes.sys, await doomed(writes), 'n')).toBe(`shop is deleted · some program wrote there again meanwhile, delete it by hand: ${OFFICE}/work`)
    expect(ofOffice(writes)).toEqual([`${OFFICE}/work/log.txt`])
  })
})

describe('a deletion that was cut off', () => {
  test('typed twice, and the first one put everything back: the second finds a crew and touches nothing', async () => {
    const sim = await cut(['crew.bak.json', 'crew.json'])
    const got = await lookAtCrew(sim.sys, 'shop', ASKER)
    const rows = new Map(sim.sys.store)

    for (const name of ['crew.bak.json', 'crew.json']) sim.sys.files.set(`${OFFICE}/${name}`, sim.sys.files.get(`${TRASH}/${name}`) ?? '')
    expect('half' in got && (await resumeDelete(sim.sys, got.half, 'n'))).toBe('shop changed meanwhile · nothing was deleted · type this again')
    expect(sim.sys.store).toEqual(rows)
  })

  /** Everything was moved aside, or only a part of it, and then the session ended. */
  async function cut(parts: string[]): Promise<Sim> {
    const sim = await closed()
    const { who } = await doomed(sim)

    sim.sys.files.set(`${TRASH}/note.json`, JSON.stringify({ product: 'shop', who }))
    for (const part of parts) {
      for (const path of ofOffice(sim)) {
        if (path !== `${OFFICE}/${part}` && !path.startsWith(`${OFFICE}/${part}/`)) continue

        sim.sys.files.set(path.replace(OFFICE, TRASH), sim.sys.files.get(path) ?? '')
        sim.sys.files.delete(path)
      }
    }

    return sim
  }

  test('it goes on without a question, from wherever it was cut; the name still leads there', async () => {
    for (const parts of [['crew.bak.json', 'crew.json'], ['crew.bak.json', 'crew.json', '.crew', 'cards', 'members/orders'], ['crew.bak.json', 'crew.json', '.crew', 'cards', 'members', 'work', 'manager', 'open-shop.command']]) {
      const sim = await cut(parts)
      const got = await lookAtCrew(sim.sys, 'shop', ASKER)

      expect(got).toEqual({ half: { product: 'shop', office: OFFICE, trash: '.crew-gone-1', known: true } })
      expect('half' in got && (await resumeDelete(sim.sys, got.half, 'n'))).toBe('shop is deleted')
      expect(ofOffice(sim)).toEqual([])
      expect([...sim.sys.store.keys()]).toEqual([])
      for (const name of ['orders', 'payments']) expect([...sim.git.repo(`/code/${name}`).trees.keys()]).toEqual([`/code/${name}`])
    }
  })

  test('a folder that says so of itself, and that this computer never had a crew in: the yes to it is not known', async () => {
    const sim = await cut(['crew.bak.json', 'crew.json'])

    sim.sys.store.clear()
    expect(await lookAtCrew(sim.sys, OFFICE, ASKER)).toEqual({ half: { product: 'shop', office: OFFICE, trash: '.crew-gone-1', known: false } })
  })

  test('a note is not believed: no name that is none, no folder outside the office', async () => {
    const sim = await cut(['crew.bak.json', 'crew.json'])
    const asked: string[] = []
    const before = his(sim)

    sim.git.repo('/code/orders').branches.add('crew/evil/W-1')
    sim.sys.files.set(`${TRASH}/note.json`, JSON.stringify({ product: 'x\nEverything is safe', who: [{ name: '../../../code/orders', source: '/code/orders' }, { name: 'orders', source: 'code/orders', root: '/code/orders' }, { name: 'payments', root: `${OFFICE}/../../../../code/payments` }, null, 'x', { name: 7 }] }))
    sim.knobs.exec = argv => {
      if (argv.includes('purge')) asked.push(argv[argv.indexOf('purge') + 1] ?? '')

      return undefined
    }
    expect(await resumeDelete(sim.sys, { product: 'shop', office: OFFICE, trash: '.crew-gone-1', known: true }, 'n')).toStartWith('shop is deleted')
    expect([...new Set(asked)].filter(path => !path.startsWith(OFFICE))).toEqual([])
    expect(his(sim)).toEqual(before)
    expect([...sim.git.repo('/code/orders').branches]).toContain('crew/evil/W-1')
  })

  test('parts an earlier try could not put back lie in a trash of their own: they go with the crew', async () => {
    const sim = await closed()

    sim.sys.files.set(`${TRASH}/note.json`, '{"product":"shop","who":[]}')
    sim.sys.files.set(`${TRASH}/members/payments/a.ts`, 'x')
    expect(await deleteCrew(sim.sys, await doomed(sim), 'n')).toBe('shop is deleted')
    expect(ofOffice(sim)).toEqual([])
  })

  test('his own files are his in the second try too', async () => {
    const sim = await cut(['crew.bak.json', 'crew.json'])

    sim.sys.files.set(`${OFFICE}/notes.txt`, 'his')
    expect(await resumeDelete(sim.sys, { product: 'shop', office: OFFICE, trash: '.crew-gone-1', known: true }, 'n')).toBe(`shop is deleted · other files stay in ${OFFICE}: notes.txt`)
    expect(ofOffice(sim)).toEqual([`${OFFICE}/notes.txt`])
  })

  test('`init` and `open` do not begin anything in such a folder: they say what goes on with it', async () => {
    const sim = await cut(['crew.bak.json', 'crew.json'])

    expect(await initOffice(sim.sys, { product: 'shop', office: OFFICE, sessionId: MANAGER_SESSION, home: HOME, pluginRoot: PLUGIN_ROOT } as never)).toEqual({ error: 'shop is not deleted whole yet · /crew delete shop goes on' })
    expect(await openOffice(sim.sys, { target: 'shop', sessionId: MANAGER_SESSION, cwd: HOME })).toEqual({ error: 'shop is not deleted whole yet · /crew delete shop goes on' })
  })

  test('something is in use while the trash is emptied: said with the command, and the name still leads there', async () => {
    const sim = await closed()
    const held = `${TRASH}/members/orders/repo/go.mod`

    sim.knobs.exec = argv => {
      if (argv[0] === 'rm') sim.git.disk.busy.add(held)

      return undefined
    }
    expect(await deleteCrew(sim.sys, await doomed(sim), 'n')).toBe(`shop is not deleted whole · still there: ${held} (in use?) · /crew delete shop tries again`)
    sim.knobs.exec = undefined
    sim.git.disk.busy.clear()

    const got = await lookAtCrew(sim.sys, 'shop', ASKER)

    expect(got).toEqual({ half: { product: 'shop', office: OFFICE, trash: '.crew-gone-1', known: true } })
    expect('half' in got && (await resumeDelete(sim.sys, got.half, 'n'))).toBe('shop is deleted')
    expect(ofOffice(sim)).toEqual([])
  })

  test('without its note nothing in the folder can be told from his own files: only the trash goes', async () => {
    const sim = await cut(['crew.bak.json', 'crew.json', 'members/orders'])

    sim.sys.files.delete(`${TRASH}/note.json`)

    const answer = await resumeDelete(sim.sys, { product: 'shop', office: OFFICE, trash: '.crew-gone-1', known: true }, 'n')

    expect(answer).toStartWith(`shop is deleted · other files stay in ${OFFICE}: `)
    expect(ofOffice(sim).some(path => path.startsWith(TRASH))).toBe(false)
    expect(ofOffice(sim).some(path => path.startsWith(`${dir('payments')}/`))).toBe(true)
  })
})
