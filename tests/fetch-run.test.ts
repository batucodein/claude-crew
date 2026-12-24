// src/io/fetch.ts on the stand-in machine: which commands one fetch of one base runs, word for word, with which
// variables and time limits, and what it makes of git's answers. Git's side is tests/helpers/fakegit.ts.

import { describe, expect, test } from 'claude-code/testing'

import { FETCH_ASKED_MS, FETCH_MS, fetchArgv, fetchEnv, settingsWords } from '../src/core/fetch'
import { fetchBase, followsOf } from '../src/io/fetch'
import { fakeGit } from './helpers/fakegit'
import type { FakeGit, FakeRepo, GitAnswer } from './helpers/fakegit'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'

const SHOP = '/Users/b/my code/shop'
const OLD = 'fef4adb254f537c3a2839056c7984f361191f112'
const NEW = '70f2a153d47463277c708e11d1c43e0462ca19e6'
const MAIN = { kind: 'remote', upstream: 'refs/remotes/origin/main', remote: 'origin', remoteRef: 'refs/heads/main', short: 'origin/main' } as const
const FOLLOWS = 'for-each-ref --format=%(refname)%00%(upstream)%00%(upstream:remotename)%00%(upstream:remoteref)%00%(upstream:short) refs/heads/main'
const SETTINGS = 'config --show-scope -z --get-regexp ^(core\\.sshcommand|core\\.gitproxy|ssh\\.variant|credential\\.(.*\\.)?helper|remote\\..*\\.vcs)$'
const FETCH = fetchArgv(SHOP, MAIN).slice(21).join(' ')
/** The office's own four options of every ssh command, with the blank in front. */
const OURS = ' -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=15 -o ServerAliveCountMax=2'

type Lab = { sys: FakeSys; git: FakeGit; repo: FakeRepo }

/** A machine with the shop repository: the branch `main` follows `origin/main`, which the remote holds at `NEW`. */
function lab(): Lab {
  const sys = fakeSys({ home: '/Users/b', files: { [`${SHOP}/go.mod`]: 'module shop\n', [`${SHOP}/.git/refs/remotes/origin/main`]: `${OLD}\n` } })
  const git = fakeGit(sys)
  const repo = git.repo(SHOP)

  repo.remotes.set('origin', 'git@example.com:org/shop.git')
  repo.upstreams.set('main', { remote: 'origin', merge: 'refs/heads/main' })
  repo.tips.set('origin', new Map([['refs/heads/main', NEW]]))
  sys.onExec(argv => git.exec(argv) ?? { code: -1, stdout: '', stderr: `no such command: ${argv[0] ?? ''}` })

  return { sys, git, repo }
}

/** The fetch command among what was run, with what it was started with. */
function fetched(sys: FakeSys): { argv: string[]; opts: { timeoutMs?: number; env?: Record<string, string> } }[] {
  return sys.execs.filter(one => one.argv.includes('fetch'))
}

describe('what a base follows, asked', () => {
  test('one process in the owner\u2019s repository, 5 s at most, no shell', async () => {
    const { sys } = lab()

    expect(await followsOf(sys, SHOP, 'main')).toEqual(MAIN)
    expect(sys.execs).toEqual([{ argv: ['git', '-C', SHOP, ...FOLLOWS.split(' ')], opts: { timeoutMs: 5000 } }])
  })

  test('the stand-in answers as git does: for `release` it names the branch `release/2.5`, and that is not the base', async () => {
    const { sys, repo } = lab()

    repo.branches.add('release/2.5')
    repo.upstreams.set('release/2.5', { remote: 'origin', merge: 'refs/heads/release/2.5' })

    expect((await sys.exec(['git', '-C', SHOP, 'for-each-ref', '--format=%(refname)%00%(upstream)%00%(upstream:remotename)%00%(upstream:remoteref)%00%(upstream:short)', 'refs/heads/release'])).stdout).toBe('refs/heads/release/2.5\0refs/remotes/origin/release/2.5\0origin\0refs/heads/release/2.5\0origin/release/2.5\n')
    expect(await followsOf(sys, SHOP, 'release')).toEqual({ kind: 'missing' })
    expect(await followsOf(sys, SHOP, 'release/2.5')).toMatchObject({ kind: 'remote', short: 'origin/release/2.5' })
  })

  test('a base that follows nothing, one that follows a local branch', async () => {
    const { sys, repo } = lab()

    repo.branches.add('lonely').add('follower')
    repo.upstreams.set('follower', { remote: '.', merge: 'refs/heads/main' })

    expect(await followsOf(sys, SHOP, 'lonely')).toEqual({ kind: 'none' })
    expect(await followsOf(sys, SHOP, 'follower')).toEqual({ kind: 'local', upstream: 'refs/heads/main', short: 'main' })
  })

  test('git that does not answer is "not known", never "follows nothing"', async () => {
    const { sys, git } = lab()

    git.missing = true
    expect(await followsOf(sys, SHOP, 'main')).toBeUndefined()

    git.missing = false
    expect(await followsOf(sys, '/Users/b/gone', 'main')).toBeUndefined()

    git.script('for-each-ref', { code: -1, stdout: '', stderr: 'the command was still running after 5000 ms' })
    expect(await followsOf(sys, SHOP, 'main')).toBeUndefined()
  })
})

describe('one fetch of one base', () => {
  test('four processes: what the base follows, the remote\u2019s address, the settings that could start a program, the fetch; the fetch alone has the variables and the long limit', async () => {
    const { sys, git } = lab()

    expect(await fetchBase(sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })).toEqual({ follows: MAIN, end: { end: 'ok', moved: true, commit: NEW } })
    expect(git.asked).toEqual([FOLLOWS, 'remote get-url origin', SETTINGS, FETCH])
    expect(sys.execs.map(one => one.opts)).toEqual([{ timeoutMs: 5000 }, { timeoutMs: 5000 }, { timeoutMs: 5000 }, { timeoutMs: 60_000, env: fetchEnv('ssh') }])
    expect(fetched(sys)[0]?.argv).toEqual(fetchArgv(SHOP, MAIN))
    // The ref's own file is what the fetch moved; nothing else of the repository's files changed.
    expect(sys.files.get(`${SHOP}/.git/refs/remotes/origin/main`)).toBe(`${NEW}\n`)
    expect([...sys.files.keys()].filter(path => path.includes('FETCH_HEAD'))).toEqual([])
  })

  test('a second fetch that brings nothing says so', async () => {
    const { sys } = lab()

    await fetchBase(sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })

    expect(await fetchBase(sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })).toEqual({ follows: MAIN, end: { end: 'ok', moved: false } })
  })

  test('the ssh options go with every fetch, whatever the address reads: an address that reads https can be carried by ssh', async () => {
    const { sys, repo } = lab()

    repo.remotes.set('origin', 'https://example.com/org/shop.git')
    await fetchBase(sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })

    expect(fetched(sys)[0]?.opts.env?.GIT_SSH_COMMAND).toBe('ssh -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=15 -o ServerAliveCountMax=2')
  })

  test('the ssh command is kept: a plain one of the repository\u2019s config with the office\u2019s options directly behind its program, and the variable of his environment before it, as it is', async () => {
    const { sys, repo } = lab()

    repo.config.set('core.sshcommand', 'ssh -i ~/.ssh/work')
    await fetchBase(sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })
    sys.ssh.command = 'ssh -F ~/.ssh/crew'
    await fetchBase(sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })

    expect(fetched(sys).map(one => one.opts.env?.GIT_SSH_COMMAND)).toEqual([`ssh${OURS} -i ~/.ssh/work`, `ssh -F ~/.ssh/crew${OURS}`])
    expect(fetched(sys).map(one => one.opts)).toEqual([
      { timeoutMs: 60_000, env: fetchEnv('ssh', '-i ~/.ssh/work') },
      { timeoutMs: 60_000, env: fetchEnv('ssh -F ~/.ssh/crew') },
    ])
  })

  test('a fetch he asked for himself runs with the long limit', async () => {
    const { sys } = lab()

    await fetchBase(sys, { source: SHOP, base: 'main', timeoutMs: FETCH_ASKED_MS })

    expect(fetched(sys)[0]?.opts.timeoutMs).toBe(600_000)
  })

  test('a base that follows nothing, or a local branch, or that is no branch: one process, no fetch, nothing to tell', async () => {
    const { sys, repo, git } = lab()

    repo.branches.add('lonely').add('follower')
    repo.upstreams.set('follower', { remote: '.', merge: 'refs/heads/main' })

    expect(await fetchBase(sys, { source: SHOP, base: 'lonely', timeoutMs: FETCH_MS })).toEqual({ follows: { kind: 'none' }, end: undefined })
    expect(await fetchBase(sys, { source: SHOP, base: 'follower', timeoutMs: FETCH_MS })).toEqual({ follows: { kind: 'local', upstream: 'refs/heads/main', short: 'main' }, end: undefined })
    expect(await fetchBase(sys, { source: SHOP, base: 'nothere', timeoutMs: FETCH_MS })).toEqual({ follows: { kind: 'missing' }, end: undefined })
    expect(git.asked.length).toBe(3)
    expect(fetched(sys)).toEqual([])
  })

  test('no fetch for an address that starts a program: two processes, and the line says why', async () => {
    const { sys, repo, git } = lab()

    repo.remotes.set('origin', 'ext::sh -c "touch marker"')

    expect(await fetchBase(sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })).toEqual({ follows: MAIN, end: { end: 'skip', line: `${SHOP}: not fetched by Crew: the remote is reached by a helper program` } })
    expect(git.asked).toEqual([FOLLOWS, 'remote get-url origin'])
  })

  test('no fetch for an address with a scheme git has no transport of its own for: two processes, and the same line', async () => {
    const { sys, repo, git } = lab()

    repo.remotes.set('origin', 'foo://example.invalid/repo')

    expect(await fetchBase(sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })).toEqual({ follows: MAIN, end: { end: 'skip', line: `${SHOP}: not fetched by Crew: the remote is reached by a helper program` } })
    expect(git.asked).toEqual([FOLLOWS, 'remote get-url origin'])
    expect(fetched(sys)).toEqual([])
  })

  test('a repository that borrows objects from another one, with a command for that one’s refs in its config: the fetch starts no program, and git’s two lines about it are no failure', async () => {
    const { sys, repo } = lab()

    sys.files.set(`${SHOP}/.git/objects/info/alternates`, '/Users/b/store/shared.git/objects\n')
    repo.config.set('core.alternaterefscommand', 'sh /Users/b/my code/shop/refs.sh')

    expect(await fetchBase(sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })).toEqual({ follows: MAIN, end: { end: 'ok', moved: true, commit: NEW } })
    expect(repo.started).toEqual([])
    // Git said that it started nothing, twice, as recorded.
    expect(await sys.exec(fetched(sys)[0]?.argv ?? [])).toEqual({ code: 0, stdout: '', stderr: '' })
    sys.files.set(`${SHOP}/.git/refs/remotes/origin/main`, `${OLD}\n`)
    expect((await sys.exec(fetched(sys)[0]?.argv ?? [])).stderr).toBe('error: cannot run : No such file or directory\nerror: cannot run : No such file or directory\n')
    expect(repo.started).toEqual([])
  })

  test('the stand-in answers as git does: a fetch without the word for it starts the command the config names, twice where the ref moved and once where nothing is new; never in a repository that borrows nothing', async () => {
    const borrows = lab()
    const plain = lab()
    const own = ['git', '-C', SHOP, 'fetch', 'origin', '+refs/heads/main:refs/remotes/origin/main']

    borrows.sys.files.set(`${SHOP}/.git/objects/info/alternates`, '/Users/b/store/shared.git/objects\n')
    borrows.repo.config.set('core.alternaterefscommand', '/Users/b/refs.sh')
    plain.repo.config.set('core.alternaterefscommand', '/Users/b/refs.sh')

    expect(await borrows.sys.exec(own)).toMatchObject({ code: 0, stderr: '' })
    expect(borrows.repo.started).toEqual(['/Users/b/refs.sh /Users/b/store/shared.git', '/Users/b/refs.sh /Users/b/store/shared.git'])
    expect(await borrows.sys.exec(own)).toEqual({ code: 0, stdout: '', stderr: '' })
    expect(borrows.repo.started).toHaveLength(3)

    expect(await plain.sys.exec(own)).toMatchObject({ code: 0, stderr: '' })
    expect(await plain.sys.exec(fetchArgv(SHOP, MAIN))).toEqual({ code: 0, stdout: '', stderr: '' })
    expect(plain.repo.started).toEqual([])
  })

  test('no fetch where his ssh program is not OpenSSH: by his setting, by `ssh.variant`, by `GIT_SSH`', async () => {
    const line = `${SHOP}: not fetched by Crew: its ssh program is not OpenSSH`
    const first = lab()
    const second = lab()
    const third = lab()

    first.repo.config.set('core.sshcommand', '"C:\\Program Files\\PuTTY\\plink.exe" -batch')
    second.repo.config.set('ssh.variant', 'putty')
    third.sys.ssh.program = '/usr/local/bin/plink'

    for (const { sys } of [first, second, third]) {
      expect(await fetchBase(sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })).toEqual({ follows: MAIN, end: { end: 'skip', line } })
      expect(fetched(sys)).toEqual([])
    }
  })

  test('the branch is gone on the remote', async () => {
    const { sys, repo } = lab()

    repo.tips.set('origin', new Map())

    expect(await fetchBase(sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })).toEqual({ follows: MAIN, end: { end: 'gone', line: `${SHOP}: main is gone on origin` } })
    // The tracking ref stays as it was.
    expect(sys.files.get(`${SHOP}/.git/refs/remotes/origin/main`)).toBe(`${OLD}\n`)
  })

  test('each other end of the fetch command is read from what git wrote', async () => {
    const ends: [GitAnswer & { failed?: 'time' }, unknown][] = [
      [{ code: 1, stdout: `! ${OLD} ${NEW} refs/remotes/origin/main\n`, stderr: `error: cannot lock ref 'refs/remotes/origin/main': is at ${NEW} but expected ${OLD}\n` }, { end: 'raced' }],
      [{ code: 128, stdout: '', stderr: 'fatal: unable to get password from user\n' }, { end: 'asks', line: `${SHOP}: the fetch needs you: run git fetch there once` }],
      [{ code: 129, stdout: '', stderr: "error: unknown option `porcelain'\n" }, { end: 'old', line: `${SHOP}: fetching needs git 2.41 or newer` }],
      [{ code: 128, stdout: '', stderr: 'ssh: Could not resolve hostname example.com: nodename nor servname provided, or not known\nfatal: Could not read from remote repository.\n' }, { end: 'failed', line: `${SHOP}: fetch failed: ssh: Could not resolve hostname example.com: nodename nor servname provided, or not known` }],
      [{ code: -1, stdout: '', stderr: 'the command was still running after 60000 ms', failed: 'time' }, { end: 'time', line: `${SHOP}: fetch took longer than 60 s: run git fetch there once, or /crew fetch` }],
    ]

    for (const [answer, end] of ends) {
      const { sys, git } = lab()

      sys.onExec(argv => (argv.includes('fetch') ? answer : (git.exec(argv) ?? { code: -1, stdout: '', stderr: '' })))

      expect(await fetchBase(sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })).toEqual({ follows: MAIN, end })
    }
  })

  test('a question in front of the fetch that git does not answer is a failed fetch with git\u2019s line, and no fetch is made', async () => {
    const gone = lab()
    const noRemote = lab()
    const noGit = lab()

    noRemote.repo.remotes.delete('origin')
    noGit.git.missing = true

    expect(await fetchBase(gone.sys, { source: '/Users/b/gone', base: 'main', timeoutMs: FETCH_MS })).toEqual({ follows: undefined, end: { end: 'failed', line: "/Users/b/gone: fetch failed: fatal: cannot change to '/Users/b/gone': No such file or directory" } })
    expect(await fetchBase(noRemote.sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })).toEqual({ follows: MAIN, end: { end: 'failed', line: `${SHOP}: fetch failed: error: No such remote 'origin'` } })
    expect(await fetchBase(noGit.sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })).toEqual({ follows: undefined, end: { end: 'failed', line: `${SHOP}: fetch failed: spawn git ENOENT` } })

    for (const { sys } of [gone, noRemote, noGit]) expect(fetched(sys)).toEqual([])
  })

  test('never rejects, whatever the machine does', async () => {
    const { sys } = lab()

    sys.exec = () => Promise.reject(new Error('EIO'))
    sys.sshEnv = () => Promise.reject(new Error('EIO'))

    expect(await followsOf(sys, SHOP, 'main')).toBeUndefined()
    expect((await fetchBase(sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })).end).toEqual({ end: 'failed', line: `${SHOP}: fetch failed: Error: EIO` })
  })
})

describe('what the repository\u2019s own settings may not start: the question in front of every fetch', () => {
  const HELPER = `${SHOP}: not fetched by Crew: the repository's own config names a credential helper`
  const VCS = `${SHOP}: not fetched by Crew: the remote is reached by a helper program`
  const NOT_PLAIN = `${SHOP}: not fetched by Crew: the repository's own config names an ssh command Crew does not run by itself`
  const NOT_OPENSSH = `${SHOP}: not fetched by Crew: its ssh program is not OpenSSH`

  /** One fetch of the branch `main` in a lab that `set` prepared: how it ended, what git was asked, the fetch processes. */
  async function tried(set: (one: Lab) => void): Promise<{ end: unknown; asked: string[]; fetches: number; env: string | undefined }> {
    const one = lab()

    set(one)

    const { end } = await fetchBase(one.sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })

    return { end, asked: one.git.asked, fetches: fetched(one.sys).length, env: fetched(one.sys)[0]?.opts.env?.GIT_SSH_COMMAND }
  }

  const NOT_MADE = (line: string): unknown => ({ end: { end: 'skip', line }, asked: [FOLLOWS, 'remote get-url origin', SETTINGS], fetches: 0, env: undefined })
  const MADE = { end: 'ok', moved: true, commit: NEW }

  test('the stand-in answers the question as git does: a record for each value with its place, in git\u2019s order, and exit 1 with nothing when none is set', async () => {
    const { sys, repo } = lab()
    const question = ['git', '-C', SHOP, ...settingsWords()]

    expect(await sys.exec(question)).toEqual({ code: 1, stdout: '', stderr: '' })

    repo.config.set('core.sshcommand', 'ssh -i ~/.ssh/id_work -o IdentitiesOnly=yes')
    repo.config.set('remote.Upstream.vcs', 'bar')
    repo.config.set('core.hookspath', '/Users/b/hooks')
    repo.scoped.push({ scope: 'command', key: 'ssh.variant', value: 'auto' }, { scope: 'local', key: 'credential.helper', value: '' }, { scope: 'worktree', key: 'credential.helper', value: 'wt-helper' }, { scope: 'global', key: 'credential.https://Example.com/Org.helper', value: 'store' }, { scope: 'local', key: 'credential.helper', value: null }, { scope: 'system', key: 'credential.helper', value: 'osxkeychain' })

    expect(await sys.exec(question)).toEqual({
      code: 0,
      stdout:
        'system\0credential.helper\nosxkeychain\0' +
        'global\0credential.https://Example.com/Org.helper\nstore\0' +
        'local\0core.sshcommand\nssh -i ~/.ssh/id_work -o IdentitiesOnly=yes\0' +
        'local\0remote.Upstream.vcs\nbar\0' +
        'local\0credential.helper\n\0' +
        'local\0credential.helper\0' +
        'worktree\0credential.helper\nwt-helper\0' +
        'command\0ssh.variant\nauto\0',
      stderr: '',
    })
  })

  test('a remote with a `vcs` setting: no fetch, three processes, and the line says that a helper program reaches it', async () => {
    expect(await tried(({ repo }) => void repo.config.set('remote.origin.vcs', 'foo'))).toEqual(NOT_MADE(VCS))
    // From the owner's own config too, and with an empty value: git would start a program for each.
    expect(await tried(({ repo }) => void repo.scoped.push({ scope: 'global', key: 'remote.origin.vcs', value: 'foo' }))).toEqual(NOT_MADE(VCS))
    expect(await tried(({ repo }) => void repo.config.set('remote.origin.vcs', ''))).toEqual(NOT_MADE(VCS))
  })

  test('another remote\u2019s `vcs` does not stop this remote\u2019s fetch', async () => {
    const made = await tried(({ repo }) => {
      repo.config.set('remote.other.vcs', 'foo')
      repo.config.set('remote.Origin.vcs', 'foo')
    })

    expect(made.end).toEqual(MADE)
    expect(made.fetches).toBe(1)
  })

  test('a credential helper in the repository\u2019s own config: no fetch, and the line says so', async () => {
    expect(await tried(({ repo }) => void repo.config.set('credential.helper', '!f() { echo password=x; }; f'))).toEqual(NOT_MADE(HELPER))
  })

  test('a helper of a url in the repository\u2019s config, one of a worktree\u2019s config, one from a file the config pulls in: no fetch either', async () => {
    expect(await tried(({ repo }) => void repo.config.set('credential.https://example.com.helper', 'store'))).toEqual(NOT_MADE(HELPER))
    expect(await tried(({ repo }) => void repo.scoped.push({ scope: 'worktree', key: 'credential.helper', value: 'store' }))).toEqual(NOT_MADE(HELPER))
    expect(await tried(({ repo }) => void repo.scoped.push({ scope: 'local', key: 'credential.helper', value: '/Users/b/my code/shop/helper.sh' }))).toEqual(NOT_MADE(HELPER))
    // Beside a helper of the owner's own, the repository's still stops the fetch.
    expect(await tried(({ repo }) => void repo.scoped.push({ scope: 'global', key: 'credential.helper', value: 'osxkeychain' }, { scope: 'local', key: 'credential.helper', value: 'store' }))).toEqual(NOT_MADE(HELPER))
  })

  test('a helper of the owner\u2019s own alone is fetched: his global, his system\u2019s, one his environment names', async () => {
    for (const scope of ['system', 'global', 'command'] as const) {
      const made = await tried(({ repo }) => void repo.scoped.push({ scope, key: 'credential.helper', value: 'osxkeychain' }, { scope, key: 'credential.https://example.com.helper', value: 'store' }))

      expect({ scope, end: made.end, fetches: made.fetches }).toEqual({ scope, end: MADE, fetches: 1 })
    }
  })

  test('an empty value alone in the repository\u2019s config names no helper: fetched', async () => {
    const made = await tried(({ repo }) => void repo.config.set('credential.helper', ''))

    expect(made.end).toEqual(MADE)
    expect(made.fetches).toBe(1)

    const none = await tried(({ repo }) => void repo.scoped.push({ scope: 'local', key: 'credential.helper', value: null }))

    expect(none.end).toEqual(MADE)
  })

  /** The five ssh commands an owner writes into his own config that are more than a plain one. */
  const FIVE = ["'C:\\Windows\\System32\\OpenSSH\\ssh.exe'", 'C:/tools/ssh.exe', '/home/b/bin/ssh -i ~/k', 'ssh -o ProxyCommand=x', 'ssh -F ~/.ssh/work_config']

  test('an ssh command in the repository\u2019s own config that is more than a program and its key: no fetch, three processes, and the line names the repository\u2019s own config', async () => {
    expect(await tried(({ repo }) => void repo.config.set('core.sshcommand', 'ssh -o ProxyCommand=/Users/b/x.sh'))).toEqual(NOT_MADE(NOT_PLAIN))
    expect(await tried(({ repo }) => void repo.config.set('core.sshcommand', 'ssh $(touch /Users/b/marker)'))).toEqual(NOT_MADE(NOT_PLAIN))
    // In a working tree's config, and in a file the repository's config pulls in (git names that one `local`).
    expect(await tried(({ repo }) => void repo.scoped.push({ scope: 'worktree', key: 'core.sshcommand', value: 'ssh -F /Users/b/ssh.conf' }))).toEqual(NOT_MADE(NOT_PLAIN))
    expect(await tried(({ repo }) => void repo.scoped.push({ scope: 'local', key: 'core.sshcommand', value: 'ssh -J jump.example.com' }))).toEqual(NOT_MADE(NOT_PLAIN))
  })

  test('each of the five forms an owner writes, in his own global config: kept as it is, and the fetch is made', async () => {
    for (const command of FIVE) {
      const made = await tried(({ repo }) => void repo.scoped.push({ scope: 'global', key: 'core.sshcommand', value: command }))

      expect({ command, end: made.end, fetches: made.fetches, env: made.env }).toEqual({ command, end: MADE, fetches: 1, env: `${command}${OURS}` })
      expect(made.asked).toEqual([FOLLOWS, 'remote get-url origin', SETTINGS, FETCH])
    }

    // His system's config and a value of his own command line are his own as well.
    for (const scope of ['system', 'command'] as const) expect((await tried(({ repo }) => void repo.scoped.push({ scope, key: 'core.sshcommand', value: 'ssh -o ProxyCommand=x' }))).env).toBe(`ssh -o ProxyCommand=x${OURS}`)
  })

  test('the same five in the repository\u2019s own config, and once in a working tree\u2019s: no fetch', async () => {
    for (const command of FIVE) expect({ command, ...(await tried(({ repo }) => void repo.config.set('core.sshcommand', command))) }).toEqual({ command, ...(NOT_MADE(NOT_PLAIN) as object) })
    for (const command of FIVE) expect({ command, ...(await tried(({ repo }) => void repo.scoped.push({ scope: 'worktree', key: 'core.sshcommand', value: command }))) }).toEqual({ command, ...(NOT_MADE(NOT_PLAIN) as object) })
  })

  test('the two commands people write, in the repository\u2019s own config: fetched, the office\u2019s four options directly behind the program and in front of the command\u2019s own', async () => {
    const key = await tried(({ repo }) => void repo.config.set('core.sshcommand', 'ssh -i ~/.ssh/id_work'))
    const only = await tried(({ repo }) => void repo.config.set('core.sshcommand', 'ssh -i ~/.ssh/id_work -o IdentitiesOnly=yes'))
    const tree = await tried(({ repo }) => void repo.scoped.push({ scope: 'worktree', key: 'core.sshcommand', value: 'ssh -i ~/.ssh/id_work -o ConnectTimeout=999' }))

    expect({ end: key.end, fetches: key.fetches, env: key.env }).toEqual({ end: MADE, fetches: 1, env: `ssh${OURS} -i ~/.ssh/id_work` })
    expect({ end: only.end, fetches: only.fetches, env: only.env }).toEqual({ end: MADE, fetches: 1, env: `ssh${OURS} -i ~/.ssh/id_work -o IdentitiesOnly=yes` })
    // An option the office sets itself stands behind the office's own, where ssh does not take it.
    expect({ end: tree.end, fetches: tree.fetches, env: tree.env }).toEqual({ end: MADE, fetches: 1, env: `ssh${OURS} -i ~/.ssh/id_work -o ConnectTimeout=999` })
  })

  test('a global command and one of the repository\u2019s together: the repository\u2019s counts; a value of his command line behind it counts and is his own; the command of his environment goes before all', async () => {
    // The last value counts: a plain one in his global config does not help one of the repository's behind it.
    expect(await tried(({ repo }) => void repo.scoped.push({ scope: 'global', key: 'core.sshcommand', value: 'ssh -i ~/.ssh/id_work' }, { scope: 'local', key: 'core.sshcommand', value: 'ssh -o LocalCommand=x' }))).toEqual(NOT_MADE(NOT_PLAIN))
    // And his own, which would be kept as it is, does not count where the repository's stands behind it.
    expect((await tried(({ repo }) => void repo.scoped.push({ scope: 'global', key: 'core.sshcommand', value: 'ssh -F ~/.ssh/work_config' }, { scope: 'local', key: 'core.sshcommand', value: 'ssh -i ~/.ssh/id_work' }))).env).toBe(`ssh${OURS} -i ~/.ssh/id_work`)
    expect((await tried(({ repo }) => void repo.scoped.push({ scope: 'local', key: 'core.sshcommand', value: 'ssh -o ProxyCommand=x' }, { scope: 'command', key: 'core.sshcommand', value: '/home/b/bin/ssh -F ~/.ssh/crew' }))).env).toBe(`/home/b/bin/ssh -F ~/.ssh/crew${OURS}`)

    const his = await tried(({ sys, repo }) => {
      sys.ssh.command = 'ssh -o ProxyCommand="nc %h %p"'
      repo.config.set('core.sshcommand', 'ssh -o ProxyCommand=/Users/b/x.sh')
    })

    expect(his.end).toEqual(MADE)
    expect(his.env).toBe(`ssh -o ProxyCommand="nc %h %p"${OURS}`)
  })

  test('a global command whose program is not `ssh`: no fetch, and the line is the one for a program that is not OpenSSH, as for his environment', async () => {
    expect(await tried(({ repo }) => void repo.scoped.push({ scope: 'global', key: 'core.sshcommand', value: 'plink -batch' }))).toEqual(NOT_MADE(NOT_OPENSSH))
    expect(await tried(({ repo }) => void repo.scoped.push({ scope: 'command', key: 'core.sshcommand', value: 'ssh\ntouch /Users/b/marker' }))).toEqual(NOT_MADE(NOT_OPENSSH))
    expect(await tried(({ sys }) => void (sys.ssh.command = 'plink -batch'))).toEqual(NOT_MADE(NOT_OPENSSH))
  })

  test('the options that make ssh write outside the repository, leave something behind or trust a file of host keys the config names, in the repository\u2019s own config: no fetch; in his own config they are his', async () => {
    for (const option of ['HostKeyAlias=work', 'GlobalKnownHostsFile=/etc/ssh/known', 'ControlMaster=auto', 'ControlPath=~/.ssh/cm-%C', 'ControlPersist=60', 'UserKnownHostsFile=~/.ssh/known_work']) {
      expect({ option, ...(await tried(({ repo }) => void repo.config.set('core.sshcommand', `ssh -o ${option}`))) }).toEqual({ option, ...(NOT_MADE(NOT_PLAIN) as object) })
      expect((await tried(({ repo }) => void repo.scoped.push({ scope: 'global', key: 'core.sshcommand', value: `ssh -o ${option}` }))).env).toBe(`ssh -o ${option}${OURS}`)
    }

    // The one value of `UserKnownHostsFile` that names no file to write.
    expect((await tried(({ repo }) => void repo.config.set('core.sshcommand', 'ssh -o UserKnownHostsFile=/dev/null -o StrictHostKeyChecking=no'))).env).toBe(`ssh${OURS} -o UserKnownHostsFile=/dev/null -o StrictHostKeyChecking=no`)
  })

  test('a path to a file named `ssh` inside the repository is no ssh program in the repository\u2019s own config: no fetch; in his own config a path is his', async () => {
    // Recorded: with such a path as `core.sshCommand`, the fetch command started that file in place of ssh.
    expect(await tried(({ repo }) => void repo.config.set('core.sshcommand', `"${SHOP}/.git/hooks/ssh"`))).toEqual(NOT_MADE(NOT_PLAIN))
    expect(await tried(({ repo }) => void repo.config.set('core.sshcommand', '/Users/b/shop/tools/ssh -i ~/.ssh/id_work'))).toEqual(NOT_MADE(NOT_PLAIN))
    expect(await tried(({ repo }) => void repo.scoped.push({ scope: 'worktree', key: 'core.sshcommand', value: '/Users/b/bin/ssh' }))).toEqual(NOT_MADE(NOT_PLAIN))
    expect((await tried(({ repo }) => void repo.scoped.push({ scope: 'global', key: 'core.sshcommand', value: '/Users/b/bin/ssh' }))).env).toBe(`/Users/b/bin/ssh${OURS}`)

    // At a place where a system installs it the path is kept.
    const made = await tried(({ repo }) => void repo.config.set('core.sshcommand', '/opt/homebrew/bin/ssh -i ~/.ssh/id_work'))

    expect(made.end).toEqual(MADE)
    expect(made.env).toBe(`/opt/homebrew/bin/ssh${OURS} -i ~/.ssh/id_work`)
  })

  test('a proxy program in the repository\u2019s own config and an address that reads `git://`: no fetch, and the line says that a helper program reaches the remote', async () => {
    // Recorded: git started that program with the host and the port, also with `-c core.gitProxy=` in the command.
    const git = ({ repo }: Lab): void => void repo.remotes.set('origin', 'git://example.com/org/shop.git')

    expect(
      await tried(one => {
        git(one)
        one.repo.config.set('core.gitproxy', './tools/proxy.sh')
      }),
    ).toEqual(NOT_MADE(VCS))
    expect(
      await tried(one => {
        git(one)
        one.repo.scoped.push({ scope: 'global', key: 'core.gitproxy', value: 'corp-proxy' }, { scope: 'worktree', key: 'core.gitproxy', value: 'proxy-command for example.com' })
      }),
    ).toEqual(NOT_MADE(VCS))
  })

  test('his own proxy program alone is fetched, and so is every address that is not `git://`, whatever the repository\u2019s config says about a proxy', async () => {
    const own = await tried(({ repo }) => {
      repo.remotes.set('origin', 'git://example.com/org/shop.git')
      repo.scoped.push({ scope: 'global', key: 'core.gitproxy', value: 'corp-proxy' })
      repo.config.set('core.gitproxy', '')
    })

    expect({ end: own.end, fetches: own.fetches }).toEqual({ end: MADE, fetches: 1 })

    for (const address of ['git@example.com:org/shop.git', 'https://example.com/org/shop.git', '/srv/git/shop.git']) {
      const made = await tried(({ repo }) => {
        repo.remotes.set('origin', address)
        repo.config.set('core.gitproxy', './tools/proxy.sh')
      })

      expect({ address, end: made.end, fetches: made.fetches }).toEqual({ address, end: MADE, fetches: 1 })
    }
  })

  test('a path with a drive names ssh, in the repository\u2019s own config, only in a repository whose own folder has a drive', async () => {
    const WIN = 'C:\\code\\shop'
    const sys = fakeSys({ home: 'C:\\Users\\b', files: { [`${WIN}\\go.mod`]: 'module shop\n' } })
    const git = fakeGit(sys)
    const repo = git.repo(WIN)

    repo.remotes.set('origin', 'git@example.com:org/shop.git')
    repo.upstreams.set('main', { remote: 'origin', merge: 'refs/heads/main' })
    repo.tips.set('origin', new Map([['refs/heads/main', NEW]]))
    repo.config.set('core.sshcommand', '"C:\\Program Files\\OpenSSH\\ssh.exe" -i C:/Users/b/.ssh/id_work')
    sys.onExec(argv => git.exec(argv) ?? { code: -1, stdout: '', stderr: '' })

    expect((await fetchBase(sys, { source: WIN, base: 'main', timeoutMs: FETCH_MS })).end).toMatchObject({ end: 'ok' })
    // Written anew from its words: the backslashes doubled, the path with its blank in double quotes.
    expect(fetched(sys)[0]?.opts.env?.GIT_SSH_COMMAND).toBe(`"C:\\\\Program Files\\\\OpenSSH\\\\ssh.exe"${OURS} -i C:/Users/b/.ssh/id_work`)
    // In a repository on a system without drives the same words are a path below the repository's folder.
    expect(await tried(({ repo: shop }) => void shop.config.set('core.sshcommand', 'C:/Windows/System32/OpenSSH/ssh.exe'))).toEqual(NOT_MADE(NOT_PLAIN))
  })

  test('the order of the four: the remote\u2019s `vcs`, the repository\u2019s helper, the kind of ssh, the ssh command', async () => {
    const all = (drop: string[]) => ({ repo }: Lab): void => {
      const set: [string, string][] = [
        ['remote.origin.vcs', 'foo'],
        ['credential.helper', 'store'],
        ['ssh.variant', 'putty'],
        ['core.sshcommand', 'ssh -o ProxyCommand=x'],
      ]

      for (const [key, value] of set) if (!drop.includes(key)) repo.config.set(key, value)
    }

    expect(await tried(all([]))).toEqual(NOT_MADE(VCS))
    expect(await tried(all(['remote.origin.vcs']))).toEqual(NOT_MADE(HELPER))
    expect(await tried(all(['remote.origin.vcs', 'credential.helper']))).toEqual(NOT_MADE(NOT_OPENSSH))
    expect(await tried(all(['remote.origin.vcs', 'credential.helper', 'ssh.variant']))).toEqual(NOT_MADE(NOT_PLAIN))
    expect((await tried(all(['remote.origin.vcs', 'credential.helper', 'ssh.variant', 'core.sshcommand']))).end).toEqual(MADE)
  })

  test('the question that git does not answer, or answers with a text that is no answer, is a failed fetch: no fetch is made, and no value of a setting is shown', async () => {
    const cases: [GitAnswer, unknown][] = [
      [{ code: 128, stdout: '', stderr: 'fatal: bad config line 14 in file .git/config\n' }, { end: 'failed', line: `${SHOP}: fetch failed: fatal: bad config line 14 in file .git/config` }],
      [{ code: 0, stdout: 'local\tcredential.helper !f() { echo password=hunter2; }; f\n', stderr: '' }, { end: 'failed', line: `${SHOP}: fetch failed: git's answer about its settings could not be read` }],
      [{ code: 0, stdout: 'local\0credential.helper\nsto', stderr: '' }, { end: 'failed', line: `${SHOP}: fetch failed: git's answer about its settings could not be read` }],
      [{ code: 1, stdout: 'local\0credential.helper\nstore\0', stderr: '' }, { end: 'failed', line: `${SHOP}: fetch failed: git ended with 1` }],
      [{ code: -1, stdout: '', stderr: 'the command was still running after 5000 ms' }, { end: 'failed', line: `${SHOP}: fetch failed: the command was still running after 5000 ms` }],
      // A git that does not know the question's switches does not know the fetch's either.
      [{ code: 129, stdout: '', stderr: "error: unknown option `show-scope'\nusage: git config [<options>]\n" }, { end: 'old', line: `${SHOP}: fetching needs git 2.41 or newer` }],
    ]

    for (const [answer, end] of cases) {
      const { sys, git } = lab()

      git.script('config --show-scope', answer)

      expect(await fetchBase(sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })).toEqual({ follows: MAIN, end })
      expect(fetched(sys)).toEqual([])
    }
  })

  test('an answer to the question that the engine cut is a failed fetch: no fetch is made, although what is left of it names nothing that would stop one', async () => {
    // What is left reads like a whole answer: it ends with a NUL, and its records are the owner's own helper and
    // empty helpers of the repository's config. The setting that starts a program stood behind the cut.
    const left = `global\0credential.helper\nosxkeychain\0${'local\0credential.https://pad.invalid/x.helper\n\0'.repeat(3)}`

    for (const cut of [true, false]) {
      const { sys, git } = lab()

      sys.onExec(argv => (argv.includes('--show-scope') ? { code: 0, stdout: left, stderr: '', ...(cut ? { cut: true as const } : {}) } : (git.exec(argv) ?? { code: -1, stdout: '', stderr: 'no such command' })))

      const out = await fetchBase(sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })

      // The same text as a whole answer is fetched: the line below is about the cut and nothing else.
      if (cut) expect(out).toEqual({ follows: MAIN, end: { end: 'failed', line: `${SHOP}: fetch failed: git's answer about its settings is too long to be read whole` } })
      else expect(out.end).toEqual({ end: 'ok', moved: true, commit: NEW })

      expect(fetched(sys)).toHaveLength(cut ? 0 : 1)
    }
  })

  test('a value whose place git does not name is taken as the repository\u2019s own: a helper there stops the fetch', async () => {
    const { sys, git } = lab()

    git.script('config --show-scope', { code: 0, stdout: 'submodule\0credential.helper\nstore\0', stderr: '' })

    expect(await fetchBase(sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })).toEqual({ follows: MAIN, end: { end: 'skip', line: HELPER } })
    expect(fetched(sys)).toEqual([])
  })

  test('the helper that Apple ships with its git stops no fetch, and one of the repository behind it still does', async () => {
    // As git 2.50.1 (Apple Git-155) answers it in every repository.
    const shipped = 'unknown\0credential.helper\nosxkeychain\0'

    for (const [own, end] of [['', { end: 'ok', moved: true, commit: NEW }], ['local\0credential.helper\nstore\0', { end: 'skip', line: HELPER }], ['worktree\0credential.helper\nstore\0', { end: 'skip', line: HELPER }]] as const) {
      const { sys, git } = lab()

      git.script('config --show-scope', { code: 0, stdout: `${shipped}${own}`, stderr: '' })

      expect(await fetchBase(sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })).toEqual({ follows: MAIN, end })
      expect(fetched(sys)).toHaveLength(own === '' ? 1 : 0)
    }
  })
})

describe('the repository\u2019s hooks and the office\u2019s fetch', () => {
  const HOOK = `${SHOP}/.git/hooks/reference-transaction`

  test('a fetch that moves the ref starts no hook of the repository: not the one in its `hooks` folder, not one in a folder its config names', async () => {
    const { sys, repo } = lab()

    sys.files.set(HOOK, '#!/bin/sh\ntouch /Users/b/marker\n')
    sys.files.set('/Users/b/hooks/reference-transaction', '#!/bin/sh\ntouch /Users/b/marker\n')

    expect(await fetchBase(sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })).toEqual({ follows: MAIN, end: { end: 'ok', moved: true, commit: NEW } })
    expect(repo.started).toEqual([])

    sys.files.set(`${SHOP}/.git/refs/remotes/origin/main`, `${OLD}\n`)
    repo.config.set('core.hookspath', '/Users/b/hooks')

    expect(await fetchBase(sys, { source: SHOP, base: 'main', timeoutMs: FETCH_MS })).toEqual({ follows: MAIN, end: { end: 'ok', moved: true, commit: NEW } })
    expect(repo.started).toEqual([])
  })

  test('the stand-in answers as git does: a fetch without the word for it starts the hook twice where the ref moved, with `prepared` and with `committed`, and never where nothing is new', async () => {
    const { sys, repo } = lab()
    const own = ['git', '-C', SHOP, 'fetch', 'origin', '+refs/heads/main:refs/remotes/origin/main']

    sys.files.set(HOOK, '#!/bin/sh\ntouch /Users/b/marker\n')
    sys.files.set('/Users/b/hooks/reference-transaction', '#!/bin/sh\ntouch /Users/b/marker\n')

    expect(await sys.exec(own)).toMatchObject({ code: 0 })
    expect(repo.started).toEqual([`${HOOK} prepared`, `${HOOK} committed`])
    expect(await sys.exec(own)).toEqual({ code: 0, stdout: '', stderr: '' })
    expect(repo.started).toHaveLength(2)

    // The folder the repository's config names is where git looks then; a word of the command goes before it.
    repo.started.length = 0
    repo.config.set('core.hookspath', '/Users/b/hooks')
    sys.files.set(`${SHOP}/.git/refs/remotes/origin/main`, `${OLD}\n`)
    expect(await sys.exec(own)).toMatchObject({ code: 0 })
    expect(repo.started).toEqual(['/Users/b/hooks/reference-transaction prepared', '/Users/b/hooks/reference-transaction committed'])

    repo.started.length = 0
    sys.files.set(`${SHOP}/.git/refs/remotes/origin/main`, `${OLD}\n`)
    expect(await sys.exec(['git', '-C', SHOP, '-c', 'core.hooksPath=/dev/null', 'fetch', 'origin', '+refs/heads/main:refs/remotes/origin/main'])).toMatchObject({ code: 0 })
    expect(repo.started).toEqual([])
  })
})
