// The two commits of a seat, read from the files of its git folder, and the count (src/core/refs.ts, src/io/refs.ts)
// on the stand-in machine. The rule these tests hold the reader to is the cost: a look starts no process. Git is
// asked only where no file says it, once for each state, never twice for one seat at a time, and not again within a
// minute of a question that failed. What the files hold and what git answers was recorded from git 2.50.1.

import { describe, expect, test } from 'claude-code/testing'

import { commitOf, commonOf, headOf, refName, sameSource, sourceFrom } from '../src/core/refs'
import type { SyncSeat } from '../src/core/sync'
import { countBehind, countsOf, holds, refsOf } from '../src/io/refs'
import type { Look } from '../src/io/refs'
import { fakeGit } from './helpers/fakegit'
import type { FakeGit, FakeRepo } from './helpers/fakegit'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'

const MINUTE = 60_000
const SHOP = '/code/shop'
const GITDIR = `${SHOP}/.git`
const COPY = '/Users/b/crew/shop/members/payments/repo'
const TREE = `${GITDIR}/worktrees/repo`
const WORK = 'refs/heads/crew/payments/W-3'
const TARGET = 'refs/remotes/origin/main'
const OURS = '607153fafb27a7c52ecf2ace9e23b3b48d7b3cfa'
const THEIRS = '70f2a153d47463277c708e11d1c43e0462ca19e6'
const OTHER = 'b33f94238514475a9ce45eca4c2d436983accdcd'
const LOOK: Look = { folder: COPY, dir: TREE, target: TARGET }
const ASK_OPTS = { timeoutMs: 5000, env: { GIT_NO_LAZY_FETCH: '1' } }

type Lab = { sys: FakeSys; git: FakeGit; repo: FakeRepo; reads: string[]; lists: string[] }

/** The shop repository with the copy of `payments` as a linked working tree on its work branch; `files` are put over the usual ones (undefined takes one away). */
function lab(files: Record<string, string | undefined> = {}): Lab {
  const all: Record<string, string | undefined> = {
    [`${SHOP}/go.mod`]: 'module shop\n',
    [`${COPY}/go.mod`]: 'module shop\n',
    [`${GITDIR}/HEAD`]: 'ref: refs/heads/main\n',
    [`${GITDIR}/config`]: '[core]\n',
    [`${TREE}/HEAD`]: `ref: ${WORK}\n`,
    [`${TREE}/commondir`]: '../..\n',
    [`${GITDIR}/${WORK}`]: `${OURS}\n`,
    [`${GITDIR}/${TARGET}`]: `${THEIRS}\n`,
    ...files,
  }
  const sys = fakeSys({ files: Object.fromEntries(Object.entries(all).flatMap(([path, text]) => (text === undefined ? [] : [[path, text]]))) })
  const git = fakeGit(sys)
  const repo = git.repo(SHOP)
  const reads: string[] = []
  const lists: string[] = []
  const list = sys.list

  git.linked(SHOP, COPY, 'crew/payments/W-3')
  sys.onExec(argv => git.exec(argv) ?? { code: -1, stdout: '', stderr: `no such command: ${argv[0] ?? ''}` })
  sys.onRead((path, stored) => {
    reads.push(path)

    return stored
  })
  sys.list = path => {
    lists.push(path)

    return list(path)
  }

  return { sys, git, repo, reads, lists }
}

/** The refs are packed: no ref has a file of its own, and `packed-refs` was written at the clock's time. */
async function packed(l: Lab, refs: Record<string, string>): Promise<void> {
  for (const path of [...l.sys.files.keys()]) if (path.startsWith(`${GITDIR}/refs/`)) l.sys.files.delete(path)

  l.repo.refs.clear()
  for (const [ref, commit] of Object.entries(refs)) l.repo.refs.set(ref, commit)

  await l.sys.write(`${GITDIR}/packed-refs`, `# pack-refs with: peeled fully-peeled sorted \n${Object.entries(refs).map(([ref, commit]) => `${commit} ${ref}\n`).join('')}`)
}

describe('the words of a git folder\u2019s files', () => {
  test('HEAD: a branch\u2019s ref, a commit\u2019s whole name on no branch, the reftable mark; nothing for anything else', () => {
    expect(headOf(`ref: ${WORK}\n`)).toEqual({ ref: WORK })
    expect(headOf(`${OURS}\n`)).toEqual({ commit: OURS })
    expect(headOf(`${'a'.repeat(64)}\r\n`)).toEqual({ commit: 'a'.repeat(64) })
    expect(headOf('ref: refs/heads/.invalid\n')).toEqual({ tables: true })

    for (const text of [undefined, '', '\n', 'ref: refs/tags/v1\n', 'ref: refs/heads/a b\n', 'ref: refs/heads/../../x\n', 'ref: refs/heads/a\\b\n', `${OURS.slice(0, 39)}\n`, `ref: refs/heads/${'x'.repeat(600)}\n`, 'ref: refs/heads/a\u202eb\n']) expect(headOf(text)).toBeUndefined()
  })

  test('a ref\u2019s file: the commit when its first line is one; nothing for a ref that names another ref', () => {
    expect(commitOf(`${OURS}\n`)).toBe(OURS)
    expect(commitOf(`${OURS}\r\n`)).toBe(OURS)
    expect(commitOf('ref: refs/remotes/origin/main\n')).toBeUndefined()
    expect(commitOf(`${OURS} extra\n`)).toBeUndefined()
    expect(commitOf(undefined)).toBeUndefined()
  })

  test('a ref\u2019s name is taken only when it is safe as a word of a command and as a path below the git folder', () => {
    expect(refName('refs/remotes/origin/release/2.5')).toBe('refs/remotes/origin/release/2.5')

    for (const text of ['main', '--all', 'refs/heads/', 'refs//x', 'refs/heads/../x', 'refs/heads/./x', 'refs/heads/a b', 'refs/heads/a\\b', 'refs/heads/C:x', 'refs/heads/a\nb']) expect(refName(text)).toBeUndefined()
  })

  test('the repository\u2019s git folder: through `commondir` for a linked working tree, the tree\u2019s own without that file; on Windows as git spells the path', () => {
    expect(commonOf(TREE, '../..\n')).toBe(GITDIR)
    expect(commonOf(GITDIR, undefined)).toBe(GITDIR)
    expect(commonOf('C:/my code/shop/.git/worktrees/repo', '../..\r\n')).toBe('C:/my code/shop/.git')
    expect(commonOf('C:\\code\\shop\\.git\\worktrees\\repo', '../..\n')).toBe('C:\\code\\shop\\.git')
    expect(commonOf(TREE, '/elsewhere/.git\n')).toBe('/elsewhere/.git')
    expect(commonOf(TREE, '')).toBe(TREE)
  })

  test('two sources are the same only when they are the same thing in the same state', () => {
    expect(sameSource({ from: 'file', ref: WORK, text: OURS }, { from: 'file', ref: WORK, text: OURS })).toBe(true)
    expect(sameSource({ from: 'file', ref: WORK, text: OURS }, { from: 'file', ref: WORK, text: THEIRS })).toBe(false)
    expect(sameSource({ from: 'file', ref: WORK, text: OURS }, { from: 'file', ref: 'refs/heads/crew/payments/W-4', text: OURS })).toBe(false)
    expect(sameSource({ from: 'head', text: OURS }, { from: 'file', ref: WORK, text: OURS })).toBe(false)
    expect(sameSource({ from: 'packed', ref: WORK, size: 556, mtimeMs: 5 }, { from: 'packed', ref: WORK, size: 556, mtimeMs: 5 })).toBe(true)
    expect(sameSource({ from: 'packed', ref: WORK, size: 556, mtimeMs: 5 }, { from: 'packed', ref: WORK, size: 556, mtimeMs: 6 })).toBe(false)
    expect(sameSource({ from: 'packed', ref: WORK, size: 556, mtimeMs: 5 }, { from: 'packed', ref: WORK, size: 557, mtimeMs: 5 })).toBe(false)
    expect(sameSource({ from: 'tables', text: 'a.ref\n' }, { from: 'tables', text: 'a.ref\n' })).toBe(true)
    expect(sameSource({ from: 'tables', text: 'a.ref\n' }, { from: 'tables', text: 'b.ref\n' })).toBe(false)
    expect(sameSource(undefined, undefined)).toBe(false)
  })

  test('a source out of a stranger\u2019s JSON: only the four shapes, each with what it must hold', () => {
    expect(sourceFrom({ from: 'head', text: OURS })).toEqual({ from: 'head', text: OURS })
    expect(sourceFrom({ from: 'file', ref: WORK, text: OURS, more: 1 })).toEqual({ from: 'file', ref: WORK, text: OURS })
    expect(sourceFrom({ from: 'packed', ref: WORK, size: 556, mtimeMs: 12 })).toEqual({ from: 'packed', ref: WORK, size: 556, mtimeMs: 12 })
    expect(sourceFrom({ from: 'tables', text: 'a.ref\n' })).toEqual({ from: 'tables', text: 'a.ref\n' })

    for (const value of [null, 'file', [], { from: 'head', text: 'main' }, { from: 'file', ref: '../x', text: OURS }, { from: 'file', ref: WORK, text: 'a\nb' }, { from: 'packed', ref: WORK, size: '556', mtimeMs: 1 }, { from: 'packed', ref: WORK, size: -1, mtimeMs: 1 }, { from: 'tables', text: 'x'.repeat(5000) }, { from: 'other', text: OURS }]) expect(sourceFrom(value)).toBeUndefined()
  })
})

describe('a look at a seat\u2019s two commits', () => {
  test('both refs have a file of their own: four small reads and one listing, no process, and what each commit was read from', async () => {
    const { sys, reads, lists } = lab()
    const refs = refsOf(sys)

    expect(await refs.peek(LOOK, 0)).toEqual({ folder: { ref: WORK, commit: OURS, source: { from: 'file', ref: WORK, text: OURS } }, target: { ref: TARGET, commit: THEIRS, source: { from: 'file', ref: TARGET, text: THEIRS } }, common: GITDIR, shallow: false, due: false })
    expect(reads).toEqual([`${TREE}/HEAD`, `${TREE}/commondir`, `${GITDIR}/${WORK}`, `${GITDIR}/${TARGET}`])
    expect(lists).toEqual([GITDIR])
    expect(sys.execs).toEqual([])
  })

  test('a hundred looks start no process, and `ask` starts none where the files say it all', async () => {
    const { sys } = lab()
    const refs = refsOf(sys)

    for (let n = 0; n < 100; n++) {
      await refs.peek(LOOK, n * 2000)
      await refs.ask(LOOK, n * 2000)
    }

    expect(sys.execs).toEqual([])
  })

  test('the main working tree has no `commondir`: its git folder is the repository\u2019s', async () => {
    const { sys, reads } = lab({ [`${GITDIR}/refs/heads/main`]: `${OTHER}\n` })

    expect(await refsOf(sys).peek({ folder: SHOP, dir: GITDIR, target: TARGET }, 0)).toMatchObject({ folder: { ref: 'refs/heads/main', commit: OTHER }, target: { commit: THEIRS }, common: GITDIR })
    expect(reads).toEqual([`${GITDIR}/HEAD`, `${GITDIR}/commondir`, `${GITDIR}/refs/heads/main`, `${GITDIR}/${TARGET}`])
  })

  test('a folder on no branch: the commit\u2019s whole name is in HEAD itself', async () => {
    const { sys } = lab({ [`${TREE}/HEAD`]: `${OTHER}\n` })

    expect((await refsOf(sys).peek(LOOK, 0))?.folder).toEqual({ ref: '', commit: OTHER, source: { from: 'head', text: OTHER } })
  })

  test('a seat with nothing to compare with: its own commit alone', async () => {
    const { sys, reads } = lab()
    const seen = await refsOf(sys).peek({ folder: COPY, dir: TREE }, 0)

    expect(seen?.folder.commit).toBe(OURS)
    expect(seen?.target).toBeUndefined()
    expect(reads).toEqual([`${TREE}/HEAD`, `${TREE}/commondir`, `${GITDIR}/${WORK}`])
  })

  test('on Windows the tree\u2019s git folder is spelled as git answers it, and the files are found from there', async () => {
    const top = 'C:/my code/shop/.git'
    const sys = fakeSys({ files: { [`${top}/worktrees/repo/HEAD`]: `ref: ${WORK}\r\n`, [`${top}/worktrees/repo/commondir`]: '../..\r\n', [`${top}/${WORK}`]: `${OURS}\n`, [`${top}/${TARGET}`]: `${THEIRS}\n` } })

    expect(await refsOf(sys).peek({ folder: 'C:\\Users\\b\\crew\\shop\\members\\payments\\repo', dir: `${top}/worktrees/repo`, target: TARGET }, 0)).toMatchObject({ folder: { commit: OURS }, target: { commit: THEIRS }, common: top, due: false })
  })

  test('nothing is known where HEAD cannot be read or says nothing usable, and where the target is no ref\u2019s name', async () => {
    const refs = refsOf(lab({ [`${TREE}/HEAD`]: undefined }).sys)

    expect(await refs.peek(LOOK, 0)).toBeUndefined()
    expect(await refsOf(lab({ [`${TREE}/HEAD`]: 'ref: refs/tags/v1\n' }).sys).peek(LOOK, 0)).toBeUndefined()
    expect(await refsOf(lab().sys).peek({ ...LOOK, target: '--all' }, 0)).toBeUndefined()
    expect(await refsOf(lab().sys).peek({ ...LOOK, target: 'refs/heads/../../config' }, 0)).toBeUndefined()
  })

  test('a ref that is nowhere (no file, no packed-refs) has no commit, and git is not asked about it', async () => {
    const { sys } = lab({ [`${GITDIR}/${TARGET}`]: undefined })
    const refs = refsOf(sys)
    const seen = await refs.peek(LOOK, 0)

    await refs.ask(LOOK, 0)

    expect(seen?.target).toEqual({ ref: TARGET, commit: '', source: { from: 'file', ref: TARGET, text: '' } })
    expect(seen?.due).toBe(false)
    expect(sys.execs).toEqual([])
  })

  test('a ref whose file names another ref has no commit here, and git is not asked at every look for it', async () => {
    const { sys } = lab({ [`${GITDIR}/${TARGET}`]: 'ref: refs/remotes/origin/trunk\n' })
    const refs = refsOf(sys)
    const seen = await refs.peek(LOOK, 0)

    await refs.ask(LOOK, 0)

    expect(seen?.target).toEqual({ ref: TARGET, commit: '', source: { from: 'file', ref: TARGET, text: 'ref: refs/remotes/origin/trunk' } })
    expect(seen?.due).toBe(false)
    expect(sys.execs).toEqual([])
  })

  test('the file `shallow` in the repository\u2019s git folder is seen, with no read of its own', async () => {
    const { sys, reads } = lab({ [`${GITDIR}/shallow`]: `${THEIRS}\n` })

    expect((await refsOf(sys).peek(LOOK, 0))?.shallow).toBe(true)
    expect(reads.includes(`${GITDIR}/shallow`)).toBe(false)
  })

  test('his own fetch is seen by the time of FETCH_HEAD; a fetch of his that failed leaves the file empty, and that is no fetch', async () => {
    const l = lab()
    const refs = refsOf(l.sys)

    expect((await refs.peek(LOOK, 0))?.hisFetchAt).toBeUndefined()

    l.sys.clock.now += 5 * MINUTE
    await l.sys.write(`${GITDIR}/FETCH_HEAD`, `${THEIRS}\t\tbranch 'main' of example.com:org/shop\n`)
    expect((await refs.peek(LOOK, 0))?.hisFetchAt).toBe(l.sys.clock.now)

    l.sys.clock.now += 5 * MINUTE
    await l.sys.write(`${GITDIR}/FETCH_HEAD`, '')
    expect((await refs.peek(LOOK, 0))?.hisFetchAt).toBeUndefined()
    expect(l.sys.execs).toEqual([])
  })
})

describe('a session that only looks: does a number that was written down still hold?', () => {
  const stored: SyncSeat = { target: { ref: TARGET, short: 'origin/main', local: false, commit: THEIRS }, commit: OURS, behind: 3, from: { folder: { from: 'file', ref: WORK, text: OURS }, target: { from: 'file', ref: TARGET, text: THEIRS } } }

  test('it holds while both commits are read from the same thing in the same state, and no process is started to know it', async () => {
    const { sys } = lab()

    expect(holds(stored, await refsOf(sys).peek(LOOK, 0))).toBe(true)
    expect(sys.execs).toEqual([])
  })

  test('it does not hold once the folder\u2019s commit moved, the target moved, or the folder stands on another branch at the same commit', async () => {
    expect(holds(stored, await refsOf(lab({ [`${GITDIR}/${WORK}`]: `${OTHER}\n` }).sys).peek(LOOK, 0))).toBe(false)
    expect(holds(stored, await refsOf(lab({ [`${GITDIR}/${TARGET}`]: `${OTHER}\n` }).sys).peek(LOOK, 0))).toBe(false)
    expect(holds(stored, await refsOf(lab({ [`${TREE}/HEAD`]: 'ref: refs/heads/crew/payments/W-4\n', [`${GITDIR}/refs/heads/crew/payments/W-4`]: `${OURS}\n` }).sys).peek(LOOK, 0))).toBe(false)
  })

  test('packed refs need no process either: the number holds while `packed-refs` has the size and time it was counted at', async () => {
    const l = lab()
    const refs = refsOf(l.sys)

    await packed(l, { [WORK]: OURS, [TARGET]: THEIRS })

    const entry = (await l.sys.list(GITDIR)).find(one => one.name === 'packed-refs')
    const written: SyncSeat = { ...stored, from: { folder: { from: 'packed', ref: WORK, size: entry?.size ?? 0, mtimeMs: entry?.mtimeMs ?? 0 }, target: { from: 'packed', ref: TARGET, size: entry?.size ?? 0, mtimeMs: entry?.mtimeMs ?? 0 } } }

    expect(holds(written, await refs.peek(LOOK, 0))).toBe(true)

    l.sys.clock.now += 1000
    await packed(l, { [WORK]: OURS, [TARGET]: OTHER })

    expect(holds(written, await refs.peek(LOOK, 0))).toBe(false)
    expect(l.sys.execs).toEqual([])
  })

  test('in the reftable format one text stands for every ref: a number counted against one target does not hold for a look at another', async () => {
    const list = '0x000000000001-0x000000000004-923e291b.ref\n'
    const files = { [`${TREE}/HEAD`]: 'ref: refs/heads/.invalid\n', [`${GITDIR}/reftable/tables.list`]: list, [`${TREE}/reftable/tables.list`]: list }
    const source = { from: 'tables', text: `${list}\n${list}` } as const
    const written: SyncSeat = { ...stored, from: { folder: source, target: source } }

    expect(holds(written, await refsOf(lab(files).sys).peek(LOOK, 0))).toBe(true)
    expect(holds(written, await refsOf(lab(files).sys).peek({ ...LOOK, target: 'refs/remotes/origin/release' }, 0))).toBe(false)
  })

  test('nothing holds without a number, without what it was read from, when the look compared with another ref, or when the look read nothing', async () => {
    const seen = await refsOf(lab().sys).peek(LOOK, 0)
    const other = await refsOf(lab({ [`${GITDIR}/refs/remotes/origin/release`]: `${THEIRS}\n` }).sys).peek({ ...LOOK, target: 'refs/remotes/origin/release' }, 0)

    expect(holds({ ...stored, behind: undefined }, seen)).toBe(false)
    expect(holds({ ...stored, from: undefined }, seen)).toBe(false)
    expect(holds({ ...stored, target: undefined }, seen)).toBe(false)
    expect(holds(stored, other)).toBe(false)
    expect(holds(stored, undefined)).toBe(false)
    expect(holds(stored, await refsOf(lab().sys).peek({ folder: COPY, dir: TREE }, 0))).toBe(false)
  })
})

describe('refs that are packed', () => {
  test('no ref has a file: the look says what `packed-refs` is (its size and time) and that git is due; one question answers both, with its limit and no lazy fetch', async () => {
    const l = lab()
    const refs = refsOf(l.sys)

    l.sys.clock.now += 1000
    await packed(l, { [WORK]: OURS, [TARGET]: THEIRS })

    const size = l.sys.files.get(`${GITDIR}/packed-refs`)?.length ?? 0
    const first = await refs.peek(LOOK, 0)

    expect(first).toMatchObject({ folder: { ref: WORK, commit: '', source: { from: 'packed', ref: WORK, size, mtimeMs: l.sys.clock.now } }, target: { ref: TARGET, commit: '', source: { from: 'packed', ref: TARGET, size, mtimeMs: l.sys.clock.now } }, due: true })
    expect(l.sys.execs).toEqual([])

    await refs.ask(LOOK, 0)

    expect(l.sys.execs).toEqual([{ argv: ['git', '-C', COPY, 'rev-parse', WORK, TARGET], opts: ASK_OPTS }])
    expect(await refs.peek(LOOK, 2000)).toMatchObject({ folder: { commit: OURS, source: { from: 'packed' } }, target: { commit: THEIRS, source: { from: 'packed' } }, due: false })
  })

  test('git is asked once for a state of `packed-refs`, however often the seat is looked at', async () => {
    const l = lab()
    const refs = refsOf(l.sys)

    await packed(l, { [WORK]: OURS, [TARGET]: THEIRS })

    for (let n = 0; n < 50; n++) {
      if ((await refs.peek(LOOK, n * 2000))?.due === true) await refs.ask(LOOK, n * 2000)
    }

    expect(l.sys.execs.length).toBe(1)
  })

  test('only the ref without a file is asked about', async () => {
    const l = lab()
    const refs = refsOf(l.sys)

    await packed(l, { [WORK]: OURS, [TARGET]: OTHER })
    l.sys.files.set(`${GITDIR}/${TARGET}`, `${THEIRS}\n`)
    await refs.ask(LOOK, 0)

    expect(l.sys.execs.map(one => one.argv)).toEqual([['git', '-C', COPY, 'rev-parse', WORK]])
    // The ref's own file wins over the packed line, as for git.
    expect(await refs.peek(LOOK, 0)).toMatchObject({ folder: { commit: OURS }, target: { commit: THEIRS, source: { from: 'file' } }, due: false })
  })

  test('`packed-refs` changed (its time, or its size): what git said before is not shown, and git is asked once more', async () => {
    const l = lab()
    const refs = refsOf(l.sys)

    await packed(l, { [WORK]: OURS, [TARGET]: THEIRS })
    await refs.ask(LOOK, 0)

    l.sys.clock.now += 5000
    await packed(l, { [WORK]: OURS, [TARGET]: OTHER })

    expect(await refs.peek(LOOK, 5000)).toMatchObject({ folder: { commit: '' }, target: { commit: '' }, due: true })

    await refs.ask(LOOK, 5000)

    expect(l.sys.execs.length).toBe(2)
    expect(await refs.peek(LOOK, 6000)).toMatchObject({ folder: { commit: OURS }, target: { commit: OTHER }, due: false })
  })

  test('a look that found the ref with a file of its own puts the packed answer in doubt: back at the same `packed-refs`, git is asked again', async () => {
    const l = lab()
    const refs = refsOf(l.sys)

    await packed(l, { [WORK]: OURS, [TARGET]: THEIRS })
    await refs.ask(LOOK, 0)

    // The member commits (the ref gets a file), and the file goes away again with `packed-refs` as it was: on a disk
    // whose file times are coarse a second packing can leave it so.
    l.sys.files.set(`${GITDIR}/${WORK}`, `${OTHER}\n`)
    expect((await refs.peek(LOOK, 1000))?.folder).toMatchObject({ commit: OTHER, source: { from: 'file' } })

    l.sys.files.delete(`${GITDIR}/${WORK}`)
    l.repo.refs.set(WORK, OTHER)

    expect(await refs.peek(LOOK, 2000)).toMatchObject({ folder: { commit: '' }, target: { commit: THEIRS }, due: true })

    await refs.ask(LOOK, 2000)

    expect(l.sys.execs.map(one => one.argv.slice(3))).toEqual([['rev-parse', WORK, TARGET], ['rev-parse', WORK]])
    expect((await refs.peek(LOOK, 3000))?.folder.commit).toBe(OTHER)
  })

  test('a target git does not know (a branch never fetched): the answer is kept as "not there", and git is not asked again for that state', async () => {
    const l = lab()
    const refs = refsOf(l.sys)

    await packed(l, { [WORK]: OURS })
    await refs.ask(LOOK, 0)

    expect(await refs.peek(LOOK, 0)).toMatchObject({ folder: { commit: OURS }, target: { ref: TARGET, commit: '' }, due: false })

    for (let n = 1; n < 20; n++) await refs.ask(LOOK, n * MINUTE)

    expect(l.sys.execs.length).toBe(1)
  })

  test('git stops at the first ref it does not know: the ref behind it is asked about by the next question, and then nothing more', async () => {
    const l = lab()
    const refs = refsOf(l.sys)

    // The work branch has no commit yet: neither a file nor a line of `packed-refs`.
    l.repo.branches.delete('crew/payments/W-3')
    await packed(l, { [TARGET]: THEIRS })
    await refs.ask(LOOK, 0)

    expect(await refs.peek(LOOK, 0)).toMatchObject({ folder: { commit: '' }, target: { commit: '' }, due: true })

    await refs.ask(LOOK, 0)

    expect(await refs.peek(LOOK, 0)).toMatchObject({ folder: { commit: '' }, target: { commit: THEIRS }, due: false })

    await refs.ask(LOOK, 0)

    expect(l.sys.execs.map(one => one.argv.slice(3))).toEqual([['rev-parse', WORK, TARGET], ['rev-parse', TARGET]])
  })

  test('a question that failed or did not end: not again within a minute, however often the seat is looked at; then once more', async () => {
    const l = lab()
    const refs = refsOf(l.sys)

    await packed(l, { [WORK]: OURS, [TARGET]: THEIRS })
    l.git.script('rev-parse', { code: -1, stdout: '', stderr: 'the command was still running after 5000 ms' })
    await refs.ask(LOOK, 0)

    for (let at = 2000; at < MINUTE; at += 2000) {
      expect((await refs.peek(LOOK, at))?.due).toBe(false)
      await refs.ask(LOOK, at)
    }

    expect(l.sys.execs.length).toBe(1)
    expect((await refs.peek(LOOK, MINUTE))?.due).toBe(true)

    await refs.ask(LOOK, MINUTE)

    expect(l.sys.execs.length).toBe(2)
    expect(await refs.peek(LOOK, MINUTE)).toMatchObject({ folder: { commit: OURS }, target: { commit: THEIRS }, due: false })
  })

  test('an answer that is not what was asked for counts as a failure', async () => {
    const l = lab()
    const refs = refsOf(l.sys)

    await packed(l, { [WORK]: OURS, [TARGET]: THEIRS })

    for (const answer of [{ code: 0, stdout: `${OURS}\n`, stderr: '' }, { code: 0, stdout: 'main\nmain\n', stderr: '' }, { code: 128, stdout: '', stderr: 'fatal: not a git repository\n' }, { code: 128, stdout: 'something\n', stderr: '' }]) {
      const again = refsOf(l.sys)

      l.git.script('rev-parse', answer)
      await again.ask(LOOK, 0)

      expect(await again.peek(LOOK, 1000)).toMatchObject({ folder: { commit: '' }, target: { commit: '' }, due: false })
    }

    expect((await refs.peek(LOOK, 0))?.due).toBe(true)
  })

  test('never two questions for one seat at a time', async () => {
    const l = lab()
    const refs = refsOf(l.sys)

    await packed(l, { [WORK]: OURS, [TARGET]: THEIRS })

    const first = refs.ask(LOOK, 0)

    expect((await refs.peek(LOOK, 0))?.due).toBe(false)
    await Promise.all([first, refs.ask(LOOK, 0), refs.ask(LOOK, 0)])

    expect(l.sys.execs.length).toBe(1)
  })

  test('the state moved while git answered: the answer may be of either state and is not kept, also when the old state is back afterwards', async () => {
    const l = lab()
    const refs = refsOf(l.sys)

    await packed(l, { [WORK]: OURS, [TARGET]: THEIRS })

    const at = l.sys.clock.now
    const before = l.sys.files.get(`${GITDIR}/packed-refs`) ?? ''

    l.sys.onExec(argv => {
      // The refs move and are packed again while the question runs: git answers for the new state.
      l.repo.refs.set(TARGET, OTHER)
      l.sys.files.set(`${GITDIR}/packed-refs`, `${before}${OTHER} refs/heads/new\n`)

      return l.git.exec(argv) ?? { code: -1, stdout: '', stderr: '' }
    })
    await refs.ask(LOOK, 0)

    // `packed-refs` is as it was before the question, to the byte and the millisecond.
    l.sys.clock.now = at
    await l.sys.write(`${GITDIR}/packed-refs`, before)

    expect(await refs.peek(LOOK, 0)).toMatchObject({ folder: { commit: '' }, target: { commit: '' }, due: true })
  })

  test('a seat that left the team is forgotten: nothing is asked for it, and it is asked about anew when it is back', async () => {
    const l = lab()
    const refs = refsOf(l.sys)

    await packed(l, { [WORK]: OURS, [TARGET]: THEIRS })
    refs.only([COPY])
    await refs.ask(LOOK, 0)
    expect((await refs.peek(LOOK, 0))?.folder.commit).toBe(OURS)

    refs.only([])
    expect((await refs.peek(LOOK, 0))?.folder.commit).toBe('')
    await refs.ask(LOOK, 0)
    expect(l.sys.execs.length).toBe(1)

    refs.only([COPY])
    await refs.ask(LOOK, 0)
    expect(l.sys.execs.length).toBe(2)
    expect((await refs.peek(LOOK, 0))?.folder.commit).toBe(OURS)
  })
})

describe('a repository in the reftable format', () => {
  const LIST = '0x000000000001-0x000000000004-923e291b.ref\n'
  const OWN = '0x000000000001-0x000000000003-f79940fa.ref\n'

  function tables(): Lab {
    return lab({ [`${TREE}/HEAD`]: 'ref: refs/heads/.invalid\n', [`${GITDIR}/${WORK}`]: undefined, [`${GITDIR}/${TARGET}`]: undefined, [`${GITDIR}/reftable/tables.list`]: LIST, [`${TREE}/reftable/tables.list`]: OWN })
  }

  test('there are no ref files: the look reads the two `tables.list`, and git is asked once for the branch and for both commits', async () => {
    const l = tables()
    const refs = refsOf(l.sys)
    const source = { from: 'tables', text: `${LIST}\n${OWN}` }

    l.repo.refs.set(WORK, OURS).set(TARGET, THEIRS)

    expect(await refs.peek(LOOK, 0)).toEqual({ folder: { ref: '', commit: '', source }, target: { ref: TARGET, commit: '', source }, common: GITDIR, shallow: false, due: true })
    expect(l.reads).toEqual([`${TREE}/HEAD`, `${TREE}/commondir`, `${GITDIR}/reftable/tables.list`, `${TREE}/reftable/tables.list`])
    expect(l.sys.execs).toEqual([])

    await refs.ask(LOOK, 0)

    expect(l.sys.execs).toEqual([{ argv: ['git', '-C', COPY, 'rev-parse', 'HEAD', TARGET, '--symbolic-full-name', 'HEAD'], opts: ASK_OPTS }])
    expect(await refs.peek(LOOK, 2000)).toEqual({ folder: { ref: WORK, commit: OURS, source }, target: { ref: TARGET, commit: THEIRS, source }, branch: 'crew/payments/W-3', common: GITDIR, shallow: false, due: false })

    for (let n = 2; n < 30; n++) await refs.ask(LOOK, n * 2000)

    expect(l.sys.execs.length).toBe(1)
  })

  test('each time the text of a `tables.list` changes, git is asked once more', async () => {
    const l = tables()
    const refs = refsOf(l.sys)

    l.repo.refs.set(WORK, OURS).set(TARGET, THEIRS)
    await refs.ask(LOOK, 0)

    // A fetch moved the target: the repository's list has another text, of the same length.
    l.sys.files.set(`${GITDIR}/reftable/tables.list`, LIST.replace('923e291b', 'b11b34b7'))
    l.repo.refs.set(TARGET, OTHER)

    expect(await refs.peek(LOOK, 2000)).toMatchObject({ folder: { commit: '' }, target: { commit: '' }, due: true })

    await refs.ask(LOOK, 2000)

    expect(await refs.peek(LOOK, 4000)).toMatchObject({ folder: { commit: OURS }, target: { commit: OTHER }, branch: 'crew/payments/W-3', due: false })
    expect(l.sys.execs.length).toBe(2)
  })

  test('on no branch git answers `HEAD` for the branch: none', async () => {
    const l = tables()
    const refs = refsOf(l.sys)

    l.repo.trees.set(COPY, '')
    l.repo.refs.set(TARGET, THEIRS)
    await refs.ask(LOOK, 0)

    expect(await refs.peek(LOOK, 0)).toMatchObject({ folder: { ref: '', commit: 'fef4adb254f537c3a2839056c7984f361191f112' }, target: { commit: THEIRS }, branch: '', due: false })
  })

  test('a target git does not know: the folder\u2019s commit is kept, the branch is asked for by one more question, and then nothing more', async () => {
    const l = tables()
    const refs = refsOf(l.sys)

    l.repo.refs.set(WORK, OURS)
    await refs.ask(LOOK, 0)
    await refs.ask(LOOK, 0)
    await refs.ask(LOOK, 0)

    expect(l.sys.execs.map(one => one.argv.slice(3))).toEqual([['rev-parse', 'HEAD', TARGET, '--symbolic-full-name', 'HEAD'], ['rev-parse', 'HEAD', '--symbolic-full-name', 'HEAD']])
    expect(await refs.peek(LOOK, 0)).toMatchObject({ folder: { ref: WORK, commit: OURS }, target: { commit: '' }, branch: 'crew/payments/W-3', due: false })
  })

  test('a list that cannot be read: nothing is known at that look', async () => {
    const l = tables()

    l.sys.files.delete(`${TREE}/reftable/tables.list`)

    expect(await refsOf(l.sys).peek(LOOK, 0)).toBeUndefined()
  })
})

describe('the count', () => {
  test('the command, word for word, in the owner\u2019s repository: 5 s at most and no lazy fetch', async () => {
    const { sys, repo } = lab()

    repo.behind.set(`${OURS}..${THEIRS}`, 3)

    expect(await countBehind(sys, SHOP, OURS, THEIRS)).toBe(3)
    expect(sys.execs).toEqual([{ argv: ['git', '-C', SHOP, 'rev-list', '--count', `${OURS}..${THEIRS}`, '--'], opts: ASK_OPTS }])
    expect(await countBehind(sys, SHOP, OURS, OURS)).toBe(0)
  })

  test('no number where git gives none: a commit it does not know, a time limit, no git, an answer that is no number; and no process for what is no commit\u2019s full name', async () => {
    const { sys, git } = lab()

    expect(await countBehind(sys, SHOP, OURS, OTHER)).toBeUndefined()

    git.script('rev-list', { code: -1, stdout: '', stderr: 'the command was still running after 5000 ms' })
    expect(await countBehind(sys, SHOP, OURS, THEIRS)).toBeUndefined()

    git.script('rev-list', { code: 0, stdout: 'many\n', stderr: '' })
    expect(await countBehind(sys, SHOP, OURS, THEIRS)).toBeUndefined()

    git.missing = true
    expect(await countBehind(sys, SHOP, OURS, THEIRS)).toBeUndefined()

    const before = sys.execs.length

    expect(await countBehind(sys, SHOP, 'main', THEIRS)).toBeUndefined()
    expect(await countBehind(sys, SHOP, OURS.slice(0, 7), THEIRS)).toBeUndefined()
    expect(await countBehind(sys, SHOP, OURS, '--all')).toBeUndefined()
    expect(sys.execs.length).toBe(before)
  })

  test('a number is worked out once for a pair of commits, and again only when the pair is another one', async () => {
    const { sys, repo } = lab()
    const counts = countsOf(sys)

    repo.behind.set(`${OURS}..${THEIRS}`, 3).set(`${OURS}..${OTHER}`, 5)

    expect(counts.get('payments', OURS, THEIRS)).toBeUndefined()
    expect(counts.due('payments', OURS, THEIRS, 0)).toBe(true)
    expect(await counts.count('payments', SHOP, OURS, THEIRS, 0)).toBe(3)

    for (let n = 1; n < 100; n++) expect(await counts.count('payments', SHOP, OURS, THEIRS, n * 2000)).toBe(3)

    expect(sys.execs.length).toBe(1)
    expect(counts.get('payments', OURS, THEIRS)).toBe(3)
    // Another pair: the old number is not this pair's.
    expect(counts.get('payments', OURS, OTHER)).toBeUndefined()
    expect(await counts.count('payments', SHOP, OURS, OTHER, MINUTE)).toBe(5)
    expect(sys.execs.length).toBe(2)
  })

  test('while a seat\u2019s commit moves again and again, at most one count in 10 seconds; the last move is counted as soon as they allow', async () => {
    const { sys, repo } = lab()
    const counts = countsOf(sys)
    const moves = ['1', '2', '3', '4', '5', '6'].map(n => n.repeat(40))

    for (const commit of moves) repo.behind.set(`${commit}..${THEIRS}`, Number(commit[0]))

    // A rebase: the folder's commit is another one at every look, two seconds apart.
    for (const [at, commit] of moves.entries()) await counts.count('payments', SHOP, commit, THEIRS, at * 2000)

    expect(sys.execs.map(one => one.argv[5])).toEqual([`${moves[0]}..${THEIRS}`, `${moves[5]}..${THEIRS}`])
    expect(counts.get('payments', moves[5] ?? '', THEIRS)).toBe(6)

    // The rebase ended on a commit that was never counted, within the 10 seconds: the next looks follow it up.
    const last = '7'.repeat(40)

    repo.behind.set(`${last}..${THEIRS}`, 7)
    expect(await counts.count('payments', SHOP, last, THEIRS, 12_000)).toBeUndefined()
    expect(counts.due('payments', last, THEIRS, 19_000)).toBe(false)
    expect(await counts.count('payments', SHOP, last, THEIRS, 20_000)).toBe(7)
  })

  test('after a count that failed or did not end, none for that seat within a minute; another seat is not held', async () => {
    const { sys, repo, git } = lab()
    const counts = countsOf(sys)

    repo.behind.set(`${OURS}..${THEIRS}`, 3)
    git.script('rev-list', { code: -1, stdout: '', stderr: 'the command was still running after 5000 ms' })

    expect(await counts.count('payments', SHOP, OURS, THEIRS, 0)).toBeUndefined()

    for (let at = 2000; at < MINUTE; at += 2000) expect(await counts.count('payments', SHOP, OURS, THEIRS, at)).toBeUndefined()

    expect(sys.execs.length).toBe(1)
    expect(await counts.count('orders', SHOP, OURS, THEIRS, 2000)).toBe(3)
    expect(await counts.count('payments', SHOP, OURS, THEIRS, MINUTE)).toBe(3)
    expect(sys.execs.length).toBe(3)
  })

  test('never two counts for one seat at a time', async () => {
    const { sys, repo } = lab()
    const counts = countsOf(sys)

    repo.behind.set(`${OURS}..${THEIRS}`, 3).set(`${OURS}..${OTHER}`, 5)

    const first = counts.count('payments', SHOP, OURS, THEIRS, 0)

    expect(counts.due('payments', OURS, OTHER, 60_000)).toBe(false)
    await Promise.all([first, counts.count('payments', SHOP, OURS, THEIRS, 0), counts.count('payments', SHOP, OURS, OTHER, 60_000)])

    expect(sys.execs.length).toBe(1)
  })

  test('a number that was written down for this very pair is taken without a count; a seat that left the team is forgotten', async () => {
    const { sys, repo } = lab()
    const counts = countsOf(sys)

    counts.put('payments', OURS, THEIRS, 3)
    counts.put('orders', 'main', THEIRS, 3)
    counts.put('legacy', OURS, THEIRS, -1)

    expect(await counts.count('payments', SHOP, OURS, THEIRS, 0)).toBe(3)
    expect(counts.get('orders', 'main', THEIRS)).toBeUndefined()
    expect(counts.get('legacy', OURS, THEIRS)).toBeUndefined()
    expect(sys.execs).toEqual([])

    counts.only(['orders'])
    expect(counts.get('payments', OURS, THEIRS)).toBeUndefined()
    expect(counts.due('payments', OURS, THEIRS, 0)).toBe(false)

    repo.behind.set(`${OURS}..${THEIRS}`, 3)
    expect(await counts.count('payments', SHOP, OURS, THEIRS, 0)).toBeUndefined()
    expect(sys.execs).toEqual([])
  })
})
