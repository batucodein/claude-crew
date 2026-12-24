// src/io/git.ts on a fake machine: which commands the office runs, word for word, and what it makes of their answers.
// Git's side is tests/helpers/fakegit.ts, whose answers were recorded from a real git.

import { describe, expect, test } from 'claude-code/testing'

import { standing } from '../src/core/copies'
import type { Tree } from '../src/core/copies'
import { branchOf, copyFile, copyListed, dropCopy, isTracked, lacking, locate, makeCopy, relink, sameFolder, spelled, stateOf, treesOf, uncommitted, untrackedIn, wordsOf } from '../src/io/git'
import { fakeGit } from './helpers/fakegit'
import type { FakeGit, FakeRepo } from './helpers/fakegit'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'

const SHOP = '/Users/b/code/shop'
const OFFICE = '/Users/b/crew/shop'
const COPY = `${OFFICE}/members/catalog/repo`

const FILES = {
  [`${SHOP}/go.mod`]: 'module shop\n',
  [`${SHOP}/services/catalog/main.go`]: 'package catalog\n',
  [`${SHOP}/services/payments/main.go`]: 'package payments\n',
  [`${SHOP}/.env`]: 'KEY=1\r\n',
  [`${SHOP}/services/catalog/secrets/dev.env`]: 'S=1\n',
  [`${SHOP}/services/new/a.txt`]: 'x\n',
}

type Lab = { sys: FakeSys; git: FakeGit; repo: FakeRepo; limits: (number | undefined)[] }

const NO_GIT = 'git was not found: install Git for Windows or put it on PATH'
/** What the engine answers for a command it ended at its time limit. */
const SLOW = { code: -1, stdout: '', stderr: 'the command was still running after 30000 ms' }

/** What a repo knows of its working trees; nothing when it could not be asked. */
async function known(sys: FakeSys, source: string): Promise<Tree[]> {
  const trees = await treesOf(sys, source)

  return Array.isArray(trees) ? trees : []
}

/** The folders among them that count as copies. */
async function copies(sys: FakeSys, source: string): Promise<string[]> {
  return standing(await known(sys, source))
}

/** Takes a folder off the fake disk, as `rm -rf` does. */
function drop(sys: FakeSys, folder: string): void {
  for (const path of [...sys.files.keys()]) if (path.startsWith(`${folder}/`)) sys.files.delete(path)
}

/** A machine with the shop repo on it: one commit on `main`, and a few files git does not track. */
function lab(init: { home?: string; files?: Record<string, string> } = {}): Lab {
  const sys = fakeSys({ home: init.home ?? '/Users/b', files: init.files ?? FILES })
  const git = fakeGit(sys)
  const limits: (number | undefined)[] = []

  const repo = git.repo(SHOP, { untracked: ['.env', 'services/catalog/secrets/', 'services/new/'] })

  sys.onExec((argv, opts) => {
    limits.push(opts?.timeoutMs)

    return git.exec(argv) ?? { code: -1, stdout: '', stderr: `spawn ${argv[0] ?? ''} ENOENT` }
  })

  return { sys, git, repo, limits }
}

describe('locate: which repo a folder lies in (design E24 step 1)', () => {
  test('one command, by its arguments', async () => {
    const { sys, git } = lab()

    await locate(sys, `${SHOP}/services/catalog`)
    expect(git.ran).toEqual([['git', '-C', `${SHOP}/services/catalog`, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--show-prefix', '--git-common-dir']])
  })

  test('the top of a repo, a path inside it, and a folder of one of the boss\u2019s own linked worktrees', async () => {
    const { sys, git } = lab({ files: { ...FILES, '/Users/b/code/shop-feature/services/payments/main.go': 'package payments\n' } })

    git.linked(SHOP, '/Users/b/code/shop-feature', 'feature/x')
    expect(await locate(sys, SHOP)).toEqual({ top: SHOP, owns: '', source: SHOP })
    expect(await locate(sys, `${SHOP}/services/catalog`)).toEqual({ top: SHOP, owns: 'services/catalog', source: SHOP })
    // The main working tree is the source: it outlives the worktree he hired from.
    expect(await locate(sys, '/Users/b/code/shop-feature/services/payments')).toEqual({ top: '/Users/b/code/shop-feature', owns: 'services/payments', source: SHOP })
  })

  test('a failure answers git\u2019s own first line; a git that cannot start says how to get one', async () => {
    const { sys, git } = lab({ files: { ...FILES, '/Users/b/notes/a.md': 'x' } })

    expect(await locate(sys, '/Users/b/notes')).toEqual({ error: 'fatal: not a git repository (or any of the parent directories): .git' })
    git.script('rev-parse', { code: 128, stdout: '', stderr: "fatal: detected dubious ownership in repository at 'E:/code/shop'\nTo add an exception for this directory, call:\n" })
    expect(await locate(sys, SHOP)).toEqual({ error: "fatal: detected dubious ownership in repository at 'E:/code/shop'" })
    git.missing = true
    expect(await locate(sys, SHOP)).toEqual({ error: NO_GIT })
  })

  test('a git that is there and did not answer in time is not "not found": the engine’s own line', async () => {
    const { sys, git } = lab()

    git.script('rev-parse', SLOW)
    expect(await locate(sys, SHOP)).toEqual({ error: 'the command was still running after 30000 ms' })
    // One more question told the two apart.
    expect(git.asked.slice(-2)).toEqual(['rev-parse --path-format=absolute --show-toplevel --show-prefix --git-common-dir', '--version'])
  })

  test('a git older than 2.31 does not know --path-format and prints it back: said plainly', async () => {
    const { sys, git } = lab()

    git.script('rev-parse', { code: 0, stdout: `--path-format=absolute\n${SHOP}\n\n.git\n`, stderr: '' })
    expect(await locate(sys, SHOP)).toEqual({ error: 'git 2.31 or newer is needed' })
  })
})

describe('uncommitted and branchOf (design E24 steps 3 and 6)', () => {
  test('a repo with no commit yet; a hired path that is on disk and in no commit', async () => {
    const { sys, git } = lab()

    expect(await uncommitted(sys, SHOP, '')).toBeUndefined()
    expect(await uncommitted(sys, SHOP, 'services/catalog')).toBeUndefined()
    expect(await uncommitted(sys, SHOP, 'services/new')).toBe('path')
    expect(git.ran.slice(-2)).toEqual([
      ['git', '-C', SHOP, 'cat-file', '-e', 'HEAD^{tree}'],
      ['git', '-C', SHOP, 'cat-file', '-e', 'HEAD:services/new'],
    ])

    const empty = fakeSys({ files: { '/code/fresh/README.md': 'x' } })
    const fresh = fakeGit(empty)

    fresh.repo('/code/fresh', { empty: true })
    empty.onExec(argv => fresh.exec(argv) ?? { code: -1, stdout: '', stderr: '' })
    expect(await uncommitted(empty, '/code/fresh', '')).toBe('none')
    // The whole repo is asked first: a path is not looked for in a commit that is not there.
    expect(await uncommitted(empty, '/code/fresh', 'src')).toBe('none')
    expect(fresh.asked).toEqual(['cat-file -e HEAD^{tree}', 'cat-file -e HEAD^{tree}'])
  })

  test('a git that did not run says nothing about commits: the reason is the answer, not "no commit yet"', async () => {
    const { sys, git } = lab()

    git.script('cat-file', SLOW)
    expect(await uncommitted(sys, SHOP, 'services/catalog')).toEqual({ error: 'the command was still running after 30000 ms' })
    git.script('cat-file -e HEAD:services/catalog', SLOW)
    expect(await uncommitted(sys, SHOP, 'services/catalog')).toEqual({ error: 'the command was still running after 30000 ms' })
    git.missing = true
    expect(await uncommitted(sys, SHOP, '')).toEqual({ error: NO_GIT })
  })

  test('the branch a working tree is on; none when it stands on a commit', async () => {
    const { sys, git } = lab({ files: { ...FILES, '/Users/b/code/shop-old/go.mod': 'x' } })

    git.linked(SHOP, '/Users/b/code/shop-old', '')
    expect(await branchOf(sys, SHOP)).toBe('main')
    expect(await branchOf(sys, '/Users/b/code/shop-old')).toBe('')
    expect(git.ran.at(-1)).toEqual(['git', '-C', '/Users/b/code/shop-old', 'symbolic-ref', '-q', '--short', 'HEAD'])
  })
})

describe('makeCopy: a worktree on the member’s own branch (design E24 step 5)', () => {
  const input = { top: SHOP, name: 'catalog', path: COPY, root: `${COPY}/services/catalog` }
  const PAYMENTS = `${OFFICE}/members/payments/repo`

  test('asks what the repo knows, adds with the engine’s ten minutes and long paths on, then looks that the root is there', async () => {
    const { sys, git, repo, limits } = lab()

    expect(await makeCopy(sys, input)).toBeUndefined()
    expect([...repo.trees]).toEqual([[SHOP, 'main'], [COPY, 'crew/catalog/_home']])
    expect(git.ran).toEqual([
      ['git', '-C', SHOP, 'worktree', 'list', '--porcelain', '-z'],
      ['git', '-C', SHOP, '-c', 'core.longpaths=true', '-c', 'core.fsmonitor=false', 'worktree', 'add', '-B', 'crew/catalog/_home', COPY, 'HEAD'],
      ['git', '-C', `${COPY}/services/catalog`, 'rev-parse', '--is-inside-work-tree'],
    ])
    expect(limits).toEqual([undefined, 600_000, undefined])
    // The copy holds what is committed and nothing else; his own folder is as it was.
    expect([...sys.files.keys()].filter(path => path.startsWith(`${COPY}/`)).sort()).toEqual([`${COPY}/.git`, `${COPY}/go.mod`, `${COPY}/services/catalog/main.go`, `${COPY}/services/payments/main.go`])
    expect(sys.files.get(`${SHOP}/.env`)).toBe('KEY=1\r\n')
    expect(await copies(sys, SHOP)).toEqual([SHOP, COPY])
  })

  test('something lies at the path already: nothing is asked of git and nothing is touched', async () => {
    const { sys, git } = lab({ files: { ...FILES, [`${COPY}/notes.txt`]: 'mine' } })

    expect(await makeCopy(sys, input)).toBe('exists')
    expect(git.ran).toEqual([])
    expect(sys.files.get(`${COPY}/notes.txt`)).toBe('mine')
  })

  // Recorded: git still knows a copy whose folder was deleted, and the copy holds its branch (`'crew/x/_home' is
  // already used by worktree at '<path>'`, or `'<path>' is a missing but already registered worktree`).
  test('what git still knows at the path is taken away by its own path first, whatever branch it stood on', async () => {
    const { sys, git, repo } = lab()

    await makeCopy(sys, input)
    drop(sys, COPY)
    git.asked.length = 0
    expect(await makeCopy(sys, input)).toBeUndefined()
    expect(git.asked).toEqual(['worktree list --porcelain -z', `worktree remove --force --force ${COPY}`, `worktree add -B crew/catalog/_home ${COPY} HEAD`, 'rev-parse --is-inside-work-tree'])
    // The member stood on a work branch when its folder went: the path is cleared all the same, and that branch stays.
    repo.trees.set(COPY, 'crew/catalog/W-1')
    repo.branches.add('crew/catalog/W-1')
    drop(sys, COPY)
    expect(await makeCopy(sys, input)).toBeUndefined()
    expect([...repo.trees]).toEqual([[SHOP, 'main'], [COPY, 'crew/catalog/_home']])
    expect([...repo.branches].sort()).toEqual(['crew/catalog/W-1', 'crew/catalog/_home', 'main'])
  })

  test('an office that was opened through a link: what git knows at the copy\u2019s real path is found all the same', async () => {
    const { sys, git, repo } = lab({ files: { ...FILES, [`${OFFICE}/crew.json`]: '{}' } })

    await makeCopy(sys, input)
    drop(sys, COPY)
    sys.links.set('/Users/b/o', OFFICE)
    git.asked.length = 0
    expect(await makeCopy(sys, { ...input, path: '/Users/b/o/members/catalog/repo', root: '/Users/b/o/members/catalog/repo/services/catalog' })).toBeUndefined()
    expect(git.asked.slice(0, 2)).toEqual(['worktree list --porcelain -z', `worktree remove --force --force ${COPY}`])
    expect([...repo.trees.keys()]).toEqual([SHOP, '/Users/b/o/members/catalog/repo'])
  })

  test('without it the add is refused, as real git refuses it', async () => {
    const { sys, git } = lab()
    const add = ['git', '-C', SHOP, 'worktree', 'add', '-B', 'crew/catalog/_home', COPY, 'HEAD']

    await makeCopy(sys, input)
    drop(sys, COPY)
    expect(git.exec(add)).toEqual({ code: 128, stdout: '', stderr: `fatal: 'crew/catalog/_home' is already used by worktree at '${COPY}'\n` })
    git.exec(['git', '-C', SHOP, 'worktree', 'add', '-B', 'crew/catalog/other', COPY, 'HEAD'])
    expect(git.exec(['git', '-C', SHOP, 'worktree', 'add', '-B', 'crew/catalog/other', COPY, 'HEAD'])?.stderr).toContain(`fatal: '${COPY}' is a missing but already registered worktree;`)
  })

  // Recorded: `git worktree prune` forgets every working tree whose folder git does not find, and a copy that was
  // moved with its office is one: `fatal: not a git repository`, with what was staged in it.
  test('nothing else is forgotten: a colleague’s copy that was moved with the office, a worktree of the boss’s own that is not there right now', async () => {
    const { sys, git, repo } = lab()

    expect(await makeCopy(sys, { top: SHOP, name: 'payments', path: PAYMENTS, root: PAYMENTS })).toBeUndefined()
    // The office lay at /old/office when payments was hired; his repo still names that place.
    git.moved('/old/office/members/payments/repo', PAYMENTS)
    git.linked(SHOP, '/Volumes/usb/shop-hotfix', 'hotfix')
    git.asked.length = 0
    expect(await makeCopy(sys, input)).toBeUndefined()
    expect(git.asked.filter(words => words.startsWith('worktree prune') || words.startsWith('worktree remove'))).toEqual([])
    expect([...repo.trees.keys()]).toEqual([SHOP, '/old/office/members/payments/repo', '/Volumes/usb/shop-hotfix', COPY])
    // So the moved copy can still be told where it lies now.
    expect(await relink(sys, SHOP, PAYMENTS)).toBe(true)
    expect(await copies(sys, SHOP)).toEqual([SHOP, PAYMENTS, COPY])
  })

  test('an entry elsewhere whose folder is gone and that holds a branch of this member is taken away too (the office lay elsewhere then); another member’s is not', async () => {
    const { sys, git, repo } = lab()

    git.linked(SHOP, '/old/office/members/catalog/repo', 'crew/catalog/_home')
    git.linked(SHOP, '/old/office/members/catalog-2/repo', 'crew/catalog-2/_home')
    expect(await makeCopy(sys, input)).toBeUndefined()
    expect(git.asked).toEqual(['worktree list --porcelain -z', 'worktree remove --force /old/office/members/catalog/repo', `worktree add -B crew/catalog/_home ${COPY} HEAD`, 'rev-parse --is-inside-work-tree'])
    expect([...repo.trees.keys()]).toEqual([SHOP, '/old/office/members/catalog-2/repo', COPY])
  })

  test('git refuses (the branch is held by another office’s copy): its first error line, and what the try made is removed', async () => {
    const { sys, git } = lab({ files: { ...FILES, '/Users/b/crew/other/members/catalog/repo/go.mod': 'x' } })

    git.linked(SHOP, '/Users/b/crew/other/members/catalog/repo', 'crew/catalog/_home')
    expect(await makeCopy(sys, input)).toEqual({ error: "fatal: 'crew/catalog/_home' is already used by worktree at '/Users/b/crew/other/members/catalog/repo'" })
    expect(git.asked).toEqual(['worktree list --porcelain -z', `worktree add -B crew/catalog/_home ${COPY} HEAD`, `worktree remove --force --force ${COPY}`, 'branch -D crew/catalog/_home'])
    // The other office's copy and its branch are still there: git itself refuses to take them.
    expect(await copies(sys, SHOP)).toEqual([SHOP, '/Users/b/crew/other/members/catalog/repo'])
    expect(sys.files.has('/Users/b/crew/other/members/catalog/repo/go.mod')).toBe(true)
  })

  // Recorded: a checkout that is killed midway leaves its worktree locked ("initializing"). One `--force` is refused
  // for it; two make git forget the worktree, and the files that were written stay behind.
  test('the checkout runs out of time: the engine’s reason is the answer; git forgets the worktree and its branch, and the half-made folder is named at the next try', async () => {
    const { sys, git, repo } = lab()

    git.cutOff = true
    expect(await makeCopy(sys, input)).toEqual({ error: 'the command was still running after 600000 ms' })
    expect(git.asked.slice(-2)).toEqual([`worktree remove --force --force ${COPY}`, 'branch -D crew/catalog/_home'])
    expect([...repo.trees.keys()]).toEqual([SHOP])
    expect([...repo.branches]).toEqual(['main'])
    expect([...sys.files.keys()].filter(path => path.startsWith(`${COPY}/`)).sort()).toEqual([`${COPY}/.git`, `${COPY}/go.mod`])
    expect(await makeCopy(sys, input)).toBe('exists')
  })

  test('a cut-off checkout nobody cleaned up (the terminal was closed on it): it is no copy, and once its folder is removed the next try takes its locked entry away and makes the copy', async () => {
    const { sys, git, repo } = lab()

    // What the killed command leaves when no clean-up follows it.
    git.cutOff = true
    git.exec(['git', '-C', SHOP, 'worktree', 'add', '-B', 'crew/catalog/_home', COPY, 'HEAD'])
    expect([...repo.locked]).toEqual([COPY])
    // His repo lists it, locked: a tree with most of its files missing is not taken for a copy.
    expect((await treesOf(sys, SHOP))).toEqual([
      { path: SHOP, branch: 'refs/heads/main', gone: false },
      { path: COPY, branch: 'refs/heads/crew/catalog/_home', gone: false, lock: 'initializing' },
    ])
    expect(await copies(sys, SHOP)).toEqual([SHOP])
    expect(await copyListed(sys, await known(sys, SHOP), COPY)).toBe(false)
    expect(await makeCopy(sys, input)).toBe('exists')
    drop(sys, COPY)

    // A locked worktree is never pruned and holds the branch; one `--force` does not remove it (recorded).
    expect(git.exec(['git', '-C', SHOP, 'worktree', 'remove', '--force', COPY])?.code).toBe(128)
    expect(await makeCopy(sys, input)).toBeUndefined()
    expect(git.asked).toContain(`worktree remove --force --force ${COPY}`)
    expect([...repo.locked]).toEqual([])
    expect([...repo.trees]).toEqual([[SHOP, 'main'], [COPY, 'crew/catalog/_home']])
    expect(sys.files.get(`${COPY}/services/catalog/main.go`)).toBe('package catalog\n')
  })

  test('the copy is made and the member’s root is not in it: git’s line, and the copy and its branch are taken away again', async () => {
    const { sys, repo } = lab()

    expect(await makeCopy(sys, { ...input, root: `${COPY}/services/gone` })).toEqual({ error: `fatal: cannot change to '${COPY}/services/gone': No such file or directory` })
    expect([...sys.files.keys()].filter(path => path.startsWith(OFFICE))).toEqual([])
    expect(await copies(sys, SHOP)).toEqual([SHOP])
    expect([...repo.branches]).toEqual(['main'])
    // Taking away what is not there is no failure.
    await dropCopy(sys, SHOP, 'catalog', COPY)
    expect([...repo.branches]).toEqual(['main'])
  })
})

describe('makeCopy, again: the copy of a member that had one is made anew (design E24, /crew run)', () => {
  const input = { top: SHOP, name: 'catalog', path: COPY, root: `${COPY}/services/catalog` }

  /** A member with a copy, whose folder was then deleted; his own folder has since moved to a branch without the member’s path. */
  async function gone(): Promise<Lab> {
    const made = lab()

    await makeCopy(made.sys, input)
    drop(made.sys, COPY)
    made.sys.files.delete(`${SHOP}/services/catalog/main.go`)
    made.sys.files.delete(`${SHOP}/services/catalog/secrets/dev.env`)
    made.git.ran.length = 0
    made.git.asked.length = 0

    return made
  }

  test('on the member’s own branch when his repo still has it: the commit it is parked at holds the member’s path, whatever his folder has checked out', async () => {
    const { sys, git, repo } = await gone()

    expect(await makeCopy(sys, { ...input, again: true })).toBeUndefined()
    expect(git.ran).toEqual([
      ['git', '-C', SHOP, 'worktree', 'list', '--porcelain', '-z'],
      ['git', '-C', SHOP, 'worktree', 'remove', '--force', '--force', COPY],
      ['git', '-C', SHOP, 'rev-parse', '--verify', '--quiet', 'refs/heads/crew/catalog/_home'],
      ['git', '-C', SHOP, '-c', 'core.longpaths=true', '-c', 'core.fsmonitor=false', 'worktree', 'add', COPY, 'crew/catalog/_home'],
      ['git', '-C', `${COPY}/services/catalog`, 'rev-parse', '--is-inside-work-tree'],
    ])
    expect(sys.files.get(`${COPY}/services/catalog/main.go`)).toBe('package catalog\n')
    expect([...repo.trees]).toEqual([[SHOP, 'main'], [COPY, 'crew/catalog/_home']])
  })

  test('made the way a hire makes it (from the commit his folder stands at), the member’s path would not be in it', async () => {
    const { sys } = await gone()

    expect(await makeCopy(sys, input)).toEqual({ error: `fatal: cannot change to '${COPY}/services/catalog': No such file or directory` })
  })

  test('a try that fails takes its worktree away and leaves the member’s branch: this try did not make it', async () => {
    const { sys, git, repo } = await gone()

    git.script('worktree add', { code: 128, stdout: '', stderr: "Preparing worktree (checking out 'crew/catalog/_home')\nfatal: could not create work tree dir: Permission denied\n" })
    expect(await makeCopy(sys, { ...input, again: true })).toEqual({ error: 'fatal: could not create work tree dir: Permission denied' })
    expect(git.asked.at(-1)).toBe(`worktree remove --force --force ${COPY}`)
    expect(git.asked.filter(words => words.startsWith('branch -D'))).toEqual([])
    expect([...repo.branches].sort()).toEqual(['crew/catalog/_home', 'main'])
    // The next try goes through.
    expect(await makeCopy(sys, { ...input, again: true })).toBeUndefined()
  })

  test('the branch is gone from his repo: made as at a hire, and the branch with it', async () => {
    const { sys, git, repo } = lab()

    await makeCopy(sys, input)
    drop(sys, COPY)
    git.exec(['git', '-C', SHOP, 'worktree', 'remove', '--force', COPY])
    git.exec(['git', '-C', SHOP, 'branch', '-D', 'crew/catalog/_home'])
    git.asked.length = 0
    expect(await makeCopy(sys, { ...input, again: true })).toBeUndefined()
    expect(git.asked).toEqual(['worktree list --porcelain -z', 'rev-parse --verify --quiet refs/heads/crew/catalog/_home', `worktree add -B crew/catalog/_home ${COPY} HEAD`, 'rev-parse --is-inside-work-tree'])
    expect([...repo.branches].sort()).toEqual(['crew/catalog/_home', 'main'])
  })
})

// Recorded: after `mv office office2` his repo names the old folder of every copy and calls it prunable; git asked
// inside a moved copy still answers; `git -C <repo> worktree repair <new folder>` relinks it, staged changes and all.
// Also recorded: asked of a folder that is not that entry's own (a worktree of another repo, a copied folder), the
// same command hands the entry of a colleague's copy to it, because every copy's folder is called `repo`.
describe('relink: a copy that was moved with its office is made known to its repo again (design E24 step 6)', () => {
  const WAS = '/old/place/shop/members/catalog/repo'

  async function moved(): Promise<Lab> {
    const made = lab()

    await makeCopy(made.sys, { top: SHOP, name: 'catalog', path: COPY, root: COPY })
    made.git.moved(WAS, COPY)
    made.git.ran.length = 0
    made.git.asked.length = 0

    return made
  }

  test('his repo names the old folder and calls it gone; told where the copy lies now, it lists it again', async () => {
    const { sys, git, repo } = await moved()

    expect(await treesOf(sys, SHOP)).toEqual([
      { path: SHOP, branch: 'refs/heads/main', gone: false },
      { path: WAS, branch: 'refs/heads/crew/catalog/_home', gone: true },
    ])
    expect(await copyListed(sys, await known(sys, SHOP), COPY)).toBe(false)
    git.ran.length = 0
    expect(await relink(sys, SHOP, COPY)).toBe(true)
    expect(git.ran).toEqual([
      ['git', '-C', COPY, 'rev-parse', '--path-format=absolute', '--git-common-dir'],
      ['git', '-C', SHOP, 'rev-parse', '--path-format=absolute', '--git-common-dir'],
      ['git', '-C', COPY, 'symbolic-ref', '-q', '--short', 'HEAD'],
      ['git', '-C', SHOP, 'worktree', 'list', '--porcelain', '-z'],
      ['git', '-C', SHOP, 'worktree', 'repair', COPY],
    ])
    expect([...repo.trees]).toEqual([[SHOP, 'main'], [COPY, 'crew/catalog/_home']])
    expect(await copyListed(sys, await known(sys, SHOP), COPY)).toBe(true)
    // The files in it were not touched.
    expect(sys.files.get(`${COPY}/go.mod`)).toBe('module shop\n')
  })

  test('a folder that is not there, or is no working tree of any repo: git is not asked to repair anything', async () => {
    const { sys, git } = lab({ files: { ...FILES, [`${COPY}/left-over.txt`]: 'x' } })

    expect(await relink(sys, SHOP, `${OFFICE}/members/nobody/repo`)).toBe(false)
    expect(git.asked).toEqual([])
    expect(await relink(sys, SHOP, COPY)).toBe(false)
    expect(git.asked).toEqual(['rev-parse --path-format=absolute --git-common-dir'])
  })

  test('a copy whose entry his repo has forgotten (he pruned): nothing to relink', async () => {
    const { sys, git, repo } = await moved()

    git.exec(['git', '-C', SHOP, 'worktree', 'prune'])
    expect([...repo.trees.keys()]).toEqual([SHOP])
    git.asked.length = 0
    expect(await relink(sys, SHOP, COPY)).toBe(false)
    expect(git.asked).toEqual(['rev-parse --path-format=absolute --git-common-dir'])
  })

  test('a copy that lies where his repo says it does is left alone', async () => {
    const { sys, git } = lab()

    await makeCopy(sys, { top: SHOP, name: 'catalog', path: COPY, root: COPY })
    expect(await relink(sys, SHOP, COPY)).toBe(false)
    expect(git.asked.filter(words => words.startsWith('worktree repair'))).toEqual([])
  })

  test('a working tree of another repo is never handed an entry of this one, though a branch of that name is free here', async () => {
    const { sys, git } = lab({ files: { ...FILES, '/Users/b/code/site/index.html': 'x' } })

    git.repo('/Users/b/code/site')
    // The folder is a copy of the other repo, on a branch whose name this repo knows too, at a folder that is gone.
    git.exec(['git', '-C', '/Users/b/code/site', 'worktree', 'add', '-B', 'crew/catalog/_home', COPY, 'HEAD'])
    git.linked(SHOP, WAS, 'crew/catalog/_home')
    expect(await relink(sys, SHOP, COPY)).toBe(false)
    expect(git.asked.filter(words => words.startsWith('worktree repair'))).toEqual([])
  })

  test('a folder that was copied, not moved (the one his repo names is still there), a copy that stands on no branch, a branch two entries hold: not relinked', async () => {
    const { sys, git, repo } = await moved()

    sys.files.set(`${WAS}/go.mod`, 'module shop\n')
    expect(await relink(sys, SHOP, COPY)).toBe(false)
    sys.files.delete(`${WAS}/go.mod`)
    repo.trees.set(WAS, '')
    expect(await relink(sys, SHOP, COPY)).toBe(false)
    // Two entries hold the copy's branch (he forced a second checkout of it): which of them is the copy's is a guess.
    repo.trees.set(WAS, 'crew/catalog/_home')
    git.linked(SHOP, '/old/elsewhere/repo', 'crew/catalog/_home')
    expect(await relink(sys, SHOP, COPY)).toBe(false)
    expect(git.asked.filter(words => words.startsWith('worktree repair'))).toEqual([])
  })
})

// The fake git of the tests is held to what real git answered (build notes of 2026-11-11): the office's rules above
// rest on these answers, so they are pinned where a later edit of the fake would be seen.
describe('the fake git answers as real git 2.50.1 was recorded to', () => {
  const run = (git: FakeGit, ...words: string[]): { code: number; stdout: string; stderr: string } => git.exec(['git', '-C', SHOP, ...words]) ?? { code: -2, stdout: '', stderr: 'not played' }

  test('worktree remove: an entry whose folder is gone goes without a word; a locked one needs both forces; a folder without its .git is not removed', () => {
    const { sys, git, repo } = lab()

    run(git, 'worktree', 'add', '-B', 'crew/x/_home', COPY, 'HEAD')
    drop(sys, COPY)
    expect(run(git, 'worktree', 'list', '--porcelain').stdout).toContain('prunable gitdir file points to non-existent location')
    expect(run(git, 'worktree', 'remove', '--force', COPY)).toEqual({ code: 0, stdout: '', stderr: '' })
    expect([...repo.trees.keys()]).toEqual([SHOP])
    expect([...repo.branches].sort()).toEqual(['crew/x/_home', 'main'])
    expect(run(git, 'worktree', 'remove', '--force', COPY)).toEqual({ code: 128, stdout: '', stderr: `fatal: '${COPY}' is not a working tree\n` })

    // A checkout that was cut off: locked. Its folder gone altogether, then there again without a `.git`.
    git.cutOff = true
    run(git, 'worktree', 'add', '-B', 'crew/x/_home', COPY, 'HEAD')
    expect(run(git, 'worktree', 'list', '--porcelain').stdout).toContain('locked initializing\n')
    drop(sys, COPY)
    expect(run(git, 'worktree', 'list', '--porcelain').stdout).not.toContain('prunable')
    run(git, 'worktree', 'prune')
    expect([...repo.trees.keys()]).toEqual([SHOP, COPY])
    expect(run(git, 'worktree', 'remove', '--force', COPY).stderr).toBe("fatal: cannot remove a locked working tree, lock reason: initializing\nuse 'remove -f -f' to override or unlock first\n")
    sys.files.set(`${COPY}/left.txt`, 'x')
    expect(run(git, 'worktree', 'remove', '--force', '--force', COPY)).toEqual({ code: 128, stdout: '', stderr: `fatal: validation failed, cannot remove working tree: '${COPY}/.git' does not exist\n` })
    drop(sys, COPY)
    expect(run(git, 'worktree', 'remove', '--force', '--force', COPY)).toEqual({ code: 0, stdout: '', stderr: '' })
    expect([...repo.trees.keys()]).toEqual([SHOP])
  })

  test('the git folder of a linked working tree: named after the last part of its path, with the first free number where that is taken; a name that was freed goes to the next tree made', () => {
    const { sys, git } = lab()
    const copy = (name: string): string => `${OFFICE}/members/${name}/repo`
    const add = (name: string): number => run(git, 'worktree', 'add', '-B', `crew/${name}/_home`, copy(name), 'HEAD').code
    const dirOf = (name: string): string => (git.exec(['git', '-C', copy(name), 'rev-parse', '--absolute-git-dir'])?.stdout ?? '').trim()

    // Every member's copy ends in `repo`: the second one of a repo cannot have the name of the first.
    expect([add('orders'), add('payments')]).toEqual([0, 0])
    expect([dirOf('orders'), dirOf('payments')]).toEqual([`${SHOP}/.git/worktrees/repo`, `${SHOP}/.git/worktrees/repo1`])
    expect(sys.files.get(`${copy('payments')}/.git`)).toBe(`gitdir: ${SHOP}/.git/worktrees/repo1\n`)

    // Both removed, and made again in the other order: each now has the folder the other one had.
    for (const name of ['orders', 'payments']) expect(run(git, 'worktree', 'remove', '--force', copy(name)).code).toBe(0)

    expect([add('payments'), add('orders')]).toEqual([0, 0])
    expect([dirOf('orders'), dirOf('payments')]).toEqual([`${SHOP}/.git/worktrees/repo1`, `${SHOP}/.git/worktrees/repo`])

    // One removed, a third made, the first made again: the third took the freed name, the first gets the next free one.
    expect(run(git, 'worktree', 'remove', '--force', copy('orders')).code).toBe(0)
    expect([add('shipping'), add('orders')]).toEqual([0, 0])
    expect([dirOf('orders'), dirOf('payments'), dirOf('shipping')]).toEqual([`${SHOP}/.git/worktrees/repo2`, `${SHOP}/.git/worktrees/repo`, `${SHOP}/.git/worktrees/repo1`])

    // A tree whose folder was deleted by hand holds its name until git forgets the tree: the next one made gets a
    // new number, and the one made after a prune gets the name that is free then.
    drop(sys, copy('payments'))
    expect(add('web')).toBe(0)
    expect(dirOf('web')).toBe(`${SHOP}/.git/worktrees/repo3`)
    run(git, 'worktree', 'prune')
    expect(add('api')).toBe(0)
    expect(dirOf('api')).toBe(`${SHOP}/.git/worktrees/repo`)
  })

  test('worktree add: a branch is held by a tree whose folder is gone; an existing branch is checked out without -B; one that is not there is no reference', () => {
    const { sys, git } = lab()

    run(git, 'worktree', 'add', '-B', 'crew/x/_home', COPY, 'HEAD')
    drop(sys, COPY)
    expect(run(git, 'worktree', 'add', `${OFFICE}/elsewhere/repo`, 'crew/x/_home')).toEqual({ code: 128, stdout: '', stderr: `Preparing worktree (checking out 'crew/x/_home')\nfatal: 'crew/x/_home' is already used by worktree at '${COPY}'\n` })
    run(git, 'worktree', 'remove', '--force', COPY)
    expect(run(git, 'worktree', 'add', COPY, 'crew/x/_home')).toEqual({ code: 0, stdout: 'HEAD is now at fef4adb first\n', stderr: "Preparing worktree (checking out 'crew/x/_home')\n" })
    expect(run(git, 'worktree', 'add', `${OFFICE}/y/repo`, 'crew/y/_home')).toEqual({ code: 128, stdout: '', stderr: 'fatal: invalid reference: crew/y/_home\n' })
    expect(run(git, 'rev-parse', '--verify', '--quiet', 'refs/heads/crew/x/_home').code).toBe(0)
    expect(run(git, 'rev-parse', '--verify', '--quiet', 'refs/heads/crew/y/_home')).toEqual({ code: 1, stdout: '', stderr: '' })
    expect(run(git, 'for-each-ref', 'refs/heads/crew/x/').stdout).toBe('fef4adb254f537c3a2839056c7984f361191f112 commit\trefs/heads/crew/x/_home\n')
    expect(run(git, 'for-each-ref', 'refs/heads/crew/nobody/')).toEqual({ code: 0, stdout: '', stderr: '' })
  })

  test('worktree repair: a moved tree is relinked and named; one that is fine, a plain folder, a missing path and a tree he pruned', () => {
    const { sys, git, repo } = lab({ files: { ...FILES, [`${OFFICE}/plain/repo/left.txt`]: 'x' } })

    run(git, 'worktree', 'add', '-B', 'crew/x/_home', COPY, 'HEAD')
    expect(run(git, 'worktree', 'repair', COPY)).toEqual({ code: 0, stdout: '', stderr: '' })
    git.moved('/old/office/members/x/repo', COPY)
    // Asked inside the moved tree, git still answers.
    expect(git.exec(['git', '-C', COPY, 'rev-parse', '--path-format=absolute', '--git-common-dir'])?.stdout).toBe(`${SHOP}/.git\n`)
    expect(git.exec(['git', '-C', COPY, 'symbolic-ref', '-q', '--short', 'HEAD'])?.stdout).toBe('crew/x/_home\n')
    expect(run(git, 'worktree', 'repair', COPY)).toEqual({ code: 0, stdout: '', stderr: `repair: gitdir incorrect: ${SHOP}/.git/worktrees/repo/gitdir\n` })
    expect([...repo.trees.keys()]).toEqual([SHOP, COPY])
    expect(run(git, 'worktree', 'repair', `${OFFICE}/plain/repo`)).toEqual({ code: 1, stdout: '', stderr: `error: unable to locate repository; .git file broken: ${OFFICE}/plain/repo/.git\n` })
    expect(run(git, 'worktree', 'repair', `${OFFICE}/nobody/repo`)).toEqual({ code: 128, stdout: '', stderr: `fatal: Invalid path '${OFFICE}/nobody': No such file or directory\n` })
    git.moved('/old/office/members/x/repo', COPY)
    run(git, 'worktree', 'prune')
    expect([...repo.trees.keys()]).toEqual([SHOP])
    expect(run(git, 'worktree', 'repair', COPY)).toEqual({ code: 1, stdout: '', stderr: `error: unable to locate repository; .git file does not reference a repository: ${COPY}/.git\n` })
    expect(git.exec(['git', '-C', COPY, 'status', '--porcelain', '-z'])).toEqual({ code: 128, stdout: '', stderr: `fatal: not a git repository: ${SHOP}/.git/worktrees/repo\n` })
  })

  test('what git does not track is told apart by working tree; a git that is not there cannot start, whatever it is asked', () => {
    const { sys, git } = lab({ files: { ...FILES, '/Users/b/code/shop-feature/services/catalog/.env': 'F=1\n', '/Users/b/code/shop-feature/go.mod': 'x' } })

    git.linked(SHOP, '/Users/b/code/shop-feature', 'feature/x', { untracked: ['services/catalog/.env'] })
    expect(git.exec(['git', '-C', '/Users/b/code/shop-feature', 'ls-files', '-z', '--others', '--directory'])?.stdout).toBe('services/catalog/.env\0')
    expect(git.exec(['git', '-C', SHOP, 'ls-files', '-z', '--others', '--directory'])?.stdout).toBe('.env\0services/catalog/secrets/\0services/new/\0')
    expect(git.exec(['git', '-C', COPY, 'ls-files', '-z', '--others', '--directory'])?.code).toBe(128)
    expect(git.exec(['git', '-C', SHOP, '--no-optional-locks', 'status', '--porcelain', '-z'])?.code).toBe(0)
    expect(git.exec(['git', '--version'])).toEqual({ code: 0, stdout: 'git version 2.50.1 (Apple Git-155)\n', stderr: '' })
    git.missing = true
    expect(git.exec(['git', '--version'])).toEqual({ code: -1, stdout: '', stderr: 'spawn git ENOENT' })
    expect(sys.files.has(`${SHOP}/go.mod`)).toBe(true)
  })
})

describe('lacking: what a copy does not hold (design E24 step 7)', () => {
  test('what git does not track, seen from the hired folder, and how many tracked files are changed', async () => {
    const { sys, git } = lab()

    expect(await lacking(sys, SHOP, SHOP, 'shop')).toEqual({ untracked: ['.env', 'services/catalog/secrets/', 'services/new/'], changed: 0, submodules: false, branches: [] })
    expect(await lacking(sys, `${SHOP}/services/catalog`, SHOP, 'catalog')).toEqual({ untracked: ['secrets/'], changed: 0, submodules: false, branches: [] })
    // The status is asked without the optional locks: a plain one writes his index back while he may be using it.
    expect(git.ran.slice(-3)).toEqual([
      ['git', '-C', `${SHOP}/services/catalog`, '-c', 'core.fsmonitor=false', 'ls-files', '-z', '--others', '--directory'],
      ['git', '-C', `${SHOP}/services/catalog`, '-c', 'core.fsmonitor=false', '--no-optional-locks', 'status', '--porcelain', '-z'],
      ['git', '-C', SHOP, 'for-each-ref', 'refs/heads/crew/catalog/'],
    ])
  })

  test('the branches his repo already holds under the member’s name, the one its copy is parked on left out', async () => {
    const { sys, repo } = lab()

    for (const branch of ['crew/catalog/_home', 'crew/catalog/W-1', 'crew/catalog/direct', 'crew/catalog-2/W-1', 'crew/payments/W-1']) repo.branches.add(branch)
    expect((await lacking(sys, SHOP, SHOP, 'catalog')).branches).toEqual(['crew/catalog/W-1', 'crew/catalog/direct'])
    expect((await lacking(sys, SHOP, SHOP, 'orders')).branches).toEqual([])
  })

  test('changed files are counted over the whole repo; a .gitmodules at its top says submodules', async () => {
    const sys = fakeSys({ files: { ...FILES, [`${SHOP}/.gitmodules`]: '[submodule "x"]\n' } })
    const git = fakeGit(sys)

    git.repo(SHOP, { untracked: ['.env'], changed: ['R  docs/GUIDE.md', 'docs/README.md', ' M services/catalog/main.go', 'A  services/payments/added.go'] })
    sys.onExec(argv => git.exec(argv) ?? { code: -1, stdout: '', stderr: '' })
    expect(await lacking(sys, `${SHOP}/services/catalog`, SHOP, 'catalog')).toEqual({ untracked: [], changed: 3, submodules: true, branches: [] })
  })

  test('what cannot be asked counts as nothing: the hire is made by then', async () => {
    const { sys, git } = lab()

    git.script('ls-files', { code: -1, stdout: '', stderr: 'timed out' })
    git.script('status', { code: 128, stdout: '', stderr: 'fatal: index file corrupt' })
    git.script('for-each-ref', { code: 128, stdout: '', stderr: 'fatal: bad ref' })
    expect(await lacking(sys, SHOP, SHOP, 'shop')).toEqual({ untracked: [], changed: 0, submodules: false, branches: [] })
  })
})

describe('treesOf and copyListed: the check of a copy (design E24)', () => {
  test('the folders a repo knows; a repo that cannot be asked', async () => {
    const { sys, git } = lab()

    await makeCopy(sys, { top: SHOP, name: 'catalog', path: COPY, root: COPY })
    expect(await copies(sys, SHOP)).toEqual([SHOP, COPY])
    expect(git.ran.at(-1)).toEqual(['git', '-C', SHOP, 'worktree', 'list', '--porcelain', '-z'])
    expect(await treesOf(sys, '/Users/b/code/moved-away')).toBeUndefined()
  })

  test('a git that did not run says nothing about the repo: not "moved or gone", but why it did not', async () => {
    const { sys, git } = lab()

    git.script('worktree list', SLOW)
    expect(await treesOf(sys, SHOP)).toEqual({ unrun: 'the command was still running after 30000 ms' })
    git.missing = true
    expect(await treesOf(sys, SHOP)).toEqual({ unrun: NO_GIT })
  })

  test('a git older than 2.36 refuses -z (exit 129): asked again without it', async () => {
    const { sys, git } = lab()

    git.script('worktree list', { code: 129, stdout: '', stderr: "error: unknown switch `z'\nusage: git worktree list [<options>]\n" })
    expect(await copies(sys, SHOP)).toEqual([SHOP])
    expect(git.asked.slice(-2)).toEqual(['worktree list --porcelain -z', 'worktree list --porcelain'])
  })

  test('an answer to -z that holds no NUL (should the engine not hand them on) is not trusted: asked again without -z, a line each', async () => {
    const { sys, git } = lab()

    await makeCopy(sys, { top: SHOP, name: 'catalog', path: COPY, root: COPY })
    git.script('worktree list', { code: 0, stdout: `worktree ${SHOP}HEAD fef4adbbranch refs/heads/mainworktree ${COPY}HEAD fef4adbbranch refs/heads/crew/catalog/_home`, stderr: '' })
    expect(await copies(sys, SHOP)).toEqual([SHOP, COPY])
    expect(git.asked.slice(-2)).toEqual(['worktree list --porcelain -z', 'worktree list --porcelain'])
  })

  test('a copy counts when its folder is on disk and its repo lists it, under any spelling of the folder', async () => {
    const { sys } = lab()

    await makeCopy(sys, { top: SHOP, name: 'catalog', path: COPY, root: COPY })

    const listed = await known(sys, SHOP)

    expect(await copyListed(sys, listed, COPY)).toBe(true)
    expect(await copyListed(sys, listed, `${OFFICE}/members/payments/repo`)).toBe(false)
    expect(await copyListed(sys, [{ path: SHOP, branch: 'refs/heads/main', gone: false }], COPY)).toBe(false)
    // The office was opened through a link: git names the folder by its real path.
    sys.links.set('/tmp/o', OFFICE)
    expect(await copyListed(sys, listed, '/tmp/o/members/catalog/repo')).toBe(true)
    // The folder was deleted by hand: git still lists it, as prunable, and that is no copy.
    for (const path of [...sys.files.keys()]) if (path.startsWith(`${COPY}/`)) sys.files.delete(path)
    expect(await copies(sys, SHOP)).toEqual([SHOP])
    expect(await copyListed(sys, listed, COPY)).toBe(false)
  })

  test('sameFolder: git writes C:/x where the office writes C:\\x, and letter case is not told apart', () => {
    expect(sameFolder('C:/Users/b/crew/shop/members/orders/repo', 'C:\\Users\\b\\crew\\shop\\members\\orders\\repo')).toBe(true)
    expect(sameFolder('c:/users/B/crew/shop', 'C:\\Users\\b\\crew\\shop\\')).toBe(true)
    expect(sameFolder('/Users/B/Crew/shop', '/Users/b/crew/shop')).toBe(true)
    expect(sameFolder('/Users/b/crew/shop', '/Users/b/crew/shop-2')).toBe(false)
  })

  // Recorded on APFS: git lists a worktree with its accents composed, whichever form the folder was typed in.
  test('sameFolder: a name with accents is one folder in both of its spellings', () => {
    const typed = '/Users/b/ofis çağrı/members/orders/repo'

    expect(typed.normalize('NFD')).not.toBe(typed.normalize('NFC'))
    expect(sameFolder(typed.normalize('NFD'), typed.normalize('NFC'))).toBe(true)
    expect(sameFolder(typed.normalize('NFC'), typed.normalize('NFD'))).toBe(true)
    expect(sameFolder('/Users/b/ofis çağrı', '/Users/b/ofis cagri')).toBe(false)
  })
})

describe('spelled: a typed name as the disk spells it (a disk that does not tell letter case apart finds it either way; git does not)', () => {
  test('each part by its folder’s listing: the typed spelling when an entry has it, else the one entry that differs in case alone', async () => {
    const sys = fakeSys({ home: 'C:\\Users\\b', files: { 'C:\\code\\shop\\Config\\App.json': '{}', 'C:\\code\\shop\\.env': 'K=1' } })

    expect(await spelled(sys, 'C:/code/shop', 'config/app.json')).toBe('Config/App.json')
    expect(await spelled(sys, 'C:/code/shop', 'Config/App.json')).toBe('Config/App.json')
    expect(await spelled(sys, 'C:/code/shop', '.ENV')).toBe('.env')
    // Not on disk: as typed.
    expect(await spelled(sys, 'C:/code/shop', 'config/Nope.json')).toBe('Config/Nope.json')
    expect(await spelled(sys, 'C:/code/shop', 'nope/x')).toBe('nope/x')
  })

  test('a disk that tells them apart: the typed name is an entry, and stays', async () => {
    const sys = fakeSys({ files: { '/code/shop/Config/App.json': '{}', '/code/shop/config/app.json': '{}', '/code/shop/README.md': '' } })

    expect(await spelled(sys, '/code/shop', 'config/app.json')).toBe('config/app.json')
    expect(await spelled(sys, '/code/shop', 'Config/App.json')).toBe('Config/App.json')
    // Two entries differ from it in case alone: none is picked.
    expect(await spelled(sys, '/code/shop', 'CONFIG/app.json')).toBe('CONFIG/app.json')
  })
})

describe('isTracked and copyFile (design E27)', () => {
  test('isTracked: the name is taken letter for letter, below the folder asked', async () => {
    const { sys, git } = lab()

    expect(await isTracked(sys, SHOP, 'go.mod')).toBe(true)
    expect(await isTracked(sys, SHOP, '.env')).toBe(false)
    expect(await isTracked(sys, `${SHOP}/services/catalog`, 'main.go')).toBe(true)
    expect(await isTracked(sys, `${SHOP}/services/catalog`, 'secrets/dev.env')).toBe(false)
    expect(git.ran.at(-1)).toEqual(['git', '-C', `${SHOP}/services/catalog`, '-c', 'core.fsmonitor=false', '--literal-pathspecs', 'ls-files', '-z', '--', 'secrets/dev.env'])
    git.missing = true
    expect(await isTracked(sys, SHOP, 'go.mod')).toBeUndefined()
  })

  test('macOS and Linux: mkdir -p, then cp -p; the bytes are the same', async () => {
    const { sys, git } = lab()
    const to = `${COPY}/services/catalog/secrets/dev.env`

    expect(await copyFile(sys, `${SHOP}/services/catalog/secrets/dev.env`, to)).toBe(true)
    expect(git.ran).toEqual([
      ['mkdir', '-p', `${COPY}/services/catalog/secrets`],
      ['cp', '-p', `${SHOP}/services/catalog/secrets/dev.env`, to],
    ])
    expect(sys.files.get(to)).toBe('S=1\n')
    // CRLF and all: nothing reads the file as text on the way.
    expect(await copyFile(sys, `${SHOP}/.env`, `${COPY}/.env`)).toBe(true)
    expect(sys.files.get(`${COPY}/.env`)).toBe('KEY=1\r\n')
    expect(await copyFile(sys, `${SHOP}/nope.env`, `${COPY}/nope.env`)).toBe(false)
  })

  // Windows cannot be run here: the command line is the design's, compared as text, on a Windows-shaped machine.
  test('Windows (a home under a drive letter): robocopy <from folder> <to folder> <file>, an exit code below 8 is success', async () => {
    const from = 'C:\\code\\shop\\android\\key.properties'
    const to = 'C:\\Users\\b\\crew\\shop\\members\\app\\repo\\android\\key.properties'
    const { sys, git } = lab({ home: 'C:\\Users\\b', files: { [from]: 'storePassword=x\r\n' } })

    expect(await copyFile(sys, from, to)).toBe(true)
    expect(git.ran).toEqual([['robocopy', 'C:\\code\\shop\\android', 'C:\\Users\\b\\crew\\shop\\members\\app\\repo\\android', 'key.properties', '/R:1', '/W:1', '/NJH', '/NJS', '/NP']])
    expect(sys.files.get(to)).toBe('storePassword=x\r\n')
  })

  test('Windows: robocopy answers 0 when it found nothing to copy, so the file is looked for afterwards; 8 and up is a failure', async () => {
    const { sys } = lab({ home: 'C:\\Users\\b', files: { 'C:\\code\\shop\\a.env': 'x' } })

    expect(await copyFile(sys, 'C:\\code\\shop\\missing.env', 'C:\\crew\\shop\\members\\app\\repo\\missing.env')).toBe(false)
    sys.onExec(() => ({ code: 16, stdout: '', stderr: '' }))
    expect(await copyFile(sys, 'C:\\code\\shop\\a.env', 'C:\\crew\\shop\\members\\app\\repo\\a.env')).toBe(false)
    sys.onExec(() => ({ code: -1, stdout: '', stderr: 'spawn robocopy ENOENT' }))
    expect(await copyFile(sys, 'C:\\code\\shop\\a.env', 'C:\\crew\\shop\\members\\app\\repo\\a.env')).toBe(false)
  })
})

describe('a program the repository names for watching its folders (`core.fsmonitor`)', () => {
  const WATCH = `${SHOP}/watch.sh`

  test('no command of the office starts it: a copy shares its settings with the boss’s folder, so a member could have named it', async () => {
    const { sys, git, repo } = lab()

    repo.config.set('core.fsmonitor', WATCH)

    expect(await locate(sys, `${SHOP}/services/catalog`)).toMatchObject({ top: SHOP })
    await uncommitted(sys, SHOP, 'services/catalog')
    expect(await makeCopy(sys, { top: SHOP, name: 'catalog', path: COPY, root: `${COPY}/services/catalog` })).toBeUndefined()
    expect(await lacking(sys, `${SHOP}/services/catalog`, SHOP, 'catalog')).toMatchObject({ untracked: ['secrets/'] })
    expect(await untrackedIn(sys, SHOP)).toContain('.env')
    expect(await isTracked(sys, SHOP, 'go.mod')).toBe(true)
    expect(await wordsOf(sys, COPY)).toMatchObject({ branch: 'crew/catalog/_home' })
    expect(await stateOf(sys, COPY)).toMatchObject({ branch: 'crew/catalog/_home' })
    expect(await branchOf(sys, COPY)).toBe('crew/catalog/_home')
    expect(await copyListed(sys, await known(sys, SHOP), COPY)).toBe(true)
    await relink(sys, SHOP, COPY)
    await dropCopy(sys, SHOP, 'catalog', COPY)

    expect(git.ran.length).toBeGreaterThan(12)
    expect(repo.started).toEqual([])
  })

  test('the same commands without the office’s word for it do start it, as a real git did', () => {
    const { git, repo } = lab()

    repo.config.set('core.fsmonitor', WATCH)

    for (const words of [['status', '--porcelain', '-z'], ['ls-files', '-z', '--others', '--directory'], ['ls-files', '-z', '--', 'go.mod'], ['worktree', 'add', '-B', 'crew/catalog/_home', COPY, 'HEAD']]) expect(git.exec(['git', '-C', SHOP, ...words])?.code).toBe(0)
    for (const words of [['log', '-1', '--format=%h'], ['symbolic-ref', '-q', '--short', 'HEAD'], ['worktree', 'list', '--porcelain', '-z']]) expect(git.exec(['git', '-C', SHOP, ...words])?.code).toBe(0)

    expect(repo.started).toEqual(Array.from({ length: 4 }, () => `${WATCH} ${SHOP}`))
  })
})

describe('stateOf: git’s words about the folder a member works in (G6)', () => {
  test('two commands, the status without the optional locks, 5 s each at most: the branch, the short commit, the count and the first three names', async () => {
    const { sys, git, limits } = lab()

    git.repo(SHOP, { changed: ['R  docs/GUIDE.md', 'docs/README.md', ' M services/catalog/main.go'] })
    git.ran.length = 0
    limits.length = 0

    expect(await stateOf(sys, `${SHOP}/services/catalog`)).toEqual({ branch: 'main', commit: 'fef4adb', files: 5, names: ['docs/GUIDE.md', 'services/catalog/main.go', '.env'] })
    // A plain `git status` writes the index back; the folder may be the boss's own working tree.
    expect(git.ran).toEqual([
      ['git', '-C', `${SHOP}/services/catalog`, '-c', 'core.fsmonitor=false', '--no-optional-locks', 'status', '--porcelain', '-z', '--branch'],
      ['git', '-C', `${SHOP}/services/catalog`, 'log', '-1', '--format=%h'],
    ])
    expect(limits).toEqual([5000, 5000])
  })

  test('a member’s copy stands on its own branch; a tree with nothing changed has no files and no names', async () => {
    const { sys } = lab()

    expect(await makeCopy(sys, { top: SHOP, name: 'catalog', path: COPY, root: `${COPY}/services/catalog` })).toBeUndefined()
    expect(await stateOf(sys, `${COPY}/services/catalog`)).toEqual({ branch: 'crew/catalog/_home', commit: 'fef4adb', files: 0, names: [] })
  })

  test('a commit that is no branch’s has no branch; a repo without a commit has no commit', async () => {
    const { sys, git } = lab()

    git.repo(SHOP, { branch: '', untracked: [] })
    expect(await stateOf(sys, SHOP)).toEqual({ branch: '', commit: 'fef4adb', files: 0, names: [] })

    git.repo(SHOP, { branch: 'main', empty: true, untracked: ['go.mod'] })
    expect(await stateOf(sys, SHOP)).toEqual({ branch: 'main', commit: '', files: 1, names: ['go.mod'] })
  })

  test('nothing is said when git does not answer for the folder: no repo there, no git on the machine, a git that is too slow', async () => {
    const { sys, git } = lab({ files: { ...FILES, '/Users/b/notes/todo.md': 'x\n' } })

    expect(await stateOf(sys, '/Users/b/notes')).toBeUndefined()
    // The second question is not asked when the first has no answer.
    expect(git.asked.at(-1)).toBe('status --porcelain -z --branch')

    git.script('status', SLOW)
    expect(await stateOf(sys, SHOP)).toBeUndefined()

    git.missing = true
    expect(await stateOf(sys, SHOP)).toBeUndefined()
  })
})
