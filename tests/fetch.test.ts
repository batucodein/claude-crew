// src/core/fetch.ts: the office's fetch as words. What git answers here was recorded from git 2.50.1 on macOS in a
// lab folder, 2026-12-04. The texts of a fetch that would have asked (a server that wants a login, a key that is
// refused) were recorded from the same git and its ssh against a lab server, by hand, and not by these tests.
// The answer of `git config --show-scope -z --get-regexp`, what a `vcs` setting and a credential helper start, and how
// the shell reads a backslash in an ssh command were recorded from the same git in a lab folder as well; that ssh
// knows each option a plain command may hold, and that the first of two values of an option counts, from OpenSSH
// 10.0 asked with `ssh -G`, which connects nowhere. What a proxy program of the repository's config does at a
// `git://` address, what a path to a file named `ssh` inside the repository does as the ssh command, and what
// `http.saveCookies` does to the file `http.cookieFile` names were recorded from the same git in one more lab folder,
// against a server on 127.0.0.1. Which value of `core.sshCommand` git lists last and runs where the key is set in
// several places, that the fetch command still moves the ref without a word about the proxy program, and that
// `sh`, `dash`, `bash` and `zsh` read a plain command the same after it is written anew were recorded from the same
// git and those shells in a further lab folder. What an answer about the settings of more than 4 MiB hides when it
// is cut at that length was recorded from the same git with a process call of the lab's that keeps 4 MiB; no such
// answer went through the engine.

import { describe, expect, test } from 'claude-code/testing'

import { addressSkip, ahead, FETCH_ASKED_MS, FETCH_MS, fetchArgv, fetchedAt, fetchEnv, followsWords, fresh, FRESH_MS, NOT_OPENSSH, NOT_PLAIN, OWN_HELPER, parseFollows, parseSettings, parseSshConfig, plainSsh, readFetch, readSettings, SCOPES, SETTING_KEYS, settingsSkip, settingsWords, skipped, sshOf, STARTS_PROGRAM, targetOf, tooOld } from '../src/core/fetch'
import type { FetchAbout, Scope, Setting } from '../src/core/fetch'
import type { ExecEnd } from '../src/core/types'

const A = '09eadc2de5a375245c266784fe3f2d4bf336fa6a'
const B = 'ceecf811c79745cd19ce9fb35586c33c59ce2092'
const WIN = 'C:\\code\\payments'
const MAC = '/Users/b/code/payments'
/** An address git starts no program for, whatever its settings say about a proxy. */
const HTTPS = 'https://example.com/org/payments.git'
const ABOUT: FetchAbout = { source: WIN, remote: 'origin', remoteRef: 'refs/heads/release/2.5', timeoutMs: FETCH_MS }
/** The office's own four options of every ssh command, with the blank in front. */
const OURS = ' -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=15 -o ServerAliveCountMax=2'
/** The owner's own places of a setting, and the repository's own; a place that is not named counts as the repository's. */
const HIS = ['system', 'global', 'command'] as const
const SHARED = ['local', 'worktree', undefined] as const
/** The five ssh commands an owner writes into his own config that are more than a plain one. */
const FIVE = ["'C:\\Windows\\System32\\OpenSSH\\ssh.exe'", 'C:/tools/ssh.exe', '/home/b/bin/ssh -i ~/k', 'ssh -o ProxyCommand=x', 'ssh -F ~/.ssh/work_config']

/** The variable a fetch would run with for this ssh command, or the reason no fetch is made. */
function variable(env: Parameters<typeof sshOf>[0], config: Parameters<typeof sshOf>[1], source: string): string {
  const ssh = sshOf(env, config, source)

  return 'skip' in ssh ? ssh.skip : (fetchEnv(ssh.command, ssh.behind).GIT_SSH_COMMAND ?? '')
}

/** One line of git's answer to the question about a base. */
function line(...fields: string[]): string {
  return `${fields.join('\0')}\n`
}

function ended(code: number, stderr: string, stdout = ''): ExecEnd {
  return { code, stdout, stderr }
}

describe('what a base follows', () => {
  test('the question, word for word: the branch\u2019s own name first, then the four fields about what it follows', () => {
    expect(followsWords('release/2.5')).toEqual(['for-each-ref', '--format=%(refname)%00%(upstream)%00%(upstream:remotename)%00%(upstream:remoteref)%00%(upstream:short)', 'refs/heads/release/2.5'])
  })

  test('a base that follows a branch of a remote: the tracking ref, the remote, the branch there, the name for the screen', () => {
    expect(parseFollows(line('refs/heads/main', 'refs/remotes/origin/main', 'origin', 'refs/heads/main', 'origin/main'), 'main')).toEqual({ kind: 'remote', upstream: 'refs/remotes/origin/main', remote: 'origin', remoteRef: 'refs/heads/main', short: 'origin/main' })
  })

  test('a base that follows nothing, and one whose remote is an address or that no fetch rule covers (git names nothing for both)', () => {
    expect(parseFollows(line('refs/heads/lonely', '', '', '', ''), 'lonely')).toEqual({ kind: 'none' })
  })

  test('a base that follows another local branch is not a base on a remote', () => {
    expect(parseFollows(line('refs/heads/follower', 'refs/heads/main', '.', 'refs/heads/main', 'main'), 'follower')).toEqual({ kind: 'local', upstream: 'refs/heads/main', short: 'main' })
  })

  test('a base that follows a branch this machine never fetched still follows it', () => {
    expect(parseFollows(line('refs/heads/ghost', 'refs/remotes/origin/never-fetched', 'origin', 'refs/heads/never-fetched', 'origin/never-fetched'), 'ghost')).toEqual({ kind: 'remote', upstream: 'refs/remotes/origin/never-fetched', remote: 'origin', remoteRef: 'refs/heads/never-fetched', short: 'origin/never-fetched' })
  })

  test('a name that is no branch: no line at all', () => {
    expect(parseFollows('', 'nothere')).toEqual({ kind: 'missing' })
  })

  test('git also answers for the branch `release/2.5` when it is asked for `release`: only the line with the exact name counts', () => {
    const answer = line('refs/heads/release/2.5', 'refs/remotes/origin/release/2.5', 'origin', 'refs/heads/release/2.5', 'origin/release/2.5')

    expect(parseFollows(answer, 'release')).toEqual({ kind: 'missing' })
    expect(parseFollows(answer, 'release/2.5')).toMatchObject({ kind: 'remote', short: 'origin/release/2.5' })
    // Both are there: each is answered by its own line, whatever the order.
    expect(parseFollows(line('refs/heads/release', '', '', '', '') + answer, 'release')).toEqual({ kind: 'none' })
    expect(parseFollows(answer + line('refs/heads/release', '', '', '', ''), 'release/2.5')).toMatchObject({ kind: 'remote' })
  })

  test('an answer whose NULs did not arrive is no answer: nothing is known, which is not "no such branch"', () => {
    expect(parseFollows('refs/heads/main refs/remotes/origin/main origin refs/heads/main origin/main\n', 'main')).toBeUndefined()
  })

  test('a remote or a ref that could be read as a switch or as two words follows nothing: it never reaches the fetch command', () => {
    expect(parseFollows(line('refs/heads/main', 'refs/remotes/--upload-pack=x/main', '--upload-pack=x', 'refs/heads/main', '--upload-pack=x/main'), 'main')).toEqual({ kind: 'none' })
    expect(parseFollows(line('refs/heads/main', 'refs/remotes/my remote/main', 'my remote', 'refs/heads/main', 'my remote/main'), 'main')).toEqual({ kind: 'none' })
    expect(parseFollows(line('refs/heads/main', 'refs/remotes/origin/main', 'origin', '--all', 'origin/main'), 'main')).toEqual({ kind: 'none' })
    // An upstream outside `refs/remotes/` on a named remote is nothing the office fetches.
    expect(parseFollows(line('refs/heads/main', 'refs/tags/v1', 'origin', 'refs/tags/v1', 'v1'), 'main')).toEqual({ kind: 'none' })
  })

  test('the target: the tracking ref for a base on a remote; the base itself, marked local, for one that follows nothing or a local branch; none for a name that is no branch', () => {
    expect(targetOf('main', { kind: 'remote', upstream: 'refs/remotes/origin/main', remote: 'origin', remoteRef: 'refs/heads/main', short: 'origin/main' })).toEqual({ ref: 'refs/remotes/origin/main', short: 'origin/main', local: false })
    expect(targetOf('release/2.5', { kind: 'none' })).toEqual({ ref: 'refs/heads/release/2.5', short: 'release/2.5', local: true })
    expect(targetOf('follower', { kind: 'local', upstream: 'refs/heads/main', short: 'main' })).toEqual({ ref: 'refs/heads/follower', short: 'follower', local: true })
    expect(targetOf('nothere', { kind: 'missing' })).toBeUndefined()
  })
})

describe('the fetch command and its variables', () => {
  test('the command, word for word, for a folder with a space in its path', () => {
    expect(fetchArgv('C:\\my code\\payments', { remote: 'origin', remoteRef: 'refs/heads/main', upstream: 'refs/remotes/origin/main' })).toEqual([
      'git',
      '-C',
      'C:\\my code\\payments',
      '-c',
      'credential.interactive=false',
      '-c',
      'core.askPass=',
      '-c',
      'protocol.ext.allow=never',
      '-c',
      'core.alternateRefsCommand=',
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'core.fsmonitor=false',
      '-c',
      'http.saveCookies=false',
      '-c',
      'http.lowSpeedLimit=1000',
      '-c',
      'http.lowSpeedTime=30',
      'fetch',
      '--no-tags',
      '--no-write-fetch-head',
      '--no-auto-maintenance',
      '--no-recurse-submodules',
      '--refmap=',
      '--porcelain',
      '--upload-pack=git-upload-pack',
      'origin',
      '+refs/heads/main:refs/remotes/origin/main',
    ])
  })

  test('no word of the command is about the proxy program: a word switches nothing off there, and the question in front of the fetch handles it', () => {
    // Recorded: with `-c core.gitProxy=` in the command, a proxy program of the repository's config still ran.
    const words = fetchArgv(MAC, { remote: 'origin', remoteRef: 'refs/heads/main', upstream: 'refs/remotes/origin/main' })

    expect(words.filter(word => /proxy/i.test(word))).toEqual([])
    expect(words).toHaveLength(31)
    expect(words.indexOf('fetch')).toBe(21)
    expect(SETTING_KEYS).toContain('core\\.gitproxy')
  })

  test('the variables: git and ssh ask nobody, the two askpass variables are set and empty, and his own ssh command stands in front of the office\u2019s four options', () => {
    expect(fetchEnv('ssh -i ~/.ssh/work')).toEqual({
      GIT_TERMINAL_PROMPT: '0',
      GIT_ASKPASS: '',
      SSH_ASKPASS: '',
      SSH_ASKPASS_REQUIRE: 'never',
      GCM_INTERACTIVE: 'never',
      GIT_NO_LAZY_FETCH: '1',
      GIT_SSH_COMMAND: 'ssh -i ~/.ssh/work -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=15 -o ServerAliveCountMax=2',
    })
  })

  test('the variable for a plain command: the office\u2019s four options stand directly behind the program and in front of the command\u2019s own', () => {
    // Recorded with OpenSSH 10.0: of two values of an option the first counted, so the office's four win there.
    expect(fetchEnv('ssh', '-i ~/.ssh/work -o ConnectTimeout=999').GIT_SSH_COMMAND).toBe(`ssh${OURS} -i ~/.ssh/work -o ConnectTimeout=999`)
    expect(fetchEnv('"C:\\\\Program Files\\\\OpenSSH\\\\ssh.exe"', '-i k').GIT_SSH_COMMAND).toBe(`"C:\\\\Program Files\\\\OpenSSH\\\\ssh.exe"${OURS} -i k`)
    // Nothing of its own: the program and the four, with no blank behind them.
    expect(fetchEnv('ssh', '').GIT_SSH_COMMAND).toBe(`ssh${OURS}`)
    expect(fetchEnv('ssh').GIT_SSH_COMMAND).toBe(`ssh${OURS}`)
    // The other variables are the same ones.
    expect({ ...fetchEnv('ssh', '-i k'), GIT_SSH_COMMAND: '' }).toEqual({ ...fetchEnv('ssh'), GIT_SSH_COMMAND: '' })
  })

  test('the one question about git\u2019s settings, word for word: the settings that start a program no word of the command switches off, each value with the place it comes from', () => {
    expect(SETTING_KEYS).toBe('^(core\\.sshcommand|core\\.gitproxy|ssh\\.variant|credential\\.(.*\\.)?helper|remote\\..*\\.vcs)$')
    expect(settingsWords()).toEqual(['config', '--show-scope', '-z', '--get-regexp', '^(core\\.sshcommand|core\\.gitproxy|ssh\\.variant|credential\\.(.*\\.)?helper|remote\\..*\\.vcs)$'])
  })

  test('git\u2019s answer as it was recorded: a record for each value, the scope, a NUL, the key, a line feed, the value, a NUL', () => {
    // Recorded from git 2.50.1: a global config, the repository's own, a file it pulls in, a worktree's, the command's.
    const recorded =
      'global\0credential.helper\nosxkeychain\0' +
      'global\0credential.https://Example.com/Org.helper\nstore\0' +
      'global\0core.sshcommand\nssh -i ~/.ssh/id_global\0' +
      'local\0core.sshcommand\nssh -i ~/.ssh/id_work -o IdentitiesOnly=yes\0' +
      'local\0remote.origin.vcs\nfoo\0' +
      'local\0ssh.variant\nssh\0' +
      'local\0remote.Upstream.vcs\nbar\0' +
      'worktree\0credential.helper\nwt-helper\0' +
      'command\0ssh.variant\nauto\0'

    expect(parseSettings(recorded)).toEqual([
      { scope: 'global', key: 'credential.helper', value: 'osxkeychain' },
      { scope: 'global', key: 'credential.https://Example.com/Org.helper', value: 'store' },
      { scope: 'global', key: 'core.sshcommand', value: 'ssh -i ~/.ssh/id_global' },
      { scope: 'local', key: 'core.sshcommand', value: 'ssh -i ~/.ssh/id_work -o IdentitiesOnly=yes' },
      { scope: 'local', key: 'remote.origin.vcs', value: 'foo' },
      { scope: 'local', key: 'ssh.variant', value: 'ssh' },
      { scope: 'local', key: 'remote.Upstream.vcs', value: 'bar' },
      { scope: 'worktree', key: 'credential.helper', value: 'wt-helper' },
      { scope: 'command', key: 'ssh.variant', value: 'auto' },
    ])
    expect(parseSettings('system\0credential.helper\nmanager\0')).toEqual([{ scope: 'system', key: 'credential.helper', value: 'manager' }])
  })

  test('nothing is set: no record', () => {
    expect(parseSettings('')).toEqual([])
  })

  test('a value from a file the repository\u2019s config pulls in is the repository\u2019s own: git names it `local`', () => {
    // Recorded: the helper stood in a file named by `include.path` of `.git/config`.
    expect(parseSettings('local\0credential.helper\n!f() { echo included\0')).toEqual([{ scope: 'local', key: 'credential.helper', value: '!f() { echo included' }])
  })

  test('an empty value is the key, a line feed and nothing; a key written with no value at all is the key alone', () => {
    expect(parseSettings('local\0credential.helper\n\0local\0remote.other.vcs\n\0local\0credential.helper\0')).toEqual([
      { scope: 'local', key: 'credential.helper', value: '' },
      { scope: 'local', key: 'remote.other.vcs', value: '' },
      { scope: 'local', key: 'credential.helper', value: '' },
    ])
  })

  test('several values of one key are several records, in git\u2019s order', () => {
    expect(parseSettings('local\0credential.helper\n\0local\0credential.helper\ncache --timeout=30\0')).toEqual([
      { scope: 'local', key: 'credential.helper', value: '' },
      { scope: 'local', key: 'credential.helper', value: 'cache --timeout=30' },
    ])
  })

  test('only the first line feed ends the key: a value keeps its own; a line end of Windows in front of the value belongs to neither', () => {
    expect(parseSettings('local\0core.sshcommand\nssh\ntouch marker\0')).toEqual([{ scope: 'local', key: 'core.sshcommand', value: 'ssh\ntouch marker' }])
    expect(parseSettings('local\0core.sshcommand\r\nssh -i k\0global\0ssh.variant\r\nauto\0')).toEqual([
      { scope: 'local', key: 'core.sshcommand', value: 'ssh -i k' },
      { scope: 'global', key: 'ssh.variant', value: 'auto' },
    ])
  })

  test('the key\u2019s section and name count in lower case, whatever was handed in; what stands between them stays as written', () => {
    expect(parseSettings('local\0Core.SSHCommand\nssh\0local\0Remote.Origin.VCS\nfoo\0local\0CREDENTIAL.https://Example.COM/Path.Helper\nx\0')).toEqual([
      { scope: 'local', key: 'core.sshcommand', value: 'ssh' },
      { scope: 'local', key: 'remote.Origin.vcs', value: 'foo' },
      { scope: 'local', key: 'credential.https://Example.COM/Path.helper', value: 'x' },
    ])
  })

  test('a word in the scope\u2019s place that is none of the five: the value is taken as the repository\u2019s own', () => {
    // `submodule` is a word git has too; it does not say that the value is the owner's own.
    for (const word of ['submodule', 'Unknown', 'unknown ', 'Global', 'GLOBAL', 'global ', ' system', 'user', '']) expect(parseSettings(`${word}\0credential.helper\nevil\0`)?.filter(one => one.key === 'credential.helper')).toEqual([{ scope: 'local', key: 'credential.helper', value: 'evil' }])
  })

  test('the config that Apple ships beside its git has the word `unknown`: it is the system\u2019s', () => {
    expect(parseSettings('unknown\0credential.helper\nosxkeychain\0local\0credential.helper\nstore\0')).toEqual([
      { scope: 'system', key: 'credential.helper', value: 'osxkeychain' },
      { scope: 'local', key: 'credential.helper', value: 'store' },
    ])
  })

  test('no NUL where one must be: a value whose scope is missing is the repository\u2019s own, and the records behind it are still read', () => {
    // The scope of the first record is not there: its field is a value by itself, and the next one starts anew.
    expect(parseSettings('credential.helper\nevil\0global\0core.sshcommand\nssh -i k\0')).toEqual([
      { scope: 'local', key: 'credential.helper', value: 'evil' },
      { scope: 'global', key: 'core.sshcommand', value: 'ssh -i k' },
    ])
    // Two values in a row with no scope between them.
    expect(parseSettings('global\0ssh.variant\nssh\0credential.helper\nevil\0remote.origin.vcs\nfoo\0')).toEqual([
      { scope: 'global', key: 'ssh.variant', value: 'ssh' },
      { scope: 'local', key: 'credential.helper', value: 'evil' },
      { scope: 'local', key: 'remote.origin.vcs', value: 'foo' },
    ])
    // A scope with nothing behind it names no value of the owner's.
    expect(parseSettings('global\0')).toEqual([{ scope: 'local', key: 'global', value: '' }])
  })

  test('a text that is no answer: nothing is known, which is not "nothing is set"', () => {
    // No NUL at all (the answer without `-z`, or NULs that were lost on the way), and an answer that was cut.
    expect(parseSettings('local\tcredential.helper evil\n')).toBeUndefined()
    expect(parseSettings('core.sshcommand ssh -i k\n')).toBeUndefined()
    expect(parseSettings('error: unknown option `show-scope\'\n')).toBeUndefined()
    expect(parseSettings('global\0credential.helper\nosxkeychain\0local\0credential.helper\n')).toBeUndefined()
    expect(parseSettings('global\0credential.helper\nosxkeychain\0loc')).toBeUndefined()
    expect(parseSettings('\n')).toBeUndefined()
  })

  test('how the question ended: the records, nothing set (exit 1 and nothing written), or the end of a fetch that is not made', () => {
    expect(readSettings(WIN, { code: 0, stdout: 'global\0ssh.variant\nauto\0', stderr: '' })).toEqual([{ scope: 'global', key: 'ssh.variant', value: 'auto' }])
    expect(readSettings(WIN, { code: 1, stdout: '', stderr: '' })).toEqual([])
    expect(readSettings(WIN, { code: 128, stdout: '', stderr: 'fatal: bad config line 14 in file .git/config\n' })).toEqual({ end: 'failed', line: `${WIN}: fetch failed: fatal: bad config line 14 in file .git/config` })
    expect(readSettings(WIN, { code: -1, stdout: '', stderr: 'the command was still running after 5000 ms' })).toEqual({ end: 'failed', line: `${WIN}: fetch failed: the command was still running after 5000 ms` })
    // A git that does not know `--show-scope` does not know the fetch's `--porcelain` either.
    expect(readSettings(WIN, { code: 129, stdout: '', stderr: "error: unknown option `show-scope'\nusage: git config [<options>]\n" })).toEqual({ end: 'old', line: `${WIN}: fetching needs git 2.41 or newer` })
  })

  test('an answer the engine cut is no answer, also where what is left of it reads like a whole one: the setting that starts a program can stand in what is missing', () => {
    // Recorded with git 2.50.1: a config with 4 MiB of empty helpers of made-up urls and one `vcs` setting behind
    // them. Git listed the `vcs` record last; a process call that keeps 4 MiB handed on a text that ended with the
    // NUL of the last empty helper, and the fetch started the helper program of that `vcs` setting.
    const left = 'global\0credential.helper\nosxkeychain\0local\0credential.https://pad.invalid/00001.helper\n\0'
    const line = { end: 'failed', line: `${WIN}: fetch failed: git's answer about its settings is too long to be read whole` }

    // The same text, whole: two records, and nothing in them stops a fetch.
    expect(readSettings(WIN, { code: 0, stdout: left, stderr: '' })).toEqual([
      { scope: 'global', key: 'credential.helper', value: 'osxkeychain' },
      { scope: 'local', key: 'credential.https://pad.invalid/00001.helper', value: '' },
    ])
    expect(readSettings(WIN, { code: 0, stdout: left, stderr: '', cut: true })).toEqual(line)
    // Whatever else the answer says: no exit code and no text makes a cut answer a whole one.
    expect(readSettings(WIN, { code: 1, stdout: '', stderr: '', cut: true })).toEqual(line)
    expect(readSettings(WIN, { code: 129, stdout: '', stderr: "error: unknown option `show-scope'\n", cut: true })).toEqual(line)
    // No value of a setting is shown, and nothing git wrote on stderr.
    expect(readSettings(WIN, { code: 0, stdout: 'local\0credential.helper\n!f() { echo password=hunter2; }; f\0', stderr: 'warning: hunter2\n', cut: true })).toEqual(line)
  })

  test('an answer of more than a million characters is not read either, with or without the engine\u2019s word: every answer the engine cut is longer than that', () => {
    // The engine keeps 4,194,304 bytes of a stream, and a character takes three bytes at most: what is left of a
    // cut answer has more than 1,398,000 characters, whatever it holds.
    const record = 'local\0credential.https://pad.invalid/0001.helper\n\0'
    const whole = record.repeat(1_000_000 / record.length)
    const line = { end: 'failed', line: `${WIN}: fetch failed: git's answer about its settings is too long to be read whole` }

    // What the reading made of a text, in a few words: a failing test must not print a million characters.
    const read = (stdout: string): unknown => {
      const out = readSettings(WIN, { code: 0, stdout, stderr: '' })

      return Array.isArray(out) ? `${out.length} records` : out
    }

    expect(record).toHaveLength(50)
    expect(whole).toHaveLength(1_000_000)
    // A million characters are still read: 20,000 empty helpers, which stop no fetch.
    expect(read(whole)).toBe('20000 records')
    // One record more, and a text that would read as 20,001 records is no answer.
    expect(read(`${whole}${record}`)).toEqual(line)
    // What is left of an answer cut at 4 MiB, in the shape that hid a `vcs` setting from the question.
    expect(read(record.repeat(83_886))).toEqual(line)
  })

  test('an answer that cannot be read is a failed fetch, and no value of a setting is shown in its line', () => {
    const secret = 'local\tcredential.helper !f() { echo password=hunter2; }; f\n'

    expect(readSettings(WIN, { code: 0, stdout: secret, stderr: '' })).toEqual({ end: 'failed', line: `${WIN}: fetch failed: git's answer about its settings could not be read` })
    expect(readSettings(WIN, { code: 0, stdout: 'global\0credential.helper\nosxkeychain', stderr: '' })).toEqual({ end: 'failed', line: `${WIN}: fetch failed: git's answer about its settings could not be read` })
    // Exit 1 with something written is not "nothing is set".
    expect(readSettings(WIN, { code: 1, stdout: secret, stderr: '' })).toEqual({ end: 'failed', line: `${WIN}: fetch failed: git ended with 1` })
    expect(readSettings(WIN, { code: 128, stdout: secret, stderr: 'fatal: not in a git directory\n' })).toEqual({ end: 'failed', line: `${WIN}: fetch failed: fatal: not in a git directory` })
  })

  test('a remote with a `vcs` setting is reached by a helper program: no fetch, from whatever place the value comes and whatever it is', () => {
    const at = (scope: Scope, value: string, key = 'remote.origin.vcs'): Setting[] => [{ scope, key, value }]

    for (const scope of SCOPES) expect(`${scope} ${settingsSkip(at(scope, 'foo'), 'origin', HTTPS)}`).toBe(`${scope} ${STARTS_PROGRAM}`)

    // Recorded: with an empty value git 2.50.1 started a program named `git-remote-` from the path.
    expect(settingsSkip(at('local', ''), 'origin', HTTPS)).toBe(STARTS_PROGRAM)
    expect(settingsSkip([...at('local', 'foo'), ...at('local', '')], 'origin', HTTPS)).toBe(STARTS_PROGRAM)
    expect(settingsSkip([...at('global', ''), ...at('local', 'foo')], 'origin', HTTPS)).toBe(STARTS_PROGRAM)
  })

  test('another remote\u2019s `vcs` says nothing about this one; a remote\u2019s name is compared as it is written', () => {
    // Recorded: with `remote.other.vcs` and `remote.Origin.vcs` set, the fetch from `origin` started no program.
    expect(settingsSkip([{ scope: 'local', key: 'remote.other.vcs', value: 'foo' }], 'origin', HTTPS)).toBeUndefined()
    expect(settingsSkip([{ scope: 'local', key: 'remote.Origin.vcs', value: 'foo' }], 'origin', HTTPS)).toBeUndefined()
    expect(settingsSkip([{ scope: 'local', key: 'remote.origin.x.vcs', value: 'foo' }], 'origin', HTTPS)).toBeUndefined()
    expect(settingsSkip([{ scope: 'local', key: 'remote.origin.x.vcs', value: 'foo' }], 'origin.x', HTTPS)).toBe(STARTS_PROGRAM)
    expect(settingsSkip([{ scope: 'local', key: 'remote.Upstream.vcs', value: 'bar' }], 'Upstream', HTTPS)).toBe(STARTS_PROGRAM)
  })

  test('a credential helper in the repository\u2019s own config: no fetch; the owner\u2019s own helpers stay', () => {
    const helper = (scope: Scope, value: string, key = 'credential.helper'): Setting => ({ scope, key, value })

    expect(settingsSkip([helper('local', '!f() { echo password=x; }; f')], 'origin', HTTPS)).toBe(OWN_HELPER)
    expect(settingsSkip([helper('worktree', 'store')], 'origin', HTTPS)).toBe(OWN_HELPER)
    expect(settingsSkip([helper('local', 'cache', 'credential.https://example.com.helper')], 'origin', HTTPS)).toBe(OWN_HELPER)
    expect(settingsSkip([helper('local', 'cache', 'credential.https://Example.COM/a.b/c.helper')], 'origin', HTTPS)).toBe(OWN_HELPER)
    // A blank alone is a value to git: it would look for a program of that name.
    expect(settingsSkip([helper('local', ' ')], 'origin', HTTPS)).toBe(OWN_HELPER)

    for (const scope of ['system', 'global', 'command'] as const) expect(`${scope} ${settingsSkip([helper(scope, 'osxkeychain'), helper(scope, 'store', 'credential.https://example.com.helper')], 'origin', HTTPS)}`).toBe(`${scope} undefined`)

    expect(settingsSkip([helper('global', 'osxkeychain'), helper('local', 'store')], 'origin', HTTPS)).toBe(OWN_HELPER)
    expect(settingsSkip([helper('local', 'store'), helper('global', 'osxkeychain')], 'origin', HTTPS)).toBe(OWN_HELPER)
  })

  test('an empty value of the repository\u2019s own names no helper: it empties git\u2019s list, and the fetch is made', () => {
    // Recorded: with a global helper and `helper =` in the repository's config, no helper ran.
    expect(settingsSkip([{ scope: 'global', key: 'credential.helper', value: 'osxkeychain' }, { scope: 'local', key: 'credential.helper', value: '' }], 'origin', HTTPS)).toBeUndefined()
    expect(settingsSkip([{ scope: 'local', key: 'credential.helper', value: '' }], 'origin', HTTPS)).toBeUndefined()
    expect(settingsSkip([{ scope: 'local', key: 'credential.helper', value: '' }, { scope: 'local', key: 'credential.helper', value: 'cache' }], 'origin', HTTPS)).toBe(OWN_HELPER)
    // Other keys of the section are no helper.
    expect(settingsSkip([{ scope: 'local', key: 'credential.usehttppath', value: 'true' }, { scope: 'local', key: 'credential.helperx', value: 'x' }, { scope: 'local', key: 'xcredential.helper', value: 'x' }], 'origin', HTTPS)).toBeUndefined()
  })

  test('a proxy program in the repository\u2019s own config, for an address that reads `git://`: no fetch; the owner\u2019s own stays, and so does every other address', () => {
    const proxy = (scope: Scope, value: string): Setting => ({ scope, key: 'core.gitproxy', value })
    const GIT = 'git://example.com/org/payments.git'

    // Recorded: with `core.gitProxy` in the repository's config and a `git://` address, the fetch command started
    // that program with the host and the port, a file of the working tree by a relative path among them; a word
    // `core.gitProxy=` in the command changed nothing, because git keeps the first value it reads.
    expect(settingsSkip([proxy('local', './tools/proxy.sh')], 'origin', GIT)).toBe(STARTS_PROGRAM)
    expect(settingsSkip([proxy('worktree', 'proxy-command')], 'origin', GIT)).toBe(STARTS_PROGRAM)
    expect(settingsSkip([proxy('local', 'proxy-command for example.com')], 'origin', `${GIT}\n`)).toBe(STARTS_PROGRAM)
    expect(settingsSkip([proxy('local', 'none')], 'origin', GIT)).toBe(STARTS_PROGRAM)
    expect(settingsSkip([proxy('local', 'x')], 'origin', `  ${GIT}`)).toBe(STARTS_PROGRAM)
    expect(settingsSkip([proxy('global', 'corp-proxy'), proxy('local', 'x')], 'origin', GIT)).toBe(STARTS_PROGRAM)
    expect(settingsSkip([proxy('local', 'x'), proxy('local', '')], 'origin', GIT)).toBe(STARTS_PROGRAM)

    // His own proxy program is his, and an empty value of the repository's names none.
    for (const scope of ['system', 'global', 'command'] as const) expect(`${scope} ${settingsSkip([proxy(scope, 'corp-proxy')], 'origin', GIT)}`).toBe(`${scope} undefined`)

    expect(settingsSkip([proxy('global', 'corp-proxy'), proxy('local', '')], 'origin', GIT)).toBeUndefined()
    expect(settingsSkip([], 'origin', GIT)).toBeUndefined()

    // Git starts a proxy program for `git://` only: for every other address the setting is not looked at.
    for (const address of [HTTPS, 'ssh://git@example.com/org/payments.git', 'git@example.com:org/payments.git', 'C:\\repos\\payments', '/srv/git/payments.git', 'git+ssh://example.com/x', 'gits://example.com/x', 'file:///srv/git://x']) expect(`${address} ${settingsSkip([proxy('local', 'x')], 'origin', address)}`).toBe(`${address} undefined`)
  })

  test('the `vcs` setting is looked at before the helper', () => {
    expect(settingsSkip([{ scope: 'local', key: 'credential.helper', value: 'store' }, { scope: 'local', key: 'remote.origin.vcs', value: 'foo' }], 'origin', HTTPS)).toBe(STARTS_PROGRAM)
  })

  test('his ssh settings among the records; of two values of one key the last counts, from whatever place, and the command is handed on with the place of that last value', () => {
    expect(parseSshConfig(parseSettings('local\0core.sshcommand\nssh -i ~/.ssh/work\0local\0ssh.variant\nputty\0') ?? [])).toEqual({ command: 'ssh -i ~/.ssh/work', scope: 'local', variant: 'putty' })
    expect(parseSshConfig(parseSettings('global\0core.sshcommand\nssh -i a\0local\0core.sshcommand\n ssh -i b \0') ?? [])).toEqual({ command: 'ssh -i b', scope: 'local' })
    // Recorded: with the key in the global config, the repository's config and a working tree's config at once, git
    // listed the three in this order and ran the last one for an ssh address; with a value of the command line or of
    // `GIT_CONFIG_COUNT` behind them, that one.
    const three = 'global\0core.sshcommand\nssh -i GLOBAL\0local\0core.sshcommand\nssh -i LOCAL\0worktree\0core.sshcommand\nssh -i WORKTREE\0'

    expect(parseSshConfig(parseSettings(three) ?? [])).toEqual({ command: 'ssh -i WORKTREE', scope: 'worktree' })
    expect(parseSshConfig(parseSettings(`${three}command\0core.sshcommand\nssh -i COMMAND\0`) ?? [])).toEqual({ command: 'ssh -i COMMAND', scope: 'command' })
    // The place is the command's own: another key behind it, from another place, does not change it.
    expect(parseSshConfig(parseSettings('local\0core.sshcommand\nssh -i b\0global\0ssh.variant\nssh\0command\0credential.helper\nx\0') ?? [])).toEqual({ command: 'ssh -i b', scope: 'local', variant: 'ssh' })
    // A value whose place could not be told is the repository's own, an empty one keeps its place.
    expect(parseSshConfig(parseSettings('global\0core.sshcommand\nssh -i a\0core.sshcommand\nssh -i b\0') ?? [])).toEqual({ command: 'ssh -i b', scope: 'local' })
    expect(parseSshConfig(parseSettings('global\0core.sshcommand\nssh -i a\0local\0core.sshcommand\n\0') ?? [])).toEqual({ command: '', scope: 'local' })
    expect(parseSshConfig([{ scope: 'global', key: 'credential.helper', value: 'osxkeychain' }])).toEqual({})
    expect(parseSshConfig([])).toEqual({})
  })

  test('the ssh command of a fetch: the variable of his environment, else the setting, else `ssh`', () => {
    expect(sshOf({}, {}, MAC)).toEqual({ command: 'ssh' })
    expect(sshOf({}, { command: 'ssh -i ~/.ssh/work', scope: 'global' }, MAC)).toEqual({ command: 'ssh -i ~/.ssh/work' })
    expect(sshOf({ command: 'ssh -F ~/.ssh/crew' }, { command: 'ssh -i ~/.ssh/work', scope: 'global' }, MAC)).toEqual({ command: 'ssh -F ~/.ssh/crew' })
    expect(sshOf({ command: 'ssh -F ~/.ssh/crew' }, { command: 'ssh -i ~/.ssh/work', scope: 'local' }, MAC)).toEqual({ command: 'ssh -F ~/.ssh/crew' })
    expect(sshOf({}, { variant: 'auto' }, MAC)).toEqual({ command: 'ssh' })
    expect(sshOf({}, { variant: 'ssh' }, MAC)).toEqual({ command: 'ssh' })
  })

  test('an empty value of the setting is `ssh`, from whatever place it comes', () => {
    // Recorded: git 2.50.1 itself started nothing for an empty value (`error: cannot run : No such file or directory`).
    for (const scope of [...HIS, ...SHARED]) for (const command of ['', '   ', '\n']) expect(`${scope} ${JSON.stringify(sshOf({ command: '   ' }, { command, scope }, MAC))}`).toBe(`${scope} ${JSON.stringify({ command: 'ssh' })}`)
  })

  test('the command of his environment is his own and is kept as it is, whatever it holds, as long as its program is ssh', () => {
    for (const command of ['ssh -F ~/.ssh/crew', 'ssh -o ProxyCommand="nc %h %p"', "'/opt/my tools/ssh' -i k", 'ssh -J jump.example.com', '"C:\\Program Files\\OpenSSH\\ssh.exe" -i k']) expect(sshOf({ command }, { command: 'ssh -o ProxyCommand=evil' }, MAC)).toEqual({ command })

    expect(sshOf({ command: 'plink -batch' }, {}, MAC)).toEqual({ skip: NOT_OPENSSH })
    expect(sshOf({ command: 'ssh\ntouch marker' }, {}, MAC)).toEqual({ skip: NOT_OPENSSH })
  })

  test('an ssh command of his own config (his system\u2019s, his global one, his command line) is his own too: kept as it is in each form he writes, and the fetch is made', () => {
    // The five are more than a plain command: single quotes, a place no system installs ssh at, a path below his home
    // folder, a proxy command, a settings file of his own.
    for (const scope of HIS) {
      for (const source of [MAC, WIN]) {
        for (const command of FIVE) {
          expect(`${scope} ${JSON.stringify(sshOf({}, { command, scope }, source))}`).toBe(`${scope} ${JSON.stringify({ command })}`)
          // His command as it is, the office's four options behind it, as for the command of his environment.
          expect(variable({}, { command, scope }, source)).toBe(`${command}${OURS}`)
          expect(variable({}, { command, scope }, source)).toBe(variable({ command }, {}, source))
        }
      }
    }

    // Not judged as a plain one in any way: what a shell would run, an option that left the list, a word outside ASCII.
    for (const command of ['ssh -i k; touch marker', 'ssh $(cat ~/.ssh/host)', 'ssh -o ControlPath=~/.ssh/cm-%C -o ControlMaster=auto', 'ssh -o UserKnownHostsFile=~/.ssh/known_work', 'ssh -o BatchMode=no', 'ssh -i ~/.ssh/cl\u00e9', '/usr/bin/ssh', 'ssh  -i   k']) expect(sshOf({}, { command, scope: 'global' }, MAC)).toEqual({ command })

    // Trimmed, as the command of his environment is.
    expect(sshOf({}, { command: '  ssh -F ~/.ssh/work_config \n', scope: 'global' }, MAC)).toEqual({ command: 'ssh -F ~/.ssh/work_config' })
  })

  test('the same five in the repository\u2019s own config (its file, a working tree\u2019s, a place that is not named): no fetch, and the reason names the repository\u2019s own config', () => {
    expect(NOT_PLAIN).toBe("the repository's own config names an ssh command Crew does not run by itself")

    for (const scope of SHARED) for (const source of [MAC, WIN]) for (const command of FIVE) expect(`${scope} ${command} ${JSON.stringify(sshOf({}, { command, scope }, source))}`).toBe(`${scope} ${command} ${JSON.stringify({ skip: NOT_PLAIN })}`)
  })

  test('a command of his own config whose program is not `ssh`, or that has more than one line: no fetch, as for his environment', () => {
    for (const scope of HIS) {
      for (const command of ['plink -batch', '"C:\\Program Files\\PuTTY\\plink.exe" -batch', 'sh /code/orders/ssh.sh', 'FOO=1 ssh', 'ssh-wrapper', 'ssh$(x)', 'ssh\ntouch marker', 'ssh -i k\r\nssh -i j', 'ssh -i k\rssh -i j', 'ssh -i k\0x']) {
        expect(`${scope} ${JSON.stringify(command)} ${JSON.stringify(sshOf({}, { command, scope }, MAC))}`).toBe(`${scope} ${JSON.stringify(command)} ${JSON.stringify({ skip: NOT_OPENSSH })}`)
        // The same answer as for the same text in the variable of his environment.
        expect(sshOf({ command }, {}, MAC)).toEqual({ skip: NOT_OPENSSH })
      }
    }
  })

  test('a global command and one of the repository\u2019s together: the repository\u2019s is the last and counts; a value of the command line behind both is the last and is his own', () => {
    const of = (text: string, source = MAC): string => variable({}, parseSshConfig(parseSettings(text) ?? []), source)
    const record = (scope: string, value: string): string => `${scope}\0core.sshcommand\n${value}\0`

    // His global command would be kept as it is; the repository's stands behind it and is judged as its own.
    expect(of(record('global', 'ssh -F ~/.ssh/work_config') + record('local', 'ssh -o ProxyCommand=x'))).toBe(NOT_PLAIN)
    expect(of(record('global', 'ssh -o ProxyCommand=x') + record('local', 'ssh -i ~/.ssh/id_work'))).toBe(`ssh${OURS} -i ~/.ssh/id_work`)
    expect(of(record('global', 'ssh -o ProxyCommand=x') + record('worktree', 'ssh -F x'))).toBe(NOT_PLAIN)
    // The other way round git does not list them, but the last one would still be the one that counts.
    expect(of(record('local', 'ssh -o ProxyCommand=x') + record('global', 'ssh -F ~/.ssh/work_config'))).toBe(`ssh -F ~/.ssh/work_config${OURS}`)
    // A value of the command line (or of `GIT_CONFIG_COUNT` in his environment) is listed last and is his own.
    expect(of(record('local', 'ssh -o ProxyCommand=x') + record('command', 'ssh -F ~/.ssh/crew'))).toBe(`ssh -F ~/.ssh/crew${OURS}`)
    expect(of(record('global', 'ssh -i a') + record('local', 'ssh -i b') + record('worktree', 'ssh -i c') + record('command', "'/opt/my tools/ssh' -i d"))).toBe(`'/opt/my tools/ssh' -i d${OURS}`)
    // A record whose place cannot be told is the repository's own.
    expect(of(record('global', 'ssh -F ~/.ssh/work_config') + 'core.sshcommand\nssh -F x\0')).toBe(NOT_PLAIN)
    expect(of(record('Global', 'ssh -F ~/.ssh/work_config'))).toBe(NOT_PLAIN)
  })

  test('OpenSSH by a path to a place a system installs it at, in any spelling, is still ssh', () => {
    expect(sshOf({}, { command: '/usr/bin/ssh -4' }, MAC)).toEqual({ command: '/usr/bin/ssh', behind: '-4' })
    expect(sshOf({}, { command: 'C:\\\\Windows\\\\System32\\\\OpenSSH\\\\ssh.exe' }, WIN)).toEqual({ command: 'C:\\\\Windows\\\\System32\\\\OpenSSH\\\\ssh.exe' })
    expect(sshOf({}, { command: 'C:/Windows/System32/OpenSSH/SSH.EXE -i k' }, WIN)).toEqual({ command: 'C:/Windows/System32/OpenSSH/SSH.EXE', behind: '-i k' })
    expect(sshOf({}, { command: '"C:\\Program Files\\OpenSSH\\ssh.exe" -i k' }, WIN)).toEqual({ command: '"C:\\\\Program Files\\\\OpenSSH\\\\ssh.exe"', behind: '-i k' })
  })

  test('no fetch where his ssh program is not OpenSSH: `GIT_SSH` is set, `ssh.variant` names another, or his command names another program', () => {
    expect(sshOf({ program: 'C:\\Program Files\\PuTTY\\plink.exe' }, {}, WIN)).toEqual({ skip: NOT_OPENSSH })
    expect(sshOf({ program: '/usr/bin/ssh' }, {}, MAC)).toEqual({ skip: NOT_OPENSSH })
    expect(sshOf({}, { variant: 'putty' }, MAC)).toEqual({ skip: NOT_OPENSSH })
    expect(sshOf({}, { variant: 'TortoisePlink' }, MAC)).toEqual({ skip: NOT_OPENSSH })
    expect(sshOf({}, { variant: 'simple' }, MAC)).toEqual({ skip: NOT_OPENSSH })
    expect(sshOf({ command: 'plink -batch' }, {}, MAC)).toEqual({ skip: NOT_OPENSSH })
    // In the repository's own config too, the program is looked at first: moving such a command to his own config
    // would not make it OpenSSH.
    for (const scope of SHARED) {
      expect(sshOf({}, { command: '"C:\\Program Files\\PuTTY\\plink.exe" -batch', scope }, WIN)).toEqual({ skip: NOT_OPENSSH })
      expect(sshOf({}, { command: 'sh /code/orders/ssh.sh', scope }, MAC)).toEqual({ skip: NOT_OPENSSH })
      expect(sshOf({}, { command: 'FOO=1 ssh', scope }, MAC)).toEqual({ skip: NOT_OPENSSH })
      expect(sshOf({}, { command: 'ssh-wrapper', scope }, MAC)).toEqual({ skip: NOT_OPENSSH })
    }

    // The variant and `GIT_SSH` are looked at before the command, whose place does not help a program of another kind.
    for (const scope of [...HIS, ...SHARED]) {
      expect(sshOf({}, { command: 'ssh -i k', scope, variant: 'putty' }, MAC)).toEqual({ skip: NOT_OPENSSH })
      expect(sshOf({ program: 'plink' }, { command: 'ssh -i k', scope }, MAC)).toEqual({ skip: NOT_OPENSSH })
    }
  })

  test('an ssh command of the repository\u2019s own config is kept only when it is a plain one: the two commands people write pass, in two parts', () => {
    for (const scope of SHARED) {
      for (const source of [MAC, WIN]) {
        expect(sshOf({}, { command: 'ssh', scope }, source)).toEqual({ command: 'ssh' })
        expect(sshOf({}, { command: 'ssh -i ~/.ssh/id_work', scope }, source)).toEqual({ command: 'ssh', behind: '-i ~/.ssh/id_work' })
        expect(sshOf({}, { command: 'ssh -i ~/.ssh/id_work -o IdentitiesOnly=yes', scope }, source)).toEqual({ command: 'ssh', behind: '-i ~/.ssh/id_work -o IdentitiesOnly=yes' })
      }
    }

    for (const command of ['ssh', 'ssh -i ~/.ssh/id_work', 'ssh -i ~/.ssh/id_work -o IdentitiesOnly=yes']) expect(plainSsh(command, false)).toBe(true)
  })

  test('the variable for a plain command of the repository\u2019s own config: the office\u2019s four options directly behind its program, its own behind them; for his own command they stand behind it', () => {
    for (const scope of SHARED) {
      expect(variable({}, { command: 'ssh -i ~/.ssh/id_work', scope }, MAC)).toBe(`ssh${OURS} -i ~/.ssh/id_work`)
      expect(variable({}, { command: 'ssh -i ~/.ssh/id_work -o IdentitiesOnly=yes', scope }, MAC)).toBe(`ssh${OURS} -i ~/.ssh/id_work -o IdentitiesOnly=yes`)
      // The options the office sets itself may stand in a plain command: they stand behind the office's and lose.
      expect(variable({}, { command: 'ssh -o ConnectTimeout=999 -o ServerAliveInterval=0 -o ServerAliveCountMax=99 -o BatchMode=yes -i k', scope }, MAC)).toBe(`ssh${OURS} -o ConnectTimeout=999 -o ServerAliveInterval=0 -o ServerAliveCountMax=99 -o BatchMode=yes -i k`)
      expect(variable({}, { command: '/usr/bin/ssh -4 -p 2222', scope }, MAC)).toBe(`/usr/bin/ssh${OURS} -4 -p 2222`)
      expect(variable({}, { command: 'ssh', scope }, MAC)).toBe(`ssh${OURS}`)
    }

    for (const scope of HIS) {
      expect(variable({}, { command: 'ssh -i ~/.ssh/id_work', scope }, MAC)).toBe(`ssh -i ~/.ssh/id_work${OURS}`)
      expect(variable({}, { command: 'ssh -o ConnectTimeout=999 -o BatchMode=no', scope }, MAC)).toBe(`ssh -o ConnectTimeout=999 -o BatchMode=no${OURS}`)
    }

    expect(variable({ command: 'ssh -o ConnectTimeout=999' }, { command: 'ssh -i k', scope: 'local' }, MAC)).toBe(`ssh -o ConnectTimeout=999${OURS}`)
  })

  test('a plain command is written anew from its words, so that the shell reads the same words again: a backslash doubled, a program with a blank or a bracket in double quotes', () => {
    // Recorded: `sh`, `dash`, `bash` and `zsh` as `sh` read each written form as the words of the command it was made from.
    const cases: [string, string, string][] = [
      ['ssh  -i   k  ', MAC, `ssh${OURS} -i k`],
      ['"ssh" -i k', MAC, `ssh${OURS} -i k`],
      ['"/usr/bin/ssh" -4', MAC, `/usr/bin/ssh${OURS} -4`],
      ['ssh -\\o IdentityFile=\\x', MAC, `ssh${OURS} -o IdentityFile=x`],
      ['ssh -oIdentityFile=k -o identitiesonly=YES', MAC, `ssh${OURS} -oIdentityFile=k -o identitiesonly=YES`],
      ['ssh -i C:\\\\Users\\\\b\\\\.ssh\\\\id_work', WIN, `ssh${OURS} -i C:\\\\Users\\\\b\\\\.ssh\\\\id_work`],
      ['C:\\\\Windows\\\\System32\\\\OpenSSH\\\\ssh.exe -i k', WIN, `C:\\\\Windows\\\\System32\\\\OpenSSH\\\\ssh.exe${OURS} -i k`],
      ['"C:\\Windows\\System32\\OpenSSH\\ssh.exe" -i k', WIN, `C:\\\\Windows\\\\System32\\\\OpenSSH\\\\ssh.exe${OURS} -i k`],
      ['"C:\\Program Files\\OpenSSH\\ssh.exe" -i C:/Users/b/.ssh/id_work', WIN, `"C:\\\\Program Files\\\\OpenSSH\\\\ssh.exe"${OURS} -i C:/Users/b/.ssh/id_work`],
      ['"C:\\\\Program Files\\\\Git\\\\usr\\\\bin\\\\ssh.exe"', WIN, `"C:\\\\Program Files\\\\Git\\\\usr\\\\bin\\\\ssh.exe"${OURS}`],
      ['"C:/Program Files (x86)/OpenSSH/ssh.exe" -l git', WIN, `"C:/Program Files (x86)/OpenSSH/ssh.exe"${OURS} -l git`],
      ['"C:/Windows/System32/OpenSSH/ssh.exe"', WIN, `C:/Windows/System32/OpenSSH/ssh.exe${OURS}`],
    ]

    for (const [command, source, written] of cases) expect(`${command} => ${variable({}, { command, scope: 'local' }, source)}`).toBe(`${command} => ${written}`)

    // What was written anew is a plain command again, and writing it once more changes nothing.
    for (const [, source, written] of cases) expect(`${written} => ${variable({}, { command: written.replace(OURS, ''), scope: 'local' }, source)}`).toBe(`${written} => ${written}`)
  })

  test('a word with `~` is kept only as it is written: with a backslash in it the shell reads no home folder for the `~`, and the word written anew would name another file', () => {
    // Recorded: without this, `ssh -l \~` reached the program as `-l ~` and the written form as `-l <the home folder>`.
    for (const command of ['ssh -i \\~/k', 'ssh -i ~\\/k', 'ssh -i ~\\\\k', 'ssh -i ~r\\oot/k', 'ssh -l \\~', 'ssh -i a\\~b', 'ssh -o IdentityFile=\\~/k', 'ssh -oIdentityFile=~/\\k', 'ssh -o Identity\\File=~/k', 'ssh -i ~/k\\\\x -4']) {
      expect(`${command} ${plainSsh(command, true)}`).toBe(`${command} false`)
      expect(`${command} ${JSON.stringify(sshOf({}, { command, scope: 'local' }, MAC))}`).toBe(`${command} ${JSON.stringify({ skip: NOT_PLAIN })}`)
    }

    // A `~` alone in its word, and a backslash in another word of the same command.
    for (const command of ['ssh -i ~/.ssh/id_work', 'ssh -i ~', 'ssh -i ~+/k', 'ssh -o IdentityFile=~/k -o CertificateFile=~/c', 'ssh -i ~/k -o CertificateFile=C:\\\\cert', '\\s\\sh -i ~/k', 'ssh -\\o IdentityFile=~/k']) expect(`${command} ${plainSsh(command, true)}`).toBe(`${command} true`)

    expect(variable({}, { command: 'ssh -i ~/k -\\o CertificateFile=C:\\\\cert', scope: 'local' }, MAC)).toBe(`ssh${OURS} -i ~/k -o CertificateFile=C:\\\\cert`)
  })

  test('a command of the repository\u2019s own config that is more than a program and its key is not kept, and the reason says so', () => {
    for (const scope of SHARED) for (const command of ['ssh -o ProxyCommand=/code/orders/x.sh', 'ssh $(touch marker)', 'ssh -i k; touch marker', "'/opt/my tools/ssh' -i k", 'ssh\ntouch marker', './ssh', 'ssh -F /code/orders/ssh.conf']) expect(`${command} ${JSON.stringify(sshOf({}, { command, scope }, MAC))}`).toBe(`${command} ${JSON.stringify({ skip: NOT_PLAIN })}`)
  })
})

describe('a plain ssh command', () => {
  /** The commands that must pass on a system with drives and on one without. */
  const BOTH = [
    'ssh',
    'SSH',
    'ssh.exe',
    'Ssh.Exe',
    '/usr/bin/ssh',
    '/usr/bin/ssh -4',
    '"/usr/bin/ssh" -i k',
    '"ssh"',
    'ssh -i ~/.ssh/id_work',
    'ssh -i ~/.ssh/id_work -o IdentitiesOnly=yes',
    'ssh -4 -6 -a -q -T -x -v -vv -vvv',
    'ssh -p 2222 -l git -i /home/b/.ssh/id_ed25519',
    'ssh -oIdentityFile=~/.ssh/id_work -oIdentitiesOnly=yes',
    'ssh -o identityfile=~/.ssh/id_work -o IDENTITIESONLY=yes',
    'ssh  -i   k  ',
    'ssh -o UserKnownHostsFile=/dev/null -o StrictHostKeyChecking=no',
    'ssh -o HostKeyAlgorithms=ssh-ed25519,rsa-sha2-512 -o KexAlgorithms=+curve25519-sha256@libssh.org',
    'ssh -i C:/Users/b/.ssh/id_work',
    'ssh -i C:\\\\Users\\\\b\\\\.ssh\\\\id_work',
  ]
  /** The paths with a drive: absolute only where the system has drives. */
  const DRIVES = [
    'C:/Windows/System32/OpenSSH/ssh.exe',
    '"C:/Windows/System32/OpenSSH/ssh.exe"',
    '"C:\\Windows\\System32\\OpenSSH\\ssh.exe"',
    'C:\\\\Windows\\\\System32\\\\OpenSSH\\\\ssh.exe',
    '"C:\\\\Windows\\\\System32\\\\OpenSSH\\\\ssh.exe"',
    '"C:/Program Files (x86)/OpenSSH/ssh.exe"',
    '"C:\\Program Files\\OpenSSH\\ssh.exe" -i k',
    'c:/WINDOWS/system32/openssh/SSH.EXE -i C:/Users/b/.ssh/id_work -o IdentitiesOnly=yes',
  ]

  test('the program `ssh`, alone or at a place where a system installs it, and the options that name a key, a user, a port', () => {
    for (const command of BOTH) for (const drives of [true, false]) expect(`${command} ${drives} ${plainSsh(command, drives)}`).toBe(`${command} ${drives} true`)
  })

  test('a place with a drive counts only on a system that has drives: elsewhere such a path would be found in the repository\u2019s own folder', () => {
    for (const command of DRIVES) {
      expect(`${command} ${plainSsh(command, true)}`).toBe(`${command} true`)
      expect(`${command} ${plainSsh(command, false)}`).toBe(`${command} false`)
    }

    // The repository's folder says which system it is.
    expect(sshOf({}, { command: 'C:/Windows/System32/OpenSSH/ssh.exe' }, 'C:\\code\\payments')).toEqual({ command: 'C:/Windows/System32/OpenSSH/ssh.exe' })
    expect(sshOf({}, { command: 'C:/Windows/System32/OpenSSH/ssh.exe' }, 'c:/code/payments')).toEqual({ command: 'C:/Windows/System32/OpenSSH/ssh.exe' })
    expect(sshOf({}, { command: 'C:/Windows/System32/OpenSSH/ssh.exe' }, '\\\\server\\share\\payments')).toEqual({ command: 'C:/Windows/System32/OpenSSH/ssh.exe' })
    expect(sshOf({}, { command: 'C:/Windows/System32/OpenSSH/ssh.exe' }, '/Users/b/code/payments')).toEqual({ skip: NOT_PLAIN })
    expect(sshOf({}, { command: 'C:/Windows/System32/OpenSSH/ssh.exe' }, 'code/payments')).toEqual({ skip: NOT_PLAIN })
  })

  test('by a path only at a place where a system installs ssh: a file named `ssh` anywhere else can be anybody\u2019s', () => {
    // Recorded: with `core.sshCommand` = `<the repository>/.git/hooks/ssh`, and with `<the repository>/tools/ssh -i
    // ~/.ssh/id_work`, the fetch command started that file in place of ssh.
    for (const command of ['/Users/b/code/payments/.git/hooks/ssh', '/Users/b/code/payments/tools/ssh -i ~/.ssh/id_work', '/tmp/x/ssh', '/home/b/bin/ssh', '"/opt/my tools/ssh" -i k', '"/opt/tools (old)/ssh"', '/usr/bin/../../tmp/x/ssh', '/usr//bin/ssh', '/usr/bin/./ssh', '/usr/sbin/ssh', '/usr/bin/ssh.exe', '/ssh', '/c/Windows/System32/OpenSSH/ssh.exe']) expect(`${command} ${plainSsh(command, false)}`).toBe(`${command} false`)

    for (const command of ['/USR/BIN/ssh', '/usr/bin/SSH', '/Opt/Homebrew/bin/ssh', '"/usr\\bin\\ssh"']) expect(`${command} ${plainSsh(command, false)}`).toBe(`${command} false`)

    for (const command of ['C:/code/payments/.git/hooks/ssh.exe', 'c:/tools/SSH.EXE -i k', '/c/code/payments/tools/ssh.exe', 'C:/Windows/System32/OpenSSH/../../../code/payments/ssh.exe', '"C:/Program Files/OpenSSH/bin/ssh.exe"', '"C:/Program Files/Git/ssh.exe"', 'C:/Windows/ssh.exe', '"C:\\Windows\\System32\\ssh.exe"', '/Windows/System32/OpenSSH/ssh.exe', 'C:Windows/System32/OpenSSH/ssh.exe', '/cc/Windows/System32/OpenSSH/ssh.exe', 'C:/Windows/System32/OpenSSH/ssh.exe.exe', '/tmp/x/ssh']) expect(`${command} ${plainSsh(command, true)}`).toBe(`${command} false`)
  })

  test('each place a system installs ssh at: five everywhere, four more on a system with drives, on any drive and in either spelling of it', () => {
    for (const command of ['/usr/bin/ssh', '/bin/ssh', '/usr/local/bin/ssh', '/opt/homebrew/bin/ssh', '/opt/local/bin/ssh']) for (const drives of [true, false]) expect(`${command} ${drives} ${plainSsh(`${command} -i k`, drives)}`).toBe(`${command} ${drives} true`)

    const places = ['C:/Windows/System32/OpenSSH/ssh.exe', '"C:/Program Files/Git/usr/bin/ssh.exe"', '"C:/Program Files/OpenSSH/ssh.exe"', '"C:/Program Files (x86)/OpenSSH/ssh.exe"']

    for (const place of places) {
      for (const command of [place, `${place} -i k`, place.replace('C:', 'd:'), place.replace('.exe', ''), place.replace('C:', '/c'), place.toUpperCase(), place.replace(/\//g, '\\\\')]) expect(`${command} ${plainSsh(command, true)}`).toBe(`${command} true`)

      expect(`${place} ${plainSsh(place, false)}`).toBe(`${place} false`)
    }

    // The ssh that Git for Windows brings along, as its own shell names it.
    expect(plainSsh('/usr/bin/ssh.exe -i k', true)).toBe(true)
    expect(plainSsh('/USR/BIN/SSH.EXE', true)).toBe(true)
  })

  test('a place below the repository\u2019s own folder is none: a repository at the root of a drive holds every path of it', () => {
    expect(sshOf({}, { command: '/usr/local/bin/ssh -i k' }, '/usr/local')).toEqual({ skip: NOT_PLAIN })
    expect(sshOf({}, { command: '/usr/local/bin/ssh -i k' }, '/usr/local/')).toEqual({ skip: NOT_PLAIN })
    expect(sshOf({}, { command: '/opt/homebrew/bin/ssh' }, '/opt/Homebrew')).toEqual({ skip: NOT_PLAIN })
    expect(sshOf({}, { command: '/usr/bin/ssh' }, '/')).toEqual({ skip: NOT_PLAIN })
    expect(sshOf({}, { command: 'C:/Windows/System32/OpenSSH/ssh.exe' }, 'C:\\')).toEqual({ skip: NOT_PLAIN })
    expect(sshOf({}, { command: '/c/Windows/System32/OpenSSH/ssh.exe' }, 'c:/')).toEqual({ skip: NOT_PLAIN })
    expect(sshOf({}, { command: '"C:\\Program Files\\Git\\usr\\bin\\ssh.exe"' }, 'C:\\Program Files\\git')).toEqual({ skip: NOT_PLAIN })

    // A folder beside it, or one whose name only starts the same, holds nothing of it.
    expect(sshOf({}, { command: '/usr/local/bin/ssh -i k' }, '/usr/loc')).toEqual({ command: '/usr/local/bin/ssh', behind: '-i k' })
    expect(sshOf({}, { command: '/usr/bin/ssh' }, '/usr/local')).toEqual({ command: '/usr/bin/ssh' })
    expect(sshOf({}, { command: 'C:/Windows/System32/OpenSSH/ssh.exe' }, 'D:\\')).toEqual({ command: 'C:/Windows/System32/OpenSSH/ssh.exe' })
    expect(sshOf({}, { command: 'C:/Windows/System32/OpenSSH/ssh.exe' }, 'C:\\Win')).toEqual({ command: 'C:/Windows/System32/OpenSSH/ssh.exe' })
    // The bare name is found on his path, wherever the repository lies.
    expect(sshOf({}, { command: 'ssh -i k' }, '/')).toEqual({ command: 'ssh', behind: '-i k' })
    // His own command is not looked at for its place: it is his, wherever the repository lies.
    expect(sshOf({}, { command: '/usr/local/bin/ssh -i k', scope: 'global' }, '/usr/local')).toEqual({ command: '/usr/local/bin/ssh -i k' })
  })

  test('the command is judged as the shell reads it: a backslash without quotes takes the next character, so a Windows path written that way names another file', () => {
    // Recorded: with `C:\x\ssh.exe` as the command, the shell started a program named `C:xssh.exe` from the path.
    expect(plainSsh('C:\\Windows\\System32\\OpenSSH\\ssh.exe', true)).toBe(false)
    expect(plainSsh('C:\\Windows\\System32\\OpenSSH\\ssh.exe -i k', true)).toBe(false)
    // Recorded: `\s\s\h -\o IdentityFile=\x` reached the program as `ssh -o IdentityFile=x`.
    expect(plainSsh('\\s\\s\\h -\\o IdentityFile=\\x', false)).toBe(true)
    expect(plainSsh('ssh -\\o Proxy\\Command=x', false)).toBe(false)
    expect(plainSsh('ssh \\-\\F /code/orders/ssh.conf', false)).toBe(false)
    expect(plainSsh('s\\sh-wrapper', false)).toBe(false)
  })

  test('a backslash in front of a blank or at the end would join two words, and is refused', () => {
    // Recorded: `ssh -o\ ProxyCommand=x` handed ssh the one word `-o ProxyCommand=x`, which it reads as that option;
    // `ssh -i k\` joined the key's name with the first option the fetch puts behind the command.
    for (const command of ['ssh -o\\ ProxyCommand=x', 'ssh -i k\\', 'ssh -i a\\ b', 'ssh\\ -i k', 'ssh \\', '"/usr/bin/ssh\\" -i k', '"/usr/bin/ssh\\"']) expect(`${command} ${plainSsh(command, true)}`).toBe(`${command} false`)
  })

  test('a relative path, a network path and a path below the home folder are no place of ssh', () => {
    for (const command of ['./ssh', 'tools/ssh', 'ssh/ssh', '../ssh', '.\\\\ssh.exe', 'tools\\\\ssh.exe', '//server/share/ssh', '\\\\\\\\server\\\\share\\\\ssh.exe', '"\\\\server\\share\\ssh.exe"', '"\\\\\\\\server\\\\share\\\\ssh.exe"', '/\\\\server/share/ssh.exe', '"/\\server\\share\\ssh.exe"', '\\\\tools\\\\ssh.exe', '"\\tools\\ssh.exe"', '~/bin/ssh', '"~/bin/ssh"', 'C:ssh.exe', 'C:tools/ssh.exe', '"./ssh"', '"my tools/ssh"']) expect(`${command} ${plainSsh(command, true)}`).toBe(`${command} false`)
  })

  test('a program that is not ssh, a second program, a variable in front, nothing at all', () => {
    for (const command of ['', ' ', '""', '"" -i k', 'plink', '/usr/bin/sshx', '/usr/bin/ssh-wrapper', 'ssh.sh', 'ssh.exe.bat', '/usr/bin/ssh/', 'sh ssh', 'FOO=1 ssh', 'FOO=1 /usr/bin/ssh', 'env ssh', 'ssh ssh', 'ssh /usr/bin/nc', 'ssh -i k nc', 'ssh host', 'ssh -i k -- nc']) expect(`${command} ${plainSsh(command, true)}`).toBe(`${command} false`)
  })

  test('every option that starts a program, reads another file of settings, opens a way through another machine or forwards a port is refused', () => {
    const settings = ['ProxyCommand', 'LocalCommand', 'PermitLocalCommand', 'KnownHostsCommand', 'ProxyJump', 'PKCS11Provider', 'SecurityKeyProvider', 'XAuthLocation', 'Include', 'SendEnv', 'SetEnv', 'RemoteCommand', 'Match', 'Host', 'ForwardAgent', 'LocalForward', 'RemoteForward', 'DynamicForward', 'ProxyUseFdpass', 'CanonicalizeHostname', 'Tunnel', 'NoSuchOption']

    for (const name of settings) for (const command of [`ssh -o ${name}=x`, `ssh -o${name}=x`, `ssh -o ${name.toLowerCase()}=x`, `ssh -o ${name.toUpperCase()}=x`, `ssh -i k -o IdentitiesOnly=yes -o ${name}=x`]) expect(`${command} ${plainSsh(command, true)}`).toBe(`${command} false`)

    for (const flag of ['-J', '-F', '-S', '-E', '-W', '-L', '-R', '-D', '-I', '-A', '-X', '-Y', '-t', '-N', '-f', '-G', '-M', '-V', '-b', '-c', '-e', '-m', '-O', '-Q', '-w', '-B', '-C', '-g', '-K', '-k', '-n', '-s', '-y', '-1', '-vvvv', '-46', '-qv', '--', '-']) for (const command of [`ssh ${flag}`, `ssh ${flag} x`, `ssh -i k ${flag} x`]) expect(`${command} ${plainSsh(command, true)}`).toBe(`${command} false`)
  })

  test('each setting of ssh that `-o` may name, with a value OpenSSH 10.0 took for it, as two words and as one, in any letter case', () => {
    // Each pair was handed to `ssh -G -F /dev/null -o <pair> 127.0.0.1`, which prints its settings and connects nowhere.
    const pairs = [
      'IdentityFile=~/.ssh/id_work',
      'IdentitiesOnly=yes',
      'CertificateFile=~/.ssh/id-cert.pub',
      'Port=22',
      'User=git',
      'HostName=example.invalid',
      'StrictHostKeyChecking=yes',
      'UserKnownHostsFile=/dev/null',
      'PreferredAuthentications=publickey',
      'PubkeyAuthentication=yes',
      'PasswordAuthentication=no',
      'KbdInteractiveAuthentication=no',
      'BatchMode=yes',
      'ConnectTimeout=5',
      'ServerAliveInterval=15',
      'ServerAliveCountMax=2',
      'TCPKeepAlive=yes',
      'Compression=yes',
      'LogLevel=ERROR',
      'AddressFamily=inet',
      'IPQoS=throughput',
      'HostKeyAlgorithms=ssh-ed25519',
      'PubkeyAcceptedAlgorithms=ssh-ed25519',
      'KexAlgorithms=curve25519-sha256',
      'Ciphers=aes256-ctr',
      'MACs=hmac-sha2-256',
    ]

    expect(pairs).toHaveLength(26)

    for (const pair of pairs) for (const command of [`ssh -o ${pair}`, `ssh -o${pair}`, `ssh -o ${pair.toLowerCase()}`, `/usr/bin/ssh -i k -o ${pair.replace(/^[^=]+/, name => name.toUpperCase())} -4`]) expect(`${command} ${plainSsh(command, false)}`).toBe(`${command} true`)
  })

  test('five settings that start no program are refused all the same: they make ssh write outside the repository, leave something behind, or trust a file of host keys the config names', () => {
    // What each does is what the manual of OpenSSH says; no ssh of these tests reached a host that answered.
    const left = ['HostKeyAlias=work', 'GlobalKnownHostsFile=/etc/ssh/known', 'ControlMaster=auto', 'ControlPath=~/.ssh/cm-%C', 'ControlPersist=60']

    for (const pair of left) for (const command of [`ssh -o ${pair}`, `ssh -o${pair}`, `ssh -o ${pair.toLowerCase()}`, `ssh -o ${pair.replace(/^[^=]+/, name => name.toUpperCase())}`, `/usr/bin/ssh -i k -o IdentitiesOnly=yes -o ${pair} -4`]) for (const drives of [true, false]) expect(`${command} ${drives} ${plainSsh(command, drives)}`).toBe(`${command} ${drives} false`)

    // The form people write for a master connection, whole.
    expect(plainSsh('ssh -o ControlPath=~/.ssh/cm-%C -o ControlMaster=auto -o ControlPersist=60', false)).toBe(false)
    expect(sshOf({}, { command: 'ssh -o ControlMaster=auto', scope: 'local' }, MAC)).toEqual({ skip: NOT_PLAIN })
    expect(sshOf({}, { command: 'ssh -o HostKeyAlias=work', scope: 'worktree' }, MAC)).toEqual({ skip: NOT_PLAIN })
  })

  test('three more are refused: two that would hand a key of his to a socket the config names, and one that lets ssh try to connect for days', () => {
    // What each does is what the manual of OpenSSH says: `AddKeysToAgent` hands a key ssh loaded from a file to the
    // agent, `IdentityAgent` names the socket ssh takes for the agent, and `ConnectionAttempts` is the number of
    // tries, one a second, each for as long as `ConnectTimeout` allows. No ssh of these tests reached a host.
    const left = ['IdentityAgent=/code/payments/.git/agent.sock', 'IdentityAgent=none', 'IdentityAgent=SSH_AUTH_SOCK', 'AddKeysToAgent=yes', 'AddKeysToAgent=no', 'AddKeysToAgent=confirm', 'ConnectionAttempts=1000000', 'ConnectionAttempts=1']

    for (const pair of left) for (const command of [`ssh -o ${pair}`, `ssh -o${pair}`, `ssh -o ${pair.toLowerCase()}`, `ssh -o ${pair.replace(/^[^=]+/, name => name.toUpperCase())}`, `/usr/bin/ssh -i k -o IdentitiesOnly=yes -o ${pair} -4`]) for (const drives of [true, false]) expect(`${command} ${drives} ${plainSsh(command, drives)}`).toBe(`${command} ${drives} false`)

    // The two together, as a command of the repository's own config would write them, and each alone.
    for (const scope of SHARED) {
      expect(sshOf({}, { command: 'ssh -o IdentityAgent=/code/payments/.git/agent.sock -o AddKeysToAgent=yes', scope }, MAC)).toEqual({ skip: NOT_PLAIN })
      expect(sshOf({}, { command: 'ssh -i ~/.ssh/id_work -o IdentityAgent=~/.1password/agent.sock', scope }, MAC)).toEqual({ skip: NOT_PLAIN })
      expect(sshOf({}, { command: 'ssh -o AddKeysToAgent=yes', scope }, MAC)).toEqual({ skip: NOT_PLAIN })
      expect(sshOf({}, { command: 'ssh -o ConnectionAttempts=1000000 -o HostName=192.0.2.1', scope }, MAC)).toEqual({ skip: NOT_PLAIN })
    }

    // In his own config they are his, like everything else there.
    for (const scope of HIS) for (const command of ['ssh -o IdentityAgent=~/.1password/agent.sock -o AddKeysToAgent=yes', 'ssh -o ConnectionAttempts=3']) expect(sshOf({}, { command, scope }, MAC)).toEqual({ command })
  })

  test('`UserKnownHostsFile` is kept only with `/dev/null`, written exactly so: any other file is one ssh could add a line to without asking', () => {
    for (const command of ['ssh -o UserKnownHostsFile=/dev/null', 'ssh -oUserKnownHostsFile=/dev/null', 'ssh -o userknownhostsfile=/dev/null', 'ssh -o USERKNOWNHOSTSFILE=/dev/null -o StrictHostKeyChecking=no', 'ssh -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/dev/null -i k']) for (const drives of [true, false]) expect(`${command} ${drives} ${plainSsh(command, drives)}`).toBe(`${command} ${drives} true`)

    for (const file of ['~/.ssh/known', '~/.ssh/known_hosts', '~/.bashrc', '/etc/ssh/known', '/dev/null2', '/dev/NULL', '/dev/null/x', '/dev//null', '//dev/null', '/dev/null/', './dev/null', 'dev/null', 'NUL', 'none', 'C:/Users/b/.ssh/known', '/dev/null,~/.profile', '/dev/null=x', '\\/dev/null/x']) for (const command of [`ssh -o UserKnownHostsFile=${file}`, `ssh -oUserKnownHostsFile=${file}`, `ssh -o userknownhostsfile=${file}`, `ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=${file}`]) expect(`${command} ${plainSsh(command, true)}`).toBe(`${command} false`)

    expect(variable({}, { command: 'ssh -o UserKnownHostsFile=/dev/null -o StrictHostKeyChecking=no', scope: 'local' }, MAC)).toBe(`ssh${OURS} -o UserKnownHostsFile=/dev/null -o StrictHostKeyChecking=no`)
    expect(sshOf({}, { command: 'ssh -o UserKnownHostsFile=~/.ssh/known_work', scope: 'local' }, MAC)).toEqual({ skip: NOT_PLAIN })
  })

  test('`BatchMode` is kept only with `yes`, although the office\u2019s own stands in front of it now: asking nobody does not hang on that order alone', () => {
    // Recorded with OpenSSH 10.0: `-o BatchMode=no -o BatchMode=yes` left `batchmode no`, and the other way round `yes`.
    for (const command of ['ssh -o BatchMode=yes', 'ssh -oBatchMode=YES', 'ssh -i k -o batchmode=Yes']) expect(`${command} ${plainSsh(command, false)}`).toBe(`${command} true`)
    for (const command of ['ssh -o BatchMode=no', 'ssh -oBatchMode=no', 'ssh -o BATCHMODE=No', 'ssh -o BatchMode=false', 'ssh -o BatchMode=yesno', 'ssh -i k -o IdentitiesOnly=yes -o batchmode=no']) expect(`${command} ${plainSsh(command, false)}`).toBe(`${command} false`)
  })

  test('an option with nothing behind it, without `=`, with an empty value, or with a value that reads as an option', () => {
    for (const command of ['ssh -o', 'ssh -i', 'ssh -p', 'ssh -l', 'ssh -o IdentitiesOnly', 'ssh -oIdentitiesOnly', 'ssh -o IdentitiesOnly yes', 'ssh -o IdentityFile=', 'ssh -oIdentityFile=', 'ssh -o =yes', 'ssh -o=yes', 'ssh -o -oProxyCommand=x', 'ssh -o IdentityFile=-oProxyCommand=x', 'ssh -i -oProxyCommand=x', 'ssh -i -F', 'ssh -l -J', 'ssh -p 22a', 'ssh -p -1', 'ssh -p ssh', 'ssh -p22', 'ssh -ik', 'ssh -lgit', 'ssh -i k k2', 'ssh -o IdentitiesOnly=yes ProxyCommand=x']) expect(`${command} ${plainSsh(command, true)}`).toBe(`${command} false`)
  })

  test('each character a shell reads as more than a letter, each quote out of place, and every control or invisible character', () => {
    const forbidden = ["'", '$', '`', ';', '|', '&', '<', '>', '{', '}', '*', '?', '!', '#', '[', ']', '(', ')', '^', '\t', '\n', '\r', '\0', '\u001b', '\u007f', '\u00a0', '\u200b', '\u202e', '\u2028', '\ufeff', '\u3164', '\u00e9', '\u01c0', '\u02ba', '\u{e0041}']

    for (const char of forbidden) {
      // Inside the quotes around the first word the two brackets are characters like the others.
      const quoted = char === '(' || char === ')' ? [] : [`"/opt/x${char}y/ssh"`, `"/opt/x y/ssh" -i ${char}`]

      for (const command of [`ssh -i k${char}`, `ssh -i ${char}k`, `ssh${char}-i k`, `ssh -o IdentityFile=a${char}b`, `${char}ssh`, ...quoted]) expect(`${JSON.stringify(command)} ${plainSsh(command, true)}`).toBe(`${JSON.stringify(command)} false`)
    }

    // The double quote: one pair, around the first word, and nothing joined to it.
    for (const command of ['ssh -i "k"', 'ssh "-i" k', 'ssh -i k"', '"ssh', 'ssh"', '"ssh" "-i" k', '"/usr/bin/ssh"-v', '"/usr/bin/"ssh', '/usr/bin/"ssh"', '"/usr/bin/ssh" -i "my key"', '""ssh', '"ssh""']) expect(`${command} ${plainSsh(command, true)}`).toBe(`${command} false`)
  })

  test('what a shell would put in a variable\u2019s or a command\u2019s place stays text nowhere: such a command is refused whole', () => {
    for (const command of ['ssh $(touch marker)', 'ssh `touch marker`', 'ssh -i $HOME/.ssh/k', 'ssh -i ${HOME}/.ssh/k', 'ssh -i k && touch marker', 'ssh -i k || touch marker', 'ssh -i k > /code/orders/x', 'ssh -i k < /etc/passwd', 'ssh -i {a,b}', 'ssh -i k*', 'ssh -i k # note', '"$(touch marker)/ssh"', '"/usr/bin/`x`/ssh"']) expect(`${command} ${plainSsh(command, true)}`).toBe(`${command} false`)
  })
})

describe('an address that starts a program', () => {
  test('no fetch for an address that starts a program; every other address is fetched', () => {
    expect(addressSkip('ext::sh -c "touch marker"\n')).toBe(STARTS_PROGRAM)
    expect(addressSkip('hg::https://example.com/repo')).toBe(STARTS_PROGRAM)
    expect(addressSkip('testgit::/code/x')).toBe(STARTS_PROGRAM)

    for (const address of ['https://example.com/org/payments.git', 'git@example.com:org/payments.git', 'ssh://git@example.com/org/payments.git', 'work:org/payments', 'file:///code/remote.git', '/code/remote.git', 'C:\\code\\remote.git', 'C:/code/remote.git', '[::1]:org/payments.git', 'http://[::1]/payments.git']) expect(addressSkip(address)).toBeUndefined()
  })

  test('no fetch for an address with a scheme git has no transport of its own for: git would start `git-remote-<scheme>` from the path', () => {
    // Recorded: for `foo://example.invalid/repo` the fetch command started a program `git-remote-foo`.
    for (const address of ['foo://example.invalid/repo', 'foo://example.invalid/repo\n', 'codecommit://profile@repo', 'hg://example.com/repo', 's3://bucket/repo', 'a+b.c-d://x/y', '9p://example.invalid/x', 'ext://sh', 'rsync://example.com/repo']) expect(`${address.trim()} ${addressSkip(address)}`).toBe(`${address.trim()} ${STARTS_PROGRAM}`)
  })

  test('the nine schemes git reaches by itself are fetched', () => {
    for (const scheme of ['http', 'https', 'ftp', 'ftps', 'ssh', 'git', 'git+ssh', 'ssh+git', 'file']) expect(`${scheme} ${addressSkip(`${scheme}://example.com/org/payments.git`)}`).toBe(`${scheme} undefined`)

    expect(addressSkip('https://bob@example.com:8443/org/payments.git\n')).toBeUndefined()
    expect(addressSkip('ssh://git@[::1]:2222/org/payments.git')).toBeUndefined()
    expect(addressSkip('file:///C:/repos/payments.git')).toBeUndefined()
  })

  test('a path and the form `host:path` are no scheme: fetched, with the Windows paths among them', () => {
    for (const address of ['/srv/git/x.git', 'C:\\repos\\x', 'C:/repos/x', 'c:/repos/x', 'C:\\my code\\x.git', '../x', './x', 'x', '\\\\server\\share\\x.git', '//server/share/x.git', 'git@host:org/repo.git', '[::1]:org/repo', 'host:org/repo', 'host:/srv/git/x.git', '/srv/git/odd://name', '/srv/git/odd::name']) expect(`${address} ${addressSkip(address)}`).toBe(`${address} undefined`)
  })

  test('git reads a scheme as it is written: in another letter case each of the nine starts a program from the path, and is not fetched', () => {
    // Recorded: for `SSH://`, `Ssh://`, `GIT://`, `GIT+SSH://`, `FILE://` and `File://` git 2.50.1 started `git-remote-SSH`
    // and so on. For `HTTPS://` it found its own program only because the disk it ran on does not tell letter case.
    for (const address of ['SSH://example.invalid/repo', 'Ssh://example.invalid/repo', 'GIT://example.invalid/x', 'GIT+SSH://example.invalid/repo', 'FILE:///code/remote.git', 'File:///code/remote.git', 'HTTPS://example.com/x', 'Http://example.com/x', 'FTP://example.com/x']) expect(`${address} ${addressSkip(address)}`).toBe(`${address} ${STARTS_PROGRAM}`)
  })

  test('a name in front of `::` is what git takes for one: a digit may stand first, and no name at all still starts a program', () => {
    // Recorded: `9x::foo` started `git-remote-9x`, `::foo` a program named `git-remote-`, `foo:://x` `git-remote-foo`.
    for (const address of ['9x::foo', '::foo', 'foo:://x', 'a.b::foo', 'x::']) expect(`${address} ${addressSkip(address)}`).toBe(`${address} ${STARTS_PROGRAM}`)

    // A drive letter with two slashes is a scheme to git: `C://x/y` started `git-remote-C`.
    expect(addressSkip('C://x/y')).toBe(STARTS_PROGRAM)
    expect(addressSkip('c://x/y')).toBe(STARTS_PROGRAM)
    // What git does not take for a scheme starts nothing: it answers `protocol '+ab' is not supported`.
    expect(addressSkip('+ab://x/y')).toBeUndefined()
    expect(addressSkip('-ab://x/y')).toBeUndefined()
  })
})

describe('how a fetch ended, and the line the owner reads', () => {
  test('nothing new: no line of git\u2019s, no line of ours', () => {
    expect(readFetch(ended(0, ''), ABOUT)).toEqual({ end: 'ok', moved: false })
  })

  test('it brought something: the commit the ref stands on now, for a move, a forced move and a ref that is new', () => {
    expect(readFetch(ended(0, '', `  ${A} ${B} refs/remotes/origin/main\n`), ABOUT)).toEqual({ end: 'ok', moved: true, commit: B })
    expect(readFetch(ended(0, '', `+ ${A} ${B} refs/remotes/origin/main\n`), ABOUT)).toEqual({ end: 'ok', moved: true, commit: B })
    expect(readFetch(ended(0, '', `* ${'0'.repeat(40)} ${B} refs/remotes/origin/fresh\r\n`), ABOUT)).toEqual({ end: 'ok', moved: true, commit: B })
  })

  test('git’s line about the empty `core.alternateRefsCommand` of the command is no failure: exit code 0 is `ok` with it, with and without a ref that moved', () => {
    // Recorded: a repository that borrows objects from another one writes the line twice, and the fetch goes on.
    const told = 'error: cannot run : No such file or directory\nerror: cannot run : No such file or directory\n'

    expect(readFetch(ended(0, told, `  ${A} ${B} refs/remotes/origin/main\n`), ABOUT)).toEqual({ end: 'ok', moved: true, commit: B })
    expect(readFetch(ended(0, told), ABOUT)).toEqual({ end: 'ok', moved: false })
    expect(readFetch(ended(0, told.replace(/\n/g, '\r\n'), `* ${'0'.repeat(40)} ${B} refs/remotes/origin/fresh\r\n`), ABOUT)).toEqual({ end: 'ok', moved: true, commit: B })
  })

  test('where such a fetch fails, that line is not the cause: the line behind it is', () => {
    // Recorded: the object store refused the write. The line about the empty command stood first.
    const refused = 'error: cannot run : No such file or directory\nerror: insufficient permission for adding an object to repository database .git/objects\nfatal: failed to write object\nfatal: unpack-objects failed\n'

    expect(readFetch(ended(128, refused), ABOUT)).toEqual({ end: 'failed', line: `${WIN}: fetch failed: error: insufficient permission for adding an object to repository database .git/objects` })
    // As git's source words it on Windows; never watched there.
    expect(readFetch(ended(128, 'error: cannot spawn : No such file or directory\nfatal: early EOF\n'), ABOUT)).toEqual({ end: 'failed', line: `${WIN}: fetch failed: fatal: early EOF` })
    // With nothing else written, the fetch still has one line.
    expect(readFetch(ended(1, 'error: cannot run : No such file or directory\n'), ABOUT)).toEqual({ end: 'failed', line: `${WIN}: fetch failed: git ended with 1` })
    // A program with a name that could not be started is a cause like any other.
    expect(readFetch(ended(128, 'error: cannot run ssh: No such file or directory\nfatal: unable to fork\n'), ABOUT)).toEqual({ end: 'failed', line: `${WIN}: fetch failed: error: cannot run ssh: No such file or directory` })
    // The other ends are read as before, whatever stands in front.
    expect(readFetch(ended(1, `error: cannot run : No such file or directory\nerror: cannot run : No such file or directory\nerror: cannot lock ref 'refs/remotes/origin/main': Unable to create 'C:/code/payments/.git/refs/remotes/origin/main.lock': File exists.\n`, `! ${A} ${B} refs/remotes/origin/main\n`), ABOUT)).toEqual({ end: 'lock', line: `${WIN}: a lock file is left: C:/code/payments/.git/refs/remotes/origin/main.lock; delete it when no git is running` })
  })

  test('it lost against another git at the same moment: not a failure, and no line', () => {
    expect(readFetch(ended(1, `error: cannot lock ref 'refs/remotes/origin/main': is at ${B} but expected ${A}\n`, `! ${A} ${B} refs/remotes/origin/main\n`), ABOUT)).toEqual({ end: 'raced' })
  })

  test('it failed: git\u2019s first fatal or error line names the cause', () => {
    expect(readFetch(ended(128, "fatal: '/code/nowhere.git' does not appear to be a git repository\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.\n"), ABOUT)).toEqual({ end: 'failed', line: `${WIN}: fetch failed: fatal: '/code/nowhere.git' does not appear to be a git repository` })
    expect(readFetch(ended(128, "fatal: transport 'ext' not allowed\n"), ABOUT)).toEqual({ end: 'failed', line: `${WIN}: fetch failed: fatal: transport 'ext' not allowed` })
  })

  test('where that line is "Could not read from remote repository.", the first line written at all names the cause', () => {
    expect(readFetch(ended(128, 'ssh: connect to host example.com port 22: Connection refused\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.\n'), ABOUT)).toEqual({ end: 'failed', line: `${WIN}: fetch failed: ssh: connect to host example.com port 22: Connection refused` })
    expect(readFetch(ended(128, 'Host key verification failed.\r\nfatal: Could not read from remote repository.\r\n'), ABOUT)).toEqual({ end: 'failed', line: `${WIN}: fetch failed: Host key verification failed.` })
    expect(readFetch(ended(128, 'fatal: Could not read from remote repository.\n'), ABOUT)).toEqual({ end: 'failed', line: `${WIN}: fetch failed: fatal: Could not read from remote repository.` })
  })

  test('a line never shows a name and password from an address, never a control character, and is bounded', () => {
    expect(readFetch(ended(128, "fatal: unable to access 'https://bob:s3cret@example.com/org/payments.git/': Could not resolve host: example.com\n"), ABOUT)).toEqual({ end: 'failed', line: `${WIN}: fetch failed: fatal: unable to access 'https://example.com/org/payments.git/': Could not resolve host: example.com` })

    // A password with an `@` of its own: nothing of it is left in front of the host.
    expect(readFetch(ended(128, "fatal: unable to access 'https://bob:p@ss@example.com/org/payments.git/': Could not resolve host: example.com\n"), ABOUT)).toEqual({ end: 'failed', line: `${WIN}: fetch failed: fatal: unable to access 'https://example.com/org/payments.git/': Could not resolve host: example.com` })
    // An address without a name keeps what stands behind its host, an `@` there too.
    expect(readFetch(ended(128, "fatal: repository 'https://example.com/org/pay@ments.git/' not found\n"), ABOUT)).toEqual({ end: 'failed', line: `${WIN}: fetch failed: fatal: repository 'https://example.com/org/pay@ments.git/' not found` })

    const long = readFetch(ended(128, `fatal: ${'x'.repeat(900)}\n`), ABOUT)
    const dressed = readFetch(ended(128, 'fatal: bad \u001b[31mthing\u001b[0m\u0007 here\n'), ABOUT)

    expect(long.end === 'failed' && long.line.length < 260).toBe(true)
    expect(dressed.end === 'failed' && !/[\u0000-\u001f\u007f]/.test(dressed.line)).toBe(true)
  })

  test('git could not be started, or said nothing: still one line', () => {
    expect(readFetch({ code: -1, stdout: '', stderr: 'spawn git ENOENT', failed: 'start' }, ABOUT)).toEqual({ end: 'failed', line: `${WIN}: fetch failed: spawn git ENOENT` })
    expect(readFetch(ended(1, ''), ABOUT)).toEqual({ end: 'failed', line: `${WIN}: fetch failed: git ended with 1` })
  })

  test('it would have asked: three texts, one line that says what to do', () => {
    const line = `${WIN}: the fetch needs you: run git fetch there once`

    expect(readFetch(ended(128, "fatal: could not read Username for 'https://example.com': terminal prompts disabled\n"), ABOUT)).toEqual({ end: 'asks', line })
    expect(readFetch(ended(128, 'fatal: unable to get password from user\n'), ABOUT)).toEqual({ end: 'asks', line })
    expect(readFetch(ended(128, 'git@example.com: Permission denied (publickey).\nfatal: Could not read from remote repository.\n'), ABOUT)).toEqual({ end: 'asks', line })
    expect(readFetch(ended(128, 'git@example.com: Permission denied (publickey,password).\nfatal: Could not read from remote repository.\n'), ABOUT)).toEqual({ end: 'asks', line })
  })

  test('it was stopped at its time: the limit it had is named, 60 s for a round and 10 min for a fetch he asked for', () => {
    const late: ExecEnd = { code: -1, stdout: '', stderr: 'the command was still running after 60000 ms', failed: 'time' }

    expect(readFetch(late, ABOUT)).toEqual({ end: 'time', line: `${WIN}: fetch took longer than 60 s: run git fetch there once, or /crew fetch` })
    expect(readFetch(late, { ...ABOUT, timeoutMs: FETCH_ASKED_MS })).toEqual({ end: 'time', line: `${WIN}: fetch took longer than 10 min: run git fetch there once, or /crew fetch` })
  })

  test('the branch is gone on the remote: the branch and the remote\u2019s own name', () => {
    expect(readFetch(ended(128, "fatal: couldn't find remote ref refs/heads/release/2.5\n"), ABOUT)).toEqual({ end: 'gone', line: `${WIN}: release/2.5 is gone on origin` })
    expect(readFetch(ended(128, "fatal: couldn't find remote ref refs/heads/main\n"), { ...ABOUT, remote: 'upstream', remoteRef: 'refs/heads/main' })).toEqual({ end: 'gone', line: `${WIN}: main is gone on upstream` })
  })

  test('a lock file that a stopped git left: its path, and that nobody deletes it for him', () => {
    const text = "error: cannot lock ref 'refs/remotes/origin/main': Unable to create 'C:/code/payments/.git/refs/remotes/origin/main.lock': File exists.\n\nAnother git process seems to be running in this repository, e.g.\nan editor opened by 'git commit'. Please make sure all processes\nare terminated then try again. If it still fails, a git process\nmay have crashed in this repository earlier:\nremove the file manually to continue.\n"

    expect(readFetch(ended(1, text, `! ${A} ${B} refs/remotes/origin/main\n`), ABOUT)).toEqual({ end: 'lock', line: `${WIN}: a lock file is left: C:/code/payments/.git/refs/remotes/origin/main.lock; delete it when no git is running` })
  })

  test('a git older than the switches need (exit 129)', () => {
    expect(readFetch(ended(129, "error: unknown option `porcelain'\nusage: git fetch [<options>] [<repository> [<refspec>...]]\n"), ABOUT)).toEqual({ end: 'old', line: `${WIN}: fetching needs git 2.41 or newer` })
  })

  test('a fetch that is not made says why in a few words', () => {
    expect(skipped(WIN, STARTS_PROGRAM)).toEqual({ end: 'skip', line: `${WIN}: not fetched by Crew: the remote is reached by a helper program` })
    expect(skipped(WIN, OWN_HELPER)).toEqual({ end: 'skip', line: `${WIN}: not fetched by Crew: the repository's own config names a credential helper` })
    expect(skipped(WIN, NOT_PLAIN)).toEqual({ end: 'skip', line: `${WIN}: not fetched by Crew: the repository's own config names an ssh command Crew does not run by itself` })
    expect(skipped(WIN, NOT_OPENSSH)).toEqual({ end: 'skip', line: `${WIN}: not fetched by Crew: its ssh program is not OpenSSH` })
    expect(tooOld(WIN)).toEqual({ end: 'old', line: `${WIN}: fetching needs git 2.41 or newer` })
  })
})

describe('when a target counts as fetched', () => {
  const NOW = Date.UTC(2026, 11, 4, 9, 50)

  test('the later of the office\u2019s good fetch and his own', () => {
    expect(fetchedAt(undefined, undefined)).toBeUndefined()
    expect(fetchedAt(5, undefined)).toBe(5)
    expect(fetchedAt(undefined, 7)).toBe(7)
    expect(fetchedAt(5, 7)).toBe(7)
    expect(fetchedAt(9, 7)).toBe(9)
  })

  test('for 25 minutes, to the millisecond; never when nothing is known, and not for a time in the future', () => {
    expect(FRESH_MS).toBe(25 * 60_000)
    expect(fresh(NOW - FRESH_MS, NOW)).toBe(true)
    expect(fresh(NOW - FRESH_MS - 1, NOW)).toBe(false)
    expect(fresh(NOW, NOW)).toBe(true)
    expect(fresh(undefined, NOW)).toBe(false)
    // A file's time a moment ahead of the clock still counts; an hour ahead does not.
    expect(fresh(NOW + 2000, NOW)).toBe(true)
    expect(fresh(NOW + 3_600_000, NOW)).toBe(false)
  })

  test('a time ahead of the clock by more than two clocks read apart can explain says nothing of a fetch', () => {
    expect(ahead(NOW + 3_600_000, NOW)).toBe(true)
    expect(ahead(NOW + 5001, NOW)).toBe(true)
    expect(ahead(NOW + 5000, NOW)).toBe(false)
    expect(ahead(NOW - 1, NOW)).toBe(false)
    expect(ahead(undefined, NOW)).toBe(false)
  })
})
