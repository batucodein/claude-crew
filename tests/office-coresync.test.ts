// A sync of a member's core, in the office's cycle (step 7, part B): the marks in the books and their copy in
// `.crew/sync.json`, the look and what it costs, the record of an open sync at every end of a run and at a start, the
// run that is started for `now` and the one that is not for `later`, what a mail carries, the question behind a
// settlement, and the command's four forms. The office is the real one on the stand-in machine; git is played from
// declared answers (tests/helpers/fakegit.ts, `core`). No test starts a real process.

import { describe, expect, test } from 'claude-code/testing'

import { branchWords, countWords, heldWords, holdsWords, knownWords, pairWords, SYNC_USAGE, treeWords } from '../src/core/coresync'
import { LIMIT_CUT } from '../src/core/frames'
import { parseSync } from '../src/core/sync'
import { CORE_ASK_MS } from '../src/io/coresync'
import { loadHost, saveHost } from '../src/io/office'
import { syncPath } from '../src/io/refs'
import { writeBeat } from '../src/io/window'
import type { GitAnswer } from './helpers/fakegit'
import { fire, HOME, latch, MINUTE, OFFICE, SECOND, simOf } from './helpers/sim'
import type { MemberRun, Sim } from './helpers/sim'
import { SLOW } from './helpers/slow'

const SOURCE = '/code/orders'
const COPY = `${OFFICE}/members/orders/repo`
const DOC = `${OFFICE}/members/orders/SERVICE.md`
const BRANCH = 'crew/orders/_home'
/** The commit the member's folder stands on (every repository of the stand-in machine stands on it). */
const F = 'fef4adb254f537c3a2839056c7984f361191f112'
/** The owner's local base, the target, a later commit of the target, and the merge the member makes. */
const B = '607153fafb27a7c52ecf2ace9e23b3b48d7b3cfa'
const T = '70f2a153d47463277c708e11d1c43e0462ca19e6'
const T2 = 'b33f94238514475a9ce45eca4c2d436983accdcd'
const T3 = 'c44a05349625586b0df56fdb5d3e547094bddede'
const M = '0123456789abcdef0123456789abcdef01234567'

const says = (stdout: string): GitAnswer => ({ code: 0, stdout, stderr: '' })
/** The tree of a member's part that is the same at two commits. */
const TREE = says('1111111111111111111111111111111111111111\n')
const YES: GitAnswer = { code: 0, stdout: '', stderr: '' }
const NO: GitAnswer = { code: 1, stdout: '', stderr: '' }
/** A command the engine ended at its time limit. */
const CUT = { code: -1, stdout: '', stderr: '', failed: 'time' } as GitAnswer

type World = Sim & {
  /** Declares git's answer to one question about the core. */
  git1: (words: string[], answer: GitAnswer) => void
  /** The questions about the core that were run since `from`, by the variable only they run with. */
  core: (from?: number) => string[]
  /** The office looks once, `ms` later. */
  look: (ms?: number) => Promise<void>
  stats: () => NonNullable<ReturnType<Sim['host']>['seats'][string]>
  stored: () => NonNullable<ReturnType<typeof parseSync>>
  /** The member merges: its branch stands on `commit` from now on. */
  moved: (commit: string) => void
  /** The prompt of the member's `n`th run (1 = its onboarding). */
  frame: (n: number) => string
}

/**
 * A team of one: `orders`, hired into a copy of its repository and onboarded; its base is the branch `main`. With
 * `remote` (the default) the base follows `origin/main`, which is three commits ahead of the member's folder, two of them in its
 * part; without, the base follows nothing and is itself the target.
 */
async function world(init: { remote?: boolean; before?: (sim: Sim) => void; onboarding?: (run: MemberRun) => Promise<void> } = {}): Promise<World> {
  const sim = await simOf()
  const repo = sim.git.repo(SOURCE)
  const tree = `${SOURCE}/.git/worktrees/repo`
  const remote = init.remote !== false

  sim.sys.files.set(`${SOURCE}/.git/HEAD`, 'ref: refs/heads/main\n')
  sim.sys.files.set(`${tree}/HEAD`, `ref: refs/heads/${BRANCH}\n`)
  sim.sys.files.set(`${tree}/commondir`, '../..\n')
  sim.sys.files.set(`${SOURCE}/.git/refs/heads/${BRANCH}`, `${F}\n`)
  sim.sys.files.set(`${SOURCE}/.git/refs/heads/main`, `${remote ? B : T}\n`)

  if (remote) {
    sim.sys.files.set(`${SOURCE}/.git/refs/remotes/origin/main`, `${T}\n`)
    repo.remotes.set('origin', 'git@github.com:example-org/orders.git')
    repo.upstreams.set('main', { remote: 'origin', merge: 'refs/heads/main' })
    repo.tips.set('origin', new Map([['refs/heads/main', T]]))
  }

  repo.behind.set(`${F}..${T}`, 3)
  repo.core.set(knownWords([F]).join(' '), says(`${F}\n`))
  repo.core.set(countWords([T], [F], '').join(' '), says('2\n'))
  init.before?.(sim)
  sim.script(
    'orders',
    init.onboarding ??
      (async run => {
        await run.card({ purpose: 'Owns orders' })
        await run.send({ kind: 'report', status: 'done', text: 'Read the repo and saved my card.' })
      }),
  )
  expect(await sim.office.hire({ path: SOURCE, cwd: HOME })).toStartWith('hired orders')
  await sim.settle()
  // From here on a run of the member answers its mail and ends with `ok`, unless a test says otherwise.
  sim.script('orders', answers)

  const asked = (): string[] => sim.sys.execs.flatMap(one => (one.argv[0] === 'git' && one.opts.env?.GIT_NO_REPLACE_OBJECTS === '1' ? [one.argv.slice(3).join(' ')] : []))
  const w: World = Object.assign(sim, {
    git1: (words: string[], answer: GitAnswer) => void repo.core.set(words.join(' '), answer),
    core: (from = 0) => asked().slice(from),
    look: async (ms = 5 * SECOND) => {
      await sim.tick(ms)
    },
    stats: () => {
      const stats = sim.host().seats.orders

      if (stats === undefined) throw new Error('no seat orders')

      return stats
    },
    stored: () => {
      const file = parseSync(sim.sys.files.get(syncPath(OFFICE)))

      if (file === undefined) throw new Error('no sync.json')

      return file
    },
    moved: (commit: string) => void sim.sys.files.set(`${SOURCE}/.git/refs/heads/${BRANCH}`, `${commit}\n`),
    frame: (n: number) => sim.runs.filter(run => run.seat === 'orders')[n - 1]?.frame ?? '',
  })

  return w
}

/** Git's answers once the member has merged the target: its folder stands on the merge, which holds the target. */
function merged(w: World, target = T): void {
  w.git1(holdsWords(target, 'HEAD'), YES)
  w.git1(knownWords([target, F]), says(`${target}\n${F}\n`))
  w.git1(countWords([target], [target, F], ''), says('0\n'))
  w.git1(heldWords(M, [target, F]), says('0\n'))
  w.sys.files.set(`${SOURCE}/.git/refs/heads/${BRANCH}`, `${M}\n`)
  w.git.repo(SOURCE).behind.set(`${M}..${target}`, 0)
}

/** What a member's model does with its mail in these tests: it answers each question, and reports each order done. */
async function answers(run: MemberRun): Promise<void> {
  for (const mail of run.mail) {
    if (mail.kind === 'ask') await run.send({ kind: 'reply', re: mail.id, text: 'On 8080.' })
    if (mail.kind === 'order') await run.send({ kind: 'report', status: 'done', re: mail.id, text: 'Built.' })
  }
}

const FIRST = [
  '[crew] The boss asks for a sync. Do this first.',
  `origin/main, which your work is cut from, is at commit ${T}. Merge it into the branch you are on: git merge ${T}. Do not rebase and do not fetch: the commit is already here. If the merge cannot be done, take it back (git merge --abort) and say why in the last line you write.`,
  `Then correct your service document (${DOC}) where it no longer holds. It was last checked against commit ${F}.`,
].join('\n')

describe('the marks of a core, in the books and in `.crew/sync.json`', () => {
  test('a hire has none; when its onboarding run is settled with a report `done`, the commit its folder stands on is its first, and the file holds a copy', async () => {
    const gate = latch()
    const sim = await simOf()
    let during: unknown = 'not read'

    sim.script('orders', async run => {
      during = sim.host().seats.orders?.coreMarks
      await run.card({ purpose: 'Owns orders' })
      await run.send({ kind: 'report', status: 'done', text: 'Read the repo and saved my card.' })
      await gate.opened
    })
    await sim.office.hire({ path: SOURCE, cwd: HOME })
    await sim.until(() => sim.runs.length === 1 && sim.runs[0]?.answers.length === 2, 'the onboarding run has reported')
    expect(during).toEqual({ seen: [], hired: true })
    // The report is in, the run is not settled: no mark yet.
    expect(sim.host().seats.orders?.coreMarks).toEqual({ seen: [], hired: true })
    gate.open()
    await sim.settle()
    expect(sim.host().seats.orders?.coreMarks).toEqual({ seen: [F] })
    expect(parseSync(sim.sys.files.get(syncPath(OFFICE)))?.seats.orders?.marks).toEqual({ seen: [F] })
    // Asked in the member's copy, through the one place.
    expect(sim.sys.execs.filter(one => one.opts.env?.GIT_NO_REPLACE_OBJECTS === '1').map(one => one.argv.join(' '))).toEqual([`git -C ${COPY} rev-parse HEAD`])
    sim.office.stop()
  })

  test('an onboarding that is not reported done leaves no mark: the member has no service document, so its row has no line `core` and a sync is refused', async () => {
    const w = await world({
      onboarding: async run => {
        await run.send({ kind: 'report', status: 'blocked', text: 'I cannot read the repo.' })
      },
    })

    expect(w.host().onboardPending).toEqual([])
    expect(w.stats().coreMarks).toEqual({ seen: [], hired: true })
    expect(w.stored().seats.orders?.marks).toEqual({ seen: [], hired: true })
    await w.look()
    expect(w.row('orders').behind).toMatchObject({ state: 'number', count: 3 })
    expect(w.row('orders').core).toBeNull()
    expect(await w.office.coreSync('orders', [])).toBe('orders has no service document yet')
    expect(await w.office.coreSync('orders', ['done'])).toBe('orders has no service document yet')
    // Nothing was asked about a core that is not there.
    expect(w.core()).toEqual([])
    // A change of the base does not make it a member with a document.
    w.git.repo(SOURCE).branches.add('release/2.5')
    expect(await w.office.set('orders', ['base=release/2.5'])).toStartWith('orders: base release/2.5')
    expect(w.stats().coreMarks).toEqual({ seen: [], cut: { branch: BRANCH, base: 'main' }, hired: true })
    w.office.stop()
  })

  test('the onboarding is reported done and git does not name the folder’s commit: the member has no mark, and its core reads `never checked`', async () => {
    const w = await world({ before: sim => void sim.git.repo(SOURCE).core.set('rev-parse HEAD', { code: 128, stdout: '', stderr: 'fatal: not a git repository\n' }) })

    expect(w.stats().coreMarks).toEqual({ seen: [] })
    await w.look()
    expect(w.row('orders').core).toMatchObject({ state: 'unchecked', sign: 'core ?', warn: true, line: 'never checked', offer: 'sync' })
    w.office.stop()
  })

  test('a member that was onboarded before there were marks gets the commit its folder stands on, at the first look', async () => {
    const w = await world()

    w.office.stop()
    await w.rest()

    // The books and the file as an earlier build left them: no word of a mark.
    const host = await loadHost(w.sys, OFFICE)

    if (host.state !== 'ok') throw new Error('host.json was not read')

    const { coreMarks: _, ...old } = host.host.seats.orders ?? {}

    await saveHost(w.sys, OFFICE, { ...host.host, seats: { ...host.host.seats, orders: old as typeof host.host.seats.orders & object } })
    w.sys.files.delete(syncPath(OFFICE))
    w.moved(M)
    w.git.repo(SOURCE).behind.set(`${M}..${T}`, 1)
    await w.restart()
    await w.look()
    expect(w.stats().coreMarks).toEqual({ seen: [M] })
    expect(w.stored().seats.orders?.marks).toEqual({ seen: [M] })
    w.office.stop()
  })

  test('books that lost the marks (a build that does not know them wrote the books) take the copy the file holds, not the folder’s commit', async () => {
    const w = await world()

    w.office.stop()
    await w.rest()

    const host = await loadHost(w.sys, OFFICE)

    if (host.state !== 'ok') throw new Error('host.json was not read')

    const { coreMarks: _, ...old } = host.host.seats.orders ?? {}

    await saveHost(w.sys, OFFICE, { ...host.host, seats: { ...host.host.seats, orders: old as typeof host.host.seats.orders & object } })
    w.moved(M)
    w.git.repo(SOURCE).behind.set(`${M}..${T}`, 1)
    await w.restart()
    await w.look()
    expect(w.stats().coreMarks).toEqual({ seen: [F] })
    w.office.stop()
  })

  test('a member that is let go takes its marks with it, in the books and in the file: one hired under its name later starts with none', async () => {
    const w = await world()

    expect(w.stored().seats.orders?.marks).toEqual({ seen: [F] })
    expect(await w.office.coreSync('orders', ['later'])).toBe('orders: sync ordered for its next mail')
    expect(await fire(w.office, 'orders')).toStartWith('orders was let go')
    await w.settle()
    expect(w.host().seats.orders?.coreMarks).toBeUndefined()
    expect(w.host().seats.orders?.coreSync).toBeUndefined()
    expect(w.stored().seats.orders?.marks).toBeUndefined()
    expect(w.stored().seats.orders?.core).toBeUndefined()
    w.office.stop()
  })

  test('a change of the base drops the marks and ends an open sync, and no sync is offered while the folder stands on the branch it stood on then; a first base keeps the marks', async () => {
    const w = await world()

    w.git.repo(SOURCE).branches.add('release/2.5')
    expect(await w.office.coreSync('orders', ['later'])).toBe('orders: sync ordered for its next mail')
    expect(await w.office.set('orders', ['base=release/2.5'])).toStartWith('orders: base release/2.5')
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks).toEqual({ seen: [], cut: { branch: BRANCH, base: 'main' } })
    await w.look()
    expect(await w.office.coreSync('orders', [])).toBe('orders: its branch was cut from main; its next order starts from release/2.5')
    expect(w.row('orders').core?.offer ?? null).toBeNull()

    // A member that had no base: its marks say where its document was checked, and stay.
    const first = await world({ remote: false })
    const whole = first.crew()

    first.office.stop()
    await first.rest()
    first.sys.files.set(`${OFFICE}/crew.json`, JSON.stringify({ ...whole, members: whole.members.map(one => ({ ...one, base: '' })) }))
    await first.restart()
    expect(first.member('orders').base).toBe('')
    expect(await first.office.set('orders', ['base=main'])).toStartWith('orders: base main')
    expect(first.stats().coreMarks).toEqual({ seen: [F] })
    first.office.stop()
  })
})

describe('the look at a core', () => {
  test('what git said is on the row and in the file; every question ran in the owner’s repository with the two variables and a limit of 5 seconds', async () => {
    const w = await world()

    w.git1(pairWords(B, T), says('0\t3\n'))
    // A new look is made when something it was asked for is other: here the clock passes its hour for nothing, so the base is moved.
    expect(w.row('orders').core).toEqual({
      state: 'behind',
      count: 2,
      target: 'origin/main',
      local: false,
      sign: 'core behind',
      warn: true,
      line: '2 commits behind origin/main',
      offer: 'sync',
      ask: { question: `Sync orders? It merges origin/main into ${BRANCH} and corrects its core.`, now: expect.stringMatching(/^now/), later: 'with its next mail', no: 'no' },
    })
    expect(w.stored().seats.orders?.core).toMatchObject({ target: T, folder: F, base: B, marks: `|${F}`, count: 2 })

    const asked = w.sys.execs.filter(one => one.opts.env?.GIT_NO_REPLACE_OBJECTS === '1' && one.argv[2] === SOURCE)

    expect(asked.map(one => one.argv.slice(3).join(' '))).toEqual([knownWords([F]).join(' '), countWords([T], [F], '').join(' '), `rev-parse ${T}^{tree}`, pairWords(B, T).join(' ')])
    for (const one of asked) expect({ argv: one.argv.slice(0, 3), ms: one.opts.timeoutMs, env: one.opts.env }).toEqual({ argv: ['git', '-C', SOURCE], ms: CORE_ASK_MS, env: { GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' } })
    w.office.stop()
  })

  test('looks in a row where nothing moved ask git nothing; a target that moved is looked at once', async () => {
    const w = await world()
    const before = w.core().length

    for (let n = 0; n < 30; n++) await w.look()

    expect(w.core().length).toBe(before)

    // The owner fetched by hand: the target stands on another commit.
    w.sys.files.set(`${SOURCE}/.git/refs/remotes/origin/main`, `${T2}\n`)
    w.git.repo(SOURCE).behind.set(`${F}..${T2}`, 5)
    w.git1(countWords([T2], [F], ''), says('4\n'))
    await w.look(15 * SECOND)
    await w.look()
    expect(w.core(before).slice(0, 2)).toEqual([knownWords([F]).join(' '), countWords([T2], [F], '').join(' ')])
    expect(w.row('orders').core).toMatchObject({ state: 'behind', count: 4, line: '4 commits behind origin/main' })

    const after = w.core().length

    for (let n = 0; n < 30; n++) await w.look()

    expect(w.core().length).toBe(after)
    w.office.stop()
  })

  test('a question git does not answer: the core is `not known`, nothing is offered, and the look is not made again within a minute', async () => {
    const w = await world({
      before: sim => {
        // The count is cut by the time limit, as the engine ends a command that takes too long.
        sim.git.repo(SOURCE).core.set(countWords([T], [F], '').join(' '), CUT)
      },
    })

    expect(w.row('orders').core).toMatchObject({ state: 'unknown', count: null, line: 'not known', sign: '', warn: false, offer: null, ask: null })
    expect(await w.office.coreSync('orders', [])).toBe('orders: git does not answer about its core')

    const before = w.core().length

    for (let passed = 0; passed < 55 * SECOND; passed += 5 * SECOND) await w.look()

    expect(w.core().length).toBe(before)
    w.git1(countWords([T], [F], ''), says('2\n'))
    await w.look(10 * SECOND)
    await w.look()
    expect(w.core().length).toBeGreaterThan(before)
    expect(w.row('orders').core).toMatchObject({ state: 'behind', count: 2 })
    w.office.stop()
  })

  test('where the member’s part of the target is the one a mark holds, the core is up to date and the target becomes the commit it is checked against', async () => {
    const w = await world({
      before: sim => {
        const core = sim.git.repo(SOURCE).core

        core.set(`rev-parse ${T}^{tree}`, says('1111111111111111111111111111111111111111\n'))
        core.set(`rev-parse ${F}^{tree}`, says('1111111111111111111111111111111111111111\n'))
      },
    })

    await w.look()
    expect(w.stats().coreMarks).toEqual({ synced: T, seen: [] })
    expect(w.stored().seats.orders?.marks).toEqual({ synced: T, seen: [] })
    expect(w.stored().seats.orders?.core).toMatchObject({ count: 0, marks: `${T}|` })
    w.office.stop()
  })

  test('the target was rewritten and the member’s part is the same there as at the commit the core was checked against: the new commit takes its place; while git does not say whether the target holds the old one, the core is not known and the mark stays', async () => {
    const w = await world()

    w.git1(holdsWords(T, 'HEAD'), YES)
    expect(await w.office.coreSync('orders', ['done'])).toStartWith('orders: core checked against origin/main')
    w.git1(knownWords([T, F]), says(`${T}\n${F}\n`))
    w.git1(countWords([T], [T, F], ''), says('0\n'))
    await w.look(15 * SECOND)
    await w.look()
    expect(w.row('orders').core).toMatchObject({ state: 'current' })
    // The target was pushed over: its new commit does not hold the old one, and the member's part is the same.
    w.sys.files.set(`${SOURCE}/.git/refs/remotes/origin/main`, `${T2}\n`)
    w.git.repo(SOURCE).behind.set(`${F}..${T2}`, 2)
    w.git1(countWords([T2], [T, F], ''), says('2\n'))
    w.git1(treeWords(T2, ''), TREE)
    w.git1(treeWords(T, ''), TREE)
    w.git1(holdsWords(T, T2), CUT)
    await w.look(15 * SECOND)
    await w.look()
    expect(w.stats().coreMarks).toEqual({ synced: T, seen: [F] })
    expect(w.stored().seats.orders?.core).toMatchObject({ target: T2, failed: 'time' })
    expect(w.stored().seats.orders?.core?.count).toBeUndefined()
    expect(w.row('orders').core).toMatchObject({ state: 'unknown', line: 'not known', offer: null })
    w.git1(holdsWords(T, T2), NO)
    await w.pass(65 * SECOND)
    expect(w.stats().coreMarks).toEqual({ synced: T2, seen: [F] })
    expect(w.stored().seats.orders?.core).toMatchObject({ target: T2, count: 0 })
    expect(w.row('orders').core).toMatchObject({ state: 'current' })
    w.office.stop()
  })

  test('an answer that comes back when the marks are no longer the ones it was asked for changes nothing', async () => {
    const gate = latch()
    const w = await world()

    w.git.repo(SOURCE).branches.add('release/2.5')
    w.sys.files.set(`${SOURCE}/.git/refs/remotes/origin/main`, `${T2}\n`)
    w.git.repo(SOURCE).behind.set(`${F}..${T2}`, 5)
    w.git1(countWords([T2], [F], ''), says('4\n'))
    // Git takes its time over the look's first question.
    w.knobs.gitGate = command => (command.includes('--no-walk') ? gate.opened : undefined)
    w.sys.clock.now += 15 * SECOND
    w.office.kick()
    await w.until(() => w.core().some(words => words.includes('--no-walk') && w.core().length > 4), 'the look asked git')
    // Meanwhile the owner changes the base: the marks are dropped.
    expect(await w.office.set('orders', ['base=release/2.5'])).toStartWith('orders: base release/2.5')
    gate.open()
    w.knobs.gitGate = undefined
    await w.settle()
    expect(w.stats().coreMarks).toEqual({ seen: [], cut: { branch: BRANCH, base: 'main' } })
    expect(w.stored().seats.orders?.core?.target ?? T).toBe(T)
    w.office.stop()
  })

  test('a look that comes back when the record of a sync is no longer the one it was asked with leaves nothing; the next look is asked for what is there now', async () => {
    const gate = latch()
    const w = await world()
    let asked = false

    expect(await w.office.coreSync('orders', ['later'])).toBe('orders: sync ordered for its next mail')
    // The target moves, and git takes its time over the count for its new commit.
    w.sys.files.set(`${SOURCE}/.git/refs/remotes/origin/main`, `${T2}\n`)
    w.git.repo(SOURCE).behind.set(`${F}..${T2}`, 4)
    w.git1(countWords([T2], [F], ''), says('3\n'))
    w.knobs.gitGate = command => {
      if (asked || !command.includes(`--no-merges ${T2}`)) return undefined

      asked = true

      return gate.opened
    }
    w.sys.clock.now += 15 * SECOND
    w.office.kick()
    await w.until(() => asked, 'the look at the new commit is out')
    // He takes the sync back while the look is out.
    expect(await w.office.coreSync('orders', ['off'])).toBe('orders: sync taken back')
    gate.open()
    w.knobs.gitGate = undefined
    await w.settle()
    expect(w.stored().seats.orders?.core).toMatchObject({ target: T, count: 2 })
    await w.look(15 * SECOND)
    await w.look()
    expect(w.stored().seats.orders?.core).toMatchObject({ target: T2, count: 3 })
    w.office.stop()
  })

  test('a look that comes back when the member’s base is no longer the one it was asked for leaves nothing: the marks keep what the last change of the base wrote', async () => {
    const gate = latch()
    const w = await world()
    let asked = false

    w.git.repo(SOURCE).branches.add('release/2.5')
    expect(await w.office.set('orders', ['base=release/2.5'])).toStartWith('orders: base release/2.5')
    // Git takes its time over the look that is made for the base `main`, to which he goes back.
    w.knobs.gitGate = command => {
      if (asked || !command.includes(`${B}...${T}`)) return undefined

      asked = true

      return gate.opened
    }
    expect(await w.office.set('orders', ['base=main'])).toStartWith('orders: base main')
    expect(w.stats().coreMarks).toEqual({ seen: [], cut: { branch: BRANCH, base: 'release/2.5' } })
    for (let n = 0; n < 6 && !asked; n++) {
      w.sys.clock.now += 15 * SECOND
      w.office.kick()
      await w.rest()
    }
    expect(asked).toBe(true)
    // He changes the base once more while the look is out: the marks are as empty as before, with another cut.
    expect(await w.office.set('orders', ['base=release/2.5'])).toStartWith('orders: base release/2.5')
    expect(w.stats().coreMarks).toEqual({ seen: [], cut: { branch: BRANCH, base: 'main' } })
    gate.open()
    w.knobs.gitGate = undefined
    await w.settle()
    expect(w.stats().coreMarks).toEqual({ seen: [], cut: { branch: BRANCH, base: 'main' } })
    expect(await w.office.coreSync('orders', [])).toBe('orders: its branch was cut from main; its next order starts from release/2.5')
    w.office.stop()
  })

  test('while a run of the member is at work its own new commit is not tested; the test is made when the run has ended', async () => {
    const gate = latch()
    const w = await world()
    const held = heldWords(M, [F]).join(' ')
    let at = false

    w.git1(heldWords(M, [F]), says('0\n'))
    w.git.repo(SOURCE).behind.set(`${M}..${T}`, 3)
    w.script('orders', async run => {
      // The member commits in its run.
      w.moved(M)
      await answers(run)
      at = true
      await gate.opened
    })
    void w.boss(async manager => {
      await manager.send({ kind: 'ask', to: 'orders', text: 'Which port do you listen on?' })
    })
    await w.until(() => at, 'the run is at work')
    w.sys.clock.now += 15 * SECOND
    w.office.kick()
    await w.until(() => w.stored().seats.orders?.core?.folder === M, 'the look at the new commit is in the file')
    expect(w.stored().seats.orders?.core).toMatchObject({ folder: M, busy: true, count: 2 })
    expect(w.core()).not.toContain(held)
    gate.open()
    await w.settle()
    await w.look(15 * SECOND)
    await w.look()
    expect(w.core()).toContain(held)
    expect(w.stored().seats.orders?.core?.busy).toBeUndefined()
    w.office.stop()
  })

  test('while a sync that ended waits for git’s answer, the commit its run left in the folder is not tested; the test is made when the sync is over', async () => {
    const w = await world()

    w.git.repo(SOURCE).behind.set(`${M}..${T}`, 0)
    // The member merges in the sync’s run; git gives no answer about the sync when the run has ended.
    w.script('orders', () => void w.moved(M))
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.settle()
    expect(w.stats().coreSync?.state).toBe('ended')
    await w.look(15 * SECOND)
    await w.until(() => w.stored().seats.orders?.core?.folder === M, 'the look at the new commit is in the file')
    expect(w.stored().seats.orders?.core).toMatchObject({ folder: M, busy: true, count: 2 })
    expect(w.core().filter(words => words.startsWith(`rev-list --count ${M} --not`))).toEqual([])

    merged(w)
    await w.pass(2 * MINUTE)
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks?.synced).toBe(T)
    expect(w.core()).toContain(heldWords(M, [T, F]).join(' '))
    expect(w.stored().seats.orders?.core?.busy).toBeUndefined()
    w.office.stop()
  })

  test('how the owner’s local base lies to its target is the row’s line `base`, with his folder where he has that branch checked out', async () => {
    const w = await world({ before: sim => void sim.git.repo(SOURCE).core.set(pairWords(B, T).join(' '), says('0\t3\n')) })

    expect(w.row('orders').coreBase).toEqual({ base: 'main', target: 'origin/main', behind: 3, ahead: 0, pull: SOURCE, line: `main · 3 behind origin/main · pull in ${SOURCE}` })

    const local = await world({ remote: false })

    expect(local.row('orders').coreBase).toBeNull()
    expect(local.row('orders').core).toMatchObject({ state: 'behind', target: 'main', local: true, line: '2 commits behind main (local)' })
    w.office.stop()
    local.office.stop()
  })

  test('an office that only looks shows what the office that holds the folder wrote down, and asks git nothing of its own', async () => {
    const w = await world({ before: sim => void sim.git.repo(SOURCE).core.set(pairWords(B, T).join(' '), says('0\t3\n')) })
    const before = w.core().length
    const other = await w.another('second')
    const row = other.office.view().rows.find(one => one.name === 'orders')

    expect(row?.core).toMatchObject({ state: 'behind', count: 2, line: '2 commits behind origin/main' })
    expect(row?.coreBase).toMatchObject({ line: `main · 3 behind origin/main · pull in ${SOURCE}` })
    expect(await other.office.coreSync('orders', [])).toStartWith('the office is not ready')
    expect(w.core().length).toBe(before)
    other.office.stop()
    w.office.stop()
  })
})

describe('`/crew sync <name>`: a sync now', () => {
  test('a run for a sync alone carries what is new of the crew’s memory too, in front of the sync', async () => {
    const w = await world()

    w.sys.files.set(`${OFFICE}/.crew/notes/_shared/1.md`, 'Amounts are in cents.\n\nfor       all\nfrom      manager · - · 2026-11-10 12:00Z · - · boss\n')
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: ')
    await w.settle()
    expect(w.frame(2)).toStartWith(`[crew] Shared notes, for everybody.\n  shared 1 Amounts are in cents.\n\n${FIRST}`)
  })

  test('it starts a run with no message: the prompt carries the sync’s text and no count of messages; with the run’s result git is asked, and on its yes the target is the commit the core is checked against', async () => {
    const w = await world()

    w.script('orders', () => {
      merged(w)

      return { text: 'Merged and corrected the document.' }
    })
    const record = w.stats().record
    const handed = w.handed.length

    expect(record?.task).toBe('onboard')
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.settle()
    expect(w.woke('orders')).toEqual(['o1', ''])
    // The main session is not woken for it.
    expect(w.handed.length).toBe(handed)
    // The run worked on no order: what the seat last did is not rewritten as work on one.
    expect(w.stats().record).toEqual(record)
    expect(w.frame(2)).toContain(FIRST)
    expect(w.frame(2)).not.toContain('0 messages')
    expect(w.frame(2).endsWith(FIRST) || w.frame(2).includes(`${FIRST}\n\n`)).toBe(true)
    expect(w.core()).toContain(holdsWords(T, 'HEAD').join(' '))
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks).toEqual({ synced: T, seen: [F] })
    expect(w.shown.lines.filter(line => line.includes('sync'))).toEqual([])
    await w.look(15 * SECOND)
    await w.look()
    expect(w.row('orders').core).toMatchObject({ state: 'current', line: 'up to date', offer: null })
    // And no second run for it.
    expect(w.runs.length).toBe(2)
    w.office.stop()
  })

  test('the row reads `sync ordered` and then `syncing` while the run is at work, and a second order is refused', async () => {
    const gate = latch()
    const w = await world()
    let during: unknown
    let again = ''

    w.script('orders', async () => {
      during = w.row('orders').core
      again = await w.office.coreSync('orders', [])
      await gate.opened
    })
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.until(() => again !== '', 'the run is at work')
    expect(during).toMatchObject({ state: 'syncing', sign: 'syncing', line: 'syncing', offer: null, ask: null })
    expect(again).toBe('orders is syncing now')
    expect(await w.office.coreSync('orders', ['off'])).toBe('orders is syncing now: stop its run first')
    expect(w.stats().coreSync).toMatchObject({ state: 'sent', how: 'now', commit: T, branch: BRANCH, target: 'origin/main' })
    gate.open()
    await w.settle()
    w.office.stop()
  })

  test('the member’s branch does not hold the commit when its run has ended: the sync is over, nothing is marked, and the owner reads why with the run’s last line', async () => {
    const w = await world()

    w.git1(holdsWords(T, 'HEAD'), NO)
    w.git1(holdsWords(T, `refs/heads/${BRANCH}`), NO)
    w.script('orders', () => ({ text: 'I looked at it.\nThe merge has conflicts in go.mod: I took it back.' }))

    const handed = w.handed.length

    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.settle()
    // The line is for the owner: the main session is not woken with it.
    expect(w.handed.length).toBe(handed)
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks).toEqual({ seen: [F] })
    expect(w.shown.lines.filter(line => line.includes('sync not done'))).toEqual([`orders: sync not done: its branch lacks origin/main (${T.slice(0, 7)}) · it said: The merge has conflicts in go.mod: I took it back.`])
    // It is not sent again by itself.
    await w.pass(2 * MINUTE)
    expect(w.runs.length).toBe(2)
    expect(w.row('orders').core).toMatchObject({ state: 'behind', offer: 'sync' })
    w.office.stop()
  })

  test('git does not know the commit or the branch it is asked about (the member rewrote its history and pruned): that counts as no, the sync is over at once and the row does not read `syncing` for good', async () => {
    const w = await world()

    w.git1(holdsWords(T, 'HEAD'), { code: 128, stdout: '', stderr: `fatal: Not a valid commit name ${T}\n` })
    w.git1(holdsWords(T, `refs/heads/${BRANCH}`), { code: 128, stdout: '', stderr: `fatal: Not a valid object name refs/heads/${BRANCH}\n` })
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.settle()
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks).toEqual({ seen: [F] })
    expect(w.shown.lines.filter(line => line.includes('sync not done'))).toEqual([`orders: sync not done: its branch lacks origin/main (${T.slice(0, 7)}) · it said: ok`])
    expect(w.row('orders').core).toMatchObject({ state: 'behind', offer: 'sync' })
    await w.pass(2 * MINUTE)
    expect(w.runs.length).toBe(2)
    w.office.stop()
  })

  test('the folder moved to another branch during the run: the branch it stood on when the sync was sent is asked too, and its yes counts', async () => {
    const w = await world()

    w.git1(holdsWords(T, 'HEAD'), NO)
    w.git1(holdsWords(T, `refs/heads/${BRANCH}`), YES)
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.settle()
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks?.synced).toBe(T)
    w.office.stop()
  })

  test('git does not answer after the run: the sync stays ended and unmarked, the question is asked again a minute later, and no run is started meanwhile', async () => {
    const w = await world()

    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.settle()
    expect(w.stats().coreSync).toMatchObject({ state: 'ended', commit: T })
    expect(w.row('orders').core).toMatchObject({ state: 'syncing', offer: null })

    const asks = (): number => w.core().filter(words => words === holdsWords(T, 'HEAD').join(' ')).length

    expect(asks()).toBe(1)
    await w.pass(50 * SECOND)
    expect(asks()).toBe(1)
    w.git1(holdsWords(T, 'HEAD'), YES)
    await w.pass(15 * SECOND)
    expect(asks()).toBe(2)
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks?.synced).toBe(T)
    expect(w.runs.length).toBe(2)
    w.office.stop()
  })

  test('a sync that ended is asked about again by an office that starts, and `off` ends it with nothing marked', async () => {
    const w = await world()

    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.settle()
    expect(w.stats().coreSync?.state).toBe('ended')

    const before = w.core().length

    await w.restart()
    expect(w.core(before)).toContain(holdsWords(T, 'HEAD').join(' '))
    expect(w.stats().coreSync?.state).toBe('ended')
    expect(await w.office.coreSync('orders', ['off'])).toBe('orders: sync taken back')
    expect(w.stats().coreSync).toBeUndefined()
    await w.pass(2 * MINUTE)
    expect(w.stats().coreMarks).toEqual({ seen: [F] })
    w.office.stop()
  })

  test('git’s answer comes back after the owner took the sync back: it finds no record, and nothing is marked', async () => {
    const gate = latch()
    const w = await world()

    w.git1(holdsWords(T, 'HEAD'), YES)
    // Git takes its time over the question behind the settlement.
    let asked = false

    w.knobs.gitGate = command => {
      if (!command.includes('--is-ancestor')) return undefined

      asked = true

      return gate.opened
    }
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.until(() => w.stats().coreSync?.state === 'ended' && asked, 'git is asked about the sync that ended')
    expect(await w.office.coreSync('orders', ['off'])).toBe('orders: sync taken back')
    gate.open()
    w.knobs.gitGate = undefined
    await w.settle()
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks).toEqual({ seen: [F] })
    w.office.stop()
  })

  test('the target was rewritten (its new commit does not hold the one the core was checked against): a sync that git confirms marks the new commit; while git does not say whether the target holds the old one, nothing changes', async () => {
    const w = await world()

    w.script('orders', () => void merged(w))
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.settle()
    expect(w.stats().coreMarks?.synced).toBe(T)

    // The target was pushed over: its new commit does not hold the old one.
    w.sys.files.set(`${SOURCE}/.git/refs/remotes/origin/main`, `${T2}\n`)
    w.git.repo(SOURCE).behind.set(`${M}..${T2}`, 2)
    w.git1(knownWords([T, F]), says(`${T}\n${F}\n`))
    w.git1(countWords([T2], [T, F], ''), says('1\n'))
    w.git1(heldWords(M, [T, F]), says('0\n'))
    w.git1(holdsWords(T2, 'HEAD'), YES)
    w.git1(holdsWords(T, T2), CUT)
    await w.look(15 * SECOND)
    await w.look()
    expect(w.row('orders').core).toMatchObject({ state: 'behind', count: 1 })
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.settle()
    // Git did not say whether the target still holds the old commit: the sync waits, and the mark stays.
    expect(w.stats().coreSync).toMatchObject({ state: 'ended', commit: T2 })
    expect(w.stats().coreMarks).toEqual({ synced: T, seen: [F] })
    w.git1(holdsWords(T, T2), NO)
    await w.pass(65 * SECOND)
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks).toEqual({ synced: T2, seen: [F] })
    // The target is the sync's own commit: one question says that it was rewritten.
    expect(w.core().filter(words => words === holdsWords(T, T2).join(' ')).length).toBe(2)
    expect(w.shown.lines.filter(line => line.includes('not done') || line.includes('does not hold'))).toEqual([])
    w.office.stop()
  })

  test('the owner says `done` for today’s commit while git is still asked about a sync that ended on an older one: the late yes changes nothing', async () => {
    const gate = latch()
    const w = await world()

    w.git1(holdsWords(T, 'HEAD'), YES)

    // Git takes its time over the question behind the settlement.
    let asked = false

    w.knobs.gitGate = command => {
      if (asked || !command.includes('--is-ancestor')) return undefined

      asked = true

      return gate.opened
    }
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.until(() => w.stats().coreSync?.state === 'ended' && asked, 'git is asked about the sync that ended')
    // The target moves on, and the member's folder holds its new commit.
    w.sys.files.set(`${SOURCE}/.git/refs/remotes/origin/main`, `${T2}\n`)
    w.git.repo(SOURCE).behind.set(`${F}..${T2}`, 4)
    w.git1(holdsWords(T2, 'HEAD'), YES)
    w.sys.clock.now += 15 * SECOND
    w.office.kick()
    await w.until(() => w.row('orders').behind?.count === 4, 'the office has read the target’s new commit')

    const said = w.office.coreSync('orders', ['done'])

    await w.until(() => w.stats().coreSync === undefined, 'the sync that ended is gone on his word')
    gate.open()
    w.knobs.gitGate = undefined
    expect(await said).toBe(`orders: core checked against origin/main (${T2.slice(0, 7)}), on your word`)
    await w.settle()
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks?.synced).toBe(T2)
    expect(w.shown.lines.filter(line => line.includes('not done'))).toEqual([])
    w.office.stop()
  })

  test('git’s yes was asked with the mark of a moment ago, and a look moved the mark on before it came back: that yes changes nothing, the question is asked again, and the mark is not moved back', async () => {
    const gate = latch()
    const w = await world()
    let asked = false

    // Git gives no answer about the sync when its run has ended.
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.settle()
    expect(w.stats().coreSync).toMatchObject({ state: 'ended', commit: T })
    // The target moves on, and the member's part is the same there as at its mark; git takes its time over that look.
    w.sys.files.set(`${SOURCE}/.git/refs/remotes/origin/main`, `${T2}\n`)
    w.git.repo(SOURCE).behind.set(`${F}..${T2}`, 4)
    w.git1(countWords([T2], [F], ''), says('3\n'))
    w.git1(treeWords(T2, ''), TREE)
    w.git1(treeWords(F, ''), TREE)
    w.git1(knownWords([T2]), says(`${T2}\n`))
    w.git1(countWords([T2], [T2], ''), says('0\n'))
    w.git1(pairWords(B, T2), says('0\t4\n'))
    // The look's last question is the one that waits: the questions of one seat are asked in a line.
    w.knobs.gitGate = command => {
      if (asked || !command.includes(`${B}...${T2}`)) return undefined

      asked = true

      return gate.opened
    }
    w.sys.clock.now += 15 * SECOND
    w.office.kick()
    await w.until(() => asked, 'the look at the new commit is out')
    // A minute after the miss the sync is asked about again, with no mark `synced` yet; its question waits behind the look's.
    w.git1(holdsWords(T, 'HEAD'), YES)
    w.git1(holdsWords(T2, T), NO)
    w.sys.clock.now += 61 * SECOND
    w.office.kick()
    await w.rest()
    gate.open()
    w.knobs.gitGate = undefined
    await w.settle()
    await w.pass(2 * MINUTE)
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks?.synced).toBe(T2)
    expect(w.shown.lines.filter(line => line.includes('not done'))).toEqual([])
    w.office.stop()
  })

  test('git’s answer about a sync he took back comes back when a second sync has ended on another commit: it is not that sync’s answer, and git is asked about the second one', async () => {
    const run = latch()
    const gate = latch()
    const w = await world()
    let at = false
    let asked = false

    w.script('orders', async () => {
      if (at) return undefined

      at = true
      await run.opened

      return { text: 'Merged.' }
    })
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.until(() => at, 'the run is at work')
    // The target moves on during the run, and the look counts for its new commit.
    w.sys.files.set(`${SOURCE}/.git/refs/remotes/origin/main`, `${T2}\n`)
    w.git.repo(SOURCE).behind.set(`${F}..${T2}`, 4)
    w.git1(countWords([T2], [F], ''), says('3\n'))
    w.sys.clock.now += 15 * SECOND
    w.office.kick()
    await w.until(() => w.stored().seats.orders?.core?.target === T2, 'the look at the new commit is in the file')
    // The run ends; git says yes for the first sync's commit, and takes its time over it.
    w.git1(holdsWords(T, 'HEAD'), YES)
    w.knobs.gitGate = command => {
      if (asked || !command.includes('--is-ancestor')) return undefined

      asked = true

      return gate.opened
    }
    run.open()
    await w.until(() => w.stats().coreSync?.state === 'ended' && asked, 'git is asked about the sync that ended')
    expect(w.stats().coreSync).toMatchObject({ state: 'ended', commit: T })
    // He takes it back and orders a second one: it is sent with the target's commit of now, which the folder lacks.
    expect(await w.office.coreSync('orders', ['off'])).toBe('orders: sync taken back')
    w.git1(holdsWords(T2, 'HEAD'), NO)
    w.git1(holdsWords(T2, `refs/heads/${BRANCH}`), NO)
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.until(() => w.stats().coreSync?.state === 'ended' && w.stats().coreSync?.commit === T2, 'the second sync has ended')
    gate.open()
    w.knobs.gitGate = undefined
    await w.settle()
    await w.pass(2 * MINUTE)
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks?.synced).toBeUndefined()
    expect(w.shown.lines.filter(line => line.includes('sync not done'))).toEqual([`orders: sync not done: its branch lacks origin/main (${T2.slice(0, 7)}) · it said: ok`])
    w.office.stop()
  })

  test('a sync ends on a commit that does not hold the one the core is checked against by now, and today’s target holds that one: the mark is the newer one and stays; while git does not say, the sync waits', async () => {
    const gate = latch()
    const w = await world()
    let at = false

    w.script('orders', async () => {
      at = true
      await gate.opened

      return { text: 'Merged.' }
    })
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.until(() => at, 'the run is at work')
    expect(w.stats().coreSync).toMatchObject({ state: 'sent', commit: T })
    // The target moves on during the run, and the member's part is the same there as at its mark: the look moves the mark.
    w.sys.files.set(`${SOURCE}/.git/refs/remotes/origin/main`, `${T2}\n`)
    w.git.repo(SOURCE).behind.set(`${F}..${T2}`, 4)
    w.git1(countWords([T2], [F], ''), says('3\n'))
    w.git1(treeWords(T2, ''), TREE)
    w.git1(treeWords(F, ''), TREE)
    w.sys.clock.now += 15 * SECOND
    w.office.kick()
    await w.until(() => w.stats().coreMarks?.synced === T2, 'the core is checked against the target’s new commit')
    // And on again.
    w.sys.files.set(`${SOURCE}/.git/refs/remotes/origin/main`, `${T3}\n`)
    w.git.repo(SOURCE).behind.set(`${F}..${T3}`, 5)
    w.git1(knownWords([T2]), says(`${T2}\n`))
    w.git1(countWords([T3], [T2], ''), says('1\n'))
    w.sys.clock.now += 15 * SECOND
    w.office.kick()
    await w.until(() => w.stored().seats.orders?.core?.target === T3, 'the look at the newest commit is in the file')
    // The run ends: its folder holds the commit the sync named, which is older than the mark.
    w.git1(holdsWords(T, 'HEAD'), YES)
    w.git1(holdsWords(T2, T), NO)
    w.git1(holdsWords(T2, T3), CUT)
    gate.open()
    await w.settle()
    expect(w.stats().coreSync).toMatchObject({ state: 'ended', commit: T })
    expect(w.stats().coreMarks?.synced).toBe(T2)
    w.git1(holdsWords(T2, T3), YES)
    await w.pass(65 * SECOND)
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks?.synced).toBe(T2)
    expect(w.shown.lines.filter(line => line.includes('not done') || line.includes('does not hold'))).toEqual([])
    w.office.stop()
  })
})

describe('the record of a sync at every end of its run', () => {
  test('a run that fails after the model answered: one yes to now buys one run, no second run is started for the sync, and it rides the next mail', SLOW, async () => {
    const w = await world()
    let n = 0

    w.script('orders', async run => {
      n += 1

      if (n === 1) return { fail: { stderr: 'API Error: 529 overloaded' } }

      await answers(run)
      merged(w)

      return undefined
    })
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.until(() => n === 1 && w.stats().coreSync?.state === 'ordered', 'the failed run is settled')
    expect(w.stats().coreSync).toEqual({ state: 'ordered', how: 'mail', at: expect.any(Number) })
    // The boss said yes to one run. Nothing starts a second one for the sync alone, however long it waits.
    await w.pass(30 * MINUTE)
    expect(n).toBe(1)
    expect(w.row('orders').core).toMatchObject({ state: 'ordered', offer: 'no sync' })
    await w.boss(async manager => {
      await manager.send({ kind: 'ask', to: 'orders', text: 'Which port do you listen on?' })
    })
    await w.settle()
    expect(n).toBe(2)
    expect(w.frame(w.runs.length)).toContain(FIRST)
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks?.synced).toBe(T)
    w.office.stop()
  })

  test('a run that could not be started was not paid for: the sync stays ordered for now and goes when the seat may run again', async () => {
    const w = await world()

    w.script('orders', () => {
      merged(w)

      return undefined
    })
    w.knobs.cannotStart.set('orders', 'spawn claude ENOENT')
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.until(() => w.stats().hold !== undefined && w.stats().coreSync?.state === 'ordered', 'the start that failed is settled')
    expect(w.stats().coreSync).toEqual({ state: 'ordered', how: 'now', at: expect.any(Number) })
    w.knobs.cannotStart.delete('orders')
    expect(await w.office.run('orders')).toBe('orders: running')
    await w.settle()
    expect(w.frame(w.runs.length)).toContain(FIRST)
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks?.synced).toBe(T)
    w.office.stop()
  })

  test('a run the owner stops: the member is paused, the sync stays ordered, and when he resumes it no run starts for the sync alone: it rides the next mail', SLOW, async () => {
    const w = await world()
    let n = 0

    w.script('orders', async run => {
      n += 1

      if (n === 1) {
        await run.stopped

        return
      }

      await answers(run)
      merged(w)
    })
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.until(() => n === 1, 'the run is at work')
    expect(await w.office.halt('orders')).toBe('orders: stopped and paused')
    await w.settle()
    expect(w.stats().coreSync).toEqual({ state: 'ordered', how: 'mail', at: expect.any(Number) })
    expect(w.row('orders').core).toMatchObject({ state: 'ordered', sign: 'sync ordered', offer: 'no sync' })
    await w.pass(2 * MINUTE)
    expect(n).toBe(1)
    expect(await w.office.pause('orders', false)).toBe('orders: resumed')
    await w.pass(30 * MINUTE)
    expect(n).toBe(1)
    await w.boss(async manager => {
      await manager.send({ kind: 'ask', to: 'orders', text: 'Which port do you listen on?' })
    })
    await w.settle()
    expect(n).toBe(2)
    expect(w.frame(w.runs.length)).toContain(FIRST)
    expect(w.stats().coreMarks?.synced).toBe(T)
    w.office.stop()
  })

  test('a run that is cut at the member’s spend limit has not synced: the sync is ordered again, and git is not asked', async () => {
    const w = await world()

    expect(await w.office.limit('orders', '1')).toContain('orders')
    w.script('orders', () => ({ text: LIMIT_CUT, costUsd: 0.4 }))
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.until(() => w.runs.length === 2 && w.runs[1]?.ended === 'ok' && w.stats().coreSync?.state === 'ordered', 'the cut run is settled')
    expect(w.core()).not.toContain(holdsWords(T, 'HEAD').join(' '))
    expect(await w.office.coreSync('orders', ['off'])).toBe('orders: sync taken back')
    await w.settle()
    w.office.stop()
  })

  test('an office that starts and finds a sync that was sent with a run that is gone orders it again for the next mail: nobody knows how far that run came, so no second one is started for it', SLOW, async () => {
    const gate = latch()
    const w = await world()
    let n = 0

    w.script('orders', async run => {
      n += 1

      if (n === 1) {
        await Promise.race([gate.opened, run.stopped])

        return
      }

      await answers(run)
      merged(w)
    })
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.until(() => n === 1, 'the run is at work')
    expect(w.stats().coreSync?.state).toBe('sent')
    // The session is killed: its run dies with it, and the books still say `sent`.
    await w.restart(undefined, 'died')
    await w.pass(30 * MINUTE)
    expect(n).toBe(1)
    expect(w.stats().coreSync).toEqual({ state: 'ordered', how: 'mail', at: expect.any(Number) })
    await w.boss(async manager => {
      await manager.send({ kind: 'ask', to: 'orders', text: 'Which port do you listen on?' })
    })
    await w.settle()
    expect(n).toBe(2)
    expect(w.frame(w.runs.length)).toContain(FIRST)
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks?.synced).toBe(T)
    gate.open()
    w.office.stop()
  })
})

describe('the record of a sync: no end of a run loses it, keeps it for good, or brings it back', () => {
  /** The books as a stopped office left them, with the record of the member's sync as `record` says it. */
  async function books(w: World, record: unknown): Promise<void> {
    w.office.stop()
    await w.rest()

    const path = w.paths.hostFile
    const raw = JSON.parse(w.sys.files.get(path) ?? '{}') as { seats: Record<string, Record<string, unknown>> }

    w.sys.files.set(path, JSON.stringify({ ...raw, seats: { ...raw.seats, orders: { ...raw.seats.orders, coreSync: record } } }))
  }

  test('the member’s session is opened in another terminal right before the start: no run is made, the sync is ordered again with nothing counted against the seat, and it goes when that terminal is closed', async () => {
    const w = await world()
    const session = w.member('orders').sessionId

    w.script('orders', () => void merged(w))
    // The office looked (nobody there) and put the run in flight; the owner opens the session in that moment.
    w.knobs.onAgents = () => {
      if (w.stats().coreSync?.state === 'sent') w.elsewhere.add(session)
    }
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.settle()
    expect(w.runs.length).toBe(1)
    expect(w.stats().coreSync).toEqual({ state: 'ordered', how: 'now', at: expect.any(Number) })
    expect(w.stats()).toMatchObject({ attempts: 0 })
    expect(w.host().inflight).toEqual({})
    expect(w.row('orders').core).toMatchObject({ state: 'ordered', sign: 'sync ordered', offer: 'no sync' })
    await w.pass(2 * MINUTE)
    expect(w.runs.length).toBe(1)
    expect(w.core()).not.toContain(holdsWords(T, 'HEAD').join(' '))

    w.knobs.onAgents = undefined
    w.elsewhere.clear()
    await w.tick(5 * SECOND)
    await w.settle()
    expect(w.runs.length).toBe(2)
    expect(w.frame(2)).toContain(FIRST)
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks?.synced).toBe(T)
    w.office.stop()
  })

  test('the member’s conversation is lost: the run that finds none is no sync, and the run that starts the new conversation carries the text', async () => {
    const w = await world()

    w.script('orders', () => void merged(w))
    w.forget('orders')
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.settle()
    expect(w.runs.at(-1)?.fresh).toBe(true)
    expect(w.frame(w.runs.length)).toContain(FIRST)
    expect(w.core().filter(words => words === holdsWords(T, 'HEAD').join(' ')).length).toBe(1)
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks?.synced).toBe(T)
    w.office.stop()
  })

  test('a run that is held (it loaded without the mod): the sync is ordered again and waits behind the hold, the row offers `no sync`, and `/crew run` says that a run starts', async () => {
    const w = await world()

    w.script('orders', () => void merged(w))
    w.knobs.noMod.add('orders')
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.settle()
    expect(w.stats().hold).toBe('no mod')
    expect(w.stats().coreSync).toEqual({ state: 'ordered', how: 'now', at: expect.any(Number) })
    expect(w.row('orders').core).toMatchObject({ state: 'ordered', sign: 'sync ordered', line: 'sync ordered', offer: 'no sync' })
    expect(w.core()).not.toContain(holdsWords(T, 'HEAD').join(' '))
    // Nothing is tried again by itself while the seat is held.
    await w.pass(3 * MINUTE)
    expect(w.runs.length).toBe(1)

    w.knobs.noMod.delete('orders')
    // No mail waits for the member; the sync he ordered for now does.
    expect(await w.office.run('orders')).toBe('orders: running')
    await w.settle()
    expect(w.runs.length).toBe(2)
    expect(w.frame(2)).toContain(FIRST)
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks?.synced).toBe(T)
    // With nothing left the same command says so.
    expect(await w.office.run('orders')).toBe('orders: nothing waiting')
    w.office.stop()
  })

  test('a held seat whose sync he takes back is started for nothing when the hold is cleared', async () => {
    const w = await world()

    w.knobs.noMod.add('orders')
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.settle()
    expect(await w.office.coreSync('orders', ['off'])).toBe('orders: sync taken back')
    w.knobs.noMod.delete('orders')
    expect(await w.office.run('orders')).toBe('orders: nothing waiting')
    await w.pass(3 * MINUTE)
    expect(w.runs.length).toBe(1)
    expect(w.stats().coreMarks).toEqual({ seen: [F] })
    w.office.stop()
  })

  test('a run that is ended at its time limit: the sync is ordered again for the next mail, and no second run is started for it', SLOW, async () => {
    const w = await world()
    let n = 0

    w.script('orders', async run => {
      n += 1

      if (n === 1) {
        await run.stopped

        return
      }

      await answers(run)
      merged(w)
    })
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.until(() => n === 1, 'the run is at work')
    await w.tick(w.crew().policy.runTimeoutMs + SECOND)
    await w.settle()
    expect(w.runs[1]?.ended).toBe('stopped')
    expect(w.stats()).toMatchObject({ attempts: 1, lastError: 'timeout' })
    expect(w.stats().coreSync).toEqual({ state: 'ordered', how: 'mail', at: expect.any(Number) })
    await w.pass(30 * MINUTE)
    expect(n).toBe(1)
    await w.boss(async manager => {
      await manager.send({ kind: 'ask', to: 'orders', text: 'Which port do you listen on?' })
    })
    await w.settle()
    expect(n).toBe(2)
    expect(w.frame(w.runs.length)).toContain(FIRST)
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks?.synced).toBe(T)
    w.office.stop()
  })

  test('the base is changed while the sync’s run is at work: the record goes with the marks, and the run’s end brings neither back and asks git nothing', async () => {
    const gate = latch()
    const w = await world()
    let changed = ''

    w.git.repo(SOURCE).branches.add('release/2.5')
    w.script('orders', async () => {
      changed = await w.office.set('orders', ['base=release/2.5'])
      await gate.opened
      // The member has merged all the same: its branch holds the commit the text named.
      w.git1(holdsWords(T, 'HEAD'), YES)

      return { text: 'Merged.' }
    })
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.until(() => changed !== '', 'the base is changed during the run')
    expect(changed).toStartWith('orders: base release/2.5')
    expect(w.stats().coreSync).toBeUndefined()
    gate.open()
    await w.settle()
    await w.pass(2 * MINUTE)
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks).toEqual({ seen: [], cut: { branch: BRANCH, base: 'main' } })
    expect(w.core().filter(words => words.startsWith('merge-base --is-ancestor'))).toEqual([])
    expect(w.shown.lines.filter(line => line.includes('sync'))).toEqual([])
    expect(w.runs.length).toBe(2)
    w.office.stop()
  })

  test('the member is let go while the sync’s run is at work: the run is ended, and its end leaves no record and no mark', async () => {
    const w = await world()
    let n = 0

    w.script('orders', async run => {
      n += 1
      await run.stopped
    })
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.until(() => n === 1 && w.stats().coreSync?.state === 'sent', 'the run is at work')
    expect(await fire(w.office, 'orders')).toStartWith('orders was let go')
    await w.settle()
    await w.pass(2 * MINUTE)
    expect(w.host().seats.orders?.coreSync).toBeUndefined()
    expect(w.host().seats.orders?.coreMarks).toBeUndefined()
    expect(w.core().filter(words => words.startsWith('merge-base --is-ancestor'))).toEqual([])
    expect(w.runs.length).toBe(2)
    w.office.stop()
  })

  test('a settlement that is applied twice (the screen was gone at the first try) ends the sync once: one mark, no second run, no line', async () => {
    const w = await world()
    const shown = w.shown.lines
    let thrown = 0

    // The line about what the permission mode refused is written after the record moved: it finds no screen once.
    w.shown.lines = new Proxy(shown, {
      get: (target, key) => {
        if (key !== 'push') return Reflect.get(target, key)

        return (...items: string[]): number => {
          if (thrown++ === 0) throw new Error('the surface is gone')

          return target.push(...items)
        }
      },
    })
    w.script('orders', () => {
      merged(w)

      return { text: 'Merged and corrected the document.', denied: ['git push origin main'] }
    })
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.rest()
    expect(thrown).toBeGreaterThan(0)
    await w.tick(5 * SECOND)
    await w.settle()
    expect(w.office.input().runtime.running).toEqual({})
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks).toEqual({ synced: T, seen: [F] })
    expect(w.shown.lines.filter(line => line.includes('sync not done'))).toEqual([])
    await w.pass(2 * MINUTE)
    expect(w.runs.length).toBe(2)
    w.office.stop()
  })

  test('an office that starts with a sync that was ordered for now starts its run; one that was ordered for the next mail starts none', SLOW, async () => {
    const now = await world()

    now.script('orders', () => void merged(now))
    await books(now, { state: 'ordered', how: 'now', at: now.sys.clock.now })
    await now.restart()
    await now.pass(MINUTE)
    expect(now.runs.length).toBe(2)
    expect(now.frame(2)).toContain(FIRST)
    expect(now.stats().coreMarks?.synced).toBe(T)
    now.office.stop()

    const later = await world()

    await books(later, { state: 'ordered', how: 'mail', at: later.sys.clock.now })
    await later.restart()
    await later.pass(10 * MINUTE)
    expect(later.runs.length).toBe(1)
    expect(later.stats().coreSync).toEqual({ state: 'ordered', how: 'mail', at: expect.any(Number) })
    expect(later.row('orders').core).toMatchObject({ state: 'ordered', offer: 'no sync' })
    later.office.stop()
  })

  for (const [what, record] of [
    ['says no way', { state: 'ordered', at: 5 }],
    ['says a way that is none', { state: 'ordered', how: 'soon', at: 5 }],
    ['was sent and names no commit and no way', { state: 'sent', at: 5 }],
    ['ended with a name that is no commit', { state: 'ended', how: 7, commit: 'main', branch: BRANCH, target: 'origin/main' }],
  ] as const) {
    test(`books whose record of a sync ${what} start no run: the sync rides the next mail, and \`off\` takes it back`, async () => {
      const w = await world()

      await books(w, record)
      await w.restart()
      await w.pass(5 * MINUTE)
      expect(w.runs.length).toBe(1)
      expect(w.stats().coreSync).toMatchObject({ state: 'ordered', how: 'mail' })
      expect(w.core().filter(words => words.startsWith('merge-base --is-ancestor'))).toEqual([])
      expect(await w.office.coreSync('orders', ['off'])).toBe('orders: sync taken back')
      w.office.stop()
    })
  }

  test('the books cannot be saved in the step that puts the sync’s run in flight: no run is started, the sync is ordered again, and it goes once when the disk writes again', async () => {
    const w = await world()
    let full = false

    w.script('orders', async run => {
      await answers(run)
      merged(w)
    })
    expect(await w.office.coreSync('orders', ['later'])).toBe('orders: sync ordered for its next mail')
    w.knobs.diskFull = path => full && path.endsWith('host.json')
    await w.boss(async manager => {
      full = true
      await manager.send({ kind: 'ask', to: 'orders', text: 'Which port do you listen on?' })
    })
    await w.pass(MINUTE)
    expect(w.runs.length).toBe(1)
    expect(w.office.input().runtime.running).toEqual({})
    // No run is at work, so the row does not read `syncing`, and he can take the sync back.
    expect(w.stats().coreSync).toEqual({ state: 'ordered', how: 'mail', at: expect.any(Number) })
    expect(w.row('orders').core).toMatchObject({ state: 'ordered', sign: 'sync ordered', offer: 'no sync' })

    full = false
    await w.tick(5 * SECOND)
    await w.settle()
    expect(w.runs.length).toBe(2)
    expect(w.frame(2)).toContain(`${FIRST}\n\n[crew] 1 message`)
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks?.synced).toBe(T)
    w.office.stop()
  })

  test('a compaction carries no sync: one that is ordered for the next mail stays ordered while it runs and after it', async () => {
    const gate = latch()
    const w = await world()

    expect(await w.office.coreSync('orders', ['later'])).toBe('orders: sync ordered for its next mail')
    w.knobs.compactGate = gate.opened
    await w.office.compact('orders')
    await w.until(() => w.office.input().runtime.running.orders?.compact === true, 'the compaction is at work')
    expect(w.stats().coreSync).toEqual({ state: 'ordered', how: 'mail', at: expect.any(Number) })
    expect(w.row('orders').core).toMatchObject({ state: 'ordered', offer: 'no sync' })
    gate.open()
    await w.settle()
    await w.pass(2 * MINUTE)
    expect(w.compactions).toEqual(['orders'])
    expect(w.runs.length).toBe(1)
    expect(w.stats().coreSync).toEqual({ state: 'ordered', how: 'mail', at: expect.any(Number) })
    expect(w.core().filter(words => words.startsWith('merge-base --is-ancestor'))).toEqual([])
    w.office.stop()
  })

  test('a run for mail ends while a sync that ended still waits for git: the record stays as it is, that mail carries no second text, and git’s yes marks the commit', async () => {
    const w = await world()

    // Git gives no answer about the sync when its run has ended.
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.settle()
    expect(w.stats().coreSync).toMatchObject({ state: 'ended', how: 'now', commit: T })
    await w.boss(async manager => {
      await manager.send({ kind: 'ask', to: 'orders', text: 'Which port do you listen on?' })
    })
    await w.settle()
    expect(w.runs.length).toBe(3)
    expect(w.frame(3)).not.toContain('asks for a sync')
    expect(w.stats().coreSync).toMatchObject({ state: 'ended', how: 'now', commit: T })
    expect(w.row('orders').core).toMatchObject({ state: 'syncing', offer: null })
    merged(w)
    await w.pass(2 * MINUTE)
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks?.synced).toBe(T)
    expect(w.runs.length).toBe(3)
    w.office.stop()
  })

  test('the member’s own window is open: `now` is refused with the two ways that work, the question offers no `now`, and `done` marks what he told it there with no run', async () => {
    const w = await world()

    await writeBeat(w.sys, OFFICE, 'orders', { sessionId: w.member('orders').sessionId, at: w.sys.clock.now, open: true })
    await w.tick(5 * SECOND)
    expect(w.office.input().runtime.windows).toEqual({ orders: 'open' })
    expect(await w.office.coreSync('orders', [])).toBe('orders: its window is open: close it, then sync. Or tell it there, then /crew sync orders done')
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.row('orders').core?.ask).toMatchObject({ question: `Sync orders? It merges origin/main into ${BRANCH} and corrects its core. Its window is open: the sync rides its next mail.`, now: null, later: 'with its next mail', no: 'no' })
    // He tells the member there, and it merges.
    merged(w)
    expect(await w.office.coreSync('orders', ['done'])).toBe(`orders: core checked against origin/main (${T.slice(0, 7)}), on your word`)
    expect(w.stats().coreMarks).toEqual({ synced: T, seen: [F] })
    await w.pass(2 * MINUTE)
    expect(w.runs.length).toBe(1)
    w.office.stop()
  })
})

describe('`/crew sync <name> later`: the sync rides the next mail', () => {
  test('it starts no run; the member’s next mail carries the text once, in front of its messages, and the mail after it carries none', SLOW, async () => {
    const w = await world()

    expect(await w.office.coreSync('orders', ['later'])).toBe('orders: sync ordered for its next mail')
    await w.pass(30 * MINUTE)
    expect(w.runs.length).toBe(1)
    expect(w.row('orders').core).toMatchObject({ state: 'ordered', line: 'sync ordered', offer: 'no sync' })

    w.script('orders', async run => {
      await answers(run)
      merged(w)
    })
    await w.boss(async manager => {
      await manager.send({ kind: 'ask', to: 'orders', text: 'Which port do you listen on?' })
    })
    await w.settle()
    expect(w.runs.length).toBe(2)
    expect(w.frame(2)).toContain(`${FIRST}\n\n[crew] 1 message`)
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks?.synced).toBe(T)

    w.script('orders', answers)
    await w.boss(async manager => {
      await manager.send({ kind: 'ask', to: 'orders', text: 'And which database?' })
    })
    await w.settle()
    expect(w.runs.length).toBe(3)
    expect(w.frame(3)).not.toContain('asks for a sync')
    w.office.stop()
  })

  test('a clear does not end it: the new conversation’s first mail carries the text', async () => {
    const w = await world()

    expect(await w.office.coreSync('orders', ['later'])).toBe('orders: sync ordered for its next mail')
    expect(await w.office.clear('orders')).toContain('orders')
    expect(w.stats().coreSync).toEqual({ state: 'ordered', how: 'mail', at: expect.any(Number) })
    expect(w.stats().coreMarks).toEqual({ seen: [F] })
    await w.boss(async manager => {
      await manager.send({ kind: 'ask', to: 'orders', text: 'Which port do you listen on?' })
    })
    await w.settle()
    expect(w.runs[1]?.fresh).toBe(true)
    expect(w.frame(2)).toContain(FIRST)
    w.office.stop()
  })

  test('`off` takes it back: the next mail carries no sync, and nothing is marked', async () => {
    const w = await world()

    expect(await w.office.coreSync('orders', ['off'])).toBe('orders: no sync is ordered')
    expect(await w.office.coreSync('orders', ['later'])).toBe('orders: sync ordered for its next mail')
    expect(await w.office.coreSync('orders', ['later'])).toBe('orders: a sync is already ordered · /crew sync orders off takes it back')
    expect(await w.office.coreSync('orders', ['off'])).toBe('orders: sync taken back')
    await w.boss(async manager => {
      await manager.send({ kind: 'ask', to: 'orders', text: 'Which port do you listen on?' })
    })
    await w.settle()
    expect(w.runs.length).toBe(2)
    expect(w.frame(2)).not.toContain('asks for a sync')
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks).toEqual({ seen: [F] })
    w.office.stop()
  })

  test('a member that is working when `now` is ordered: the sync goes when its run has ended, in a run of its own', async () => {
    const gate = latch()
    const w = await world()
    let n = 0
    let answer = ''

    w.script('orders', async run => {
      n += 1

      if (n === 1) {
        answer = await w.office.coreSync('orders', [])
        await answers(run)
        await gate.opened
      } else {
        merged(w)
      }
    })
    void w.boss(async manager => {
      await manager.send({ kind: 'ask', to: 'orders', text: 'Which port do you listen on?' })
    })
    await w.until(() => answer !== '', 'the run is at work')
    expect(answer).toBe('orders: syncs when its run ends')
    expect(w.frame(2)).not.toContain('asks for a sync')
    gate.open()
    await w.settle()
    expect(n).toBe(2)
    expect(w.frame(3)).toContain(FIRST)
    expect(w.stats().coreMarks?.synced).toBe(T)
    w.office.stop()
  })
})

describe('an order whose branch is still to be made', () => {
  const order = async (w: World): Promise<void> => {
    await w.boss(async manager => {
      await manager.work({ action: 'open', title: 'checkout' })
      await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the orders part.' })
    })
    await w.settle()
  }

  test('the target has commits the owner’s local base lacks: the order is followed by the commit to make the branch from', async () => {
    const w = await world({ before: sim => void sim.git.repo(SOURCE).core.set(pairWords(B, T).join(' '), says('0\t3\n')) })

    await order(w)
    expect(w.core()).toContain(branchWords('crew/orders/W-1').join(' '))
    expect(w.frame(2)).toContain(`  Build the orders part.\n[crew] If crew/orders/W-1 does not exist yet, make it from this commit and not from main: git switch -c crew/orders/W-1 ${T}`)
    expect(w.frame(2)).not.toContain('asks for a sync')
    w.office.stop()
  })

  test('the local base has commits of its own too: the branch is made from the base and the commit is merged into it', async () => {
    const w = await world({ before: sim => void sim.git.repo(SOURCE).core.set(pairWords(B, T).join(' '), says('2\t3\n')) })

    await order(w)
    expect(w.frame(2)).toContain(`[crew] If crew/orders/W-1 does not exist yet, make it from main and then merge this commit into it: git switch -c crew/orders/W-1 main, then git merge ${T}`)
    w.office.stop()
  })

  test('the target moved since the last look at the core: git’s answer for the base and the older commit is not used, git is asked for today’s', async () => {
    const w = await world({ before: sim => void sim.git.repo(SOURCE).core.set(pairWords(B, T).join(' '), says('0\t3\n')) })

    expect(w.stored().seats.orders?.core).toMatchObject({ target: T, base: B, pair: [0, 3] })
    w.sys.files.set(`${SOURCE}/.git/refs/remotes/origin/main`, `${T2}\n`)
    w.git1(pairWords(B, T2), says('2\t4\n'))
    await order(w)
    expect(w.frame(2)).toContain(`[crew] If crew/orders/W-1 does not exist yet, make it from main and then merge this commit into it: git switch -c crew/orders/W-1 main, then git merge ${T2}`)
    w.office.stop()
  })

  test('a branch that exists, a local base that holds the target, and a target that is the base itself: no line', async () => {
    const there = await world({ before: sim => void sim.git.repo(SOURCE).core.set(pairWords(B, T).join(' '), says('0\t3\n')) })

    there.git.repo(SOURCE).branches.add('crew/orders/W-1')
    await order(there)
    expect(there.frame(2)).not.toContain('does not exist yet')

    const level = await world({ before: sim => void sim.git.repo(SOURCE).core.set(pairWords(B, T).join(' '), says('2\t0\n')) })

    await order(level)
    expect(level.frame(2)).not.toContain('does not exist yet')

    const local = await world({ remote: false })

    await order(local)
    expect(local.frame(2)).not.toContain('does not exist yet')
    there.office.stop()
    level.office.stop()
    local.office.stop()
  })

  test('a sync rides the mail of such an order: the text tells the member to correct its document when it has made the branch, and names no merge', async () => {
    const w = await world({ before: sim => void sim.git.repo(SOURCE).core.set(pairWords(B, T).join(' '), says('0\t3\n')) })

    expect(await w.office.coreSync('orders', ['later'])).toBe('orders: sync ordered for its next mail')
    await order(w)
    expect(w.frame(2)).toContain(
      [`[crew] The boss asks for a sync. Do this when you have made the branch of your order.`, `That branch holds commit ${T} of origin/main, which your work is cut from. Correct your service document (${DOC}) where it no longer holds. It was last checked against commit ${F}.`].join('\n'),
    )
    expect(w.frame(2)).not.toContain('git merge --abort')
    expect(w.frame(2)).toContain(`git switch -c crew/orders/W-1 ${T}`)
    w.office.stop()
  })

  test('git does not say how the base lies to the target: the mail goes without the sync, which stays ordered for the next one', async () => {
    const w = await world()

    expect(await w.office.coreSync('orders', ['later'])).toBe('orders: sync ordered for its next mail')
    await order(w)
    expect(w.runs.length).toBe(2)
    expect(w.frame(2)).not.toContain('asks for a sync')
    expect(w.frame(2)).not.toContain('does not exist yet')
    expect(w.stats().coreSync).toEqual({ state: 'ordered', how: 'mail', at: expect.any(Number) })
    w.office.stop()
  })
})

describe('`/crew sync <name> done`: the owner says the core is in order', () => {
  test('the member’s folder holds the target’s commit: that commit is the one the core is checked against, a sync that was ordered goes, and no run is started', async () => {
    const w = await world()

    expect(await w.office.coreSync('orders', ['later'])).toBe('orders: sync ordered for its next mail')
    w.git1(holdsWords(T, 'HEAD'), YES)
    expect(await w.office.coreSync('orders', ['done'])).toBe(`orders: core checked against origin/main (${T.slice(0, 7)}), on your word`)
    expect(w.stats().coreMarks).toEqual({ synced: T, seen: [F] })
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.core().filter(words => words.startsWith('merge-base --is-ancestor'))).toEqual([holdsWords(T, 'HEAD').join(' ')])
    await w.settle()
    expect(w.runs.length).toBe(1)
    w.office.stop()
  })

  test('the folder lacks the commit: nothing is marked, and the answer says so; git that does not answer is said as that', async () => {
    const w = await world()

    expect(await w.office.coreSync('orders', ['done'])).toBe('orders: git does not answer about its core')
    w.git1(holdsWords(T, 'HEAD'), NO)
    expect(await w.office.coreSync('orders', ['done'])).toBe(`orders: its branch lacks origin/main (${T.slice(0, 7)})`)
    expect(w.stats().coreMarks).toEqual({ seen: [F] })
    w.office.stop()
  })

  test('the target was rewritten: `done` marks its new commit, which does not hold the one the core was checked against; while git does not say whether it does, nothing changes', async () => {
    const w = await world()

    w.git1(holdsWords(T, 'HEAD'), YES)
    expect(await w.office.coreSync('orders', ['done'])).toStartWith('orders: core checked against origin/main')
    // The target was pushed over: its new commit does not hold the old one.
    w.sys.files.set(`${SOURCE}/.git/refs/remotes/origin/main`, `${T2}\n`)
    w.git.repo(SOURCE).behind.set(`${F}..${T2}`, 2)
    w.git1(holdsWords(T2, 'HEAD'), YES)
    w.git1(holdsWords(T, T2), CUT)
    await w.look(15 * SECOND)
    await w.look()
    expect(await w.office.coreSync('orders', ['done'])).toBe('orders: git does not answer about its core')
    expect(w.stats().coreMarks).toEqual({ synced: T, seen: [F] })
    w.git1(holdsWords(T, T2), NO)
    expect(await w.office.coreSync('orders', ['done'])).toBe(`orders: core checked against origin/main (${T2.slice(0, 7)}), on your word`)
    expect(w.stats().coreMarks).toEqual({ synced: T2, seen: [F] })
    w.office.stop()
  })

  test('`done` for each state of the record: an ordered sync stays on git’s no, a sync that is running refuses it, and one that ended goes before git is asked', async () => {
    const gate = latch()
    const w = await world()
    let during = ''

    // Ordered, and the folder lacks the commit: the order stays.
    expect(await w.office.coreSync('orders', ['later'])).toBe('orders: sync ordered for its next mail')
    w.git1(holdsWords(T, 'HEAD'), NO)
    expect(await w.office.coreSync('orders', ['done'])).toBe(`orders: its branch lacks origin/main (${T.slice(0, 7)})`)
    expect(w.stats().coreSync).toEqual({ state: 'ordered', how: 'mail', at: expect.any(Number) })
    expect(await w.office.coreSync('orders', ['off'])).toBe('orders: sync taken back')

    // Sent: the run is at work.
    w.script('orders', async () => {
      during = await w.office.coreSync('orders', ['done'])
      await gate.opened
    })
    w.git1(holdsWords(T, 'HEAD'), CUT)
    expect(await w.office.coreSync('orders', [])).toStartWith('orders: sync ordered')
    await w.until(() => during !== '', 'the run is at work')
    expect(during).toBe('orders is syncing now')
    expect(w.stats().coreSync?.state).toBe('sent')
    gate.open()
    await w.settle()

    // Ended, and git still gives no answer: the record goes on his word, and nothing is marked.
    expect(w.stats().coreSync?.state).toBe('ended')
    expect(await w.office.coreSync('orders', ['done'])).toBe('orders: git does not answer about its core')
    expect(w.stats().coreSync).toBeUndefined()
    expect(w.stats().coreMarks).toEqual({ seen: [F] })
    await w.pass(2 * MINUTE)
    expect(w.runs.length).toBe(2)
    expect(w.shown.lines.filter(line => line.includes('sync not done'))).toEqual([])
    expect(w.row('orders').core).toMatchObject({ state: 'behind', offer: 'sync' })
    w.office.stop()
  })

  test('it is refused while a run of the member is at work', async () => {
    const gate = latch()
    const w = await world()
    let answer = ''

    w.script('orders', async run => {
      answer = await w.office.coreSync('orders', ['done'])
      await answers(run)
      await gate.opened
    })
    void w.boss(async manager => {
      await manager.send({ kind: 'ask', to: 'orders', text: 'Which port do you listen on?' })
    })
    await w.until(() => answer !== '', 'the run is at work')
    expect(answer).toBe('orders is working: say done when its run has ended')
    gate.open()
    await w.settle()
    w.office.stop()
  })
})

describe('what the command refuses', () => {
  test('a name that is no member, words it does not know, and a core that has nothing to sync', async () => {
    const w = await world({
      before: sim => {
        sim.git.repo(SOURCE).core.set(countWords([T], [F], '').join(' '), says('0\n'))
        // No file of the target is one its branch lacks.
        sim.git.repo(SOURCE).core.set(`merge-base ${F} ${T}`, says(`${F}\n`))
        sim.git.repo(SOURCE).core.set(`rev-parse ${F}^{tree}`, says('1111111111111111111111111111111111111111\n'))
        sim.git.repo(SOURCE).core.set(`rev-parse ${T}^{tree}`, says('1111111111111111111111111111111111111111\n'))
      },
    })

    expect(await w.office.coreSync('nobody', [])).toBe('no member nobody')
    expect(await w.office.coreSync('', [])).toBe(SYNC_USAGE)
    expect(await w.office.coreSync('orders', ['soon'])).toBe(SYNC_USAGE)
    expect(await w.office.coreSync('orders', ['later', 'done'])).toBe(SYNC_USAGE)
    expect(w.row('orders').core).toMatchObject({ state: 'current', offer: null, ask: null })
    expect(await w.office.coreSync('orders', [])).toBe('orders: nothing to sync · origin/main has no file its branch lacks')
    expect(await w.office.coreSync('orders', ['later'])).toBe('orders: nothing to sync · origin/main has no file its branch lacks')
    expect(w.stats().coreSync).toBeUndefined()
    w.office.stop()
  })

  test('a member that is paused is not started for a sync: `now` is refused with the way that works, and `later` is taken', async () => {
    const w = await world()

    expect(await w.office.pause('orders', true)).toBe('orders: paused')
    expect(await w.office.coreSync('orders', [])).toBe('orders is paused · /crew sync orders later rides its next mail')
    expect(w.row('orders').core?.ask).toMatchObject({ question: `Sync orders? It merges origin/main into ${BRANCH} and corrects its core. It is paused: the sync rides its next mail.`, now: null })
    expect(await w.office.coreSync('orders', ['later'])).toBe('orders: sync ordered for its next mail')
    await w.pass(2 * MINUTE)
    expect(w.runs.length).toBe(1)
    w.office.stop()
  })
})
