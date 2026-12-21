import { describe, expect, test } from 'claude-code/testing'

import { headsOf } from '../src/io/git'
import { fakeGit } from './helpers/fakegit'
import type { FakeGit } from './helpers/fakegit'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'

// The branch a folder stands on now (G11), as it is read: `headsOf` on the machine in memory, git played from
// recorded answers (tests/helpers/fakegit.ts). The rule these tests hold it to is the cost: a look reads one small
// file and starts no process; git is asked once for each folder where its git folder lies, again only after the file
// could not be read at some look, and about one folder never twice within a minute. A caller that names its team's
// folders at each look (`only`) has a folder that left and came back asked about anew.

const MINUTE = 60_000
const REPO = '/code/orders'
const HEAD = `${REPO}/.git/HEAD`
const COMMIT = '60a7938afc185a71b7a1a3eb45a345c29b4d9a82'

function machine(files: Record<string, string> = {}): { sys: FakeSys; git: FakeGit; reads: string[] } {
  const sys = fakeSys({ files: { [`${REPO}/go.mod`]: 'module orders\n', [`${REPO}/src/deep/a.go`]: 'package a\n', [HEAD]: 'ref: refs/heads/main\n', ...files } })
  const git = fakeGit(sys)
  const reads: string[] = []

  git.repo(REPO)
  sys.onExec(argv => git.exec(argv) ?? { code: -1, stdout: '', stderr: `no such command: ${argv[0] ?? ''}` })
  sys.onRead((path, stored) => {
    reads.push(path)

    return stored
  })

  return { sys, git, reads }
}

describe('a look at a folder’s branch', () => {
  test('the first look asks git where the git folder lies, with a time limit and no shell, and reads the branch from HEAD', async () => {
    const { sys, reads } = machine()
    const heads = headsOf(sys)

    expect(await heads.look(REPO, sys.clock.now)).toEqual({ branch: 'main', commit: '' })
    expect(sys.execs).toEqual([{ argv: ['git', '-C', REPO, 'rev-parse', '--absolute-git-dir'], opts: { timeoutMs: 5000 } }])
    expect(reads).toEqual([HEAD])
  })

  test('the cost: every look after the first starts no process and reads that one file, also when the branch changes', async () => {
    const { sys, reads } = machine()
    const heads = headsOf(sys)

    await heads.look(REPO, sys.clock.now)

    for (let n = 1; n <= 40; n++) {
      // A look every 3 s for two minutes: longer than the minute after which git may be asked again.
      sys.clock.now += 3000
      sys.files.set(HEAD, n % 2 === 0 ? 'ref: refs/heads/main\n' : `ref: refs/heads/crew/orders/W-${n}\n`)
      expect(await heads.look(REPO, sys.clock.now)).toEqual({ branch: n % 2 === 0 ? 'main' : `crew/orders/W-${n}`, commit: '' })
    }

    expect(sys.execs).toHaveLength(1)
    expect(reads).toEqual(Array.from({ length: 41 }, () => HEAD))
    expect(sys.spawned).toEqual([])
  })

  test('on no branch: the commit’s first 7 characters; back on a branch: the branch again', async () => {
    const { sys } = machine()
    const heads = headsOf(sys)

    await heads.look(REPO, sys.clock.now)
    sys.files.set(HEAD, `${COMMIT}\n`)
    expect(await heads.look(REPO, sys.clock.now)).toEqual({ branch: '', commit: '60a7938' })
    sys.files.set(HEAD, 'ref: refs/heads/main\n')
    expect(await heads.look(REPO, sys.clock.now)).toEqual({ branch: 'main', commit: '' })
    expect(sys.execs).toHaveLength(1)
  })

  test('a file that says nothing known (the reftable’s `.invalid`, an empty file) is not known, and git is not asked for it', async () => {
    const { sys } = machine()
    const heads = headsOf(sys)

    await heads.look(REPO, sys.clock.now)

    for (const text of ['ref: refs/heads/.invalid\n', '', 'ref: refs/remotes/origin/main\n']) {
      sys.clock.now += 5 * MINUTE
      sys.files.set(HEAD, text)
      expect(await heads.look(REPO, sys.clock.now)).toBeNull()
    }

    expect(sys.execs).toHaveLength(1)
  })

  test('the git folder that is kept for a folder can be asked for, with no process and no read: none before git named one, none for a folder git does not know, none once the folder left the team', async () => {
    const { sys, reads } = machine({ '/tmp/plain/a.txt': 'x\n' })
    const heads = headsOf(sys)

    expect(heads.dir(REPO)).toBeUndefined()

    await heads.look(REPO, sys.clock.now)
    await heads.look('/tmp/plain', sys.clock.now)

    const before = [sys.execs.length, reads.length]

    expect(heads.dir(REPO)).toBe(`${REPO}/.git`)
    expect(heads.dir('/tmp/plain')).toBeUndefined()

    heads.only(['/tmp/plain'])
    expect(heads.dir(REPO)).toBeUndefined()
    expect([sys.execs.length, reads.length]).toEqual(before)
  })

  test('a folder below the top of its working tree: git names the tree’s git folder', async () => {
    const { sys, reads } = machine()
    const heads = headsOf(sys)

    expect(await heads.look(`${REPO}/src/deep`, sys.clock.now)).toEqual({ branch: 'main', commit: '' })
    expect(reads).toEqual([HEAD])
  })

  test('a linked working tree (a member’s copy): its own HEAD, in the folder its `.git` file names, a space in the path and all', async () => {
    const COPY = '/Users/b/my crew/shop/members/orders/repo'
    const DIR = `${REPO}/.git/worktrees/repo`
    const { sys, git, reads } = machine({ [`${COPY}/go.mod`]: 'module orders\n', [`${COPY}/.git`]: `gitdir: ${DIR}\n`, [`${DIR}/HEAD`]: 'ref: refs/heads/crew/orders/_home\n' })
    const heads = headsOf(sys)

    git.linked(REPO, COPY, 'crew/orders/_home')
    expect(await heads.look(COPY, sys.clock.now)).toEqual({ branch: 'crew/orders/_home', commit: '' })
    // The boss's own folder stands elsewhere, and is read from its own file.
    expect(await heads.look(REPO, sys.clock.now)).toEqual({ branch: 'main', commit: '' })
    expect(reads).toEqual([`${DIR}/HEAD`, HEAD])
    expect(sys.execs.map(one => one.argv[2])).toEqual([COPY, REPO])
  })

  test('two spellings of one folder are one folder: git is asked once', async () => {
    const { sys } = machine()
    const heads = headsOf(sys)

    await heads.look(REPO, sys.clock.now)
    await heads.look(`${REPO}/`, sys.clock.now)
    expect(sys.execs).toHaveLength(1)
  })
})

describe('when git is asked again', () => {
  test('the file can no longer be read: that look knows nothing, and git is asked again, once, when a minute has passed since it was last asked', async () => {
    const { sys, git } = machine()
    const heads = headsOf(sys)
    const MOVED = '/code/orders/.git-moved'

    await heads.look(REPO, sys.clock.now)

    // The git folder is somewhere else from now on (the repository was moved under the office).
    sys.files.delete(HEAD)
    sys.files.set(`${MOVED}/HEAD`, 'ref: refs/heads/moved\n')
    git.script('rev-parse --absolute-git-dir', { code: 0, stdout: `${MOVED}\n`, stderr: '' })

    // Within the minute: nothing is known, and no process is started, however often it is looked at.
    for (let n = 0; n < 10; n++) {
      sys.clock.now += 3000
      expect(await heads.look(REPO, sys.clock.now)).toBeNull()
    }

    expect(sys.execs).toHaveLength(1)

    sys.clock.now += MINUTE
    expect(await heads.look(REPO, sys.clock.now)).toEqual({ branch: 'moved', commit: '' })
    expect(sys.execs).toHaveLength(2)
  })

  test('a file that was unreadable for one look (git was replacing it) is read again at the next, with no process; git is asked about the folder once more when its minute has passed, and then never again', async () => {
    const { sys } = machine()
    const heads = headsOf(sys)
    let gone = false

    sys.onRead((_path, stored) => (gone ? undefined : stored))
    await heads.look(REPO, sys.clock.now)
    sys.clock.now += 3000
    gone = true
    expect(await heads.look(REPO, sys.clock.now)).toBeNull()
    sys.clock.now += 3000
    gone = false
    expect(await heads.look(REPO, sys.clock.now)).toEqual({ branch: 'main', commit: '' })
    expect(sys.execs).toHaveLength(1)

    // The place is in doubt since the miss: shown as it reads, and confirmed by one question.
    for (let n = 0; n < 200; n++) {
      sys.clock.now += 3000
      expect(await heads.look(REPO, sys.clock.now)).toEqual({ branch: 'main', commit: '' })
    }

    expect(sys.execs).toHaveLength(2)
  })

  test('a git folder that went away and came back as another working tree’s: its file reads again, with somebody else’s branch, and the question that follows the miss finds the folder’s own', async () => {
    // Two members' copies of one repository; every copy's path ends in `repo` (recorded, tests/helpers/fakegit.ts).
    const ORDERS = '/home/b/crew/shop/members/orders/repo'
    const PAYMENTS = '/home/b/crew/shop/members/payments/repo'
    const { sys, git } = machine()
    const heads = headsOf(sys)
    const make = (name: string, copy: string): string => {
      expect(git.exec(['git', '-C', REPO, 'worktree', 'add', '-B', `crew/${name}/_home`, copy, 'HEAD'])?.code).toBe(0)

      const dir = /^gitdir: (.+)$/m.exec(sys.files.get(`${copy}/.git`) ?? '')?.[1] ?? ''

      // Git writes the copy's HEAD there; the stand-in git writes none.
      sys.files.set(`${dir}/HEAD`, `ref: refs/heads/crew/${name}/_home\n`)

      return dir
    }
    const remove = (copy: string, dir: string): void => {
      expect(git.exec(['git', '-C', REPO, 'worktree', 'remove', '--force', copy])?.code).toBe(0)
      sys.files.delete(`${dir}/HEAD`)
    }
    const first = { orders: make('orders', ORDERS), payments: make('payments', PAYMENTS) }

    expect(await heads.look(ORDERS, sys.clock.now)).toEqual({ branch: 'crew/orders/_home', commit: '' })
    expect(await heads.look(PAYMENTS, sys.clock.now)).toEqual({ branch: 'crew/payments/_home', commit: '' })

    // Within the minute he removes both copies. The looks see the files gone; git is not asked yet.
    remove(ORDERS, first.orders)
    remove(PAYMENTS, first.payments)
    sys.clock.now += 5000
    expect(await heads.look(ORDERS, sys.clock.now)).toBeNull()
    expect(await heads.look(PAYMENTS, sys.clock.now)).toBeNull()
    expect(sys.execs).toHaveLength(2)

    // Both are made again, payments first: git hands the freed names out in that order.
    expect({ payments: make('payments', PAYMENTS), orders: make('orders', ORDERS) }).toEqual({ payments: first.orders, orders: first.payments })

    // Until the minute is over each place is read by the file that was known, which is the other copy's by now.
    sys.clock.now += 5000
    expect(await heads.look(ORDERS, sys.clock.now)).toEqual({ branch: 'crew/payments/_home', commit: '' })
    expect(sys.execs).toHaveLength(2)

    // Then git is asked once for each, and each is read from its own from there on.
    sys.clock.now += MINUTE

    for (let n = 0; n < 40; n++) {
      expect(await heads.look(ORDERS, sys.clock.now)).toEqual({ branch: 'crew/orders/_home', commit: '' })
      expect(await heads.look(PAYMENTS, sys.clock.now)).toEqual({ branch: 'crew/payments/_home', commit: '' })
      sys.clock.now += 3000
    }

    expect(sys.execs.map(one => one.argv[2])).toEqual([ORDERS, PAYMENTS, ORDERS, PAYMENTS])
  })

  test('a file that stays unreadable though git names the same folder: one process a minute, never one a look', async () => {
    const { sys } = machine()
    const heads = headsOf(sys)

    await heads.look(REPO, sys.clock.now)
    sys.onRead(() => undefined)

    // Ten minutes of looks, one every 3 s.
    for (let n = 0; n < 200; n++) {
      sys.clock.now += 3000
      expect(await heads.look(REPO, sys.clock.now)).toBeNull()
    }

    expect(sys.execs.length).toBeGreaterThan(1)
    expect(sys.execs.length).toBeLessThanOrEqual(11)
  })

  test('a folder that is in no repository: asked at the first look, then at most once a minute, never at every look', async () => {
    const { sys } = machine({ '/home/b/crew/shop/crew.json': '{}' })
    const heads = headsOf(sys)
    const OFFICE = '/home/b/crew/shop'

    for (let n = 0; n < 20; n++) {
      expect(await heads.look(OFFICE, sys.clock.now)).toBeNull()
      sys.clock.now += 2000
    }

    // 40 s of looks: the one question of the first look.
    expect(sys.execs).toHaveLength(1)

    for (let n = 0; n < 300; n++) {
      expect(await heads.look(OFFICE, sys.clock.now)).toBeNull()
      sys.clock.now += 2000
    }

    // Ten more minutes: ten more questions, at most.
    expect(sys.execs.length).toBeGreaterThan(1)
    expect(sys.execs.length).toBeLessThanOrEqual(11)
  })

  test('a folder that becomes a repository is found within the minute after', async () => {
    const { sys, git } = machine({ '/code/new/readme.md': 'new\n' })
    const heads = headsOf(sys)

    expect(await heads.look('/code/new', sys.clock.now)).toBeNull()
    git.repo('/code/new', { branch: 'trunk', empty: true })
    sys.files.set('/code/new/.git/HEAD', 'ref: refs/heads/trunk\n')
    sys.clock.now += 30_000
    expect(await heads.look('/code/new', sys.clock.now)).toBeNull()
    sys.clock.now += 30_000
    expect(await heads.look('/code/new', sys.clock.now)).toEqual({ branch: 'trunk', commit: '' })
  })

  test('git is not on the machine: nothing is known, nothing rejects, and it is tried once a minute at most', async () => {
    const { sys, git } = machine()
    const heads = headsOf(sys)

    git.missing = true

    for (let n = 0; n < 20; n++) {
      expect(await heads.look(REPO, sys.clock.now)).toBeNull()
      sys.clock.now += 2000
    }

    expect(sys.execs).toHaveLength(1)

    git.missing = false
    sys.clock.now += MINUTE
    expect(await heads.look(REPO, sys.clock.now)).toEqual({ branch: 'main', commit: '' })
  })

  test('git ran into its time limit when it was asked again: what was known of the folder stays, and the file is read as before', async () => {
    const { sys, git } = machine()
    const heads = headsOf(sys)
    let gone = true

    await heads.look(REPO, sys.clock.now)
    sys.onRead((_path, stored) => (gone ? undefined : stored))
    sys.clock.now += 2 * MINUTE
    git.script('rev-parse --absolute-git-dir', { code: -1, stdout: '', stderr: 'the command was still running after 5000 ms' })
    expect(await heads.look(REPO, sys.clock.now)).toBeNull()
    expect(sys.execs).toHaveLength(2)

    gone = false
    sys.clock.now += 3000
    expect(await heads.look(REPO, sys.clock.now)).toEqual({ branch: 'main', commit: '' })
    expect(sys.execs).toHaveLength(2)

    // Git never answered since the file was missed: the doubt about the folder stays, and git is asked once more
    // when the next minute has passed. Its answer settles it.
    for (let n = 0; n < 100; n++) {
      sys.clock.now += 3000
      expect(await heads.look(REPO, sys.clock.now)).toEqual({ branch: 'main', commit: '' })
    }

    expect(sys.execs).toHaveLength(3)
  })

  test('a doubt that git could not settle (it did not run) stays, though the file reads again: git is asked once more a minute later', async () => {
    const { sys, git } = machine()
    const heads = headsOf(sys)
    let gone = false

    sys.onRead((_path, stored) => (gone ? undefined : stored))
    await heads.look(REPO, sys.clock.now)
    sys.clock.now += 3000
    gone = true
    expect(await heads.look(REPO, sys.clock.now)).toBeNull()
    gone = false

    // The question that follows the miss: git is ended at its time limit. The file is shown as it reads.
    sys.clock.now += MINUTE
    git.script('rev-parse --absolute-git-dir', { code: -1, stdout: '', stderr: 'the command was still running after 5000 ms' })
    expect(await heads.look(REPO, sys.clock.now)).toEqual({ branch: 'main', commit: '' })
    expect(sys.execs).toHaveLength(2)

    for (let n = 0; n < 100; n++) {
      sys.clock.now += 3000
      expect(await heads.look(REPO, sys.clock.now)).toEqual({ branch: 'main', commit: '' })
    }

    // One more question, which git answered: nothing is asked after it.
    expect(sys.execs).toHaveLength(3)
  })

  test('`peek` alone never starts a process, known folder or not; `due` says when `find` would be worth it', async () => {
    const { sys } = machine()
    const heads = headsOf(sys)

    expect(await heads.peek(REPO)).toBeNull()
    expect(sys.execs).toEqual([])
    expect(heads.due(REPO, sys.clock.now)).toBe(true)

    await heads.find(REPO, sys.clock.now)
    expect(heads.due(REPO, sys.clock.now + 10 * MINUTE)).toBe(false)
    expect(await heads.peek(REPO)).toEqual({ branch: 'main', commit: '' })
    expect(sys.execs).toHaveLength(1)
  })

  test('nothing is ever written: no file, no store key', async () => {
    const { sys } = machine()
    const heads = headsOf(sys)
    const before = JSON.stringify([...sys.files])

    await heads.look(REPO, sys.clock.now)
    await heads.look('/nowhere', sys.clock.now)
    expect(JSON.stringify([...sys.files])).toBe(before)
    expect([...sys.store.keys()]).toEqual([])
  })
})

describe('a folder that leaves the caller’s team, and one that comes back (`only`)', () => {
  // Two members' copies of one repository. Every copy's path ends in `repo`, and git names a copy's git folder after
  // that: `repo`, `repo1`, the first free one (recorded, tests/helpers/fakegit.ts).
  const ORDERS = '/home/b/crew/shop/members/orders/repo'
  const PAYMENTS = '/home/b/crew/shop/members/payments/repo'

  /** Makes a member's copy as the office does, and writes the copy's HEAD where git keeps it (the stand-in git writes none). Answers that folder. */
  function make(m: { sys: FakeSys; git: FakeGit }, name: string, copy: string): string {
    expect(m.git.exec(['git', '-C', REPO, 'worktree', 'add', '-B', `crew/${name}/_home`, copy, 'HEAD'])?.code).toBe(0)

    const dir = /^gitdir: (.+)$/m.exec(m.sys.files.get(`${copy}/.git`) ?? '')?.[1] ?? ''

    m.sys.files.set(`${dir}/HEAD`, `ref: refs/heads/crew/${name}/_home\n`)

    return dir
  }

  /** Takes a copy away as `git worktree remove` does: its files, and its git folder with the HEAD in it. */
  function remove(m: { sys: FakeSys; git: FakeGit }, copy: string, dir: string): void {
    expect(m.git.exec(['git', '-C', REPO, 'worktree', 'remove', '--force', copy])?.code).toBe(0)
    m.sys.files.delete(`${dir}/HEAD`)
  }

  const asks = (sys: FakeSys): string[] => sys.execs.map(one => one.argv[2] ?? '')

  test('two copies that were removed and made again in the other order have swapped their git folders: each is asked about anew, and read from its own', async () => {
    const m = machine()
    const heads = headsOf(m.sys)
    const first = { orders: make(m, 'orders', ORDERS), payments: make(m, 'payments', PAYMENTS) }

    expect(first).toEqual({ orders: `${REPO}/.git/worktrees/repo`, payments: `${REPO}/.git/worktrees/repo1` })
    heads.only([ORDERS, PAYMENTS])
    expect(await heads.look(ORDERS, m.sys.clock.now)).toEqual({ branch: 'crew/orders/_home', commit: '' })
    expect(await heads.look(PAYMENTS, m.sys.clock.now)).toEqual({ branch: 'crew/payments/_home', commit: '' })

    // Both members are let go: the caller's next look names a team without them.
    m.sys.clock.now += 5000
    heads.only([])
    remove(m, ORDERS, first.orders)
    remove(m, PAYMENTS, first.payments)

    // Hired again, payments first: git hands the freed names out in that order.
    const second = { payments: make(m, 'payments', PAYMENTS), orders: make(m, 'orders', ORDERS) }

    expect(second).toEqual({ payments: first.orders, orders: first.payments })
    m.sys.clock.now += 5000
    heads.only([ORDERS, PAYMENTS])
    // Each file that was known before can be read, and holds the other member's branch.
    expect(await heads.look(ORDERS, m.sys.clock.now)).toEqual({ branch: 'crew/orders/_home', commit: '' })
    expect(await heads.look(PAYMENTS, m.sys.clock.now)).toEqual({ branch: 'crew/payments/_home', commit: '' })
    expect(asks(m.sys)).toEqual([ORDERS, PAYMENTS, ORDERS, PAYMENTS])
  })

  test('the cost stays: a folder that is named at every look is asked about once', async () => {
    const m = machine()
    const heads = headsOf(m.sys)

    make(m, 'orders', ORDERS)
    make(m, 'payments', PAYMENTS)

    for (let n = 0; n < 40; n++) {
      // Another spelling of the same folder is the same folder.
      heads.only(n % 2 === 0 ? [ORDERS, PAYMENTS] : [`${PAYMENTS}/`, `${ORDERS}/`])
      expect(await heads.look(ORDERS, m.sys.clock.now)).toEqual({ branch: 'crew/orders/_home', commit: '' })
      expect(await heads.look(PAYMENTS, m.sys.clock.now)).toEqual({ branch: 'crew/payments/_home', commit: '' })
      m.sys.clock.now += 3000
    }

    expect(asks(m.sys)).toEqual([ORDERS, PAYMENTS])
  })

  test('a folder that is not named is not asked about, and nothing is kept of it: a reading that was under way when its member left learns nothing', async () => {
    const m = machine()
    const heads = headsOf(m.sys)

    make(m, 'orders', ORDERS)
    make(m, 'payments', PAYMENTS)
    heads.only([ORDERS, PAYMENTS])
    await heads.look(ORDERS, m.sys.clock.now)
    await heads.look(PAYMENTS, m.sys.clock.now)

    // Payments left; a reading that began before still holds its folder.
    heads.only([ORDERS])
    expect(heads.due(PAYMENTS, m.sys.clock.now)).toBe(true)
    await heads.find(PAYMENTS, m.sys.clock.now)
    expect(await heads.peek(PAYMENTS)).toBeNull()
    expect(await heads.look(PAYMENTS, m.sys.clock.now)).toBeNull()
    expect(asks(m.sys)).toEqual([ORDERS, PAYMENTS])
    // The one that stayed is read as before.
    expect(await heads.look(ORDERS, m.sys.clock.now)).toEqual({ branch: 'crew/orders/_home', commit: '' })
    expect(asks(m.sys)).toEqual([ORDERS, PAYMENTS])
  })

  test('a caller that names no team at all (it never calls `only`) may look at any folder', async () => {
    const m = machine()
    const heads = headsOf(m.sys)

    expect(await heads.look(REPO, m.sys.clock.now)).toEqual({ branch: 'main', commit: '' })
  })
})

describe('a clock that was set back', () => {
  test('does not hold the question off: a folder git did not know is asked about at the first look after, and from there once a minute again', async () => {
    const { sys } = machine({ '/code/new/readme.md': 'new\n' })
    const heads = headsOf(sys)

    expect(await heads.look('/code/new', sys.clock.now)).toBeNull()
    expect(sys.execs).toHaveLength(1)

    // The machine's clock is corrected by ten minutes: by its own reckoning the last question lies in the future.
    sys.clock.now -= 10 * MINUTE
    expect(await heads.look('/code/new', sys.clock.now)).toBeNull()
    expect(sys.execs).toHaveLength(2)

    for (let n = 0; n < 10; n++) {
      sys.clock.now += 3000
      expect(await heads.look('/code/new', sys.clock.now)).toBeNull()
    }

    expect(sys.execs).toHaveLength(2)
    sys.clock.now += MINUTE
    expect(await heads.look('/code/new', sys.clock.now)).toBeNull()
    expect(sys.execs).toHaveLength(3)
  })
})

describe('on a Windows-shaped machine', () => {
  // not run: no Windows machine ever answered these. The fake answers as Git for Windows is known to write paths.
  test('the office spells the folder `C:\\…`, git answers `C:/…`, a space in both: the branch is read from the file git named', async () => {
    const COPY = 'C:\\Users\\b\\my crew\\shop\\members\\orders\\repo'
    const sys = fakeSys({ home: 'C:\\Users\\b', files: { 'C:\\code\\my shop\\go.mod': 'module shop\n', 'C:\\code\\my shop\\.git\\HEAD': 'ref: refs/heads/main\r\n', [`${COPY}\\go.mod`]: 'module shop\n', [`${COPY}\\.git`]: 'gitdir: C:/code/my shop/.git/worktrees/repo\n', 'C:\\code\\my shop\\.git\\worktrees\\repo\\HEAD': 'ref: refs/heads/crew/orders/W-3\r\n' } })
    const git = fakeGit(sys)
    const heads = headsOf(sys)

    git.repo('C:/code/my shop')
    git.linked('C:/code/my shop', COPY, 'crew/orders/W-3')
    sys.onExec(argv => git.exec(argv) ?? { code: -1, stdout: '', stderr: '' })

    expect(await heads.look(COPY, sys.clock.now)).toEqual({ branch: 'crew/orders/W-3', commit: '' })
    expect(await heads.look('C:\\code\\my shop', sys.clock.now)).toEqual({ branch: 'main', commit: '' })
    // One word for each path, the space inside it: no shell ever splits it.
    expect(sys.execs.map(one => one.argv)).toEqual([
      ['git', '-C', COPY, 'rev-parse', '--absolute-git-dir'],
      ['git', '-C', 'C:\\code\\my shop', 'rev-parse', '--absolute-git-dir'],
    ])
    expect(git.ran.length).toBe(2)
  })
})
