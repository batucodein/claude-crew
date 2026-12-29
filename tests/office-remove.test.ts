import { describe, expect, test } from 'claude-code/testing'

import { newCrew } from '../src/core/config'
import { appendHookLine, loadCrew, newLoad, registerCrew, saveCrew } from '../src/io/office'
import { appendWindow, writeBeat } from '../src/io/window'
import { fire, HOME, latch, MINUTE, OFFICE, SECOND, simOf } from './helpers/sim'
import type { MemberRun, Sim } from './helpers/sim'
import { wake } from './helpers/wake'

// `/crew fire <name>` from end to end (PROTOCOL 20): the real office on a machine in memory (tests/helpers/sim.ts), with git and
// the programs that move and delete folders played (tests/helpers/fakegit.ts, tests/helpers/disk.ts). What git, `rm` and Claude
// Code really do with a real member was watched on macOS in real sessions; this file holds what each of them is asked for,
// and what is there afterwards.

const dir = (name: string): string => `${OFFICE}/members/${name}`
const tree = (name: string): string => `${dir(name)}/repo`
const GONE = `${OFFICE}/.crew/gone`
const MOVE = ['mv', 'members/orders', '.crew/gone/orders-1/members/orders']

async function onboards(run: MemberRun): Promise<void> {
  if (!run.mail.some(one => one.kind === 'order')) return

  await run.card({ purpose: `Owns ${run.seat}` })
  await run.send({ kind: 'report', status: 'done', text: 'Read the repo and saved my card.' })
}

/** An office whose members were hired into copies of their repositories and are onboarded. */
async function crewed(names = ['orders', 'payments']): Promise<Sim> {
  const sim = await simOf()

  for (const name of names) {
    sim.script(name, onboards)
    expect(await sim.office.hire({ path: `/code/${name}`, cwd: HOME })).toStartWith(`hired ${name}`)
    await sim.settle()
    sim.sys.files.set(`${dir(name)}/SERVICE.md`, `# ${name}\n`)
  }

  return sim
}

const paths = (sim: Sim): string[] => [...sim.sys.files.keys()].sort()
/** What names a member on the disk of the office, its texts in work items left out: they are the crew's. (`work/onboard/orders/` is a folder for orders, whoever got them.) */
const named = (sim: Sim, name: string): string[] => paths(sim).filter(path => path.startsWith(OFFICE) && path.slice(OFFICE.length).replace('/work/onboard/orders/', '/').includes(name) && !/\/work\/W-/.test(path))
const rows = (sim: Sim, name: string): string[] => [...sim.sys.store].filter(([key, value]) => key.includes(`:${name}`) || (value as { seat?: string } | null)?.seat === name).map(([key]) => key)
const his = (sim: Sim): Record<string, string> => Object.fromEntries([...sim.sys.files].filter(([path]) => path.startsWith('/code/')))
const asked = async (sim: Sim, name: string): Promise<{ question: string; go: () => Promise<string> }> => {
  const got = await sim.office.fire(name)

  if ('said' in got) throw new Error(`nothing was asked: ${got.said}`)

  return { question: got.ask?.question ?? '', go: got.go }
}

describe('nothing of a member is left', () => {
  test('its folder, card, mail, scripts, lines and rows are gone; the boss’s folder and its colleague’s files are as they were', async () => {
    const sim = await crewed()
    const { sessionId } = sim.member('orders')
    const repo = sim.git.repo('/code/orders')

    // What a member that worked, had a window, hit a hook and was refused something has in the office.
    await sim.boss(async manager => {
      await manager.work({ action: 'open', title: 'checkout' })
      await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the orders part.' })
    })
    await appendWindow(sim.sys, OFFICE, 'orders', { ts: sim.sys.clock.now, sessionId, usd: 0.1, total: 0.1, in: 1, out: 1, model: 'claude-sonnet-5', context: 1, window: 1, changed: false, text: '', branch: '', commit: '', files: 0 })
    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId, at: sim.sys.clock.now, open: false })
    await appendHookLine(sim.sys, OFFICE, 'orders', { ts: sim.sys.clock.now, sessionId, id: 1, line: 'x' } as never)
    sim.sys.files.set(sim.paths.refused('orders'), '{}\n')
    sim.sys.files.set(sim.paths.kitCopies('orders'), '[]')
    await sim.settle()
    expect(named(sim, 'orders').length).toBeGreaterThan(12)

    const before = his(sim)
    const colleague = named(sim, 'payments')

    expect(await fire(sim.office, 'orders')).toBe('orders was let go · its files are deleted')
    await sim.settle()

    expect(named(sim, 'orders')).toEqual([])
    expect(rows(sim, 'orders')).toEqual([])
    expect(paths(sim).filter(path => path.includes('/gone/'))).toEqual([])
    expect([[...repo.trees.keys()], [...repo.branches]]).toEqual([['/code/orders'], ['main']])
    expect(his(sim)).toEqual(before)
    expect(named(sim, 'payments')).toEqual(colleague)
    // The crew keeps the texts of its work, and that the name was used.
    expect(paths(sim).some(path => path.startsWith(`${OFFICE}/work/W-1/`))).toBe(true)
    expect(sim.crew().retired.map(one => one.name)).toEqual(['orders'])
  })

  test('the question alone changes nothing', async () => {
    const sim = await crewed(['orders'])
    const before = new Map(sim.sys.files)
    const ran = sim.git.ran.length

    await asked(sim, 'orders')
    expect(sim.sys.files).toEqual(before)
    expect(sim.git.ran.slice(ran).filter(argv => argv[0] !== 'git' || /worktree (?!list)|branch -|remove/.test(argv.join(' ')))).toEqual([])
    expect(sim.crew().members.map(one => one.name)).toEqual(['orders'])
  })

  test('a member at a desk: its folder goes from where it lies, below `members` or, from an older Crew, below `desks`', async () => {
    const sim = await simOf()

    await sim.office.hire({ custom: true, name: 'backlog', job: 'Keep the backlog.', cwd: HOME })
    await sim.settle()
    sim.sys.files.set(`${sim.member('backlog').root}/plan.md`, 'x')
    sim.sys.files.set(`${OFFICE}/desks/backlog/old.md`, 'x')

    const { question, go } = await asked(sim, 'backlog')

    expect(question).toStartWith('Fire backlog and delete its files. Are you sure?\nThis deletes its folder, its notes, its card and its conversation.')
    expect(question).toEndWith('\nIn its folder, will be lost: plan.md, old.md')
    expect(await go()).toBe('backlog was let go · its files are deleted')
    expect(named(sim, 'backlog')).toEqual([])
  })

  test('a member of an office from before copies works in the boss’s own folder: that folder is not a file of the member’s', async () => {
    const sim = await simOf({ members: ['orders'] })
    const before = his(sim)

    // Its conversation lies in Claude Code's folder for `/code/orders`, among his own: it is not touched, and that is said.
    expect((await asked(sim, 'orders')).question).toBe('Fire orders and delete its files. Are you sure?\nThis deletes its folder, its notes and its card. Its conversation stays: it lies with yours of /code/orders.\nYour own folder is not touched.')
    expect(await fire(sim.office, 'orders')).toBe('orders was let go · its files are deleted · its conversation stays with yours of /code/orders')
    expect(his(sim)).toEqual(before)
    expect(sim.git.ran.filter(argv => argv[0] === 'mv' || argv.includes('remove') || argv.includes('-D'))).toEqual([])
  })
})

describe('what the question names', () => {
  test('files that are not committed or ignored, branches that stay; not the file the boss brought himself', async () => {
    const sim = await crewed(['orders'])
    const repo = sim.git.repo('/code/orders')

    sim.sys.files.set('/code/orders/.env', 'KEY=1\n')
    sim.git.repo('/code/orders', { untracked: ['.env'] })
    expect(await sim.office.bring('orders', '.env')).toBe('orders: brought .env')
    repo.others.set(tree('orders'), ['c.txt', 'src/x.ts'])
    repo.ignored.set(tree('orders'), ['.env', 'data.db', 'node_modules/'])
    repo.branches.add('crew/orders/W-3')
    repo.refs.set('refs/heads/crew/orders/W-3', 'b'.repeat(40))

    const { question, go } = await asked(sim, 'orders')

    expect(question.split('\n')).toEqual([
      'Fire orders and delete its files. Are you sure?',
      'This deletes its copy of /code/orders, its notes, its card and its conversation.',
      'Not committed, will be lost: c.txt, src/x.ts',
      'Ignored by git, lost too: data.db, node_modules/',
      'Branch crew/orders/W-3 stays in your repository: 1 commit is only there.',
      'Your own folder is not touched.',
    ])
    expect(await go()).toBe('orders was let go · its files are deleted · branch crew/orders/W-3 stays in /code/orders')
    expect([...repo.branches].sort()).toEqual(['crew/orders/W-3', 'main'])
    expect(sim.sys.files.get('/code/orders/.env')).toBe('KEY=1\n')
  })

  test('a working tree a helper of its made below its folder: its files are named with the folder, and git forgets it too', async () => {
    const sim = await crewed(['orders'])
    const repo = sim.git.repo('/code/orders')
    const helper = `${tree('orders')}/.claude/worktrees/one`

    sim.sys.files.set(`${helper}/go.mod`, 'module orders\n')
    repo.trees.set(helper, 'crew/orders/one')
    repo.branches.add('crew/orders/one')
    repo.others.set(helper, ['half.ts'])

    const { question, go } = await asked(sim, 'orders')

    expect(question).toContain('\nNot committed, will be lost: repo/.claude/worktrees/one/half.ts\n')
    expect(await go()).toBe('orders was let go · its files are deleted')
    expect([[...repo.trees.keys()], [...repo.branches]]).toEqual([['/code/orders'], ['main']])
  })

  test('what stands beside its copy, which no `git status` names; not its own notes', async () => {
    const sim = await crewed(['orders'])

    for (const name of ['plan.md', 'tool/a.js', 'tool/.git/HEAD', '.claude/skills/ux/SKILL.md']) sim.sys.files.set(`${dir('orders')}/${name}`, 'his')

    const { question, go } = await asked(sim, 'orders')

    expect(question).toContain('\nIn its folder, will be lost: plan.md, tool/\n')
    // One more since then: he is asked again.
    sim.sys.files.set(`${dir('orders')}/more.md`, 'his')
    expect(await go()).toContain('changed since you were asked, and nothing was deleted')
  })

  test('somebody cloned the repository into its folder: that clone’s own commits go with it', async () => {
    const sim = await crewed(['orders'])

    sim.git.repo('/code/orders').trees.delete(tree('orders'))
    sim.git.repo(tree('orders'))
    expect((await asked(sim, 'orders')).question).toContain('\nOnly in its own clone, will be lost: 1 commit\n')
  })

  test('a branch whose commits are also elsewhere goes, and is named: he may know it from a pull request', async () => {
    const sim = await crewed(['orders'])
    const repo = sim.git.repo('/code/orders')

    for (const name of ['W-1', 'W-2']) repo.branches.add(`crew/orders/${name}`)

    const { question, go } = await asked(sim, 'orders')

    expect(question).toContain('\nThese branches go, their commits are also elsewhere: crew/orders/W-1, crew/orders/W-2\n')
    expect(await go()).toBe('orders was let go · its files are deleted')
    expect([...repo.branches]).toEqual(['main'])
  })

  test('a name of his that only stands for its branch holds nothing: the branch stays', async () => {
    const sim = await crewed(['orders'])
    const repo = sim.git.repo('/code/orders')

    repo.branches.add('crew/orders/W-1')
    repo.refs.set('refs/heads/crew/orders/W-1', 'b'.repeat(40))
    repo.symrefs.set('refs/heads/current', 'refs/heads/crew/orders/W-1')
    expect((await asked(sim, 'orders')).question).toContain('\nBranch crew/orders/W-1 stays in your repository: 1 commit is only there.\n')
    expect(await fire(sim.office, 'orders')).toEndWith('branch crew/orders/W-1 stays in /code/orders')
  })

  test('another crew of this computer has a member of that name for the same repository: every branch of the name stays', async () => {
    const sim = await crewed(['orders'])
    const bank = '/Users/b/crew/bank'
    const other = newCrew('bank', 'bbbbbbbb-0000-4000-8000-000000000000', 0)
    const { crew } = (await loadCrew(sim.sys, OFFICE)) as { crew: { members: object[] } }

    await saveCrew(sim.sys, bank, { ...other, members: crew.members.map(one => ({ ...one, sessionId: 'cccccccc-0000-4000-8000-000000000000' })) } as never)
    await registerCrew(sim.sys, 'bank', bank)

    const { question, go } = await asked(sim, 'orders')

    expect(question).toContain('\nThe branches crew/orders/… stay in your repository: somebody else works on one of them.\n')
    expect(await go()).toBe('orders was let go · its files are deleted')
    expect([...sim.git.repo('/code/orders').branches]).toEqual(['main', 'crew/orders/_home'])
    expect(await loadCrew(sim.sys, bank)).toMatchObject({ state: 'ok' })
  })

  test('a copy git does not know any more: what is not committed is not known, and it still goes', async () => {
    const sim = await crewed(['orders'])

    sim.git.repo('/code/orders').trees.delete(tree('orders'))

    const { question, go } = await asked(sim, 'orders')

    expect(question).toContain('\nWhat is not committed is not known.\n')
    expect(await go()).toBe('orders was let go · its files are deleted')
    expect(named(sim, 'orders')).toEqual([])
  })
})

describe('who does not go, and why', () => {
  test('nobody of that name; the member that comes with Crew', async () => {
    const sim = await simOf({ members: ['orders'], changes: true })

    expect(await sim.office.fire('search')).toEqual({ said: 'no member search' })
    expect(await sim.office.fire('manager')).toEqual({ said: 'no member manager' })
    expect(await sim.office.fire('../payments')).toEqual({ said: 'no member ../payments' })
    expect(await sim.office.fire('')).toEqual({ said: 'no member ' })
    expect(await sim.office.fire('crew-dev')).toEqual({ said: 'crew-dev comes with Crew · /crew pause crew-dev' })
  })

  test('its window is open, or its conversation is open in a terminal without Crew, or nobody can say', async () => {
    const sim = await crewed(['orders'])
    const { sessionId } = sim.member('orders')

    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId, at: sim.sys.clock.now, open: true })
    expect(await sim.office.fire('orders')).toEqual({ said: 'orders: its window is open · close it first' })
    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId, at: sim.sys.clock.now, open: false })
    sim.elsewhere.add(sessionId)
    expect(await sim.office.fire('orders')).toEqual({ said: 'orders is open in a terminal · close it first' })
    sim.elsewhere.clear()
    sim.knobs.agentsDown = true
    expect(await sim.office.fire('orders')).toEqual({ said: 'nobody could say whether the conversation of orders is open · type this again' })
    sim.knobs.agentsDown = false
    expect(await sim.office.fire('orders')).toHaveProperty('ask')
  })

  test('its copy is still being made', async () => {
    const sim = await simOf()
    const gate = latch()
    let reached = false

    sim.knobs.gitGate = command => (command.includes('worktree add') ? ((reached = true), gate.opened) : undefined)

    const hired = sim.office.hire({ path: '/code/orders', cwd: HOME })

    await sim.until(() => reached, 'git makes the copy')
    expect(await sim.office.fire('orders')).toEqual({ said: 'no member orders' })
    gate.open()
    expect(await hired).toStartWith('hired orders')
    await sim.settle()
  })
})

describe('the question may have stood for a while', () => {
  test('something new would be lost: nothing is deleted, and the member works on', async () => {
    const sim = await crewed(['orders'])
    const { go } = await asked(sim, 'orders')
    const before = paths(sim).filter(path => path.startsWith(dir('orders')))

    sim.git.repo('/code/orders').others.set(tree('orders'), ['new.ts'])
    expect(await go()).toBe('orders changed since you were asked, and nothing was deleted · type /crew fire orders again')
    expect(paths(sim).filter(path => path.startsWith(dir('orders')))).toEqual(before)

    const runs = sim.runs.length

    sim.sys.clock.now += MINUTE
    await wake(sim, 'orders')
    await sim.settle()
    expect(sim.runs.length).toBe(runs + 1)
  })

  test('less than was named: it goes', async () => {
    const sim = await crewed(['orders'])

    sim.git.repo('/code/orders').others.set(tree('orders'), ['new.ts'])

    const { question, go } = await asked(sim, 'orders')

    expect(question).toContain('new.ts')
    sim.git.repo('/code/orders').others.clear()
    expect(await go()).toBe('orders was let go · its files are deleted')
  })

  test('its window was opened meanwhile, or somebody else let it go: said, and nothing is deleted twice', async () => {
    const sim = await crewed(['orders'])
    const first = await asked(sim, 'orders')
    const second = await asked(sim, 'orders')

    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId: sim.member('orders').sessionId, at: sim.sys.clock.now, open: true })
    expect(await first.go()).toBe('orders: its window is open · close it first')
    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId: sim.member('orders').sessionId, at: sim.sys.clock.now, open: false })
    expect(await first.go()).toBe('orders was let go · its files are deleted')
    expect(await second.go()).toBe('no member orders')
    expect(await sim.office.fire('orders')).toEqual({ said: 'no member orders' })
  })

  test('at work when he was asked, and he was told so: its run is ended, what it did since does not hold the fire up', async () => {
    const sim = await crewed(['orders'])

    sim.script('orders', async run => {
      sim.git.repo('/code/orders').others.set(tree('orders'), ['half.ts'])
      await run.stopped
    })
    sim.sys.clock.now += MINUTE
    await wake(sim, 'orders')
    await sim.until(() => sim.office.input().runtime.running.orders !== undefined, 'it runs')

    const { question, go } = await asked(sim, 'orders')

    expect(question).toContain('\nIt is at work now. What it is doing will be lost.\n')
    sim.git.repo('/code/orders').others.set(tree('orders'), ['half.ts', 'more.ts'])
    expect(await go()).toBe('orders was let go · its files are deleted')
    await sim.settle()
    expect(sim.runs.at(-1)?.ended).toBe('stopped')
    expect(named(sim, 'orders')).toEqual([])
  })
})

describe('a folder that cannot be moved', () => {
  test('in use: nothing is deleted, the member stays, and goes once the program is closed', async () => {
    const sim = await crewed(['orders'])
    const before = paths(sim)

    sim.git.disk.busy.add(`${tree('orders')}/go.mod`)
    expect(await fire(sim.office, 'orders')).toBe('orders is not fired: members/orders could not be moved. Close the programs that use it and look at its permissions · nothing was deleted')
    expect(paths(sim)).toEqual(before)
    expect(sim.crew().members.map(one => one.name)).toEqual(['orders'])

    sim.sys.clock.now += MINUTE
    await wake(sim, 'orders')
    await sim.settle()
    expect(sim.runs.at(-1)).toMatchObject({ seat: 'orders', ended: 'ok' })

    sim.git.disk.busy.clear()
    expect(await fire(sim.office, 'orders')).toBe('orders was let go · its files are deleted')
  })

  test('a link in its place: said, and what it leads to is not looked at', async () => {
    const sim = await crewed(['orders'])

    for (const path of paths(sim)) if (path.startsWith(`${dir('orders')}/`)) sim.sys.files.delete(path)

    sim.sys.links.set(dir('orders'), '/code/payments')

    const before = his(sim)

    expect(await fire(sim.office, 'orders')).toBe('orders is not fired: members/orders is a link, and what it leads to is not looked at. Delete it by hand · nothing was deleted')
    expect(his(sim)).toEqual(before)
    expect(paths(sim).filter(path => path.startsWith(GONE))).toEqual([])
  })

  test('the way to the trash leads through a link: nothing is moved behind one, since nothing is deleted there', async () => {
    const sim = await crewed(['orders'])
    const before = paths(sim)

    sim.sys.links.set(GONE, '/his/disk')
    sim.sys.files.set('/his/disk/a.txt', 'his')
    expect(await fire(sim.office, 'orders')).toBe(`orders is not fired: the way to ${GONE} leads through a link, and nothing is deleted through one · nothing was deleted`)
    expect(paths(sim).filter(path => !path.startsWith('/his'))).toEqual(before)
    expect(sim.crew().members.map(one => one.name)).toEqual(['orders'])
  })

  test('its outbox is a link to a folder of his: the link goes, and what it leads to stays', async () => {
    const sim = await crewed(['orders'])
    const outbox = `${OFFICE}/.crew/outbox/orders`

    for (const path of paths(sim)) if (path.startsWith(`${outbox}/`)) sim.sys.files.delete(path)

    sim.sys.links.set(outbox, '/his/docs')
    sim.sys.files.set('/his/docs/thesis.md', 'his')
    expect(await fire(sim.office, 'orders')).toBe('orders was let go · its files are deleted')
    expect([sim.sys.files.get('/his/docs/thesis.md'), [...sim.sys.links.keys()]]).toEqual(['his', []])
  })

  test('a program writes to the old place in the moment after the move: what it wrote goes the same way', async () => {
    const sim = await crewed(['orders'])
    let once = true

    sim.knobs.exec = argv => {
      if (once && argv[0] === 'mv' && argv[1] === 'members/orders') {
        once = false

        const done = sim.git.exec(argv, { cwd: OFFICE })

        sim.sys.files.set(`${tree('orders')}/dev.log`, 'x')

        return done
      }

      return undefined
    }
    expect(await fire(sim.office, 'orders')).toBe('orders was let go · its files are deleted')
    expect(named(sim, 'orders')).toEqual([])
    expect([...sim.git.repo('/code/orders').trees.keys()]).toEqual(['/code/orders'])
  })

  test('and one that goes on writing there: the place is named, and typed again it goes', async () => {
    const sim = await crewed(['orders'])

    sim.knobs.exec = argv => {
      if (argv[0] === 'rm') sim.sys.files.set(`${dir('orders')}/dev.log`, 'x')

      return undefined
    }
    expect(await fire(sim.office, 'orders')).toBe(`orders was let go · not all its files are deleted · still there: ${dir('orders')} (in use?) · /crew fire orders tries again`)
    sim.knobs.exec = undefined
    expect((await asked(sim, 'orders')).question).toStartWith('orders was fired before.')
    expect(await fire(sim.office, 'orders')).toBe('orders was let go · its files are deleted')
    expect(named(sim, 'orders')).toEqual([])
  })

  test('something in the trash is in use after the move: said with the command, which goes on without asking', async () => {
    const sim = await crewed(['orders'])
    const held = `${GONE}/orders-1/members/orders/repo/go.mod`

    sim.knobs.exec = argv => {
      if (argv[0] === 'rm') sim.git.disk.busy.add(held)

      return undefined
    }
    expect(await fire(sim.office, 'orders')).toBe(`orders was let go · not all its files are deleted · still there: ${held} (in use?) · /crew fire orders tries again`)
    expect(sim.crew().members).toEqual([])
    sim.knobs.exec = undefined
    sim.git.disk.busy.clear()

    const again = await asked(sim, 'orders')

    // He said yes to it: no second question.
    expect(again.question).toBe('')
    expect(await again.go()).toBe('orders was let go · its files are deleted')
    expect(named(sim, 'orders')).toEqual([])
    expect(await sim.office.fire('orders')).toEqual({ said: 'no member orders' })
  })
})

describe('while its files are being deleted', () => {
  test('nothing is started for it, no window opens, and a second fire says so', async () => {
    const sim = await crewed(['orders'])
    const gate = latch()
    const { go } = await asked(sim, 'orders')
    let reached = false

    sim.knobs.gitGate = command => (command.includes('status --porcelain -z --untracked-files') && !reached ? ((reached = true), gate.opened) : undefined)

    const answer = go()

    await sim.until(() => reached, 'it is looked at again')

    const runs = sim.runs.length

    sim.sys.clock.now += MINUTE
    await wake(sim, 'orders')
    await sim.tick(5 * SECOND).catch(() => undefined)
    expect(sim.runs.length).toBe(runs)
    expect(await sim.office.open('orders')).toBe('orders: its files are being deleted')
    expect(await sim.office.run('orders')).toContain('its files are being deleted already')
    expect(await sim.office.fire('orders')).toEqual({ said: 'orders: its files are being deleted already' })
    gate.open()
    expect(await answer).toBe('orders was let go · its files are deleted')
    await sim.settle()
  })
})

describe('what the boss gave it alone', () => {
  const mine = (sim: Sim): unknown => (JSON.parse(sim.sys.files.get(sim.paths.harness) ?? '{}') as { instructions?: unknown }).instructions

  test('his file cannot be written: the member goes all the same, his file is named, and typed again it is done', async () => {
    const sim = await crewed(['orders'])

    await sim.office.instruct('orders', 'Write tests.')
    sim.knobs.diskFull = path => path === sim.paths.harness
    expect(await fire(sim.office, 'orders')).toBe(`orders was let go · not all its files are deleted · still there: ${sim.paths.harness} (in use?) · /crew fire orders tries again`)
    expect([sim.crew().members, named(sim, 'orders')]).toEqual([[], []])
    sim.knobs.diskFull = undefined
    expect((await asked(sim, 'orders')).question).toEndWith('\nYour 1 instruction for orders alone goes too.')
    expect(await fire(sim.office, 'orders')).toBe('orders was let go · its files are deleted')
    expect(mine(sim)).toEqual([])
    expect(await sim.office.fire('orders')).toEqual({ said: 'no member orders' })
  })

  test('cut off right after it was off the team: the next start takes it out of his file', async () => {
    const sim = await crewed(['orders'])

    await sim.office.instruct('orders', 'Write tests.')

    const text = sim.sys.files.get(sim.paths.harness) ?? ''

    await fire(sim.office, 'orders')
    await sim.office.stop()
    await sim.rest()
    for (const path of [sim.paths.harness, sim.paths.harnessCopy]) sim.sys.files.set(path, text)
    sim.sys.files.set(`${GONE}/orders-1/note.json`, JSON.stringify({ name: 'orders', source: '/code/orders' }))
    await sim.restart('next-session')
    expect(mine(sim)).toEqual([])
    expect(paths(sim).filter(path => path.startsWith(GONE))).toEqual([])
  })
})

describe('whoever waits on it is told once, and only when it is really gone', () => {
  /** The office dies at the first write whose path `at` names, that write included; the next one starts from the disk as it is then. */
  async function dies(at: (path: string, sim: Sim) => boolean): Promise<Sim> {
    const sim = await crewed()

    sim.script('orders', async run => void (await run.stopped))
    await sim.boss(async manager => {
      await manager.work({ action: 'open', title: 'checkout' })
      await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build it.' })
    })

    let dead: { files: Map<string, string>; links: Map<string, string>; store: Map<string, unknown> } | undefined

    sim.knobs.diskFull = path => {
      if (sim.crew().members.length > 0 && path.startsWith(OFFICE) && at(path, sim)) dead ??= { files: new Map(sim.sys.files), links: new Map(sim.sys.links), store: new Map(sim.sys.store) }

      return false
    }
    await fire(sim.office, 'orders')
    await sim.office.stop()
    await sim.rest()
    sim.knobs.diskFull = undefined
    if (dead === undefined) throw new Error('it never came to that write')
    for (const [now, then] of [[sim.sys.files, dead.files], [sim.sys.links, dead.links], [sim.sys.store, dead.store]] as [Map<string, unknown>, Map<string, unknown>][]) {
      now.clear()
      for (const [key, value] of then) now.set(key, value)
    }
    sim.script('orders', onboards)
    sim.handed.length = 0
    sim.sys.clock.now += 2 * MINUTE
    await sim.restart('next-session')
    await sim.pass(MINUTE)

    return sim
  }
  const told = (sim: Sim): number => sim.handed.map(one => one.frame.split('orders was let go').length - 1).reduce((sum, n) => sum + n, 0)

  test('cut off before the roster is written: it is on the team, its folder is back, and nobody was told anything', async () => {
    const sim = await dies((path, at) => path === `${OFFICE}/crew.json` && [...at.sys.files.keys()].some(one => one.startsWith(GONE)))

    expect(sim.crew().members.map(one => one.name)).toEqual(['orders', 'payments'])
    expect(sim.sys.files.get(`${dir('orders')}/SERVICE.md`)).toBe('# orders\n')
    expect(told(sim)).toBe(0)
  })

  test('cut off right after it: the next start tells the manager, once', async () => {
    const sim = await dies(path => /outbox\/office\//.test(path))

    expect(sim.crew().members.map(one => one.name)).toEqual(['payments'])
    expect(told(sim)).toBe(1)
    expect(sim.open()).toEqual([])
    expect(paths(sim).filter(path => path.startsWith(GONE))).toEqual([])
  })
})

describe('let go with an older Crew, which left everything', () => {
  /** A member that is off the team, with the files 0.1.4 left of it. */
  async function former(): Promise<Sim> {
    const sim = await crewed(['orders', 'payments'])
    const left = new Map([...sim.sys.files].filter(([path]) => path.startsWith(OFFICE) && path.includes('orders')))
    const repo = sim.git.repo('/code/orders')
    const [trees, branches] = [new Map(repo.trees), new Set(repo.branches)]

    await fire(sim.office, 'orders')
    for (const [path, text] of left) sim.sys.files.set(path, text)
    repo.trees = trees
    for (const branch of branches) repo.branches.add(branch)
    // A row that says nothing: the older one emptied it and left its file.
    sim.sys.store.set('seat:dddddddd-0000-4000-8000-000000000000', null)

    return sim
  }

  test('typed once more, it asks and deletes what is left', async () => {
    const sim = await former()
    const { question, go } = await asked(sim, 'orders')

    expect(question).toStartWith('orders was fired before. Delete what is left of it. Are you sure?\nThis deletes its copy of /code/orders, its notes, its card and its conversation.\n')
    expect(await go()).toBe('orders was let go · its files are deleted')
    expect(named(sim, 'orders')).toEqual([])
    expect([...sim.git.repo('/code/orders').trees.keys()]).toEqual(['/code/orders'])
    expect(sim.sys.store.has('seat:dddddddd-0000-4000-8000-000000000000')).toBe(false)
    expect(sim.crew().members.map(one => one.name)).toEqual(['payments'])
    expect(await sim.office.fire('orders')).toEqual({ said: 'no member orders' })
  })

  test('only a card is left of it', async () => {
    const sim = await crewed(['orders'])

    await fire(sim.office, 'orders')
    sim.sys.files.set(`${OFFICE}/cards/orders.md`, 'x')
    expect((await asked(sim, 'orders')).question).toBe('orders was fired before. Delete what is left of it. Are you sure?\nThis deletes its folder, its notes, its card and its conversation.')
    expect(await fire(sim.office, 'orders')).toBe('orders was let go · its files are deleted')
    expect(named(sim, 'orders')).toEqual([])
  })

  test('its files lie in an office that is itself in a repository: git’s answer for that one is not taken for its copy’s', async () => {
    const sim = await crewed(['orders'])

    await fire(sim.office, 'orders')
    sim.git.repo(OFFICE)
    sim.sys.files.set(`${tree('orders')}/a.ts`, 'x')

    const { question, go } = await asked(sim, 'orders')

    expect(question).toContain('This deletes its folder, its notes, its card and its conversation.')
    expect(question).toEndWith('\nIn its folder, will be lost: repo/')
    expect(await go()).toBe('orders was let go · its files are deleted')
    expect(sim.git.ran.filter(argv => argv.includes('-D') && argv.includes(OFFICE))).toEqual([])
  })
})

describe('what lies in the trash when an office starts', () => {
  /** The office went away after a member's folder was moved, before or after it was off the team. */
  async function cut(off: boolean): Promise<Sim> {
    const sim = await crewed(['orders', 'payments'])

    await sim.office.stop()
    await sim.rest()
    expect((await sim.sys.exec(MOVE, { cwd: OFFICE })).code).toBe(0)
    sim.sys.files.set(`${GONE}/orders-1/note.json`, JSON.stringify({ name: 'orders', source: '/code/orders', root: tree('orders') }))

    if (off) {
      const { crew } = (await loadCrew(sim.sys, OFFICE)) as { crew: ReturnType<typeof newCrew> }

      await saveCrew(sim.sys, OFFICE, { ...crew, members: crew.members.filter(one => one.name !== 'orders'), retired: [{ name: 'orders', tag: 'or' }] })
    }

    return sim
  }

  test('it is off the team: finished, and nothing is asked or said', async () => {
    const sim = await cut(true)

    await sim.restart('next-session')
    expect(named(sim, 'orders')).toEqual([])
    expect([...sim.git.repo('/code/orders').trees.keys()]).toEqual(['/code/orders'])
    expect([sim.shown.toasts, sim.shown.lines]).toEqual([[], []])
  })

  test('it is still on the team: its folder is back before anything runs, and no copy is called gone', async () => {
    const sim = await cut(false)

    // Mail waits for it: at the start it would be woken at once.
    await wake(sim, 'orders')
    await sim.restart('next-session')
    expect(paths(sim).filter(path => path.startsWith(GONE))).toEqual([])
    expect(sim.sys.files.get(`${dir('orders')}/SERVICE.md`)).toBe('# orders\n')
    expect(sim.host().seats.orders?.hold).toBeUndefined()
    expect(sim.shown.toasts).toEqual([])
    expect(sim.runs.at(-1)).toMatchObject({ seat: 'orders', ended: 'ok' })
    expect(sim.trace.filter(line => line.startsWith('refused'))).toEqual([])
  })

  test('a terminal that only looks on finishes nothing: that is the office’s that holds the folder', async () => {
    const sim = await cut(true)
    const desk = await (async () => {
      sim.sys.store.set(`office:${OFFICE}`, { nonce: 'another', beat: sim.sys.clock.now })
      await sim.restart('next-session')

      return sim.office
    })()

    expect(await desk.fire('orders')).toEqual({ said: 'the office is not ready: the office is running in another terminal' })
    expect(paths(sim).some(path => path.startsWith(GONE))).toBe(true)
  })

  test('its place is taken meanwhile: both stay, and the boss is told where the other one lies', async () => {
    const sim = await cut(false)

    sim.sys.files.set(`${dir('orders')}/SERVICE.md`, 'made anew')
    await sim.restart('next-session')
    expect(sim.sys.files.get(`${dir('orders')}/SERVICE.md`)).toBe('made anew')
    expect(sim.sys.files.get(`${GONE}/orders-1/members/orders/SERVICE.md`)).toBe('# orders\n')
    expect(sim.shown.lines).toContain(`orders: files of it are in ${GONE}/orders-1 and could not be moved back`)
  })

  test('a folder without a word whose it was is deleted; one that is in use is named', async () => {
    const sim = await crewed(['orders'])

    await sim.office.stop()
    await sim.rest()
    sim.sys.files.set(`${GONE}/orders-1/members/orders/a.ts`, 'x')
    sim.sys.files.set(`${GONE}/search-1/note.json`, JSON.stringify({ name: 'search' }))
    sim.sys.files.set(`${GONE}/search-1/members/search/a.db`, 'x')
    sim.git.disk.busy.add(`${GONE}/search-1/members/search/a.db`)
    await sim.restart('next-session')
    // Its note stays with it: the next try finds by it whose it was.
    expect(paths(sim).filter(path => path.startsWith(GONE))).toEqual([`${GONE}/search-1/members/search/a.db`, `${GONE}/search-1/note.json`])
    expect(sim.shown.lines).toEqual([`search: still there: ${GONE}/search-1/members/search/a.db (in use?) · /crew fire search tries again`])
  })

  test('a newer load of the mod takes the office over as the folder was just moved: the old one gives it back', async () => {
    const OLD = newLoad(1_000)
    const NEW = newLoad(2_000)
    const sim = await simOf({ load: OLD })

    for (const name of ['orders', 'payments']) {
      sim.script(name, onboards)
      await sim.office.hire({ path: `/code/${name}`, cwd: HOME })
      await sim.settle()
    }

    const files = paths(sim).filter(path => path.startsWith(dir('orders')))
    const row = sim.sys.store.get(`office:${OFFICE}`) as object

    sim.knobs.exec = argv => {
      if (argv[0] === 'mv' && argv[1] === 'members/orders') sim.sys.store.set(`office:${OFFICE}`, { ...row, load: NEW })

      return undefined
    }
    expect(await fire(sim.office, 'orders')).toBe('a newer load of the mod runs this office')
    await sim.rest()
    expect(paths(sim).filter(path => path.startsWith(dir('orders')))).toEqual(files)
    expect(paths(sim).filter(path => path.startsWith(GONE))).toEqual([])
    expect(sim.sys.files.get(sim.paths.crew)).toContain('"orders"')
    expect([...sim.git.repo('/code/orders').trees.keys()]).toEqual(['/code/orders', tree('orders')])
  })
})

describe('its conversations', () => {
  const plan = (folder: string): string => `  dir:    /Users/b/.claude/projects/${folder.replace(/[^A-Za-z0-9]/g, '-')}\n`

  test('Claude Code is asked for the folder its sessions started in and for its own, and only once the folder is gone', async () => {
    const sim = await crewed(['orders'])
    const purged: { folder: string; last: string; there: boolean }[] = []

    sim.knobs.exec = argv => {
      if (!argv.includes('purge')) return undefined

      const folder = argv[argv.indexOf('purge') + 1] ?? ''

      purged.push({ folder, last: argv.at(-1) ?? '', there: paths(sim).some(path => path.startsWith(`${folder}/`)) })

      return { code: 0, stdout: argv.at(-1) === '--dry-run' ? plan(folder) : 'done', stderr: '' }
    }
    expect(await fire(sim.office, 'orders')).toBe('orders was let go · its files are deleted')
    expect(purged).toEqual([tree('orders'), dir('orders')].flatMap(folder => ['--dry-run', '--yes'].map(last => ({ folder, last, there: false }))))
  })

  test('a Claude Code that knows no such command: the answer names the command, and everything else is gone', async () => {
    const sim = await crewed(['orders'])

    sim.knobs.exec = argv => (argv.includes('purge') ? { code: 1, stdout: '', stderr: "error: unknown command 'purge'\n" } : undefined)
    expect(await fire(sim.office, 'orders')).toBe(`orders was let go · its files are deleted · a conversation is still there. A newer Claude Code deletes it: claude purge ${dir('orders')}`)
    expect(named(sim, 'orders')).toEqual([])
  })
})
