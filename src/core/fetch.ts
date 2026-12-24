// The office's own fetch, as words: what a base follows, the one command that fetches one branch, the variables it
// runs with, when no fetch is made, and how a fetch ended. Pure: git's answers in, the command and the lines for the
// owner out. Running them is src/io/fetch.ts.
//
// The command and its variables are not a matter of taste: each word was put there after a real git (2.50.1 on
// macOS) did something else without it. `--no-tags` (his `tagOpt` would bring every tag), `--no-write-fetch-head`
// (his own `git pull` reads that file), `--no-auto-maintenance` (a second process at every fetch),
// `--no-recurse-submodules` (another repository, another remote), `--refmap=` (a second fetch rule would move a second
// ref), `--porcelain` (one line for a ref that moved, none when nothing did), `--upload-pack=git-upload-pack`,
// `protocol.ext.allow=never` and `core.fsmonitor=false` (each can start a program that the repository's shared
// config names), `core.alternateRefsCommand=` (a repository that borrows objects from another
// one, by its file `objects/info/alternates`, asks that one for its refs with the command this setting names, and
// a fetch that brings something ran that command; with the empty value git starts nothing, writes `error: cannot
// run : No such file or directory` once or twice and goes on, and writes nothing where no objects are borrowed),
// `core.hooksPath=/dev/null` (a fetch that moves the ref ran the repository's hook `reference-transaction`, twice,
// from its `hooks` folder or from the folder its config names; with this word git finds no hook at all, so the
// owner's own hooks do not run for the office's fetch either),
// `http.saveCookies=false` (with `http.saveCookies` and `http.cookieFile` in the repository's config, a fetch from
// a server that set a cookie wrote its cookies over the file that setting names, any file the owner can write; with
// this word the file stayed as it was, and cookies are still read from it),
// `credential.interactive=false` and `core.askPass=` (git asks nobody), the two `http.lowSpeed` settings (a line
// that stalls ends by itself). Do not drop or reorder a word without a real git. No word of the command is about
// the proxy program of a `git://` address: of several values of `core.gitProxy` git keeps the first one it reads
// that fits the host, and it reads the command's last, so a word here switches nothing off, and `settingsSkip`
// handles that program by making no fetch.
//
// The command starts a program for the remote's address too, and no `-c` word switches that off: git knows the
// schemes `ssh`, `git`, `git+ssh`, `ssh+git` and `file` itself and has programs of its own for `http`, `https`,
// `ftp` and `ftps`; for any other `<scheme>://` and for `<name>::` it starts `git-remote-<scheme>` from the path.
// So such an address is not fetched (`addressSkip`). The same git reads the scheme as it is written: for `SSH://`
// and `File://` it started `git-remote-SSH` and `git-remote-File`. (Two other schemes it refuses itself and starts
// nothing for, `rsync://` always and `ext://` under this command; they are left out with the rest.)
//
// Four more settings start a program, and no word of the command switches them off either. So they are asked for
// in front of every fetch, with the place each value comes from (`settingsWords`, `parseSettings`), and no fetch is
// made where one is set in a way that cannot be kept:
//
// - `remote.<name>.vcs`: git starts `git-remote-<value>` from the path, whatever the address reads, and `git remote
//   get-url` shows nothing of it. With an empty value it started a program named `git-remote-`. Not fetched
//   (`settingsSkip`).
// - a credential helper (`credential.helper`, `credential.<url>.helper`): git starts it when a server wants a
//   login. One in the repository's own config (the scopes `local` and `worktree`, which a member's copy shares) is
//   not fetched; the owner's own helpers (`system`, `global`, `command`) are his and stay (`settingsSkip`).
// - the proxy program of a `git://` address (`core.gitProxy`): git starts it with the host and the port, in the
//   repository's folder, so a value can name a file of the working tree. One in the repository's own config is not
//   fetched where the address reads `git://`; the owner's own is his and stays (`settingsSkip`).
// - the ssh command (`core.sshCommand`): it goes to ssh through a shell, so a value can be any command, and ssh
//   itself starts programs for some of its options (`ProxyCommand`, `LocalCommand`, `KnownHostsCommand`, …). It is
//   judged by the place its last value comes from, as the helper and the proxy program are (`sshOf`). One of the
//   owner's own (`system`, `global`, `command`) is his and is kept as it is, like the command of his environment.
//   One of the repository's own config (`local`, `worktree`) is kept only when it is a plain one: the program
//   `ssh`, by its name alone or at a place where a system installs it, and options that name a key, a user, a port
//   and the like (`plainSsh`). A path to any other place is not kept there: a file named `ssh` in the repository's
//   hooks folder or in its working tree ran as the ssh program when such a path was. A plain command is written
//   anew from its words, with the office's own options directly behind its program (`fetchEnv`): ssh takes the
//   first value of an option, so no option of the repository's config wins against the office's.
//
// What is not closed: a setting that sends the fetch somewhere else or through something else starts no program,
// but it can make the number wrong or show a password to another machine (`url.<base>.insteadOf`, `http.proxy`,
// `remote.<name>.proxy`, `http.sslVerify`, `http.sslCAInfo`, `fetch.bundleURI`, which makes the fetch read a
// bundle from a file or a server first, and among the ssh options that a plain command may hold `HostName` and
// `Port`). With `StrictHostKeyChecking=no` or `accept-new`, which a plain command may hold, ssh adds a host's key
// to the owner's own file of known hosts without asking, as it does for his own fetch with that option. The
// owner's own files outside the repository (`~/.ssh/config`, his global git config with its ssh command, the
// programs on his path, the variables of his environment) are his and are trusted: what they name runs for his own
// `git fetch` as well, and his own ssh command stands in front of the office's options, so its values win against
// them. A file that his global config pulls in (`include.path`, `includeIf`) is his own too, wherever it lies: git
// 2.50.1 named its values `global` also where the file lay inside the repository. The same holds where his
// global config file is itself a file of a repository (a link from `~/.gitconfig` to a tracked file of a
// repository of his settings, or a repository that is his home folder): git named those values `global` too, and
// with `--show-origin` it named the path in his home folder, not the file the link leads to. And whoever can write
// files as the owner needs no fetch for any of this.
// The address and the settings are asked and the fetch is started behind the answers: an address, a helper, a proxy
// program or a `vcs` setting that is written in between is not seen by that fetch (the ssh command is, because the
// fetch is handed it in a variable).
//
// Every text git, ssh or the repository's config hands in here is a stranger's: a name is taken only when it is one
// plain word of the shape it must have, and a line that is shown is one safe line of bounded length. An answer
// about the settings of which the engine handed on only the first part is no answer (`readSettings`): the
// repository's own values stand last in it, and enough of them push the one that matters past the end.
//
// not run: nothing here was ever run on Windows, and no fetch went to a real remote. The texts of a fetch that would
// have asked (`terminal prompts disabled`, `unable to get password from user`, `Permission denied (publickey)`) are
// the ones a lab git and a lab ssh wrote on macOS.
// not run: that the empty `core.alternateRefsCommand` starts nothing was watched with git 2.50.1 on macOS only. What
// Git for Windows does with it, and the line it writes then (its own source says `cannot spawn` where the other
// systems say `cannot run`), was never watched.
// not run: that `core.hooksPath=/dev/null` keeps git from every hook was watched with git 2.50.1 on macOS only.
// Nobody watched it under Git for Windows, where `/dev/null` is no file of the system: whether git looks for
// `/dev/null/reference-transaction` as a path on the repository's drive there is not known.
// not run: the shape of `git config --show-scope -z --get-regexp` was recorded from git 2.50.1 on macOS. That its
// NULs arrive through the engine as git wrote them was never watched on Windows.
// not run: no ssh of this file ever reached a host that answered, so no kept option was watched at work. That
// `UserKnownHostsFile` names a file ssh adds a line to, that `HostKeyAlias` chooses that line's first word, that
// `GlobalKnownHostsFile` names a file of host keys ssh trusts, that `ControlPath` names the place of a socket, that
// `ControlPersist` leaves a process behind, that `AddKeysToAgent` hands a key to the agent at the socket
// `IdentityAgent` names and that `ConnectionAttempts` makes ssh try again (the reasons a plain command may not hold
// them) is what the manual of OpenSSH says, and so is what the four options about time do.
// not run: a git newer than 2.50.1. This one knows no hook that its config names by a key of its own; whether
// `core.hooksPath=/dev/null` would keep a later git from such a hook is not known.

import { safeLine } from './harness'
import { clean, clip } from './text'
import type { ExecEnd } from './types'

/** How long a fetch of a regular round may run before the engine stops it. */
export const FETCH_MS = 60_000
/** How long a fetch may run that the owner asked for himself (`/crew fetch`): the engine's longest. */
export const FETCH_ASKED_MS = 600_000
/** How long a target on a remote counts as fetched after a fetch of it (the office's with success, or his own). */
export const FRESH_MS = 25 * 60_000

/**
 * What a base follows.
 * - `remote`: a branch of a remote. `upstream` is the remote-tracking ref (`refs/remotes/origin/main`), `remote` the
 *   remote's name, `remoteRef` the branch's ref on the remote (`refs/heads/main`), `short` the name for the screen
 *   (`origin/main`). The only kind that is fetched.
 * - `local`: another local branch (`upstream` is `refs/heads/…`).
 * - `none`: nothing; also a base whose remote is an address or that no fetch rule covers, where git names nothing.
 * - `missing`: the name is no local branch of the repository.
 */
export type Follows = { kind: 'remote'; upstream: string; remote: string; remoteRef: string; short: string } | { kind: 'local'; upstream: string; short: string } | { kind: 'none' } | { kind: 'missing' }

/** What a seat is compared with: a ref's full name, its name for the screen, and whether it is the local base itself. */
export type Target = { ref: string; short: string; local: boolean }

const FORMAT = '--format=%(refname)%00%(upstream)%00%(upstream:remotename)%00%(upstream:remoteref)%00%(upstream:short)'
const LOCAL = 'refs/heads/'
const TRACKING = 'refs/remotes/'
/** The longest name of a ref or a remote that is taken. */
const NAME_CHARS = 512
/** The longest line of git's that the owner is shown. */
const LINE_CHARS = 200

/** One plain word that cannot be read as a switch: no white space, no control or invisible character, no `-` in front. */
function word(text: string): boolean {
  return text !== '' && text.length <= NAME_CHARS && !text.startsWith('-') && !/\s/.test(text) && safeLine(text) === text
}

/** The words after `git -C <source>` of the one question about a base: what it follows. */
export function followsWords(base: string): string[] {
  return ['for-each-ref', FORMAT, `${LOCAL}${base}`]
}

/**
 * The answer to `followsWords(base)`. Only the line whose first field is exactly `refs/heads/<base>` counts: git also
 * answers for `release/2.5` when it is asked for `release`. No such line: `missing`. Undefined when the text is not
 * an answer to that question at all (it holds lines and no NUL): nothing is known then.
 *
 * A name that is not one plain word (a remote that starts with `-`, a ref with a blank) counts as following nothing:
 * such a name would be a switch or a second word of the fetch command.
 *
 * not run: that the NULs of git's answer arrive through the engine as git wrote them was never watched on Windows.
 */
export function parseFollows(stdout: string, base: string): Follows | undefined {
  const lines = stdout.split(/\r?\n/).filter(line => line !== '')

  if (lines.length > 0 && !lines.some(line => line.includes('\0'))) return undefined

  const mine = lines.map(line => line.split('\0')).find(fields => fields[0] === `${LOCAL}${base}`)

  if (mine === undefined) return { kind: 'missing' }

  const [, upstream = '', remote = '', remoteRef = '', short = ''] = mine

  if (!word(upstream) || !word(short)) return { kind: 'none' }
  if (remote === '.' && upstream.startsWith(LOCAL)) return { kind: 'local', upstream, short }
  if (remote !== '.' && upstream.startsWith(TRACKING) && word(remote) && word(remoteRef) && remoteRef.startsWith('refs/')) return { kind: 'remote', upstream, remote, remoteRef, short }

  return { kind: 'none' }
}

/**
 * What a member with this base is compared with: the remote-tracking ref where the base follows a branch of a remote,
 * else the base itself (and the screen then says `local`). Undefined when the base is no branch of the repository.
 */
export function targetOf(base: string, follows: Follows): Target | undefined {
  if (follows.kind === 'missing') return undefined
  if (follows.kind === 'remote') return { ref: follows.upstream, short: follows.short, local: false }

  return { ref: `${LOCAL}${base}`, short: base, local: true }
}

/**
 * The fetch of one branch, word for word, as the whole command. It moves one remote-tracking ref (and its log) and
 * writes objects into the owner's repository; the header of this file says what each word keeps it from doing.
 */
export function fetchArgv(source: string, follows: { remote: string; remoteRef: string; upstream: string }): string[] {
  return [
    'git',
    '-C',
    source,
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
    follows.remote,
    `+${follows.remoteRef}:${follows.upstream}`,
  ]
}

/** The office's own options of every ssh command: ssh asks nobody, and gives up by itself on a line that is dead. */
const SSH_OPTIONS = '-o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=15 -o ServerAliveCountMax=2'

/**
 * The variables every fetch runs with, whatever the remote's address reads (an address that reads `https://` can be
 * carried by ssh through a rewrite of the owner's): git and ssh ask nobody, on no terminal and through no program.
 *
 * `GIT_SSH_COMMAND` is `ssh`, the office's four options, `behind`, as `sshOf` hands the two in. For the owner's own
 * command `ssh` is that command as it is and nothing stands behind: his key option and his host alias stay in it,
 * and his own values of an option win, because ssh takes the first one. For a plain command of the repository's own
 * config `ssh` is its program alone and `behind` its own options, so the office's four are the first.
 *
 * `GIT_ASKPASS` and `SSH_ASKPASS` are set and empty: only that beats an askpass program his own environment names.
 */
export function fetchEnv(ssh: string, behind = ''): Record<string, string> {
  return {
    GIT_TERMINAL_PROMPT: '0',
    GIT_ASKPASS: '',
    SSH_ASKPASS: '',
    SSH_ASKPASS_REQUIRE: 'never',
    GCM_INTERACTIVE: 'never',
    GIT_NO_LAZY_FETCH: '1',
    GIT_SSH_COMMAND: behind === '' ? `${ssh} ${SSH_OPTIONS}` : `${ssh} ${SSH_OPTIONS} ${behind}`,
  }
}

/** The pattern of the one question about git's settings in front of a fetch (`settingsWords`). */
export const SETTING_KEYS = '^(core\\.sshcommand|core\\.gitproxy|ssh\\.variant|credential\\.(.*\\.)?helper|remote\\..*\\.vcs)$'

/**
 * The words after `git -C <source>` of that question: every value of the settings through which a fetch starts a
 * program that no word of the fetch command switches off, each with the place it comes from.
 */
export function settingsWords(): string[] {
  return ['config', '--show-scope', '-z', '--get-regexp', SETTING_KEYS]
}

/** The places git reads a setting from, in the order it reads them; a later value counts before an earlier one. */
export const SCOPES = ['system', 'global', 'local', 'worktree', 'command'] as const

export type Scope = (typeof SCOPES)[number]

/**
 * What `--show-scope` prints for a file that is read beside those five places. The git that Apple ships reads one, in
 * front of all others: the `gitconfig` that lies beside its own programs (`…/usr/share/git-core/gitconfig`) and names
 * the helper `osxkeychain`. It belongs to the system.
 *
 * A repository cannot put anything there. With git 2.50.1 (Apple Git-155) its config file, a file it includes by either
 * kind of path or on a condition, the config of a working tree and that of a second one were all named `local` or
 * `worktree`, and what the environment sets `command`.
 */
const SHIPPED = 'unknown'

/**
 * One value of one setting. `key`: the section and the name in lower case, what stands between them (a remote's
 * name, a url) as it was written. `scope`: where the value comes from; `local` and `worktree` are the repository's
 * own config, which a member's copy shares.
 */
export type Setting = { scope: Scope; key: string; value: string }

/** A key as git writes it: its first and its last part in lower case, the middle as it is. */
function keyOf(text: string): string {
  const first = text.indexOf('.')
  const last = text.lastIndexOf('.')

  return first < 0 ? text.toLowerCase() : `${text.slice(0, first).toLowerCase()}${text.slice(first, last)}${text.slice(last).toLowerCase()}`
}

/**
 * The answer to `settingsWords()`: one record for each value, in the order git reads them, as `<scope>` NUL `<key>`
 * LF `<value>` NUL. A value from a file that the repository's config pulls in (`include.path`) has the scope `local`.
 * An empty value is the key, a line feed and nothing; a key that was written with no value at all is the key alone.
 * A value may hold line feeds of its own: only the first one ends the key. '' is no record (git ends with exit code 1
 * then: nothing is set).
 *
 * The text is a stranger's. Where the scope of a value cannot be told (a word in its place that is neither one of the
 * five nor `unknown`, which is read as `system`, or no word at all), the value is taken as the repository's own,
 * `local`: the place that is trusted least.
 * Undefined when the text is no answer to that question: it is not empty and does not end with a NUL (a text that
 * was cut, or one without NULs), so a value could be missing from it or be only half there.
 */
export function parseSettings(stdout: string): Setting[] | undefined {
  if (stdout === '') return []
  if (!stdout.endsWith('\0')) return undefined

  const fields = stdout.slice(0, -1).split('\0')
  const found: Setting[] = []

  const record = (scope: Scope, text: string): void => {
    const at = text.indexOf('\n')
    // A line end of Windows in front of the value belongs to neither.
    const name = (at < 0 ? text : text.slice(0, at)).replace(/\r$/, '')

    found.push({ scope, key: keyOf(name), value: at < 0 ? '' : text.slice(at + 1) })
  }

  for (let i = 0; i < fields.length; i++) {
    const scope = fields[i] === SHIPPED ? 'system' : SCOPES.find(one => one === fields[i])
    const next = fields[i + 1]

    // Not a scope, or nothing behind it: the field itself is taken for a value, and the next one is looked at anew.
    if (scope === undefined || next === undefined) record('local', fields[i] ?? '')
    else record(scope, fields[++i] ?? '')
  }

  return found
}

/** Why the office does not fetch a repository whose ssh program it cannot keep from asking. */
export const NOT_OPENSSH = 'its ssh program is not OpenSSH'
/** Why the office does not fetch a remote that git reaches through a program the repository names: by its address, by its `vcs` setting, or by a proxy program of the repository's own config for a `git://` address. */
export const STARTS_PROGRAM = 'the remote is reached by a helper program'
/** Why the office does not fetch a repository whose own config names a program for logins. */
export const OWN_HELPER = "the repository's own config names a credential helper"
/** Why the office does not fetch a repository whose own config names an ssh command that is more than `plainSsh` keeps. */
export const NOT_PLAIN = "the repository's own config names an ssh command Crew does not run by itself"

/** Whether a value comes from the repository's own config, which a member's copy shares. */
function own(one: Setting): boolean {
  return one.scope === 'local' || one.scope === 'worktree'
}

/**
 * Why no fetch is made from this remote with these settings, or undefined. Three settings start a program that no
 * word of the fetch command switches off:
 *
 * 1. `remote.<remote>.vcs`, from any place and with any value: git starts `git-remote-<value>` from the path, and
 *    with an empty value a program named `git-remote-`. The remote's name is compared as it is written, as git
 *    does: `remote.Origin.vcs` says nothing about the remote `origin`. `STARTS_PROGRAM`.
 * 2. A credential helper in the repository's own config: a value that is not empty of `credential.helper` or
 *    `credential.<anything>.helper` whose scope is `local` or `worktree`. `OWN_HELPER`. An empty value starts
 *    nothing (it empties git's list of helpers), and a helper of the owner's own (`system`, `global`, `command`)
 *    is his and stays as it is.
 * 3. A proxy program in the repository's own config, for an address that reads `git://` (`address`, as `git remote
 *    get-url` answers it): a value that is not empty of `core.gitProxy` whose scope is `local` or `worktree`. Git
 *    starts it with the host and the port, in the repository's folder. `STARTS_PROGRAM`. A word `core.gitProxy=`
 *    in the fetch command would not help, and the command has none: of several values git keeps the first one it
 *    reads that fits the host, and it reads the command's last. Any value counts, also `none` and one `for`
 *    another host: which one git would take is not worked out here. The owner's own proxy program is his and
 *    stays; for every other address git starts no proxy program, and the setting is not looked at.
 */
export function settingsSkip(settings: readonly Setting[], remote: string, address: string): string | undefined {
  if (settings.some(one => one.key === `remote.${remote}.vcs`)) return STARTS_PROGRAM
  if (settings.some(one => /^credential\.(?:[^]*\.)?helper$/.test(one.key) && one.value !== '' && own(one))) return OWN_HELPER
  if (address.trim().startsWith('git://') && settings.some(one => one.key === 'core.gitproxy' && one.value !== '' && own(one))) return STARTS_PROGRAM

  return undefined
}

/**
 * The ssh settings among the answer: `core.sshCommand` and `ssh.variant`, each trimmed. Where a key has several
 * values the last one counts, from whatever place it comes, as for git itself: with the command set in the global
 * config, in the repository's config and in a working tree's config at once, git 2.50.1 listed the three in that
 * order and ran the last. `scope` is the place that last value of the command comes from.
 */
export function parseSshConfig(settings: readonly Setting[]): { command?: string; scope?: Scope; variant?: string } {
  const found: { command?: string; scope?: Scope; variant?: string } = {}

  for (const one of settings) {
    if (one.key === 'core.sshcommand') {
      found.command = one.value.trim()
      found.scope = one.scope
    }

    if (one.key === 'ssh.variant') found.variant = one.value.trim()
  }

  return found
}

/** The program a command line names: its first word, quotes taken off, as a file name without `.exe`, in lower case. */
function programOf(command: string): string {
  const text = command.trim()
  const quoted = /^"([^"]*)"|^'([^']*)'/.exec(text)
  const first = quoted !== null ? (quoted[1] ?? quoted[2] ?? '') : (/^(?:\\.|[^\s\\])+/.exec(text)?.[0] ?? '')
  const file = first.split(/[\\/]+/).pop() ?? ''

  return file.toLowerCase().replace(/\.exe$/, '')
}

/** A character that may stand anywhere in a plain ssh command, besides the blank. */
const PLAIN_CHAR = /^[A-Za-z0-9_./\\:~@%+,=-]$/
/** Options of ssh that stand alone. */
const SSH_ALONE: ReadonlySet<string> = new Set(['-4', '-6', '-a', '-q', '-T', '-x', '-v', '-vv', '-vvv'])
/**
 * The settings of ssh that `-o` may name, in lower case: which key, which user, which port and host name, how the
 * host is checked, how long ssh waits, how it writes. None of them starts a program.
 *
 * Eight that start none are not here either, because they make ssh write outside the repository, leave something
 * behind, take a file of the repository's choosing for the hosts it trusts, hand a key of the owner's to
 * somebody else, or let it go on trying to connect. With `StrictHostKeyChecking=no` or `accept-new` ssh adds a line to the file `UserKnownHostsFile`
 * names without asking, and `HostKeyAlias` chooses that line's first word; so `HostKeyAlias` is refused, and
 * `UserKnownHostsFile` is kept with the one value `/dev/null` (`setting`), the form people write beside
 * `StrictHostKeyChecking=no`. `GlobalKnownHostsFile` names a second file of host keys that ssh reads and trusts.
 * `ControlPath` names where a socket is made, `ControlPersist` leaves an ssh process behind, and `ControlMaster`
 * is what switches the two on. `AddKeysToAgent` makes ssh hand a key it loaded from a file, with its passphrase,
 * to the agent, and `IdentityAgent` names the socket ssh takes for the agent: the two together (or the second
 * alone, where the owner's own `~/.ssh/config` holds the first) would hand his key to whoever listens on a socket
 * the repository's config names. `ConnectionAttempts` is the number of times ssh tries to connect, one a second,
 * each for as long as `ConnectTimeout` allows: a large number undoes the office's own `ConnectTimeout`, and an
 * ssh that nobody stops would go on trying for days.
 *
 * not run: this is what the manual of OpenSSH says; no ssh of this file reached a host that answered.
 */
const SSH_SETTINGS: ReadonlySet<string> = new Set(
  [
    'IdentityFile',
    'IdentitiesOnly',
    'CertificateFile',
    'Port',
    'User',
    'HostName',
    'StrictHostKeyChecking',
    'UserKnownHostsFile',
    'PreferredAuthentications',
    'PubkeyAuthentication',
    'PasswordAuthentication',
    'KbdInteractiveAuthentication',
    'BatchMode',
    'ConnectTimeout',
    'ServerAliveInterval',
    'ServerAliveCountMax',
    'TCPKeepAlive',
    'Compression',
    'LogLevel',
    'AddressFamily',
    'IPQoS',
    'HostKeyAlgorithms',
    'PubkeyAcceptedAlgorithms',
    'KexAlgorithms',
    'Ciphers',
    'MACs',
  ].map(name => name.toLowerCase()),
)

/**
 * Where an ssh program may be named by a path: the places a system or its package manager installs OpenSSH at.
 * Everywhere else a file named `ssh` can be anybody's: the repository's hooks folder and its working tree are
 * written by every member's copy, and a path into either ran that file as the ssh program.
 */
const SSH_PLACES: ReadonlySet<string> = new Set(['/usr/bin/ssh', '/bin/ssh', '/usr/local/bin/ssh', '/opt/homebrew/bin/ssh', '/opt/local/bin/ssh'])
/** The same on a system with drives: what stands behind the drive, in lower case, with forward slashes, without `.exe`. */
const SSH_DRIVE_PLACES: ReadonlySet<string> = new Set(['/windows/system32/openssh/ssh', '/program files/git/usr/bin/ssh', '/program files/openssh/ssh', '/program files (x86)/openssh/ssh'])

/**
 * Whether a program's path, as the shell reads it, is one of those places. On a system without drives the path
 * counts as it is written. On one with drives letter case and the kind of slash do not count, `.exe` may stand or
 * not, and the drive may be written `C:/…` or, as the shell of Git for Windows also takes it, `/c/…`. A place that
 * lies below the repository's own folder (`source`, when it is handed in; compared without regard to letter case)
 * is none: a repository at the root of a drive holds every path of that drive. A folder that only leads there by a
 * link is not seen.
 *
 * not run: on Windows. That Git for Windows hands the command to its own `sh`, which reads `/usr/bin/ssh` as the
 * ssh it brings along and `/c/…` as the drive `C:`, is what its documentation says.
 */
function sshPlace(program: string, drives: boolean, source: string | undefined): boolean {
  const flat = (text: string): string => (drives ? text.replace(/\\/g, '/') : text).replace(/\/+$/, '')
  const path = drives
    ? flat(program)
        .toLowerCase()
        .replace(/^\/([a-z])\//, '$1:/')
        .replace(/\.exe$/, '')
    : program
  const place = drives ? (/^[a-z]:(\/.*)$/.exec(path)?.[1] ?? '') : ''

  if (!SSH_PLACES.has(path) && !SSH_DRIVE_PLACES.has(place)) return false

  return source === undefined || !path.toLowerCase().startsWith(`${flat(source).toLowerCase()}/`)
}

/**
 * The words of a command as the shell reads them that git hands its ssh command to, or undefined when the command
 * holds anything a plain one may not. A blank ends a word. A backslash takes the character behind it as it is; one
 * in front of a blank or at the end would join two words (`-o\ ProxyCommand=x` is one word to the shell, and ssh
 * reads the option in it), so it is refused. One pair of double quotes may stand around the first word; inside it
 * a blank and `(` `)` are characters like the others, and a backslash is itself unless a second one follows.
 *
 * A word outside the quotes that holds a `~` may hold no backslash: whether the shell reads a home folder for the
 * `~` depends on what is written with a backslash around it (`\~/k` and `~\/k` reach the program as `~/k`, `~/k` as
 * a path in the home folder), and a kept command is written anew from these words (`written`), where that
 * difference would be lost.
 */
function shellWords(command: string): string[] | undefined {
  const words: string[] = []
  let at = 0

  if (command.startsWith('"')) {
    let first = ''

    for (at = 1; command[at] !== '"'; at++) {
      const char = command[at]
      const next = command[at + 1]

      if (char === undefined) return undefined

      if (char === '\\') {
        if (next === undefined || next === '"') return undefined
        if (next === '\\') at++
      } else if (char !== ' ' && char !== '(' && char !== ')' && !PLAIN_CHAR.test(char)) {
        return undefined
      }

      first += char
    }

    at++

    // What stands directly behind the closing quote would be one word with what is in it.
    if (command[at] !== undefined && command[at] !== ' ') return undefined

    words.push(first)
  }

  let word: string | undefined
  // Whether a backslash stands in the word as it is written.
  let slashed = false

  for (; at <= command.length; at++) {
    const char = command[at] ?? ' '

    if (char === ' ') {
      if (word !== undefined && slashed && word.includes('~')) return undefined
      if (word !== undefined) words.push(word)

      word = undefined
      slashed = false
    } else if (char === '\\') {
      const next = command[++at]

      if (next === undefined || !PLAIN_CHAR.test(next)) return undefined

      word = `${word ?? ''}${next}`
      slashed = true
    } else if (PLAIN_CHAR.test(char)) {
      word = `${word ?? ''}${char}`
    } else {
      return undefined
    }
  }

  return words
}

/**
 * A word of a plain command (`shellWords`), written so that the shell reads the same word again: a backslash is
 * doubled, and a word with a blank or a bracket in it (only the program can be one: `C:/Program Files
 * (x86)/OpenSSH/ssh.exe`) stands in double quotes. A word holds nothing else a shell reads as more than a letter,
 * and one with a `~` holds no backslash, so it is written as it was.
 *
 * not run: under Git for Windows, where git hands the command to the `sh` it brings along. `sh`, `dash`, `bash` and
 * `zsh` as `sh` read the written form as the same words on macOS.
 */
function written(word: string): string {
  const text = word.replace(/\\/g, '\\\\')

  return /[ ()]/.test(word) ? `"${text}"` : text
}

/** A word behind `-i` and `-l`, and the value of a setting: not empty, and nothing ssh would read as an option. */
function value(word: string | undefined): boolean {
  return word !== undefined && word !== '' && !word.startsWith('-')
}

/**
 * `<Key>=<value>` with a key of `SSH_SETTINGS`. `BatchMode` only with `yes`: any other value would let ssh ask, were
 * it the one that counts. It does not count since the office's own options stand in front of a plain command's
 * (`fetchEnv`); the rule stays, so that asking nobody does not hang on that order alone. `UserKnownHostsFile` only
 * with `/dev/null`, written exactly so: any other file is one ssh could add a line to.
 */
function setting(word: string | undefined): boolean {
  const cut = word?.indexOf('=') ?? -1

  if (word === undefined || cut <= 0) return false

  const key = word.slice(0, cut).toLowerCase()
  const set = word.slice(cut + 1)

  return SSH_SETTINGS.has(key) && value(set) && (key !== 'batchmode' || set.toLowerCase() === 'yes') && (key !== 'userknownhostsfile' || set === '/dev/null')
}

/**
 * Whether an ssh command of the repository's own config is a plain one: the program `ssh` and options that start
 * nothing and write nowhere. The value reaches a shell, and ssh starts programs for some of its options, so only
 * this shape is kept, and everything else is refused whole.
 *
 * - Every character is an ASCII letter, a digit, a blank or one of `_ . / \ : ~ @ % + , = -`. One pair of double
 *   quotes may stand around the first word, and inside it a blank and `(` `)` may stand too (`"C:/Program Files
 *   (x86)/OpenSSH/ssh.exe"`). No other quote, no `$`, no back quote, nothing a shell reads as more than a letter,
 *   no tab, no line break, no control or invisible character. A letter outside ASCII is refused with them: a
 *   program on Windows that reads its command line in the system's own code page is handed some of those as a
 *   quote, a bar or a back quote.
 * - The command is judged as the shell reads it (`shellWords`): `C:\\Windows\\System32\\OpenSSH\\ssh.exe` and
 *   `"C:\Windows\System32\OpenSSH\ssh.exe"` name that file; `C:\Windows\System32\OpenSSH\ssh.exe` without quotes
 *   reaches the shell as `C:WindowsSystem32OpenSSHssh.exe`, a name that is looked for elsewhere, and is refused.
 * - The first word is `ssh` or `ssh.exe` (letters in any case) alone, which is found on the owner's path, or a path
 *   to one of the places a system installs OpenSSH at (`sshPlace`): `/usr/bin/ssh`, `/bin/ssh`,
 *   `/usr/local/bin/ssh`, `/opt/homebrew/bin/ssh`, `/opt/local/bin/ssh`, and only where `drives` says that the
 *   system has drives, on any drive, `C:/Windows/System32/OpenSSH/ssh.exe`, `C:/Program Files/Git/usr/bin/ssh.exe`,
 *   `C:/Program Files/OpenSSH/ssh.exe` and `C:/Program Files (x86)/OpenSSH/ssh.exe`. Every other path is refused:
 *   a relative one (`./ssh`, `tools/ssh`, a path with a drive on a system without drives) would be found in the
 *   repository's own folder, and an absolute one can lead there as well (`<the repository>/.git/hooks/ssh`).
 * - Behind it only: `-4`, `-6`, `-a`, `-q`, `-T`, `-x`, `-v`, `-vv`, `-vvv`; `-i <word>`; `-p <digits>`; `-l
 *   <word>`; `-o <Key>=<value>` and `-o<Key>=<value>` with a key of `SSH_SETTINGS`, compared without regard to
 *   letter case. A word and a value are not empty and do not start with `-`. `BatchMode` is kept only with the
 *   value `yes`, and `UserKnownHostsFile` only with `/dev/null` (`setting`).
 *
 * not run: the shell's reading of a backslash was watched with git 2.50.1 and `sh` on macOS. Nothing of this was
 * watched under Git for Windows, where git hands the command to the `sh` it brings along.
 */
export function plainSsh(command: string, drives: boolean, source?: string): boolean {
  return plainWords(command, drives, source) !== undefined
}

/** The words of a command that `plainSsh` keeps, as the shell reads them, the program first; undefined for any other. */
function plainWords(command: string, drives: boolean, source: string | undefined): string[] | undefined {
  const words = shellWords(command)
  const program = words?.[0]

  if (words === undefined || program === undefined) return undefined

  const parts = program.split(/[\\/]/)
  const file = (parts[parts.length - 1] ?? '').toLowerCase()

  if (file !== 'ssh' && file !== 'ssh.exe') return undefined
  if (parts.length > 1 && !sshPlace(program, drives, source)) return undefined

  for (let i = 1; i < words.length; i++) {
    const word = words[i] ?? ''

    if (SSH_ALONE.has(word)) continue

    if (word === '-i' || word === '-l') {
      if (!value(words[++i])) return undefined
    } else if (word === '-p') {
      if (!/^[0-9]+$/.test(words[++i] ?? '')) return undefined
    } else if (word === '-o') {
      if (!setting(words[++i])) return undefined
    } else if (!word.startsWith('-o') || !setting(word.slice(2))) {
      return undefined
    }
  }

  return words
}

/**
 * The ssh command of a fetch, as the two parts `fetchEnv` puts the office's options between (`command` in front,
 * `behind` behind), or why no fetch is made (`skip`). The command is judged by the place it comes from:
 *
 * 1. `NOT_OPENSSH`, because the options that keep ssh from asking mean nothing to such a program: `GIT_SSH` is set
 *    (`env.program`), or `ssh.variant` names another kind than `ssh` or `auto`.
 * 2. The owner's `GIT_SSH_COMMAND` (`env.command`) goes first and is kept as it is: it is his own environment. The
 *    program it names must be `ssh` and it must be one line; else `NOT_OPENSSH`.
 * 3. Else `core.sshCommand` (`config.command`, the last value git lists, which is the one git itself runs), with
 *    the place it comes from (`config.scope`):
 *    - an empty value: `ssh`;
 *    - `system`, `global` or `command`: the owner's own files, and what his environment hands to git (the
 *      question has no `-c` word of its own, so `command` is a value of `GIT_CONFIG_COUNT` and the like). Kept as
 *      it is, exactly like the command of his environment, whatever it holds, and with the same two conditions;
 *    - `local` or `worktree`, and a place that is not named: the repository's own config, which a member's copy
 *      shares, and the value is run through a shell by a fetch nobody watches. `NOT_OPENSSH` where the program it
 *      names is not `ssh`; kept only when it is a plain one (`plainSsh`), else `NOT_PLAIN`. A kept one is handed
 *      on in two parts, each word written anew (`written`): its program as `command`, its own options as `behind`.
 * 4. Nothing set: `ssh`.
 *
 * `source` is the repository's folder: a path with a drive (`C:\code\x`) or a network path with backslashes says
 * that the system has drives, and only there a path with a drive in front can be a place of ssh in a plain command.
 * A path below that folder is never kept there.
 *
 * With an empty last value git 2.50.1 itself did not start `ssh`: its own fetch ended with `error: cannot run : No
 * such file or directory`. The office's fetch runs `ssh` there.
 */
export function sshOf(env: { command?: string; program?: string }, config: { command?: string; scope?: Scope; variant?: string }, source: string): { command: string; behind?: string } | { skip: string } {
  const variant = (config.variant ?? '').toLowerCase()

  if (env.program !== undefined && env.program !== '') return { skip: NOT_OPENSSH }
  if (variant !== '' && variant !== 'ssh' && variant !== 'auto') return { skip: NOT_OPENSSH }

  const his = (env.command ?? '').trim()
  const set = (config.command ?? '').trim()
  // A command of several lines is nothing a variable can carry as one command.
  const asItIs = (command: string): { command: string } | { skip: string } => (programOf(command) === 'ssh' && !/[\r\n\0]/.test(command) ? { command } : { skip: NOT_OPENSSH })

  if (his !== '') return asItIs(his)
  if (set === '') return { command: 'ssh' }
  if (config.scope === 'system' || config.scope === 'global' || config.scope === 'command') return asItIs(set)
  if (programOf(set) !== 'ssh') return { skip: NOT_OPENSSH }

  const [program, ...options] = plainWords(set, /^[A-Za-z]:[\\/]|^\\\\/.test(source), source) ?? []

  if (program === undefined) return { skip: NOT_PLAIN }

  return options.length === 0 ? { command: written(program) } : { command: written(program), behind: options.map(written).join(' ') }
}

/** The schemes of an address that git reaches without a program from the path, each exactly as git itself compares it: in lower case. */
const OWN_SCHEMES: ReadonlySet<string> = new Set(['http', 'https', 'ftp', 'ftps', 'ssh', 'git', 'git+ssh', 'ssh+git', 'file'])

/**
 * Why no fetch is made for a remote with this address (as `git remote get-url` answers it, his rewrites applied), or
 * undefined. An address starts a program from the path in two forms:
 *
 * - `<name>::<rest>` starts `git-remote-<name>`; with no name in front of the `::`, a program named `git-remote-`.
 * - `<scheme>://<rest>` starts `git-remote-<scheme>` for every scheme but nine. `ssh`, `git`, `git+ssh`, `ssh+git`
 *   and `file` are git's own, and for `http`, `https`, `ftp` and `ftps` git starts a program of its own before it
 *   looks at the path. The nine count only as they are written here: for `SSH://` and `File://` git 2.50.1 started
 *   `git-remote-SSH` and `git-remote-File`. So another letter case is not fetched either.
 *
 * A name or a scheme is what git takes for one: a letter or a digit, then letters, digits, `+`, `-`, `.`. Everything
 * else is fetched: a path (`/srv/git/x.git`, `C:\repos\x`, `C:/repos/x`, `../x`) and the form `host:path`
 * (`git@host:org/repo.git`, `[::1]:org/repo`).
 *
 * not run: on Windows. There a path is written `C:\repos\x` or `C:/repos/x` and is no scheme (one slash); an
 * address `C://repos/x` is read as the scheme `C` here and is not fetched, as git 2.50.1 on macOS started
 * `git-remote-C` for it.
 */
export function addressSkip(address: string): string | undefined {
  const text = address.trim()

  if (/^(?:[A-Za-z0-9][A-Za-z0-9+.-]*)?::/.test(text)) return STARTS_PROGRAM

  const scheme = /^([A-Za-z0-9][A-Za-z0-9+.-]*):\/\//.exec(text)?.[1]

  return scheme !== undefined && !OWN_SCHEMES.has(scheme) ? STARTS_PROGRAM : undefined
}

/**
 * How a fetch ended. `ok`: it brought something (`moved`, with the commit the ref stands on now) or nothing new.
 * `raced`: it lost against another git that moved the same ref in the same moment; that is no failure and nobody is
 * told. Every other end has the line the owner reads, and `end` is the reason that line is told once for.
 */
export type FetchEnd = { end: 'ok'; moved: boolean; commit?: string } | { end: 'raced' } | { end: 'failed' | 'asks' | 'time' | 'gone' | 'lock' | 'old' | 'skip'; line: string }

/** The ends that are written down as a word (`.crew/sync.json`). */
export const FETCH_ENDS = ['ok', 'raced', 'failed', 'asks', 'time', 'gone', 'lock', 'old', 'skip'] as const

/** What `readFetch` needs to word a line: the repository's folder, the branch on the remote, the remote, the time limit. */
export type FetchAbout = { source: string; remote: string; remoteRef: string; timeoutMs: number }

/** A line of git's or ssh's as the owner is shown it: one safe line, no name and password of an address, bounded. */
function shown(line: string): string {
  // Up to the last `@` in front of the host: a password may hold an `@` of its own.
  return clip(safeLine(line.replace(/([A-Za-z][A-Za-z0-9+.-]*:\/\/)[^/\s]*@/g, '$1')), LINE_CHARS)
}

/** `60 s`, `10 min`. */
function limitText(ms: number): string {
  return ms < 120_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`
}

/** The line a fetch that is not made is told with. `reason`: `NOT_OPENSSH`, `STARTS_PROGRAM`, `OWN_HELPER`, `NOT_PLAIN`. */
export function skipped(source: string, reason: string): FetchEnd {
  return { end: 'skip', line: `${source}: not fetched by Crew: ${reason}` }
}

/** The line for a fetch that failed before git's fetch itself ran: a question in front of it that git did not answer. */
export function failed(source: string, out: { code: number; stdout: string; stderr: string }): FetchEnd {
  return { end: 'failed', line: `${source}: fetch failed: ${causeOf(out)}` }
}

/** The line for a git that does not know a switch it was handed (exit code 129): `--porcelain` of the fetch needs git 2.41, `--show-scope` of the question in front of it git 2.26. */
export function tooOld(source: string): FetchEnd {
  return { end: 'old', line: `${source}: fetching needs git 2.41 or newer` }
}

/** What the owner reads where git answered the question about its settings with a text that is no answer. */
const NO_ANSWER = "git's answer about its settings could not be read"
/** What he reads where that answer is longer than the engine hands on: its end is missing, and a setting with it. */
const CUT_ANSWER = "git's answer about its settings is too long to be read whole"
/**
 * The longest answer about the settings that is read, in characters. An honest one has a few hundred. The engine
 * keeps 4 MiB (4,194,304 bytes) of a stream, and a character of a text takes three bytes at most, so an answer
 * that was cut has more than 1,398,000 characters and one of a million was not: the bound refuses every cut answer
 * also where the engine's own word about the cut does not arrive.
 */
const ANSWER_CHARS = 1_000_000

/**
 * Reads how the question `settingsWords()` ended: the settings, or the end of a fetch that is not made.
 *
 * | What git did | The answer |
 * |---|---|
 * | an answer the engine cut (`cut`), or one of more than `ANSWER_CHARS` characters | `failed`, whatever else it says |
 * | exit 0 | the records (`parseSettings`); `failed` where the text is no answer |
 * | exit 1 and nothing on stdout | no record: nothing is set |
 * | exit 129 (a switch it does not know) | `old` |
 * | anything else | `failed`, with the line git wrote on stderr |
 *
 * What git wrote on stdout is never shown: it is the values of settings, a helper's command line among them.
 *
 * A cut answer is no answer, also where what is left of it ends with a NUL and reads like a whole one: the engine
 * hands on the first 4 MiB of what a command writes, the repository's own values are listed behind the owner's, and
 * a config with enough values in front (empty helpers of made-up urls) pushed the one that starts a program past
 * that end. A real git listed 4 MiB of such values and one `vcs` setting behind them, and with the answer cut at
 * that length the fetch started the helper program.
 *
 * not run: exit code 129 for a git older than 2.26 is what git's own source does with a switch it does not know;
 * no such git was at hand.
 * not run: the cut was made by a process call of a lab that keeps 4 MiB, as the engine says it does. No answer of
 * that length ever went through the engine itself, so nobody watched the engine say that it cut one. The bound
 * `ANSWER_CHARS` does not need that word.
 */
export function readSettings(source: string, out: { code: number; stdout: string; stderr: string; cut?: true }): Setting[] | FetchEnd {
  if (out.cut === true || out.stdout.length > ANSWER_CHARS) return failed(source, { code: out.code, stdout: '', stderr: CUT_ANSWER })
  if (out.code === 1 && out.stdout === '') return []
  if (out.code === 129) return tooOld(source)

  const settings = out.code === 0 ? parseSettings(out.stdout) : undefined

  return settings ?? failed(source, { code: out.code, stdout: '', stderr: out.code === 0 ? NO_ANSWER : out.stderr })
}

/**
 * Git's line about the empty `core.alternateRefsCommand` of the fetch command: it names the program it could not
 * start, and that name is empty. It stands in front of whatever a fetch writes in a repository that borrows objects
 * from another one, and is never why a fetch failed.
 *
 * not run: `cannot spawn` is what git's own source writes on Windows; only `cannot run` was watched (macOS).
 */
const EMPTY_COMMAND = /^error: cannot (?:run|spawn) : /i

/**
 * The line that names the cause: git's first `fatal:` or `error:` line, except where that line is `Could not read
 * from remote repository.` (every ssh failure ends with it, and the line that says why stands before it and starts
 * with neither word); then the first line that was written at all. Git's line about the empty command the fetch
 * itself hands it (`EMPTY_COMMAND`) is no line of either kind.
 */
function causeOf(out: { code: number; stdout: string; stderr: string }): string {
  const lines = clean(`${out.stderr}\n${out.stdout}`)
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '' && !EMPTY_COMMAND.test(line))
  const named = lines.find(line => /^(fatal|error):/i.test(line))
  const cause = named !== undefined && !/^fatal:\s*Could not read from remote repository\.?$/i.test(named) ? named : lines[0]

  return cause === undefined ? `git ended with ${out.code}` : shown(cause)
}

/**
 * Reads how the fetch command ended, from what `Sys.exec` answered for it.
 *
 * | What git did | `end` | The line |
 * |---|---|---|
 * | exit 0 | `ok` | none |
 * | stopped at its time | `time` | `<folder>: fetch took longer than 60 s: run git fetch there once, or /crew fetch` |
 * | exit 129 (a switch it does not know) | `old` | `<folder>: fetching needs git 2.41 or newer` |
 * | `couldn't find remote ref` | `gone` | `<folder>: release/2.5 is gone on origin` |
 * | `cannot lock ref … is at … but expected …` | `raced` | none |
 * | `Unable to create '….lock': File exists` | `lock` | `<folder>: a lock file is left: <path>; delete it when no git is running` |
 * | it would have asked | `asks` | `<folder>: the fetch needs you: run git fetch there once` |
 * | anything else | `failed` | `<folder>: fetch failed: <the line that names the cause>` |
 */
export function readFetch(out: ExecEnd, about: FetchAbout): FetchEnd {
  const { source } = about

  if (out.failed === 'time') return { end: 'time', line: `${source}: fetch took longer than ${limitText(about.timeoutMs)}: run git fetch there once, or /crew fetch` }

  if (out.code === 0) {
    // ` <old> <new> <ref>`, with `+` in front for a forced update and `*` for a ref that is new; nothing when nothing moved.
    const commit = /^[ +*] [0-9a-f]{40,64} ([0-9a-f]{40,64}) \S/m.exec(clean(out.stdout))?.[1]

    return commit === undefined ? { end: 'ok', moved: false } : { end: 'ok', moved: true, commit }
  }

  const text = clean(`${out.stderr}\n${out.stdout}`)

  if (out.failed === undefined && out.code === 129) return tooOld(source)

  if (/couldn't find remote ref/i.test(text)) {
    const branch = about.remoteRef.startsWith(LOCAL) ? about.remoteRef.slice(LOCAL.length) : about.remoteRef

    return { end: 'gone', line: `${source}: ${branch} is gone on ${about.remote}` }
  }

  if (/cannot lock ref '[^'\n]*': is at \S+ but expected/i.test(text)) return { end: 'raced' }

  const lock = /Unable to create '([^\n]*?\.lock)': File exists/i.exec(text)?.[1]

  if (lock !== undefined) return { end: 'lock', line: `${source}: a lock file is left: ${shown(lock)}; delete it when no git is running` }
  if (/terminal prompts disabled|unable to get password from user|Permission denied \(publickey/i.test(text)) return { end: 'asks', line: `${source}: the fetch needs you: run git fetch there once` }

  return failed(source, out)
}

/**
 * When a target on a remote was last fetched: the later of the office's last fetch that ended well and the owner's own
 * (`his`, the time of his repository's `FETCH_HEAD`); undefined when neither is known.
 */
export function fetchedAt(crew: number | undefined, his: number | undefined): number | undefined {
  if (crew === undefined) return his
  if (his === undefined) return crew

  return Math.max(crew, his)
}

/** How far ahead of the clock a file's time may lie and still count: a disk's clock and the engine's are read apart. */
const AHEAD_MS = 5000

/**
 * Whether a time lies ahead of the clock by more than two clocks read apart can explain: a file's time from a disk
 * with another clock, a file somebody touched, a clock that was set back. Such a time says nothing of when anything
 * was fetched, and whoever takes the later of two times leaves it out first: it would hide a fetch that is known.
 */
export function ahead(at: number | undefined, now: number): boolean {
  return at !== undefined && at - now > AHEAD_MS
}

/** Whether a fetch at `at` still counts at `now`: at most `FRESH_MS` ago. A time in the future (a clock that was set back) does not count. */
export function fresh(at: number | undefined, now: number): boolean {
  return at !== undefined && !ahead(at, now) && now - at <= FRESH_MS
}
