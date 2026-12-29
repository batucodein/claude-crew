import { describe, expect, test } from 'claude-code/testing'

import { newCrew } from '../src/core/config'
import { guardTool } from '../src/core/guard'
import { createOffice } from '../src/host/host'
import type { Office } from '../src/host/host'
import { copyListed, relink, treesOf } from '../src/io/git'
import { saveCrew } from '../src/io/office'
import { createMember } from '../src/member/member'
import { fakeGit } from './helpers/fakegit'
import type { FakeGit } from './helpers/fakegit'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'
import { fire, HOME, latch, MINUTE, OFFICE, PLUGIN_ROOT, simOf } from './helpers/sim'
import type { MemberRun, Sim } from './helpers/sim'

// Members that work in copies of the boss's repos (design E24 to E27), seen from end to end: the real office and the
// real member side on one machine in memory (tests/helpers/sim.ts), with git played from recorded answers
// (tests/helpers/fakegit.ts). The answers of the office's actions are the design's, word for word.

const SOURCE_DENY = "That folder is the owner's own copy. Work in your worktree."
const BESIDE_DENY = "In your folder of the office you change repo/ and SERVICE.md, nothing else. A scratch file belongs in the system's temp folder."

const dir = (name: string): string => `${OFFICE}/members/${name}`

// The office also asks, once for each seat's folder, where its git folder lies (the branch a seat stands on now:
// tests/office-heads.test.ts). That question is none of the copies': these tests count git's commands without it.
const HEAD_DIR = 'rev-parse --absolute-git-dir'
// Nor what the office asks for its own fetch and for how far a seat is behind (tests/office-behind.test.ts),
// and which server a member's repository lies on (`remote -v`, tests/office-kit.test.ts).
const FETCH_ASK = /^(for-each-ref --format=%\(refname\)%00|remote get-url |remote -v$|config --get-regexp |fetch |rev-parse refs\/|rev-list --count )/
const copyAsks = (sim: Sim, from = 0): string[] => sim.git.asked.slice(from).filter(words => words !== HEAD_DIR && !FETCH_ASK.test(words))
const copyRuns = (sim: Sim, from = 0): string[][] => sim.git.ran.slice(from).filter(argv => !argv.includes('--absolute-git-dir') && !FETCH_ASK.test(argv.slice(3).join(' ')))
const tree = (name: string): string => `${dir(name)}/repo`

/** A new hire that does what the onboarding order says: it saves its card, then reports. */
async function onboards(run: MemberRun): Promise<void> {
  expect(await run.card({ purpose: `Owns ${run.seat}` })).toContain('saved')
  expect(await run.send({ kind: 'report', status: 'done', text: 'Read the repo and saved my card.' })).toStartWith('sent #')
}

/** One big repo with two services in it, on the sim's disk and known to its git. */
function shop(sim: Sim, init: { untracked?: string[]; changed?: string[] } = {}): ReturnType<Sim['git']['repo']> {
  sim.sys.files.set('/code/shop/go.mod', 'module shop\n')
  sim.sys.files.set('/code/shop/services/catalog/main.go', 'package catalog\n')
  sim.sys.files.set('/code/shop/services/payments/main.go', 'package payments\n')
  sim.sys.files.set('/code/shop/docs/README.md', '# shop\n')

  return sim.git.repo('/code/shop', init)
}

/** The files of the sim's disk that lie below a folder, as paths relative to it. */
const below = (sim: Sim, folder: string): string[] =>
  [...sim.sys.files.keys()]
    .filter(path => path.startsWith(`${folder}/`))
    .map(path => path.slice(folder.length + 1))
    .sort()

/** crew.json as it lies on disk. */
const stored = (sim: Sim): { members: Record<string, unknown>[] } => JSON.parse(sim.sys.files.get(sim.paths.crew) ?? '{}') as { members: Record<string, unknown>[] }

const hire = (sim: Sim, path: string, name?: string): Promise<string> => sim.office.hire({ path, cwd: HOME, ...(name === undefined ? {} : { name }) })

/** Takes a folder off the sim's disk, as `rm -rf` does. */
const drop = (sim: Sim, folder: string): void => {
  for (const path of [...sim.sys.files.keys()]) if (path.startsWith(`${folder}/`)) sim.sys.files.delete(path)
}

/** The books on disk with one seat's figures changed, as an office that ran before left them. The office is stopped for it. */
async function editBooks(sim: Sim, seat: string, change: Record<string, unknown>): Promise<void> {
  sim.office.stop()
  await sim.rest()

  const books = JSON.parse(sim.sys.files.get(sim.paths.hostFile) ?? '{}') as { seats: Record<string, Record<string, unknown>> }

  books.seats[seat] = { ...books.seats[seat], ...change }
  sim.sys.files.set(sim.paths.hostFile, JSON.stringify(books))
  sim.sys.files.set(sim.paths.hostBak, JSON.stringify(books))
}

/** The manager opens a work item and orders one member: the order is `m1`. */
async function order(sim: Sim, seat: string): Promise<void> {
  await sim.boss(async manager => {
    await manager.work({ action: 'open', title: 'checkout' })
    await manager.send({ kind: 'order', to: seat, work: 'W-1', text: `Build the ${seat} part.` })
  })
}

/** A member that does its order and says so. */
async function builds(run: MemberRun): Promise<void> {
  await run.send({ kind: 'report', status: 'done', text: 'Built.' })
}

/** Holds the first command whose line holds `words` until the test lets it go. */
function held(sim: Sim, words: string): { reached: () => boolean; go: () => void } {
  const gate = latch()
  let reached = false

  sim.knobs.gitGate = command => {
    if (reached || !command.includes(words)) return undefined

    reached = true

    return gate.opened
  }

  return { reached: () => reached, go: gate.open }
}

/** What the engine answers for a command it ended at its time limit. */
const SLOW = { code: -1, stdout: '', stderr: 'the command was still running after 30000 ms' }

describe('a service is hired into a copy of the boss’s repo (design E24)', () => {
  test('a worktree under <office>/members/<name>/repo, parked on crew/<name>/_home; git is asked these nine things, in this order', async () => {
    const sim = await simOf()
    const before = below(sim, '/code/orders')

    sim.script('orders', onboards)
    expect(await hire(sim, '/code/orders')).toBe('hired orders · sonnet·medium')
    expect(copyAsks(sim)).toEqual([
      'rev-parse --path-format=absolute --show-toplevel --show-prefix --git-common-dir',
      'cat-file -e HEAD^{tree}',
      'symbolic-ref -q --short HEAD',
      'worktree list --porcelain -z',
      `worktree add -B crew/orders/_home ${tree('orders')} HEAD`,
      'rev-parse --is-inside-work-tree',
      'ls-files -z --others --directory',
      'status --porcelain -z',
      'for-each-ref refs/heads/crew/orders/',
    ])
    // Never a prune: it would forget every working tree of his whose folder git does not find at that moment.
    expect(sim.git.asked.filter(words => words.startsWith('worktree prune'))).toEqual([])
    expect(sim.member('orders')).toMatchObject({ kind: 'service', root: tree('orders'), worktree: tree('orders'), source: '/code/orders', owns: '', base: 'main', bring: [], started: false })
    expect(below(sim, tree('orders'))).toEqual(['.git', 'go.mod'])
    // His own folder is never touched.
    expect(below(sim, '/code/orders')).toEqual(before)

    await sim.settle()
    // Its runs start in the copy; its document lies beside the copy, and the order that onboards it says so.
    expect(sim.sys.spawned[0]?.cwd).toBe(tree('orders'))
    expect(sim.runs[0]?.frame).toContain(`Write that to ${dir('orders')}/SERVICE.md, short enough`)
    expect(sim.member('orders').started).toBe(true)
  })

  test('a repository that holds Claude Code’s own folder, or lies in it, is nobody’s: also where a link leads there', async () => {
    const sim = await simOf()

    // The boss keeps the folder among their dotfiles, a repository like any other.
    sim.sys.links.set(`${HOME}/.claude`, '/code/orders/claude')
    sim.sys.files.set('/code/orders/claude/settings.json', '{}')
    expect(await hire(sim, '/code/orders')).toBe('/code/orders overlaps /code/orders/claude, which no member can own.')
    expect(await hire(sim, '/code/orders/claude')).toContain('which no member can own.')
    sim.sys.links.delete(`${HOME}/.claude`)
    expect(await hire(sim, '/code/orders')).toBe('hired orders · sonnet·medium')
  })

  test('crew.json keeps source, owns, base and bring; the copy’s place and the root are worked out at every load, so the file never names the office', async () => {
    const sim = await simOf()

    shop(sim)
    await hire(sim, '/code/shop/services/catalog')

    const [written] = stored(sim).members

    expect(written).toMatchObject({ name: 'catalog', source: '/code/shop', owns: 'services/catalog', base: 'main', bring: [] })
    expect(Object.keys(written ?? {})).not.toContain('root')
    expect(Object.keys(written ?? {})).not.toContain('worktree')
    expect(sim.sys.files.get(sim.paths.crew)).not.toContain(OFFICE)
    // An office that starts on that file has the member where the office is.
    await sim.restart('another-session')
    expect(sim.member('catalog')).toMatchObject({ root: `${tree('catalog')}/services/catalog`, worktree: tree('catalog') })
  })

  test('a path inside a bigger repo: the copy is of the whole repo, the runs start in the path; a second member of the repo gets its own copy and branch', async () => {
    const sim = await simOf()
    const repo = shop(sim)

    expect(await hire(sim, '/code/shop/services/catalog')).toBe('hired catalog · sonnet·medium')
    expect(await hire(sim, 'services/payments', 'pay')).toBe('no such folder: /Users/b/services/payments')
    expect(await sim.office.hire({ path: 'services/payments', name: 'pay', cwd: '/code/shop' })).toBe('hired pay · sonnet·medium')
    expect(sim.member('catalog')).toMatchObject({ root: `${tree('catalog')}/services/catalog`, worktree: tree('catalog'), source: '/code/shop', owns: 'services/catalog' })
    expect(sim.member('pay')).toMatchObject({ root: `${tree('pay')}/services/payments`, worktree: tree('pay'), source: '/code/shop', owns: 'services/payments' })
    expect(below(sim, tree('catalog'))).toEqual(['.git', 'docs/README.md', 'go.mod', 'services/catalog/main.go', 'services/payments/main.go'])
    // One branch is checked out in one worktree only: each copy is parked on a branch that carries its member's name.
    expect([...repo.trees]).toEqual([
      ['/code/shop', 'main'],
      [tree('catalog'), 'crew/catalog/_home'],
      [tree('pay'), 'crew/pay/_home'],
    ])
    // Which of two runs of one look is started first is not a rule (a new hire's start looks for its service
    // document first, G9): both were started, each in its own path.
    await sim.until(() => new Set(sim.sys.spawned.map(run => run.cwd)).size === 2, 'both hires are running')
    expect([...new Set(sim.sys.spawned.map(run => run.cwd))].sort()).toEqual([`${tree('catalog')}/services/catalog`, `${tree('pay')}/services/payments`])
  })

  test('refused when another member has the same repo and one path holds the other; nothing is made for it', async () => {
    const sim = await simOf()

    shop(sim)
    await hire(sim, '/code/shop/services/catalog')
    // Its first run is settled first: where a run ends git is asked what the member left, and that is no question of
    // the hires below.
    await sim.settle()

    const asked = sim.git.asked.length

    expect(await hire(sim, '/code/shop/services')).toBe('/code/shop/services overlaps what catalog owns (/code/shop/services/catalog).')
    expect(await hire(sim, '/code/shop', 'whole')).toBe('/code/shop overlaps what catalog owns (/code/shop/services/catalog).')
    expect(await hire(sim, '/code/shop/services/catalog', 'again')).toBe('/code/shop/services/catalog overlaps what catalog owns (/code/shop/services/catalog).')
    // Only the question where the folder lies was asked of git.
    expect(sim.git.asked.slice(asked).every(words => words.startsWith('rev-parse --path-format=absolute'))).toBe(true)
    expect(sim.crew().members.map(one => one.name)).toEqual(['catalog'])
    expect(below(sim, `${OFFICE}/members`).every(path => path.startsWith('catalog/'))).toBe(true)
  })

  test('hired from one of his own linked worktrees: the source is the main working tree, the copy is of the commit the typed folder stands at', async () => {
    const sim = await simOf()
    const repo = shop(sim)

    sim.sys.files.set('/code/shop-feature/services/catalog/main.go', 'package catalog // feature\n')
    sim.git.linked('/code/shop', '/code/shop-feature', 'feature/search')
    expect(await hire(sim, '/code/shop-feature/services/catalog')).toBe('hired catalog · sonnet·medium')
    expect(sim.member('catalog')).toMatchObject({ source: '/code/shop', owns: 'services/catalog', base: 'feature/search' })
    expect(sim.sys.files.get(`${tree('catalog')}/services/catalog/main.go`)).toBe('package catalog // feature\n')
    expect(repo.trees.get(tree('catalog'))).toBe('crew/catalog/_home')
    // The same path of the same repo, whichever of his folders it was typed in.
    expect(await hire(sim, '/code/shop/services/catalog', 'twin')).toBe('/code/shop/services/catalog overlaps what catalog owns (/code/shop/services/catalog).')
  })

  test('hired from one of his own linked worktrees: what the hire names lies in the folder he typed, and that is where bring looks (Q3)', async () => {
    const sim = await simOf()

    shop(sim)
    sim.sys.files.set('/code/shop-feature/services/catalog/main.go', 'package catalog // feature\n')
    sim.sys.files.set('/code/shop-feature/services/catalog/.env', 'FEATURE=1\n')
    // The .env he works with lies in his feature worktree only; his main folder has none.
    sim.git.linked('/code/shop', '/code/shop-feature', 'feature/search', { untracked: ['services/catalog/.env'] })
    expect(await hire(sim, '/code/shop-feature/services/catalog')).toBe('hired catalog · sonnet·medium · not in its copy: .env')
    expect(sim.member('catalog')).toMatchObject({ source: '/code/shop', tree: '/code/shop-feature', owns: 'services/catalog' })
    expect(stored(sim).members[0]?.tree).toBe('/code/shop-feature')
    expect(await sim.office.bring('catalog', '')).toBe('catalog · not in its copy: .env')
    // A file of that name in his main folder, with other values, is not the one the hire showed him.
    sim.sys.files.set('/code/shop/services/catalog/.env', 'MAIN=1\n')
    sim.git.repo('/code/shop', { untracked: ['services/catalog/.env'] })
    expect(await sim.office.bring('catalog', '.env')).toBe('catalog: brought .env')
    expect(sim.sys.files.get(`${tree('catalog')}/services/catalog/.env`)).toBe('FEATURE=1\n')
    // The last copy that was made (git is also asked what the member's first run left, whenever that run ends).
    expect(sim.git.ran.filter(argv => argv[0] === 'cp').at(-1)).toEqual(['cp', '-p', '/code/shop-feature/services/catalog/.env', `${tree('catalog')}/services/catalog/.env`])

    // Both of his folders are closed to the seats, not only the repo's main one.
    const me = sim.member('catalog')
    const side = createMember({ sys: sim.sys, office: OFFICE, seat: 'catalog', cwd: me.root, pluginRoot: PLUGIN_ROOT, sessionId: me.sessionId, hosted: true })

    expect(sim.office.guardCtx(OFFICE).sources).toEqual(['/code/shop', '/code/shop-feature'])
    expect(await side.start()).toBe(true)
    expect(await side.guard('Read', { file_path: '/code/shop-feature/services/catalog/.env' })).toBe(SOURCE_DENY)

    // Once that worktree of his is gone, files come from the same path of the repo's main folder.
    drop(sim, '/code/shop-feature')
    expect(await sim.office.bring('catalog', '')).toBe('catalog · not in its copy: nothing')
    expect(await sim.office.bring('catalog', '.env')).toBe('catalog: brought .env')
    expect(sim.sys.files.get(`${tree('catalog')}/services/catalog/.env`)).toBe('MAIN=1\n')
    await sim.settle()
  })

  test('the typed folder’s real path is what is hired: a link leads to the repo it names, and the name comes from there', async () => {
    const sim = await simOf()

    sim.sys.links.set('/Users/b/work', '/code/orders')
    expect(await hire(sim, '/Users/b/work')).toBe('hired orders · sonnet·medium')
    expect(sim.member('orders')).toMatchObject({ source: '/code/orders', owns: '' })
    expect(copyRuns(sim)[0]).toEqual(['git', '-C', '/code/orders', 'rev-parse', '--path-format=absolute', '--show-toplevel', '--show-prefix', '--git-common-dir'])
    await sim.settle()
  })

  test('branches his repo already holds under the member’s name (an office that was here before) are named: the work of the same id would land on them', async () => {
    const sim = await simOf()
    const repo = sim.git.repo('/code/orders')

    for (const branch of ['crew/orders/W-1', 'crew/orders/direct', 'crew/orders/_home', 'crew/orders-old/W-1']) repo.branches.add(branch)
    expect(await hire(sim, '/code/orders')).toBe('hired orders · sonnet·medium · branches from before: crew/orders/W-1, crew/orders/direct')
    // The one its copy is parked on is its own from now on, at the commit of this hire.
    expect(repo.trees.get(tree('orders'))).toBe('crew/orders/_home')
    await sim.settle()
  })

  test('what the copy lacks ends the answer: what git does not track (config-like names first), how to list the rest, changed files, submodules', async () => {
    const sim = await simOf()

    shop(sim, { untracked: ['a.txt', 'b.txt', 'c.txt', 'd.txt', 'dist/', 'node_modules/', '.env', '.env.test', 'tmp/'], changed: [' M go.mod', 'R  docs/GUIDE.md', 'docs/README.md'] })
    sim.sys.files.set('/code/shop/.gitmodules', '[submodule "vendor/x"]\n')
    expect(await hire(sim, '/code/shop')).toBe('hired shop · sonnet·medium · not in its copy: .env, .env.test, a.txt, b.txt, c.txt, d.txt (+3: /crew bring shop) · 2 changed files · submodules are not checked out')
  })

  test('what the copy lacks is named relative to what the member owns', async () => {
    const sim = await simOf()

    shop(sim, { untracked: ['.env', 'services/catalog/local.properties', 'services/catalog/secrets/', 'services/payments/.env'] })
    expect(await hire(sim, '/code/shop/services/catalog')).toBe('hired catalog · sonnet·medium · not in its copy: local.properties, secrets/')
  })
})

describe('a hire that cannot be made says why, and leaves nothing behind (design E24)', () => {
  /** Nobody on the roster, no order written, nothing in the office's members folder, no worktree asked for. */
  async function nothingMade(sim: Sim): Promise<void> {
    expect(sim.crew().members).toEqual([])
    expect(await sim.sent('office')).toEqual([])
    expect(below(sim, `${OFFICE}/members`)).toEqual([])
    expect(sim.git.asked.filter(words => words.startsWith('worktree add'))).toEqual([])
  }

  test('a folder that is no repo: git’s own first line; git not installed: how to get it', async () => {
    const sim = await simOf()

    sim.sys.files.set('/code/plain/notes.md', 'x')
    expect(await hire(sim, '/code/plain')).toBe('fatal: not a git repository (or any of the parent directories): .git')
    sim.git.missing = true
    expect(await hire(sim, '/code/orders')).toBe('git was not found: install Git for Windows or put it on PATH')
    await nothingMade(sim)
  })

  test('a git that is there and does not answer in time: the engine’s line, not that git is missing or that the repo has no commit', async () => {
    const sim = await simOf()

    sim.git.script('rev-parse', SLOW)
    expect(await hire(sim, '/code/orders')).toBe('the command was still running after 30000 ms')
    sim.git.script('cat-file', SLOW)
    expect(await hire(sim, '/code/orders')).toBe('the command was still running after 30000 ms')
    await nothingMade(sim)
    expect(await hire(sim, '/code/orders')).toBe('hired orders · sonnet·medium')
  })

  test('a repo with no commit yet; a folder that is on disk and in no commit', async () => {
    const sim = await simOf()

    sim.sys.files.set('/code/fresh/README.md', 'x')
    sim.git.repo('/code/fresh', { empty: true })
    expect(await hire(sim, '/code/fresh')).toBe('/code/fresh has no commit yet: commit once, then hire.')

    shop(sim, { untracked: ['services/new/'] })
    sim.sys.files.set('/code/shop/services/new/main.go', 'package new\n')
    expect(await hire(sim, '/code/shop/services/new')).toBe('/code/shop/services/new is not committed yet: a worktree holds committed files only.')
    await nothingMade(sim)
  })

  test('the typed folder or its repo is the plugin folder, the home folder or the office, or the repo holds the office', async () => {
    const sim = await simOf()

    sim.sys.files.set(`${PLUGIN_ROOT}/package.json`, '{}')
    sim.git.repo(PLUGIN_ROOT)
    expect(await hire(sim, PLUGIN_ROOT)).toBe(`${PLUGIN_ROOT} overlaps ${PLUGIN_ROOT}, which no member can own.`)
    // A repo of the whole home folder (dotfiles): the folder typed is fine, the repo it lies in is not.
    sim.sys.files.set(`${HOME}/notes/todo.md`, 'x')
    sim.git.repo(HOME)
    expect(await hire(sim, `${HOME}/notes`)).toBe(`${HOME} overlaps the office (${OFFICE}).`)
    expect(await hire(sim, OFFICE, 'office-repo')).toBe(`${OFFICE} overlaps the office (${OFFICE}).`)
    await nothingMade(sim)
  })

  test('something lies where the copy would go: it is named, not taken over', async () => {
    const sim = await simOf()

    sim.sys.files.set(`${tree('orders')}/left-over.txt`, 'from an office that was here before')
    expect(await hire(sim, '/code/orders')).toBe(`${tree('orders')} exists already: remove it, then hire`)
    expect(sim.crew().members).toEqual([])
    expect(below(sim, `${OFFICE}/members`)).toEqual(['orders/repo/left-over.txt'])
    expect(sim.git.asked.filter(words => words.startsWith('worktree'))).toEqual([])
  })

  test('git fails while it makes the copy: its first error line, what it made is removed, and the next try goes through', async () => {
    const sim = await simOf()

    sim.git.script('worktree add', { code: 128, stdout: '', stderr: `Preparing worktree (new branch 'crew/orders/_home')\nfatal: could not create leading directories of '${tree('orders')}/.git': Filename too long\n` })
    expect(await hire(sim, '/code/orders')).toBe(`fatal: could not create leading directories of '${tree('orders')}/.git': Filename too long`)
    expect(sim.git.asked.slice(-2)).toEqual([`worktree remove --force --force ${tree('orders')}`, 'branch -D crew/orders/_home'])
    expect(sim.crew().members).toEqual([])
    expect(await sim.sent('office')).toEqual([])
    expect(await hire(sim, '/code/orders')).toBe('hired orders · sonnet·medium')
  })

  test('the checkout runs out of time: the worktree and its branch are taken away again; the files it had written are named at the next try, not taken over', async () => {
    const sim = await simOf()

    sim.git.cutOff = true
    expect(await hire(sim, '/code/orders')).toBe('the command was still running after 600000 ms')
    expect(sim.git.asked.slice(-2)).toEqual([`worktree remove --force --force ${tree('orders')}`, 'branch -D crew/orders/_home'])
    expect([...sim.git.repo('/code/orders').trees.keys()]).toEqual(['/code/orders'])
    expect([...sim.git.repo('/code/orders').branches]).toEqual(['main'])
    expect(sim.crew().members).toEqual([])
    expect(await sim.sent('office')).toEqual([])
    // Git leaves what the cut-off checkout had written (recorded: "Directory not empty").
    expect(below(sim, tree('orders'))).toEqual(['.git', 'go.mod'])
    expect(await hire(sim, '/code/orders')).toBe(`${tree('orders')} exists already: remove it, then hire`)
    for (const path of [...sim.sys.files.keys()]) if (path.startsWith(`${tree('orders')}/`)) sim.sys.files.delete(path)
    expect(await hire(sim, '/code/orders')).toBe('hired orders · sonnet·medium')
  })
})

describe('nothing that can wait runs under the office’s mutex (design E24)', () => {
  test('while a checkout runs the office answers other commands and goes on with its cycle', async () => {
    const sim = await simOf({ members: ['payments'] })
    const checkout = latch()

    sim.knobs.gitGate = command => (command.includes('worktree add') ? checkout.opened : undefined)

    const hiring = hire(sim, '/code/orders')

    await sim.until(() => sim.git.asked.includes('worktree list --porcelain -z'), 'the hire has reached the checkout')
    // The boss's commands are answered, and a cycle runs: nobody waits behind git.
    expect(await sim.office.pause('payments', true)).toBe('payments: paused')
    expect(await sim.office.pause('payments', false)).toBe('payments: resumed')
    await sim.tick(11_000)
    expect((sim.sys.store.get(`office:${OFFICE}`) as { beat: number }).beat).toBe(sim.sys.clock.now)
    expect(sim.crew().members.map(one => one.name)).toEqual(['payments'])

    checkout.open()
    expect(await hiring).toBe('hired orders · sonnet·medium')
    expect(sim.crew().members.map(one => one.name)).toEqual(['payments', 'orders'])
  })

  test('the roster is asked again when the copy is there: a name that was taken while git worked is refused, and the copy is removed again', async () => {
    const sim = await simOf()
    const checkout = latch()

    sim.knobs.gitGate = command => (command.includes('worktree add') ? checkout.opened : undefined)

    const hiring = hire(sim, '/code/orders')

    await sim.until(() => sim.git.asked.includes('worktree list --porcelain -z'), 'the hire has reached the checkout')
    expect(await sim.office.hire({ custom: true, name: 'orders', job: 'Keep the order book.', cwd: HOME })).toBe('hired orders · sonnet·medium')
    checkout.open()
    expect(await hiring).toBe('"orders" is already on the crew.')
    expect(sim.git.asked.slice(-2)).toEqual([`worktree remove --force --force ${tree('orders')}`, 'branch -D crew/orders/_home'])
    expect(sim.crew().members.map(one => [one.name, one.kind])).toEqual([['orders', 'custom']])
    // The desk of the member that got the name is untouched.
    expect(below(sim, dir('orders'))).toEqual(['JOB.md'])
    await sim.settle()
  })
})

describe('no step that asks git or copies a file runs under the office’s mutex (design E24: steps 1, 3, 5 and 7; E27)', () => {
  for (const words of ['rev-parse --path-format=absolute --show-toplevel', 'cat-file', 'symbolic-ref', 'worktree list', 'worktree add', 'rev-parse --is-inside-work-tree', 'ls-files', 'status --porcelain', 'for-each-ref']) {
    test(`a hire: while "git ${words}" is out, the office answers a command`, async () => {
      const sim = await simOf({ members: ['payments'] })
      const git = held(sim, words)
      const hiring = hire(sim, '/code/orders')

      await sim.until(git.reached, `the hire has reached ${words}`)
      expect(await sim.office.pause('payments', true)).toBe('payments: paused')
      git.go()
      expect(await hiring).toBe('hired orders · sonnet·medium')
      await sim.settle()
    })
  }

  for (const words of ['worktree list', 'worktree remove', 'rev-parse --verify', 'worktree add', 'rev-parse --is-inside-work-tree', 'ls-files', 'cp -p']) {
    test(`/crew run making a copy again: while "${words}" is out, the office answers a command`, async () => {
      const sim = await simOf({ members: ['payments'] })

      sim.sys.files.set('/code/orders/.env', 'KEY=1\n')
      sim.git.repo('/code/orders', { untracked: ['.env'] })
      sim.script('orders', onboards)
      await hire(sim, '/code/orders')
      await sim.settle()
      expect(await sim.office.bring('orders', '.env')).toBe('orders: brought .env')
      drop(sim, tree('orders'))

      const step = held(sim, words)
      const running = sim.office.run('orders')

      await sim.until(step.reached, `the run has reached ${words}`)
      expect(await sim.office.pause('payments', true)).toBe('payments: paused')
      step.go()
      expect(await running).toBe('orders: nothing waiting')
      await sim.settle()
    })
  }

  for (const words of ['ls-files -z --others', 'ls-files -z --', 'mkdir -p', 'cp -p']) {
    test(`/crew bring: while "${words}" is out, the office answers a command`, async () => {
      const sim = await simOf({ members: ['payments'] })

      sim.sys.files.set('/code/orders/.env', 'KEY=1\n')
      sim.git.repo('/code/orders', { untracked: ['.env'] })
      sim.script('orders', onboards)
      await hire(sim, '/code/orders')
      await sim.settle()

      const step = held(sim, words)
      const bringing = sim.office.bring('orders', words.includes('--others') ? '' : '.env')

      await sim.until(step.reached, `the bring has reached ${words}`)
      expect(await sim.office.pause('payments', true)).toBe('payments: paused')
      step.go()
      expect(await bringing).toBe(words.includes('--others') ? 'orders · not in its copy: .env' : 'orders: brought .env')
      await sim.settle()
    })
  }

  test('the look at the copies at an office’s start: while it is out, the office answers a command', async () => {
    const sim = await simOf({ members: ['payments'] })

    sim.script('orders', onboards)
    await hire(sim, '/code/orders')
    await sim.settle()

    const look = held(sim, 'worktree list')

    await sim.restart('next-session')
    expect(look.reached()).toBe(true)
    expect(await sim.office.pause('payments', true)).toBe('payments: paused')
    look.go()
    await sim.settle()
  })
})

// The wiring stops an office and seats a new one in the same process whenever the manager's seat is taken again
// (`/crew open` typed again, a conversation left and resumed). What the stopped one still has out with git comes back
// to it minutes later.
describe('an office that was stopped changes nothing more (PROTOCOL 1: one office holds the books)', () => {
  test('a hire whose checkout outlives its office: the roster and the books stay as the next office keeps them, and the copy is taken away again', async () => {
    const sim = await simOf({ members: ['payments'] })
    const checkout = held(sim, 'worktree add')
    const hiring = hire(sim, '/code/orders')

    await sim.until(checkout.reached, 'the hire has reached the checkout')
    await sim.restart()
    sim.script('payments', builds)
    await order(sim, 'payments')

    const kept = [sim.paths.crew, sim.paths.crewBak, sim.paths.hostFile].map(path => sim.sys.files.get(path))

    checkout.go()
    expect(await hiring).toBe('the office is not ready')
    await sim.rest()
    expect([sim.paths.crew, sim.paths.crewBak, sim.paths.hostFile].map(path => sim.sys.files.get(path))).toEqual(kept)
    expect(sim.crew().members.map(one => one.name)).toEqual(['payments'])
    expect(await sim.sent('office')).toEqual([])
    // The copy is nobody's: it goes, with its branch.
    expect(sim.git.asked.slice(-2)).toEqual([`worktree remove --force --force ${tree('orders')}`, 'branch -D crew/orders/_home'])
    expect(below(sim, `${OFFICE}/members`)).toEqual([])
    // And the office that runs can hire it.
    expect(await hire(sim, '/code/orders')).toBe('hired orders · sonnet·medium')
    await sim.settle()
  })

  test('a look at the copies that comes back to an office that was stopped: it holds nobody, says nothing and writes nothing', async () => {
    const sim = await simOf()
    const first = latch()
    let looks = 0

    sim.script('orders', onboards)
    await hire(sim, '/code/orders')
    await sim.settle()
    drop(sim, tree('orders'))
    // The first look from here on is the one of the office that will be stopped; the next office's goes through.
    sim.knobs.gitGate = command => (command.includes('worktree list') && looks++ === 0 ? first.opened : undefined)
    await sim.restart()

    const stopped = sim.shown

    await sim.restart()
    expect(sim.host().seats.orders?.hold).toBe(`copy gone: ${tree('orders')}`)
    expect(sim.shown.toasts).toEqual([`orders cannot run: copy gone: ${tree('orders')}`])
    await order(sim, 'orders')
    expect(sim.pending('orders')).toEqual(['m1'])

    const books = sim.sys.files.get(sim.paths.hostFile)

    first.open()
    await sim.rest()
    expect(sim.sys.files.get(sim.paths.hostFile)).toBe(books)
    expect(stopped.toasts).toEqual([])
    expect(sim.pending('orders')).toEqual(['m1'])
  })

  test('/crew bring and /crew run that come back to an office that was stopped answer that it is not ready', async () => {
    const sim = await simOf()

    sim.sys.files.set('/code/orders/.env', 'KEY=1\n')
    sim.git.repo('/code/orders', { untracked: ['.env'] })
    sim.script('orders', onboards)
    await hire(sim, '/code/orders')
    await sim.settle()

    const copy = held(sim, 'cp -p')
    const bringing = sim.office.bring('orders', '.env')

    await sim.until(copy.reached, 'the bring has reached the copy')

    const old = sim.office

    await sim.restart()
    copy.go()
    expect(await bringing).toBe('the office is not ready')
    expect(await old.run('orders')).toBe('the office is not ready')
    expect(sim.member('orders').bring).toEqual([])
    expect(stored(sim).members[0]?.bring).toEqual([])
    // And it starts nothing of its own: a copy that is gone is the next office's to make again.
    drop(sim, tree('orders'))

    const asked = sim.git.asked.length

    expect(await old.run('orders')).toBe('the office is not ready')
    expect(sim.git.asked.slice(asked)).toEqual([])
    expect(below(sim, tree('orders'))).toEqual([])
  })
})

describe('an action that asks git never rejects (docs/HOST.md: every action answers one line)', () => {
  test('the machine fails in a way nobody foresaw: hire, bring and run answer "failed: <why>" and the office goes on', async () => {
    const sim = await simOf()

    await hire(sim, '/code/orders')
    await sim.settle()
    sim.knobs.gitGate = () => Promise.reject(new Error('the disk went away'))
    expect(await hire(sim, '/code/payments')).toBe('failed: the disk went away')
    expect(await sim.office.bring('orders', '')).toBe('failed: the disk went away')
    for (const path of [...sim.sys.files.keys()]) if (path.startsWith(`${tree('orders')}/`)) sim.sys.files.delete(path)
    expect(await sim.office.run('orders')).toBe('failed: the disk went away')
    sim.knobs.gitGate = undefined
    expect(await hire(sim, '/code/payments')).toBe('hired payments · sonnet·medium')
    expect(await sim.office.run('orders')).toBe('orders: nothing waiting')
    await sim.settle()
  })
})

describe('one copy is made for one name at a time', () => {
  test('the same folder hired twice in one moment (the hire box pressed twice): one hire, one copy, and it is still there', async () => {
    const sim = await simOf()
    const answers = await Promise.all([hire(sim, '/code/orders'), hire(sim, '/code/orders')])

    expect(answers).toEqual(['hired orders · sonnet·medium', 'orders is being hired'])
    expect(sim.git.asked.filter(words => words.startsWith('worktree add'))).toHaveLength(1)
    expect(sim.git.asked.filter(words => words.startsWith('worktree remove'))).toEqual([])
    expect(below(sim, tree('orders'))).toEqual(['.git', 'go.mod'])
    expect(sim.crew().members.map(one => one.name)).toEqual(['orders'])
    // When the first is through, the name is on the crew and the folder taken: the usual refusal.
    expect(await hire(sim, '/code/orders')).toBe('/code/orders overlaps what orders owns (/code/orders).')
    await sim.settle()
  })

  test('/crew run pressed twice on a member whose copy is gone: the copy is made once', async () => {
    const sim = await simOf()

    await hire(sim, '/code/orders')
    await sim.settle()
    for (const path of [...sim.sys.files.keys()]) if (path.startsWith(`${tree('orders')}/`)) sim.sys.files.delete(path)

    const answers = await Promise.all([sim.office.run('orders'), sim.office.run('orders')])

    expect(answers.filter(text => text === 'orders: its copy is being made')).toHaveLength(1)
    expect(answers.filter(text => text.startsWith('orders: running') || text.startsWith('orders: nothing waiting'))).toHaveLength(1)
    expect(sim.git.asked.filter(words => words.startsWith('worktree add'))).toHaveLength(2)
    // One clean-up, of what git still knew of the copy that was deleted; nothing of the new copy is taken away.
    expect(sim.git.asked.filter(words => words.startsWith('worktree remove'))).toEqual([`worktree remove --force --force ${tree('orders')}`])
    expect(sim.git.asked.indexOf(`worktree remove --force --force ${tree('orders')}`)).toBeLessThan(sim.git.asked.lastIndexOf(`worktree add ${tree('orders')} crew/orders/_home`))
    expect(below(sim, tree('orders'))).toEqual(['.git', 'go.mod'])
    await sim.settle()
  })
})

describe('a fire takes the member’s copy with it (PROTOCOL 20; what else goes: tests/office-remove.test.ts)', () => {
  test('its folder, what the boss’s repository lists of it and the branch that held nothing of its own; the boss’s own folder is as it was', async () => {
    const sim = await simOf()
    const repo = sim.git.repo('/code/orders')
    const his = below(sim, '/code/orders')

    sim.script('orders', onboards)
    await hire(sim, '/code/orders')
    await sim.settle()
    expect([[...repo.trees.keys()], [...repo.branches]]).toEqual([['/code/orders', tree('orders')], ['main', 'crew/orders/_home']])

    expect(await fire(sim.office, 'orders')).toBe('orders was let go · its files are deleted')
    expect(below(sim, dir('orders'))).toEqual([])
    expect([[...repo.trees.keys()], [...repo.branches]]).toEqual([['/code/orders'], ['main']])
    expect(below(sim, '/code/orders')).toEqual(his)
    expect(sim.crew().members).toEqual([])
    // Git deletes no folder: the copy is off its place before git is asked to forget it. What was moved goes first, then its note.
    expect(sim.git.ran.filter(argv => argv.includes('remove') || argv[0] === 'mv' || argv[0] === 'rm').map(argv => argv.slice(0, 1).concat(argv.includes('remove') ? ['remove'] : []))).toEqual([['mv'], ['git', 'remove'], ['rm'], ['rm']])
  })

  test('a repository in a folder with a space in its name; a member that works in place, or at a desk, has no copy', async () => {
    const sim = await simOf({ members: ['payments'] })

    sim.sys.files.set('/code/my shop/go.mod', 'module shop\n')

    const repo = sim.git.repo('/code/my shop')

    expect(await hire(sim, '/code/my shop')).toBe('hired my-shop · sonnet·medium')
    // It is still being onboarded: its run is ended first.
    expect(await fire(sim.office, 'my-shop')).toBe('my-shop was let go · its files are deleted')
    expect([...repo.trees.keys()]).toEqual(['/code/my shop'])
    expect(await fire(sim.office, 'payments')).toBe('payments was let go · its files are deleted · its conversation stays with yours of /code/payments')
    expect(below(sim, '/code/payments')).toEqual(['go.mod'])
    await sim.office.hire({ custom: true, name: 'backlog', job: 'Keep the backlog.', cwd: HOME })
    expect(await fire(sim.office, 'backlog')).toBe('backlog was let go · its files are deleted')
    expect([below(sim, `${OFFICE}/members`), below(sim, `${OFFICE}/desks`)]).toEqual([[], []])
    await sim.settle()
  })
})

describe('the check of the copies at an office’s start, and /crew run making a copy again (design E24)', () => {
  /** An office with `orders` hired into a copy and onboarded, and one file brought into the copy. */
  async function hired(): Promise<Sim> {
    const sim = await simOf()

    sim.script('orders', onboards)
    await hire(sim, '/code/orders')
    await sim.settle()
    sim.sys.files.set('/code/orders/.env', 'KEY=1\n')
    sim.git.repo('/code/orders', { untracked: ['.env'] })

    return sim
  }

  test('each repo is asked once which copies it knows; a copy that is there holds nobody', async () => {
    const sim = await simOf()

    shop(sim)
    for (const name of ['catalog', 'payments', 'orders']) sim.script(name, onboards)
    await hire(sim, '/code/shop/services/catalog')
    await hire(sim, '/code/shop/services/payments')
    await hire(sim, '/code/orders')
    await sim.settle()

    const before = sim.git.ran.length

    await sim.restart('next-session')
    expect(copyRuns(sim, before)).toEqual([
      ['git', '-C', '/code/shop', 'worktree', 'list', '--porcelain', '-z'],
      ['git', '-C', '/code/orders', 'worktree', 'list', '--porcelain', '-z'],
    ])
    expect(sim.crew().members.map(one => sim.host().seats[one.name]?.hold)).toEqual([undefined, undefined, undefined])
    expect(sim.shown.toasts).toEqual([])
  })

  test('an office whose members all work in place asks git nothing about copies', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    await sim.restart('next-session')
    expect(copyRuns(sim)).toEqual([])
  })

  test('a copy that is gone: the member is held ("needs you", "copy gone: <path>") and nothing is started for it', async () => {
    const sim = await hired()

    drop(sim, tree('orders'))
    await sim.restart('next-session')
    expect(sim.host().seats.orders?.hold).toBe(`copy gone: ${tree('orders')}`)
    expect(sim.row('orders')).toMatchObject({ phase: 'needs you', note: `copy gone: ${tree('orders')}` })
    expect(sim.shown.toasts).toEqual([`orders cannot run: copy gone: ${tree('orders')}`])

    const runs = sim.sys.spawned.length

    await sim.boss(async manager => {
      await manager.work({ action: 'open', title: 'checkout' })
      await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the orders part.' })
    })
    expect(sim.pending('orders')).toEqual(['m1'])
    expect(sim.sys.spawned.length).toBe(runs)
  })

  test('/crew run on such a member makes the copy again when the repo answers: on its own branch, with every brought file; the hold is lifted and its mail runs', async () => {
    const sim = await hired()

    expect(await sim.office.bring('orders', '.env')).toBe('orders: brought .env')
    await sim.settle()
    drop(sim, tree('orders'))
    await sim.restart('next-session')
    await sim.boss(async manager => {
      await manager.work({ action: 'open', title: 'checkout' })
      await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the orders part.' })
    })

    const asked = sim.git.ran.length

    sim.script('orders', async run => void (await run.send({ kind: 'report', status: 'done', text: 'Built.' })))
    expect(await sim.office.run('orders')).toBe('orders: running')
    expect(sim.git.ran.slice(asked)).toEqual([
      ['git', '-C', '/code/orders', 'worktree', 'list', '--porcelain', '-z'],
      // What git still knows at the path is taken away by its own path; nothing is pruned.
      ['git', '-C', '/code/orders', 'worktree', 'remove', '--force', '--force', tree('orders')],
      ['git', '-C', '/code/orders', 'rev-parse', '--verify', '--quiet', 'refs/heads/crew/orders/_home'],
      ['git', '-C', '/code/orders', '-c', 'core.longpaths=true', '-c', 'core.fsmonitor=false', 'worktree', 'add', tree('orders'), 'crew/orders/_home'],
      ['git', '-C', tree('orders'), 'rev-parse', '--is-inside-work-tree'],
      ['git', '-C', '/code/orders', '-c', 'core.fsmonitor=false', '--literal-pathspecs', 'ls-files', '-z', '--', '.env'],
      ['mkdir', '-p', tree('orders')],
      ['cp', '-p', '/code/orders/.env', `${tree('orders')}/.env`],
    ])
    expect(below(sim, tree('orders'))).toEqual(['.env', '.git', 'go.mod'])
    expect(sim.host().seats.orders?.hold).toBeUndefined()
    await sim.settle()
    expect(sim.woke('orders').at(-1)).toBe('m1')
    expect(sim.sys.spawned.at(-1)?.cwd).toBe(tree('orders'))
    expect(sim.row('orders').phase).toBe('idle')
  })

  test('/crew run on such a member at its spend limit: the limit is the answer before git is asked anything; after the raise the copy is made and the missing file is named', async () => {
    const sim = await hired()

    await sim.office.bring('orders', '.env')
    await sim.settle()
    drop(sim, tree('orders'))
    sim.sys.files.delete('/code/orders/.env')
    await sim.restart('next-session')
    // The onboarding run cost a cent.
    expect(await sim.office.limit('orders', '0.01')).toBe('orders: limit $0.01 a month · $0.01 spent, still stopped')

    const asked = sim.git.ran.length

    expect(await sim.office.run('orders')).toBe('orders: limit reached ($0.01). Raise it: /crew limit orders <usd>')
    expect(sim.git.ran.slice(asked)).toEqual([])
    expect(sim.host().seats.orders?.hold).toBe(`copy gone: ${tree('orders')}`)

    expect(await sim.office.limit('orders', 'none')).toBe('orders: no limit')
    expect(await sim.office.run('orders')).toBe('orders: nothing waiting · not brought: .env')
    expect(sim.host().seats.orders?.hold).toBeUndefined()
  })

  test('a brought file that is no longer in his folder is named; the copy is made all the same', async () => {
    const sim = await hired()

    await sim.office.bring('orders', '.env')
    await sim.settle()
    drop(sim, tree('orders'))
    sim.sys.files.delete('/code/orders/.env')
    await sim.restart('next-session')
    expect(await sim.office.run('orders')).toBe('orders: nothing waiting · not brought: .env')
    expect(below(sim, tree('orders'))).toEqual(['.git', 'go.mod'])
    expect(sim.host().seats.orders?.hold).toBeUndefined()
  })

  test('a repo that cannot be asked: "repo moved or gone: <source>"; /crew run says the same while it stays so, and the hold stays', async () => {
    const sim = await hired()

    drop(sim, '/code/orders')
    await sim.restart('next-session')
    expect(sim.row('orders')).toMatchObject({ phase: 'needs you', note: 'repo moved or gone: /code/orders' })
    // The office's own fetch of that repository failed for the same reason, and says so once in its own line.
    expect(sim.shown.toasts.sort()).toEqual(["/code/orders: fetch failed: fatal: cannot change to '/code/orders': No such file or directory", 'orders cannot run: repo moved or gone: /code/orders'])
    expect(await sim.office.run('orders')).toBe('orders: repo moved or gone: /code/orders')
    expect(sim.host().seats.orders?.hold).toBe('repo moved or gone: /code/orders')
    expect(sim.git.asked.filter(words => words.startsWith('worktree add'))).toHaveLength(1)
  })

  test('git fails while /crew run makes the copy again: its first error line is the answer, and the member stays held', async () => {
    const sim = await hired()

    drop(sim, tree('orders'))
    await sim.restart('next-session')
    sim.git.script('worktree add', { code: 128, stdout: '', stderr: "Preparing worktree (resetting branch 'crew/orders/_home'; was at fef4adb)\nfatal: could not create work tree dir: Permission denied\n" })
    expect(await sim.office.run('orders')).toBe('fatal: could not create work tree dir: Permission denied')
    expect(sim.host().seats.orders?.hold).toBe(`copy gone: ${tree('orders')}`)
    expect(sim.row('orders').phase).toBe('needs you')
    // The next press goes through.
    expect(await sim.office.run('orders')).toBe('orders: nothing waiting')
    expect(sim.host().seats.orders?.hold).toBeUndefined()
  })

  test('the look at the copies breaks in a way nobody foresaw: it is logged, nobody is held for it, and the members are started all the same', async () => {
    const sim = await hired()

    sim.knobs.gitGate = command => (command.includes('worktree list') ? Promise.reject(new Error('the disk went away')) : undefined)
    await sim.restart('next-session')
    expect(sim.sys.logs.some(line => line.includes('the copies could not be checked: Error: the disk went away'))).toBe(true)
    expect(sim.host().seats.orders?.hold).toBeUndefined()

    const runs = sim.sys.spawned.length

    sim.script('orders', async run => void (await run.send({ kind: 'report', status: 'done', text: 'Built.' })))
    await sim.boss(async manager => {
      await manager.work({ action: 'open', title: 'checkout' })
      await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the orders part.' })
    })
    expect(sim.sys.spawned.length).toBe(runs + 1)
  })

  test('a folder that is there and that its repo has forgotten (the office was moved, and he pruned): held, and /crew run names it instead of taking it over', async () => {
    const sim = await hired()

    // His repo has lost track of the copy, which is still on disk: nothing is left there to relink it to.
    sim.git.repo('/code/orders').trees.delete(tree('orders'))
    await sim.restart('next-session')
    expect(sim.host().seats.orders?.hold).toBe(`copy gone: ${tree('orders')}`)

    const asked = sim.git.asked.length

    expect(await sim.office.run('orders')).toBe(`${tree('orders')} exists already: remove it, then /crew run orders`)
    // Nothing was pruned and nothing was added: the folder may hold work that is not committed. Git was asked what
    // it knows, and the folder whether it is still a working tree of that repo (it is not).
    expect(sim.git.asked.slice(asked)).toEqual(['worktree list --porcelain -z', 'rev-parse --path-format=absolute --git-common-dir'])
    expect(sim.host().seats.orders?.hold).toBe(`copy gone: ${tree('orders')}`)
    expect(below(sim, tree('orders'))).toEqual(['.git', 'go.mod'])
  })

  test('a copy that is back by the next start (he repaired it himself) is let go again', async () => {
    const sim = await hired()

    sim.git.script('worktree list', { code: 128, stdout: '', stderr: 'fatal: not a git repository\n' })
    await sim.restart('next-session')
    expect(sim.host().seats.orders?.hold).toBe('repo moved or gone: /code/orders')
    await sim.restart('third-session')
    expect(sim.host().seats.orders?.hold).toBeUndefined()
    expect(sim.row('orders').phase).toBe('idle')
    // And /crew run, typed while the hold stands, finds the copy listed and makes nothing.
    sim.git.script('worktree list', { code: 128, stdout: '', stderr: 'fatal: not a git repository\n' })
    await sim.restart('fourth-session')

    const asked = sim.git.asked.length

    expect(await sim.office.run('orders')).toBe('orders: nothing waiting')
    expect(sim.git.asked.slice(asked)).toEqual(['worktree list --porcelain -z'])
    expect(sim.host().seats.orders?.hold).toBeUndefined()
  })

  test('until the look at the copies is back, no member that works in one is started', async () => {
    const sim = await hired()
    const look = latch()

    sim.knobs.gitGate = command => (command.includes('worktree list') ? look.opened : undefined)
    await sim.restart('next-session')

    const runs = sim.sys.spawned.length

    sim.script('orders', async run => void (await run.send({ kind: 'report', status: 'done', text: 'Built.' })))
    await sim.boss(async manager => {
      await manager.work({ action: 'open', title: 'checkout' })
      await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the orders part.' })
    })
    // Its mail waits: the folder its run would start in may be gone.
    expect(sim.pending('orders')).toEqual(['m1'])
    expect(sim.row('orders').phase).toBe('queued')
    expect(sim.sys.spawned.length).toBe(runs)

    look.open()
    await sim.settle()
    expect(sim.sys.spawned.length).toBe(runs + 1)
    expect(sim.sys.spawned.at(-1)?.cwd).toBe(tree('orders'))
    expect(sim.woke('orders').at(-1)).toBe('m1')
  })

  test('the look holds back only members that work in a copy, and is made once however many looks the office takes meanwhile', async () => {
    const sim = await simOf({ members: ['payments'] })
    const look = latch()

    sim.script('orders', onboards)
    await hire(sim, '/code/orders')
    await sim.settle()
    sim.knobs.gitGate = command => (command.includes('worktree list') ? look.opened : undefined)

    const asked = sim.git.asked.length

    await sim.restart('next-session')

    const runs = sim.sys.spawned.length

    sim.script('payments', builds)
    await order(sim, 'payments')
    await sim.tick(11_000)
    await sim.tick(11_000)
    // The member that works in its own repo did not wait for git.
    expect(sim.sys.spawned.length).toBe(runs + 1)
    expect(sim.sys.spawned.at(-1)?.cwd).toBe('/code/payments')
    look.open()
    await sim.settle()
    expect(sim.git.asked.slice(asked).filter(words => words.startsWith('worktree list'))).toHaveLength(1)
  })

  test('a hold of another kind is not the look’s to lift: a member held because its run could not start stays held, though its copy is fine', async () => {
    const sim = await hired()

    await editBooks(sim, 'orders', { hold: 'cannot start: spawn claude ENOENT', attempts: 3 })
    await sim.restart('next-session')
    expect(sim.host().seats.orders?.hold).toBe('cannot start: spawn claude ENOENT')
    expect(sim.row('orders').phase).toBe('needs you')
  })

  test('a hold whose reason changes from one start to the next is said again', async () => {
    const sim = await hired()

    sim.git.script('worktree list', { code: 128, stdout: '', stderr: 'fatal: not a git repository\n' })
    await sim.restart('second')
    expect(sim.shown.toasts).toEqual(['orders cannot run: repo moved or gone: /code/orders'])
    drop(sim, tree('orders'))
    await sim.restart('third')
    expect(sim.host().seats.orders?.hold).toBe(`copy gone: ${tree('orders')}`)
    expect(sim.shown.toasts).toEqual([`orders cannot run: copy gone: ${tree('orders')}`])
    // The same reason at the next start is not said a second time.
    await sim.restart('fourth')
    expect(sim.shown.toasts).toEqual([])
  })

  test('a member that was let go while the look was out gets no seat and no hold from it', async () => {
    const sim = await hired()
    const look = held(sim, 'worktree list')

    drop(sim, tree('orders'))
    await sim.restart('next-session')
    expect(await fire(sim.office, 'orders')).toContain('orders was let go')
    look.go()
    await sim.settle()
    expect(sim.host().seats.orders?.hold).toBeUndefined()
    expect(sim.shown.toasts.filter(line => line.includes('cannot run'))).toEqual([])
  })

  test('/crew run on a member whose copy is fine asks git nothing', async () => {
    const sim = await hired()
    const asked = sim.git.asked.length

    expect(await sim.office.run('orders')).toBe('orders: nothing waiting')
    expect(sim.git.asked.slice(asked)).toEqual([])
  })

  test('a member that owns one path of a repo: its path is looked for in the new copy, and a brought file lands in that path of it', async () => {
    const sim = await simOf()

    shop(sim, { untracked: ['services/catalog/.env'] })
    sim.sys.files.set('/code/shop/services/catalog/.env', 'KEY=1\n')
    sim.script('catalog', onboards)
    await hire(sim, '/code/shop/services/catalog')
    await sim.settle()
    expect(await sim.office.bring('catalog', '.env')).toBe('catalog: brought .env')
    drop(sim, tree('catalog'))
    await sim.restart('next-session')

    const ran = sim.git.ran.length

    expect(await sim.office.run('catalog')).toBe('catalog: nothing waiting')
    expect(sim.git.ran.slice(ran).slice(-4)).toEqual([
      ['git', '-C', `${tree('catalog')}/services/catalog`, 'rev-parse', '--is-inside-work-tree'],
      ['git', '-C', '/code/shop/services/catalog', '-c', 'core.fsmonitor=false', '--literal-pathspecs', 'ls-files', '-z', '--', '.env'],
      ['mkdir', '-p', `${tree('catalog')}/services/catalog`],
      ['cp', '-p', '/code/shop/services/catalog/.env', `${tree('catalog')}/services/catalog/.env`],
    ])
    expect(sim.sys.files.get(`${tree('catalog')}/services/catalog/.env`)).toBe('KEY=1\n')
    expect(sim.sys.files.has(`${tree('catalog')}/.env`)).toBe(false)
  })

  // Recorded: his folder on a branch without the path, `worktree add -B … HEAD` there, and the path is not in the copy.
  test('his own folder has since moved to a branch without the member’s path: the copy is made again from the member’s own branch, which holds it', async () => {
    const sim = await simOf()

    shop(sim)
    sim.script('catalog', onboards)
    expect(await hire(sim, '/code/shop/services/catalog')).toBe('hired catalog · sonnet·medium')
    await sim.settle()
    drop(sim, tree('catalog'))
    drop(sim, '/code/shop/services/catalog')
    await sim.restart('next-session')
    expect(sim.host().seats.catalog?.hold).toBe(`copy gone: ${tree('catalog')}`)
    expect(await sim.office.run('catalog')).toBe('catalog: nothing waiting')
    expect(sim.git.asked.at(-2)).toBe(`worktree add ${tree('catalog')} crew/catalog/_home`)
    expect(sim.sys.files.get(`${tree('catalog')}/services/catalog/main.go`)).toBe('package catalog\n')
    expect(sim.host().seats.catalog?.hold).toBeUndefined()
    // The member's branch was never deleted on the way.
    expect(sim.git.asked.filter(words => words.startsWith('branch -D'))).toEqual([])
  })

  test('a brought file that git tracks by now is left and named: the rules of a bring hold when a copy is made again', async () => {
    const sim = await hired()

    expect(await sim.office.bring('orders', '.env')).toBe('orders: brought .env')
    await sim.settle()
    drop(sim, tree('orders'))
    // He committed the file since.
    sim.git.repo('/code/orders', { untracked: [] })
    await sim.restart('next-session')

    const copied = sim.git.ran.filter(argv => argv[0] === 'cp').length

    expect(await sim.office.run('orders')).toBe('orders: nothing waiting · not brought: .env')
    expect(sim.git.ran.filter(argv => argv[0] === 'cp').length).toBe(copied)
  })

  test('git does not answer in time at a start: nobody is held for it, and it is logged', async () => {
    const sim = await hired()

    sim.git.script('worktree list', SLOW)
    await sim.restart('next-session')
    expect(sim.host().seats.orders?.hold).toBeUndefined()
    expect(sim.shown.toasts).toEqual([])
    expect(sim.sys.logs.some(line => line.includes('the copy of orders could not be checked: the command was still running after 30000 ms'))).toBe(true)
    // A hold that stood before is not lifted by a look that saw nothing.
    await editBooks(sim, 'orders', { hold: `copy gone: ${tree('orders')}` })
    sim.git.script('worktree list', SLOW)
    await sim.restart('third-session')
    expect(sim.host().seats.orders?.hold).toBe(`copy gone: ${tree('orders')}`)
  })

  test('/crew run while git does not run: the answer says why (slow, or not there), and the hold stays', async () => {
    const sim = await hired()

    drop(sim, tree('orders'))
    await sim.restart('next-session')
    sim.git.script('worktree list', SLOW)
    expect(await sim.office.run('orders')).toBe('the command was still running after 30000 ms')
    sim.git.missing = true
    expect(await sim.office.run('orders')).toBe('git was not found: install Git for Windows or put it on PATH')
    expect(sim.host().seats.orders?.hold).toBe(`copy gone: ${tree('orders')}`)
    sim.git.missing = false
    expect(await sim.office.run('orders')).toBe('orders: nothing waiting')
    expect(sim.host().seats.orders?.hold).toBeUndefined()
  })
})

// Recorded: while `git worktree add` runs, and after it is killed, his repo lists the worktree with the line `locked
// initializing`, and most of its files are not on disk yet.
describe('a copy that is not whole is not worked in (design E24; section 10: a half-made worktree is refused and named)', () => {
  async function hired(): Promise<Sim> {
    const sim = await simOf()

    sim.script('orders', onboards)
    await hire(sim, '/code/orders')
    await sim.settle()

    return sim
  }

  test('a checkout that was cut off and never cleaned up (the terminal was closed on it): the member stays held at the next start, and /crew run names the folder', async () => {
    const sim = await hired()

    drop(sim, tree('orders'))
    await sim.restart('second')
    expect(sim.host().seats.orders?.hold).toBe(`copy gone: ${tree('orders')}`)
    // What a killed `git worktree add` leaves when nothing cleans up after it.
    sim.git.exec(['git', '-C', '/code/orders', 'worktree', 'remove', '--force', '--force', tree('orders')])
    sim.git.cutOff = true
    sim.git.exec(['git', '-C', '/code/orders', '-c', 'core.longpaths=true', 'worktree', 'add', tree('orders'), 'crew/orders/_home'])
    expect([...sim.git.repo('/code/orders').locked]).toEqual([tree('orders')])
    expect(below(sim, tree('orders'))).toEqual(['.git', 'go.mod'])
    await sim.restart('third')
    expect(sim.host().seats.orders?.hold).toBe(`copy gone: ${tree('orders')}`)

    const runs = sim.sys.spawned.length

    sim.script('orders', builds)
    await order(sim, 'orders')
    expect(sim.sys.spawned.length).toBe(runs)
    expect(await sim.office.run('orders')).toBe(`${tree('orders')} exists already: remove it, then /crew run orders`)
    expect(sim.host().seats.orders?.hold).toBe(`copy gone: ${tree('orders')}`)
    expect(sim.sys.spawned.length).toBe(runs)
    // Once he has removed the folder, the next press takes the locked entry away and makes the copy.
    drop(sim, tree('orders'))
    expect(await sim.office.run('orders')).toBe('orders: running')
    await sim.settle()
    expect(sim.woke('orders').at(-1)).toBe('m1')
    expect(sim.sys.spawned.at(-1)?.cwd).toBe(tree('orders'))
  })

  test('/crew run pressed again while the first press is still at work: "its copy is being made", and the hold stays until the copy is whole', async () => {
    const sim = await hired()

    drop(sim, tree('orders'))
    await sim.restart('second')
    sim.script('orders', builds)
    await order(sim, 'orders')

    const runs = sim.sys.spawned.length
    const verify = held(sim, 'rev-parse --is-inside-work-tree')
    const first = sim.office.run('orders')

    await sim.until(verify.reached, 'the first press has made the worktree')
    expect(await sim.office.run('orders')).toBe('orders: its copy is being made')
    await sim.rest()
    expect(sim.host().seats.orders?.hold).toBe(`copy gone: ${tree('orders')}`)
    expect(sim.sys.spawned.length).toBe(runs)
    verify.go()
    expect(await first).toBe('orders: running')
    await sim.settle()
    expect(sim.sys.spawned.length).toBe(runs + 1)
  })

  test('a look at the copies that comes back while a copy is still being made does not lift the hold', async () => {
    const sim = await hired()

    drop(sim, tree('orders'))
    await sim.restart('second')
    sim.script('orders', builds)
    await order(sim, 'orders')

    // The next start: its look takes a moment, and the boss presses run on the held row at once.
    const look = held(sim, 'worktree list')

    await sim.restart('third')
    expect(look.reached()).toBe(true)

    const runs = sim.sys.spawned.length
    const verify = latch()

    sim.knobs.gitGate = command => (command.includes('rev-parse --is-inside-work-tree') ? verify.opened : undefined)

    const running = sim.office.run('orders')

    // Git has made the worktree; the run is at its last look into it.
    await sim.until(() => sim.git.asked.at(-1) === `worktree add ${tree('orders')} crew/orders/_home`, 'the run has made the worktree')
    await sim.rest()
    look.go()
    await sim.rest()
    expect(sim.host().seats.orders?.hold).toBe(`copy gone: ${tree('orders')}`)
    expect(sim.sys.spawned.length).toBe(runs)
    verify.open()
    expect(await running).toBe('orders: running')
    await sim.settle()
    expect(sim.host().seats.orders?.hold).toBeUndefined()
    expect(sim.sys.spawned.length).toBe(runs + 1)
  })

  test('a look that saw the copy gone and comes back after it was made again does not hold the member for it', async () => {
    const sim = await simOf()

    for (const name of ['orders', 'payments']) sim.script(name, onboards)
    await hire(sim, '/code/orders')
    await hire(sim, '/code/payments')
    await sim.settle()
    drop(sim, tree('orders'))
    await sim.restart('second')
    expect(sim.host().seats.orders?.hold).toBe(`copy gone: ${tree('orders')}`)

    // At the next start the look has seen orders' copy gone and is still out with the next repo.
    const look = latch()

    sim.knobs.gitGate = command => (command.includes('-C /code/payments worktree list') ? look.opened : undefined)
    await sim.restart('third')
    expect(await sim.office.run('orders')).toBe('orders: nothing waiting')
    expect(sim.host().seats.orders?.hold).toBeUndefined()
    look.open()
    await sim.settle()
    expect(sim.host().seats.orders?.hold).toBeUndefined()
    expect(sim.shown.toasts).toEqual([])
    expect(sim.row('orders').phase).toBe('idle')
  })

  test('a later look by the same office (it lost the folder to another terminal and took it back) judges a copy that was made again before like any other', async () => {
    const sim = await hired()
    const first = sim.office

    // The copy went and was made again while this office ran.
    drop(sim, tree('orders'))
    expect(await first.run('orders')).toBe('orders: nothing waiting')
    // The terminal hangs for a while; a second one finds a stale beat and takes the folder. Then that one is closed.
    sim.sys.clock.now += MINUTE

    const second = await sim.another('another-session:1')

    first.kick()
    await sim.rest()
    expect(first.view().halted).toBe('the office is running in another terminal')
    second.office.stop()
    await sim.rest()
    // Meanwhile the copy went again: the office that takes the folder back looks, and holds the member for it.
    drop(sim, tree('orders'))
    first.kick()
    await sim.settle()
    expect(first.view().halted).toBe('')
    expect(sim.host().seats.orders?.hold).toBe(`copy gone: ${tree('orders')}`)
    expect(sim.shown.toasts).toContain(`orders cannot run: copy gone: ${tree('orders')}`)
  })

  test('while /crew run makes a copy again, no run of that member is started into the folder git is filling', async () => {
    const sim = await hired()

    // He deleted the copy by mistake while the office runs: no hold says so.
    drop(sim, tree('orders'))

    const verify = held(sim, 'rev-parse --is-inside-work-tree')
    const running = sim.office.run('orders')

    await sim.until(verify.reached, 'the copy is being made')

    const runs = sim.sys.spawned.length

    sim.script('orders', builds)
    await order(sim, 'orders')
    expect(sim.pending('orders')).toEqual(['m1'])
    expect(sim.sys.spawned.length).toBe(runs)
    verify.go()
    expect(await running).toBe('orders: running')
    await sim.settle()
    expect(sim.sys.spawned.length).toBe(runs + 1)
    expect(sim.woke('orders').at(-1)).toBe('m1')
  })

  test('a copy that is deleted while the office runs: the run cannot start in a folder that is not there, and /crew run makes the copy again', async () => {
    const sim = await hired()

    drop(sim, tree('orders'))
    sim.script('orders', builds)
    await order(sim, 'orders')
    expect(sim.trace).toContain('refused orders: no such folder')
    expect(sim.runs.filter(run => run.seat === 'orders')).toHaveLength(1)
    expect(await sim.office.run('orders')).toBe('orders: running')
    await sim.settle()
    expect(sim.woke('orders').at(-1)).toBe('m1')
    expect(sim.sys.spawned.at(-1)?.cwd).toBe(tree('orders'))
    expect(sim.row('orders').phase).toBe('idle')
  })
})

// Recorded with real git: after `mv office office2` his repo names the old folder of every copy and calls it
// prunable, the copies still work, `git -C <repo> worktree repair <new folder>` relinks one with what is staged in it,
// and a `git worktree prune` in that state leaves each of them `fatal: not a git repository`.
describe('an office that was moved keeps its team (design E24 step 6)', () => {
  const was = (name: string): string => `/old/place/shop/members/${name}/repo`

  /** `catalog` and `payments` in copies of one repo, in an office that lay at /old/place/shop when they were hired. */
  async function movedOffice(): Promise<Sim> {
    const sim = await simOf()

    shop(sim)
    sim.sys.files.set('/code/shop/services/web/main.go', 'package web\n')
    for (const name of ['catalog', 'payments', 'web']) sim.script(name, onboards)
    await hire(sim, '/code/shop/services/catalog')
    await hire(sim, '/code/shop/services/payments')
    await sim.settle()
    for (const name of ['catalog', 'payments']) sim.git.moved(was(name), tree(name))

    return sim
  }

  test('at its next start each copy is made known to its repo again where it lies now: nobody is held, nothing is said, and the members run', async () => {
    const sim = await movedOffice()
    const repo = sim.git.repo('/code/shop')

    expect([...repo.trees.keys()]).toEqual(['/code/shop', was('catalog'), was('payments')])

    const asked = sim.git.asked.length

    await sim.restart('next-session')
    expect(sim.git.asked.slice(asked).filter(words => words.startsWith('worktree'))).toEqual([
      'worktree list --porcelain -z',
      `worktree repair ${tree('catalog')}`,
      'worktree list --porcelain -z',
      `worktree repair ${tree('payments')}`,
      'worktree list --porcelain -z',
    ])
    expect([...repo.trees]).toEqual([
      ['/code/shop', 'main'],
      [tree('catalog'), 'crew/catalog/_home'],
      [tree('payments'), 'crew/payments/_home'],
    ])
    expect([sim.host().seats.catalog?.hold, sim.host().seats.payments?.hold]).toEqual([undefined, undefined])
    expect(sim.shown.toasts).toEqual([])
    sim.script('catalog', builds)
    await order(sim, 'catalog')
    expect(sim.sys.spawned.at(-1)?.cwd).toBe(`${tree('catalog')}/services/catalog`)
    expect(sim.row('catalog').phase).toBe('idle')
    // The start after that asks each repo once, as ever.
    const again = sim.git.asked.length

    await sim.restart('third-session')
    expect(copyAsks(sim, again)).toEqual(['worktree list --porcelain -z'])
  })

  test('one more hire into the moved office, before anything was relinked, forgets nobody: the colleagues’ entries are as they were, and the next start relinks them', async () => {
    const sim = await movedOffice()
    const repo = sim.git.repo('/code/shop')
    const asked = sim.git.asked.length

    expect(await hire(sim, '/code/shop/services/web')).toBe('hired web · sonnet·medium')
    expect(sim.git.asked.slice(asked).filter(words => words.startsWith('worktree prune') || words.startsWith('worktree remove'))).toEqual([])
    expect([...repo.trees.keys()]).toEqual(['/code/shop', was('catalog'), was('payments'), tree('web')])
    await sim.settle()
    await sim.restart('next-session')
    expect([...repo.trees.keys()]).toEqual(['/code/shop', tree('catalog'), tree('payments'), tree('web')])
    expect(sim.crew().members.map(one => sim.host().seats[one.name]?.hold)).toEqual([undefined, undefined, undefined])
  })

  test('/crew run on a member that is held for a copy which was only moved relinks it: nothing is made, nothing is removed', async () => {
    const sim = await movedOffice()

    // As an office before this one left the books; and this one's own look is still out.
    await editBooks(sim, 'catalog', { hold: `copy gone: ${tree('catalog')}` })

    const look = held(sim, 'worktree list')

    await sim.restart('next-session')
    expect(sim.host().seats.catalog?.hold).toBe(`copy gone: ${tree('catalog')}`)

    const asked = sim.git.asked.length

    expect(await sim.office.run('catalog')).toBe('catalog: nothing waiting')
    expect(sim.git.asked.slice(asked)).toEqual([
      'worktree list --porcelain -z',
      'rev-parse --path-format=absolute --git-common-dir',
      'rev-parse --path-format=absolute --git-common-dir',
      'symbolic-ref -q --short HEAD',
      `worktree repair ${tree('catalog')}`,
      'worktree list --porcelain -z',
    ])
    expect(sim.host().seats.catalog?.hold).toBeUndefined()
    expect(sim.git.repo('/code/shop').trees.get(tree('catalog'))).toBe('crew/catalog/_home')
    expect(below(sim, tree('catalog'))).toContain('services/catalog/main.go')
    look.go()
    await sim.settle()
    expect([sim.host().seats.catalog?.hold, sim.host().seats.payments?.hold]).toEqual([undefined, undefined])
  })

  test('a custom member follows the office too: crew.json names no place for its desk, and a file that still names the old one is read where the office is', async () => {
    const sim = await simOf()

    sim.script('backlog', onboards)
    expect(await sim.office.hire({ custom: true, name: 'backlog', job: 'Keep the backlog.', cwd: HOME })).toBe('hired backlog · sonnet·medium')
    await sim.settle()
    expect(Object.keys(stored(sim).members[0] ?? {})).not.toContain('root')
    expect(sim.sys.files.get(sim.paths.crew)).not.toContain(OFFICE)
    // A file that was written before, by an office that lay elsewhere then.
    sim.office.stop()
    await sim.rest()

    for (const path of [sim.paths.crew, sim.paths.crewBak]) {
      const file = JSON.parse(sim.sys.files.get(path) ?? '{}') as { members: Record<string, unknown>[] }

      sim.sys.files.set(path, JSON.stringify({ ...file, members: file.members.map(one => ({ ...one, root: '/old/place/shop/members/backlog' })) }))
    }

    await sim.restart('next-session')
    expect(sim.crew().members.map(one => [one.name, one.root])).toEqual([['backlog', dir('backlog')]])
    expect(sim.shown.toasts).toEqual([])
    // The next save keeps it, and drops the old place from the file.
    expect(await sim.office.pause('all', true)).toBe('all: paused')
    expect(stored(sim).members.map(one => [one.name, one.root])).toEqual([['backlog', undefined]])
    expect(sim.sys.files.get(sim.paths.crew)).not.toContain('/old/place')
  })
})

describe('a compaction that waits for the look at the copies (PROTOCOL 6 Obligations 3)', () => {
  test('is run when the look is back, not noted as done while it waits', async () => {
    const sim = await simOf()
    const look = latch()

    sim.script('orders', onboards)
    await hire(sim, '/code/orders')
    await sim.settle()
    sim.office.stop()
    await sim.rest()

    // The books as an office leaves them after a done order that made the conversation grow: a compaction is due.
    const books = JSON.parse(sim.sys.files.get(sim.paths.hostFile) ?? '{}') as { seats: Record<string, Record<string, unknown>> }

    books.seats.orders = { ...books.seats.orders, doneOrder: 'm1', contextTokens: 60_000, baseline: 9400 }
    sim.sys.files.set(sim.paths.hostFile, JSON.stringify(books))
    sim.sys.files.set(sim.paths.hostBak, JSON.stringify(books))
    sim.knobs.gitGate = command => (command.includes('worktree list') ? look.opened : undefined)
    await sim.restart('next-session')
    await sim.tick(5000)
    expect(sim.compactions).toEqual([])
    expect(sim.host().seats.orders?.compactedFor).toBeUndefined()

    look.open()
    await sim.settle()
    expect(sim.compactions).toEqual(['orders'])
    expect(sim.host().seats.orders?.compactedFor).toBe('m1')
  })
})

describe('/crew bring (design E27)', () => {
  async function monorepo(): Promise<Sim> {
    const sim = await simOf({ members: ['inventory'] })

    shop(sim, { untracked: ['.env', 'services/catalog/.env', 'services/catalog/secrets/', 'services/catalog/notes.txt', 'services/payments/.env'] })
    sim.sys.files.set('/code/shop/.env', 'ROOT=1\n')
    sim.sys.files.set('/code/shop/services/catalog/.env', 'KEY=1\r\n')
    sim.sys.files.set('/code/shop/services/catalog/secrets/dev.env', 'S=1\n')
    sim.sys.files.set('/code/shop/services/catalog/notes.txt', 'n\n')
    sim.sys.files.set('/code/shop/services/payments/.env', 'P=1\n')
    await hire(sim, '/code/shop/services/catalog')

    return sim
  }

  test('/crew bring <member> lists what is not in its copy, relative to what it owns; what was brought is no longer on the list', async () => {
    const sim = await monorepo()

    expect(await sim.office.bring('catalog', '')).toBe('catalog · not in its copy: .env, notes.txt, secrets/')
    expect(await sim.office.bring('catalog', '.env')).toBe('catalog: brought .env')
    expect(await sim.office.bring('catalog', '  ')).toBe('catalog · not in its copy: notes.txt, secrets/')
    expect(await sim.office.bring('catalog', 'notes.txt')).toBe('catalog: brought notes.txt')
    expect(await sim.office.bring('catalog', 'secrets/dev.env')).toBe('catalog: brought secrets/dev.env')
    expect(await sim.office.bring('catalog', '')).toBe('catalog · not in its copy: secrets/')
  })

  test('/crew bring <member> <file> copies the file into the copy, byte for byte, and keeps its name in crew.json', async () => {
    const sim = await monorepo()
    const before = sim.git.ran.length

    expect(await sim.office.bring('catalog', 'secrets/dev.env')).toBe('catalog: brought secrets/dev.env')
    expect(copyRuns(sim, before)).toEqual([
      ['git', '-C', '/code/shop/services/catalog', '-c', 'core.fsmonitor=false', '--literal-pathspecs', 'ls-files', '-z', '--', 'secrets/dev.env'],
      ['mkdir', '-p', `${tree('catalog')}/services/catalog/secrets`],
      ['cp', '-p', '/code/shop/services/catalog/secrets/dev.env', `${tree('catalog')}/services/catalog/secrets/dev.env`],
    ])
    expect(sim.sys.files.get(`${tree('catalog')}/services/catalog/secrets/dev.env`)).toBe('S=1\n')
    expect(await sim.office.bring('catalog', '.env')).toBe('catalog: brought .env')
    // Line ends and all: the file is never read as text.
    expect(sim.sys.files.get(`${tree('catalog')}/services/catalog/.env`)).toBe('KEY=1\r\n')
    expect(sim.member('catalog').bring).toEqual(['secrets/dev.env', '.env'])
    expect(stored(sim).members.find(one => one.name === 'catalog')?.bring).toEqual(['secrets/dev.env', '.env'])
    // Brought twice it is copied again and kept once.
    expect(await sim.office.bring('catalog', './.env')).toBe('catalog: brought .env')
    expect(sim.member('catalog').bring).toEqual(['secrets/dev.env', '.env'])
    // His own folder is as it was.
    expect(sim.sys.files.get('/code/shop/services/catalog/.env')).toBe('KEY=1\r\n')
  })

  test('refused: outside what the member owns, missing, a folder, tracked by git ("the copy has it already")', async () => {
    const sim = await monorepo()
    const copies = sim.git.ran.filter(argv => argv[0] === 'cp').length

    expect(await sim.office.bring('catalog', '../payments/.env')).toBe('../payments/.env is outside what catalog owns')
    expect(await sim.office.bring('catalog', '/code/shop/.env')).toBe('/code/shop/.env is outside what catalog owns')
    expect(await sim.office.bring('catalog', '../../.env')).toBe('../../.env is outside what catalog owns')
    expect(await sim.office.bring('catalog', 'nope.env')).toBe('no such file: /code/shop/services/catalog/nope.env')
    // A link in his folder that leads nowhere is no file either.
    sim.sys.links.set('/code/shop/services/catalog/ghost.env', '/nowhere/ghost.env')
    expect(await sim.office.bring('catalog', 'ghost.env')).toBe('no such file: /code/shop/services/catalog/ghost.env')
    expect(await sim.office.bring('catalog', 'secrets')).toBe('/code/shop/services/catalog/secrets is a folder')
    expect(await sim.office.bring('catalog', 'main.go')).toBe('the copy has it already')
    expect(sim.git.ran.filter(argv => argv[0] === 'cp').length).toBe(copies)
    expect(sim.member('catalog').bring).toEqual([])
  })

  test('refused: the folder the file would go into really lies outside the copy (a link the repo tracks)', async () => {
    const sim = await monorepo()

    sim.sys.files.set('/Users/b/shared/readme.txt', 'x')
    sim.sys.links.set(`${tree('catalog')}/services/catalog/config`, '/Users/b/shared')
    sim.sys.files.set('/code/shop/services/catalog/config/local.env', 'L=1\n')
    sim.git.repo('/code/shop').untracked.push('services/catalog/config/local.env')
    expect(await sim.office.bring('catalog', 'config/local.env')).toBe('config/local.env would land outside the copy')
    expect(sim.sys.files.has('/Users/b/shared/local.env')).toBe(false)
    expect(sim.member('catalog').bring).toEqual([])
  })

  test('refused: a link lies where the file itself would go (the copy would be written through it), whether it leads somewhere or nowhere', async () => {
    const sim = await monorepo()

    sim.sys.files.set('/Users/b/elsewhere/.env', 'THEIRS=1\n')
    sim.sys.links.set(`${tree('catalog')}/services/catalog/.env`, '/Users/b/elsewhere/.env')
    sim.sys.links.set(`${tree('catalog')}/services/catalog/notes.txt`, '/Users/b/elsewhere/not-there.txt')
    expect(await sim.office.bring('catalog', '.env')).toBe('.env would land outside the copy')
    expect(await sim.office.bring('catalog', 'notes.txt')).toBe('notes.txt would land outside the copy')
    expect(sim.git.ran.filter(argv => argv[0] === 'cp')).toEqual([])
    expect(sim.sys.files.get('/Users/b/elsewhere/.env')).toBe('THEIRS=1\n')
    expect(sim.member('catalog').bring).toEqual([])
    // A link that stays inside the copy is the member's own business.
    sim.sys.links.set(`${tree('catalog')}/services/catalog/notes.txt`, `${tree('catalog')}/services/catalog/NOTES.txt`)
    sim.sys.files.set(`${tree('catalog')}/services/catalog/NOTES.txt`, 'old\n')
    expect(await sim.office.bring('catalog', 'notes.txt')).toBe('catalog: brought notes.txt')
  })

  test('refused: nobody of that name; a member that has no copy; a copy that is gone', async () => {
    const sim = await monorepo()

    expect(await sim.office.bring('nobody', '.env')).toBe('no member nobody')
    expect(await sim.office.bring('inventory', '.env')).toBe('inventory has no copy')
    await sim.office.hire({ custom: true, name: 'backlog', job: 'Keep the backlog.', cwd: HOME })
    expect(await sim.office.bring('backlog', 'JOB.md')).toBe('backlog has no copy')

    for (const path of [...sim.sys.files.keys()]) if (path.startsWith(`${tree('catalog')}/`)) sim.sys.files.delete(path)

    expect(await sim.office.bring('catalog', '.env')).toBe(`catalog: copy gone: ${tree('catalog')}`)
    // Nothing was put where the copy has to be made again.
    expect(below(sim, tree('catalog'))).toEqual([])
    await sim.settle()
  })

  test('his repo is gone: the list and the file say so instead of "nothing"', async () => {
    const sim = await monorepo()

    for (const path of [...sim.sys.files.keys()]) if (path.startsWith('/code/shop/')) sim.sys.files.delete(path)

    expect(await sim.office.bring('catalog', '')).toBe('catalog: repo moved or gone: /code/shop')
    expect(await sim.office.bring('catalog', '.env')).toBe('no such file: /code/shop/services/catalog/.env')
    await sim.settle()
  })

  test('git cannot say whether it tracks the file: nothing is copied', async () => {
    const sim = await monorepo()

    sim.git.script('ls-files', { code: 128, stdout: '', stderr: 'fatal: index file corrupt\n' })
    expect(await sim.office.bring('catalog', '.env')).toBe('catalog: repo moved or gone: /code/shop')
    expect(sim.sys.files.has(`${tree('catalog')}/services/catalog/.env`)).toBe(false)
    expect(sim.member('catalog').bring).toEqual([])
  })

  test('a copy that could not be made is said; nothing is kept for it', async () => {
    const sim = await monorepo()

    sim.sys.onExec(argv => (argv[0] === 'cp' ? { code: 1, stdout: '', stderr: 'cp: Permission denied' } : (sim.git.exec(argv) ?? { code: -1, stdout: '', stderr: '' })))
    expect(await sim.office.bring('catalog', '.env')).toBe('.env could not be copied')
    expect(sim.member('catalog').bring).toEqual([])
  })
})

describe('what the seats may touch, as the office and the member side tell the guard (design E25)', () => {
  /** `catalog` and `pay` in one repo, `orders` in its own, `inventory` working in place, `backlog` at a desk. */
  async function team(): Promise<Sim> {
    const sim = await simOf({ members: ['inventory'] })

    shop(sim)
    await hire(sim, '/code/shop/services/catalog')
    await hire(sim, '/code/shop/services/payments', 'pay')
    await hire(sim, '/code/orders')
    await sim.office.hire({ custom: true, name: 'backlog', job: 'Keep the backlog.', cwd: HOME })

    return sim
  }

  test('the manager’s context: every service’s folder in the office, the boss’s own repos, and what only he may change', async () => {
    const sim = await team()
    const ctx = sim.office.guardCtx(`${OFFICE}/manager`)

    expect(ctx.roots).toEqual([
      { name: 'inventory', root: '/code/inventory' },
      { name: 'catalog', root: dir('catalog') },
      { name: 'pay', root: dir('pay') },
      { name: 'orders', root: dir('orders') },
    ])
    expect(ctx.sources).toEqual(['/code/shop', '/code/orders'])
    expect(ctx.sealed).toEqual([
      `${OFFICE}/open-shop.cmd`,
      `${OFFICE}/crew-back.cmd`,
      `${OFFICE}/open-shop.command`,
      `${OFFICE}/crew-back.command`,
      `${OFFICE}/open-shop.sh`,
      `${OFFICE}/crew-back.sh`,
      `${OFFICE}/manager/.mcp.json`,
      `${OFFICE}/CLAUDE.md`,
      `${OFFICE}/CLAUDE.local.md`,
      `${OFFICE}/.claude`,
      `${OFFICE}/manager/CLAUDE.md`,
      `${OFFICE}/manager/CLAUDE.local.md`,
      `${OFFICE}/manager/.claude`,
      `${OFFICE}/members/CLAUDE.md`,
      `${OFFICE}/members/CLAUDE.local.md`,
      `${OFFICE}/members/.claude`,
    ])
    await sim.settle()
  })

  test('an office whose members all work in place names no source', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })
    const ctx = sim.office.guardCtx(HOME)

    expect(ctx.roots).toEqual([{ name: 'orders', root: '/code/orders' }, { name: 'payments', root: '/code/payments' }])
    expect('sources' in ctx).toBe(false)
  })

  test('a member in a copy: its folder, its worktree and document to change, colleagues’ folders and paths, the boss’s repos closed, no stash', async () => {
    const sim = await team()
    const me = sim.member('catalog')
    const side = createMember({ sys: sim.sys, office: OFFICE, seat: 'catalog', cwd: me.root, pluginRoot: PLUGIN_ROOT, sessionId: me.sessionId, hosted: true })
    const read = (path: string): Promise<string | undefined> => side.guard('Read', { file_path: path })
    const write = (path: string): Promise<string | undefined> => side.guard('Write', { file_path: path, content: 'x' })
    const belongs = (path: string, owner: string): string => `${path} belongs to ${owner}. Ask ${owner} with the crew send tool (kind=ask).`

    expect(await side.start()).toBe(true)
    // Its own: the copy and the document beside it.
    expect(await write('main.go')).toBeUndefined()
    expect(await write(`${dir('catalog')}/SERVICE.md`)).toBeUndefined()
    expect(await read(`${tree('catalog')}/docs/README.md`)).toBeUndefined()
    expect(await write(`${dir('catalog')}/CLAUDE.md`)).toBe(BESIDE_DENY)
    // All of its worktree, the paths nobody owns included (the guard holds it to the copy, its own text to its part).
    expect(await write(`${tree('catalog')}/go.mod`)).toBeUndefined()
    expect(await side.guard('Edit', { file_path: '../../go.mod', old_string: 'a', new_string: 'b' })).toBeUndefined()
    // The colleague of the same repo: its folder in the office, and its path in this member's own copy.
    expect(await read(`${tree('pay')}/services/payments/main.go`)).toBe(belongs(`${tree('pay')}/services/payments/main.go`, 'pay'))
    expect(await read('../payments/main.go')).toBe(belongs(`${tree('catalog')}/services/payments/main.go`, 'pay'))
    expect(await write(`${tree('catalog')}/services/payments/main.go`)).toBe(belongs(`${tree('catalog')}/services/payments/main.go`, 'pay'))
    // A search from the top of its copy would read that path too; from its own part it reads its own.
    expect(await side.guard('Grep', { pattern: 'ledger', path: tree('catalog') })).toBe(`Stay inside your own repo: ${tree('catalog')} reaches into pay's.`)
    expect(await side.guard('Grep', { pattern: 'ledger' })).toBeUndefined()
    // A colleague of another repo has no path in this copy; its folder, a desk and a repo worked in place are theirs.
    expect(await read(`${dir('orders')}/SERVICE.md`)).toBe(belongs(`${dir('orders')}/SERVICE.md`, 'orders'))
    expect(await read(`${dir('backlog')}/JOB.md`)).toBe(belongs(`${dir('backlog')}/JOB.md`, 'backlog'))
    expect(await read('/code/inventory/go.mod')).toBe(belongs('/code/inventory/go.mod', 'inventory'))
    // The boss's own repos, its own source included.
    expect(await read('/code/shop/services/catalog/main.go')).toBe(SOURCE_DENY)
    expect(await read('/code/orders/go.mod')).toBe(SOURCE_DENY)
    expect(await side.guard('Bash', { command: 'git stash' })).toBe('Commit to your branch instead.')
    expect(await side.guard('Bash', { command: 'git switch -c crew/catalog/W-1 main && git commit -am "search"' })).toBeUndefined()
    await sim.settle()
  })

  test('a member that works in place, in a crew that has copies: its repo is its own as before, and the copies’ folders are their owners’', async () => {
    const sim = await team()
    const me = sim.member('inventory')
    const side = createMember({ sys: sim.sys, office: OFFICE, seat: 'inventory', cwd: me.root, pluginRoot: PLUGIN_ROOT, sessionId: me.sessionId, hosted: true })

    expect(await side.start()).toBe(true)
    expect(await side.guard('Write', { file_path: 'anything.txt', content: 'x' })).toBeUndefined()
    expect(await side.guard('Bash', { command: 'git stash' })).toBeUndefined()
    expect(await side.guard('Read', { file_path: `${tree('orders')}/go.mod` })).toBe(`${tree('orders')}/go.mod belongs to orders. Ask orders with the crew send tool (kind=ask).`)
    // His repo is closed to it too; it has no worktree to be sent to.
    expect(await side.guard('Read', { file_path: '/code/shop/go.mod' })).toBe("That folder is the owner's own copy.")
    await sim.settle()
  })

  test('the identity text of a hired member names its own branches and the path it may change', async () => {
    const sim = await team()
    const me = sim.member('pay')
    const side = createMember({ sys: sim.sys, office: OFFICE, seat: 'pay', cwd: me.root, pluginRoot: PLUGIN_ROOT, sessionId: me.sessionId, hosted: true })

    await side.start()
    expect(side.sections().identity.split('\n')).toEqual([
      'You are pay, a service member of the shop team.',
      `Your repo: ${tree('pay')}/services/payments`,
      `It is your part, services/payments, of your own worktree of the boss's repo (${tree('pay')}): change nothing outside services/payments. What you commit is in that repo at once.`,
      `Your service document: ${dir('pay')}/SERVICE.md. Keep it current; re-read it when your context is new.`,
      "Your branch for an order's work: crew/pay/<work>. Make it in one step with git switch -c crew/pay/<work> main; never check out main itself.",
      'Your branch for what the boss asks you directly: crew/pay/direct, unless it belongs to an open order.',
    ])
    await sim.settle()
  })
})

// Windows cannot be run here. What can be held is the text: the paths the office builds and compares, and the argv it
// would run, on a machine whose home folder has the shape of a Windows one. Git for Windows names every path with
// forward slashes; the office keeps its own folders with backslashes.
describe('on a Windows-shaped machine: paths and command lines as text (design E24, E25, E27)', () => {
  test('a file typed in another letter case is the one the disk finds: git is asked, and the name is kept, as the disk spells it', async () => {
    const { sys, git, office } = await winOffice()

    // The folder as Git Bash prints it (`pwd`): the same folder.
    expect(await office.hire({ path: '/c/code/shop/services/catalog', cwd: 'C:\\Users\\b\\crew\\shop\\manager' })).toBe('hired catalog · sonnet·medium · not in its copy: .env')

    // git tells `MAIN.GO` from `main.go`; the disk does not, and the copy would be written over the tracked file.
    const copies = git.ran.filter(argv => argv[0] === 'robocopy').length

    expect(await office.bring('catalog', 'MAIN.GO')).toBe('the copy has it already')
    expect(git.ran.at(-1)?.slice(-2)).toEqual(['--', 'main.go'])
    expect(git.ran.filter(argv => argv[0] === 'robocopy')).toHaveLength(copies)

    expect(await office.bring('catalog', '.ENV')).toBe('catalog: brought .env')
    expect(git.ran.at(-1)?.[3]).toBe('.env')
    expect(office.input().crew.members[0]?.bring).toEqual(['.env'])
    expect(await office.bring('catalog', '')).toBe('catalog · not in its copy: nothing')
    expect(sys.files.get(`${WIN_COPY}\\services\\catalog\\.env`)).toBe('KEY=1\r\n')
    office.stop()
  })

  test('a folder typed from the drive’s root is read on the drive the session stands on', async () => {
    const { office } = await winOffice()

    expect(await office.hire({ path: '\\code\\shop\\services\\catalog', cwd: 'C:\\Users\\b\\crew\\shop\\manager' })).toBe('hired catalog · sonnet·medium · not in its copy: .env')
    office.stop()
  })

  const WIN_OFFICE = 'C:\\Users\\b\\crew\\shop'
  const WIN_COPY = `${WIN_OFFICE}\\members\\catalog\\repo`

  async function winOffice(): Promise<{ sys: FakeSys; git: FakeGit; office: Office }> {
    const sys = fakeSys({
      home: 'C:\\Users\\b',
      files: { 'C:\\code\\shop\\go.mod': 'module shop\n', 'C:\\code\\shop\\services\\catalog\\main.go': 'package catalog\n', 'C:\\code\\shop\\services\\catalog\\.env': 'KEY=1\r\n' },
    })
    const git = fakeGit(sys)

    git.repo('C:/code/shop', { untracked: ['services/catalog/.env'] })
    sys.onExec((argv, opts) => git.exec(argv, opts) ?? (argv.includes('--version') ? { code: 0, stdout: '2.1.321 (Claude Code)\n', stderr: '' } : { code: 0, stdout: '[]', stderr: '' }))
    // A member's run stays at work until the office ends it.
    sys.onSpawn(async (_req, child) => {
      await child.stopped

      return { stdout: [], code: null }
    })
    await saveCrew(sys, WIN_OFFICE, newCrew('shop', 'mmmmmmmm-0000-4000-8000-000000000000', 0))

    const office = createOffice({
      sys,
      office: WIN_OFFICE,
      pluginRoot: 'C:\\Users\\b\\tools\\crew',
      nonce: 'one',
      sessionId: async () => 'mmmmmmmm-0000-4000-8000-000000000000',
      submit: async () => undefined,
      ui: { changed: () => undefined, toast: () => undefined, notify: () => undefined, line: () => undefined },
      autoTick: false,
    })

    await office.start()

    return { sys, git, office }
  }

  test('a hire, what the guards are told, a bring with robocopy, and a fire', async () => {
    const { sys, git, office } = await winOffice()

    expect(await office.hire({ path: 'services\\catalog', cwd: 'C:\\code\\shop' })).toBe('hired catalog · sonnet·medium · not in its copy: .env')

    const [member] = office.input().crew.members

    expect(member).toMatchObject({ root: `${WIN_COPY}\\services\\catalog`, worktree: WIN_COPY, source: 'C:/code/shop', owns: 'services/catalog', base: 'main' })
    expect(git.ran.find(argv => argv.includes('add'))).toEqual(['git', '-C', 'C:/code/shop', '-c', 'core.longpaths=true', '-c', 'core.fsmonitor=false', 'worktree', 'add', '-B', 'crew/catalog/_home', WIN_COPY, 'HEAD'])
    expect(sys.files.get(`${WIN_OFFICE}\\crew.json`)).not.toContain('crew\\\\shop')

    // The manager: the member's folder is its owner's, the boss's repo is his own, under either spelling.
    const boss = office.guardCtx(`${WIN_OFFICE}\\manager`)

    expect(boss.roots).toEqual([{ name: 'catalog', root: `${WIN_OFFICE}\\members\\catalog` }])
    expect(boss.sources).toEqual(['C:/code/shop'])
    expect(guardTool(boss, 'Read', { file_path: 'c:\\code\\shop\\go.mod' })).toBe("That folder is the owner's own copy.")
    expect(guardTool(boss, 'Read', { file_path: 'C:/Users/b/crew/shop/members/catalog/repo/go.mod' })).toBe('catalog owns C:/Users/b/crew/shop/members/catalog/repo/go.mod. Ask or order catalog instead.')
    expect(guardTool(boss, 'Grep', { pattern: 'x', path: WIN_OFFICE })).toBe(`catalog owns ${WIN_OFFICE}\\members\\catalog. Ask or order catalog instead.`)
    expect(guardTool(boss, 'Write', { file_path: `${WIN_OFFICE}\\open-shop.cmd`, content: '' })).toBe("That file is the office's own; the boss changes the team with /crew.")

    // The member: its copy and the document beside it are its own to change; his repo is not.
    const side = createMember({ sys, office: WIN_OFFICE, seat: 'catalog', cwd: member?.root ?? '', pluginRoot: 'C:\\Users\\b\\tools\\crew', sessionId: member?.sessionId ?? '', hosted: true })

    expect(await side.start()).toBe(true)
    expect(await side.guard('Write', { file_path: 'main.go', content: 'x' })).toBeUndefined()
    expect(await side.guard('Write', { file_path: `${WIN_OFFICE}\\members\\catalog\\SERVICE.md`, content: 'x' })).toBeUndefined()
    expect(await side.guard('Write', { file_path: `${WIN_OFFICE}\\members\\catalog\\NOTES.md`, content: 'x' })).toBe(BESIDE_DENY)
    expect(await side.guard('Read', { file_path: 'C:\\code\\shop\\services\\catalog\\.env' })).toBe(SOURCE_DENY)
    expect(side.sections().identity).toContain(`Your service document: ${WIN_OFFICE}\\members\\catalog\\SERVICE.md.`)

    // One file, by a program that reads its own arguments: no path stands on a cmd line.
    expect(await office.bring('catalog', '.env')).toBe('catalog: brought .env')
    // Both folders with backslashes: robocopy reads `/` as the start of a switch, and git names his folder with it.
    expect(git.ran.at(-1)).toEqual(['robocopy', 'C:\\code\\shop\\services\\catalog', `${WIN_COPY}\\services\\catalog`, '.env', '/R:1', '/W:1', '/NJH', '/NJS', '/NP'])
    expect(sys.files.get(`${WIN_COPY}\\services\\catalog\\.env`)).toBe('KEY=1\r\n')

    // His repo names the copy with forward slashes, the office with backslashes: one folder all the same.
    const listed = await treesOf(sys, 'C:/code/shop')

    expect(Array.isArray(listed) ? listed.map(one => one.path) : []).toEqual(['C:/code/shop', 'C:/Users/b/crew/shop/members/catalog/repo'])
    expect(await copyListed(sys, Array.isArray(listed) ? listed : [], WIN_COPY)).toBe(true)

    // The office was moved (it lay on another drive when catalog was hired): his repo is told where the copy lies now.
    git.moved('D:/old/shop/members/catalog/repo', WIN_COPY)

    const before = await treesOf(sys, 'C:/code/shop')

    expect(Array.isArray(before) ? before.map(one => [one.path, one.gone]) : []).toEqual([['C:/code/shop', false], ['D:/old/shop/members/catalog/repo', true]])
    expect(await relink(sys, 'C:/code/shop', WIN_COPY)).toBe(true)
    expect(git.ran.at(-1)).toEqual(['git', '-C', 'C:/code/shop', 'worktree', 'repair', WIN_COPY])

    const after = await treesOf(sys, 'C:/code/shop')

    expect(await copyListed(sys, Array.isArray(after) ? after : [], WIN_COPY)).toBe(true)

    // (This machine's `claude` knows no `purge`.)
    expect(await fire(office, 'catalog')).toBe(`catalog was let go · its files are deleted · a conversation is still there. A newer Claude Code deletes it: claude purge "${WIN_OFFICE}\\members\\catalog"`)
    expect([...sys.files.keys()].filter(path => /\\members\\catalog|\\gone\\/.test(path))).toEqual([])
    expect(git.ran.filter(argv => argv[0] === 'cmd').map(argv => argv.slice(3).join(' ').replace(/trial-\w+/, 'trial'))).toEqual(['move members\\catalog .crew\\gone\\catalog-1\\members\\catalog', 'mklink /J link ..\\target', 'mklink /J link ..\\target', 'rmdir /s /q room', 'rmdir /s /q members', 'rmdir /s /q catalog-1'])
    office.stop()
  })
})
